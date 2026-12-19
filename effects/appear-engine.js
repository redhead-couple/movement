// Appear & Disappear. Positions, width and opacity are percentages of the
// stage or image. Old effects without an exit style reverse their entrance.
import { createEffectImage, plannerEffectDuration } from './effect-media.js';

export const MAX_ANIMATED_PIXELS = 2073600;
export const MAX_DIMENSION = 2048;
export const TARGET_FPS = 30;
export const ASSEMBLE_COLS = 8;
export const ASSEMBLE_ROWS = 6; // 48 pieces, inside the 72 animated-object budget
export const STYLES = Object.freeze(['fade', 'grow', 'pop', 'rise', 'paste', 'assemble', 'slide', 'bounce', 'spin', 'fly', 'none']);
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
    const style = STYLES.includes(source.style) ? source.style : DEFAULTS.style;
    const delay = bounded(source.delay, DEFAULTS.delay, 0, 86400);
    const until = bounded(source.until, 0, 0, 86400);
    const maxDuration = source.windowSeconds ? 86400 : plannerEffectDuration(source) || 10;
    const duration = bounded(source.duration, DEFAULTS.duration, .05, maxDuration);
    const direction = (v, fallback) => ['left','right','top','bottom'].includes(v) ? v : fallback;
    const exitStyle = STYLES.includes(source.exitStyle) ? source.exitStyle : until > delay ? style : 'none';
    const x=bounded(source.x,50,-50,150), y=bounded(source.y,50,-50,150);
    const size=bounded(source.size,100,1,200), rotation=bounded(source.rotation,0,-360,360);
    return {
        ...source,
        imgSrc: typeof source.imgSrc === 'string' ? source.imgSrc : '',
        x,y,size,rotation,
        endX:bounded(source.endX,x,-50,150), endY:bounded(source.endY,y,-50,150),
        endSize:bounded(source.endSize,size,1,200), endRotation:bounded(source.endRotation,rotation,-360,360),
        opacity:bounded(source.opacity,100,0,100),
        delay,until,duration,style,exitStyle,
        direction:direction(source.direction,'left'),
        exitDirection:direction(source.exitDirection,'right'),
        exitDuration:bounded(source.exitDuration,duration,.05,maxDuration),
        motion:['float','breathe','sway'].includes(source.motion) ? source.motion : 'none',
        strength:bounded(source.strength,50,0,100),
        shadow:source.shadow===true,shadowStrength:bounded(source.shadowStrength,35,0,100),
        windowSeconds:plannerEffectDuration(source) || bounded(source.windowSeconds,5,.1,86400),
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
    } else if (style === 'bounce') {
        const q=1-progress;
        out.offsetY=-.35*q*q*Math.abs(Math.cos(progress*Math.PI*2.5));
        out.alpha=Math.min(1,progress*5);
    } else if (style === 'spin') {
        out.rotate=(easeOutCubic(progress)-1)*Math.PI*2;
        out.scale=.3+.7*easeOutCubic(progress);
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


// All times are slide seconds. The old "until" is the start of the exit.
export function appearTiming(cfg) {
    const entered=cfg.delay+(cfg.style==='none'?0:cfg.duration);
    const exits=cfg.exitStyle!=='none';
    const leave=exits ? Math.max(entered,cfg.until) : Math.max(entered,cfg.windowSeconds);
    const done=exits ? leave+cfg.exitDuration : leave;
    const moving=cfg.x!==cfg.endX || cfg.y!==cfg.endY || cfg.size!==cfg.endSize || cfg.rotation!==cfg.endRotation;
    return {entered,leave,done,exits,moving,total:Math.max(cfg.windowSeconds,done)};
}

// The preview and the player both sample this function, including after seeks.
export function appearPose(cfg,timing,t,aspect,out={},still=null) {
    const {entered,leave,done,exits}=timing;
    const ending=still===null && exits && t>=leave;
    const entering=still===null && t<entered;
    const style=entering?cfg.style:ending?cfg.exitStyle:'none';
    const p=entering?(t-cfg.delay)/cfg.duration:ending?(done-t)/cfg.exitDuration:1;
    styleTransform(style,p,out);
    out.progress=Math.max(0,Math.min(1,p));
    out.style=style;
    const linear=still!==null ? still : t<entered ? 0 : t>=leave ? 1 : (t-entered)/(leave-entered);
    const u=linear*linear*(3-2*linear);
    out.x=(cfg.x+(cfg.endX-cfg.x)*u)/100;
    out.y=(cfg.y+(cfg.endY-cfg.y)*u)/100+out.offsetY;
    out.width=(cfg.size+(cfg.endSize-cfg.size)*u)/100*out.scale;
    out.rotate+=(cfg.rotation+(cfg.endRotation-cfg.rotation)*u)*Math.PI/180;
    out.alpha*=cfg.opacity/100;
    let lift=0;
    if (style==='slide'||style==='fly') {
        const edge=entering?cfg.direction:cfg.exitDirection;
        const away=1-easeOutCubic(out.progress);
        // Include half the diagonal so rotated corners start beyond the edge.
        const r=out.width*Math.hypot(1,aspect)/2;
        const ry=r*cfg.stageWidth/cfg.stageHeight;
        if (edge==='left'||edge==='right') out.x+=((edge==='left'?-r:1+r)-out.x)*away;
        else out.y+=((edge==='top'?-ry:1+ry)-out.y)*away;
        if (style==='fly') {
            lift=Math.sin(Math.PI*out.progress);
            out.y-=lift*.14;
            out.rotate+=(edge==='right'?1:-1)*.24*lift;
        }
        out.alpha=cfg.opacity/100*Math.min(1,out.progress*4);
    }
    if (still===null && t>entered && t<leave && cfg.motion!=='none') {
        const elapsed=t-entered;
        const wave=Math.sin(elapsed*Math.PI*.8)*Math.min(1,elapsed*3,(leave-t)*3)*cfg.strength/50;
        if (cfg.motion==='float') { out.y-=.025*wave; lift=.45*wave; }
        if (cfg.motion==='breathe') out.width*=1+.035*wave;
        if (cfg.motion==='sway') out.rotate+=.085*wave;
    }
    if (still===null && (t<cfg.delay || (exits && t>=done))) out.alpha=0;
    out.lift=lift+Math.abs(out.offsetY)*3+Math.abs(1-out.scale);
    return out;
}

export function mount(canvas,ctx,config={}) {
    let cfg=normalizeConfig(config), timing=appearTiming(cfg);
    const preview=config.appearPreview===true;
    const reduced=!preview && globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const resource=createEffectImage(cfg,cfg.imgSrc);
    const image=resource.image;
    const size=calculateCanvasSize(cfg.stageWidth,cfg.stageHeight);
    canvas.width=size.width;canvas.height=size.height;
    cfg.onResize?.(canvas);
    // Let a transparent first frame release the player transition.
    ctx.save();ctx.globalAlpha=0;ctx.fillRect(0,0,1,1);ctx.restore();
    cfg.onTransparentFrame?.();
    const owner=canvas.ownerDocument || (typeof document==='undefined'?null:document);
    const pose={};
    let source=image,aspect=1,ready=false,active=true,tiles;
    let frame=null,timer=null,epoch=null,hiddenAt=null,lastTick=-Infinity,lastTime=-1;
    let seconds=0,still=preview?0:null;

    function pieces(progress,w,h) {
        if (!tiles) {
            tiles=[];
            // Fixed scatter pattern keeps the timeline and exported player aligned.
            for (let i=0;i<ASSEMBLE_COLS*ASSEMBLE_ROWS;i++) {
                const angle=i*2.399963, reach=.25+((i*13)%31)/70;
                tiles.push({col:i%ASSEMBLE_COLS,row:Math.floor(i/ASSEMBLE_COLS),
                    dx:Math.cos(angle)*reach*canvas.width,dy:Math.sin(angle)*reach*canvas.height,
                    wait:((i*17)%47)/117.5});
            }
        }
        const sw=(source.naturalWidth||source.width)/ASSEMBLE_COLS;
        const sh=(source.naturalHeight||source.height)/ASSEMBLE_ROWS;
        const dw=w/ASSEMBLE_COLS,dh=h/ASSEMBLE_ROWS;
        for(const tile of tiles) {
            const k=easeOutCubic(Math.min(1,Math.max(0,(progress-tile.wait)/.6)));
            if (!k) continue;
            ctx.globalAlpha=k*cfg.opacity/100;
            ctx.drawImage(source,tile.col*sw,tile.row*sh,sw,sh,
                -w/2+tile.col*dw+tile.dx*(1-k),-h/2+tile.row*dh+tile.dy*(1-k),dw,dh);
        }
    }

    function paint(t,endpoint=null) {
        seconds=t;still=endpoint;
        if (!ready || !active) return;
        ctx.clearRect(0,0,canvas.width,canvas.height);
        if (reduced) {
            if (t<cfg.delay || (timing.exits && t>=timing.leave)) return;
            endpoint=0;
        }
        appearPose(cfg,timing,t,aspect,pose,endpoint);
        if (pose.alpha<=0) return;
        const w=canvas.width*pose.width,h=w*aspect;
        ctx.save();
        ctx.translate(pose.x*canvas.width,pose.y*canvas.height);
        ctx.rotate(pose.rotate);
        ctx.globalAlpha=pose.alpha;
        if (pose.style==='assemble' && pose.progress<1) {
            pieces(pose.progress,w,h);
        } else {
            if (cfg.shadow && cfg.shadowStrength) {
                const scale=canvas.width/1920;
                ctx.shadowColor='rgba(0,0,0,'+(cfg.shadowStrength/100/(1+pose.lift*.55))+')';
                ctx.shadowBlur=scale*Math.max(5,20+pose.lift*22);
                ctx.shadowOffsetX=scale*5;
                ctx.shadowOffsetY=scale*(12+pose.lift*20);
            }
            ctx.drawImage(source,-w/2,-h/2,w,h);
        }
        ctx.restore();
    }
    function cancel() {
        if (frame!==null) cancelAnimationFrame(frame);
        if (timer!==null) clearTimeout(timer);
        frame=timer=null;
    }
    function schedule() {
        if (active && !owner?.hidden && frame===null) frame=requestAnimationFrame(tick);
    }
    function tick(now) {
        frame=null;
        if (!active || owner?.hidden) return;
        if (now-lastTick<1000/TARGET_FPS-.5) {schedule();return;}
        lastTick=now;
        const t=cfg.playbackClock?.getTime ? cfg.playbackClock.getTime(now) : (now-epoch)/1000;
        if (t!==lastTime) paint(t);
        lastTime=t;
        const {entered,leave,done,exits,moving}=timing;
        if (t>=done) return;
        let wait=0;
        if (t<cfg.delay) wait=cfg.delay-t;
        else if (reduced || (t>=entered && t<leave && !moving && cfg.motion==='none')) {
            if (!exits || t>=leave) return;
            wait=leave-t;
        }
        if (wait>.04) {
            timer=setTimeout(()=>{timer=null;schedule();},wait*1000);
        } else schedule();
    }
    function visibility() {
        if (owner.hidden) {cancel();hiddenAt=performance.now();}
        else {
            if (hiddenAt!==null) epoch+=performance.now()-hiddenAt;
            hiddenAt=null;schedule();
        }
    }
    function start() {
        if (!active) return;
        const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
        if (!w || !h) return;
        aspect=h/w;
        const capped=calculateCanvasSize(w,h);
        if (owner && (w>capped.width || h>capped.height)) {
            source=owner.createElement('canvas');
            source.width=capped.width;source.height=capped.height;
            source.getContext('2d').drawImage(image,0,0,source.width,source.height);
        }
        ready=true;
        if (preview) paint(seconds,still);
        else {
            epoch=performance.now()+cfg.playbackStartDelayMs;
            owner?.addEventListener('visibilitychange',visibility);
            schedule();
        }
        cfg.onReady?.(aspect);
    }
    if (resource.isPreloaded) start();
    else if (image && cfg.imgSrc) {
        image.onload=start;
        image.onerror=()=>{if(active)cfg.onError?.();};
        image.src=cfg.imgSrc;
    }
    function cleanup() {
        if (!active) return;
        active=false;cancel();
        owner?.removeEventListener('visibilitychange',visibility);
        if (image && !resource.isPreloaded) image.onload=image.onerror=null;
        if (source && source!==image) source.width=source.height=1;
        source=null;tiles=null;
    }
    cleanup.update=(changes,time=seconds,endpoint=still)=>{
        if (!active) return;
        cfg=normalizeConfig({...cfg,...changes});
        timing=appearTiming(cfg);
        if (preview) paint(time,endpoint);
        else if(ready){cancel();lastTime=-1;epoch=performance.now()+cfg.playbackStartDelayMs;schedule();}
    };
    if(preview) cleanup.paint=paint;
    return cleanup;
}
