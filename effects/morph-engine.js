import { createEffectImage } from './effect-media.js';

export const MAX_PAIRS = 20;
const MAX_MESH_POINTS = 28;
const PIXELS = 1280 * 720;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
function number(value, fallback, lo, hi) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return fallback;
    return Number.isFinite(+value) ? clamp(+value, lo, hi) : fallback;
}

function readPairs(input,limit) {
    const pairs = [];
    if (Array.isArray(input)) {
        for (const p of input.slice(0,limit)) {
            if (!p || ![p.x, p.y, p.u, p.v].every(Number.isFinite)) continue;
            const point = {x: clamp(p.x,.005,.995), y: clamp(p.y,.005,.995),
                u: clamp(p.u,.005,.995), v: clamp(p.v,.005,.995)};
            if (Number.isInteger(p.landmark) && p.landmark>=0 && p.landmark<478) point.landmark=p.landmark;
            pairs.push(point);
        }
    }
    return pairs;
}

export function morphSettings(input = {}) {
    const pairs = readPairs(input.pairs,MAX_PAIRS);
    const blendStart = number(input.blendStart,0,0,.99);
    return {
        pairs,
        faceSupport: pairs.length ? readPairs(input.faceSupport,MAX_MESH_POINTS-pairs.length) : [],
        method: input.method === 'points' || (!input.method && pairs.length) ? 'points' : 'dissolve',
        reverse: input.reverse === true,
        morphStrength: number(input.morphStrength,1,0,1),
        protectBackground: input.protectBackground === true,
        blendStart, blendEnd: number(input.blendEnd,1,blendStart+.01,1),
        zoomStart: number(input.zoomStart,1,1,5), zoomEnd: number(input.zoomEnd,1,1,5),
        xStart: number(input.xStart,.5,0,1), xEnd: number(input.xEnd,.5,0,1),
        yStart: number(input.yStart,.5,0,1), yEnd: number(input.yEnd,.5,0,1),
        zoomAmount: number(input.zoomAmount, .1, 0, .5),
        duration: number(input.duration, 3, .1, 86400),
        startDelay: number(input.startDelay, 0, 0, 5),
        easing: input.easing === 'smooth' ? 'smooth' : 'linear'
    };
}

// Camera coordinates refer to the source frame. Keep the crop inside the
// image, including while a zoom and a pan are interpolating together.
export function morphCamera(cfg,p) {
    const mix=(a,b)=>a+(b-a)*p;
    const zoom=mix(cfg.zoomStart,cfg.zoomEnd);
    const offset=(a,b)=>clamp(.5-zoom*mix(a,b),1-zoom,0);
    return {zoom,left:offset(cfg.xStart,cfg.xEnd),top:offset(cfg.yStart,cfg.yEnd)};
}

// Construct one triangulation for both images. The corners pin the frame.
// Each pair stores (x,y) on image A and (u,v) on image B, in unit coordinates.
const cross = (x, y, u, v) => x * v - y * u;
function area(a,b,c) {
    return cross(b.x-a.x, b.y-a.y, c.x-a.x, c.y-a.y);
}
function inCircle(a,b,c,p) {
    const ax=a.x-p.x, ay=a.y-p.y, bx=b.x-p.x, by=b.y-p.y, cx=c.x-p.x, cy=c.y-p.y;
    return (ax*ax+ay*ay)*cross(bx,by,cx,cy) + (bx*bx+by*by)*cross(cx,cy,ax,ay)
        + (cx*cx+cy*cy)*cross(ax,ay,bx,by) > 0;
}

// Signed area is quadratic in time. Reject folds even when both endpoints
// look valid, e.g. two features crossing midway through playback.
function staysOpen(a,b,c) {
    const start = area(a,b,c);
    const end = cross(b.u-a.u,b.v-a.v,c.u-a.u,c.v-a.v);
    if (Math.min(start,end) < .00001) return false;
    const dx = a.u-a.x, dy = a.v-a.y;
    const q = cross(b.u-b.x-dx,b.v-b.y-dy,c.u-c.x-dx,c.v-c.y-dy);
    if (q <= 0) return true;
    const t = (start + q - end) / (2*q);
    return t <= 0 || t >= 1 || start - q*t*t > .00001;
}

export function morphMesh(pairs) {
    if (!pairs.length) return [];
    if (pairs.length > MAX_PAIRS) return null;
    return triangulate(pairs);
}

// Preserve editable pins first. Discard any extra facial detail that would
// fold after a user correction, without increasing the playback budget.
export function morphFaceSupport(pairs,extra) {
    const points = pairs.slice();
    if (!pairs.length) return [];
    for (const p of readPairs(extra,MAX_MESH_POINTS)) {
        if (points.length >= MAX_MESH_POINTS) break;
        if (triangulate([...points,p])) points.push(p);
    }
    return points.slice(pairs.length);
}

function triangulate(pairs) {
    const points = [[0,0],[1,0],[1,1],[0,1]].map(([x,y]) => ({x,y,u:x,v:y})).concat(pairs);
    // Try the midpoint first. An alternate diagonal near either endpoint can
    // keep neighbouring triangles open when a feature travels a long way.
    for (const t of [.5, 0, 1, .25, .75]) {
        const pos = points.map(p => ({ x:p.x+(p.u-p.x)*t, y:p.y+(p.v-p.y)*t }));
        let faces = [[0,1,2],[0,2,3]];
        for (let k=4; k<pos.length; k++) {
            const edges = new Map();
            faces = faces.filter(([a,b,c]) => {
                if (!inCircle(pos[a],pos[b],pos[c],pos[k])) return true;
                for (const [i,j] of [[a,b],[b,c],[c,a]]) {
                    const key = Math.min(i,j)*points.length + Math.max(i,j);
                    if (!edges.delete(key)) edges.set(key, [i,j]);
                }
                return false;
            });
            for (const [i,j] of edges.values()) faces.push([i,j,k]);
        }
        if (faces.length === 2 + 2*pairs.length &&
            faces.every(([a,b,c]) => staysOpen(points[a],points[b],points[c]))) {
            return faces.map(face => face.map(i => points[i]));
        }
    }
    return null;
}

// An isolated landmark can pinch a broad feature into a sharp tip. Carry a
// small patch of nearby pixels along with it, unless other landmarks define
// that neighbourhood. Keep the two passes together below 120 triangles.
function supportedMesh(pairs,faceSupport,protect) {
    let mesh = morphMesh(pairs);
    if (!mesh) return null;
    if (protect) {
        // Pin a perimeter outside the subject's full path. Reserve space for
        // stationary anchors before adding hidden facial detail.
        const xs=pairs.flatMap(p=>[p.x,p.u]), ys=pairs.flatMap(p=>[p.y,p.v]);
        const bounds=values=>{
            const lo=Math.min(...values), hi=Math.max(...values);
            const pad=clamp((hi-lo)*.22,.05,.14);
            return [Math.max(.005,lo-pad),(lo+hi)/2,Math.min(.995,hi+pad)];
        };
        const [l,c,r]=bounds(xs), [t,m,b]=bounds(ys);
        const anchors=[[l,m],[r,m],[c,t],[c,b],[l,t],[r,t],[l,b],[r,b]]
            .map(([x,y])=>({x,y,u:x,v:y}));
        const supports=morphFaceSupport(pairs,[...anchors,...faceSupport]);
        return triangulate([...pairs,...supports]) || mesh;
    }
    if (faceSupport.length) return triangulate([...pairs,...faceSupport]) || mesh;
    let points = pairs;
    const moving = pairs.slice().sort((a,b) => Math.hypot(b.u-b.x,b.v-b.y) - Math.hypot(a.u-a.x,a.v-a.y));
    for (const p of moving) {
        if (points.length + 4 > MAX_MESH_POINTS || Math.hypot(p.u-p.x,p.v-p.y) < .04) break;
        let radius = Math.min(.14, .65*Math.min(p.x,p.y,p.u,p.v,1-p.x,1-p.y,1-p.u,1-p.v));
        for (const q of pairs) {
            if (q === p) continue;
            radius = Math.min(radius, .32*Math.hypot(q.x-p.x,q.y-p.y), .32*Math.hypot(q.u-p.u,q.v-p.v));
        }
        if (radius < .045) continue;
        const candidate = points.slice();
        for (const dx of [-radius,radius]) for (const dy of [-radius,radius]) {
            candidate.push({x:p.x+dx,y:p.y+dy,u:p.u+dx,v:p.v+dy});
        }
        const refined = triangulate(candidate);
        if (refined) { mesh = refined; points = candidate; }
    }
    return mesh;
}

// Cache the forward and inverse affine maps and clipping paths, once per edit.
// Interpolating each map from the identity moves its three vertices exactly.
function patch(face, w, h, back) {
    const [a,b,c] = face.map(p => back
        ? { x:p.u*w, y:p.v*h, u:p.x*w, v:p.y*h }
        : { x:p.x*w, y:p.y*h, u:p.u*w, v:p.v*h });
    const det = area(a,b,c);
    const xx = cross(b.u-a.u,b.y-a.y,c.u-a.u,c.y-a.y)/det;
    const yx = cross(b.v-a.v,b.y-a.y,c.v-a.v,c.y-a.y)/det;
    const xy = cross(b.x-a.x,b.u-a.u,c.x-a.x,c.u-a.u)/det;
    const yy = cross(b.x-a.x,b.v-a.v,c.x-a.x,c.v-a.v)/det;
    const path = new Path2D();
    path.moveTo(a.x,a.y); path.lineTo(b.x,b.y); path.lineTo(c.x,c.y); path.closePath();
    return { path, a:xx-1, b:yx, c:xy, d:yy-1,
        e:a.u-xx*a.x-xy*a.y, f:a.v-yx*a.x-yy*a.y };
}

function warp(ctx, image, patches, t, alpha, camera) {
    if (!alpha) return;
    ctx.globalAlpha = alpha;
    const z=camera.zoom, dx=camera.left*image.width, dy=camera.top*image.height;
    for (const m of patches) {
        ctx.save();
        ctx.setTransform(z*(1+t*m.a),z*t*m.b,z*t*m.c,z*(1+t*m.d),dx+z*t*m.e,dy+z*t*m.f);
        ctx.clip(m.path);
        ctx.drawImage(image,0,0);
        ctx.restore();
    }
}

export function mount(canvas, ctx, config = {}) {
    const owner = canvas.ownerDocument || document;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let active = true, generation = 0, frame = null, timer = null, last = null, elapsed = 0, wait = 0, armed;
    let srcA, srcB, a, b, forward, backward, meshKey, cfg, still, finished, ready = false;
    const pending = new Set();
    const progress = t => config.onProgress?.(t);
    function draw(t) {
        const w = a.width, h = a.height;
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        const ease = n => cfg.easing === 'smooth' ? .5 - .5*Math.cos(Math.PI*n) : n;
        const time = cfg.reverse ? 1-t : t;
        const p = ease(time);
        const mix = ease(clamp((time-cfg.blendStart)/(cfg.blendEnd-cfg.blendStart),0,1));
        const camera=morphCamera(cfg,p);
        ctx.save();
        ctx.setTransform(1,0,0,1,0,0);
        ctx.clearRect(0,0,w,h);
        ctx.setTransform(camera.zoom,0,0,camera.zoom,camera.left*w,camera.top*h);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        if (p === 0 || p === 1) {
            ctx.drawImage(p === 0 ? a : b,0,0);
        } else if (cfg.method === 'points') {
            // Add complementary premultiplied weights so an opaque pair stays
            // opaque at the midpoint, including along shared triangle edges.
            ctx.globalCompositeOperation = 'lighter';
            if (forward && cfg.morphStrength) {
                warp(ctx,a,forward,p*cfg.morphStrength,1-mix,camera);
                warp(ctx,b,backward,(1-p)*cfg.morphStrength,mix,camera);
            } else {
                ctx.globalAlpha = 1-mix; ctx.drawImage(a,0,0);
                ctx.globalAlpha = mix; ctx.drawImage(b,0,0);
            }
        } else {
            // Preserve the zoom, order and opacity curves of saved dissolves.
            const grow = cfg.zoomAmount*p, shrink = cfg.zoomAmount*(1-p);
            ctx.globalAlpha = 1-mix;
            ctx.drawImage(a,-w*grow/2,-h*grow/2,w*(1+grow),h*(1+grow));
            ctx.globalAlpha = mix;
            ctx.drawImage(b,w*shrink/2,h*shrink/2,w*(1-shrink),h*(1-shrink));
        }
        ctx.restore();
        progress(t);
    }

    function cancel() {
        if (frame !== null) cancelAnimationFrame(frame);
        if (timer !== null) clearTimeout(timer);
        frame = timer = last = null;
    }
    function schedule() {
        if (!active || !ready || finished || owner.hidden || frame !== null || timer !== null) return;
        if (wait > 0) {
            armed = performance.now();
            timer = setTimeout(() => { wait = 0; timer = null; schedule(); }, wait);
        } else frame = requestAnimationFrame(tick);
    }
    function tick(now) {
        frame = null;
        if (!active || !ready || finished || owner.hidden) return;
        if (last === null) last = now;
        const dt = now-last;
        if (dt >= 1000/30-.5 || elapsed+dt >= cfg.duration*1000) {
            elapsed += dt;
            last = now;
            finished = elapsed >= cfg.duration*1000;
            draw(finished ? 1 : elapsed/(cfg.duration*1000));
        }
        schedule();
    }
    function visibility() {
        if (owner.hidden) {
            if (timer !== null) wait = Math.max(0,wait-(performance.now()-armed));
            cancel();
        } else schedule();
    }
    function start() {
        cancel();
        if (!ready) return;
        const key = cfg.method === 'points' && cfg.pairs.length ? JSON.stringify([cfg.pairs,cfg.faceSupport,cfg.protectBackground]) : '';
        if (key !== meshKey) {
            meshKey = key;
            forward = backward = null;
            const mesh = key && supportedMesh(cfg.pairs,cfg.faceSupport,cfg.protectBackground);
            if (mesh && typeof Path2D === 'function') {
                forward = mesh.map(face => patch(face,a.width,a.height,false));
                backward = mesh.map(face => patch(face,a.width,a.height,true));
            }
        }
        elapsed = 0;
        wait = cfg.startDelay*1000;
        const staticCamera=cfg.zoomStart===cfg.zoomEnd && (cfg.zoomStart===1 || (cfg.xStart===cfg.xEnd && cfg.yStart===cfg.yEnd));
        finished = still !== null || reduced || (a === b && staticCamera && (cfg.method === 'points' ? !forward : !cfg.zoomAmount));
        draw(still ?? (reduced ? 1 : 0));
        schedule();
    }
    function release() {
        cancel();
        generation++;
        ready = false;
        for (const image of pending) image.onload = image.onerror = null;
        pending.clear();
        if (a) a.width = a.height = 1;
        if (b && b !== a) b.width = b.height = 1;
        a = b = forward = backward = meshKey = null;
    }
    function load() {
        release();
        ctx.clearRect(0,0,canvas.width,canvas.height);
        if (!srcA && !srcB) { config.onMedia?.(false,false); return; }
        const token = generation;
        let first, second, remaining = 2;
        function settled(slot,image) {
            if (!active || generation !== token) return;
            if (slot === 0) first = image;
            else second = image;
            if (--remaining) return;
            const base = first || second;
            if (base) {
                const w = base.naturalWidth || base.width, h = base.naturalHeight || base.height;
                const scale = Math.min(1, Math.sqrt(PIXELS/w/h), 2048/Math.max(w,h));
                canvas.width = Math.max(1,Math.floor(w*scale));
                canvas.height = Math.max(1,Math.floor(h*scale));
                function cache(img) {
                    const surface = owner.createElement('canvas');
                    surface.width = canvas.width; surface.height = canvas.height;
                    surface.getContext('2d').drawImage(img,0,0,surface.width,surface.height);
                    return surface;
                }
                a = cache(base);
                b = second && second !== base ? cache(second) : a;
                ready = true;
                config.onResize?.(canvas);
            }
            const aspect = img => img && (img.naturalWidth || img.width)/(img.naturalHeight || img.height);
            config.onMedia?.(!!first,!!second,a,b,[aspect(first),aspect(second)]);
            start();
        }
        function acquire(slot,source) {
            const finish = image => {
                settled(slot,image);
                if (slot === 0 && srcA === srcB) settled(1,image);
            };
            if (!source) { finish(null); return; }
            const { image, isPreloaded } = createEffectImage(config,source);
            if (!image) { finish(null); return; }
            const accept = () => finish((image.naturalWidth || image.width) > 0 && (image.naturalHeight || image.height) > 0 ? image : null);
            if (isPreloaded) { accept(); return; }
            pending.add(image);
            const complete = ok => {
                if (!pending.delete(image)) return;
                image.onload = image.onerror = null;
                if (ok) accept(); else finish(null);
            };
            image.onload = () => complete(true);
            image.onerror = () => complete(false);
            image.src = source;
        }
        acquire(0,srcA);
        if (srcA !== srcB) acquire(1,srcB);
    }
    function update(t, changes) {
        if (!active) return;
        config = { ...config, ...changes };
        cfg = morphSettings(config);
        still = t;
        const clean = s => typeof s === 'string' && s.trim() !== 'img/' ? s.trim() : '';
        const first = clean(config.imgSrc) || clean(config.layerImageSrc), second = clean(config.imgSrc2);
        if (srcA === first && srcB === second) { start(); return; }
        srcA = first; srcB = second;
        load();
    }
    owner.addEventListener('visibilitychange',visibility);
    update(null);
    function cleanup() {
        if (!active) return;
        active = false;
        owner.removeEventListener('visibilitychange',visibility);
        release();
    }
    cleanup.showState = (t,changes) => update(number(t,0,0,1),changes);
    cleanup.restart = changes => update(null,changes);
    return cleanup;
}
