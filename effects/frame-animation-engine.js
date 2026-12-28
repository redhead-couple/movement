import { createEffectImage, mountPlannerTimedEffect, plannerEffectDuration } from './effect-media.js';

export function normalizeFrameCoordinate(value, fallback = 0.5) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return fallback;
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

// Keep the sequence cadence. A dissolve occupies only the tail of a slow pose.
export function frameDissolveSeconds(seconds, count) {
    const interval = seconds / count;
    return count > 1 && Number.isFinite(interval) && interval > 0.5
        ? Math.min(0.25, interval / 4) : 0;
}

const number = normalizeFrameCoordinate;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);

// Frame overrides are in seconds. A change to the sequence length scales
// them proportionally. Ping-pong includes the return poses in its period.
export function frameIntervals(cfg, count) {
    const total = Math.max(.001, number(cfg.sequenceDuration, 1));
    if (!cfg.frameEdits?.some?.(edit => edit?.duration)) return Array(count).fill(total / count);
    const holds = Array.from({length: count}, (_, i) =>
        Math.max(.000001, number(cfg.frameEdits?.[i]?.duration, total / count)));
    const sum = holds.reduce((a, b) => a + b, 0);
    return Math.abs(sum - total) < 1e-10 ? holds : holds.map(v => v * (total / sum));
}

export function frameSequence(cfg, count) {
    const holds = frameIntervals(cfg, count);
    const mode = cfg.sequencePlayback;
    const order = holds.map((_, i) => i);
    if (mode === 'reverse') order.reverse();
    if (mode === 'pingpong') order.push(...order.slice(1, -1).reverse());
    const period = order.reduce((n, i) => n + holds[i], 0);
    // Reproducible shuffle. A seek visits exactly the same poses as playback.
    let lastCycle = -1;
    function shuffle(cycle) {
        if (mode !== 'random' || lastCycle === cycle) return;
        lastCycle = cycle;
        let seed = (cycle + 1) * 2654435761;
        for (let i = 0; i < count; i++) order[i] = i;
        for (let i = count - 1; i > 0; i--) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            const j = Math.floor(seed / 4294967296 * (i + 1));
            [order[i], order[j]] = [order[j], order[i]];
        }
    }
    const sample = (time, end = Infinity) => {
        if (count < 2 || !period) return {index: 0};
        if (mode === 'once' && time >= period) return {index: count - 1};
        // At a cycle boundary hold the outgoing frame, before the next loop starts.
        if (time === end && (cfg.frameTransition === 'auto' || cfg.keepLastFrame === true)) time = Math.max(0, time - 1e-7);
        const cycle = Math.floor((time + 1e-10) / period);
        shuffle(cycle);
        let local = time - cycle * period;
        let i = 0;
        while (i < order.length - 1 && local + 1e-10 >= holds[order[i]]) local -= holds[order[i++]];
        const index = order[i], remaining = holds[index] - local;
        const fade = cfg.frameTransition === 'auto' ? frameDissolveSeconds(holds[index] * count, count) : 0;
        if (remaining >= fade || !fade || time + remaining >= end - 1e-10 ||
            (mode === 'once' && i === order.length - 1)) return {index};
        if (i === order.length - 1) shuffle(cycle + 1);
        const next = order[(i + 1) % order.length];
        if (cfg.frameEdits?.[next]?.cutIn === true) return {index};
        return {index, next, amount: smooth(clamp(1 - remaining / fade, 0, 1))};
    };
    sample.period = period;
    sample.firstPass = () => {
        shuffle(0);
        return order.slice(0, count);
    };
    return sample;
}

// Build a distance table once per edit. Both the path overlay and playback
// follow the same spline, including unevenly spaced hand-drawn points.
export function framePath(cfg, width, height, duration = cfg.travelDuration) {
    const point = p => ({...p, speed:clamp(number(p?.speed, 1), .1, 5), x:number(p?.x), y:number(p?.y), pause:Math.max(0, number(p?.pause, 0))});
    const middle = Array.isArray(cfg.pathPoints) ? cfg.pathPoints.slice(0, 128).map(point) : [];
    const points = [point({x:cfg.startX, y:cfg.startY}), ...middle, point({x:cfg.endX, y:cfg.endY})];
    const n = points.length - 1;
    const closed = n > 2 && points[0].x === points[n].x && points[0].y === points[n].y;
    const samples = [{...points[0], distance:0}];
    const stops = [0];
    let length = 0;
    for (let i = 0; i < n; i++) {
        const b = points[i], c = points[i + 1];
        const a = points[i - 1] || (closed ? points[n - 1] : b);
        const d = points[i + 2] || (closed ? points[1] : c);
        const steps = n === 1 || cfg.smoothPath === false ? 1 : 24;
        for (let j = 1; j <= steps; j++) {
            const t = j / steps;
            const axis = k => j === steps ? c[k] : mix(b[k], c[k], smooth(t)) +
                .5 * t * (1 - t) * ((1 - t) * (c[k] - a[k]) - t * (d[k] - b[k]));
            const x = axis('x'), y = axis('y'), prev = samples[samples.length - 1];
            length += Math.hypot((x - prev.x) * width, (y - prev.y) * height);
            samples.push({x, y, distance:length});
        }
        stops.push(length);
    }
    // A point's speed is relative to the other points. Integrate the
    // reciprocal speed between knots, then fit the result to the travel time.
    const costs = [0], distances = stops.map((d,i) => length ? d / length : i / n);
    for (let i=1; i<=n; i++) {
        const rate = (1/points[i-1].speed + 1/points[i].speed) / 2;
        costs.push(costs[i-1] + rate*(distances[i]-distances[i-1]));
    }
    function distanceAt(time) {
        if (time <= 0 || time >= 1) return time;
        const cost = time * costs[n];
        let i=1;
        while (i<n && costs[i]<cost) i++;
        const span = distances[i]-distances[i-1];
        if (!span) return distances[i];
        const a = 1/points[i-1].speed, b = 1/points[i].speed;
        const q = (cost-costs[i-1])/span;
        return distances[i-1] + span*2*q/(a + Math.sqrt(Math.max(0,a*a + 2*(b-a)*q)));
    }
    function track(name, key, fallback, min, max) {
        const knots = [{d:0, v:number(cfg['start'+key],fallback)}];
        middle.forEach((p,i) => {
            if (Number.isFinite(p[name])) knots.push({d:distances[i+1], v:clamp(p[name],min,max)});
        });
        knots.push({d:1,v:number(cfg['end'+key],fallback)});
        return t => {
            let i=1;
            while (i<knots.length-1 && knots[i].d<t) i++;
            const a=knots[i-1], b=knots[i];
            return mix(a.v,b.v,(t-a.d)/(b.d-a.d || 1));
        };
    }
    const sizeAt = track('size','Size',.25,.01,20);
    const opacityAt = track('opacity','Opacity',1,0,1);
    const rotationAt = track('rotation','Rotation',0,-3600,3600);
    // One gait cycle covers a user-adjustable number of character widths.
    // Integrating along the path keeps steps in proportion as size changes.
    const strides = [0];
    const stepsPerPath = 128;
    if (cfg.syncSteps) for (let i=1; i<=stepsPerPath; i++) {
        const size = Math.max(.01, sizeAt((i-.5)/stepsPerPath));
        strides.push(strides[i-1]+length/(stepsPerPath*width*size*clamp(number(cfg.stride,1),.1,10)));
    }
    const cycles = strides[strides.length-1];
    function stepsAt(t) {
        if (!cycles) return 0;
        const x = clamp(t,0,1)*stepsPerPath, i=Math.min(stepsPerPath-1,Math.floor(x));
        return mix(strides[i],strides[i+1],x-i);
    }
    const pauses = points.map((p,i) => ({stop:costs[i]/costs[n], d:distances[i], seconds:p.pause})).filter(p=>p.seconds);
    const totalPause = pauses.reduce((sum, p) => sum + p.seconds, 0);
    const pauseScale = totalPause ? Math.min(.95 / totalPause, 1 / Math.max(.001, number(duration, 4))) : 0;
    const moving = 1 - totalPause * pauseScale;
    const ease = t => cfg.easing === 'in' ? t*t : cfg.easing === 'out' ? t*(2-t)
        : cfg.easing === 'both' ? smooth(t) : t;
    function at(progress, returning = false) {
        let time = clamp(progress, 0, 1);
        for (const p of pauses) {
            const stop = p.stop;
            if (ease(clamp(time / moving, 0, 1)) <= stop) break;
            time -= p.seconds * pauseScale;
            if (ease(clamp(time / moving, 0, 1)) <= stop) {
                return pose(p.d, returning);
            }
        }
        return pose(distanceAt(ease(clamp(time / moving, 0, 1))), returning);
    }
    function pose(t, returning) {
        const target = t * length;
        let lo = 0, hi = samples.length - 1;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (samples[mid].distance < target) lo = mid;
            else hi = mid;
        }
        const a = samples[lo], b = samples[hi];
        const local = (target - a.distance) / (b.distance - a.distance || 1);
        const between = (key, fallback) => mix(number(cfg['start' + key], fallback), number(cfg['end' + key], fallback), t);
        const size = sizeAt(t);
        const wave = Math.sin(t * Math.PI * 4);
        let x = mix(a.x,b.x,local), y = mix(a.y, b.y, local), angle = rotationAt(t) * Math.PI / 180;
        let stretch = 1;
        if (cfg.followPath) angle += Math.atan2((b.y - a.y) * height, (b.x - a.x) * width);
        if (cfg.motion === 'float') y -= wave * .025;
        if (cfg.motion === 'bounce') y -= Math.abs(wave) * .07;
        if (cfg.motion === 'sway') angle += wave * .14;
        const envelope = Math.sin(t*Math.PI);
        if (cfg.natural === 'breathe') stretch += .033*wave;
        if (cfg.natural === 'wind') {
            x += envelope*.013*Math.sin(17*t);
            y += envelope*.018*Math.sin(25*t+1);
            angle += envelope*.075*Math.sin(15*t);
        }
        if (cfg.natural === 'bank') {
            const before = samples[Math.max(0,lo-3)], after = samples[Math.min(samples.length-1,hi+3)];
            const delta = Math.atan2((after.y-b.y)*height,(after.x-b.x)*width) -
                Math.atan2((a.y-before.y)*height,(a.x-before.x)*width);
            angle += envelope * clamp(Math.sin(delta)*.6,-.32,.32);
        }
        if (cfg.natural === 'anticipate' && t < .18) {
            const pull = Math.sin(Math.PI*t/.18);
            x -= (points[n].x-points[0].x)*.095*pull;
            y -= (points[n].y-points[0].y)*.095*pull;
            stretch -= .09*pull;
        }
        if (cfg.natural === 'land' && t > .87) stretch -= .16*Math.sin(Math.PI*(t-.87)/.13);
        if (cfg.natural === 'elastic') stretch += .08*wave;
        return {x, y, size, angle, stretch, steps:stepsAt(t), opacity:clamp(opacityAt(t), 0, 1),
            flipX:!!cfg.flipX !== !!(cfg.flipReturn && returning), flipY:!!cfg.flipY,
            zoom:Math.max(1, between('Zoom', 1)), panX:between('PanX', .5), panY:between('PanY', .5)};
    }
    // Convert knot times back to slider positions, including easing and pauses.
    function progressAt(index) {
        const target = costs[index+1]/costs[n];
        let left=0, right=1;
        for (let i=0;i<32;i++) {
            const mid = (left+right)/2;
            if (ease(mid)<target) left=mid; else right=mid;
        }
        return right*moving + pauses.reduce((s,p) => s+(p.stop<target ? p.seconds*pauseScale : 0),0);
    }
    return {samples, at, cycles, progressAt};
}

export function frameBox(image, edit, anchor) {
    const w = clamp(number(edit?.scale, 1), .01, 20);
    const h = w * (image?.naturalHeight / image?.naturalWidth || 1);
    return {x:number(edit?.offsetX, 0) - w / 2,
        y:number(edit?.offsetY, 0) - h * (anchor === 'feet' ? 1 : anchor === 'head' ? 0 : .5), w, h};
}

export function runFrameanim(canvas, ctx, config) {
    let active = true, ready = false, animationId = null, startedAt = null;
    let blendCanvas, blendContext, backgroundCache;
    let lastPaint = null, lastTick = null, lastSeconds = null, lastIndex = null;
    let cfg = {travelDuration:4, sequenceDuration:1, loops:1, ...config};
    // A foreground's reference determines the coordinate space only. Its pixels
    // belong to the slide behind all the independently animated canvases.
    const foreground = cfg.layerPlacement === 'foreground';
    const sources = Array.isArray(cfg.frames) ? cfg.frames.filter(Boolean) : [];
    const images = [];
    let background = foreground ? cfg.slideBackgroundImage : null;
    let path, sequence, loops, duration, end, delay;
    let preview = cfg.editorPreview ? cfg.previewState : null;

    function prepare() {
        loops = Math.max(0, Math.floor(number(cfg.loops, 1)));
        duration = plannerEffectDuration(cfg) / Math.max(1, loops) || Math.max(.001, number(cfg.travelDuration, 4));
        end = loops ? duration * loops : Infinity;
        delay = Math.max(0, number(cfg.startDelay, 0));
        path = framePath(cfg, canvas.width, canvas.height, duration);
        const ids = preview?.mode === 'frames' && preview.indices;
        if (!ids?.length) {
            sequence = frameSequence(cfg, images.length);
            return;
        }
        // Preview in strip order. Both sides of a dissolve must use original image indices.
        const holds = frameIntervals(cfg, images.length);
        const local = frameSequence({
            frameTransition:cfg.frameTransition,
            sequenceDuration:ids.reduce((sum, i) => sum + holds[i], 0),
            frameEdits:ids.map(i => ({...cfg.frameEdits?.[i], duration:holds[i]}))
        }, ids.length);
        sequence = time => {
            const s = local(time);
            return {...s, index:ids[s.index], next:ids[s.next]};
        };
        sequence.period = local.period;
    }

    function dissolve(a, b, amount, x, y, width) {
        if (!blendCanvas) {
            const owner = canvas.ownerDocument || (typeof document !== 'undefined' && document);
            if (owner) blendCanvas = owner.createElement('canvas');
            else if (typeof OffscreenCanvas === 'function') blendCanvas = new OffscreenCanvas(1, 1);
            else return false;
            blendContext = blendCanvas.getContext('2d');
        }
        if (!blendContext) return false;
        // Apply the character's opacity just once to the premultiplied blend.
        // The surface covers both poses, including their individual offsets.
        const left = Math.min(a.x, b.x), top = Math.min(a.y, b.y);
        const w = Math.max(a.x + a.w, b.x + b.w) - left;
        const h = Math.max(a.y + a.h, b.y + b.h) - top;
        const scale = Math.min(canvas.width * Math.max(number(cfg.startSize,.25), number(cfg.endSize,.25)), 1440/w, 1440/h);
        const W = Math.max(1, Math.ceil(w * scale)), H = Math.max(1, Math.ceil(h * scale));
        if (blendCanvas.width !== W) blendCanvas.width = W;
        if (blendCanvas.height !== H) blendCanvas.height = H;
        const g = blendContext;
        g.clearRect(0, 0, W, H);
        g.globalCompositeOperation = 'lighter';
        for (const box of [a, b]) {
            g.globalAlpha = box === a ? 1 - amount : amount;
            g.drawImage(box.image, (box.x-left)*W/w, (box.y-top)*H/h, box.w*W/w, box.h*H/h);
        }
        ctx.drawImage(blendCanvas, x + left*width, y + top*width, w*width, h*width);
        return true;
    }

    // Key the chosen solid color once per pose, leaving original media intact.
    // Cap the entire cache, even for a long filmstrip of high resolution frames.
    const cutouts = new Map();
    let keySettings = '', previewTime = 0, previewRate = 1, previousTick = null;
    function clearCutouts() {
        for (const surface of cutouts.values()) if (surface) surface.width = surface.height = 1;
        cutouts.clear();
    }
    function keyed(image) {
        if (!cfg.removeBackground || !canvas.ownerDocument) return image;
        const key = [cfg.keyColor,cfg.tolerance,cfg.softness].join('/');
        if (key !== keySettings) { clearCutouts(); keySettings = key; }
        if (cutouts.has(image)) return cutouts.get(image) || image;
        const w = image.naturalWidth, h = image.naturalHeight;
        const scale = Math.min(1,1280/Math.max(w,h),Math.sqrt(12000000/(images.length*w*h)));
        const c = canvas.ownerDocument.createElement('canvas');
        c.width = Math.max(1,Math.floor(w*scale)); c.height = Math.max(1,Math.floor(h*scale));
        const g = c.getContext('2d',{willReadFrequently:true});
        try {
            g.drawImage(image,0,0,c.width,c.height);
            const pixels = g.getImageData(0,0,c.width,c.height), data = pixels.data;
            const color = /^#[a-f0-9]{6}$/i.test(cfg.keyColor) ? parseInt(cfg.keyColor.slice(1),16) : 0xffffff;
            const r=color>>16, green=(color>>8)&255, b=color&255;
            const tolerance = clamp(number(cfg.tolerance,32),0,255);
            const soft = clamp(number(cfg.softness,18),0,128);
            for (let i=0;i<data.length;i+=4) {
                const d = Math.sqrt((data[i]-r)**2+(data[i+1]-green)**2+(data[i+2]-b)**2);
                if (d<=tolerance) data[i+3]=0;
                else if (d<tolerance+soft) data[i+3]*=smooth((d-tolerance)/soft);
            }
            g.putImageData(pixels,0,0);
            cutouts.set(image,c);
            return c;
        } catch {
            cutouts.set(image,null);
            cfg.onKeyError?.();
            return image;
        }
    }

    function boxFor(index) {
        const image = images[index];
        if (!image?.complete || !image.naturalWidth) return null;
        return {...frameBox(image, cfg.frameEdits?.[index], cfg.anchor), image:keyed(image)};
    }

    function paint(elapsed, timestamp) {
        const still = preview?.mode === 'still', framesOnly = preview?.mode === 'frames';
        const holding = cfg.keepLastFrame === true && loops > 0 && !still && !framesOnly && elapsed >= delay + end;
        const seconds = holding ? end : (elapsed * 1000 - (still || framesOnly ? 0 : delay * 1000)) / 1000;
        if (holding && timestamp != null && lastSeconds === end) return;
        const visible = (still || framesOnly || (seconds >= 0 && seconds <= end)) && images.length;
        const travel = clamp(seconds, 0, Math.max(0, end - .001));
        const lap = holding ? loops - 1 : Math.floor(travel / duration);
        const progress = still || framesOnly ? preview.progress : holding ? 1 : (travel - lap * duration) / duration;
        const returning = !still && !framesOnly && cfg.alternate && lap % 2 === 1;
        const pose = path.at(returning ? 1 - progress : progress, returning);
        const sync = cfg.syncSteps && path.cycles && !framesOnly;
        const elapsedSteps = lap*path.cycles + (returning ? path.cycles-pose.steps : pose.steps);
        const sequenceTime = sync ? elapsedSteps*sequence.period : still ? progress*duration : seconds;
        const sequenceEnd = sync ? (loops || Infinity)*path.cycles*sequence.period : framesOnly ? Infinity : end;
        const sample = !visible ? null : still && preview.index != null ? {index:preview.index}
            : sequence(holding ? sequenceEnd : sequenceTime, sequenceEnd);
        // Sample the media clock on every tick, even when the canvas can hold
        // its last pixels. Never throttle a cut, a seek or the final sample.
        if (timestamp != null) {
            const resumed = lastTick == null || timestamp - lastTick > 500;
            lastTick = timestamp;
            if (!resumed && sample?.index === lastIndex) {
                if (seconds === lastSeconds || (!visible && (seconds < 0) === (lastSeconds < 0))) return;
                if (seconds !== end && seconds > lastSeconds && seconds - lastSeconds < .033 &&
                    timestamp - lastPaint < 33 && (framesOnly || Math.floor(seconds/duration) === Math.floor(lastSeconds/duration))) return;
            }
            lastPaint = timestamp;
            lastSeconds = seconds;
            lastIndex = sample?.index;
        }
        const W = canvas.width, H = canvas.height;
        ctx.clearRect(0, 0, W, H);
        if (!foreground && background?.naturalWidth) {
            ctx.drawImage(backgroundCache || background, (1-pose.zoom)*W*pose.panX, (1-pose.zoom)*H*pose.panY, W*pose.zoom, H*pose.zoom);
        }
        if (!sample) {
            // The slide clock starts only after all layers have a first frame.
            // During a start delay the correct foreground frame is transparent.
            if (foreground) cfg.onTransparentFrame?.();
            return;
        }
        if (still && preview.ghosts) {
            for (let i=0;i<=6;i++) {
                const t=i/6;
                if (Math.abs(t-progress)<.06) continue;
                const ghost=path.at(t);
                drawPose(ghost,sequence(sync ? ghost.steps*sequence.period : t*duration),.22,false);
            }
        }
        const a = drawPose(pose,sample,1,still && preview.onion);
        if (cfg.editorPreview && a) cfg.onPose?.(pose, a, sample.index, returning ? 1-progress : progress);
    }

    function drawShadow(pose, box, width) {
        // The ground plane stays fixed when the subject jumps or flies.
        const ground = clamp(number(cfg.groundY,.85),-2,3)*canvas.height;
        const bottom = pose.y*canvas.height+(box.y+box.h)*width;
        const lift = clamp((ground-bottom)/canvas.height,0,1);
        const radius = Math.max(1,width*.42*(1-.6*lift));
        ctx.save();
        ctx.translate(pose.x*canvas.width + number(cfg.shadowX,0)*canvas.width, ground);
        ctx.scale(radius, radius*.19);
        ctx.globalAlpha = pose.opacity*clamp(number(cfg.shadowDarkness,.38),0,1)*(1-.85*lift);
        const gradient = ctx.createRadialGradient(0,0,0,0,0,1);
        gradient.addColorStop(0,'#000');
        gradient.addColorStop(1-clamp(number(cfg.shadowSoftness,.8),.01,1),'#000');
        gradient.addColorStop(1,'rgba(0,0,0,0)');
        ctx.fillStyle = gradient;
        ctx.fillRect(-1,-1,2,2);
        ctx.restore();
    }

    function drawPose(pose,sample,alpha,onion) {
        const W=canvas.width, H=canvas.height;
        const a = boxFor(sample.index), b = boxFor(sample.next);
        if (!a) return;
        let x = W * pose.x, y = H * pose.y;
        const width = Math.max(1, W * pose.size);
        ctx.save();
        if (cfg.groundShadow && alpha===1) drawShadow(pose,a,width);
        if (pose.angle || pose.flipX || pose.flipY || pose.stretch !== 1) {
            ctx.translate(x, y);
            ctx.rotate(pose.angle);
            ctx.scale((pose.flipX ? -1 : 1)/pose.stretch, (pose.flipY ? -1 : 1)*pose.stretch);
            x = y = 0;
        }
        const draw = box => ctx.drawImage(box.image, x + box.x*width, y + box.y*width, box.w*width, box.h*width);
        if (onion && images.length > 1) {
            const previous = boxFor((sample.index + images.length - 1) % images.length);
            ctx.globalAlpha = .28;
            if (previous) draw(previous);
        }
        ctx.globalAlpha = pose.opacity*alpha;
        if (!b || !dissolve(a, b, sample.amount, x, y, width)) draw(a);
        ctx.restore();
        return a;
    }

    function loop(timestamp) {
        if (!active) return;
        if (startedAt === null) startedAt = timestamp;
        if (preview && previousTick !== null) previewTime += (timestamp-previousTick)*previewRate/1000;
        previousTick = timestamp;
        const elapsed = preview ? (preview.clock?.() ?? previewTime) : cfg.playbackClock?.getTime
            ? Math.max(0, number(cfg.playbackClock.getTime(timestamp), 0)) : (timestamp - startedAt) / 1000;
        const finish = preview?.endTime ?? delay + end;
        if (preview?.mode === 'play' && elapsed >= finish) {
            paint(finish);
            cfg.onFinish?.();
            return;
        }
        paint(elapsed, timestamp);
        if (active) animationId = requestAnimationFrame(loop);
    }

    function refresh() {
        if (!ready || !active) return;
        if (animationId !== null) cancelAnimationFrame(animationId);
        startedAt = lastTick = previousTick = null;
        previewTime = 0;
        previewRate = preview?.rate || 1;
        prepare();
        if (preview?.mode === 'still') paint(0);
        else if (preview?.mode === 'cue') paint(preview.seconds);
        else animationId = requestAnimationFrame(loop);
    }

    const referenceSrc = background?.naturalWidth ? '' : cfg.imgSrc;
    // Duplicate frames share the decoded image, but keep their own pose and hold.
    const indicesBySource = new Map();
    sources.forEach((src, i) => {
        if (!indicesBySource.has(src)) indicesBySource.set(src, []);
        indicesBySource.get(src).push(i);
    });
    let remaining = indicesBySource.size + (referenceSrc ? 1 : 0);
    function loaded() {
        if (!active || remaining > 0 || ready) return;
        ready = true;
        if (background?.naturalWidth) {
            const w = background.naturalWidth, h = background.naturalHeight;
            const scale = Math.min(1, 8192 / Math.max(w,h), Math.sqrt(2073600 / (w * h)));
            canvas.width = Math.max(1, Math.floor(w * scale));
            canvas.height = Math.max(1, Math.floor(h * scale));
            if (!foreground && scale < 1 && canvas.ownerDocument) {
                backgroundCache = canvas.ownerDocument.createElement('canvas');
                backgroundCache.width = canvas.width;
                backgroundCache.height = canvas.height;
                backgroundCache.getContext('2d').drawImage(background, 0, 0, canvas.width, canvas.height);
            }
            cfg.onResize?.(canvas);
        }
        if (cfg.editorPreview) cfg.onMedia?.(images);
        refresh();
    }
    function load(src, assign, frame) {
        const {image, isPreloaded} = createEffectImage(cfg, src);
        assign(image);
        const done = () => { remaining--; loaded(); };
        if (isPreloaded) return done();
        if (frame) image.crossOrigin = 'Anonymous';
        image.onload = image.onerror = done;
        image.src = src;
    }
    if (referenceSrc) load(referenceSrc, image => background = image, false);
    for (const [src, indices] of indicesBySource) {
        load(src, image => { for (const i of indices) images[i] = image; }, true);
    }
    loaded();

    function cleanup() {
        active = false;
        if (animationId !== null) cancelAnimationFrame(animationId);
        clearCutouts();
        if (blendCanvas) blendCanvas.width = blendCanvas.height = 1;
        if (backgroundCache) backgroundCache.width = backgroundCache.height = 1;
        blendCanvas = blendContext = backgroundCache = null;
    }
    if (cfg.editorPreview) cleanup.preview = (changes, state) => {
        cfg = {...cfg, ...changes};
        preview = state;
        refresh();
    };
    if (cfg.editorPreview) {
        cleanup.transport = rate => {
            if (!active || !ready) return;
            if (animationId !== null) cancelAnimationFrame(animationId);
            previousTick = null;
            previewRate = rate;
            if (rate > 0) animationId = requestAnimationFrame(loop);
        };
        cleanup.frameImage = i => images[i]?.naturalWidth ? keyed(images[i]) : null;
    }
    return cleanup;
}

function plannerUntimedMount(canvas, ctx, config) {
    return runFrameanim(canvas, ctx, config);
}

export function mount(canvas, ctx, config) {
    if (config.editorPreview === true) return runFrameanim(canvas, ctx, config);
    return mountPlannerTimedEffect(plannerUntimedMount, canvas, ctx, config);
}
