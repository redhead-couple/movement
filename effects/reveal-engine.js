import { createEffectImage } from './effect-media.js';

// One bounded source cache, the output and (only for soft edges) a small mask.
export const MAX_ANIMATED_PIXELS = 1280 * 720;
export const TARGET_FPS = 30;
const MASK_SIZE = 640;
export const SHAPES = Object.freeze(['circle', 'square', 'diamond', 'star', 'heart', 'bloom']);
export const DEFAULTS = Object.freeze({
    mode: 'reveal', shape: 'circle', x: 50, y: 50, delay: 0, duration: 2,
    easing: 'smooth', softness: 0, glow: 0, rotation: 0, zoom: 0,
    outward: false, reverseAfter: false, hold: 1, pause: 0
});

function bound(value, fallback, min, max) {
    const n = typeof value === 'number' || typeof value === 'string' && value.trim() ? Number(value) : NaN;
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

export function revealSettings(input = {}) {
    const c = input || {};
    const value = (key, max, min = 0) => bound(c[key], DEFAULTS[key], min, max);
    return {
        mode: c.mode === 'hide' ? 'hide' : 'reveal',
        shape: SHAPES.includes(c.shape) ? c.shape : 'circle',
        x: value('x', 100), y: value('y', 100),
        delay: value('delay', 86400), duration: value('duration', 86400, .05),
        easing: ['linear','in','out','smooth'].includes(c.easing) ? c.easing : 'smooth',
        softness: value('softness', 45), glow: value('glow', 100),
        rotation: value('rotation', 360, -360), zoom: value('zoom', 100),
        outward: c.outward === true, reverseAfter: c.reverseAfter === true,
        hold: value('hold', 86400), pause: value('pause', 86400)
    };
}

export function revealSize(width, height) {
    const w = bound(width, 1280, 1, 1e9), h = bound(height, 720, 1, 1e9);
    const scale = Math.min(1, 8192/w, 8192/h, Math.sqrt(MAX_ANIMATED_PIXELS / (w*h)));
    return { width: Math.max(1, Math.floor(w*scale)), height: Math.max(1, Math.floor(h*scale)) };
}

export function revealLength(c) {
    return c.delay + (c.duration+c.pause)*(c.reverseAfter ? 2 : 1) + (c.reverseAfter ? c.hold : 0);
}

// Output is the visible fraction of the move. A pause holds the
// halfway frame of each leg, including asymmetric easing.
export function revealProgress(c, seconds, reduced = false) {
    // Snap endpoints even when sums of fractional seconds round down.
    const initial = c.mode === 'hide' ? 1 : 0;
    if (seconds <= c.delay) return initial;
    if (seconds >= revealLength(c)) return c.reverseAfter ? initial : 1-initial;
    const leg = c.duration+c.pause;
    let t = seconds-c.delay;
    const returning = c.reverseAfter && t >= leg+c.hold;
    if (returning) t -= leg+c.hold;
    else if (t>=leg) return 1-initial;
    let p = Math.min(1, Math.max(0, (t > c.duration/2 ? Math.max(c.duration/2, t-c.pause) : t)/c.duration));
    if (reduced) p = t < c.duration/2 ? 0 : 1;
    else if (c.easing === 'smooth') p = p*p*(3-2*p);
    else if (c.easing === 'in') p *= p;
    else if (c.easing === 'out') p = p*(2-p);
    if (returning) p = 1-p;
    return c.mode === 'hide' ? 1-p : p;
}

// Store each outline in unit coordinates. Its inscribed radius gives a
// conservative full-cover scale for every origin, aspect ratio and angle.
function outline(shape) {
    const path = new Path2D();
    if (shape === 'circle') {
        path.arc(0, 0, 1, 0, 2*Math.PI);
        return { path, inner: 1 };
    }
    if (shape === 'square') {
        path.rect(-1,-1,2,2);
        return { path, inner: 1 };
    }
    const n = shape === 'star' ? 10 : shape === 'diamond' ? 4 : 120;
    let inner = 1, px, py;
    for (let i=0; i<=n; i++) {
        const a = 2*Math.PI*i/n;
        let r = 1;
        if (shape === 'star' && i%2) r = .5;
        if (shape === 'bloom') r = .83 + .1*Math.cos(a*6) + .05*Math.sin(a*3);
        let x = r*Math.sin(a), y = -r*Math.cos(a);
        if (shape === 'heart') {
            x = Math.sin(a)**3;
            y = -(13*Math.cos(a)-5*Math.cos(2*a)-2*Math.cos(3*a)-Math.cos(4*a))/17;
        }
        if (!i) path.moveTo(x,y);
        else {
            path.lineTo(x,y);
            const dx=x-px,dy=y-py;
            const t=Math.min(1,Math.max(0,-(px*dx+py*dy)/(dx*dx+dy*dy||1)));
            inner=Math.min(inner,Math.hypot(px+dx*t,py+dy*t));
        }
        px=x; py=y;
    }
    path.closePath();
    return { path, inner };
}

// Build the feather once. Nested outlines work for non-circular shapes too.
function featherMask(doc, path, amount) {
    const mask = doc.createElement('canvas');
    mask.width = mask.height = MASK_SIZE;
    const g = mask.getContext('2d'), center = MASK_SIZE/2;
    const layers = 40;
    for (let i=0; i<layers; i++) {
        const scale = center*(1-amount*i/(layers-1));
        g.setTransform(scale,0,0,scale,center,center);
        g.globalAlpha = 1/(layers-i);
        g.fill(path);
    }
    return mask;
}

export function mount(canvas, ctx, config = {}) {
    const owner = canvas.ownerDocument || document;
    const media = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    const preview = !!config.revealPreview;
    const clock = preview ? null : config.playbackClock;
    let cfg = revealSettings(config), shape = outline(cfg.shape);
    let duration = revealLength(cfg), mask = null, source = null;
    let disposed = false, running = !preview, time = preview ? cfg.delay+cfg.duration/2 : 0, epoch = 0, hiddenAt = null;
    let lastPaint = -Infinity, previous = -1, frame = null, timer = null;
    const src = config.imgSrc || config.layerImageSrc || '';
    const resource = createEffectImage(config, src);
    const image = resource.image;

    function cancel() {
        if (frame !== null) cancelAnimationFrame(frame);
        if (timer !== null) clearTimeout(timer);
        frame = timer = null;
    }
    function schedule(wait = 0) {
        if (!running || disposed || owner.hidden || !source || frame !== null || timer !== null) return;
        if (wait > .05 && !preview) {
            // The audio clock may be seeking or buffering.
            timer = setTimeout(wake, Math.min(wait, clock ? .15 : 60)*1000);
        } else frame = requestAnimationFrame(tick);
    }
    function wake() { timer=null; schedule(); }

    function paint(seconds, force = false) {
        if (disposed) return;
        time = Math.min(duration,Math.max(0,seconds));
        if (!source) return;
        const p = revealProgress(cfg,time,!preview && media?.matches);
        if (force || previous !== p) {
            previous = p;
            const w=canvas.width,h=canvas.height,x=w*cfg.x/100,y=h*cfg.y/100;
            ctx.save();
            ctx.setTransform(1,0,0,1,0,0);
            ctx.globalAlpha=1; ctx.globalCompositeOperation='source-over';
            ctx.clearRect(0,0,w,h);
            if (p === 0) {
                // Report an intentionally empty first frame to both layer hosts.
                ctx.fillStyle='transparent';ctx.fillRect(0,0,1,1);
                config.onTransparentFrame?.();
            } else {
                const zoom=1+(1-p)*cfg.zoom/100;
                ctx.drawImage(source,x*(1-zoom),y*(1-zoom),w*zoom,h*zoom);
                if (p<1) {
                    const erase = cfg.mode==='hide' && cfg.outward;
                    const extent = erase ? 1-p : p;
                    const dx=Math.max(x,w-x), dy=Math.max(y,h-y);
                    const reach = cfg.shape==='square' && !cfg.rotation ? Math.max(dx,dy)
                        : cfg.shape==='diamond' && !cfg.rotation ? dx+dy : Math.hypot(dx,dy)/shape.inner;
                    const radius = (reach+1)*extent/(1-cfg.softness/100);
                    ctx.translate(x,y);
                    if (cfg.rotation) ctx.rotate((1-extent)*cfg.rotation*Math.PI/180);
                    ctx.globalCompositeOperation = erase ? 'destination-out' : 'destination-in';
                    if (cfg.softness) {
                        mask ??= featherMask(owner,shape.path,cfg.softness/100);
                        ctx.drawImage(mask,-radius,-radius,2*radius,2*radius);
                    } else {
                        ctx.scale(radius,radius);
                        ctx.fillStyle='#000';ctx.fill(shape.path);
                    }
                    if (cfg.glow) {
                        if (cfg.softness) ctx.scale(radius,radius);
                        const rim=1-cfg.softness/200;
                        ctx.scale(rim,rim);
                        ctx.globalCompositeOperation='source-atop';
                        ctx.strokeStyle='#fff4c5';ctx.lineJoin='round';
                        const line=Math.min(.2,Math.min(w,h)*.009/radius);
                        for (let i=3;i>=1;i--) {
                            ctx.globalAlpha=cfg.glow/100/(i*i);
                            ctx.lineWidth=line*i*i;ctx.stroke(shape.path);
                        }
                    }
                }
            }
            ctx.restore();
        }
        config.onRevealTime?.(time,running);
    }
    function tick(now) {
        frame=null;
        if (disposed || !running || owner.hidden) return;
        if (now-lastPaint < 1000/TARGET_FPS-.5) { schedule(); return; }
        lastPaint=now;
        const t=clock?.getTime ? clock.getTime(now) : (now-epoch)/1000;
        if (t>=duration) running=false;
        paint(t);
        const end=cfg.delay+cfg.duration+cfg.pause;
        let wait=t<cfg.delay ? cfg.delay-t : 0;
        if (cfg.reverseAfter && t>=end && t<end+cfg.hold) wait=end+cfg.hold-t;
        const start = cfg.reverseAfter && t>=end+cfg.hold ? end+cfg.hold : cfg.delay;
        const midpoint = start+cfg.duration/2;
        if (t>=midpoint && t<midpoint+cfg.pause) wait=midpoint+cfg.pause-t;
        if (!preview && media?.matches) {
            const next = end+cfg.hold+cfg.duration/2;
            wait = (t<cfg.delay+cfg.duration/2 ? cfg.delay+cfg.duration/2 :
                cfg.reverseAfter && t<next ? next : duration)-t;
        }
        if (clock?.isRunning?.()===false) wait=.1;
        schedule(wait);
    }
    function play(offset=0) {
        if (disposed) return;
        cancel();running=true;lastPaint=-Infinity;
        epoch=performance.now()-offset*1000+(preview || clock ? 0 : bound(config.playbackStartDelayMs,0,0,60000));
        paint(offset);schedule();
    }
    function visibility() {
        if (owner.hidden) {cancel();hiddenAt=performance.now();}
        else {
            if (hiddenAt!==null) epoch+=performance.now()-hiddenAt;
            hiddenAt=null;schedule();
        }
    }
    function motion(){paint(time,true);}
    function failed() {
        if (disposed) return;
        ctx.clearRect(0,0,canvas.width,canvas.height);
        ctx.save();ctx.fillStyle='transparent';ctx.fillRect(0,0,1,1);ctx.restore();
        config.onTransparentFrame?.();config.onError?.();
    }
    function ready() {
        if (disposed) return;
        const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
        if (!width || !height) return failed();
        const size=revealSize(width,height);
        source=owner.createElement('canvas');
        source.width=canvas.width=size.width; source.height=canvas.height=size.height;
        source.getContext('2d').drawImage(image,0,0,size.width,size.height);
        config.onResize?.(canvas);
        if (running) play(time); else paint(time,true);
        config.onReady?.();
    }
    function cleanup() {
        if (disposed) return;
        disposed=true;cancel();
        owner.removeEventListener('visibilitychange',visibility);
        media?.removeEventListener?.('change',motion);
        if (image && !resource.isPreloaded) image.onload=image.onerror=null;
        if (source) source.width=source.height=1;
        if (mask) mask.width=mask.height=1;
        source=mask=null;
    }
    cleanup.play=play;
    cleanup.pause=()=>{running=false;cancel();paint(time);};
    cleanup.seek=t=>{running=false;cancel();paint(t,true);};
    cleanup.update=(settings,t=time)=>{
        if (disposed) return;
        const next=revealSettings(settings);
        if (cfg.shape!==next.shape || cfg.softness!==next.softness) {
            if (mask) mask.width=mask.height=1;
            mask=null;
            if (cfg.shape!==next.shape) shape=outline(next.shape);
        }
        cfg=next;duration=revealLength(cfg);cleanup.seek(t);
    };
    owner.addEventListener('visibilitychange',visibility);
    media?.addEventListener?.('change',motion);
    if (!src || !image) failed();
    else if (resource.isPreloaded) ready();
    else {image.onload=ready;image.onerror=failed;image.src=src;}
    return cleanup;
}
