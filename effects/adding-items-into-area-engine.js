import { createEffectImage } from './effect-media.js';

// Output + background cache + six 128px sprites = at most 1,941,504 pixels.
export const MAX_ANIMATED_PIXELS = 921600;
export const SPRITE_PIXELS = 6 * 128 * 128;
export const MAX_TOTAL_SURFACE_PIXELS = MAX_ANIMATED_PIXELS * 2 + SPRITE_PIXELS;
export const TARGET_FPS = 30;
export const MAX_COUNT = 96;
export const DEFAULTS = Object.freeze({
    opacity: 1, startDelay: 0.5, duration: 0.6, speed: 10, easing: 'natural',
    size: 9, count: 12, arc: 35, gap: 0.12, layout: 'random',
    position: Object.freeze({ x: 0.65, y: 0.6 }),
    area: Object.freeze({ width: 0.5, height: 0.55 }),
    origin: Object.freeze({ x: 0.08, y: 0.2 }),
    origins: Object.freeze([Object.freeze({ x: 0.12, y: 0.85 }), Object.freeze({ x: 0.9, y: 0.12 })]),
    initialState: 'hidden', finalState: 'settled', imgSrc: '', imgSrc2: ''
});
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
function number(value, fallback) {
    return value === null || value === '' || typeof value === 'boolean' || !Number.isFinite(Number(value))
        ? fallback : Number(value);
}
function point(value, fallback) {
    return { x: clamp(number(value?.x, fallback.x), 0, 1), y: clamp(number(value?.y, fallback.y), 0, 1) };
}
export function normalizeConfig(input = {}) {
    const c = input && typeof input === 'object' ? input : {};
    const area = { width: clamp(number(c.area?.width, DEFAULTS.area.width), 0.05, 1),
        height: clamp(number(c.area?.height, DEFAULTS.area.height), 0.05, 1) };
    const position = point(c.position, DEFAULTS.position);
    position.x = clamp(position.x, area.width / 2, 1 - area.width / 2);
    position.y = clamp(position.y, area.height / 2, 1 - area.height / 2);
    return {
        opacity: clamp(number(c.opacity, DEFAULTS.opacity), 0, 1),
        startDelay: clamp(number(c.startDelay, DEFAULTS.startDelay), 0, 30),
        duration: clamp(number(c.duration, DEFAULTS.duration), 0.15, 5),
        speed: clamp(number(c.speed, DEFAULTS.speed), 0.25, 20),
        easing: ['smooth', 'sharp', 'elastic', 'natural'].includes(c.easing) ? c.easing : DEFAULTS.easing,
        size: clamp(number(c.size, DEFAULTS.size), 1, 30),
        count: Math.round(clamp(number(c.count, DEFAULTS.count), 1, MAX_COUNT)),
        layout: c.layout === 'grid' ? 'grid' : DEFAULTS.layout,
        arc: clamp(number(c.arc, DEFAULTS.arc), 0, 100),
        gap: clamp(number(c.gap, DEFAULTS.gap), 0, 3), area, position,
        origin: point(c.origin, DEFAULTS.origin),
        origins: (Array.isArray(c.origins) ? c.origins : DEFAULTS.origins).slice(0, 7).map(p => point(p, DEFAULTS.origin)),
        initialState: c.initialState === 'origins' ? 'origins' : DEFAULTS.initialState,
        finalState: c.finalState === 'hidden' ? 'hidden' : DEFAULTS.finalState,
        imgSrc: typeof c.imgSrc === 'string' ? c.imgSrc.trim() : '',
        imgSrc2: typeof c.imgSrc2 === 'string' ? c.imgSrc2.trim() : '',
        preloadedImages: c.preloadedImages && typeof c.preloadedImages.get === 'function' ? c.preloadedImages : null,
        layerImageSrc: typeof c.layerImageSrc === 'string' ? c.layerImageSrc : '',
        layerPlacement: c.layerPlacement === 'foreground' ? 'foreground' : 'background',
        playbackStartDelayMs: clamp(number(c.playbackStartDelayMs, 0), 0, 60000),
        onResize: typeof c.onResize === 'function' ? c.onResize : null
    };
}
export function exportConfig(config) {
    const normalized = normalizeConfig(config);
    return Object.fromEntries(Object.keys(DEFAULTS).map(key => [key, normalized[key]]));
}
export function calculateCappedSize(w, h) {
    w = clamp(number(w, 1920), 1, 1e9); h = clamp(number(h, 1080), 1, 1e9);
    const scale = Math.min(1, Math.sqrt(MAX_ANIMATED_PIXELS / (w * h)), 4096 / w, 4096 / h);
    return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)) };
}
export function buildPlan(width, height, config) {
    const c = normalizeConfig(config);
    const aw = c.area.width * width, ah = c.area.height * height;
    let columns = 1, cell = 0;
    for (let n = 1; n <= c.count; n++) {
        const candidate = Math.min(aw / n, ah / Math.ceil(c.count / n));
        if (candidate > cell) { columns = n; cell = candidate; }
    }
    const rows = Math.ceil(c.count / columns);
    let size = Math.min(c.size / 100 * width, cell * 0.84);
    const left = c.position.x * width - columns * cell / 2;
    const top = c.position.y * height - rows * cell / 2;
    const origins = [c.origin, ...c.origins];
    const targets = Array.from({ length: c.count }, (_, i) => ({
        x: left + (i % columns + 0.5) * cell,
        y: top + (rows - 1 - Math.floor(i / columns) + 0.5) * cell
    }));
    if (c.layout === 'random') {
        // Reproducible randomness keeps replay, edit mode and export consistent.
        // Packing is bounded setup work; no collision work happens during animation.
        let seed = 0x9e3779b9;
        const random = () => {
            seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
            return (seed >>> 0) / 4294967296;
        };
        const areaLeft = c.position.x * width - aw / 2, areaTop = c.position.y * height - ah / 2;
        let packed = false;
        for (let pass = 0; pass < 5 && !packed; pass++) {
            packed = true;
            for (let i = 0; i < c.count; i++) {
                let placed = false;
                for (let attempt = 0; attempt < 64; attempt++) {
                    const x = areaLeft + size / 2 + random() * (aw - size);
                    const y = areaTop + size / 2 + random() * (ah - size);
                    let free = true;
                    for (let j = 0; j < i; j++) {
                        if (Math.abs(x - targets[j].x) < size * 1.08 && Math.abs(y - targets[j].y) < size * 1.08) { free = false; break; }
                    }
                    if (free) { targets[i].x = x; targets[i].y = y; placed = true; break; }
                }
                if (!placed) { packed = false; break; }
            }
            if (!packed) size *= 0.85;
        }
        if (!packed) {
            // Guaranteed fit even in an unusually narrow or dense rectangle.
            for (let i = 0; i < c.count; i++) {
                targets[i].x = left + (i % columns + 0.5) * cell + (random() - 0.5) * (cell - size);
                targets[i].y = top + (rows - 1 - Math.floor(i / columns) + 0.5) * cell + (random() - 0.5) * (cell - size);
            }
        }
    }
    return targets.map((target, i) => ({
        x: target.x, y: target.y,
        fromX: origins[i % origins.length].x * width,
        fromY: origins[i % origins.length].y * height,
        size, sprite: i % 6
    }));
}
function ease(t, style) {
    if (style === 'sharp') return t;
    if (style === 'smooth') return t * t * (3 - 2 * t);
    if (style === 'elastic') return clamp(1 - Math.pow(1 - t, 3) * Math.cos(t * Math.PI * 3), 0, 1);
    return 1 - Math.pow(1 - t, 3);
}

export function mount(canvas, ctx, config) {
    let cfg = normalizeConfig(config), disposed = false, generation = 0;
    let frame = null, timer = null, start = 0, pausedAt = null, lastPaint = -Infinity;
    let plan = [], total = 0, previewState = null;
    let background = null, atlas = null, pending = [], sources = '', loading = false;
    const owner = canvas.ownerDocument || document;
    const motion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    function stop() {
        if (frame !== null) cancelAnimationFrame(frame);
        if (timer !== null) clearTimeout(timer);
        frame = timer = null;
    }
    function releasePending() {
        generation++;
        for (const img of pending) img.onload = img.onerror = null;
        pending = [];
    }
    function releaseSurface(surface) { if (surface) surface.width = surface.height = 1; }
    function surface(w, h) {
        const s = owner.createElement('canvas'); s.width = w; s.height = h; return s;
    }
    function resize(w, h) {
        const size = calculateCappedSize(w, h);
        if (canvas.width !== size.width) canvas.width = size.width;
        if (canvas.height !== size.height) canvas.height = size.height;
        cfg.onResize?.(canvas);
    }
    function makeAtlas(image) {
        releaseSurface(atlas); atlas = surface(768, 128);
        const a = atlas.getContext('2d');
        const colors = ['#ff795e', '#f9c74f', '#51c9df', '#b394f6', '#f381b1', '#75d6a0'];
        for (let i = 0; i < 6; i++) {
            if (image && i > 0) {
                a.drawImage(atlas, 0, 0, 128, 128, i * 128, 0, 128, 128);
            } else if (image) {
                const ratio = Math.min(120 / (image.naturalWidth || image.width), 120 / (image.naturalHeight || image.height));
                const w = (image.naturalWidth || image.width) * ratio, h = (image.naturalHeight || image.height) * ratio;
                a.drawImage(image, i * 128 + (128 - w) / 2, (128 - h) / 2, w, h);
            } else {
                a.fillStyle = colors[i]; a.fillRect(i * 128 + 6, 6, 116, 116);
                a.fillStyle = '#ffffff66'; a.fillRect(i * 128 + 15, 15, 98, 7);
                a.fillStyle = '#00000022'; a.fillRect(i * 128 + 15, 106, 98, 7);
            }
        }
    }
    function draw(elapsed) {
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (background) ctx.drawImage(background, 0, 0, canvas.width, canvas.height);
        // A transparent initial state is a valid first paint for the player's readiness gate.
        if (!loading && !background) { ctx.globalAlpha = 0; ctx.fillRect(0, 0, 1, 1); }
        const final = elapsed >= total;
        const action = cfg.duration / cfg.speed, step = (cfg.duration + cfg.gap) / cfg.speed;
        ctx.globalAlpha = cfg.opacity;
        if (atlas && !(final && cfg.finalState === 'hidden')) {
            for (let i = 0; i < plan.length; i++) {
                const item = plan[i], local = elapsed - i * step;
                if (local < 0 && cfg.initialState === 'hidden') continue;
                const t = clamp(local / action, 0, 1), p = ease(t, cfg.easing);
                const x = item.fromX + (item.x - item.fromX) * p;
                const y = item.fromY + (item.y - item.fromY) * p - Math.sin(Math.PI * p) * cfg.arc / 100 * canvas.height * 0.65;
                ctx.drawImage(atlas, item.sprite * 128, 0, 128, 128, x - item.size / 2, y - item.size / 2, item.size, item.size);
            }
        }
        ctx.restore();
    }
    function wake() { timer = null; schedule(); }
    function schedule() {
        if (disposed || loading || owner.hidden || motion?.matches || previewState || frame !== null || timer !== null) return;
        const elapsed = (performance.now() - start) / 1000;
        if (elapsed >= total) { draw(total); return; }
        const step = (cfg.duration + cfg.gap) / cfg.speed;
        const action = cfg.duration / cfg.speed;
        if (elapsed < 0) { timer = setTimeout(wake, -elapsed * 1000); return; }
        const local = elapsed % step;
        if (local >= action && cfg.gap > 0) {
            draw(elapsed);
            timer = setTimeout(wake, (step - local) * 1000); return;
        }
        frame = requestAnimationFrame(tick);
    }
    function tick(timestamp) {
        frame = null;
        if (disposed || owner.hidden) return;
        const elapsed = (timestamp - start) / 1000;
        if (timestamp - lastPaint >= 1000 / TARGET_FPS || elapsed >= total) {
            draw(elapsed); lastPaint = timestamp;
        }
        schedule();
    }
    function cycle() {
        stop();
        plan = buildPlan(canvas.width, canvas.height, cfg);
        total = (cfg.count * cfg.duration + (cfg.count - 1) * cfg.gap) / cfg.speed;
        start = performance.now() + cfg.startDelay * 1000 + cfg.playbackStartDelayMs;
        pausedAt = owner.hidden ? performance.now() : null; lastPaint = -Infinity;
        draw(motion?.matches || previewState === 'final' ? total : -1);
        schedule();
    }
    function loadMedia() {
        stop(); releasePending(); loading = true;
        releaseSurface(background); background = null;
        const bgSource = cfg.imgSrc || cfg.layerImageSrc;
        const itemSource = cfg.imgSrc2 || (cfg.layerPlacement === 'foreground' ? bgSource : '');
        const backgroundSource = cfg.layerPlacement === 'foreground' ? '' : bgSource;
        sources = JSON.stringify([backgroundSource, itemSource]);
        resize(canvas.width > 320 ? canvas.width : 1920, canvas.width > 320 ? canvas.height : 1080);
        makeAtlas(null); draw(-1);
        const token = generation;
        let remaining = 2;
        function ready() {
            if (disposed || token !== generation) return;
            if (--remaining === 0) { loading = false; pending = []; cycle(); }
        }
        function acquire(source, consume) {
            if (!source) { ready(); return; }
            const resource = createEffectImage(cfg, source), image = resource.image;
            function loaded() {
                if (disposed || token !== generation) return;
                if (!resource.isPreloaded && image) image.onload = image.onerror = null;
                if (image && (image.naturalWidth || image.width) && (image.naturalHeight || image.height)) consume(image);
                ready();
            }
            if (resource.isPreloaded) loaded();
            else if (image) {
                pending.push(image); image.onload = loaded;
                image.onerror = () => { if (disposed || token !== generation) return; image.onload = image.onerror = null; ready(); };
                image.src = source;
            } else ready();
        }
        function cacheBackground(image) {
            resize(image.naturalWidth || image.width, image.naturalHeight || image.height);
            background = surface(canvas.width, canvas.height);
            background.getContext('2d').drawImage(image, 0, 0, background.width, background.height);
        }
        if (backgroundSource && backgroundSource === itemSource) {
            // The maker may use one image for both roles: acquire/decode it only once.
            acquire(backgroundSource, image => { cacheBackground(image); makeAtlas(image); });
            ready();
        } else {
            acquire(backgroundSource, cacheBackground);
            acquire(itemSource, makeAtlas);
        }
    }
    function restart(nextConfig) {
        if (disposed) return;
        cfg = normalizeConfig({ ...cfg, ...nextConfig }); previewState = null;
        const bg = cfg.imgSrc || cfg.layerImageSrc;
        const nextSources = JSON.stringify([cfg.layerPlacement === 'foreground' ? '' : bg,
            cfg.imgSrc2 || (cfg.layerPlacement === 'foreground' ? bg : '')]);
        if (sources !== nextSources) loadMedia();
        else if (!loading) cycle();
    }
    function visibility() {
        if (disposed) return;
        if (owner.hidden) { pausedAt = performance.now(); stop(); }
        else { if (pausedAt !== null) start += performance.now() - pausedAt; pausedAt = null; schedule(); }
    }
    function reducedMotion() { if (!disposed) cycle(); }
    owner.addEventListener('visibilitychange', visibility);
    motion?.addEventListener?.('change', reducedMotion);
    loadMedia();
    function cleanup() {
        if (disposed) return;
        disposed = true; stop(); releasePending();
        owner.removeEventListener('visibilitychange', visibility);
        motion?.removeEventListener?.('change', reducedMotion);
        releaseSurface(background); releaseSurface(atlas); background = atlas = null; plan = [];
        cfg = null;
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.restore();
    }
    cleanup.restart = restart;
    cleanup.showState = state => {
        if (disposed) return;
        stop(); previewState = state === 'initial' ? 'initial' : 'final';
        if (loading) return; // cycle() will draw this snapshot after the current media is ready.
        draw(previewState === 'final' ? total : -1);
    };
    return cleanup;
}
