// effects/appear-engine.js
// Timed presence for a layer image: the image stays invisible until `delay`
// seconds into the slide (after any transition hand-off), enters smoothly in
// one of six styles, and optionally leaves again at `until` seconds (the exit
// plays the entrance in reverse). Placement uses the same stage-percentage
// math as the reposition effect; the defaults (size 100 at 50/50) pass a
// full-frame prepared PNG through unchanged.
//
// Animation loops only run during the entrance and exit windows; between them
// a single timer waits, and the settled states are drawn once.

import { createEffectImage } from './effect-media.js';

export const MAX_ANIMATED_PIXELS = 2073600;
export const MAX_DIMENSION = 2048;
export const TARGET_FPS = 30;
export const ASSEMBLE_COLS = 8;
export const ASSEMBLE_ROWS = 6; // 48 pieces, inside the 72 animated-object budget
export const STYLES = Object.freeze(['fade', 'grow', 'pop', 'rise', 'paste', 'assemble']);
export const DEFAULTS = Object.freeze({
    x: 50, y: 50, size: 100, opacity: 100,
    delay: 1, until: 0, duration: 0.8, style: 'fade'
});

function bounded(value, fallback, min, max) {
    const number = value === null || value === '' || typeof value === 'boolean' ? NaN : Number(value);
    return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
}

export function normalizeConfig(input = {}) {
    const source = input && typeof input === 'object' ? input : {};
    return {
        ...source,
        imgSrc: typeof source.imgSrc === 'string' ? source.imgSrc : '',
        x: bounded(source.x, DEFAULTS.x, -50, 150),
        y: bounded(source.y, DEFAULTS.y, -50, 150),
        size: bounded(source.size, DEFAULTS.size, 1, 200),
        opacity: bounded(source.opacity, DEFAULTS.opacity, 0, 100),
        delay: bounded(source.delay, DEFAULTS.delay, 0, 600),
        until: bounded(source.until, DEFAULTS.until, 0, 600),
        duration: bounded(source.duration, DEFAULTS.duration, 0.05, 10),
        style: STYLES.includes(source.style) ? source.style : DEFAULTS.style,
        playbackStartDelayMs: bounded(source.playbackStartDelayMs, 0, 0, 60000),
        stageWidth: bounded(source.stageWidth, 1920, 1, 7680),
        stageHeight: bounded(source.stageHeight, 1080, 1, 4320)
    };
}

export function calculateCanvasSize(width, height) {
    const w = bounded(width, 1, 1, Number.MAX_SAFE_INTEGER);
    const h = bounded(height, 1, 1, Number.MAX_SAFE_INTEGER);
    const scale = Math.min(1, Math.sqrt(MAX_ANIMATED_PIXELS / w / h), MAX_DIMENSION / w, MAX_DIMENSION / h);
    return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)) };
}

function easeOutCubic(value) {
    const inverse = 1 - value;
    return 1 - inverse * inverse * inverse;
}

function backOut(value) {
    const s = 1.70158;
    const t = value - 1;
    return t * t * ((s + 1) * t + s) + 1;
}

// Pure, testable entrance curve. Writes {alpha, scale, offsetY, rotate} for
// progress p in [0, 1] into `out` (reused by the render loop to avoid
// per-frame allocations). offsetY is a fraction of stage height, rotate is in
// radians. Every style ends at exactly {alpha: 1, scale: 1, offsetY: 0,
// rotate: 0}. 'assemble' is piece-based and uses this curve only for its
// settled final draw.
export function styleTransform(style, p, out = {}) {
    const progress = Math.max(0, Math.min(1, p));
    out.alpha = progress;
    out.scale = 1;
    out.offsetY = 0;
    out.rotate = 0;
    if (style === 'grow') {
        out.scale = 0.85 + 0.15 * easeOutCubic(progress);
    } else if (style === 'pop') {
        out.alpha = Math.min(1, progress * 2.5);
        out.scale = progress >= 1 ? 1 : 0.6 + 0.4 * backOut(progress);
    } else if (style === 'rise') {
        out.offsetY = (1 - easeOutCubic(progress)) * 0.06;
    } else if (style === 'paste') {
        // Ephemera slapped onto the page: lands from slightly above the page
        // plane, oversized and tilted, settling flat.
        out.alpha = Math.min(1, progress * 3);
        const settle = easeOutCubic(progress);
        out.scale = progress >= 1 ? 1 : 1.18 - 0.18 * settle;
        out.rotate = progress >= 1 ? 0 : (1 - settle) * -0.06;
    }
    return out;
}

export function mount(canvas, ctx, config = {}) {
    let cfg = normalizeConfig(config);
    let active = true;
    let cleaned = false;
    let ready = false;
    // waiting -> entering -> shown -> exiting -> done. `settledVisible` says
    // whether the settled image is on the canvas (shown / done without exit).
    let phase = 'waiting';
    let settledVisible = false;
    let frameId = null;
    let timerId = null;
    let startTimestamp = 0;
    let lastPaintTimestamp = 0;
    let remainingDelay = 0;
    let delayStartedAt = 0;
    let pausedAt = 0;
    let pieces = null;
    const frameInterval = 1000 / TARGET_FPS;
    const scratch = {};
    const visibilityDocument = typeof document !== 'undefined' ? document : null;
    const reducedMotion = typeof matchMedia === 'function'
        && matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resource = createEffectImage(cfg, cfg.imgSrc);
    const image = resource.image;

    const size = calculateCanvasSize(cfg.stageWidth, cfg.stageHeight);
    canvas.width = size.width;
    canvas.height = size.height;
    if (typeof cfg.onResize === 'function') cfg.onResize(canvas);

    // The player waits (up to 5s) for a first canvas paint before it starts the
    // slide transition. This effect intentionally shows nothing at first, so it
    // signals readiness with one invisible paint instead of stalling playback.
    ctx.save();
    if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 0;
    ctx.fillRect(0, 0, 1, 1);
    ctx.restore();

    function exitActive() {
        return cfg.until > cfg.delay;
    }

    function isHidden() {
        return !!(visibilityDocument && visibilityDocument.hidden);
    }

    function cancelScheduledWork() {
        if (frameId !== null) {
            cancelAnimationFrame(frameId);
            frameId = null;
        }
        if (timerId !== null) {
            clearTimeout(timerId);
            timerId = null;
        }
    }

    function clearCanvas() {
        ctx.save();
        if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.restore();
    }

    // All scatter vectors are prepared once per mount, never per frame.
    function buildPieces() {
        const count = ASSEMBLE_COLS * ASSEMBLE_ROWS;
        pieces = {
            offsetX: new Float32Array(count),
            offsetY: new Float32Array(count),
            stagger: new Float32Array(count)
        };
        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const reach = 0.25 + Math.random() * 0.45;
            pieces.offsetX[i] = Math.cos(angle) * reach;
            pieces.offsetY[i] = Math.sin(angle) * reach;
            pieces.stagger[i] = Math.random() * 0.4;
        }
    }

    function drawAssemble(progress, alphaBase) {
        if (!pieces) buildPieces();
        const imageW = image.naturalWidth || image.width;
        const imageH = image.naturalHeight || image.height;
        const stageW = canvas.width;
        const stageH = canvas.height;
        const drawW = stageW * cfg.size / 100;
        const drawH = drawW * imageH / imageW;
        const left = stageW * cfg.x / 100 - drawW / 2;
        const top = stageH * cfg.y / 100 - drawH / 2;
        const sourceTileW = imageW / ASSEMBLE_COLS;
        const sourceTileH = imageH / ASSEMBLE_ROWS;
        const tileW = drawW / ASSEMBLE_COLS;
        const tileH = drawH / ASSEMBLE_ROWS;
        ctx.save();
        if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
        for (let row = 0; row < ASSEMBLE_ROWS; row++) {
            for (let col = 0; col < ASSEMBLE_COLS; col++) {
                const index = row * ASSEMBLE_COLS + col;
                const local = Math.max(0, Math.min(1, (progress - pieces.stagger[index]) / 0.6));
                if (local <= 0) continue;
                const eased = easeOutCubic(local);
                const away = 1 - eased;
                ctx.globalAlpha = alphaBase * eased;
                ctx.drawImage(
                    image,
                    col * sourceTileW, row * sourceTileH, sourceTileW, sourceTileH,
                    left + col * tileW + pieces.offsetX[index] * stageW * away,
                    top + row * tileH + pieces.offsetY[index] * stageH * away,
                    tileW, tileH
                );
            }
        }
        ctx.restore();
    }

    function draw(progress) {
        clearCanvas();
        const imageW = image ? (image.naturalWidth || image.width) : 0;
        const imageH = image ? (image.naturalHeight || image.height) : 0;
        if (!ready || !imageW || !imageH || cfg.opacity <= 0) return;
        const alphaBase = cfg.opacity / 100;
        if (cfg.style === 'assemble' && progress < 1) {
            if (progress > 0) drawAssemble(progress, alphaBase);
            return;
        }
        const t = styleTransform(cfg.style, progress, scratch);
        const alpha = alphaBase * t.alpha;
        if (alpha <= 0) return;
        const stageW = canvas.width;
        const stageH = canvas.height;
        const drawW = stageW * cfg.size / 100 * t.scale;
        const drawH = drawW * imageH / imageW;
        const centerX = stageW * cfg.x / 100;
        const centerY = stageH * (cfg.y / 100 + t.offsetY);
        ctx.save();
        if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = alpha;
        if (t.rotate && typeof ctx.translate === 'function' && typeof ctx.rotate === 'function') {
            ctx.translate(centerX, centerY);
            ctx.rotate(t.rotate);
            ctx.drawImage(image, -drawW / 2, -drawH / 2, drawW, drawH);
        } else {
            ctx.drawImage(image, centerX - drawW / 2, centerY - drawH / 2, drawW, drawH);
        }
        ctx.restore();
    }

    function settle() {
        phase = exitActive() && !reducedMotion ? 'shown' : 'done';
        settledVisible = true;
        draw(1);
        if (phase === 'shown') {
            const enterEndMs = cfg.delay * 1000 + cfg.duration * 1000;
            armTimer(Math.max(0, cfg.until * 1000 - enterEndMs));
        }
    }

    function finishExit() {
        phase = 'done';
        settledVisible = false;
        clearCanvas();
    }

    function scheduleFrame() {
        if (!active || frameId !== null || isHidden()) return;
        frameId = requestAnimationFrame(tick);
    }

    function tick(timestamp) {
        frameId = null;
        if (!active || (phase !== 'entering' && phase !== 'exiting') || isHidden()) return;
        if (!startTimestamp) startTimestamp = timestamp;
        const elapsed = Math.max(0, timestamp - startTimestamp) / 1000;
        const progress = elapsed / cfg.duration;
        if (progress >= 1) {
            if (phase === 'entering') settle();
            else finishExit();
            return;
        }
        if (!lastPaintTimestamp || timestamp - lastPaintTimestamp >= frameInterval) {
            draw(phase === 'entering' ? progress : 1 - progress);
            lastPaintTimestamp = timestamp;
        }
        scheduleFrame();
    }

    function onTimer() {
        timerId = null;
        delayStartedAt = 0;
        remainingDelay = 0;
        if (!active) return;
        phase = phase === 'waiting' ? 'entering' : 'exiting';
        startTimestamp = 0;
        lastPaintTimestamp = 0;
        if (isHidden()) return;
        scheduleFrame();
    }

    function armTimer(delayMs) {
        remainingDelay = Math.max(0, delayMs);
        if (!active || isHidden()) return;
        delayStartedAt = performance.now();
        timerId = setTimeout(onTimer, remainingDelay);
    }

    function startCycle() {
        cancelScheduledWork();
        startTimestamp = 0;
        lastPaintTimestamp = 0;
        pausedAt = 0;
        settledVisible = false;
        clearCanvas();
        phase = 'waiting';
        if (reducedMotion) {
            // Reduced motion: no entrance or exit animation; show the image in
            // place as soon as the slide settles.
            settle();
            return;
        }
        armTimer(cfg.playbackStartDelayMs + cfg.delay * 1000);
    }

    function handleVisibilityChange() {
        if (!active || reducedMotion || phase === 'done') return;
        const now = performance.now();
        if (isHidden()) {
            if (timerId !== null) {
                clearTimeout(timerId);
                timerId = null;
                remainingDelay = Math.max(0, remainingDelay - (now - delayStartedAt));
                delayStartedAt = 0;
            }
            if (frameId !== null) {
                cancelAnimationFrame(frameId);
                frameId = null;
            }
            pausedAt = now;
            return;
        }
        if (phase === 'waiting' || phase === 'shown') {
            delayStartedAt = now;
            timerId = setTimeout(onTimer, remainingDelay);
            return;
        }
        if (pausedAt && startTimestamp) startTimestamp += now - pausedAt;
        pausedAt = 0;
        scheduleFrame();
    }

    if (visibilityDocument && typeof visibilityDocument.addEventListener === 'function') {
        visibilityDocument.addEventListener('visibilitychange', handleVisibilityChange);
    }

    if (resource.isPreloaded) {
        ready = true;
        startCycle();
    } else if (image && cfg.imgSrc) {
        image.onload = () => {
            if (!active) return;
            ready = true;
            if (phase === 'done' || phase === 'shown') { if (settledVisible) draw(1); }
            else startCycle();
        };
        image.onerror = () => {
            if (!active) return;
            ready = false;
            clearCanvas();
        };
        image.src = cfg.imgSrc;
    } else {
        clearCanvas();
    }

    function cleanup() {
        if (cleaned) return;
        cleaned = true;
        active = false;
        cancelScheduledWork();
        if (image && !resource.isPreloaded) image.onload = image.onerror = null;
        if (visibilityDocument && typeof visibilityDocument.removeEventListener === 'function') {
            visibilityDocument.removeEventListener('visibilitychange', handleVisibilityChange);
        }
        pieces = null;
        clearCanvas();
    }

    // Placement-only updates redraw the settled image in place; changing the
    // timing or style replays the whole presence cycle. Neither remounts or
    // re-decodes the image.
    cleanup.update = controls => {
        if (!active) return;
        const previous = cfg;
        cfg = normalizeConfig({
            ...cfg,
            ...controls,
            imgSrc: cfg.imgSrc,
            preloadedImages: cfg.preloadedImages
        });
        const cycleChanged = cfg.delay !== previous.delay
            || cfg.until !== previous.until
            || cfg.duration !== previous.duration
            || cfg.style !== previous.style
            || cfg.playbackStartDelayMs !== previous.playbackStartDelayMs;
        if (cycleChanged) {
            if (ready) startCycle();
            return;
        }
        // Placement-only change: a settled visible image redraws once in
        // place; waiting, animating or exited states keep their timing and use
        // the new placement whenever they next draw.
        if (settledVisible && (phase === 'shown' || phase === 'done')) draw(1);
    };

    return cleanup;
}
