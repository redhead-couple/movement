import { createEffectImage } from './effect-media.js';

const MAX_PIXELS = 2073600;
const FRAME_MS = 1000 / 30;
const bound = (value, fallback, min, max) => {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

export function normalizeConfig(config) {
    const input = config || {};
    // Legacy Blur only stored a peak radius and the direction of focus.
    const peak = bound(input.blurIntensity, 20, 0, 50);
    const out = input.mode === 'out';
    const values = {
        blurStart: bound(input.blurStart, out ? 0 : peak, 0, 50),
        blurEnd: bound(input.blurEnd, out ? peak : 0, 0, 50),
        duration: bound(input.plannerDuration, bound(input.duration, 3, 0.1, 86400), 0.1, 86400),
        startDelay: bound(input.startDelay, 0, 0, 5),
        easing: input.easing === 'smooth' ? 'smooth' : 'linear'
    };
    for (const suffix of ['Start', 'End']) {
        values['zoom' + suffix] = bound(input['zoom' + suffix], 1, 0.1, 5);
        values['x' + suffix] = bound(input['x' + suffix], 0.5, 0, 1);
        values['y' + suffix] = bound(input['y' + suffix], 0.5, 0, 1);
    }
    return values;
}

export function mount(canvas, ctx, config = {}) {
    const owner = canvas.ownerDocument || document;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let cfg, source, pending, cache, soft, frame = null, timer = null;
    let active = true, state = null, elapsed = 0, last = null, delay = 0, armedAt;
    let done = false;
    const mix = (a, b, p) => a + (b - a) * p;

    function cancel() {
        if (frame !== null) cancelAnimationFrame(frame);
        if (timer !== null) clearTimeout(timer);
        frame = timer = last = null;
    }

    function draw(p) {
        const t = cfg.easing === 'smooth' ? (1 - Math.cos(Math.PI * p)) / 2 : p;
        const zoom = mix(cfg.zoomStart, cfg.zoomEnd, t);
        const x = mix(cfg.xStart, cfg.xEnd, t);
        const y = mix(cfg.yStart, cfg.yEnd, t);
        const radius = mix(cfg.blurStart, cfg.blurEnd, t);
        const w = cache.width, h = cache.height;
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        // Use Zoom's source coordinates. Crop before filtering to bound work at 5x.
        const sw = w / zoom, sh = h / zoom;
        const sx = w * x - sw / 2, sy = h * y - sh / 2;
        ctx.save();
        ctx.clearRect(0, 0, w, h);
        ctx.filter = 'none';
        if (radius < 1.5) {
            // Retain fine detail as the image comes into focus.
            if (radius > 0) ctx.filter = 'blur(' + radius + 'px)';
            ctx.drawImage(cache, sx, sy, sw, sh, 0, 0, w, h);
        } else {
            // A reusable smaller surface limits the live filter to about 4 px.
            // Only the occupied rectangle changes as the focus moves.
            const scale = Math.min(0.5, 4 / radius);
            const dw = Math.max(1, Math.ceil(w * scale)), dh = Math.max(1, Math.ceil(h * scale));
            const g = soft.getContext('2d');
            g.clearRect(0, 0, dw + 1, dh + 1);
            g.filter = 'blur(' + radius * scale + 'px)';
            g.drawImage(cache, sx, sy, sw, sh, 0, 0, dw, dh);
            ctx.drawImage(soft, 0, 0, dw, dh, 0, 0, w, h);
        }
        ctx.restore();
    }

    function tick(now) {
        frame = null;
        if (!active || owner.hidden || done) return;
        if (last === null) last = now;
        const dt = now - last;
        if (dt >= FRAME_MS - 0.5 || elapsed + dt >= cfg.duration * 1000) {
            elapsed += dt;
            last = now;
            done = elapsed >= cfg.duration * 1000;
            draw(done ? 1 : elapsed / (cfg.duration * 1000));
        }
        if (!done) frame = requestAnimationFrame(tick);
    }

    function resume() {
        if (!active || !cache || owner.hidden || done || frame !== null || timer !== null) return;
        if (delay > 0) {
            armedAt = performance.now();
            timer = setTimeout(() => { timer = null; delay = 0; resume(); }, delay);
        } else frame = requestAnimationFrame(tick);
    }

    function start() {
        cancel();
        if (!cache) return;
        elapsed = 0;
        delay = cfg.startDelay * 1000;
        done = state !== null || reduced || (cfg.blurStart === cfg.blurEnd &&
            cfg.zoomStart === cfg.zoomEnd && cfg.xStart === cfg.xEnd && cfg.yStart === cfg.yEnd);
        draw(state ?? (reduced ? 1 : 0));
        resume();
    }

    function visibility() {
        if (owner.hidden) {
            if (timer !== null) delay = Math.max(0, delay - (performance.now() - armedAt));
            cancel();
        } else resume();
    }

    function release() {
        cancel();
        if (pending) pending.onload = pending.onerror = null;
        if (cache) cache.width = cache.height = soft.width = soft.height = 1;
        pending = cache = soft = null;
    }

    function update(progress, changes) {
        if (!active) return;
        state = progress;
        config = { ...config, ...changes };
        cfg = normalizeConfig(config);
        const src = [config.imgSrc, config.layerImageSrc].find(s => typeof s === 'string' && s.trim()) || '';
        if (src === source) { start(); return; }
        release();
        source = src;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (!src) { config.onImageStatus?.('empty'); return; }
        config.onImageStatus?.('loading');
        const { image, isPreloaded } = createEffectImage(config, src);
        function ready() {
            if (!active || (!isPreloaded && image !== pending)) return;
            const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
            if (!(w > 0 && h > 0)) { failed(); return; }
            if (pending) pending.onload = pending.onerror = null;
            pending = null;
            const scale = Math.min(1, Math.sqrt(MAX_PIXELS / w / h), 4096 / Math.max(w, h));
            cache = owner.createElement('canvas');
            cache.width = canvas.width = Math.max(1, Math.floor(w * scale));
            cache.height = canvas.height = Math.max(1, Math.floor(h * scale));
            cache.getContext('2d').drawImage(image, 0, 0, cache.width, cache.height);
            soft = owner.createElement('canvas');
            soft.width = Math.ceil(cache.width / 2);
            soft.height = Math.ceil(cache.height / 2);
            config.onResize?.(canvas);
            config.onImageStatus?.('ready');
            start();
        }
        function failed() {
            if (!active || (!isPreloaded && image !== pending)) return;
            release();
            source = undefined;
            config.onImageStatus?.('error');
        }
        if (isPreloaded) ready();
        else if (image) {
            pending = image;
            image.onload = ready;
            image.onerror = failed;
            image.src = src;
        } else failed();
    }

    owner.addEventListener('visibilitychange', visibility);
    update(null);
    function cleanup() {
        if (!active) return;
        active = false;
        owner.removeEventListener('visibilitychange', visibility);
        release();
    }
    cleanup.restart = changes => update(null, changes);
    cleanup.showState = (p, changes) => update(p === 1 ? 1 : 0, changes);
    return cleanup;
}
