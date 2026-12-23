import { createEffectImage, mountPlannerTimedEffect, plannerEffectDuration } from './effect-media.js';

export const MAX_TOTAL_SURFACE_PIXELS = 2073600;
export const MASK_SURFACE_PIXELS = 32768;
export const FULL_SURFACE_COUNT = 4;
export const MAX_ANIMATED_PIXELS = Math.floor(
    (MAX_TOTAL_SURFACE_PIXELS - MASK_SURFACE_PIXELS) / FULL_SURFACE_COUNT
);
export const MAX_ANIMATED_DIMENSION = 4096;
export const TARGET_FPS = 30;
export const MAX_REPEATED_OBJECTS = 0;

export const DEFAULTS = Object.freeze({
    imgSrc: '',
    startDelay: 0.5,
    duration: 5,
    spreadSpeed: 1,
    softness: 26,
    targetColor: '#f97316',
    intensity: 68,
    saturationIncrease: 38,
    brightnessShift: 6,
    origin: Object.freeze({ mode: 'center', x: 0.5, y: 0.5 })
});

export const schema = {
    startDelay: { type: 'number', min: 0, max: 8, step: 0.1, default: DEFAULTS.startDelay, label: 'Start time (s)' },
    duration: { type: 'number', min: 1, max: 15, step: 0.1, default: DEFAULTS.duration, label: 'Duration (s)' },
    spreadSpeed: { type: 'number', min: 0.5, max: 2.5, step: 0.1, default: DEFAULTS.spreadSpeed, label: 'Spread speed' },
    softness: { type: 'number', min: 5, max: 60, step: 1, default: DEFAULTS.softness, label: 'Edge softness (%)' },
    targetColor: { type: 'color', default: DEFAULTS.targetColor, label: 'Target color' },
    intensity: { type: 'number', min: 0, max: 100, step: 1, default: DEFAULTS.intensity, label: 'Color intensity (%)' },
    saturationIncrease: { type: 'number', min: 0, max: 100, step: 1, default: DEFAULTS.saturationIncrease, label: 'Saturation increase (%)' },
    brightnessShift: { type: 'number', min: -30, max: 30, step: 1, default: DEFAULTS.brightnessShift, label: 'Brightness shift (%)' },
    origin: { type: 'origin', default: DEFAULTS.origin, label: 'Spread from' },
    imgSrc: { type: 'string', hidden: true, default: DEFAULTS.imgSrc }
};

const ORIGIN_MODES = Object.freeze(['center', 'custom', 'left', 'right', 'top', 'bottom']);
const NEUTRAL_FILTER = 'grayscale(82%) saturate(42%) brightness(96%)';

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function safeNumber(value, fallback) {
    if (value === null || value === '' || typeof value === 'boolean') return fallback;
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

function normalizeColor(value) {
    const color = typeof value === 'string' ? value.trim() : '';
    return /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : DEFAULTS.targetColor;
}

export function normalizeConfig(config) {
    const input = config && typeof config === 'object' ? config : {};
    const inputOrigin = input.origin && typeof input.origin === 'object' ? input.origin : {};
    const requestedMode = String(inputOrigin.mode || input.originMode || DEFAULTS.origin.mode).toLowerCase();
    const mode = ORIGIN_MODES.includes(requestedMode) ? requestedMode : DEFAULTS.origin.mode;

    return {
        imgSrc: typeof input.imgSrc === 'string' ? input.imgSrc.trim() : DEFAULTS.imgSrc,
        startDelay: clamp(safeNumber(input.startDelay, DEFAULTS.startDelay), 0, 8),
        duration: clamp(safeNumber(input.duration, DEFAULTS.duration), 1, plannerEffectDuration(input) || 15),
        spreadSpeed: clamp(safeNumber(input.spreadSpeed, DEFAULTS.spreadSpeed), 0.5, 2.5),
        softness: clamp(safeNumber(input.softness, DEFAULTS.softness), 5, 60),
        targetColor: normalizeColor(input.targetColor),
        intensity: clamp(safeNumber(input.intensity, DEFAULTS.intensity), 0, 100),
        saturationIncrease: clamp(safeNumber(input.saturationIncrease, DEFAULTS.saturationIncrease), 0, 100),
        brightnessShift: clamp(safeNumber(input.brightnessShift, DEFAULTS.brightnessShift), -30, 30),
        origin: {
            mode,
            x: clamp(safeNumber(inputOrigin.x ?? input.originX, DEFAULTS.origin.x), 0, 1),
            y: clamp(safeNumber(inputOrigin.y ?? input.originY, DEFAULTS.origin.y), 0, 1)
        },
        preloadedImages: input.preloadedImages && typeof input.preloadedImages.get === 'function' ? input.preloadedImages : new Map(),
        onResize: typeof input.onResize === 'function' ? input.onResize : null
    };
}

function calculateSizeWithin(width, height, maxPixels) {
    const safeWidth = Math.max(1, Math.floor(safeNumber(width, 1920)));
    const safeHeight = Math.max(1, Math.floor(safeNumber(height, 1080)));
    const scale = Math.min(
        1,
        Math.sqrt(maxPixels / (safeWidth * safeHeight)),
        MAX_ANIMATED_DIMENSION / safeWidth,
        MAX_ANIMATED_DIMENSION / safeHeight
    );
    return {
        width: Math.max(1, Math.floor(safeWidth * scale)),
        height: Math.max(1, Math.floor(safeHeight * scale))
    };
}

export function calculateCappedSize(sourceWidth, sourceHeight) {
    return calculateSizeWithin(sourceWidth, sourceHeight, MAX_ANIMATED_PIXELS);
}

export function calculateMaskSize(width, height) {
    return calculateSizeWithin(width, height, MASK_SURFACE_PIXELS);
}

export function buildSpreadField(width, height, config) {
    const cfg = normalizeConfig(config);
    const safeWidth = Math.max(1, Math.floor(safeNumber(width, 1)));
    const safeHeight = Math.max(1, Math.floor(safeNumber(height, 1)));
    const field = new Float32Array(safeWidth * safeHeight);
    const originX = cfg.origin.mode === 'center' ? 0.5 : cfg.origin.x;
    const originY = cfg.origin.mode === 'center' ? 0.5 : cfg.origin.y;
    const maxRadialDistance = Math.max(
        Math.hypot(originX, originY),
        Math.hypot(1 - originX, originY),
        Math.hypot(originX, 1 - originY),
        Math.hypot(1 - originX, 1 - originY),
        0.0001
    );
    const widthScale = Math.max(1, safeWidth - 1);
    const heightScale = Math.max(1, safeHeight - 1);
    let offset = 0;

    for (let y = 0; y < safeHeight; y += 1) {
        const ny = y / heightScale;
        for (let x = 0; x < safeWidth; x += 1) {
            const nx = x / widthScale;
            let distance;
            if (cfg.origin.mode === 'left') distance = nx;
            else if (cfg.origin.mode === 'right') distance = 1 - nx;
            else if (cfg.origin.mode === 'top') distance = ny;
            else if (cfg.origin.mode === 'bottom') distance = 1 - ny;
            else distance = Math.hypot(nx - originX, ny - originY) / maxRadialDistance;

            const wave = (
                Math.sin(nx * 17.3 + ny * 8.1) * 0.5
                + Math.sin(nx * 6.2 - ny * 14.7 + 1.7) * 0.3
                + Math.sin((nx + ny) * 31.1 + 0.6) * 0.2
            );
            const edgeWeight = distance < 0.035 ? distance / 0.035 : 1;
            field[offset] = clamp(
                distance + wave * 0.045 * (0.35 + distance * 0.65) * edgeWeight,
                0,
                1
            );
            offset += 1;
        }
    }
    return field;
}

function resetContext(context) {
    if (typeof context.setTransform === 'function') context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';
    context.filter = 'none';
}

function clearContext(context, width, height) {
    context.save();
    resetContext(context);
    context.clearRect(0, 0, width, height);
    context.restore();
}

function fillFallbackScene(context, width, height, colored, cfg) {
    context.save();
    resetContext(context);
    const gradient = typeof context.createLinearGradient === 'function'
        ? context.createLinearGradient(0, 0, width, height)
        : null;
    if (gradient) {
        gradient.addColorStop(0, colored ? '#173150' : '#343a42');
        gradient.addColorStop(0.52, colored ? '#6b3b48' : '#5a5558');
        gradient.addColorStop(1, colored ? '#d18b56' : '#8a8177');
        context.fillStyle = gradient;
    } else {
        context.fillStyle = colored ? '#6b3b48' : '#55585d';
    }
    context.fillRect(0, 0, width, height);

    context.globalAlpha = colored ? 0.7 : 0.28;
    context.fillStyle = colored ? '#ffe3b3' : '#d7d2ca';
    if (typeof context.beginPath === 'function' && typeof context.arc === 'function') {
        context.beginPath();
        context.arc(width * 0.72, height * 0.28, Math.min(width, height) * 0.16, 0, Math.PI * 2);
        context.fill();
    }

    context.globalAlpha = 0.72;
    context.fillStyle = colored ? '#102f38' : '#30363a';
    context.fillRect(0, height * 0.7, width, height * 0.3);
    context.globalAlpha = 1;

    if (colored) {
        context.globalCompositeOperation = 'color';
        context.globalAlpha = cfg.intensity / 100;
        context.fillStyle = cfg.targetColor;
        context.fillRect(0, 0, width, height);
        context.globalCompositeOperation = 'source-over';
        if (cfg.brightnessShift !== 0) {
            context.globalAlpha = Math.abs(cfg.brightnessShift) / 100;
            context.fillStyle = cfg.brightnessShift > 0 ? '#ffffff' : '#000000';
            context.fillRect(0, 0, width, height);
        }
    }
    context.restore();
}

function plannerUntimedMount(canvas, ctx, config) {
    let active = true;
    let cleaned = false;
    let cfg = normalizeConfig(config);
    let pendingImage = null;
    let imageToken = 0;
    let loadedSource = '';
    let pendingSource = '';
    let baseSurface = null;
    let targetSurface = null;
    let revealSurface = null;
    let maskSurface = null;
    let baseContext = null;
    let targetContext = null;
    let revealContext = null;
    let maskContext = null;
    let maskImageData = null;
    let previousMaskAlpha = null;
    let spreadField = null;
    let frameId = null;
    let timerId = null;
    let remainingDelay = 0;
    let delayStartedAt = 0;
    let animationStarted = false;
    let animationCompleted = false;
    let startTimestamp = 0;
    let lastPaintTimestamp = 0;
    let pausedAt = 0;
    let visualSignature = '';
    let fieldSignature = '';
    const frameInterval = 1000 / TARGET_FPS;
    const visibilityDocument = typeof document !== 'undefined' ? document : null;
    const reducedMotion = typeof matchMedia === 'function'
        && matchMedia('(prefers-reduced-motion: reduce)').matches;

    function isHidden() {
        return !!(visibilityDocument && visibilityDocument.hidden);
    }

    function now() {
        return typeof performance !== 'undefined' && typeof performance.now === 'function'
            ? performance.now()
            : Date.now();
    }

    function cancelScheduledWork() {
        if (frameId !== null) cancelAnimationFrame(frameId);
        if (timerId !== null) clearTimeout(timerId);
        frameId = null;
        timerId = null;
    }

    function releasePendingImage() {
        imageToken += 1;
        if (pendingImage) {
            pendingImage.onload = null;
            pendingImage.onerror = null;
        }
        pendingImage = null;
        pendingSource = '';
    }

    function createCanvasSurface(width, height) {
        const surface = document.createElement('canvas');
        surface.width = width;
        surface.height = height;
        return surface;
    }

    function makeImageData(context, width, height) {
        if (typeof context.createImageData === 'function') return context.createImageData(width, height);
        return { width, height, data: new Uint8ClampedArray(width * height * 4) };
    }

    function allocateSurfaces(width, height) {
        const size = calculateCappedSize(width, height);
        const maskSize = calculateMaskSize(size.width, size.height);
        canvas.width = size.width;
        canvas.height = size.height;

        baseSurface = createCanvasSurface(size.width, size.height);
        targetSurface = createCanvasSurface(size.width, size.height);
        revealSurface = createCanvasSurface(size.width, size.height);
        maskSurface = createCanvasSurface(maskSize.width, maskSize.height);
        baseContext = baseSurface.getContext('2d', { alpha: true });
        targetContext = targetSurface.getContext('2d', { alpha: true });
        revealContext = revealSurface.getContext('2d', { alpha: true });
        maskContext = maskSurface.getContext('2d', { alpha: true });
        if (!baseContext || !targetContext || !revealContext || !maskContext) return false;

        maskImageData = makeImageData(maskContext, maskSize.width, maskSize.height);
        previousMaskAlpha = new Uint8Array(maskSize.width * maskSize.height);
        for (let index = 0; index < maskImageData.data.length; index += 4) {
            maskImageData.data[index] = 255;
            maskImageData.data[index + 1] = 255;
            maskImageData.data[index + 2] = 255;
            maskImageData.data[index + 3] = 0;
        }
        spreadField = buildSpreadField(maskSize.width, maskSize.height, cfg);
        fieldSignature = `${cfg.origin.mode}:${cfg.origin.x}:${cfg.origin.y}`;
        if (typeof cfg.onResize === 'function') cfg.onResize(canvas);
        return true;
    }

    function rebuildTargetCache() {
        if (!baseContext || !targetContext) return;
        const width = canvas.width;
        const height = canvas.height;
        clearContext(targetContext, width, height);
        targetContext.save();
        resetContext(targetContext);
        targetContext.filter = `saturate(${100 + cfg.saturationIncrease}%) brightness(${100 + cfg.brightnessShift}%)`;
        targetContext.drawImage(baseSurface, 0, 0, width, height);
        targetContext.filter = 'none';
        targetContext.globalCompositeOperation = 'color';
        targetContext.globalAlpha = cfg.intensity / 100;
        targetContext.fillStyle = cfg.targetColor;
        targetContext.fillRect(0, 0, width, height);
        targetContext.globalCompositeOperation = 'destination-in';
        targetContext.globalAlpha = 1;
        targetContext.drawImage(baseSurface, 0, 0, width, height);
        targetContext.restore();
        visualSignature = `${cfg.targetColor}:${cfg.intensity}:${cfg.saturationIncrease}:${cfg.brightnessShift}`;
    }

    function drawImageCaches(source) {
        if (!baseContext || !targetContext) return;
        clearContext(baseContext, canvas.width, canvas.height);
        if (source) {
            baseContext.save();
            resetContext(baseContext);
            baseContext.drawImage(source, 0, 0, canvas.width, canvas.height);
            baseContext.restore();
        } else {
            fillFallbackScene(baseContext, canvas.width, canvas.height, false, cfg);
        }
        rebuildTargetCache();
    }

    function drawNeutralFrame() {
        if (!baseSurface) return;
        ctx.save();
        resetContext(ctx);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.filter = NEUTRAL_FILTER;
        ctx.drawImage(baseSurface, 0, 0);
        ctx.restore();
    }

    function rebuildFieldIfNeeded() {
        if (!maskSurface) return;
        const signature = `${cfg.origin.mode}:${cfg.origin.x}:${cfg.origin.y}`;
        if (spreadField && signature === fieldSignature) return;
        spreadField = buildSpreadField(maskSurface.width, maskSurface.height, cfg);
        fieldSignature = signature;
    }

    function renderMask(progress) {
        if (!maskContext || !maskImageData || !spreadField) return;
        const feather = 0.015 + (cfg.softness / 100) * 0.24;
        const front = progress * (1 + feather * 2) - feather;
        const range = feather * 2;
        const pixels = maskImageData.data;
        for (let index = 0, pixel = 3; index < spreadField.length; index += 1, pixel += 4) {
            const raw = clamp((front - spreadField[index] + feather) / range, 0, 1);
            const smooth = raw * raw * (3 - 2 * raw);
            const desiredAlpha = Math.round(smooth * 255);
            const previousAlpha = previousMaskAlpha[index];
            pixels[pixel] = desiredAlpha <= previousAlpha
                ? 0
                : Math.round(((desiredAlpha - previousAlpha) * 255) / (255 - previousAlpha));
            previousMaskAlpha[index] = desiredAlpha;
        }
        maskContext.putImageData(maskImageData, 0, 0);
    }

    function renderFrame(progress) {
        if (!active || !baseSurface || !targetSurface || !revealSurface || !maskSurface) return;
        renderMask(progress);
        clearContext(revealContext, revealSurface.width, revealSurface.height);
        revealContext.save();
        resetContext(revealContext);
        revealContext.drawImage(targetSurface, 0, 0);
        revealContext.globalCompositeOperation = 'destination-in';
        revealContext.imageSmoothingEnabled = true;
        revealContext.drawImage(maskSurface, 0, 0, revealSurface.width, revealSurface.height);
        revealContext.restore();

        ctx.save();
        resetContext(ctx);
        ctx.drawImage(revealSurface, 0, 0);
        ctx.restore();
    }

    function scheduleFrame() {
        if (!active || frameId !== null || isHidden()) return;
        frameId = requestAnimationFrame(tick);
    }

    function tick(timestamp) {
        frameId = null;
        if (!active || isHidden() || animationCompleted) return;
        if (!startTimestamp) startTimestamp = timestamp;
        const elapsed = Math.max(0, timestamp - startTimestamp);
        const timelineProgress = clamp(elapsed / (cfg.duration * 1000), 0, 1);
        const easedTimeline = timelineProgress * timelineProgress * (3 - 2 * timelineProgress);
        const spreadProgress = 1 - Math.pow(1 - easedTimeline, cfg.spreadSpeed);

        if (!lastPaintTimestamp || timestamp - lastPaintTimestamp >= frameInterval || timelineProgress >= 1) {
            renderFrame(timelineProgress >= 1 ? 1 : spreadProgress);
            lastPaintTimestamp = timestamp;
        }
        if (timelineProgress >= 1) animationCompleted = true;
        else scheduleFrame();
    }

    function beginAnimation() {
        timerId = null;
        delayStartedAt = 0;
        remainingDelay = 0;
        if (!active || reducedMotion || isHidden()) return;
        animationStarted = true;
        animationCompleted = false;
        startTimestamp = 0;
        lastPaintTimestamp = 0;
        scheduleFrame();
    }

    function armDelay(delayMs) {
        remainingDelay = Math.max(0, delayMs);
        if (!active || reducedMotion || isHidden()) return;
        if (remainingDelay === 0) {
            beginAnimation();
            return;
        }
        delayStartedAt = now();
        timerId = setTimeout(beginAnimation, remainingDelay);
    }

    function startCycle() {
        cancelScheduledWork();
        animationStarted = false;
        animationCompleted = false;
        startTimestamp = 0;
        lastPaintTimestamp = 0;
        pausedAt = 0;
        rebuildFieldIfNeeded();
        previousMaskAlpha.fill(0);
        drawNeutralFrame();
        renderFrame(reducedMotion ? 1 : 0);
        if (reducedMotion) {
            animationCompleted = true;
            return;
        }
        armDelay(cfg.startDelay * 1000);
    }

    function prepareVisual(sourceWidth, sourceHeight, source) {
        if (!active) return;
        if (!allocateSurfaces(sourceWidth, sourceHeight)) {
            clearContext(ctx, canvas.width, canvas.height);
            return;
        }
        drawImageCaches(source);
        startCycle();
    }

    function useFallback(sourceKey) {
        loadedSource = sourceKey;
        const hasIntentionalSize = Number(canvas.width) > 320 && Number(canvas.height) > 180;
        prepareVisual(
            hasIntentionalSize ? canvas.width : 1280,
            hasIntentionalSize ? canvas.height : 720,
            null
        );
    }

    function loadConfiguredImage() {
        cancelScheduledWork();
        releasePendingImage();
        loadedSource = '';

        if (!cfg.imgSrc || typeof Image !== 'function') {
            useFallback(cfg.imgSrc);
            return;
        }

        const token = imageToken;
        const imageResource = createEffectImage(cfg, cfg.imgSrc);
        const image = imageResource.image;
        // The player already decoded this image. Changing crossOrigin would
        // restart its request and can clear its dimensions before we draw it.
        if (imageResource.isPreloaded) {
            loadedSource = cfg.imgSrc;
            prepareVisual(image.naturalWidth || image.width, image.naturalHeight || image.height, image);
            return;
        }
        pendingImage = image;
        pendingSource = cfg.imgSrc;
        image.decoding = 'async';
        image.crossOrigin = 'Anonymous';
        image.onload = function onImageLoad() {
            if (!active || token !== imageToken || this !== pendingImage) return;
            const width = this.naturalWidth || this.width;
            const height = this.naturalHeight || this.height;
            this.onload = null;
            this.onerror = null;
            pendingImage = null;
            pendingSource = '';
            if (!width || !height) {
                useFallback(cfg.imgSrc);
                return;
            }
            loadedSource = cfg.imgSrc;
            prepareVisual(width, height, this);
        };
        image.onerror = function onImageError() {
            if (!active || token !== imageToken || this !== pendingImage) return;
            this.onload = null;
            this.onerror = null;
            pendingImage = null;
            pendingSource = '';
            useFallback(cfg.imgSrc);
        };
        image.src = cfg.imgSrc;
    }

    function restart(nextConfig) {
        if (!active) return;
        const next = nextConfig && typeof nextConfig === 'object' ? nextConfig : {};
        const previousSource = cfg.imgSrc;
        const mergedOrigin = next.origin && typeof next.origin === 'object'
            ? { ...cfg.origin, ...next.origin }
            : cfg.origin;
        cfg = normalizeConfig({ ...cfg, ...next, origin: mergedOrigin });

        if (pendingImage && cfg.imgSrc === pendingSource) return;
        if (cfg.imgSrc !== previousSource || cfg.imgSrc !== loadedSource) {
            loadConfiguredImage();
            return;
        }

        const nextVisualSignature = `${cfg.targetColor}:${cfg.intensity}:${cfg.saturationIncrease}:${cfg.brightnessShift}`;
        if (nextVisualSignature !== visualSignature) rebuildTargetCache();
        startCycle();
    }

    function handleVisibilityChange() {
        if (!active || reducedMotion || animationCompleted) return;
        const timestamp = now();
        if (isHidden()) {
            if (timerId !== null) {
                clearTimeout(timerId);
                timerId = null;
                remainingDelay = Math.max(0, remainingDelay - (timestamp - delayStartedAt));
                delayStartedAt = 0;
            }
            if (frameId !== null) {
                cancelAnimationFrame(frameId);
                frameId = null;
            }
            pausedAt = timestamp;
            return;
        }
        if (!animationStarted) {
            armDelay(remainingDelay);
            return;
        }
        if (pausedAt && startTimestamp) startTimestamp += timestamp - pausedAt;
        pausedAt = 0;
        scheduleFrame();
    }

    if (visibilityDocument && typeof visibilityDocument.addEventListener === 'function') {
        visibilityDocument.addEventListener('visibilitychange', handleVisibilityChange);
    }
    loadConfiguredImage();

    function diagnostics() {
        const framePixels = Math.max(0, Number(canvas.width) || 0) * Math.max(0, Number(canvas.height) || 0);
        const maskPixels = maskSurface ? maskSurface.width * maskSurface.height : 0;
        return {
            framePixels,
            maskPixels,
            fullSurfaceCount: FULL_SURFACE_COUNT,
            totalSurfacePixels: framePixels * FULL_SURFACE_COUNT + maskPixels,
            frameScheduled: frameId !== null,
            timerScheduled: timerId !== null,
            completed: animationCompleted
        };
    }

    function cleanup() {
        if (cleaned) return;
        cleaned = true;
        active = false;
        cancelScheduledWork();
        releasePendingImage();
        if (visibilityDocument && typeof visibilityDocument.removeEventListener === 'function') {
            visibilityDocument.removeEventListener('visibilitychange', handleVisibilityChange);
        }
        spreadField = null;
        maskImageData = null;
        previousMaskAlpha = null;
        baseSurface = null;
        targetSurface = null;
        revealSurface = null;
        maskSurface = null;
        baseContext = null;
        targetContext = null;
        revealContext = null;
        maskContext = null;
        clearContext(ctx, canvas.width, canvas.height);
    }

    cleanup.restart = restart;
    cleanup.getDiagnostics = diagnostics;
    return cleanup;
}

// New slides opt in. Earlier Color Spread slides keep the original renderer.
export const MOOD_PRESETS = Object.freeze({
    restore:   {name:'Bring to Life', filter:'grayscale(1)'},
    fade:      {name:'Fading Memory', filter:'grayscale(1)'},
    sunset:    {name:'Golden Sunset', filter:'sepia(.38) saturate(1.48) contrast(1.08)', wash:'#ff8524', mix:.19, light:'warm'},
    moon:      {name:'Moonlight', filter:'saturate(.45) brightness(.61) contrast(1.18)', wash:'#295293', mix:.36, light:'cool'},
    sepia:     {name:'Old Photograph', filter:'sepia(.87) contrast(.89) brightness(1.04)'},
    watercolor:{name:'Watercolor', filter:'grayscale(1)', flow:'watercolor', light:'soft'},
    dream:     {name:'Dream', filter:'saturate(.78) brightness(1.16) contrast(.85)', wash:'#ffe1fc', mix:.18, flow:'smoke', light:'soft'},
    dramatic:  {name:'Dramatic', filter:'contrast(1.37) saturate(1.42) brightness(.92)', flow:'ink'},
    night:     {name:'Day to Night',filter:'saturate(.58) brightness(.56) contrast(1.25)',wash:'#204985',mix:.31,night:true,light:'warm'},
    selective: {name:'Keep Color', filter:'grayscale(1)'},
    replace:   {name:'Replace Color'},
    tint:      {name:'Custom Tint'}
});

// Journey and Continuous share a palette of complete looks. Only the two
// looks on either side of the current playhead need full-size surfaces.
export const MOOD_LOOKS=Object.freeze({
    original:{name:'Original'},morning:{name:'Morning',filter:'brightness(1.11) saturate(1.05)',wash:'#ffda94',mix:.11},
    sunset:MOOD_PRESETS.sunset,moon:MOOD_PRESETS.moon,night:MOOD_PRESETS.night,
    fade:MOOD_PRESETS.fade,sepia:MOOD_PRESETS.sepia,dream:MOOD_PRESETS.dream,dramatic:MOOD_PRESETS.dramatic,
    warm:{name:'Warm',wash:'#ff981c',mix:.16,filter:'saturate(1.14)'},
    cool:{name:'Cool',wash:'#447cde',mix:.18,filter:'saturate(.9)'},
    dim:{name:'Dim',filter:'brightness(.91)'},bright:{name:'Bright',filter:'brightness(1.1)'}
});

function moodRegion(region){
    const w=region?.width,rows=region?.rows;
    if(!Number.isInteger(w)||w<1||w>384||!Array.isArray(rows)||!rows.length||rows.length>384)return null;
    if(!rows.every(row=>typeof row==='string'&&row.length===Math.ceil(w/4)&&/^[0-9a-f]+$/.test(row)))return null;
    return {width:w,rows:rows.slice()};
}

// Run on a small copy of the picture only when a user samples a color.
// Four-way flood fill compares to the seed so it cannot drift along gradients.
export function connectedMoodRegion(rgba,w,h,x,y,tolerance){
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||w>384||h<1||h>384||rgba?.length!==4*w*h)return null;
    const seed=Math.floor(clamp(x,0,1)*(w-1)+.5)+Math.floor(clamp(y,0,1)*(h-1)+.5)*w;
    const r=rgba[4*seed],g=rgba[4*seed+1],b=rgba[4*seed+2];
    if(!rgba[4*seed+3])return null;
    const area=new Uint8Array(w*h),queue=new Uint32Array(w*h);
    const limit=(4+clamp(tolerance,1,100)*2.2)**2;
    let next=0,size=0;
    function add(i){
        if(area[i])return;
        const p=i*4;
        if(!rgba[p+3]||(rgba[p]-r)**2+(rgba[p+1]-g)**2+(rgba[p+2]-b)**2>limit)return;
        area[i]=1;queue[size++]=i;
    }
    add(seed);
    while(next<size){
        const i=queue[next++];
        if(i%w)add(i-1);
        if(i%w<w-1)add(i+1);
        if(i>=w)add(i-w);
        if(i+w<area.length)add(i+w);
    }
    // Pack four pixels per hex digit. Short rows also fit Planner's setting limits.
    const rows=[];
    for(let j=0;j<h;j++){
        let row='';
        for(let i=0;i<w;i+=4){
            let bits=0;
            for(let k=0;k<4&&i+k<w;k++)bits|=area[j*w+i+k]<<k;
            row+=bits.toString(16);
        }
        rows.push(row);
    }
    return {width:w,rows};
}

export function paintMoodRegion(g,region,w,h){
    if(!region)return;
    const {rows,width}=region;
    g.save();g.fillStyle='#fff';g.beginPath();
    for(let y=0;y<rows.length;y++){
        let start=-1,bits=0;
        for(let x=0;x<=width;x++){
            if(x%4===0)bits=parseInt(rows[y][x/4],16);
            if(x<width&&(bits&1)){
                if(start<0)start=x;
            }else if(start>=0){
                g.rect(start*w/width,y*h/rows.length,(x-start)*w/width,h/rows.length);
                start=-1;
            }
            bits>>=1;
        }
    }
    g.fill();g.restore();
}

// Arc length keeps the speed independent of the user's drawing speed.
// A pixel is reached by the nearest passing section, then by lateral spread.
function pathField(field,w,h,path){
    const segments=[],aspect=w/h;
    let length=0;
    for(let i=2;i<path.length;i+=2){
        const a=path[i-2]*aspect,b=path[i-1],dx=path[i]*aspect-a,dy=path[i+1]-b;
        const size=Math.hypot(dx,dy);
        if(size<.0001)continue;
        segments.push({a,b,dx,dy,size,start:length});length+=size;
    }
    if(!length)return false;
    let far=0;
    const along=new Float32Array(field.length);
    for(let j=0,k=0;j<h;j++)for(let i=0;i<w;i++,k++){
        const x=aspect*i/Math.max(w-1,1),y=j/Math.max(h-1,1);
        let best=Infinity;
        for(const s of segments){
            const u=clamp(((x-s.a)*s.dx+(y-s.b)*s.dy)/(s.size*s.size),0,1);
            const d=(x-s.a-u*s.dx)**2+(y-s.b-u*s.dy)**2;
            if(d<best){best=d;along[k]=(s.start+s.size*u)/length;}
        }
        field[k]=Math.sqrt(best);far=Math.max(far,field[k]);
    }
    for(let k=0;k<field.length;k++)field[k]=.74*along[k]+.26*field[k]/(far||1);
    return true;
}

export function moodSequence(c){
    if(c.mode==='journey')return c.journey;
    if(c.cycle==='brightness')return ['dim','bright'];
    if(c.cycle==='color')return ['original','fade'];
    if(c.cycle==='alternate')return [c.cycleFrom,c.cycleTo];
    return ['warm','cool'];
}

export function moodPhase(c,time){
    const elapsed=Math.max(0,time-c.startDelay);
    let p;
    if(c.mode==='continuous')p=.5-.5*Math.cos(2*Math.PI*elapsed/c.period);
    else{
        p=clamp(elapsed/c.duration,0,1);
        const tail=moodTail(c);
        if(tail&&elapsed>c.duration)p=1-clamp(((elapsed-c.duration)/tail-.42)/.58,0,1);
    }
    return c.reverse?1-p:p;
}

function drawMoodLook(g,base,style,filter=''){
    const {width:w,height:h}=base;
    g.save();resetContext(g);g.clearRect(0,0,w,h);
    g.filter=((style.filter||'')+filter).trim()||'none';
    g.drawImage(base,0,0);g.filter='none';
    g.globalCompositeOperation='source-atop';
    if(style.wash){
        g.fillStyle=style.wash;g.globalAlpha=style.mix;g.fillRect(0,0,w,h);
    }
    if(style.night){
        const sky=g.createLinearGradient(0,0,0,h);
        sky.addColorStop(0,'#0c214c88');sky.addColorStop(.46,'#77b3ed26');sky.addColorStop(1,'#040e27a0');
        g.globalAlpha=1;g.fillStyle=sky;g.fillRect(0,0,w,h);
    }
    g.restore();
}

export function moodSettings(input={}) {
    const v=input||{}, n=(key,min,max,fallback)=>clamp(safeNumber(v[key],fallback),min,max);
    const color=(s,d)=>typeof s==='string'&&/^#[a-f0-9]{6}$/i.test(s)?s.toLowerCase():d;
    const preset=typeof v.preset==='string'&&Object.hasOwn(MOOD_PRESETS,v.preset)?v.preset:'restore',style=MOOD_PRESETS[preset];
    const points=[],strokes=[];
    for(const p of Array.isArray(v.points)?v.points.slice(0,8):[]){
        if(Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1]))points.push([clamp(p[0],0,1),clamp(p[1],0,1)]);
    }
    for(const s of Array.isArray(v.strokes)?v.strokes.slice(0,48):[]){
        if(!Array.isArray(s?.points))continue;
        const path=[];
        for(let i=0;i+1<s.points.length&&i<500;i+=2){
            const x=s.points[i],y=s.points[i+1];
            if(Number.isFinite(x)&&Number.isFinite(y))path.push(clamp(x,0,1),clamp(y,0,1));
        }
        if(path.length)strokes.push({size:clamp(safeNumber(s.size,12),1,60),erase:s.erase===true,points:path});
    }
    const known=id=>typeof id==='string'&&Object.hasOwn(MOOD_LOOKS,id);
    const journey=Array.isArray(v.journey)?v.journey.slice(0,6).filter(known):[];
    const path=[];
    if(Array.isArray(v.path))for(let i=0;i+1<v.path.length&&i<256;i+=2){
        if(Number.isFinite(v.path[i])&&Number.isFinite(v.path[i+1]))path.push(clamp(v.path[i],0,1),clamp(v.path[i+1],0,1));
    }
    const mode=v.originMode==='path'&&path.length>=4?'path':ORIGIN_MODES.includes(v.originMode)?v.originMode:'center';
    if(mode==='custom'&&!points.length)points.push([.5,.5]);
    return {
        moodVersion:1,preset,points,strokes,originMode:mode,path,region:moodRegion(v.region),
        mode:['journey','continuous'].includes(v.mode)?v.mode:'single',
        journey:journey.length>=2?journey:['morning','sunset','moon'],
        cycle:['warm','color','brightness','alternate'].includes(v.cycle)?v.cycle:'warm',
        cycleFrom:known(v.cycleFrom)?v.cycleFrom:'sunset',cycleTo:known(v.cycleTo)?v.cycleTo:'moon',
        period:n('period',1,60,6),keepUntilSlideEnd:v.keepUntilSlideEnd!==false,
        vignette:n('vignette',-100,100,0),vignetteSoftness:n('vignetteSoftness',5,100,70),
        focusX:n('focusX',0,1,.5),focusY:n('focusY',0,1,.5),
        flow:['smooth','watercolor','ink','smoke','waves'].includes(v.flow)?v.flow:style.flow||'smooth',
        light:['off','warm','cool','soft'].includes(v.light)?v.light:style.light||'off',
        sourceColor:color(v.sourceColor,'#dc2626'),targetColor:color(v.targetColor,'#f97316'),
        tolerance:n('tolerance',1,100,28),intensity:n('intensity',0,100,100),
        saturationIncrease:n('saturationIncrease',-100,100,0),brightnessShift:n('brightnessShift',-30,30,0),
        spreadSpeed:n('spreadSpeed',.5,2.5,1),softness:n('softness',5,60,26),lightStrength:n('lightStrength',0,100,35),
        startDelay:n('startDelay',0,86400,0),duration:n('duration',.1,86400,4),
        reverse:v.reverse===true,fitSlide:v.fitSlide===true,keepFinal:v.keepFinal!==false
    };
}

export function moodTail(c){
    return c.mode==='continuous'||c.keepFinal?0:c.fitSlide?Math.min(1,c.duration/2):1;
}
export function fitMood(c,seconds){
    const available=seconds-c.startDelay;
    return Math.max(.1,Number((available-(c.mode==='continuous'||c.keepFinal?0:Math.min(1,available/3))).toFixed(6)));
}
export function moodProgress(c,time){
    let t=clamp((time-c.startDelay)/c.duration,0,1);
    const after=time-(c.startDelay+c.duration),tail=moodTail(c);
    if(after>=0)t=1;
    if(tail&&after>0)t=1-clamp((after/tail-.42)/.58,0,1);
    if(c.reverse)t=1-t;
    return 1-Math.pow(1-t*t*(3-2*t),c.spreadSpeed);
}

export function moodBrush(g,strokes,w,h){
    g.save();
    g.lineJoin=g.lineCap='round';g.strokeStyle='#fff';
    for(const s of strokes){
        g.globalCompositeOperation=s.erase?'destination-out':'source-over';
        g.lineWidth=s.size*Math.min(w,h)/100;
        g.beginPath();g.moveTo(s.points[0]*w,s.points[1]*h);
        for(let i=2;i<s.points.length;i+=2)g.lineTo(s.points[i]*w,s.points[i+1]*h);
        if(s.points.length===2)g.lineTo(s.points[0]*w+.01,s.points[1]*h);
        g.stroke();
    }
    g.restore();
}

// One arrival time per mask pixel. The texture stays fixed as the front
// advances, including when scrubbing backwards or revisiting the slide.
function moodCell(i,j){
    let z=Math.imul(i,1597334677)^Math.imul(j,3812015801);
    z=Math.imul(z^(z>>>16),0x7feb352d);z=Math.imul(z^(z>>>15),0x846ca68b);
    return ((z^(z>>>16))>>>0)/2147483648-1;
}
function moodNoise(x,y){
    const a=Math.floor(x),b=Math.floor(y);
    const fx=x-a,fy=y-b,u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy);
    return ((1-u)*moodCell(a,b)+u*moodCell(a+1,b))*(1-v)+((1-u)*moodCell(a,b+1)+u*moodCell(a+1,b+1))*v;
}

export function moodField(w,h,c){
    const field=new Float32Array(w*h),mode=c.originMode;
    const origins=mode==='custom'?c.points:[[.5,.5]],aspect=w/h;
    const drawn=mode==='path'&&pathField(field,w,h,c.path);
    let max=drawn?1:0;
    if(!drawn)for(let j=0,k=0;j<h;j++)for(let i=0;i<w;i++,k++){
        const x=i/Math.max(1,w-1),y=j/Math.max(1,h-1);
        let d=Infinity;
        if(mode==='left')d=x;
        else if(mode==='right')d=1-x;
        else if(mode==='top')d=y;
        else if(mode==='bottom')d=1-y;
        else for(const p of origins)d=Math.min(d,Math.hypot((x-p[0])*aspect,y-p[1]));
        max=Math.max(max,d);field[k]=d;
    }
    let peak=0;
    for(let j=0,k=0;j<h;j++)for(let i=0;i<w;i++,k++){
        const x=i/Math.max(1,w-1),y=j/Math.max(1,h-1),d=field[k]/(max||1);
        let n=0;
        if(c.flow==='watercolor')n=.10*moodNoise(x*9,y*7)+.053*moodNoise(x*24,y*22)+.026*moodNoise(x*67,y*56);
        if(c.flow==='ink'){
            const warp=moodNoise(x*5,y*4);
            n=.18*warp+.085*moodNoise(x*14+warp*3,y*12-warp*2);
        }
        if(c.flow==='smoke')n=.13*moodNoise(x*8+1.6*Math.sin(y*9+x*6),y*2.6)+.06*Math.sin(27*x+8*y+4*Math.sin(9*y));
        if(c.flow==='waves')n=.061*Math.sin(15*y+4*x)+.035*Math.sin(16*x-7*y);
        field[k]=d+n*Math.min(1,d*3.5);peak=Math.max(peak,field[k]);
    }
    for(let k=0;k<field.length;k++)field[k]/=peak||1;
    return field;
}

// Build a color-distance matte using canvas blending only. This also works
// for local file images in browsers that prevent reading image pixels.
function replaceMoodColor(base,grade,work,temp,c){
    const {width:w,height:h}=base;
    const b=grade.getContext('2d'),g=work.getContext('2d');
    const ramp=.045+c.tolerance*.0037;
    g.save();resetContext(g);g.clearRect(0,0,w,h);g.drawImage(base,0,0);
    g.globalCompositeOperation='difference';g.fillStyle=c.sourceColor;g.fillRect(0,0,w,h);g.restore();
    temp.save();resetContext(temp);temp.clearRect(0,0,w,h);
    temp.filter='grayscale(1) brightness('+(.5/ramp)+') contrast(4)';
    temp.drawImage(work,0,0);temp.restore();
    // Retain the brightness detail of the original under the new pigment.
    g.save();resetContext(g);g.clearRect(0,0,w,h);g.drawImage(base,0,0);
    g.globalCompositeOperation='color';g.fillStyle=c.targetColor;g.fillRect(0,0,w,h);
    g.globalCompositeOperation='source-over';g.globalAlpha=.28;g.fillRect(0,0,w,h);g.globalAlpha=1;
    g.globalCompositeOperation='multiply';g.filter='invert(1)';g.drawImage(temp.canvas,0,0);g.restore();
    b.save();resetContext(b);b.clearRect(0,0,w,h);b.drawImage(base,0,0);
    b.globalCompositeOperation='multiply';b.drawImage(temp.canvas,0,0);
    b.globalCompositeOperation='lighter';b.drawImage(work,0,0);
    b.globalCompositeOperation='destination-in';b.drawImage(base,0,0);b.restore();
}

function mountMood(canvas,ctx,config){
    const doc=canvas.ownerDocument||document,preview=!!config.moodPreview;
    const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    const clock=preview?null:config.playbackClock;
    let c=moodSettings(config),resource,disposed=false,ready=false,playing=!preview;
    let base,grade,work,mask,maskData,lightData,area,field;
    let sequence=[],pair=-1,shade=null;
    const follow=()=>c.mode==='continuous'?c.keepUntilSlideEnd:c.fitSlide;
    // Narration metadata may arrive after playback starts. Keep cycling
    // until the host supplies an end time or releases this layer.
    const openEnded=()=>!preview&&c.mode==='continuous'&&c.keepUntilSlideEnd&&!(clock?.getDuration?.(true)>0);
    let fieldKey='',gradeKey='',frame=null,timer=null,epoch=0,time=0,last=-Infinity,hiddenAt=null;
    const end=()=>c.startDelay+c.duration,total=()=>end()+moodTail(c);
    function surface(w,h){
        const result=doc.createElement('canvas');
        result.width=w;result.height=h;
        return result;
    }
    function buildGrade(){
        const {width:w,height:h}=base,b=grade.getContext('2d'),g=work.getContext('2d');
        const style=MOOD_PRESETS[c.preset];
        b.save();resetContext(b);b.clearRect(0,0,w,h);
        if(c.preset==='replace'){
            replaceMoodColor(base,grade,work,ctx,c);
        }else{
            drawMoodLook(b,base,style);
            if(c.preset==='tint'){
                b.globalCompositeOperation='color';b.fillStyle=c.targetColor;b.fillRect(0,0,w,h);
                b.globalCompositeOperation='destination-in';b.drawImage(base,0,0);
            }
        }
        b.restore();
        if(c.saturationIncrease||c.brightnessShift){
            g.save();resetContext(g);g.clearRect(0,0,w,h);
            g.filter='saturate('+(100+c.saturationIncrease)+'%) brightness('+(100+c.brightnessShift)+'%)';
            g.drawImage(grade,0,0);g.restore();
            b.clearRect(0,0,w,h);b.drawImage(work,0,0);
        }
        area=null;
        if(c.region||c.strokes.length||c.intensity<100){
            g.save();resetContext(g);g.clearRect(0,0,w,h);
            if(c.region||c.strokes.length){
                paintMoodRegion(g,c.region,w,h);
                moodBrush(g,c.strokes,w,h);
                if(c.preset==='selective'){
                    g.globalCompositeOperation='xor';g.fillStyle='#fff';g.fillRect(0,0,w,h);
                }
                const m=mask.getContext('2d');
                m.clearRect(0,0,mask.width,mask.height);
                // Read the brush only, never the photograph.
                paintMoodRegion(m,c.region,mask.width,mask.height);
                moodBrush(m,c.strokes,mask.width,mask.height);
                area=m.getImageData(0,0,mask.width,mask.height).data;
            }else{
                g.fillStyle='#fff';g.fillRect(0,0,w,h);
            }
            g.restore();
            // Crossfade premultiplied layers so a translucent foreground
            // stays equally translucent after a partial grade.
            ctx.save();resetContext(ctx);ctx.clearRect(0,0,w,h);ctx.drawImage(base,0,0);
            ctx.globalCompositeOperation='destination-out';ctx.globalAlpha=c.intensity/100;
            ctx.drawImage(work,0,0);ctx.restore();
            b.save();resetContext(b);b.globalCompositeOperation='destination-in';
            b.globalAlpha=c.intensity/100;b.drawImage(work,0,0);
            b.globalCompositeOperation='lighter';b.globalAlpha=1;b.drawImage(canvas,0,0);b.restore();
        }
    }
    function sequenceView(layer,id){
        const {width:w,height:h}=base,g=layer.getContext('2d');
        const tune=' saturate('+(100+c.saturationIncrease)+'%) brightness('+(100+c.brightnessShift)+'%)';
        drawMoodLook(g,base,MOOD_LOOKS[id],tune);
        if(!c.region&&!c.strokes.length&&c.intensity===100)return;
        ctx.save();resetContext(ctx);ctx.clearRect(0,0,w,h);ctx.drawImage(base,0,0);
        ctx.globalCompositeOperation='destination-out';ctx.globalAlpha=c.intensity/100;
        ctx.drawImage(mask,0,0,w,h);ctx.restore();
        g.save();resetContext(g);g.globalCompositeOperation='destination-in';
        g.globalAlpha=c.intensity/100;g.drawImage(mask,0,0,w,h);
        g.globalCompositeOperation='lighter';g.globalAlpha=1;g.drawImage(canvas,0,0);g.restore();
    }
    function showSequence(p){
        const k=p*(sequence.length-1),index=Math.min(sequence.length-2,Math.floor(k));
        if(pair!==index){
            if(index===pair+1&&pair>=0){
                [grade,work]=[work,grade];sequenceView(work,sequence[index+1]);
            }else if(index===pair-1){
                [grade,work]=[work,grade];sequenceView(grade,sequence[index]);
            }else{
                sequenceView(grade,sequence[index]);sequenceView(work,sequence[index+1]);
            }
            pair=index;
        }
        const x=k-index,t=x*x*(3-2*x);
        ctx.save();resetContext(ctx);ctx.clearRect(0,0,base.width,base.height);
        ctx.globalAlpha=1-t;ctx.drawImage(grade,0,0);
        ctx.globalCompositeOperation='lighter';ctx.globalAlpha=t;ctx.drawImage(work,0,0);
        ctx.restore();
    }
    function prepare(){
        if(!ready)return;
        const next=JSON.stringify([c.mode,c.preset,c.intensity,c.targetColor,c.sourceColor,c.tolerance,c.saturationIncrease,
            c.brightnessShift,c.strokes,c.region,c.journey,c.cycle,c.cycleFrom,c.cycleTo]);
        if(next!==gradeKey){
            pair=-1;gradeKey=next;
            if(c.mode==='single')buildGrade();
            else{
                sequence=moodSequence(c);
                const m=mask.getContext('2d'),w=mask.width,h=mask.height;
                m.clearRect(0,0,w,h);
                if(c.region||c.strokes.length){
                    paintMoodRegion(m,c.region,w,h);moodBrush(m,c.strokes,w,h);
                }else m.fillRect(0,0,w,h);
            }
        }
        shade=null;
        if(c.vignette){
            const {width:w,height:h}=base,x=c.focusX*w,y=c.focusY*h;
            const r=Math.hypot(Math.max(x,w-x),Math.max(y,h-y));
            shade=ctx.createRadialGradient(x,y,r*(1-c.vignetteSoftness/100)*.87,x,y,r);
            shade.addColorStop(0,'transparent');
            shade.addColorStop(1,c.vignette<0?'#030715':'#fff9e8');
        }
        const layout=JSON.stringify([c.originMode,c.points,c.flow,c.path]);
        if(c.mode==='single'&&layout!==fieldKey){field=moodField(mask.width,mask.height,c);fieldKey=layout;}
        const rgb={warm:[255,185,74],cool:[115,200,255],soft:[255,248,230],off:[0,0,0]}[c.light];
        for(let i=0;i<lightData.data.length;i+=4){
            lightData.data[i]=rgb[0];lightData.data[i+1]=rgb[1];lightData.data[i+2]=rgb[2];
        }
    }
    function renderMood(p,original=false){
        const {width:w,height:h}=base;
        const restore=c.preset==='restore'||c.preset==='watercolor';
        const a=restore?grade:base,b=restore?base:grade;
        ctx.save();resetContext(ctx);ctx.clearRect(0,0,w,h);
        if(original||p<=0||p>=1){
            ctx.drawImage(original?base:p<=0?a:b,0,0);ctx.restore();return;
        }
        const feather=.012+c.softness*.0033;
        const front=p*(1+feather*2);
        const glow=c.light!=='off'&&c.lightStrength>0&&c.intensity>0;
        const strength=c.lightStrength*c.intensity*.018;
        const m=mask.getContext('2d'),g=work.getContext('2d');
        for(let k=0,i=3;k<field.length;k++,i+=4){
            const x=clamp((front-field[k])/(feather*2),0,1);
            const t=x*x*(3-2*x);
            maskData.data[i]=t*255;
            if(glow){
                const s=area?(c.preset==='selective'?1-area[i]/255:area[i]/255):1;
                lightData.data[i]=4*t*(1-t)*strength*s;
            }
        }
        m.putImageData(maskData,0,0);
        ctx.drawImage(a,0,0);
        ctx.globalCompositeOperation='destination-out';ctx.drawImage(mask,0,0,w,h);
        g.save();resetContext(g);g.clearRect(0,0,w,h);g.drawImage(b,0,0);
        g.globalCompositeOperation='destination-in';g.drawImage(mask,0,0,w,h);g.restore();
        ctx.globalCompositeOperation='lighter';ctx.drawImage(work,0,0);
        if(glow){
            m.putImageData(lightData,0,0);
            ctx.globalCompositeOperation='source-atop';ctx.drawImage(mask,0,0,w,h);
        }
        ctx.restore();
    }
    function renderLook(p){
        if(c.mode==='single')renderMood(p);else showSequence(p);
        if(shade&&p>0){
            ctx.save();resetContext(ctx);ctx.globalCompositeOperation='source-atop';
            ctx.globalAlpha=Math.abs(c.vignette)*.01*p;ctx.fillStyle=shade;
            ctx.fillRect(0,0,base.width,base.height);ctx.restore();
        }
    }
    function draw(t,original=false){
        if(!ready||disposed)return;
        time=clamp(t,0,openEnded()?Infinity:total());
        if(original)renderMood(0,true);
        else if(reduced?.matches&&!preview)renderLook(c.reverse?0:1);
        else renderLook(c.mode==='single'?moodProgress(c,time):moodPhase(c,time));
        config.onMoodTime?.(time,playing);
    }
    function cancel(){
        if(frame!==null)cancelAnimationFrame(frame);
        if(timer!==null)clearTimeout(timer);
        frame=timer=null;
    }
    function schedule(wait=0){
        if(disposed||!playing||!ready||doc.hidden||frame!==null||timer!==null)return;
        if(wait>.04)timer=setTimeout(wake,1000*Math.min(clock ? .16 : 60,wait));
        else frame=requestAnimationFrame(tick);
    }
    function wake(){timer=null;schedule();}
    function tick(now){
        frame=null;
        if(disposed||!playing||doc.hidden)return;
        if(now-last<1000/TARGET_FPS-.5){schedule();return;}
        last=now;
        if(clock?.isRunning?.()===false){schedule(.1);return;}
        const t=clock?.getTime?clock.getTime(now,true):(now-epoch)/1000;
        if(follow()&&clock){
            const duration=clock.getDuration?.(true);
            if(Number.isFinite(duration)&&duration>0)c.duration=fitMood(c,duration);
        }
        if(t<c.startDelay){
            if(time>c.startDelay)draw(t);
            time=Math.max(0,t);config.onMoodTime?.(time,true);
            schedule(preview?0:c.startDelay-t);return;
        }
        if((t>=total()&&!openEnded())||(!preview&&reduced?.matches)){
            playing=false;draw(total());return;
        }
        const hold=end()+.42*moodTail(c);
        if(t>=end()&&t<hold){
            if(time<end()||time>=hold)draw(t);
            time=t;config.onMoodTime?.(t,true);schedule(preview?0:hold-t);return;
        }
        if(t!==time)draw(t);
        schedule();
    }
    function play(offset=0){
        if(disposed)return;
        cancel();playing=true;last=-Infinity;
        const wait=clock||preview?0:clamp(safeNumber(config.playbackStartDelayMs,0),0,60000);
        epoch=performance.now()-offset*1000+wait;
        draw(offset);
        if(!preview&&reduced?.matches){playing=false;return;}
        schedule(!preview&&!clock?c.startDelay+wait/1000-offset:0);
    }
    function pause(){
        cancel();playing=false;config.onMoodTime?.(time,false);
    }
    function visibility(){
        if(doc.hidden){hiddenAt=performance.now();cancel();}
        else{
            if(hiddenAt!==null)epoch+=performance.now()-hiddenAt;
            hiddenAt=null;schedule();
        }
    }
    function loaded(ok){
        if(disposed)return;
        const img=resource?.image;
        if(img&&!resource.isPreloaded)img.onload=img.onerror=null;
        const {width:w,height:h}=calculateCappedSize(ok?img.naturalWidth||img.width:960,ok?img.naturalHeight||img.height:540);
        const size=calculateMaskSize(w,h);
        canvas.width=w;canvas.height=h;
        base=surface(w,h);grade=surface(w,h);work=surface(w,h);mask=surface(size.width,size.height);
        const m=mask.getContext('2d');
        maskData=m.createImageData(size.width,size.height);
        lightData=m.createImageData(size.width,size.height);
        if(ok)base.getContext('2d').drawImage(img,0,0,w,h);
        else if(config.imgSrc)config.onError?.();
        else fillFallbackScene(base.getContext('2d'),w,h,true,normalizeConfig({}));
        resource=null;ready=true;prepare();config.onResize?.(canvas);
        if(playing)play(time);else draw(time);
        config.onReady?.();
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;cancel();doc.removeEventListener('visibilitychange',visibility);
        if(resource?.image&&!resource.isPreloaded)resource.image.onload=resource.image.onerror=null;
        for(const layer of [base,grade,work,mask])if(layer)layer.width=layer.height=1;
        base=grade=mask=work=resource=maskData=lightData=field=area=null;
    }
    cleanup.restart=settings=>{
        if(disposed)return;
        c=moodSettings({...c,...settings});prepare();play(0);
    };
    cleanup.pause=pause;cleanup.play=play;
    cleanup.seek=t=>{if(!disposed){pause();draw(t);}};
    cleanup.inspect=()=>{if(!disposed){pause();draw(time,true);}};
    cleanup.compare=x=>{
        if(disposed||!ready)return;
        pause();
        // The original is the end of a restore. Compare the two different
        // looks even if that means showing the grayscale starting frame.
        const restore=c.mode==='single'&&['restore','watercolor'].includes(c.preset);
        renderLook(c.mode==='single'?(restore?0:1):(c.reverse?0:1));
        const cut=Math.round(clamp(x,0,1)*base.width);
        ctx.save();resetContext(ctx);ctx.beginPath();ctx.rect(0,0,cut,base.height);ctx.clip();
        ctx.clearRect(0,0,base.width,base.height);ctx.drawImage(base,0,0);ctx.restore();
    };
    cleanup.focus=(x,y)=>{
        if(disposed||!ready)return;
        c.focusX=x;c.focusY=y;prepare();renderLook(1);
    };
    cleanup.getDiagnostics=()=>({
        framePixels:canvas.width*canvas.height,maskPixels:mask?mask.width*mask.height:0,fullSurfaceCount:FULL_SURFACE_COUNT,
        totalSurfacePixels:canvas.width*canvas.height*FULL_SURFACE_COUNT+(mask?mask.width*mask.height:0),
        frameScheduled:frame!==null,timerScheduled:timer!==null,completed:ready&&!playing&&!openEnded()&&time>=total()
    });
    doc.addEventListener('visibilitychange',visibility);
    resource=config.imgSrc?createEffectImage(config,config.imgSrc):null;
    if(!resource?.image)loaded(false);
    else if(resource.isPreloaded)loaded(true);
    else{
        resource.image.onload=()=>loaded(true);resource.image.onerror=()=>loaded(false);
        resource.image.src=config.imgSrc;
    }
    return cleanup;
}

export function mount(canvas, ctx, config) {
    if(config?.moodVersion===1)return mountMood(canvas,ctx,config);
    return mountPlannerTimedEffect(plannerUntimedMount, canvas, ctx, config);
}
