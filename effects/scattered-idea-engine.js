import { createEffectImage, mountPlannerTimedEffect, plannerEffectDuration } from './effect-media.js';

export const MAX_ANIMATED_PIXELS = 2073600;
export const MAX_ANIMATED_DIMENSION = 4096;
export const TARGET_FPS = 30;
export const MAX_FRAGMENT_COUNT = 120;

export const DEFAULTS = Object.freeze({
    imgSrc: '',
    count: 63,
    spread: 100,
    duration: 3.2,
    randomness: 60,
    startDelay: 0.8
});

export const schema = {
    imgSrc: { type: 'string', hidden: true, default: DEFAULTS.imgSrc },
    count: { type: 'number', min: 12, max: MAX_FRAGMENT_COUNT, step: 1, default: DEFAULTS.count, label: 'Amount' },
    spread: { type: 'number', min: 40, max: 180, step: 5, default: DEFAULTS.spread, label: 'Spread (%)' },
    duration: { type: 'number', min: 1, max: 8, step: 0.1, default: DEFAULTS.duration, label: 'Duration (s)' },
    randomness: { type: 'number', min: 0, max: 100, step: 5, default: DEFAULTS.randomness, label: 'Randomness (%)' },
    startDelay: { type: 'number', min: 0, max: 5, step: 0.1, default: DEFAULTS.startDelay, label: 'Start time (s)' }
};

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function safeNumber(value, fallback) {
    if (value === null || value === '' || typeof value === 'boolean') return fallback;
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

export function normalizeConfig(config) {
    const input = config && typeof config === 'object' ? config : {};
    return {
        imgSrc: typeof input.imgSrc === 'string' ? input.imgSrc.trim() : DEFAULTS.imgSrc,
        count: Math.round(clamp(safeNumber(input.count, DEFAULTS.count), 12, MAX_FRAGMENT_COUNT)),
        spread: clamp(safeNumber(input.spread, DEFAULTS.spread), 40, 180),
        duration: clamp(safeNumber(input.duration, DEFAULTS.duration), 1, plannerEffectDuration(input) || 8),
        randomness: clamp(safeNumber(input.randomness, DEFAULTS.randomness), 0, 100),
        startDelay: clamp(safeNumber(input.startDelay, DEFAULTS.startDelay), 0, 5),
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

function createRandom(seed) {
    let state = (Math.floor(safeNumber(seed, 1)) >>> 0) || 1;
    return function random() {
        state += 0x6D2B79F5;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

export function buildFragmentPlan(width, height, config, seed) {
    const cfg = normalizeConfig(config);
    const fragments = new Array(cfg.count);
    const random = createRandom(seed);
    const aspect = width / Math.max(1, height);
    const rows = clamp(Math.round(Math.sqrt(cfg.count / Math.max(0.25, aspect))), 1, cfg.count);
    const basePerRow = Math.floor(cfg.count / rows);
    const extraRows = cfg.count % rows;
    const centerX = width * 0.5;
    const centerY = height * 0.5;
    const diagonal = Math.sqrt(width * width + height * height);
    const randomness = cfg.randomness / 100;
    const travelDistance = diagonal * (0.45 + (cfg.spread / 100) * 0.75);
    let index = 0;

    for (let row = 0; row < rows; row += 1) {
        const segments = basePerRow + (row < extraRows ? 1 : 0);
        const sy = Math.floor((row * height) / rows);
        const bottom = Math.floor(((row + 1) * height) / rows);
        const fragmentHeight = Math.max(1, bottom - sy);

        for (let column = 0; column < segments; column += 1) {
            const sx = Math.floor((column * width) / segments);
            const right = Math.floor(((column + 1) * width) / segments);
            const fragmentWidth = Math.max(1, right - sx);
            const originX = sx + fragmentWidth * 0.5;
            const originY = sy + fragmentHeight * 0.5;
            const fromCenterX = originX - centerX;
            const fromCenterY = originY - centerY;
            const fallbackAngle = random() * Math.PI * 2;
            const radialAngle = (fromCenterX === 0 && fromCenterY === 0)
                ? fallbackAngle
                : Math.atan2(fromCenterY, fromCenterX);
            const angle = radialAngle + (random() - 0.5) * 0.8 * randomness;
            const speed = 1 + (random() - 0.5) * 0.42 * randomness;
            const distance = travelDistance * (0.88 + random() * 0.24 * randomness);

            fragments[index] = {
                sx,
                sy,
                width: fragmentWidth,
                height: fragmentHeight,
                originX,
                originY,
                travelX: Math.cos(angle) * distance,
                travelY: Math.sin(angle) * distance,
                rotation: (random() - 0.5) * 0.46 * randomness,
                speed,
                stagger: random() * 0.12 * randomness
            };
            index += 1;
        }
    }

    return fragments;
}

function smoothstep(value) {
    return value * value * (3 - 2 * value);
}

function plannerUntimedMount(canvas, ctx, config) {
    let active = true;
    let cleaned = false;
    let cfg = normalizeConfig(config);
    let image = null;
    let imageToken = 0;
    let cachedSurface = null;
    let fragments = [];
    let frameId = null;
    let timerId = null;
    let delayStartedAt = 0;
    let remainingDelay = 0;
    let animationStarted = false;
    let animationCompleted = false;
    let startTimestamp = 0;
    let lastPaintTimestamp = 0;
    let pausedAt = 0;
    let loadedSource = '';
    let pendingSource = '';
    let cycleSeed = 1;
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

    function setEmptySurface() {
        const size = calculateCappedSize(1920, 1080);
        canvas.width = size.width;
        canvas.height = size.height;
        clearCanvas();
        notifyResize();
    }

    function drawIntact() {
        clearCanvas();
        if (!cachedSurface) return;
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(cachedSurface, 0, 0);
        ctx.restore();
    }

    function renderFragments(progress) {
        clearCanvas();
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';

        for (let index = 0; index < fragments.length; index += 1) {
            const fragment = fragments[index];
            const available = 1 - fragment.stagger;
            const rawProgress = ((progress - fragment.stagger) / available) * fragment.speed;
            const localProgress = clamp(rawProgress, 0, 1);
            const motion = localProgress * localProgress;
            const fadeProgress = clamp((localProgress - 0.32) / 0.68, 0, 1);
            const alpha = 1 - smoothstep(fadeProgress);
            if (alpha <= 0) continue;

            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.translate(
                fragment.originX + fragment.travelX * motion,
                fragment.originY + fragment.travelY * motion
            );
            ctx.rotate(fragment.rotation * motion);
            ctx.drawImage(
                cachedSurface,
                fragment.sx,
                fragment.sy,
                fragment.width,
                fragment.height,
                -fragment.width * 0.5,
                -fragment.height * 0.5,
                fragment.width,
                fragment.height
            );
            ctx.restore();
        }

        ctx.restore();
    }

    function scheduleFrame() {
        if (!active || frameId !== null || isHidden()) return;
        frameId = requestAnimationFrame(tick);
    }

    function tick(timestamp) {
        frameId = null;
        if (!active || !cachedSurface || isHidden()) return;
        if (!startTimestamp) startTimestamp = timestamp;

        const elapsed = Math.max(0, timestamp - startTimestamp);
        const progress = clamp(elapsed / (cfg.duration * 1000), 0, 1);
        if (!lastPaintTimestamp || timestamp - lastPaintTimestamp >= frameInterval || progress >= 1) {
            renderFragments(progress);
            lastPaintTimestamp = timestamp;
        }

        if (progress < 1) scheduleFrame();
        else animationCompleted = true;
    }

    function startAnimation() {
        timerId = null;
        delayStartedAt = 0;
        remainingDelay = 0;
        if (!active || !cachedSurface || reducedMotion) return;
        animationStarted = true;
        animationCompleted = false;
        startTimestamp = 0;
        lastPaintTimestamp = 0;
        scheduleFrame();
    }

    function armDelay(delayMs) {
        remainingDelay = Math.max(0, delayMs);
        if (!active || !cachedSurface || reducedMotion || isHidden()) return;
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
        cycleSeed = Math.floor(Math.random() * 4294967295) || 1;
        fragments = buildFragmentPlan(canvas.width, canvas.height, cfg, cycleSeed);
        drawIntact();
        if (!reducedMotion) armDelay(cfg.startDelay * 1000);
    }

    function rasterizeLoadedImage(loadedImage, token) {
        if (!active || token !== imageToken) return;
        const sourceWidth = loadedImage.naturalWidth || loadedImage.width;
        const sourceHeight = loadedImage.naturalHeight || loadedImage.height;
        if (!sourceWidth || !sourceHeight) {
            setEmptySurface();
            return;
        }

        const size = calculateCappedSize(sourceWidth, sourceHeight);
        const surface = document.createElement('canvas');
        surface.width = size.width;
        surface.height = size.height;
        const surfaceContext = surface.getContext('2d', { alpha: true });
        if (!surfaceContext) {
            setEmptySurface();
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
        notifyResize();
        startCycle();
    }

    function loadConfiguredImage() {
        cancelScheduledWork();
        releasePendingImage();
        cachedSurface = null;
        fragments = [];
        loadedSource = '';
        pendingSource = '';
        clearCanvas();

        if (!cfg.imgSrc || typeof Image !== 'function') {
            setEmptySurface();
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
            setEmptySurface();
        };
        image.src = cfg.imgSrc;
    }

    function restart(nextConfig) {
        if (!active) return;
        const previousSource = cfg.imgSrc;
        cfg = normalizeConfig({ ...cfg, ...(nextConfig || {}) });
        if (image && cfg.imgSrc === pendingSource) return;
        if (!cachedSurface || cfg.imgSrc !== previousSource || cfg.imgSrc !== loadedSource) {
            loadConfiguredImage();
            return;
        }
        startCycle();
    }

    function handleVisibilityChange() {
        if (!active || !cachedSurface || reducedMotion || animationCompleted) return;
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
        fragments = [];
        cachedSurface = null;
        clearCanvas();
    }

    cleanup.restart = restart;
    return cleanup;
}


// New projects carry an explicit version. Unversioned projects still use
// the original rectangle animation and its original timing above.
export const ASSEMBLY_DEFAULTS = Object.freeze({
    assemblyVersion: 1, mode: 'assemble', shape: 'puzzle', count: 24,
    motion: 'smooth', direction: 'all', progressive: false, spread: 100,
    randomness: 60, seed: 137, startDelay: 0, duration: 3.2,
    order: 'random', finalDelay: 0, finish: 'none',
    keepCompleted: true, fitSlide: false, sound: 'off', volume: 30
});

export function assemblySettings(input = {}) {
    const v = input || {}, d = ASSEMBLY_DEFAULTS;
    const pick = (k, values) => values.includes(v[k]) ? v[k] : d[k];
    const number = (k, lo, hi) => clamp(safeNumber(v[k], d[k]), lo, hi);
    return {
        assemblyVersion: 1, strokes: assemblyBrushes(v.strokes), lastStrokes: assemblyBrushes(v.lastStrokes),
        order: pick('order',['random','center','outside','left','top','spiral']),
        finalDelay: number('finalDelay',0,5), board: v.board===true, depth: v.depth===true,
        finish: pick('finish',['none','glow','sparkle','click']),
        mode: pick('mode', ['assemble', 'scatter']),
        shape: pick('shape', ['puzzle', 'squares', 'triangles', 'hexagons', 'shards']),
        motion: pick('motion', ['smooth', 'gravity', 'magnetic', 'spin', 'flip', 'float', 'explosion']),
        direction: pick('direction', ['all', 'top', 'bottom', 'left', 'right']),
        count: Math.round(number('count', 4, MAX_FRAGMENT_COUNT)),
        spread: number('spread', 40, 180), randomness: number('randomness', 0, 100),
        startDelay: number('startDelay', 0, 86400), duration: number('duration', .1, 86400),
        progressive: v.progressive === true, keepCompleted: v.keepCompleted !== false,
        fitSlide: v.fitSlide === true, seed: Math.round(number('seed', 1, 2147483647)),
        sound: pick('sound', ['off', 'click', 'fall', 'glass', 'magic']), volume: number('volume', 0, 100)
    };
}

function assemblyBrushes(input) {
    const strokes = [];
    if (Array.isArray(input)) {
        for (const stroke of input.slice(0, 48)) {
            if (!Array.isArray(stroke?.points)) continue;
            const points = [];
            for (let i = 0; i + 1 < stroke.points.length && i < 500; i += 2) {
                const a = stroke.points[i], b = stroke.points[i + 1];
                if (Number.isFinite(a) && Number.isFinite(b)) points.push(clamp(a, 0, 1), clamp(b, 0, 1));
            }
            if (points.length) strokes.push({ points, size: clamp(safeNumber(stroke.size, 12), 1, 60), erase: stroke.erase === true });
        }
    }
    return strokes;
}

// Leave room for the optional hold and fade, even on short slides.
export function assemblyTail(c) {
    if (c.mode !== 'assemble' || c.keepCompleted) return 0;
    return c.fitSlide ? Math.min(1, c.duration / 2) : 1;
}
export function fitAssembly(c, seconds) {
    const available = seconds - c.startDelay;
    const tail = c.mode === 'assemble' && !c.keepCompleted ? Math.min(1, available / 3) : 0;
    return Math.max(.1, Number((available - tail).toFixed(6)));
}

export function brushAssembly(g, strokes, w, h) {
    g.save();
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = '#fff';
    for (const s of strokes) {
        g.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
        g.lineWidth = Math.min(w, h) * s.size / 100;
        g.beginPath();
        g.moveTo(s.points[0] * w, s.points[1] * h);
        for (let i = 2; i < s.points.length; i += 2) g.lineTo(s.points[i] * w, s.points[i + 1] * h);
        if (s.points.length === 2) g.lineTo(s.points[0] * w + .01, s.points[1] * h);
        g.stroke();
    }
    g.restore();
}

// Clip one Voronoi cell to the perpendicular bisector between two seeds.
// A staggered lattice produces hexagons. Jittered seeds produce irregular shards.
function cutCell(cell, a, b) {
    const x = b[0] - a[0], y = b[1] - a[1];
    const mid = (x * (a[0] + b[0]) + y * (a[1] + b[1])) * .5;
    const out = [];
    let p = cell[cell.length - 1], prev = x * p[0] + y * p[1] - mid;
    for (const q of cell) {
        const next = x * q[0] + y * q[1] - mid;
        if ((prev > 0) !== (next > 0)) {
            const f = prev / (prev - next);
            out.push([p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])]);
        }
        if (next <= 0) out.push(q);
        p = q; prev = next;
    }
    return out;
}

export function assemblyCells(w, h, settings) {
    const c = assemblySettings(settings), random = createRandom(c.seed);
    const puzzle = c.shape === 'puzzle', hex = c.shape === 'hexagons';
    const triangles = c.shape === 'triangles', square = c.shape === 'squares';
    const goal = triangles ? Math.floor(c.count / 2) : c.count;
    const cols = clamp(Math.round(Math.sqrt(goal * w / h * (hex ? .866 : 1))), 1, goal);
    const rows = Math.max(1,Math.min(Math.floor((triangles?60:120)/cols),Math.round(goal/cols)));
    const side = Math.max(w/cols,h/rows);
    const dx = square?side:w/cols, dy = square?side:h/rows;
    const cells = [], seeds = [];
    // The sign of a shared jigsaw edge reverses when its neighbor traverses
    // it in the other direction, so tabs and sockets have identical contours.
    const tabs = Array.from({length: rows * cols * 2}, () => random() < .5 ? 1 : -1);
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            if (hex || c.shape === 'shards') {
                const jitter = () => .5 + (random() - .5) * .8;
                seeds.push([(i + (hex ? (j % 2 ? .75 : .25) : jitter())) * dx,
                    (j + (hex ? .5 : jitter())) * dy]);
                continue;
            }
            const x = i * dx, y = j * dy, r = Math.min(w,(i+1)*dx), bottom = Math.min(h,(j+1)*dy);
            if(x>=w || y>=h)continue;
            const a = [x, y], b = [r, y], e = [r, bottom], d = [x, bottom];
            if (triangles) {
                if ((i + j) % 2) cells.push({vertices:[a,b,d]}, {vertices:[b,e,d]});
                else cells.push({vertices:[a,b,e]}, {vertices:[a,e,d]});
            } else {
                const k = (j * cols + i) * 2;
                const edges = puzzle ? [j ? -tabs[k - 2 * cols] : 0, i < cols - 1 ? tabs[k + 1] : 0,
                    j < rows - 1 ? tabs[k] : 0, i ? -tabs[k - 1] : 0] : null;
                cells.push({vertices:[a,b,e,d], edges, tab: Math.min(dx, dy) * .21});
            }
        }
    }
    for (const a of seeds) {
        let cell = [[0,0],[w,0],[w,h],[0,h]];
        for (const b of seeds) if (a !== b) cell = cutCell(cell, a, b);
        cells.push({vertices:cell});
    }
    return cells;
}

function outline(cell) {
    const p = new Path2D(), vertices = cell.vertices;
    p.moveTo(...vertices[0]);
    for (let i = 0; i < vertices.length; i++) {
        const [x,y] = vertices[i], [r,b] = vertices[(i+1)%vertices.length];
        const sign = cell.edges?.[i];
        if (!sign) { p.lineTo(r,b); continue; }
        const dx = r-x, dy = b-y, depth = sign * cell.tab / Math.hypot(dx,dy);
        const point = (u,v) => [x+dx*u-dy*depth*v, y+dy*u+dx*depth*v];
        p.lineTo(...point(.34,0));
        p.bezierCurveTo(...point(.55,0),...point(.24,1),...point(.5,1));
        p.bezierCurveTo(...point(.76,1),...point(.45,0),...point(.66,0));
        p.lineTo(r,b);
    }
    p.closePath();
    return p;
}

function assemblySurface(doc,w,h) {
    const s = doc.createElement('canvas');
    s.width = Math.max(1,Math.ceil(w)); s.height = Math.max(1,Math.ceil(h));
    return s;
}

// Clip once per piece. Animation draws small cached images, never the
// original full-resolution photo or a freshly tessellated path.
// Rank by the assembled picture. Scatter reads this list backwards.
export function assemblyRank(order,x,y,w,h,count,random) {
    const a=x/w-.5,b=y/h-.5,r=Math.hypot(a,b);
    if(order==='center')return r;
    if(order==='outside')return -r;
    if(order==='left')return x/w;
    if(order==='top')return y/h;
    if(order==='spiral'){
        const ring=Math.round(r*Math.sqrt(count));
        return ring+(Math.atan2(b,a)+Math.PI)/(2*Math.PI);
    }
    return random;
}

// The two groups have their own clocks so no unmarked piece is still moving
// during the pause, even with overlapping arrivals. All times include the accent.
export function assemblyPhase(c,progress,count,marked) {
    const at=c.duration*(c.mode==='scatter'?1-progress:progress);
    const accent=c.finish==='none'?0:Math.min(c.finish==='click' ? .14 : .62,c.duration*.24);
    const motion=c.duration-accent;
    const late=marked || (c.finalDelay>0&&count>1?1:0);
    const split=count-late;
    const pause=late?Math.min(c.finalDelay,motion*.7):0;
    const fraction=split===0?1:!late?0:c.progressive?late/count:clamp(late/count,.27,.65);
    const first=(motion-pause)*(1-fraction),second=(motion-pause)*fraction;
    const done=at>=motion;
    const early=first>0?clamp(at/first,0,1):1;
    const last=done?1:second>0?clamp((at-first-pause)/second,0,1):0;
    const pauseStart=c.startDelay+(c.mode==='scatter'?c.duration-first-pause:first);
    return {split,early,last,pause,pauseStart,done,phase:accent?clamp((at-motion)/accent,0,1):0,
        settled:done?count:Math.floor(early*split+1e-8)+Math.floor(last*late+1e-8)};
}

function selectionMap(doc,canvas,size) {
    const map=assemblySurface(doc,size,size),g=map.getContext('2d');
    g.drawImage(canvas,0,0,size,size);
    const data=g.getImageData(0,0,size,size).data;
    map.width=map.height=1;
    return data;
}

// Bake the rim, lighting and soft shadow once. The animation only blits tiles.
function decorateTile(doc,tile,depth,back) {
    const {width:w,height:h}=tile;
    const pad=depth*4;
    const result=assemblySurface(doc,w+2*pad,h+2*pad);
    const g=result.getContext('2d');
    g.translate(pad,pad);
    if(depth){
        g.shadowColor='#040a1c90';g.shadowBlur=depth*1.55;g.shadowOffsetY=depth*1.5;
        g.drawImage(tile,0,depth);
        g.shadowColor='transparent';
        for(let i=depth-1;i>=0;i--)g.drawImage(tile,0,i);
        g.globalCompositeOperation='source-atop';
        g.fillStyle='#5a493f';g.fillRect(0,0,w,h+depth);
        g.globalCompositeOperation='source-over';
    }
    g.drawImage(tile,0,0);
    g.globalCompositeOperation='source-atop';
    const light=g.createLinearGradient(0,0,w,h);
    light.addColorStop(0,back?'#eff3f5':'#fff7df46');
    light.addColorStop(.52,back?'#b6c7d9':'#ffffff00');
    light.addColorStop(1,back?'#7888a0':'#0a15342b');
    g.fillStyle=light;g.fillRect(0,0,w,h);
    return result;
}

function preparePieces(doc, source, c) {
    const {width:w,height:h} = source;
    const maskSize = 384;
    let moving = source, base = null, coverage = null, priority=null;
    if (c.strokes.length) {
        moving = assemblySurface(doc,w,h);
        const g = moving.getContext('2d');
        brushAssembly(g,c.strokes,w,h);
        coverage = selectionMap(doc,moving,maskSize);
        base = assemblySurface(doc,w,h);
        const bg = base.getContext('2d');
        bg.drawImage(source,0,0); bg.globalCompositeOperation = 'destination-out'; bg.drawImage(moving,0,0);
        g.globalCompositeOperation = 'source-in'; g.drawImage(source,0,0);
    }
    if(c.lastStrokes.length){
        const mask=assemblySurface(doc,w,h);
        brushAssembly(mask.getContext('2d'),c.lastStrokes,w,h);
        priority=selectionMap(doc,mask,maskSize);
        mask.width=mask.height=1;
    }
    const board=c.board?assemblySurface(doc,w,h):null;
    const lines=board?.getContext('2d');
    const test=source.getContext('2d');
    const random = createRandom(c.seed+5), pieces = [];
    let marked=0;
    for (const cell of assemblyCells(w,h,c)) {
        const xs = cell.vertices.map(v=>v[0]), ys = cell.vertices.map(v=>v[1]);
        const pad = (cell.edges ? cell.tab : 0)+1;
        const l = Math.max(0,Math.floor(Math.min(...xs)-pad)), t = Math.max(0,Math.floor(Math.min(...ys)-pad));
        const r = Math.min(w,Math.ceil(Math.max(...xs)+pad)), b = Math.min(h,Math.ceil(Math.max(...ys)+pad));
        const path = outline(cell);
        let late=false;
        if (coverage||priority) {
            let hit = !coverage;
            scan: for(let j=Math.floor(t*maskSize/h);j<b*maskSize/h;j++){
                for(let i=Math.floor(l*maskSize/w);i<r*maskSize/w;i++){
                    const k=(j*maskSize+i)*4+3;
                    if((coverage&&!coverage[k])||(hit&&!priority?.[k]))continue;
                    if(test.isPointInPath(path,(i+.5)*w/maskSize,(j+.5)*h/maskSize)){
                        hit=true;late=!!priority?.[k];
                        if(!priority||late)break scan;
                    }
                }
            }
            if(!hit)continue;
        }
        if(late)marked++;
        if(lines){
            lines.lineJoin='round';lines.lineWidth=Math.max(2,Math.min(w,h)/250);
            lines.strokeStyle='#0f172a50';lines.stroke(path);
            lines.lineWidth*=.45;lines.strokeStyle='#d9eaff88';lines.stroke(path);
        }
        const tile = assemblySurface(doc,r-l,b-t), g = tile.getContext('2d');
        g.translate(-l,-t); g.clip(path); g.drawImage(moving,l,t,r-l,b-t,l,t,r-l,b-t);
        g.globalCompositeOperation='source-atop';
        g.lineWidth=Math.max(1,Math.min(w,h)/245);g.strokeStyle='#10192f70';g.stroke(path);
        g.lineWidth*=.45;g.strokeStyle='#ffffffc0';g.stroke(path);
        const x=(l+r)*.5,y=(t+b)*.5;
        const angle=Math.atan2(y-h*.5,x-w*.5)+(random()-.5)*1.5*c.randomness/100;
        const drift=(random()-.5)*c.randomness*.005;
        const direction=c.direction;
        const [vx,vy]=({top:[drift,-1],bottom:[drift,1],left:[-1,drift],right:[1,drift]})[direction]||
            [Math.cos(angle),Math.sin(angle)];
        const edgeX=vx>0?w-x:x,edgeY=vy>0?h-y:y;
        const edge=Math.min(edgeX/Math.abs(vx),edgeY/Math.abs(vy));
        const distance=(edge+Math.min(tile.width,tile.height)*.27)*c.spread/100;
        const depth=c.depth?Math.max(1,Math.round(Math.min(w,h)/290)):0;
        const back=c.motion==='flip'?decorateTile(doc,tile,depth,true):null;
        const front=depth?decorateTile(doc,tile,depth,false):tile;
        if(front!==tile)tile.width=tile.height=1;
        const spin=(random()-.5)*c.randomness*.038;
        const order=assemblyRank(c.order,x,y,w,h,c.count,random());
        pieces.push({tile:front,back,x,y,late,dx:vx*distance,dy:vy*distance,spin,order});
    }
    if(lines){
        lines.globalCompositeOperation='destination-in';
        lines.drawImage(moving,0,0);
    }
    const accent=c.finish==='glow'||c.finish==='sparkle'?moving:null;
    if(moving!==source&&!accent)moving.width=moving.height=1;
    pieces.sort((a,b)=>Number(a.late)-Number(b.late)||a.order-b.order);
    return {base,pieces,board,marked,accent};
}

// All piece clocks derive from one normalized time. Swapping modes runs
// exactly the same paths backwards, including the order of the pieces.
export function assemblyPose(c, piece, index, count, progress, height, out, joined=false) {
    const t=joined||c.mode==='assemble'?progress:1-progress;
    const stagger=c.order==='random' ? .36*c.randomness/100 : .65;
    const u=clamp(c.progressive ? t*count-index : (t-stagger*index/Math.max(1,count-1))/(1-stagger),0,1);
    let distance=1-smoothstep(u),fall=0;
    if(c.motion==='magnetic'){
        // Accelerate into the socket and settle after a small overshoot.
        if(u<.83)distance=1-(u/.83)**2;
        else distance=-.023*Math.sin(Math.PI*(u-.83)/.17)*(1-u)/.17;
    }else if(c.motion==='gravity'){
        const drop=Math.min(1,u/.72);
        distance=1-drop*drop;
        if(u>.72){
            const b=(u-.72)/.28;
            const arc=b<.66?b/.66:(b-.66)/.34;
            fall=-height*(b<.66 ? .078 : .019)*4*arc*(1-arc);
        }else if(c.direction!=='top'){
            fall=-height*.55*drop*(1-drop);
        }
    }
    let sway=0,turn=0;
    out.sx=out.sy=1;out.back=false;
    const sign=piece.spin<0?-1:1;
    if(c.motion==='spin'){
        turn=sign*2*Math.PI*distance;
    }else if(c.motion==='flip'){
        const face=Math.cos(Math.PI*distance);
        out.sx=Math.max(.012,Math.abs(face));out.back=face<0;
        out.sy=1-.13*Math.sin(Math.PI*distance);
    }else if(c.motion==='float'){
        const wave=Math.sin(u*Math.PI*2+index*2.4)*Math.sin(u*Math.PI);
        sway=height*.072*wave;turn=.26*wave;
        fall=-height*.10*Math.sin(Math.PI*u);
    }else if(c.motion==='explosion'){
        distance=1-u**3;turn=sign*3.2*distance;
        out.sx=out.sy=1+.45*Math.sin(Math.PI*u);
    }
    out.x=piece.x+piece.dx*distance+sway;
    out.y=piece.y+piece.dy*distance+fall;
    out.angle=piece.spin*distance+turn;
    out.alpha=clamp(u*5,0,1);
    return u;
}

export function assemblySamples(kind, rate=22050) {
    const random=createRandom(718);
    const data=new Float32Array(Math.ceil(rate*({click:.105,fall:.27,glass:.59,magic:.73}[kind]||.1)));
    const tone=(start,hz,level,decay,sweep=0)=>{
        const offset=Math.floor(start*rate);
        for(let i=offset;i<data.length;i++){
            const t=(i-offset)/rate;
            const env=Math.min(1,t*1200)*Math.exp(-t*decay);
            data[i]+=level*env*Math.sin(2*Math.PI*hz*t*(1+sweep*t));
        }
    };
    if(kind==='glass'){
        for(let i=0;i<14;i++)tone(random()*.19,1650+random()*6200,.17,11+random()*29,-.08);
    }else if(kind==='magic'){
        [784,988,1175,1568].forEach((hz,i)=>tone(i*.085,hz,.28,8,.02));
    }else if(kind==='fall'){
        tone(0,155,.62,25,-1.4);tone(.114,130,.33,33,-1.3);tone(.19,135,.16,46);
    }else{
        tone(0,864,.5,79);tone(.015,455,.49,56);
    }
    for(let i=0;i<data.length;i++){
        const noise=kind==='magic'?0:(random()-.5)*.52*Math.exp(-i/rate*(kind==='glass'?19:125));
        data[i]=clamp(data[i]+noise,-.92,.92);
    }
    return data;
}

function assemblyAudio(config) {
    let ac,master,key,buffer,failed=false;
    const active=new Set();
    function pause(){
        for(const node of active){node.onended=null;node.stop();node.disconnect();}
        active.clear();
    }
    function cue(c,narrating){
        if(!c.volume||c.sound==='off'||failed)return;
        try{
            if(!ac){
                ac=new AudioContext();
                master=ac.createGain();master.connect(ac.destination);
            }
            if(ac.state==='suspended')ac.resume().catch(()=>config.onSoundBlocked?.());
            if(key!==c.sound){
                const samples=assemblySamples(c.sound);
                buffer=ac.createBuffer(1,samples.length,22050);
                buffer.getChannelData(0).set(samples);key=c.sound;
            }
            if(active.size>=4)return;
            master.gain.value=c.volume*.01*(narrating ? .3 : 1);
            const node=ac.createBufferSource();
            node.buffer=buffer;node.connect(master);active.add(node);
            node.onended=()=>{active.delete(node);node.disconnect();};
            node.start();
        }catch{failed=true;config.onSoundBlocked?.();}
    }
    return {cue,pause,close(){pause();ac?.close().catch(()=>{});}};
}

// Clip the glints to the moving layer, including transparent images.
function assemblyAccent(ctx,surface,mask,pieces,kind,t) {
    if(!mask||!surface||!pieces.length||t<=0||t>=1)return;
    const {width:w,height:h}=surface,g=surface.getContext('2d');
    g.save();g.clearRect(0,0,w,h);
    if(kind==='glow'){
        const x=w*(t*1.8-.4),r=w*.44;
        const sheen=g.createLinearGradient(x-r,0,x+r,h*.22);
        sheen.addColorStop(0,'#ffedb500');sheen.addColorStop(.5,'#fff3bd9a');
        sheen.addColorStop(1,'#fffcee00');
        g.fillStyle=sheen;g.fillRect(0,0,w,h);
    }else{
        const n=Math.min(pieces.length,20);
        for(let i=0;i<n;i++){
            const p=pieces[Math.floor(i*pieces.length/n)];
            const a=clamp((t-(i%5)*.085)/.66,0,1);
            const r=Math.min(w,h)*(.016+.006*(i%4))*Math.sin(Math.PI*a);
            if(r<.2)continue;
            g.save();g.translate(p.x,p.y-a*h*.05);g.rotate(a*.7);
            g.fillStyle='#fff9d9';g.shadowColor='#ffbd58';g.shadowBlur=r*.52;
            g.beginPath();g.moveTo(0,-r);
            g.quadraticCurveTo(r*.09,-r*.09,r*.76,0);g.quadraticCurveTo(r*.09,r*.09,0,r);
            g.quadraticCurveTo(-r*.09,r*.09,-r*.76,0);g.quadraticCurveTo(-r*.09,-r*.09,0,-r);
            g.fill();g.restore();
        }
    }
    g.globalCompositeOperation='destination-in';g.drawImage(mask,0,0);g.restore();
    ctx.save();ctx.globalAlpha=Math.sin(Math.PI*t);ctx.drawImage(surface,0,0);ctx.restore();
}

function mountAssembly(canvas,ctx,config){
    const doc=canvas.ownerDocument||document, preview=config.assemblyPreview===true;
    const clock=preview?null:config.playbackClock;
    const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    const audio=assemblyAudio(config);
    let c=assemblySettings(config),source=null,base=null,pieces=[],geometry='',resource;
    let disposed=false,playing=!preview,audible=!preview,frame=null,timer=null;
    let time=0,epoch=0,last=-Infinity,hiddenAt=null,lastCue=-Infinity,crossed=0;
    let board=null,marked=0,accent=null,overlay=null,clicked=false;
    const pose={};
    const end=()=>c.startDelay+c.duration;
    const clears=()=>c.mode==='assemble'&&!c.keepCompleted;
    const total=()=>end()+assemblyTail(c);
    const src=config.imgSrc||config.layerImageSrc||'';

    function release(){
        for(const p of pieces){
            p.tile.width=p.tile.height=1;
            if(p.back)p.back.width=p.back.height=1;
        }
        for(const layer of [base,board,accent,overlay]){
            if(layer&&layer!==source)layer.width=layer.height=1;
        }
        pieces=[];base=board=accent=overlay=null;marked=0;
    }
    function prepare(){
        const key=JSON.stringify([c.shape,c.count,c.seed,c.spread,c.randomness,c.direction,c.motion,c.strokes,c.lastStrokes,c.order,c.board,c.depth,c.finish]);
        if(geometry===key||!source)return;
        geometry=key;release();
        ({pieces,base,board,marked,accent}=preparePieces(doc,source,c));
        if(accent)overlay=assemblySurface(doc,source.width,source.height);
        config.onPieceCount?.(pieces.length,marked);
    }
    function paint(t,withSound=false,inspect=false){
        time=Math.max(0,t);
        if(!source||disposed)return;
        const {width:w,height:h}=canvas;
        const progress=time>=end()?1:clamp((time-c.startDelay)/c.duration,0,1);
        const part=assemblyPhase(c,progress,pieces.length,marked);
        const still=reduced?.matches&&!preview;
        const fade=clears()?(time>=total()?1:clamp(((time-end())/assemblyTail(c)-.6)/.4,0,1)):0;
        const assemble=c.mode==='assemble';
        ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
        ctx.clearRect(0,0,w,h);
        if(inspect||((part.done||still&&assemble&&time>=c.startDelay)&&fade===0)
            ||still&&!assemble&&time<c.startDelay){
            ctx.drawImage(source,0,0);
            if(!inspect&&!still)assemblyAccent(ctx,overlay,accent,pieces,c.finish,part.phase);
        }else{
            if(base)ctx.drawImage(base,0,0);
            if(fade>0){
                if(fade<1&&!still){ctx.globalAlpha=1-fade;ctx.drawImage(source,0,0);}
            }else if(!still&&(assemble||progress<1)){
                if(board){
                    ctx.globalAlpha=assemble?1:clamp((1-progress)*8,0,1);
                    ctx.drawImage(board,0,0);ctx.globalAlpha=1;
                }
                let visible=!!board||!!base;
                for(let i=0;i<pieces.length;i++){
                    const p=pieces[i],early=i<part.split;
                    assemblyPose(c,p,early?i:i-part.split,early?part.split:pieces.length-part.split,
                        early?part.early:part.last,h,pose,true);
                    if(!pose.alpha)continue;
                    visible=true;
                    const face=pose.back?p.back:p.tile;
                    ctx.save();ctx.globalAlpha=pose.alpha;
                    ctx.translate(pose.x,pose.y);ctx.rotate(pose.angle);
                    if(pose.sx!==1||pose.sy!==1)ctx.scale(pose.sx,pose.sy);
                    ctx.drawImage(face,-face.width*.5,-face.height*.5);
                    ctx.restore();
                }
                if(!visible){
                    ctx.fillStyle='transparent';ctx.fillRect(0,0,1,1);config.onTransparentFrame?.();
                }
            }else if(!base){
                ctx.fillStyle='transparent';ctx.fillRect(0,0,1,1);config.onTransparentFrame?.();
            }
        }
        ctx.restore();
        const complete=assemble?part.done:progress>0;
        const hits=c.progressive?(assemble?part.settled:pieces.length-part.settled):Number(complete);
        if(withSound&&!still&&pieces.length){
            if(c.finish==='click'&&complete&&!clicked){
                audio.cue({...c,sound:'click'},clock?.isNarrating?.());lastCue=time;
            }else if(hits>crossed&&time-lastCue>=.095){
                audio.cue(c,clock?.isNarrating?.());lastCue=time;
            }
        }
        clicked=complete;crossed=hits;
        config.onAssemblyTime?.(time,playing);
        if(part.pause&&time>=part.pauseStart&&time<part.pauseStart+part.pause){
            return part.pauseStart+part.pause-time;
        }
        return 0;
    }
    function cancel(){
        if(frame!==null)cancelAnimationFrame(frame);
        if(timer!==null)clearTimeout(timer);
        frame=timer=null;
    }
    function schedule(wait=0){
        if(disposed||!source||!playing||doc.hidden||timer!==null||frame!==null)return;
        if(wait>.045)timer=setTimeout(wake,Math.min(clock ? .16 : 60,wait)*1000);
        else frame=requestAnimationFrame(tick);
    }
    function wake(){timer=null;schedule();}
    function tick(now){
        frame=null;
        if(disposed||!playing||doc.hidden)return;
        if(now-last<1000/TARGET_FPS-.5){schedule();return;}
        last=now;
        if(clock?.isRunning?.()===false){audio.pause();schedule(.1);return;}
        const t=clock?.getTime?clock.getTime(now,true):(now-epoch)/1000;
        if(c.fitSlide&&clock){
            const duration=clock.getDuration?.(true);
            if(Number.isFinite(duration)&&duration>0)c.duration=fitAssembly(c,duration);
        }
        if(t<c.startDelay){
            if(time>c.startDelay)paint(t);
            if(preview)config.onAssemblyTime?.(Math.max(0,t),true);
            schedule(preview?0:c.startDelay-t);return;
        }
        if(t>=total()){
            playing=false;paint(total(),audible);return;
        }
        if(reduced?.matches&&!preview){
            paint(t);if(clears())schedule(total()-t);else playing=false;
            return;
        }
        const hold=(!clock||t!==time||reduced?.matches)?paint(t,audible):0;
        if(hold&&!preview){schedule(hold);return;}
        schedule(t>=end()&&!preview?end()+.6*assemblyTail(c)-t:0);
    }
    function play(offset=0,withSound=true){
        if(disposed)return;
        cancel();audio.pause();playing=true;audible=withSound;
        last=lastCue=-Infinity;
        const wait=preview||clock?0:clamp(safeNumber(config.playbackStartDelayMs,0),0,60000);
        epoch=performance.now()-offset*1000+wait;
        paint(offset);schedule();
    }
    function pause(){
        playing=false;cancel();audio.pause();config.onAssemblyTime?.(time,false);
    }
    function visibility(){
        if(doc.hidden){hiddenAt=performance.now();cancel();audio.pause();}
        else{
            if(hiddenAt!==null)epoch+=performance.now()-hiddenAt;
            hiddenAt=null;schedule();
        }
    }
    function loaded(ok){
        if(disposed)return;
        const img=resource?.image;
        const size=calculateCappedSize(ok?img.naturalWidth||img.width:960,ok?img.naturalHeight||img.height:540);
        canvas.width=size.width;canvas.height=size.height;
        source=assemblySurface(doc,size.width,size.height);
        if(ok)source.getContext('2d').drawImage(img,0,0,size.width,size.height);
        else if(src)config.onError?.();
        if(img&&!resource.isPreloaded)img.onload=img.onerror=null;
        prepare();config.onResize?.(canvas);
        if(playing)play(time,audible);else paint(time);
        config.onReady?.();
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;cancel();audio.close();doc.removeEventListener('visibilitychange',visibility);
        if(resource?.image&&!resource.isPreloaded)resource.image.onload=resource.image.onerror=null;
        release();if(source)source.width=source.height=1;source=resource=null;
    }
    cleanup.restart=settings=>{
        if(disposed)return;
        c=assemblySettings({...c,...settings});prepare();play(0,settings?.audible!==false);
    };
    cleanup.pause=pause;cleanup.play=play;
    cleanup.seek=t=>{if(!disposed){pause();paint(clamp(t,0,total()));}};
    cleanup.inspect=()=>{if(!disposed){pause();paint(time,false,true);}};
    doc.addEventListener('visibilitychange',visibility);
    resource=src?createEffectImage(config,src):null;
    if(!resource?.image)loaded(false);
    else if(resource.isPreloaded)loaded(true);
    else{
        resource.image.onload=()=>loaded(true);resource.image.onerror=()=>loaded(false);
        resource.image.src=src;
    }
    return cleanup;
}

export function mount(canvas, ctx, config) {
    config ??= {};
    if(config.assemblyVersion===1)return mountAssembly(canvas,ctx,config);
    return mountPlannerTimedEffect(plannerUntimedMount,canvas,ctx,config);
}
