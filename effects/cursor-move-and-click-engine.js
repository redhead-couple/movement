import { createEffectImage, mountPlannerTimedEffect, plannerEffectDuration } from './effect-media.js';

export const MAX_TOTAL_SURFACE_PIXELS = 2073600;
export const CURSOR_CELL_SIZE = 160;
export const CURSOR_VARIANT_COUNT = 2;
export const CURSOR_ATLAS_PIXELS = CURSOR_CELL_SIZE * CURSOR_CELL_SIZE * CURSOR_VARIANT_COUNT;
export const MAX_ANIMATED_PIXELS = Math.floor((MAX_TOTAL_SURFACE_PIXELS - CURSOR_ATLAS_PIXELS) / 2);
export const MAX_ANIMATED_DIMENSION = 4096;
export const TARGET_FPS = 30;
export const MAX_REPEATED_OBJECTS = 1;

export const HAND_LEAD_SECONDS = 0.15;
export const CLICK_PRESS_SECONDS = 0.15;
export const HIGHLIGHT_SECONDS = 0.7;
export const POST_CLICK_HOLD_SECONDS = 0.4;
export const FADE_OUT_SECONDS = 0.3;

export const DEFAULTS = Object.freeze({
    startDelay: 0.4,
    movementDuration: 1.2,
    highlightColor: '#38bdf8',
    highlightSize: 96,
    highlightDuration: HIGHLIGHT_SECONDS,
    disappearAfterClick: true,
    startPosition: Object.freeze({ x: 0.14, y: 0.82 }),
    clickPosition: Object.freeze({ x: 0.68, y: 0.48 }),
    imgSrc: ''
});

export const schema = {
    startDelay: { type: 'number', min: 0, max: 86400, step: 0.1, default: DEFAULTS.startDelay, label: 'Delay before movement (s)' },
    movementDuration: { type: 'number', min: 0.4, max: 4, step: 0.1, default: DEFAULTS.movementDuration, label: 'Movement duration (s)' },
    highlightColor: { type: 'color', default: DEFAULTS.highlightColor, label: 'Highlight color' },
    highlightSize: { type: 'number', min: 40, max: 240, step: 4, default: DEFAULTS.highlightSize, label: 'Highlight size (px)' },
    highlightDuration: { type: 'number', min: 0.2, max: 3, step: 0.1, default: DEFAULTS.highlightDuration, label: 'Highlight duration (s)' },
    disappearAfterClick: { type: 'boolean', default: DEFAULTS.disappearAfterClick, label: 'Disappear after click' },
    startPosition: { type: 'point', default: DEFAULTS.startPosition, label: 'Cursor starting position' },
    clickPosition: { type: 'point', default: DEFAULTS.clickPosition, label: 'Click position' },
    imgSrc: { type: 'string', hidden: true, default: DEFAULTS.imgSrc },
    layerPlacement: { type: 'string', hidden: true, default: 'background' }
};

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function safeNumber(value, fallback) {
    if (value === null || value === '' || typeof value === 'boolean') return fallback;
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

function normalizePoint(value, fallback) {
    const point = value && typeof value === 'object' ? value : {};
    return {
        x: clamp(safeNumber(point.x, fallback.x), 0.01, 0.99),
        y: clamp(safeNumber(point.y, fallback.y), 0.01, 0.99)
    };
}

function normalizeColor(value) {
    const color = typeof value === 'string' ? value.trim() : '';
    return /^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULTS.highlightColor;
}

export function normalizeConfig(config) {
    const input = config && typeof config === 'object' ? config : {};
    return {
        startDelay: clamp(safeNumber(input.startDelay, DEFAULTS.startDelay), 0, 86400),
        movementDuration: clamp(safeNumber(input.movementDuration, DEFAULTS.movementDuration), 0.4, 4),
        highlightColor: normalizeColor(input.highlightColor),
        highlightSize: Math.round(clamp(safeNumber(input.highlightSize, DEFAULTS.highlightSize), 40, 240)),
        highlightDuration: clamp(safeNumber(input.highlightDuration, DEFAULTS.highlightDuration), 0.2, 3),
        disappearAfterClick: typeof input.disappearAfterClick === 'boolean'
            ? input.disappearAfterClick
            : DEFAULTS.disappearAfterClick,
        startPosition: normalizePoint(input.startPosition, DEFAULTS.startPosition),
        clickPosition: normalizePoint(input.clickPosition, DEFAULTS.clickPosition),
        imgSrc: typeof input.imgSrc === 'string' ? input.imgSrc.trim() : DEFAULTS.imgSrc,
        layerPlacement: input.layerPlacement === 'foreground' ? 'foreground' : 'background',
        preloadedImages: input.preloadedImages && typeof input.preloadedImages.get === 'function' ? input.preloadedImages : new Map(),
        onResize: typeof input.onResize === 'function' ? input.onResize : null
    };
}

export function calculateCappedSize(sourceWidth, sourceHeight) {
    const width = Math.max(1, Math.floor(safeNumber(sourceWidth, 1920)));
    const height = Math.max(1, Math.floor(safeNumber(sourceHeight, 1080)));
    const pixelScale = Math.sqrt(MAX_ANIMATED_PIXELS / (width * height));
    const scale = Math.min(
        1,
        pixelScale,
        MAX_ANIMATED_DIMENSION / width,
        MAX_ANIMATED_DIMENSION / height
    );
    return {
        width: Math.max(1, Math.floor(width * scale)),
        height: Math.max(1, Math.floor(height * scale))
    };
}

function easeInOutCubic(value) {
    return value < 0.5
        ? 4 * value * value * value
        : 1 - Math.pow(-2 * value + 2, 3) / 2;
}

function easeOutCubic(value) {
    const inverse = 1 - value;
    return 1 - inverse * inverse * inverse;
}

function createCursorAtlas() {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const atlas = document.createElement('canvas');
    atlas.width = CURSOR_CELL_SIZE * CURSOR_VARIANT_COUNT;
    atlas.height = CURSOR_CELL_SIZE;
    const atlasContext = atlas.getContext('2d', { alpha: true });
    if (!atlasContext) return null;

    atlasContext.lineJoin = 'round';
    atlasContext.lineCap = 'round';
    atlasContext.fillStyle = '#ffffff';
    atlasContext.strokeStyle = '#111827';
    atlasContext.lineWidth = 8;

    atlasContext.beginPath();
    atlasContext.moveTo(24, 16);
    atlasContext.lineTo(24, 119);
    atlasContext.lineTo(50, 94);
    atlasContext.lineTo(68, 137);
    atlasContext.lineTo(91, 127);
    atlasContext.lineTo(72, 86);
    atlasContext.lineTo(111, 85);
    atlasContext.closePath();
    atlasContext.fill();
    atlasContext.stroke();

    atlasContext.save();
    atlasContext.translate(CURSOR_CELL_SIZE, 0);
    atlasContext.beginPath();
    atlasContext.moveTo(52, 72);
    atlasContext.lineTo(52, 24);
    atlasContext.bezierCurveTo(52, 15, 65, 15, 65, 24);
    atlasContext.lineTo(65, 61);
    atlasContext.lineTo(65, 48);
    atlasContext.bezierCurveTo(65, 39, 78, 39, 78, 48);
    atlasContext.lineTo(78, 61);
    atlasContext.lineTo(78, 52);
    atlasContext.bezierCurveTo(78, 43, 91, 43, 91, 52);
    atlasContext.lineTo(91, 65);
    atlasContext.lineTo(91, 58);
    atlasContext.bezierCurveTo(91, 49, 104, 49, 104, 58);
    atlasContext.lineTo(104, 89);
    atlasContext.bezierCurveTo(104, 119, 88, 140, 61, 140);
    atlasContext.bezierCurveTo(43, 140, 32, 130, 24, 116);
    atlasContext.lineTo(11, 92);
    atlasContext.bezierCurveTo(7, 84, 10, 75, 18, 72);
    atlasContext.bezierCurveTo(24, 69, 30, 72, 35, 78);
    atlasContext.lineTo(45, 91);
    atlasContext.lineTo(45, 72);
    atlasContext.closePath();
    atlasContext.fill();
    atlasContext.stroke();
    atlasContext.restore();
    return atlas;
}

function plannerUntimedMount(canvas, ctx, config) {
    let active = true;
    let cleaned = false;
    let cfg = normalizeConfig(config);
    let cursorAtlas = null;
    let cachedSurface = null;
    let image = null;
    let imageToken = 0;
    let loadedSource = '';
    let pendingSource = '';
    let frameId = null;
    let timerId = null;
    let delayStartedAt = 0;
    let remainingDelay = 0;
    let animationStarted = false;
    let animationCompleted = false;
    let startTimestamp = 0;
    let lastPaintTimestamp = 0;
    let pausedAt = 0;
    const frameInterval = 1000 / TARGET_FPS;
    const visibilityDocument = typeof document !== 'undefined' ? document : null;
    const reducedMotion = typeof matchMedia === 'function'
        && matchMedia('(prefers-reduced-motion: reduce)').matches;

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

    function releasePendingImage() {
        imageToken += 1;
        if (image) {
            image.onload = null;
            image.onerror = null;
            image = null;
        }
        pendingSource = '';
    }

    function clearCanvas() {
        ctx.save();
        if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.restore();
    }

    function notifyResize() {
        if (typeof cfg.onResize === 'function') cfg.onResize(canvas);
    }

    function prepareSurface(width, height) {
        const size = calculateCappedSize(width, height);
        canvas.width = size.width;
        canvas.height = size.height;
        cursorAtlas = createCursorAtlas();
        clearCanvas();
        notifyResize();
    }

    function drawCursor(variantIndex, x, y, size, alpha) {
        if (!cursorAtlas || alpha <= 0) return;
        const scale = size / CURSOR_CELL_SIZE;
        const hotspotX = variantIndex === 0 ? 24 : 52;
        const hotspotY = variantIndex === 0 ? 16 : 18;
        ctx.globalAlpha = alpha;
        ctx.drawImage(
            cursorAtlas,
            variantIndex * CURSOR_CELL_SIZE,
            0,
            CURSOR_CELL_SIZE,
            CURSOR_CELL_SIZE,
            x - hotspotX * scale,
            y - hotspotY * scale,
            size,
            size
        );
    }

    function renderFrame(elapsedSeconds, reducedStatic = false) {
        clearCanvas();
        if (cachedSurface && cfg.layerPlacement !== 'foreground') {
            ctx.save();
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
            ctx.drawImage(cachedSurface, 0, 0);
            ctx.restore();
        }

        const startX = cfg.startPosition.x * canvas.width;
        const startY = cfg.startPosition.y * canvas.height;
        const clickX = cfg.clickPosition.x * canvas.width;
        const clickY = cfg.clickPosition.y * canvas.height;
        const moveProgress = clamp(elapsedSeconds / cfg.movementDuration, 0, 1);
        const easedMove = easeInOutCubic(moveProgress);
        const cursorX = startX + (clickX - startX) * easedMove;
        const cursorY = startY + (clickY - startY) * easedMove;
        const handStart = Math.max(0, cfg.movementDuration - HAND_LEAD_SECONDS);
        const handBlend = clamp((elapsedSeconds - handStart) / Math.min(0.08, HAND_LEAD_SECONDS), 0, 1);
        const pressProgress = clamp((elapsedSeconds - cfg.movementDuration) / CLICK_PRESS_SECONDS, 0, 1);
        const isPressing = elapsedSeconds >= cfg.movementDuration
            && elapsedSeconds <= cfg.movementDuration + CLICK_PRESS_SECONDS;
        const pressScale = isPressing ? 1 - Math.sin(pressProgress * Math.PI) * 0.14 : 1;
        const fadeStart = cfg.movementDuration + CLICK_PRESS_SECONDS + POST_CLICK_HOLD_SECONDS;
        const cursorAlpha = cfg.disappearAfterClick
            ? 1 - clamp((elapsedSeconds - fadeStart) / FADE_OUT_SECONDS, 0, 1)
            : 1;
        const cursorSize = clamp(Math.min(canvas.width, canvas.height) * 0.092, 54, 94) * pressScale;
        const ringProgress = reducedStatic
            ? 0.58
            : clamp((elapsedSeconds - cfg.movementDuration) / cfg.highlightDuration, 0, 1);

        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        if ((elapsedSeconds >= cfg.movementDuration && ringProgress < 1) || reducedStatic) {
            const designScale = Math.min(canvas.width / 1920, canvas.height / 1080);
            const finalRadius = cfg.highlightSize * Math.max(0.45, designScale) * 0.5;
            ctx.globalAlpha = reducedStatic ? 0.7 : 1 - ringProgress;
            ctx.strokeStyle = cfg.highlightColor;
            ctx.lineWidth = Math.max(3, 6 * Math.max(0.45, designScale));
            ctx.beginPath();
            ctx.arc(clickX, clickY, finalRadius * (0.24 + easeOutCubic(ringProgress) * 0.76), 0, Math.PI * 2);
            ctx.stroke();
        }

        if (cursorAlpha > 0) {
            drawCursor(0, cursorX, cursorY, cursorSize, cursorAlpha * (1 - handBlend));
            drawCursor(1, cursorX, cursorY, cursorSize, cursorAlpha * handBlend);
        }
        ctx.restore();
    }

    function cycleDuration() {
        const ringEnd = cfg.movementDuration + cfg.highlightDuration;
        const holdEnd = cfg.movementDuration + CLICK_PRESS_SECONDS + POST_CLICK_HOLD_SECONDS;
        return Math.max(ringEnd, holdEnd + (cfg.disappearAfterClick ? FADE_OUT_SECONDS : 0));
    }

    function scheduleFrame() {
        if (!active || frameId !== null || isHidden()) return;
        frameId = requestAnimationFrame(tick);
    }

    function tick(timestamp) {
        frameId = null;
        if (!active || isHidden()) return;
        if (!startTimestamp) startTimestamp = timestamp;
        const elapsedMs = Math.max(0, timestamp - startTimestamp);
        const elapsedSeconds = elapsedMs / 1000 * (plannerEffectDuration(config) ? cycleDuration() / plannerEffectDuration(config) : 1);
        const completed = elapsedSeconds >= cycleDuration();
        if (!lastPaintTimestamp || timestamp - lastPaintTimestamp >= frameInterval || completed) {
            renderFrame(completed ? cycleDuration() : elapsedSeconds);
            lastPaintTimestamp = timestamp;
        }
        if (!completed) scheduleFrame();
        else animationCompleted = true;
    }

    function startAnimation() {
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
            startAnimation();
            return;
        }
        delayStartedAt = performance.now();
        timerId = setTimeout(startAnimation, remainingDelay);
    }

    function startCycle() {
        cancelScheduledWork();
        animationStarted = false;
        animationCompleted = false;
        startTimestamp = 0;
        lastPaintTimestamp = 0;
        pausedAt = 0;
        if (reducedMotion) {
            renderFrame(cfg.movementDuration + cfg.highlightDuration * 0.58, true);
            animationCompleted = true;
            return;
        }
        renderFrame(0);
        armDelay(cfg.startDelay * 1000);
    }

    function rasterizeLoadedImage(loadedImage, token) {
        if (!active || token !== imageToken) return;
        const sourceWidth = loadedImage.naturalWidth || loadedImage.width;
        const sourceHeight = loadedImage.naturalHeight || loadedImage.height;
        if (!sourceWidth || !sourceHeight) {
            cachedSurface = null;
            prepareSurface(1920, 1080);
            startCycle();
            return;
        }
        const size = calculateCappedSize(sourceWidth, sourceHeight);
        const surface = document.createElement('canvas');
        surface.width = size.width;
        surface.height = size.height;
        const surfaceContext = surface.getContext('2d', { alpha: true });
        if (!surfaceContext) {
            cachedSurface = null;
            prepareSurface(sourceWidth, sourceHeight);
            startCycle();
            return;
        }
        surfaceContext.drawImage(loadedImage, 0, 0, size.width, size.height);
        cachedSurface = surface;
        canvas.width = size.width;
        canvas.height = size.height;
        loadedSource = cfg.imgSrc;
        pendingSource = '';
        loadedImage.onload = null;
        loadedImage.onerror = null;
        image = null;
        clearCanvas();
        notifyResize();
        startCycle();
    }

    function loadConfiguredImage() {
        cancelScheduledWork();
        releasePendingImage();
        cachedSurface = null;
        loadedSource = '';
        const currentWidth = Math.max(0, Number(canvas.width) || 0);
        const currentHeight = Math.max(0, Number(canvas.height) || 0);
        const intentionalSize = currentWidth > 320 && currentHeight > 180;
        prepareSurface(intentionalSize ? currentWidth : 1920, intentionalSize ? currentHeight : 1080);
        if (cfg.layerPlacement === 'foreground' || !cfg.imgSrc || typeof Image !== 'function') {
            startCycle();
            return;
        }
        const token = imageToken;
        const imageResource = createEffectImage(cfg, cfg.imgSrc);
        if (imageResource.isPreloaded) {
            image = imageResource.image;
            pendingSource = cfg.imgSrc;
            rasterizeLoadedImage(imageResource.image, token);
            return;
        }
        image = imageResource.image;
        pendingSource = cfg.imgSrc;
        image.decoding = 'async';
        image.crossOrigin = 'Anonymous';
        image.onload = function onImageLoad() {
            rasterizeLoadedImage(this, token);
        };
        image.onerror = function onImageError() {
            if (!active || token !== imageToken) return;
            this.onload = null;
            this.onerror = null;
            image = null;
            pendingSource = '';
            cachedSurface = null;
            startCycle();
        };
        image.src = cfg.imgSrc;
    }

    function restart(nextConfig) {
        if (!active) return;
        const previousSource = cfg.imgSrc;
        const previousPlacement = cfg.layerPlacement;
        cfg = normalizeConfig({ ...cfg, ...(nextConfig || {}) });
        if (cfg.layerPlacement === 'foreground') {
            if (previousPlacement !== 'foreground' || image || cachedSurface) loadConfiguredImage();
            else startCycle();
            return;
        }
        if (image && cfg.imgSrc === pendingSource) return;
        if (previousPlacement !== cfg.layerPlacement || cfg.imgSrc !== previousSource || cfg.imgSrc !== loadedSource) {
            loadConfiguredImage();
            return;
        }
        startCycle();
    }

    function handleVisibilityChange() {
        if (!active || reducedMotion || animationCompleted) return;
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
        if (!animationStarted) {
            armDelay(remainingDelay);
            return;
        }
        if (pausedAt && startTimestamp) startTimestamp += now - pausedAt;
        pausedAt = 0;
        scheduleFrame();
    }

    if (visibilityDocument && typeof visibilityDocument.addEventListener === 'function') {
        visibilityDocument.addEventListener('visibilitychange', handleVisibilityChange);
    }
    loadConfiguredImage();

    function cleanup() {
        if (cleaned) return;
        cleaned = true;
        active = false;
        cancelScheduledWork();
        releasePendingImage();
        if (visibilityDocument && typeof visibilityDocument.removeEventListener === 'function') {
            visibilityDocument.removeEventListener('visibilitychange', handleVisibilityChange);
        }
        cursorAtlas = null;
        cachedSurface = null;
        clearCanvas();
    }

    cleanup.restart = restart;
    return cleanup;
}


// Multiple actions use a seekable timeline. Slides without an actions array
// continue to use the original pointer-to-hand animation above.
const actionTypes=['click','double','right','hover','hold','drag'];
const cursorTypes=['arrow','pointer','hand','finger','pencil','laser'];
const effects=['ring','ripple','flash','pulse','press'];
const seconds=v=>clamp(safeNumber(v,0),0,86400);
const fraction=v=>clamp(safeNumber(v,0),0,1);
const point=p=>({x:fraction(p?.x),y:fraction(p?.y)});

function cleanPath(path) {
    if (!Array.isArray(path)) return [];
    // Endpoints come from the editable markers, never from a stale recording.
    const list=[];
    for (const p of path.slice(0,240)) {
        if (!Array.isArray(p) || !(p[0]>(list.at(-1)?.[0]||0) && p[0]<1)) continue;
        list.push([fraction(p[0]),fraction(p[1]),fraction(p[2])]);
    }
    return list;
}

// Click times are slide seconds. Each locked action ends one interval and
// starts the next, so changing a duration cannot move a feasible lock.
function scheduleClicks(steps,delay,begin,end) {
    // Leave a frame for feedback and, on a double-click, the second press.
    // A shortened slide may no longer fit even these minimums.
    let required=0,hasLaterLock=false;
    for(let i=steps.length-1;i>=0;i--){
        const s=steps[i];
        s.minimum=s.type==='double'?s.gap+.04:.04;
        // A manually timed hold between two locks must finish before
        // movement to the next target can start.
        if(s.clickAt!=null){
            if(hasLaterLock&&s.hold!=null)s.minimum=Math.max(s.minimum,s.hold);
            hasLaterLock=true;
        }
        required+=s.minimum;
    }
    const fit=Math.min(1,Math.max(0,end-begin)/(required||1));
    let latest=end;
    for(let i=steps.length-1;i>=0;i--){
        const s=steps[i];
        s.minimum*=fit;
        latest-=s.minimum;
        s.maxAt=latest+delay;
        if(s.clickAt!=null)latest=Math.min(latest,s.clickAt-delay);
    }
    let earliest=begin;
    for(const s of steps){
        s.minAt=earliest+delay;
        if(s.clickAt!=null)earliest=Math.max(earliest,s.clickAt-delay);
        earliest+=s.minimum;
    }
    if(!steps.some(s=>s.clickAt!=null))return false;

    // In each interval, keep requested action lengths and manual moves
    // where possible. Automatic moves share the remaining time. If space
    // is tight, compress the flexible parts without crossing either lock.
    let first=0,start=begin,conflict=fit<1;
    for(let last=0;last<=steps.length;last++){
        const anchor=steps[last];
        if(anchor&&anchor.clickAt==null)continue;
        let minimum=0,preferred=0,moves=anchor?1:0;
        for(let i=first;i<last;i++){
            const s=steps[i];
            minimum+=s.minimum;
            preferred+=Math.max(0,(s.hold??s.pause)-s.minimum);
            if(s.clickAt!=null)continue;
            if(s.travel==null)moves++;
            else preferred+=s.travel;
        }
        const stop=anchor?Math.max(start+minimum,Math.min(anchor.clickAt,anchor.maxAt)-delay):end;
        if(anchor&&Math.abs(stop+delay-anchor.clickAt)>1e-7)conflict=true;
        const room=Math.max(0,stop-start-minimum);
        const scale=preferred?Math.min(1,Math.max(0,room-.04*moves)/preferred):1;
        const travel=moves?Math.max(0,room-preferred*scale)/moves:0;
        let t=start;
        for(let i=first;i<last;i++){
            const s=steps[i];
            if(s.clickAt==null){
                s.begin=t;
                s.at=t+(s.travel==null?travel:s.travel*scale);
            }
            const hold=s.minimum+Math.max(0,(s.hold??s.pause)-s.minimum)*scale;
            s.end=Math.min(stop,s.at+hold);
            s.second=s.type==='double'?s.at+Math.min(s.gap,Math.max(0,s.end-s.at-.001)):Infinity;
            t=s.end;
        }
        if(anchor){
            anchor.begin=Math.min(t,stop);
            anchor.at=stop;
            first=last;start=stop;
        }
    }
    return conflict;
}

export function cursorPlan(input={}) {
    const base=normalizeConfig(input);
    // New fitted sequences already exclude the hidden delay. Earlier planner
    // effects keep their saved narration-based duration.
    const total=input.cursorFit===true?clamp(safeNumber(input.duration,5),0,86400):
        plannerEffectDuration(input)||clamp(safeNumber(input.duration,5),.15,86400);
    const entrance=['fade','pop'].includes(input.entrance)?input.entrance:'instant';
    const exit=['instant','pop'].includes(input.exit)?input.exit:'fade';
    // Keep the sequence inside the slide window, including visible pauses.
    // Leave room for motion even when Planner shortens a saved sequence.
    const before=seconds(input.pauseBefore),after=seconds(input.pauseAfter);
    const exitReserve=after && base.disappearAfterClick && exit!=='instant'?Math.min(.25,total*.08):0;
    const available=total-exitReserve-Math.min(.15,total*.2);
    const fit=before+after>available?available/(before+after):1;
    const pauseBefore=before*fit,pauseAfter=after*fit;
    const motion=total-pauseBefore-pauseAfter-exitReserve;
    const actions=Array.isArray(input.actions)?input.actions.slice(0,120):[];
    const steps=[];
    let from=point(input.startPosition||base.startPosition), fixed=0, automatic=0;
    for(const a of actions) {
        const type=actionTypes.includes(a?.type)?a.type:'click';
        const target=point(a);
        const to=type==='drag'&&a.to?point(a.to):target;
        const travel=a?.travel==null?null:seconds(a.travel);
        const hold=a?.hold==null?null:seconds(a.hold);
        const pause=type==='double' ? .55 : type==='drag'||type==='hold'||type==='hover'?1:.38;
        fixed+=(travel||0)+(hold||0);
        if(travel===null)automatic+=1;
        if(hold===null)automatic+=pause;
        const clickAt=Number.isFinite(a?.clickAt)&&a.clickAt>=0?a.clickAt:null;
        const arriveEarly=clamp(safeNumber(a?.arriveEarly,0),0,5);
        const highlightColor=typeof a?.highlightColor==='string'&&/^#[0-9a-f]{6}$/i.test(a.highlightColor)?a.highlightColor:null;
        const highlightSize=Number.isFinite(a?.highlightSize)?Math.round(clamp(a.highlightSize,40,240)):null;
        const clickEffect=effects.includes(a?.clickEffect)?a.clickEffect:null;
        steps.push({type,from,target,to,travel,hold,clickAt,pause,path:cleanPath(a?.path),
            arriveEarly,highlightColor,highlightSize,clickEffect,
            curve:a?.curve?point(a.curve):null,dragCurve:a?.dragCurve?point(a.dragCurve):null,
            dragPath:cleanPath(a?.dragPath),gap:clamp(safeNumber(a?.gap,.18),.05,.6)});
        from=to;
    }
    // Fill the time left by explicit segments. Fully recorded paths stretch
    // proportionally when their duration is changed or fitted in Planner.
    const unit=automatic?Math.max(.04,(motion-fixed)/automatic):0;
    const scale=motion/(fixed+unit*automatic || 1);
    let t=pauseBefore;
    for (const s of steps) {
        s.begin=t;
        s.at=t+(s.travel??unit)*scale;
        s.end=s.at+(s.hold??s.pause*unit)*scale;
        s.second=s.type==='double'?s.at+Math.min(s.gap*scale,(s.end-s.at)*.65):Infinity;
        t=s.end;
    }
    const timingConflict=scheduleClicks(steps,base.startDelay,pauseBefore,pauseBefore+motion);
    // The approach and the stationary wait share the existing travel slot.
    // Never move a click, drag start, double-click or following action.
    for(const s of steps){
        const wait=s.type==='hover'?0:Math.min(s.arriveEarly,Math.max(0,s.at-s.begin-.04));
        s.arriveAt=s.at-wait;
    }
    return {...base,steps,timingConflict,total,pauseBefore,pauseAfter,entrance,exit,exitReserve,
        autoPointer:input.autoPointer===true,startPosition:point(input.startPosition||base.startPosition),
        cursor:cursorTypes.includes(input.cursor)?input.cursor:'arrow',
        clickEffect:effects.includes(input.clickEffect)?input.clickEffect:'ring',
        cursorSize:clamp(safeNumber(input.cursorSize,100),40,220),
        natural:input.natural!==false,trail:input.trail===true,spotlight:input.spotlight===true,
        lens:input.lens===true,zoom:clamp(safeNumber(input.zoom,2),1.2,4),
        radius:clamp(safeNumber(input.radius,100),40,240),darkness:fraction(input.darkness??.55),
        sound:['mouse','touch'].includes(input.sound)?input.sound:'off',volume:fraction(input.volume??.45)};
}

function follow(from,to,path,p,natural,out,curve) {
    if (path.length) {
        let low=0,high=path.length;
        while(low<high) {
            const mid=(low+high)>>1;
            if(path[mid][0]<p)low=mid+1;else high=mid;
        }
        const a=path[low-1],b=path[low];
        const start=a?.[0]??0, u=(p-start)/((b?.[0]??1)-start);
        const x=a?.[1]??from.x,y=a?.[2]??from.y;
        out.x=x+((b?.[1]??to.x)-x)*u;
        out.y=y+((b?.[2]??to.y)-y)*u;
    } else {
        const u=natural?p*p*(3-2*p):p;
        const dx=to.x-from.x,dy=to.y-from.y;
        // The draggable diamond is the point halfway along a quadratic curve.
        const bend=4*u*(1-u);
        const bx=curve?curve.x-(from.x+to.x)/2:natural?-.09*dy:0;
        const by=curve?curve.y-(from.y+to.y)/2:natural ? .09*dx:0;
        out.x=clamp(from.x+dx*u+bx*bend,0,1);
        out.y=clamp(from.y+dy*u+by*bend,0,1);
    }
}

export function cursorAt(plan,time,out={}) {
    const steps=plan.steps;
    let lo=0,hi=steps.length-1;
    while(lo<hi) {
        const mid=(lo+hi)>>1;
        if(time<steps[mid].end)hi=mid;else lo=mid+1;
    }
    const s=steps[lo];
    out.index=lo;out.down=false;out.press=0;out.alpha=1;out.size=1;out.hand=false;
    if(!s) {out.x=plan.startPosition.x;out.y=plan.startPosition.y;return out;}
    if(time<s.at) {
        const p=clamp((time-s.begin)/(s.arriveAt-s.begin||1),0,1);
        follow(s.from,s.target,s.path,p,plan.natural,out,s.curve);
    } else {
        out.x=s.target.x;out.y=s.target.y;
        if(s.type==='drag')follow(s.target,s.to,s.dragPath,clamp((time-s.at)/(s.end-s.at||.001),0,1),plan.natural,out,s.dragCurve);
        const age=time-(time>=s.second?s.second:s.at);
        const held=s.type==='drag'||s.type==='hold';
        out.down=s.type!=='hover' && time<s.end && (held || age<.14);
        if(out.down)out.press=held?1:Math.sin(Math.PI*age/.14);
    }
    out.hand=plan.autoPointer && plan.cursor==='arrow' && s.type!=='hover'
        && time>=Math.max(s.begin,s.at-HAND_LEAD_SECONDS) && time<s.end;
    if(plan.total>0&&plan.entrance!=='instant') {
        const p=clamp(time/Math.min(.25,plan.total*.25),0,1);
        out.alpha=p;
        if(plan.entrance==='pop')out.size=easeOutCubic(p)+.17*Math.sin(Math.PI*p);
    }
    if(plan.disappearAfterClick) {
        const final=steps.at(-1);
        const length=plan.exit==='instant'?0:plan.exitReserve||Math.min(.3,(final.end-final.at)*.45);
        const p=length?clamp((plan.total-time)/length,0,1):time>=plan.total?0:1;
        out.alpha*=p;
        if(plan.exit==='pop')out.size*=easeOutCubic(p)+.12*Math.sin(Math.PI*p);
    }
    return out;
}

// One sprite for the selected tool, generated locally at edit/load time.
function cursorSprite(type) {
    if(type==='arrow'||type==='pointer') {
        const hand=type==='pointer';
        return {image:createCursorAtlas(),left:hand?160:0,x:hand?52:24,y:hand?18:16};
    }
    const image=document.createElement('canvas');
    image.width=image.height=160;
    const g=image.getContext('2d');
    g.lineJoin=g.lineCap='round';
    function shape(path,fill,stroke='#3a2630',width=3) {
        const p=new Path2D(path);
        g.fillStyle=fill;g.fill(p);
        if(stroke){g.strokeStyle=stroke;g.lineWidth=width;g.stroke(p);}
    }
    let x=55,y=12;
    if(type==='laser') {
        x=y=80;
        const glow=g.createRadialGradient(80,80,2,80,80,60);
        for(const [p,c] of [[0,'white'],[.12,'#ffdddd'],[.18,'#ff172b'],[1,'#ff192200']])glow.addColorStop(p,c);
        g.fillStyle=glow;g.fillRect(0,0,160,160);
    } else if(type==='pencil') {
        x=9;y=151;
        shape('M9 151 L21 118 127 12 Q134 5 141 12 L149 20 Q155 26 148 33 L42 139Z','#fbbf24');
        shape('M9 151 21 118 42 139Z','#ffe5b6');
        shape('M9 151 14 137 23 146Z','#192135');
        shape('M114 25 126 13 147 34 135 46Z','#fb7185');
        shape('M108 31 116 23 137 44 129 52Z','#cbd5e1');
        shape('M29 117 110 36 115 41 34 122Z','#fff3b0',null);
    } else {
        const skin=type==='hand'?'#f4b782':'#84c7ff';
        shape('M49 82 L43 28 C39 6 63 4 66 23 L72 57 C78 49 90 52 93 61 C101 54 113 58 115 69 C126 63 136 72 136 85 L132 111 Q130 121 120 137 L69 142 C59 134 48 124 37 107 L16 83 C7 71 21 57 34 68Z',skin);
        shape('M73 58 76 78 M93 61 95 80 M115 69 116 84','transparent','#82524d',2.5);
        if(type==='hand') {
            shape('M47 28 Q45 13 55 14 Q63 14 62 27 Q55 32 47 28Z','#ffdec1','#b7775c',1.5);
            shape('M48 84 Q66 88 71 109 M64 121 Q87 132 112 118','transparent','#b56b50',2);
            shape('M68 136 122 130 126 151 72 156Z','#3977d1');
        } else shape('M65 137 122 131 123 150 70 156Z','#30649f');
    }
    return {image,left:0,x,y};
}

// No network or microphone. The Web Audio context is created only when enabled.
function clickAudio() {
    let audio;
    function unlock() {
        try {
            if(!globalThis.AudioContext)return;
            audio??=new AudioContext();
            if(audio.state==='suspended')audio.resume().catch(()=>{});
        } catch { /* A blocked audio device must not interrupt the animation. */ }
    }
    function play(kind,volume,right) {
        if(!volume||kind==='off')return;
        unlock();
        if(!audio||audio.state!=='running')return;
        const start=audio.currentTime;
        const tone=audio.createOscillator(),gain=audio.createGain();
        const mouse=kind==='mouse', length=mouse ? .038 : .09;
        tone.type=mouse?'triangle':'sine';
        tone.frequency.setValueAtTime((mouse?1800:850)*(right ? .72 : 1),start);
        tone.frequency.exponentialRampToValueAtTime(mouse?250:490,start+length);
        gain.gain.setValueAtTime(.0001,start);
        gain.gain.exponentialRampToValueAtTime(volume*.35,start+.002);
        gain.gain.exponentialRampToValueAtTime(.0001,start+length);
        tone.connect(gain);gain.connect(audio.destination);tone.start(start);tone.stop(start+length);
    }
    return {unlock,play,close(){audio?.close().catch(()=>{});audio=null;}};
}

function mountActions(canvas,ctx,config) {
    const preview=config.cursorPreview===true, foreground=!preview && config.layerPlacement==='foreground';
    let overlay=config.cursorOverlay===true;
    const reduced=!preview && globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let plan=cursorPlan(config),sprite=cursorSprite(plan.cursor),surface=null,mask=null;
    const source=foreground?config.slideBackgroundImage:null;
    const resource=source?{image:source,isPreloaded:true}:createEffectImage(config,config.imgSrc);
    const sound=clickAudio(),pose={},ghost={};
    let active=true,ready=false,frame=null,epoch=0,hiddenAt=null,last=-Infinity,previous=-1,previewTime=0,previewEdit=true;
    let w,h,r,unit;
    const step=1000/TARGET_FPS;
    function maskSettings() {
        r=plan.radius*unit;
        mask=null;
        if(plan.spotlight) {
            mask=ctx.createRadialGradient(0,0,r*.68,0,0,r*1.25);
            mask.addColorStop(0,'rgba(0,0,0,0)');
            mask.addColorStop(1,'rgba(0,0,0,'+plan.darkness+')');
        }
    }
    function circle(x,y,radius) {
        ctx.beginPath();ctx.arc(x,y,Math.max(0,radius),0,Math.PI*2);
    }
    function feedback(s,age,x,y) {
        const effect=s.clickEffect??plan.clickEffect;
        if(age<0 || age>=plan.highlightDuration || effect==='press')return;
        const p=age/plan.highlightDuration, radius=(s.highlightSize??plan.highlightSize)*unit/2;
        ctx.globalAlpha=1-p;ctx.strokeStyle=ctx.fillStyle=s.highlightColor??plan.highlightColor;
        ctx.lineWidth=Math.max(2,5*unit);
        if(effect==='flash'||effect==='pulse'){
            ctx.globalAlpha*=(effect==='flash' ? .85 : .45);
            circle(x,y,radius*(effect==='flash'?1:.4+.6*Math.sin(p*Math.PI)));ctx.fill();
        } else {
            circle(x,y,radius*(.22+.78*easeOutCubic(p)));ctx.stroke();
            if(effect==='ripple' && p>.18) {
                circle(x,y,radius*easeOutCubic((p-.18)/.82)*.72);ctx.stroke();
            }
        }
        if(s.type==='right') {
            ctx.font='bold '+Math.max(12,22*unit)+'px sans-serif';
            ctx.fillText('R',x+radius*.6,y-radius*.6);
        }
    }
    function paint(seconds,audible=false,edit=false) {
        previewTime=seconds;previewEdit=edit;
        if(!ready || !active)return;
        const t=seconds-plan.startDelay;
        ctx.clearRect(0,0,w,h);
        if(surface && !foreground && !overlay)ctx.drawImage(surface,0,0);
        if((t<0 || !plan.total || !plan.steps.length) && !edit){previous=t;return;}
        const time=reduced?plan.total:Math.min(plan.total,Math.max(0,t));
        cursorAt(plan,time,pose);
        if(reduced||edit){pose.alpha=pose.size=1;pose.hand=false;}
        const x=pose.x*w,y=pose.y*h;
        ctx.save();
        if(mask && pose.alpha) {
            ctx.save();ctx.translate(x,y);ctx.globalAlpha=pose.alpha;
            ctx.fillStyle=mask;ctx.fillRect(-x,-y,w,h);ctx.restore();
        }
        if(plan.lens && surface && pose.alpha) {
            ctx.save();ctx.globalAlpha=pose.alpha;
            circle(x,y,r);ctx.clip();
            ctx.drawImage(surface,x*(1-plan.zoom),y*(1-plan.zoom),w*plan.zoom,h*plan.zoom);
            ctx.restore();
            ctx.globalAlpha=pose.alpha;ctx.strokeStyle='white';ctx.lineWidth=4*unit;
            circle(x,y,r);ctx.stroke();
        }
        if(plan.trail && !reduced && !edit && time<plan.total) {
            ctx.fillStyle=plan.highlightColor;
            for(let i=10;i>=1;i--) {
                if(time-i*.032<plan.pauseBefore || time>plan.steps.at(-1).end+.32)continue;
                cursorAt(plan,time-i*.032,ghost);
                const k=1-i/11;
                ctx.globalAlpha=k*.72*pose.alpha;circle(ghost.x*w,ghost.y*h,(3+7*k)*unit);ctx.fill();
            }
        }
        if(!edit && !reduced) {
            for(let i=0;i<plan.steps.length;i++){
                const s=plan.steps[i];
                if(s.at>time)break;
                if(s.type==='hover')continue;
                if(audible && time>previous && previous<s.at)sound.play(plan.sound,plan.volume,s.type==='right');
                if(audible && previous<s.second && time>=s.second)sound.play(plan.sound,plan.volume,false);
                if(time>=plan.total)continue;
                feedback(s,time-s.at,s.target.x*w,s.target.y*h);
                if(s.type==='double')feedback(s,time-s.second,s.target.x*w,s.target.y*h);
                if(s.type==='drag' && time>=s.end)feedback(s,time-s.end,s.to.x*w,s.to.y*h);
            }
        }
        if(pose.down && !reduced && !edit){
            ctx.globalAlpha=.65;ctx.strokeStyle=plan.steps[pose.index]?.highlightColor??plan.highlightColor;ctx.lineWidth=4*unit;
            circle(x,y,17*unit);ctx.stroke();
        }
        const size=clamp(Math.min(w,h)*.12,40,115)*plan.cursorSize/100*pose.size*(1-(edit?0:pose.press)*.19);
        ctx.globalAlpha=pose.alpha;
        // The arrow atlas already contains the pointing hand. Both share the tip.
        if(pose.alpha>0)ctx.drawImage(sprite.image,pose.hand?160:sprite.left,0,160,160,
            x-(pose.hand?52:sprite.x)*size/160,y-(pose.hand?18:sprite.y)*size/160,size,size);
        ctx.restore();previous=time;
    }
    function schedule() {
        if(active && frame===null && !document.hidden)frame=requestAnimationFrame(tick);
    }
    function tick(now) {
        frame=null;
        if(!active||document.hidden)return;
        if(now-last<step-.5){schedule();return;}
        last=now;
        const t=config.playbackClock?.getTime?config.playbackClock.getTime(now):(now-epoch)/1000;
        const relative=t-plan.startDelay;
        // Keep polling the playback clock during visible pauses without
        // redrawing the entire slide until the next change.
        const motionEnd=plan.steps.at(-1)?.end??0;
        const settled=motionEnd+Math.max(plan.highlightDuration,.32);
        const stillBefore=previous>=.25 && previous<plan.pauseBefore && relative>=.25 && relative<plan.pauseBefore;
        const stillAfter=plan.pauseAfter>0 && previous>=settled && relative>=settled
            && previous<plan.total-plan.exitReserve && relative<plan.total-plan.exitReserve;
        if(!stillBefore&&!stillAfter&&relative!==previous&&(relative>=0||previous>=0))paint(t,true);
        if(relative<plan.total)schedule();
    }
    function cancel() {
        if(frame!==null)cancelAnimationFrame(frame);
        frame=null;
    }
    function visibility() {
        if(document.hidden){cancel();hiddenAt=performance.now();}
        else {
            if(hiddenAt!==null)epoch+=performance.now()-hiddenAt;
            hiddenAt=null;
            if(previous<plan.total)schedule();
        }
    }
    function start(img) {
        if(!active||ready)return;
        const size=calculateCappedSize(img?.naturalWidth||img?.width||1920,img?.naturalHeight||img?.height||1080);
        w=canvas.width=size.width;h=canvas.height=size.height;
        unit=Math.max(.45,Math.min(w/1920,h/1080));
        if(img) {
            surface=document.createElement('canvas');surface.width=w;surface.height=h;
            surface.getContext('2d').drawImage(img,0,0,w,h);
        }
        maskSettings();ready=true;
        config.onResize?.(canvas);
        if(preview)paint(previewTime,false,previewEdit);
        else {
            epoch=performance.now()+(Number(config.playbackStartDelayMs)||0);
            paint(reduced?plan.total+plan.startDelay:-1);
            config.onTransparentFrame?.();
            if(!reduced && plan.total && plan.steps.length) {
                document.addEventListener('visibilitychange',visibility);
                if(plan.sound!=='off')sound.unlock();
                schedule();
            }
        }
    }
    const img=resource.image;
    if(resource.isPreloaded)start(img);
    else if(img && config.imgSrc && (!foreground||plan.lens)) {
        img.onload=()=>start(img);
        img.onerror=()=>start(null);
        img.src=config.imgSrc;
    } else start(null);
    function cleanup() {
        if(!active)return;
        active=false;cancel();sound.close();
        document.removeEventListener('visibilitychange',visibility);
        if(img&&!resource.isPreloaded)img.onload=img.onerror=null;
        if(surface)surface.width=surface.height=1;
        sprite=surface=mask=null;
    }
    cleanup.restart=changes=>{
        if(!active)return;
        const old=plan;
        plan=cursorPlan({...config,...changes});
        if(preview)overlay=changes.cursorOverlay===true;
        if(old.cursor!==plan.cursor)sprite=cursorSprite(plan.cursor);
        if(!ready)return;
        if(old.radius!==plan.radius||old.spotlight!==plan.spotlight||old.darkness!==plan.darkness)maskSettings();
        previous=-1;
        if(preview)paint(0,false,true);
        else {cancel();epoch=performance.now();schedule();}
    };
    if(preview) {
        cleanup.paint=paint;
        cleanup.playFrom=t=>{previous=t-plan.startDelay-.00001;if(plan.sound!=='off')sound.unlock();};
    }
    return cleanup;
}

export function mount(canvas, ctx, config) {
    if(Array.isArray(config?.actions))return mountActions(canvas,ctx,config);
    return mountPlannerTimedEffect(plannerUntimedMount, canvas, ctx, config);
}
