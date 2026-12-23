// Sequencer uses the same timeline for playback, scrubbing and point editing.
import { createEffectImage, plannerEffectDuration } from './effect-media.js';

const limit = (v, lo, hi, fallback) => Number.isFinite(Number(v))
    ? Math.max(lo, Math.min(hi, Number(v))) : fallback;
const colorOf = (v, fallback) => /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
const MAX_PIXELS = 2073600;
const MAX_POINTS = 120;

export function sequenceSurface(width, height) {
    const w = limit(width, 1, 1e7, 1), h = limit(height, 1, 1e7, 1);
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (w*h)), 8192/w, 8192/h);
    return {width:Math.max(1, Math.floor(w*scale)), height:Math.max(1, Math.floor(h*scale)), scale};
}

export function sequencePlan(cfg) {
    const points = Array.isArray(cfg.points) ? cfg.points.slice(0,MAX_POINTS) : [];
    const count = points.length;
    const delay = limit(cfg.startDelay,0,86400,0);
    const interval = limit(cfg.interval,.01,86400,.5);
    const fade = limit(cfg.fadeSpeed,.01,60,.5);
    const natural = Math.max(0,count-1)*interval + fade;
    const windowSeconds = plannerEffectDuration(cfg);
    const fixed = Number(cfg.duration)>0;
    const duration = windowSeconds || (fixed ? limit(cfg.duration,.1,86400,5) : natural);
    const times = [];
    if (!fixed) {
        // Old slides store only the interval. Planner stretched the whole fade
        // as well as the gaps, so keep that behavior for those projects.
        for (let i=0;i<count;i++) times.push(i*interval*duration/natural);
    } else {
        // Explicit cues anchor a run of evenly spaced automatic cues.
        // Reserve one final slot so the last light has time to be seen.
        let start=0, at=0;
        for (let i=0;i<=count;i++) {
            if (i<count && points[i]?.time == null) continue;
            const end=i===count ? duration : limit(points[i].time,at,duration,at);
            // A two-point trip should not spend half its time parked at the end.
            const travelEnd=i===count && cfg.mode==='travel' && i-start>1;
            const span=travelEnd ? end-at-Math.min(.5,(end-at)/(i-start)) : end-at;
            const steps=travelEnd ? i-start-1 : i-start;
            for (let j=start;j<i;j++) times[j]=at+span*(j-start)/steps;
            if (i<count) times[i]=end;
            start=i; at=end;
        }
    }
    const color=colorOf(cfg.color,'#ffffff');
    const size=limit(cfg.size,1,400,30), intensity=limit(cfg.intensity,0,1,1);
    const nodes=points.map((p,i)=>({
        x:limit(p?.x,0,1,.5), y:limit(p?.y,0,1,.5),
        color:colorOf(p?.color,color), size:limit(p?.size,1,400,size),
        intensity:limit(p?.intensity,0,1,intensity),
        time:times[i], end:times[i+1] ?? duration,
        fade:fixed ? Math.min(fade, ((times[i+1] ?? duration)-times[i])*.5) : fade*duration/natural
    }));
    return {duration,delay,nodes,color,
        mode:['single','travel','trail','pulse'].includes(cfg.mode) ? cfg.mode : 'accumulate',
        style:['spotlight','dot','ring','sparkle','ripple'].includes(cfg.style) ? cfg.style : 'glow',
        darken:limit(cfg.darken,0,1,.5), dispersion:limit(cfg.dispersion,0,1,.8),
        connect:cfg.connect===true, lineWidth:limit(cfg.lineWidth,1,16,4),
        loop:cfg.loop===true && !windowSeconds};
}

function surface(w,h) {
    const c=document.createElement('canvas');
    c.width=w; c.height=h;
    return c;
}

// Small reusable stamps, including an alpha mask for revealing the real photo.
function lightSprite(style,color,softness) {
    const stamp=surface(128,128), g=stamp.getContext('2d');
    g.translate(64,64);
    g.fillStyle=color;
    g.strokeStyle=color;
    if (style==='sparkle') {
        for (let i=0;i<4;i++) {
            g.lineTo(0,-64);
            g.quadraticCurveTo(5,-5,64,0);
            g.rotate(Math.PI/2);
        }
        g.fill();
    } else if (style==='ring' || style==='ripple') {
        g.lineWidth=style==='ring'?8:5;
        g.beginPath(); g.arc(0,0,59,0,2*Math.PI); g.stroke();
    } else {
        if (style!=='dot' && softness>0) {
            const grad=g.createRadialGradient(0,0,64*(1-softness*.95),0,0,64);
            grad.addColorStop(0,color);
            grad.addColorStop(1,'rgba(0,0,0,0)');
            g.fillStyle=grad;
        }
        g.beginPath(); g.arc(0,0,64,0,2*Math.PI); g.fill();
    }
    return stamp;
}

export function mount(canvas,ctx,config) {
    let plan=sequencePlan(config);
    const preview=config.sequencePreview===true;
    const resource=createEffectImage(config,config.imgSrc);
    const img=resource.image;
    const stamps=new Map();
    let background=null, scale=1, ready=false, disposed=false;
    let frame=null, lastDraw=-Infinity, epoch=null, hiddenAt=null, lastTime=-1;
    let position=0, editing=false, holdUntil=plan.delay;

    function prepare() {
        const live=new Set();
        for (const p of plan.nodes) {
            p.px=p.x*canvas.width; p.py=p.y*canvas.height;
            p.radius=p.size*scale;
            const color=plan.style==='spotlight'?'#ffffff':p.color;
            const key=plan.style+color+plan.dispersion;
            if (!stamps.has(key)) stamps.set(key,lightSprite(plan.style,color,plan.dispersion));
            p.stamp=stamps.get(key);
            live.add(key);
        }
        for (const key of stamps.keys()) if (!live.has(key)) stamps.delete(key);
    }

    function light(p,x,y,r,alpha,age) {
        if (alpha<=0) return;
        ctx.globalAlpha=alpha;
        if (plan.style==='ripple' && !editing) {
            const phase=Math.min(1,age/Math.min(1,p.end-p.time || 1));
            const wave=r*(.3+phase);
            if (phase<1) {
                ctx.globalAlpha=alpha*(1-phase);
                ctx.drawImage(p.stamp,x-wave,y-wave,2*wave,2*wave);
                ctx.globalAlpha=alpha;
            }
            r*=.5;
        }
        ctx.drawImage(p.stamp,x-r,y-r,2*r,2*r);
    }

    function draw(seconds,edit=false) {
        position=seconds; editing=edit;
        if (!ready || disposed) return;
        const {nodes,delay,duration,style,mode}=plan;
        const t=edit ? duration : Math.min(duration,seconds-delay);
        const reveal=style==='spotlight';
        const w=canvas.width, h=canvas.height;
        ctx.save();
        ctx.clearRect(0,0,w,h);
        if (!reveal && background) ctx.drawImage(background,0,0);
        if (plan.darken>0) {
            ctx.fillStyle='#000'; ctx.globalAlpha=plan.darken;
            ctx.fillRect(0,0,w,h);
        }
        let active=-1;
        while (active+1<nodes.length && nodes[active+1].time<=t) active++;
        const current=nodes[active], next=nodes[active+1];
        const fraction=current && next ? (t-current.time)/(current.end-current.time) : 0;
        const progress=mode==='travel' ? fraction*fraction*(3-2*fraction) : fraction;
        // Skip identical frames while waiting for the next cue.
        const moving=current && next && (plan.connect || mode==='travel');
        holdUntil=moving ? 0 : delay+(next?.time ?? duration);
        ctx.globalCompositeOperation=reveal?'destination-out':'screen';
        for (let i=0;i<=active;i++) {
            if (!edit && (mode==='single'||mode==='travel') && i!==active) continue;
            const p=nodes[i], age=t-p.time;
            let alpha=edit || !p.fade ? 1 : Math.min(1,age/p.fade);
            if (age<p.fade || ((mode==='pulse' || style==='ripple') && age<Math.min(1,p.end-p.time))) holdUntil=0;
            let r=p.radius;
            if (!edit && mode==='travel') {
                if (i>0) alpha=1;
                if (next) {
                    const x=p.px+(next.px-p.px)*progress, y=p.py+(next.py-p.py)*progress;
                    r+=(next.radius-r)*progress;
                    if (p.stamp===next.stamp) {
                        light(p,x,y,r,alpha*(p.intensity+(next.intensity-p.intensity)*progress),age);
                    } else {
                        light(p,x,y,r,alpha*p.intensity*(1-progress),age);
                        light(next,x,y,r,alpha*next.intensity*progress,age);
                    }
                    continue;
                }
            }
            if (!edit && mode==='trail' && i<active) {
                alpha*=Math.max(0,1-(t-p.end)/Math.max(.1,2*(p.end-p.time)));
                if (alpha>0) holdUntil=0;
            }
            if (!edit && mode==='pulse') {
                const beat=Math.min(1,age/Math.min(1,p.end-p.time || 1));
                r*=1+.35*Math.sin(beat*Math.PI);
            }
            light(p,p.px,p.py,r,alpha*p.intensity,age);
        }
        if (reveal && background) {
            ctx.globalCompositeOperation='destination-over';
            ctx.globalAlpha=1; ctx.drawImage(background,0,0);
        }
        if (plan.connect && current && (active>0 || next)) {
            ctx.globalCompositeOperation='source-over';
            ctx.globalAlpha=.82; ctx.strokeStyle=plan.color;
            ctx.lineWidth=plan.lineWidth*scale;
            ctx.lineCap=ctx.lineJoin='round';
            ctx.beginPath(); ctx.moveTo(nodes[0].px,nodes[0].py);
            for (let i=1;i<=active;i++) ctx.lineTo(nodes[i].px,nodes[i].py);
            if (next) ctx.lineTo(current.px+(next.px-current.px)*progress,current.py+(next.py-current.py)*progress);
            ctx.stroke();
        }
        ctx.restore();
    }

    function schedule() {
        if (frame===null && !disposed && !document.hidden) frame=requestAnimationFrame(tick);
    }
    function tick(now) {
        frame=null;
        if (disposed || document.hidden) return;
        epoch ??=now;
        if (now-lastDraw<1000/30-.5) { schedule(); return; }
        const seconds=config.playbackClock?.getTime
            ? config.playbackClock.getTime(now) : (now-epoch)/1000;
        const {delay,duration,loop}=plan;
        const time=loop && seconds>=delay ? delay+(seconds-delay)%duration : Math.min(seconds,delay+duration);
        if (time!==lastTime && (time>=holdUntil || time<lastTime)) draw(time);
        lastTime=time; lastDraw=now;
        if (loop || seconds<delay+duration) schedule();
    }
    function cancel() {
        if (frame!==null) cancelAnimationFrame(frame);
        frame=null;
    }
    function visibility() {
        if (document.hidden) { hiddenAt=performance.now(); cancel(); }
        else {
            if (epoch!==null && hiddenAt!==null) epoch+=performance.now()-hiddenAt;
            hiddenAt=null;
            if (plan.loop || lastTime<plan.duration+plan.delay) schedule();
        }
    }
    function start() {
        if (disposed || ready) return;
        if (config.imgSrc && img) {
            const dims=sequenceSurface(img.naturalWidth||img.width,img.naturalHeight||img.height);
            canvas.width=dims.width; canvas.height=dims.height;
            scale=dims.scale;
            background=surface(canvas.width,canvas.height);
            background.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
        }
        ready=true;
        prepare();
        const reduced=!preview && globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        draw(reduced ? plan.duration+plan.delay : position,editing);
        config.onResize?.(canvas);
        if (!preview && !reduced && plan.nodes.length) {
            document.addEventListener('visibilitychange',visibility);
            schedule();
        }
    }
    if (!config.imgSrc || resource.isPreloaded) start();
    else if (img) {
        img.onload=start;
        img.onerror=()=>{ if (!disposed) config.onError?.(); };
        img.src=config.imgSrc;
    }

    function cleanup() {
        if (disposed) return;
        disposed=true;
        cancel();
        document.removeEventListener('visibilitychange',visibility);
        if (img && !resource.isPreloaded) img.onload=img.onerror=null;
        stamps.clear();
        if (background) background.width=background.height=1;
        background=null;
    }
    if (preview) {
        cleanup.paint=draw;
        cleanup.update=changes=>{
            if (disposed) return;
            plan=sequencePlan(changes);
            if (ready) prepare();
        };
    }
    return cleanup;
}
