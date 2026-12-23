import { createEffectImage, mountPlannerTimedEffect, plannerEffectDuration, normalizeAudioRhythm, createAudioRhythm, audioRhythmSettings } from './effect-media.js';

export const MAX_ANIMATED_PIXELS = 2073600;
export const MAX_ANIMATED_DIMENSION = 4096;
export const TARGET_FPS = 30;
export const MAX_REPEATED_OBJECTS = 0;

export const DEFAULTS = Object.freeze({
    imgSrc: '',
    startDelay: 0.4,
    duration: 6,
    pulseCount: 4,
    pulseSpeed: 70,
    spacing: 28,
    intensity: 8,
    brightnessBoost: 12,
    opacityBoost: 8
});

export const schema = Object.freeze({
    startDelay: Object.freeze({ min: 0, max: 5, step: 0.1, default: DEFAULTS.startDelay, label: 'Start time (s)' }),
    duration: Object.freeze({ min: 1, max: 20, step: 0.1, default: DEFAULTS.duration, label: 'Duration (s)' }),
    pulseCount: Object.freeze({ min: 1, max: 12, step: 1, default: DEFAULTS.pulseCount, label: 'Number of pulses' }),
    pulseSpeed: Object.freeze({ min: 20, max: 100, step: 1, default: DEFAULTS.pulseSpeed, label: 'Pulse speed (%)' }),
    spacing: Object.freeze({ min: 0, max: 70, step: 1, default: DEFAULTS.spacing, label: 'Spacing between pulses (%)' }),
    intensity: Object.freeze({ min: 0, max: 25, step: 1, default: DEFAULTS.intensity, label: 'Visual intensity (%)' }),
    brightnessBoost: Object.freeze({ min: 0, max: 40, step: 1, default: DEFAULTS.brightnessBoost, label: 'Brightness boost (%)' }),
    opacityBoost: Object.freeze({ min: 0, max: 30, step: 1, default: DEFAULTS.opacityBoost, label: 'Opacity boost (%)' })
});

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
        startDelay: clamp(safeNumber(input.startDelay, DEFAULTS.startDelay), 0, 5),
        duration: clamp(safeNumber(input.duration, DEFAULTS.duration), 1, plannerEffectDuration(input) || 20),
        pulseCount: Math.round(clamp(safeNumber(input.pulseCount, DEFAULTS.pulseCount), 1, 12)),
        pulseSpeed: clamp(safeNumber(input.pulseSpeed, DEFAULTS.pulseSpeed), 20, 100),
        spacing: clamp(safeNumber(input.spacing, DEFAULTS.spacing), 0, 70),
        intensity: clamp(safeNumber(input.intensity, DEFAULTS.intensity), 0, 25),
        brightnessBoost: clamp(safeNumber(input.brightnessBoost, DEFAULTS.brightnessBoost), 0, 40),
        opacityBoost: clamp(safeNumber(input.opacityBoost, DEFAULTS.opacityBoost), 0, 30),
        preloadedImages: input.preloadedImages && typeof input.preloadedImages.get === 'function' ? input.preloadedImages : new Map(),
        onResize: typeof input.onResize === 'function' ? input.onResize : null
    };
}

export function calculateCappedSize(sourceWidth, sourceHeight) {
    const width = Math.max(1, Math.floor(safeNumber(sourceWidth, 1920)));
    const height = Math.max(1, Math.floor(safeNumber(sourceHeight, 1080)));
    const scale = Math.min(
        1,
        Math.sqrt(MAX_ANIMATED_PIXELS / (width * height)),
        MAX_ANIMATED_DIMENSION / width,
        MAX_ANIMATED_DIMENSION / height
    );
    return {
        width: Math.max(1, Math.floor(width * scale)),
        height: Math.max(1, Math.floor(height * scale))
    };
}

function smoothstep(value) {
    return value * value * (3 - 2 * value);
}

function pulseEnvelopeForConfig(progress, cfg) {
    if (progress <= 0 || progress >= 1) return 0;
    const pulsePosition = progress * cfg.pulseCount;
    const localProgress = pulsePosition - Math.floor(pulsePosition);
    const activePortion = 1 - (cfg.spacing / 100);
    if (localProgress >= activePortion) return 0;

    const beatProgress = localProgress / activePortion;
    const speedAmount = (cfg.pulseSpeed - 20) / 80;
    const peakAt = 0.44 - speedAmount * 0.26;
    if (beatProgress <= peakAt) {
        return smoothstep(beatProgress / peakAt);
    }
    return 1 - smoothstep((beatProgress - peakAt) / (1 - peakAt));
}

export function calculatePulseEnvelope(progress, config) {
    return pulseEnvelopeForConfig(clamp(safeNumber(progress, 0), 0, 1), normalizeConfig(config));
}

function plannerUntimedMount(canvas, ctx, config) {
    let active = true;
    let cleaned = false;
    let cfg = normalizeConfig(config);
    let image = null;
    let imageToken = 0;
    let pendingSource = '';
    let loadedSource = '';
    let cachedSurface = null;
    let frameId = null;
    let timerId = null;
    let remainingDelay = 0;
    let delayStartedAt = 0;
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
        if (!image) return;
        image.onload = null;
        image.onerror = null;
        image = null;
    }

    function clearCanvas() {
        ctx.save();
        if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.filter = 'none';
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.restore();
    }

    function notifyResize() {
        if (typeof cfg.onResize === 'function') cfg.onResize(canvas);
    }

    function renderFrame(progress) {
        clearCanvas();
        if (!cachedSurface) return;

        const envelope = pulseEnvelopeForConfig(progress, cfg);
        const scale = 1 + (cfg.intensity / 100) * envelope;
        const drawWidth = canvas.width * scale;
        const drawHeight = canvas.height * scale;
        const drawX = (canvas.width - drawWidth) * 0.5;
        const drawY = (canvas.height - drawHeight) * 0.5;
        const brightness = 1 + (cfg.brightnessBoost / 100) * envelope;
        const opacityEcho = (cfg.opacityBoost / 100) * envelope;

        ctx.save();
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.filter = brightness === 1 ? 'none' : `brightness(${brightness})`;
        ctx.drawImage(cachedSurface, drawX, drawY, drawWidth, drawHeight);

        if (opacityEcho > 0) {
            ctx.filter = 'none';
            ctx.globalCompositeOperation = 'screen';
            ctx.globalAlpha = opacityEcho;
            ctx.drawImage(cachedSurface, drawX, drawY, drawWidth, drawHeight);
        }
        ctx.restore();
    }

    function scheduleFrame() {
        if (!active || frameId !== null || isHidden() || !cachedSurface) return;
        frameId = requestAnimationFrame(tick);
    }

    function scheduleRest(restMs) {
        if (!active || timerId !== null || isHidden() || !cachedSurface) return;
        timerId = setTimeout(() => {
            timerId = null;
            scheduleFrame();
        }, Math.max(0, restMs));
    }

    function tick(timestamp) {
        frameId = null;
        if (!active || isHidden() || !cachedSurface) return;
        if (!startTimestamp) startTimestamp = timestamp;
        const progress = clamp((timestamp - startTimestamp) / (cfg.duration * 1000), 0, 1);

        if (progress < 1) {
            const pulsePosition = progress * cfg.pulseCount;
            const localProgress = pulsePosition - Math.floor(pulsePosition);
            const activePortion = 1 - (cfg.spacing / 100);
            if (localProgress >= activePortion) {
                renderFrame(progress);
                lastPaintTimestamp = timestamp;
                const intervalMs = (cfg.duration * 1000) / cfg.pulseCount;
                scheduleRest((1 - localProgress) * intervalMs);
                return;
            }
        }

        if (!lastPaintTimestamp || timestamp - lastPaintTimestamp >= frameInterval || progress >= 1) {
            renderFrame(progress);
            lastPaintTimestamp = timestamp;
        }

        if (progress < 1) scheduleFrame();
        else animationCompleted = true;
    }

    function startAnimation() {
        timerId = null;
        delayStartedAt = 0;
        remainingDelay = 0;
        if (!active || reducedMotion || isHidden() || !cachedSurface) return;
        animationStarted = true;
        animationCompleted = false;
        startTimestamp = 0;
        lastPaintTimestamp = 0;
        scheduleFrame();
    }

    function armDelay(delayMs) {
        remainingDelay = Math.max(0, delayMs);
        if (!active || reducedMotion || isHidden() || !cachedSurface) return;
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
        renderFrame(0);
        if (!cachedSurface || reducedMotion) {
            animationCompleted = true;
            return;
        }
        armDelay(cfg.startDelay * 1000);
    }

    function rasterizeLoadedImage(loadedImage, token) {
        if (!active || token !== imageToken) return;
        const sourceWidth = loadedImage.naturalWidth || loadedImage.width;
        const sourceHeight = loadedImage.naturalHeight || loadedImage.height;
        if (!sourceWidth || !sourceHeight) {
            cachedSurface = null;
            clearCanvas();
            return;
        }

        const size = calculateCappedSize(sourceWidth, sourceHeight);
        const surface = document.createElement('canvas');
        surface.width = size.width;
        surface.height = size.height;
        const surfaceContext = surface.getContext('2d', { alpha: true });
        if (!surfaceContext) {
            cachedSurface = null;
            clearCanvas();
            return;
        }
        surfaceContext.drawImage(loadedImage, 0, 0, size.width, size.height);

        cachedSurface = surface;
        loadedSource = cfg.imgSrc;
        pendingSource = '';
        loadedImage.onload = null;
        loadedImage.onerror = null;
        image = null;
        canvas.width = size.width;
        canvas.height = size.height;
        notifyResize();
        startCycle();
    }

    function loadConfiguredImage() {
        cancelScheduledWork();
        releasePendingImage();
        cachedSurface = null;
        pendingSource = '';
        loadedSource = '';
        clearCanvas();

        if (!cfg.imgSrc || typeof Image !== 'function') {
            notifyResize();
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
            clearCanvas();
            config.onError?.();
        };
        image.src = cfg.imgSrc;
    }

    function restart(nextConfig) {
        if (!active) return;
        const previousSource = cfg.imgSrc;
        cfg = normalizeConfig({ ...cfg, ...(nextConfig || {}) });
        if (image && cfg.imgSrc === pendingSource) return;
        if (cfg.imgSrc !== previousSource || cfg.imgSrc !== loadedSource || !cachedSurface) {
            loadConfiguredImage();
            return;
        }
        startCycle();
    }

    function handleVisibilityChange() {
        if (!active || reducedMotion || animationCompleted || !cachedSurface) return;
        const now = performance.now();
        if (isHidden()) {
            if (timerId !== null) {
                clearTimeout(timerId);
                timerId = null;
                if (!animationStarted) {
                    remainingDelay = Math.max(0, remainingDelay - (now - delayStartedAt));
                    delayStartedAt = 0;
                }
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
        cachedSurface = null;
        clearCanvas();
    }

    cleanup.restart = restart;
    cleanup.inspect = function inspect() {
        return {
            active,
            frameScheduled: frameId !== null,
            timerScheduled: timerId !== null,
            surfacePixels: canvas.width * canvas.height,
            hasCachedSurface: !!cachedSurface
        };
    };
    return cleanup;
}


// Versioned settings keep the original count-based Pulses renderer intact.
export const RHYTHM_PRESETS = Object.freeze({
    heartbeat:{label:'Heartbeat',interval:.94,power:58,size:55,tint:'#ff668f'},
    breathing:{label:'Breathing',interval:3.8,power:38,size:52,tint:'#86e4cd'},
    bounce:{label:'Rhythmic Bounce',interval:.85,power:60,size:56,tint:'#ffbd69'},
    elastic:{label:'Elastic Pop',interval:1.15,power:57,size:65,tint:'#be9bff'},
    energy:{label:'Energy Pulse',interval:1.4,power:78,size:56,tint:'#70e8ff'},
    waves:{label:'Sound Waves',interval:1.1,power:86,size:46,tint:'#ffe091'}
});
const rhythmNumber=(v,lo,hi,def)=>Number.isFinite(v)?clamp(v,lo,hi):def;
export const MAX_PULSE_CENTERS=5;
function pulseMask(rows){
    if(!Array.isArray(rows)||!rows.length||rows.length>160)return [];
    const w=rows[0]?.length;
    if(!w||w>160)return [];
    for(const row of rows)if(typeof row!=='string'||row.length!==w||!/^[01]+$/.test(row))return [];
    return rows;
}
export function rhythmPoint(input={}){
    const preset=typeof input.preset==='string'&&Object.hasOwn(RHYTHM_PRESETS,input.preset)?input.preset:'heartbeat';
    const style=RHYTHM_PRESETS[preset];
    const x=rhythmNumber(input.x,0,1,.5),y=rhythmNumber(input.y,0,1,.5);
    const power=rhythmNumber(input.power,0,100,style.power);
    return {preset,x,y,endX:rhythmNumber(input.endX,0,1,x),endY:rhythmNumber(input.endY,0,1,y),
        power,endPower:rhythmNumber(input.endPower,0,100,power),separate:input.separate===true,
        reverse:input.reverse===true,mask:pulseMask(input.mask),size:rhythmNumber(input.size,5,100,style.size),
        tint:typeof input.tint==='string'&&/^#[0-9a-f]{6}$/i.test(input.tint)?input.tint:style.tint};
}
export function rhythmSettings(input={}){
    const first=rhythmPoint(input),style=RHYTHM_PRESETS[first.preset];
    const rhythm=input.syncAudio===true?normalizeAudioRhythm(input.rhythm):null;
    const extraPulses=Array.isArray(input.extraPulses)?input.extraPulses.slice(0,MAX_PULSE_CENTERS-1)
        .filter(p=>p&&typeof p==='object'&&!Array.isArray(p)).map(rhythmPoint):[];
    return {pulseVersion:1,...first,extraPulses,
        stagger:['alternate','sequence'].includes(input.stagger)?input.stagger:'together',
        continuous:input.continuous!==false,interval:rhythmNumber(input.interval,.35,12,style.interval),
        startDelay:rhythmNumber(input.startDelay,0,86400,0),duration:rhythmNumber(input.duration,.5,86400,6),
        ...audioRhythmSettings(input),syncAudio:!!rhythm,
        audioTrack:Number.isSafeInteger(input.audioTrack)?clamp(input.audioTrack,-1024,1024):0,
        sensitivity:rhythmNumber(input.sensitivity,25,200,100),...(rhythm?{rhythm}:{})};
}

export function pulseDelay(s,index){
    const fraction=s.stagger==='alternate'?(index%2)*.5:s.stagger==='sequence'?index/(s.extraPulses.length+1):0;
    return fraction*s.interval;
}

function thump(p,center,width){
    return smoothstep(clamp(1-Math.abs(p-center)/width,0,1));
}
export function rhythmPose(s,time,sound=null,out={},editing=false,offset=0){
    const elapsed=time-s.startDelay,cycle=Math.max(0,elapsed)/s.duration;
    const travel=editing||!s.continuous?Math.min(cycle,1):1-Math.abs(1-cycle%2);
    const pos=smoothstep(s.reverse?1-travel:travel);
    out.x=s.x+(s.endX-s.x)*pos;out.y=s.y+(s.endY-s.y)*pos;
    out.power=(s.power+(s.endPower-s.power)*pos)*.01;
    out.amount=out.phase=out.level=0;
    if(!editing&&(elapsed<offset||(!s.continuous&&time>=s.startDelay+s.duration)))return out;
    const quiet=!editing&&sound?.quiet>0?sound.quiet:0;
    const synced=!editing&&sound!==null&&quiet<1;
    const sensitivity=s.sensitivity*.01;
    const volume=synced?Math.min(1,sound.level*sensitivity):1;
    const hit=synced?Math.min(1,sound.beat*sensitivity):1;
    const period=synced?(s.preset==='heartbeat'? .73:.62):s.interval;
    const phase=editing? .23:synced?Math.min(1,sound.age/period):((elapsed-offset)%period)/period;
    const fall=editing||s.continuous?1:smoothstep(clamp((s.duration-elapsed)/Math.min(.25,s.duration*.25),0,1));
    let amount=0;
    switch(s.preset){
        case 'heartbeat':
            amount=(thump(phase,.12,.12)+.72*thump(phase,.36,.115))*hit;
            break;
        case 'breathing':
            amount=synced?volume:Math.sin(Math.PI*phase)**2;
            break;
        case 'bounce':{
            // Ballistic rise and fall, followed by a smaller rebound.
            const first=phase<.69,t=first?phase/.69:(phase-.69)/.31;
            amount=4*t*(1-t)*(first?1:.21)*hit;
            break;
        }
        case 'elastic':
            amount=(thump(phase,.21,.21)-.28*thump(phase,.48,.09)+.15*thump(phase,.65,.12))*hit;
            break;
        default:
            amount=Math.sin(Math.PI*phase)*hit;
    }
    if(synced&&s.preset!=='breathing')amount=amount*.86+volume*.25;
    if(synced&&s.responseMode==='speech')amount=amount*.45+volume*.55;
    if(quiet){
        const beat=((elapsed-offset)%s.interval)/s.interval;
        const gentle=.32*Math.sin(Math.PI*beat)**2;
        amount=amount*(1-quiet)+gentle*quiet;
        out.phase=beat;
    }else out.phase=phase;
    out.level=quiet?0:volume;
    out.amount=out.power*fall*(editing? .87:clamp(amount,-.35,1));
    return out;
}

function paintRhythm(ctx,source,s,pose,foreground,overlay=false){
    const w=source.width,h=source.height,x=w*pose.x,y=h*pose.y;
    const min=Math.min(w,h),a=pose.amount,extent=.25+s.size*.015;
    if(s.preset==='energy'||s.preset==='waves'){
        if(!overlay)ctx.drawImage(source,0,0);
        if(a<=.001)return;
        const reach=min*(.06+s.size*.0059);
        ctx.save();ctx.translate(x,y);ctx.strokeStyle=s.tint;ctx.lineCap='round';
        for(let i=0;i<4;i++){
            const p=(pose.phase+i*.25)%1,r=reach*(.07+.93*p);
            const alpha=a*Math.sin(Math.PI*p);
            ctx.beginPath();
            if(s.preset==='energy')ctx.arc(0,0,r,0,2*Math.PI);
            else for(let side=0;side<2;side++){
                const angle=side*Math.PI;
                const half=.55+.22*pose.level;
                ctx.moveTo(r*Math.cos(angle-half),r*Math.sin(angle-half));
                ctx.arc(0,0,r,angle-half,angle+half);
            }
            ctx.lineWidth=Math.max(2,min*.024);ctx.globalAlpha=alpha*.17;ctx.stroke();
            ctx.lineWidth=Math.max(1,min*.006);ctx.globalAlpha=alpha;ctx.stroke();
        }
        ctx.restore();return;
    }

    // Scale about the draggable point. A full background needs extra coverage
    // during a jump, while a transparent cutout can move freely.
    const k=a*extent;
    let sx=1,sy=1,lift=0;
    switch(s.preset){
        case 'heartbeat':sx=sy=1+.16*k;break;
        case 'breathing':sx=1+.036*k;sy=1+.084*k;break;
        case 'bounce':
            lift=-min*.13*k;
            sx=1+.022*k;sy=1+.055*k;
            if(!foreground)sy+=Math.abs(lift)/h;
            break;
        case 'elastic':
            sx=1+.22*k;sy=1+.34*k;
            if(!foreground){sx=Math.max(1,sx);sy=Math.max(1,sy);}
            break;
    }
    const left=x*(1-sx);
    let top=y*(1-sy)+lift;
    if(!foreground)top=clamp(top,h*(1-sy),0);
    ctx.drawImage(source,left,top,w*sx,h*sy);
}

// A shared scratch surface is reused for all five centers. Rasterize brush
// rows only when they change. The edges feather inward, leaving unpainted
// pixels untouched. Unpainted centers in a group use a soft circular area.
function makePulseMask(doc,rows){
    const canvas=doc.createElement('canvas');
    const w=canvas.width=rows[0]?.length||128,h=canvas.height=rows.length||128;
    const g=canvas.getContext('2d'),pixels=g.createImageData(w,h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        let weight=0;
        if(!rows.length){
            weight=smoothstep(clamp((1-Math.hypot((x+.5)*2/w-1,(y+.5)*2/h-1))/.46,0,1));
        }else if(rows[y][x]==='1'){
            let count=0;
            for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)
                if(rows[clamp(y+j,0,h-1)][clamp(x+i,0,w-1)]==='1')count++;
            weight=(count/9)**2;
        }
        pixels.data[(y*w+x)*4+3]=Math.round(weight*255);
    }
    g.putImageData(pixels,0,0);
    return {canvas,rows};
}

function paintLocalPulse(ctx,source,s,pose,foreground,scratch,mask){
    if(Math.abs(pose.amount)<.0001)return;
    const waves=s.preset==='energy'||s.preset==='waves';
    if(waves&&!mask){paintRhythm(ctx,source,s,pose,foreground,true);return;}
    const w=source.width,h=source.height,g=scratch.getContext('2d');
    const brush=s.mask.length>0,r=Math.min(w,h)*(.07+s.size*.003);
    const x=brush?0:Math.round(w*pose.x-r),y=brush?0:Math.round(h*pose.y-r);
    const width=brush?w:Math.ceil(2*r),height=brush?h:Math.ceil(2*r);
    g.clearRect(0,0,w,h);
    paintRhythm(g,source,s,pose,foreground,true);
    g.save();g.globalCompositeOperation='destination-in';
    g.drawImage(mask.canvas,x,y,width,height);g.restore();
    ctx.save();
    if(!waves){
        // Crossfade premultiplied pixels, including transparent cutouts.
        ctx.globalCompositeOperation='destination-out';
        ctx.drawImage(mask.canvas,x,y,width,height);
        ctx.globalCompositeOperation='lighter';
    }
    ctx.drawImage(scratch,0,0);
    ctx.restore();
}

function mountRhythm(canvas,ctx,config){
    const doc=canvas.ownerDocument||document,preview=config.rhythmPreview===true;
    const foreground=config.layerPlacement==='foreground';
    const clock=preview?null:config.playbackClock;
    const calm=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const src=config.imgSrc||config.layerImageSrc;
    const {image,isPreloaded}=createEffectImage(config,src);
    const sample={},poses=Array.from({length:MAX_PULSE_CENTERS},()=>({})),masks=[];
    let s=rhythmSettings(config),rhythm=createAudioRhythm(s.rhythm),centers=[];
    let cache=null,scratch=null,disposed=false,playing=false,editing=preview,atRest=false;
    let frame=null,timer=null,time=0,last=-Infinity,epoch=0,hiddenAt=null;
    function prepareCenters(){
        centers=[s,...s.extraPulses.map(p=>({...p,interval:s.interval,duration:s.duration,startDelay:s.startDelay,
            continuous:s.continuous,sensitivity:s.sensitivity,responseMode:s.responseMode}))];
        for(let i=0;i<Math.max(centers.length,masks.length);i++){
            const point=centers[i],old=masks[i];
            const needsMask=point&&(point.mask.length||centers.length>1&&!['energy','waves'].includes(point.preset));
            if(old&&needsMask&&old.rows===point.mask)continue;
            if(old&&needsMask&&!old.rows.length&&!point.mask.length)continue;
            if(old)old.canvas.width=old.canvas.height=1;
            masks[i]=needsMask?makePulseMask(doc,point.mask):null;
        }
        if(!scratch&&masks.some(Boolean)){
            scratch=doc.createElement('canvas');scratch.width=cache.width;scratch.height=cache.height;
        }
    }
    function draw(t,force=false){
        if(disposed||!cache)return;
        time=Math.max(0,t);
        let position=null,loop=false,resting=true,level=0;
        if(rhythm&&!editing){
            position=time;
            if(clock?.getAudioTime){
                position=clock.getAudioTime(s.audioTrack,rhythm.duration);
                loop=clock.isAudioLooping?.(s.audioTrack);
            }else if(preview&&config.previewLoop?.()){
                loop=true;
                if(playing&&Number.isFinite(config.previewPosition?.()))position=config.previewPosition();
            }
        }
        for(let i=0;i<centers.length;i++){
            const offset=pulseDelay(s,i);
            const sound=position===null?null:rhythm.sample(position,sample,s,offset,loop);
            const pose=rhythmPose(centers[i],calm?0:time,sound,poses[i],editing,offset);
            if(Math.abs(pose.amount)>=.0001)resting=false;
            level=Math.max(level,pose.level);
        }
        if(force||!resting||!atRest){
            ctx.save();
            try{
                ctx.clearRect(0,0,canvas.width,canvas.height);
                ctx.scale(canvas.width/cache.width,canvas.height/cache.height);
                if(preview&&config.isPainting?.())ctx.drawImage(cache,0,0);
                else if(centers.length===1&&!s.mask.length)paintRhythm(ctx,cache,s,poses[0],foreground);
                else{
                    ctx.drawImage(cache,0,0);
                    for(let i=0;i<centers.length;i++)
                        paintLocalPulse(ctx,cache,centers[i],poses[i],foreground,scratch,masks[i]);
                }
            }finally{ctx.restore();}
        }
        atRest=resting;
        config.onRhythmTime?.(time,playing,level);
    }
    function cancel(){
        if(frame!==null)cancelAnimationFrame(frame);
        if(timer!==null)clearTimeout(timer);
        frame=timer=null;
    }
    function schedule(){
        if(!disposed&&playing&&!doc.hidden&&frame===null&&timer===null)frame=requestAnimationFrame(tick);
    }
    function wake(){timer=null;schedule();}
    function tick(now){
        frame=null;
        if(disposed||!playing||doc.hidden)return;
        if(now-last<1000/TARGET_FPS-.5){schedule();return;}
        if(clock?.isRunning?.()===false){timer=setTimeout(wake,100);return;}
        last=now;
        let t=clock?.getTime?clock.getTime(now,true):(now-epoch)/1000;
        if(preview&&rhythm){
            const audioTime=config.previewTime?.();
            if(Number.isFinite(audioTime)){t=audioTime;epoch=now-1000*t;}
        }
        const end=s.continuous&&!preview?clock?.getDuration?.(true)||Infinity:s.startDelay+s.duration;
        if(t<s.startDelay&&t<end){
            time=t;config.onRhythmTime?.(t,true,0);
            timer=setTimeout(wake,Math.max(1,Math.min(100,(s.startDelay-t)*1000)));return;
        }
        if(t>=end)playing=false;
        draw(Math.min(t,end));schedule();
    }
    function pause(){
        cancel();playing=false;
        if(!disposed)config.onRhythmTime?.(time,false);
    }
    function play(offset=0){
        if(!cache||disposed)return;
        cancel();last=-Infinity;editing=false;
        const delay=preview||clock?0:rhythmNumber(config.playbackStartDelayMs,0,60000,0);
        playing=!calm&&(preview||centers.some(p=>p.power||p.endPower));
        epoch=performance.now()+delay-1000*offset;draw(offset);
        if(playing&&delay)timer=setTimeout(wake,delay);
        else if(playing&&offset<s.startDelay)timer=setTimeout(wake,Math.min(100,(s.startDelay-offset)*1000));
        else schedule();
    }
    function visibility(){
        if(doc.hidden){hiddenAt=performance.now();cancel();}
        else{
            if(hiddenAt!==null&&!clock)epoch+=performance.now()-hiddenAt;
            hiddenAt=null;schedule();
        }
    }
    function ready(){
        if(disposed||cache)return;
        const size=calculateCappedSize(image.naturalWidth||image.width,image.naturalHeight||image.height);
        const scale=Math.min(1,Math.sqrt(640000/(size.width*size.height)));
        cache=doc.createElement('canvas');
        canvas.width=cache.width=Math.max(1,Math.floor(size.width*scale));
        canvas.height=cache.height=Math.max(1,Math.floor(size.height*scale));
        cache.getContext('2d').drawImage(image,0,0,cache.width,cache.height);
        prepareCenters();
        config.onResize?.(canvas);
        if(preview)draw(s.startDelay);else play();
        config.onTransparentFrame?.();config.onReady?.(image);
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;playing=false;cancel();
        if(cache)cache.width=cache.height=1;
        if(scratch)scratch.width=scratch.height=1;
        for(const m of masks)if(m)m.canvas.width=m.canvas.height=1;
        masks.length=centers.length=0;
        scratch=cache=rhythm=null;
        doc.removeEventListener('visibilitychange',visibility);
        if(image&&!isPreloaded)image.onload=image.onerror=null;
    }
    cleanup.play=play;cleanup.pause=pause;
    cleanup.seek=(t,showPosition=false)=>{pause();editing=preview&&showPosition;draw(t,true);};
    cleanup.update=next=>{
        if(disposed)return;
        const before=s.rhythm;
        s=rhythmSettings(next);
        if(before?.duration!==s.rhythm?.duration||before?.chunks.some((chunk,i)=>chunk!==s.rhythm?.chunks[i]))
            rhythm=createAudioRhythm(s.rhythm);
        if(!cache)return;
        prepareCenters();
        if(playing&&!preview&&!centers.some(p=>p.power||p.endPower))pause();
        draw(time,true);
    };
    cleanup.inspect=()=>({active:!disposed,playing,frameScheduled:frame!==null,timerScheduled:timer!==null,
        surfacePixels:cache?(scratch?3:2)*cache.width*cache.height+
            masks.reduce((n,m)=>n+(m?m.canvas.width*m.canvas.height:0),0):0,hasCachedSurface:!!cache});
    doc.addEventListener('visibilitychange',visibility);
    if(isPreloaded)ready();
    else if(image&&src){
        image.onload=ready;image.onerror=()=>{if(!disposed)config.onError?.();};image.src=src;
    }else config.onError?.();
    return cleanup;
}

export function mount(canvas, ctx, config) {
    if(config?.pulseVersion===1)return mountRhythm(canvas,ctx,config);
    return mountPlannerTimedEffect(plannerUntimedMount, canvas, ctx, config);
}
