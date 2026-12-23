import { createEffectImage, mountPlannerTimedEffect, plannerEffectDuration, audioRhythmSettings, createAudioRhythm, normalizeAudioRhythm } from './effect-media.js';

export const MAX_TOTAL_SURFACE_PIXELS = 2073600;
export const SPRITE_CELL_SIZE = 128;
export const SPRITE_VARIANT_COUNT = 6;
export const SPRITE_ATLAS_PIXELS = SPRITE_CELL_SIZE * SPRITE_CELL_SIZE * SPRITE_VARIANT_COUNT;
export const MAX_ANIMATED_PIXELS = MAX_TOTAL_SURFACE_PIXELS - SPRITE_ATLAS_PIXELS;
export const MAX_ANIMATED_DIMENSION = 4096;
export const TARGET_FPS = 30;
export const MAX_ORB_COUNT = 96;

export const DEFAULTS = Object.freeze({
    startDelay: 0.5,
    duration: 3.6,
    randomness: 65,
    size: 32,
    count: 48,
    destination: Object.freeze({ x: 0.5, y: 0.5 }),
    imgSrc: ''
});

export const schema = {
    startDelay: { type: 'number', min: 0, max: 5, step: 0.1, default: DEFAULTS.startDelay, label: 'Start time (s)' },
    duration: { type: 'number', min: 1, max: 8, step: 0.1, default: DEFAULTS.duration, label: 'Duration (s)' },
    randomness: { type: 'number', min: 0, max: 100, step: 5, default: DEFAULTS.randomness, label: 'Randomness (%)' },
    size: { type: 'number', min: 12, max: 72, step: 1, default: DEFAULTS.size, label: 'Size (px)' },
    count: { type: 'number', min: 8, max: MAX_ORB_COUNT, step: 1, default: DEFAULTS.count, label: 'Amount' },
    destination: { type: 'point', default: DEFAULTS.destination, label: 'Point of destination' },
    imgSrc: { type: 'string', hidden: true, default: DEFAULTS.imgSrc }
};

const ORB_COLORS = Object.freeze([
    Object.freeze(['#fff0e8', '#ff6b4a', '#58141e']),
    Object.freeze(['#fff5b8', '#e5a823', '#5c310c']),
    Object.freeze(['#d8faff', '#38bdf8', '#0c3a58']),
    Object.freeze(['#f3d8ff', '#a855f7', '#381258']),
    Object.freeze(['#ffd8ea', '#ec4899', '#581236']),
    Object.freeze(['#d8ffd8', '#22c55e', '#0e4220'])
]);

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
    const inputDest = input.destination && typeof input.destination === 'object' ? input.destination : {};
    return {
        startDelay: clamp(safeNumber(input.startDelay, DEFAULTS.startDelay), 0, 5),
        duration: clamp(safeNumber(input.duration, DEFAULTS.duration), 1, plannerEffectDuration(input) || 8),
        randomness: clamp(safeNumber(input.randomness, DEFAULTS.randomness), 0, 100),
        size: clamp(safeNumber(input.size, DEFAULTS.size), 12, 72),
        count: Math.round(clamp(safeNumber(input.count, DEFAULTS.count), 8, MAX_ORB_COUNT)),
        destination: {
            x: clamp(safeNumber(inputDest.x ?? input.destinationX, DEFAULTS.destination.x), 0.02, 0.98),
            y: clamp(safeNumber(inputDest.y ?? input.destinationY, DEFAULTS.destination.y), 0.02, 0.98)
        },
        imgSrc: typeof input.imgSrc === 'string' ? input.imgSrc.trim() : DEFAULTS.imgSrc,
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

export function buildOrbPlan(width, height, config, seed) {
    const cfg = normalizeConfig(config);
    const random = createRandom(seed);
    const randomness = cfg.randomness / 100;
    const destX = cfg.destination.x * width;
    const destY = cfg.destination.y * height;
    const diagonal = Math.sqrt(width * width + height * height);
    const orbs = new Array(cfg.count);

    for (let index = 0; index < cfg.count; index += 1) {
        const evenAngle = (index / cfg.count) * Math.PI * 2;
        const angle = evenAngle + (random() - 0.5) * Math.PI * 1.2 * randomness;
        const startDistance = diagonal * (0.32 + (index % 5) * 0.035 + random() * 0.28 * randomness);
        const tangent = (random() - 0.5) * diagonal * 0.15 * randomness;
        const radiusVariation = 1 + (random() - 0.5) * 0.6 * randomness;
        const speedVariation = 1 + (random() - 0.5) * 0.3 * randomness;

        orbs[index] = {
            startX: destX + Math.cos(angle) * startDistance,
            startY: destY + Math.sin(angle) * startDistance,
            curveX: -Math.sin(angle) * tangent,
            curveY: Math.cos(angle) * tangent,
            radiusScale: radiusVariation,
            speed: speedVariation,
            stagger: random() * 0.15 * randomness,
            spriteIndex: index % SPRITE_VARIANT_COUNT
        };
    }
    return orbs;
}

function createSpriteAtlas() {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const atlas = document.createElement('canvas');
    atlas.width = SPRITE_CELL_SIZE * SPRITE_VARIANT_COUNT;
    atlas.height = SPRITE_CELL_SIZE;
    const atlasContext = atlas.getContext('2d', { alpha: true });
    if (!atlasContext) return null;

    const radius = SPRITE_CELL_SIZE * 0.36;
    for (let index = 0; index < SPRITE_VARIANT_COUNT; index += 1) {
        const centerX = index * SPRITE_CELL_SIZE + SPRITE_CELL_SIZE * 0.5;
        const centerY = SPRITE_CELL_SIZE * 0.5;
        const colors = ORB_COLORS[index];

        const sphere = atlasContext.createRadialGradient(
            centerX - radius * 0.34,
            centerY - radius * 0.38,
            radius * 0.08,
            centerX,
            centerY,
            radius
        );
        sphere.addColorStop(0, '#ffffff');
        sphere.addColorStop(0.18, colors[0]);
        sphere.addColorStop(0.52, colors[1]);
        sphere.addColorStop(0.86, colors[2]);
        sphere.addColorStop(1, 'rgba(5, 7, 12, 0)');

        atlasContext.fillStyle = sphere;
        atlasContext.beginPath();
        atlasContext.arc(centerX, centerY, radius, 0, Math.PI * 2);
        atlasContext.fill();

        atlasContext.fillStyle = 'rgba(255, 255, 255, 0.72)';
        atlasContext.beginPath();
        atlasContext.arc(
            centerX - radius * 0.34,
            centerY - radius * 0.38,
            radius * 0.12,
            0,
            Math.PI * 2
        );
        atlasContext.fill();
    }
    return atlas;
}

function easeOutCubic(value) {
    const inverse = 1 - value;
    return 1 - inverse * inverse * inverse;
}

function smoothstep(value) {
    return value * value * (3 - 2 * value);
}

function plannerUntimedMount(canvas, ctx, config) {
    let active = true;
    let cleaned = false;
    let cfg = normalizeConfig(config);
    let atlas = null;
    let image = null;
    let imageToken = 0;
    let cachedSurface = null;
    let loadedSource = '';
    let pendingSource = '';
    let orbs = [];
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

    function prepareSurface() {
        const currentWidth = Math.max(0, Number(canvas.width) || 0);
        const currentHeight = Math.max(0, Number(canvas.height) || 0);
        const hasIntentionalSize = currentWidth > 320 && currentHeight > 180;
        const size = calculateCappedSize(
            hasIntentionalSize ? currentWidth : 1920,
            hasIntentionalSize ? currentHeight : 1080
        );
        canvas.width = size.width;
        canvas.height = size.height;
        atlas = createSpriteAtlas();
        clearCanvas();
        notifyResize();
    }

    function renderFrame(progress) {
        clearCanvas();

        if (cachedSurface) {
            ctx.save();
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
            ctx.drawImage(cachedSurface, 0, 0);
            ctx.restore();
        }

        if (!atlas || orbs.length === 0) return;

        const destX = cfg.destination.x * canvas.width;
        const destY = cfg.destination.y * canvas.height;
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';

        for (let index = 0; index < orbs.length; index += 1) {
            const orb = orbs[index];
            const available = 1 - orb.stagger;
            const localProgress = clamp(((progress - orb.stagger) / available) * orb.speed, 0, 1);
            const motion = easeOutCubic(localProgress);
            const curve = Math.sin(localProgress * Math.PI);

            // Opacity increases gradually from 0% at origin to 100% when gathering at destination
            const alpha = smoothstep(localProgress);
            if (alpha <= 0) continue;

            const scalePulse = 0.65 + Math.sin(Math.min(1, localProgress) * Math.PI) * 0.45;
            const drawSize = cfg.size * orb.radiusScale * scalePulse;
            const x = orb.startX + (destX - orb.startX) * motion + orb.curveX * curve;
            const y = orb.startY + (destY - orb.startY) * motion + orb.curveY * curve;

            ctx.globalAlpha = alpha;
            ctx.drawImage(
                atlas,
                orb.spriteIndex * SPRITE_CELL_SIZE,
                0,
                SPRITE_CELL_SIZE,
                SPRITE_CELL_SIZE,
                x - drawSize * 0.5,
                y - drawSize * 0.5,
                drawSize,
                drawSize
            );
        }

        ctx.restore();
    }

    function scheduleFrame() {
        if (!active || frameId !== null || isHidden()) return;
        frameId = requestAnimationFrame(tick);
    }

    function tick(timestamp) {
        frameId = null;
        if (!active || isHidden()) return;
        if (!startTimestamp) startTimestamp = timestamp;

        const elapsed = Math.max(0, timestamp - startTimestamp);
        const progress = clamp(elapsed / (cfg.duration * 1000), 0, 1);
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
        const seed = Math.floor(Math.random() * 4294967295) || 1;
        orbs = buildOrbPlan(canvas.width, canvas.height, cfg, seed);
        renderFrame(reducedMotion ? 1.0 : 0.0);
        if (!atlas) {
            animationCompleted = true;
            return;
        }
        if (!reducedMotion) armDelay(cfg.startDelay * 1000);
    }

    function rasterizeLoadedImage(loadedImage, token) {
        if (!active || token !== imageToken) return;
        const sourceWidth = loadedImage.naturalWidth || loadedImage.width;
        const sourceHeight = loadedImage.naturalHeight || loadedImage.height;
        if (!sourceWidth || !sourceHeight) {
            cachedSurface = null;
            prepareSurface();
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
            prepareSurface();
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
        atlas = createSpriteAtlas();
        clearCanvas();
        notifyResize();
        startCycle();
    }

    function loadConfiguredImage() {
        cancelScheduledWork();
        releasePendingImage();
        cachedSurface = null;
        loadedSource = '';
        pendingSource = '';
        prepareSurface();

        if (!cfg.imgSrc || typeof Image !== 'function') {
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
            prepareSurface();
            startCycle();
        };
        image.src = cfg.imgSrc;
    }

    function restart(nextConfig) {
        if (!active) return;
        const previousSource = cfg.imgSrc;
        cfg = normalizeConfig({ ...cfg, ...(nextConfig || {}) });
        if (image && cfg.imgSrc === pendingSource) return;
        if (cfg.imgSrc !== previousSource || cfg.imgSrc !== loadedSource) {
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
        orbs = [];
        atlas = null;
        cachedSurface = null;
        clearCanvas();
    }

    cleanup.restart = restart;
    return cleanup;
}


// Particles & Energy. The unversioned renderer above remains the playback
// path for saved Focus Formation effects.
export const ENERGY_STYLES=Object.freeze({
    gather:{label:'Gather',kind:'orb',tint:'#79e7ff',accent:'#b497ff',count:76,size:30},
    scatter:{label:'Scatter',kind:'spark',tint:'#ffba61',accent:'#ff659c',count:88,size:36},
    orbit:{label:'Orbit',kind:'diamond',tint:'#74ffe0',accent:'#62acff',count:56,size:32},
    vortex:{label:'Vortex',kind:'orb',tint:'#d08dff',accent:'#678aff',count:96,size:32},
    floating:{label:'Floating',kind:'bubble',tint:'#7fdbff',accent:'#a6ffe1',count:36,size:46},
    shape:{label:'Shape Formation',kind:'star',tint:'#ff769d',accent:'#ffce83',count:88,size:27}
});
const energyNum=(v,a,b,d)=>Number.isFinite(v)?clamp(v,a,b):d;
const energyColor=(c,d)=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)?c:d;
const TAU=Math.PI*2,CELL=96,VARIANTS=8;
function energyMask(rows){
    if(!Array.isArray(rows)||!rows.length||rows.length>160)return [];
    const w=rows[0]?.length;
    if(!w||w>160)return [];
    for(const row of rows)if(typeof row!=='string'||row.length!==w||!/^[01]+$/.test(row))return [];
    return rows;
}
export const MAX_ENERGY_SOURCES=5;
function checkedOutline(path){
    if(!Array.isArray(path)||path.length<2||path.length>240)return [];
    for(const p of path){
        if(!Array.isArray(p)||p.length!==2||!Number.isFinite(p[0])||!Number.isFinite(p[1])||
            Math.abs(p[0])>1||Math.abs(p[1])>1)return [];
    }
    return path;
}

export function energySource(input={}){
    const preset=typeof input.preset==='string'&&Object.hasOwn(ENERGY_STYLES,input.preset)?input.preset:'gather';
    const style=ENERGY_STYLES[preset];
    const x=energyNum(input.x,0,1,.5),y=energyNum(input.y,0,1,.5);
    return {preset,x,y,endX:energyNum(input.endX,0,1,x),endY:energyNum(input.endY,0,1,y),
        kind:['orb','star','diamond','spark','bubble','custom'].includes(input.kind)?input.kind:style.kind,
        shape:['heart','circle','star','butterfly','infinity','draw','image'].includes(input.shape)?input.shape:'heart',
        outline:checkedOutline(input.outline),
        holdSeconds:energyNum(input.holdSeconds,0,86400,null),holdToEnd:input.holdToEnd===true,
        trail:energyNum(input.trail,0,100,0),twinkle:energyNum(input.twinkle,0,100,20),
        gravity:energyNum(input.gravity,-100,100,0),wind:energyNum(input.wind,-100,100,0),
        acceleration:energyNum(input.acceleration,-100,100,0),turbulence:energyNum(input.turbulence,0,100,0),
        palette:['single','rainbow'].includes(input.palette)?input.palette:'blend',
        tint:energyColor(input.tint,style.tint),accent:energyColor(input.accent,style.accent),
        glow:energyNum(input.glow,0,100,70),power:energyNum(input.power,0,100,80),
        size:energyNum(input.size,5,100,style.size),spread:energyNum(input.spread,5,100,60),
        count:Math.round(energyNum(input.count,8,MAX_ORB_COUNT,style.count)),
        mask:energyMask(input.mask),reverse:input.reverse===true};
}
export function energySettings(input={}){
    const rhythm=input.syncAudio===true?normalizeAudioRhythm(input.rhythm):null;
    const extraSources=Array.isArray(input.extraSources)?input.extraSources.slice(0,MAX_ENERGY_SOURCES-1)
        .filter(p=>p&&typeof p==='object'&&!Array.isArray(p)).map(energySource):[];
    const duration=energyNum(input.duration,.5,86400,6);
    const primary=energySource(input);
    for(const source of [primary,...extraSources]){
        if(source.holdSeconds!==null)source.holdSeconds=Math.min(duration*.9,source.holdSeconds);
    }
    return {energyVersion:1,...primary,extraSources,
        continuous:input.continuous!==false,bursts:input.bursts===true,
        startDelay:energyNum(input.startDelay,0,86400,0),duration,
        repeats:Math.round(energyNum(input.repeats,1,20,1)),
        ...audioRhythmSettings(input),syncAudio:!!rhythm,audioTrack:Number.isSafeInteger(input.audioTrack)?clamp(input.audioTrack,-1024,1024):0,
        sensitivity:energyNum(input.sensitivity,25,200,100),...(rhythm?{rhythm}:{})};
}

function heldShape(source){return source.preset==='shape'&&source.holdToEnd;}
export function energySources(s){
    const sources=[s,...s.extraSources];
    const requested=sources.reduce((sum,p)=>sum+p.count,0);
    // Allocate an emitter's share once per edit, keeping enough points for
    // small outlines. Bursts use a separate allowance of at most 24 sparks.
    let remaining=MAX_ORB_COUNT,weight=requested;
    return sources.map((p,index)=>{
        const count=requested<=MAX_ORB_COUNT?p.count:
            clamp(Math.round(remaining*p.count/weight),8,remaining-8*(sources.length-index-1));
        weight-=p.count;remaining-=count;
        return {...p,count,seedIndex:index,responseMode:s.responseMode,sensitivity:s.sensitivity,duration:s.duration,
            burstCount:s.bursts?Math.floor(24/sources.length):0};
    });
}
export function energyLength(s){return s.startDelay+s.duration*(s.continuous?1:s.repeats);}
function easeEnergy(t){t=clamp(t,0,1);return t*t*(3-2*t);}
export function energyCenter(s,progress,out={}){
    const t=easeEnergy(s.reverse?1-progress:progress);
    out.x=s.x+(s.endX-s.x)*t;out.y=s.y+(s.endY-s.y)*t;
    return out;
}

function energySprite(g,s,index,picture){
    const fraction=index/(VARIANTS-1);
    let color=s.tint;
    if(s.palette==='rainbow')color='hsl('+index*360/VARIANTS+',93%,70%)';
    if(s.palette==='blend'){
        const rgb=[1,3,5].map(i=>Math.round(parseInt(s.tint.slice(i,i+2),16)*(1-fraction)+parseInt(s.accent.slice(i,i+2),16)*fraction));
        color='rgb('+rgb.join(',')+')';
    }
    // Keep the hue through the fade. Transparent black creates gray
    // fringes on light photographs.
    const clear=color[0]==='#'?color+'00':color.replace('(', 'a(').replace(')',',0)');
    g.save();g.translate((index+.5)*CELL,CELL/2);
    if(s.glow){
        const halo=g.createRadialGradient(0,0,0,0,0,47);
        halo.addColorStop(0,color);halo.addColorStop(1,clear);
        g.fillStyle=halo;g.globalAlpha=s.glow*.008;g.fillRect(-47,-47,94,94);g.globalAlpha=1;
    }
    g.fillStyle=color;g.strokeStyle=color;g.lineWidth=3;g.beginPath();
    if(s.kind==='custom'&&picture){
        const w=picture.naturalWidth||picture.width,h=picture.naturalHeight||picture.height,k=62/Math.max(w,h);
        g.drawImage(picture,-w*k/2,-h*k/2,w*k,h*k);
    }else if(s.kind==='bubble'){
        g.arc(0,0,27,0,TAU);g.stroke();g.globalAlpha=.16;g.fill();g.globalAlpha=.96;
        g.beginPath();g.arc(0,0,21,3.72,4.55);g.lineWidth=5;g.strokeStyle='white';g.stroke();
    }else if(s.kind==='orb'){
        const ball=g.createRadialGradient(-4,-4,1,0,0,21);
        ball.addColorStop(0,'white');ball.addColorStop(.6,color);ball.addColorStop(1,clear);
        g.fillStyle=ball;g.fillRect(-22,-22,44,44);
    }else{
        const n=s.kind==='star'?10:s.kind==='spark'?8:4;
        for(let i=0;i<n;i++){
            const a=i*TAU/n-Math.PI/2;
            const r=i%2?(n===10?15:n===8?5:21):34;
            g.lineTo(Math.cos(a)*r,Math.sin(a)*r);
        }
        g.closePath();g.fill();
        g.scale(.48,.48);g.fillStyle='#fff';g.globalAlpha=.75;
        g.beginPath();g.moveTo(0,-29);g.lineTo(10,0);g.lineTo(0,29);g.lineTo(-10,0);g.fill();
    }
    g.restore();
}
function shapePoint(name,t){
    const a=t*TAU,c=Math.cos(a),u=Math.sin(a);
    if(name==='heart')return [u**3,-(13*c-5*Math.cos(2*a)-2*Math.cos(3*a)-Math.cos(4*a)+2.4)/16];
    if(name==='infinity')return [u,1.1*u*c];
    if(name==='butterfly'){
        const r=.63-.37*Math.cos(4*a);
        return [u*r*1.15,c*r];
    }
    if(name==='star'){
        const pos=t*10,i=Math.floor(pos),f=pos-i;
        const vertex=j=>(j/10-.25)*TAU;
        const v=(i%2?.45:1)*(1-f),w=(i%2?1:.45)*f;
        return [v*Math.cos(vertex(i))+w*Math.cos(vertex(i+1)),v*Math.sin(vertex(i))+w*Math.sin(vertex(i+1))];
    }
    return [u,-c];
}
function energySeeds(s){
    const random=createRandom(98134+7919*(s.seedIndex||0)),seeds=[];
    // Equal-distance outline sampling avoids clumps at the heart's cusp.
    let outline=null,total=0,j=1;
    const custom=s.shape==='draw'||s.shape==='image';
    if(s.preset==='shape'&&!custom){
        outline=[];
        for(let k=0;k<=400;k++){
            const [x,y]=shapePoint(s.shape,k/400);
            if(k)total+=Math.hypot(x-outline[k-1].x,y-outline[k-1].y);
            outline.push({x,y,total});
        }
    }
    for(let i=0;i<s.count;i++){
        const t=i/s.count;
        let tx=0,ty=0;
        if(custom&&s.outline.length){
            const p=s.outline[Math.round(i*(s.outline.length-1)/(s.count-1))];
            tx=p[0];ty=p[1];
        }else if(outline){
            while(j<400&&outline[j].total<t*total)j++;
            const a=outline[j-1],b=outline[j],f=(t*total-a.total)/(b.total-a.total||1);
            tx=a.x+(b.x-a.x)*f;ty=a.y+(b.y-a.y)*f;
        }
        seeds.push({tx,ty,a:t*TAU,v:random(),u:random(),z:random(),spin:random()*TAU,
            cell:Math.floor(random()*VARIANTS)});
    }
    return seeds;
}

function buildField(doc,s,picture,old){
    const sameArt=old&&['kind','palette','tint','accent','glow'].every(k=>old.style[k]===s[k]);
    const atlas=old?.atlas||doc.createElement('canvas');
    if(!sameArt){
        atlas.width=CELL*VARIANTS;atlas.height=CELL;
        const g=atlas.getContext('2d');
        for(let i=0;i<VARIANTS;i++)energySprite(g,s,i,picture);
    }
    const seeds=old&&old.style.count===s.count&&old.style.shape===s.shape&&old.style.preset===s.preset&&
        old.style.outline===s.outline?
        old.seeds:energySeeds(s);
    if(old&&s.mask===old.style.mask)return {...old,style:s,seeds};
    const mask=s.mask.length?old?.mask||doc.createElement('canvas'):null;
    const cells=[];
    let span=1;
    if(mask){
        const w=mask.width=s.mask[0].length,h=mask.height=s.mask.length;
        const g=mask.getContext('2d'),pixels=g.createImageData(w,h);
        let x0=w,y0=h,x1=0,y1=0;
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
            if(s.mask[y][x]!=='1')continue;
            const index=y*w+x;cells.push(index);pixels.data[index*4+3]=255;
            x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);
        }
        g.putImageData(pixels,0,0);
        span=clamp(Math.min(x1-x0+1,y1-y0+1)/Math.min(w,h),.04,1);
    }else if(old?.mask)old.mask.width=old.mask.height=1;
    return {atlas,seeds,mask,span,cells,style:s};
}

// Hold time is part of the cycle. Leave a small window for the approach
// and departure. With no explicit hold, preserve the original stagger.
export function formationAmount(s,t,scatter){
    if(heldShape(s))return easeEnergy((t-scatter*.09)/.32);
    if(s.holdSeconds===null)return easeEnergy((t-scatter*.09)/.32)*(1-easeEnergy((t-.68-scatter*.08)/.24));
    const edge=(1-Math.min(.9,s.holdSeconds/s.duration))*.5;
    return easeEnergy(Math.min(t,1-t)/edge);
}

function renderEnergy(g,field,w,h,progress,sound,center,seconds,echo){
    const s=field.style;
    if(!s.power||field.mask&&!field.cells.length)return;
    if(s.preset==='shape'&&(s.shape==='draw'||s.shape==='image')&&!s.outline.length)return;
    const min=Math.min(w,h),hold=heldShape(s);
    const direction=s.reverse&&!hold?1-progress:progress;
    const t=direction+(s.preset==='shape'?0:s.acceleration*.009*direction*(direction-1));
    const angle=t*TAU;
    const cx=center.x*w,cy=center.y*h;
    const radius=min*(.04+s.spread*.0056)*field.span;
    const drift=s.preset==='floating'||s.preset==='orbit';
    const fade=drift?1:easeEnergy(t/.09)*(hold?1:easeEnergy((1-t)/.09));
    const level=sound?clamp((sound.level*.72+sound.beat*Math.max(0,1-sound.age/.28)*.55)*s.sensitivity*.01,0,1):0;
    const response=sound?Math.min(1,Math.max(hold&&t>=.41? .72:0,Math.sqrt(level)+sound.quiet*.4)):1;
    const diameter=min*(.011+s.size*.00134)*(sound? .78+.64*level:1);
    const power=s.power*.01*fade*response*(echo?(.35/echo)*s.trail*.01:1);
    if(power<=.001&&!(s.burstCount&&sound?.beat&&!echo))return;
    g.save();
    if(!echo&&s.preset==='orbit'&&s.glow>0){
        g.lineWidth=Math.max(1,min*.003);
        g.globalAlpha=power*s.glow*.004;
        for(let i=0;i<2;i++){
            g.strokeStyle=s.palette==='blend'&&i?s.accent:s.tint;
            g.beginPath();
            const r=radius*(i?1:.75)*(1+level*.06);
            g.ellipse(cx,cy,r,r*.42,i? .48:-.36,0,TAU);
            g.stroke();
        }
    }
    for(const p of field.seeds){
        let a=p.a,x=0,y=0,alpha=1,depth=1,free=1;
        const k=easeEnergy((t-p.u*.16)/(.78+p.z*.05));
        switch(s.preset){
            case 'gather':
            case 'scatter':{
                const f=s.preset==='gather'?1-k:k;
                const r=radius*(.027+f*(.55+1.2*p.v));
                a+=(p.u-.5)*1.65*Math.sin(Math.PI*k);
                x=r*Math.cos(a);y=r*Math.sin(a);
                alpha=.32+.68*Math.min(1,f*8);free=f;
                break;
            }
            case 'orbit':{
                a+=angle*(p.u<.55?1:2);
                const r=radius*((p.u<.55? .75:1)+.1*(p.z-.5));
                const tilt=p.u<.55?-.36:.48;
                const dx=Math.cos(a)*r,dy=Math.sin(a)*r*.42;
                x=dx*Math.cos(tilt)-dy*Math.sin(tilt);y=dx*Math.sin(tilt)+dy*Math.cos(tilt);
                depth=.82+.3*Math.sin(a);alpha=.73+.27*Math.sin(a);
                break;
            }
            case 'vortex':{
                const spiral=(p.v+1-t)%1,r=radius*(.035+spiral);
                a=p.cell%3*TAU/3+spiral*5.3-angle*2+p.u*.26;
                x=r*Math.cos(a);y=r*Math.sin(a)*.84;
                alpha=Math.sin(Math.PI*spiral)**.5;
                break;
            }
            case 'floating':{
                const path=angle+p.spin;
                if(field.mask){
                    const cell=field.cells[Math.floor(p.v*field.cells.length)];
                    x=((cell%field.mask.width+.5)/field.mask.width)*w-cx;
                    y=((Math.floor(cell/field.mask.width)+.5)/field.mask.height)*h-cy;
                }else{
                    x=(p.v-.5)*w*s.spread/60;y=(p.u-.5)*h*s.spread/60;
                }
                x+=radius*.12*Math.sin(path);y+=radius*.18*Math.cos(path);
                alpha=.65+.35*Math.sin(path*2);break;
            }
            case 'shape':{
                const joined=formationAmount(s,t,p.z);
                free=1-joined;
                const r=radius*(.5+1.15*p.v)*(1-joined)**(1+s.acceleration*.006);
                a+=Math.sin(angle)*.75;
                x=radius*p.tx*joined+r*Math.cos(a);y=radius*p.ty*joined+r*Math.sin(a);
                break;
            }
        }
        // Evaluate motion from time so a seek, replay or exported frame
        // follows the same path. Ease forces out as the outline locks in.
        if(s.gravity||s.wind||s.turbulence){
            const phase=angle+p.spin,life=drift? .5-.5*Math.cos(phase):t;
            const force=radius*free*.01;
            const driftX=s.wind*life*(.55+.45*p.v);
            x+=force*(driftX+s.turbulence*.21*Math.sin(3*phase+p.z*TAU));
            y+=force*(s.gravity*life*life+s.turbulence*.17*Math.cos(4*phase+p.u*TAU));
        }
        const shimmer=s.twinkle*.008;
        const wave=p.spin+angle*3+(s.twinkle>20?seconds*(1+4*p.z):0);
        const twinkle=1-shimmer+shimmer*Math.cos(wave);
        const shine=Math.max(.15,twinkle);
        const d=diameter*(.58+.78*p.z)*depth*shine*(1-echo*.17);
        const beatScale=1+level*.06;
        x=cx+x*beatScale;y=cy+y*beatScale;
        if(x+d<0||x-d>w||y+d<0||y-d>h)continue;
        g.globalAlpha=clamp(power*alpha*shine*1.24,0,1);
        g.drawImage(field.atlas,p.cell*CELL,0,CELL,CELL,x-d/2,y-d/2,d,d);
    }
    if(!echo&&s.burstCount&&sound&&sound.age<.55&&sound.beat*s.sensitivity*.01>=(s.responseMode==='speech'? .38:.65)){
        const age=sound.age/.55,expansion=1-(1-age)**2;
        g.globalAlpha=s.power*.01*(1-age)**1.5;
        for(let i=0;i<s.burstCount;i++){
            const p=field.seeds[i%field.seeds.length];
            const a=TAU*i/s.burstCount+.14*p.v;
            const r=(.05+expansion*(.6+.7*p.u))*radius;
            const d=diameter*(1.35-age)*(.75+p.z*.6);
            g.drawImage(field.atlas,p.cell*CELL,0,CELL,CELL,cx+r*Math.cos(a)-d/2,
                cy+r*Math.sin(a)+radius*.35*age*age-d/2,d,d);
        }
    }
    g.restore();
}
export function energyThumbnail(canvas,preset){
    const g=canvas.getContext('2d'),style=ENERGY_STYLES[preset];
    const w=canvas.width,h=canvas.height;
    g.save();g.translate(w/2,h/2);g.scale(w/234,h/96);
    const bg=g.createRadialGradient(0,0,4,0,0,114);
    bg.addColorStop(0,style.tint+'33');bg.addColorStop(1,'#081326');
    g.fillStyle='#081326';g.fillRect(-117,-48,234,96);g.fillStyle=bg;g.fillRect(-117,-48,234,96);
    function dot(x,y,r,c,ring=false){
        g.beginPath();g.arc(x,y,r,0,TAU);g.strokeStyle=g.fillStyle=c;
        if(ring){g.lineWidth=2.8;g.stroke();dot(x-r*.36,y-r*.45,r*.15,'#ffffff');}
        else g.fill();
    }
    if(preset==='gather'||preset==='scatter'){
        const inward=preset==='gather';
        for(let i=0;i<12;i++){
            const a=i*TAU/12;
            for(let j=0;j<4;j++){
                const r=(inward?1-j/4:.22+j/4)*(i%2? .78:1);
                const x=85*r*Math.cos(a),y=39*r*Math.sin(a);
                g.globalAlpha=(j+1)/4;dot(x,y,1.6+j*.98,i%2?style.accent:style.tint);
            }
        }
        if(inward)dot(0,0,9,'#edffff');
    }else if(preset==='orbit'){
        for(let i=0;i<2;i++){
            const a=i? .32:-.32;
            g.beginPath();g.ellipse(0,0,73,23,a,0,TAU);g.lineWidth=2;
            g.strokeStyle=i?style.accent:style.tint;g.stroke();
            for(let j=0;j<4;j++){
                const x=73*Math.cos(i+j*TAU/4),y=23*Math.sin(i+j*TAU/4);
                dot(x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a),4.8,'#e5fff9');
            }
        }
        dot(0,0,9,style.tint);
    }else if(preset==='floating'){
        for(const [x,y,r] of [[-70,-8,12],[-35,18,17],[-10,-22,8],[20,3,22],[59,-19,13],[80,22,6]])
            dot(x,y,r,y<0?style.tint:style.accent,true);
    }else if(preset==='vortex'){
        for(let j=0;j<3;j++)for(let i=0;i<24;i++){
            const r=i/24,a=j*TAU/3+5*r;
            dot(Math.cos(a)*r*74,Math.sin(a)*r*43,2+r*2,j%2?style.accent:style.tint);
        }
    }else{
        for(let i=0;i<32;i++){
            const [x,y]=shapePoint('heart',i/32);
            dot(x*48,y*41,3+i%2,i%3?style.tint:style.accent);
        }
    }
    g.restore();
}

function mountEnergy(canvas,ctx,config){
    const doc=canvas.ownerDocument||document,preview=config.energyPreview===true;
    const clock=preview?null:config.playbackClock;
    const calm=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const sample={},center={},pending=[],fields=[];
    let s=energySettings(config),rhythm=createAudioRhythm(s.rhythm),hold=false;
    let cache=null,picture=null,layer=null,disposed=false,playing=false,editing=preview;
    let frame=null,timer=null,time=0,last=-Infinity,epoch=0,hiddenAt=null;
    function releaseField(field){
        field.atlas.width=field.atlas.height=1;
        if(field.mask)field.mask.width=field.mask.height=1;
    }
    function prepare(){
        const sources=energySources(s);
        hold=sources.some(heldShape);
        while(fields.length>sources.length)releaseField(fields.pop());
        sources.forEach((source,i)=>{fields[i]=buildField(doc,source,picture,fields[i]);});
        if(fields.some(f=>f.mask)&&!layer){
            layer=doc.createElement('canvas');layer.width=cache.width;layer.height=cache.height;
        }
    }
    function paintSource(field,w,h,elapsed,sound){
        const source=field.style,locked=heldShape(source);
        if(!editing&&!locked&&!s.continuous&&time>=energyLength(s))return;
        const g=field.mask?layer.getContext('2d'):ctx;
        if(field.mask)g.clearRect(0,0,w,h);
        // Re-evaluate a few earlier points on the path instead of retaining
        // old frames. A seek or replay cannot leave a stale trail behind.
        const echoes=source.trail&&!editing&&!calm?3:0;
        for(let echo=echoes;echo>=0;echo--){
            const seconds=elapsed-echo*source.trail*.0013;
            if(seconds<0&&!editing)continue;
            const cycle=Math.max(0,seconds)/s.duration;
            const travel=editing||locked?clamp(cycle,0,1):1-Math.abs(1-cycle%2);
            energyCenter(source,travel,center);
            const phase=editing||calm? .52:locked?Math.min(1,cycle):cycle%1;
            renderEnergy(g,field,w,h,phase,sound,center,seconds,echo);
        }
        if(field.mask){
            g.save();g.globalCompositeOperation='destination-in';
            g.drawImage(field.mask,0,0,w,h);g.restore();ctx.drawImage(layer,0,0);
        }
    }
    function draw(t){
        if(disposed||!cache)return;
        time=Math.max(0,t);
        const w=cache.width,h=cache.height;
        const elapsed=time-s.startDelay;
        let sound=null;
        if(rhythm&&!editing){
            let position=time,loop=false;
            if(clock?.getAudioTime){
                position=clock.getAudioTime(s.audioTrack,rhythm.duration);
                loop=clock.isAudioLooping?.(s.audioTrack);
            }else if(preview&&config.previewLoop?.()){
                loop=true;
                if(playing&&Number.isFinite(config.previewPosition?.()))position=config.previewPosition();
            }
            if(position!==null)sound=rhythm.sample(position,sample,s,0,loop);
        }
        ctx.save();
        try{
            ctx.clearRect(0,0,canvas.width,canvas.height);
            ctx.scale(canvas.width/w,canvas.height/h);ctx.drawImage(cache,0,0);
            if(!(preview&&config.isPainting?.())&&(editing||elapsed>=0)){
                for(const field of fields)paintSource(field,w,h,elapsed,sound);
            }
        }finally{ctx.restore();}
        config.onEnergyTime?.(time,playing,sound?.level||0);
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
        const end=(s.continuous||hold)&&!preview?clock?.getDuration?.(true)||Infinity:energyLength(s);
        if(t<s.startDelay&&t<end){
            time=t;config.onEnergyTime?.(t,true,0);
            timer=setTimeout(wake,Math.max(1,Math.min(100,(s.startDelay-t)*1000)));return;
        }
        if(t>=end)playing=false;
        draw(Math.min(t,end));schedule();
    }
    function pause(){
        cancel();playing=false;
        if(!disposed)config.onEnergyTime?.(time,false);
    }
    function play(offset=0){
        if(!cache||disposed)return;
        cancel();last=-Infinity;editing=false;
        const delay=preview||clock?0:energyNum(config.playbackStartDelayMs,0,60000,0);
        playing=!calm&&(preview||fields.some(f=>f.style.power>0));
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
    function ready(image){
        if(disposed||cache)return;
        const size=calculateCappedSize(image?.naturalWidth||image?.width||960,image?.naturalHeight||image?.height||540);
        // Two large surfaces and at most one shared mask layer. Reserve
        // space for five small atlases and masks even when adding on the fly.
        const budget=preview||s.extraSources.length?520000:s.mask.length?640000:960000;
        const scale=Math.min(1,Math.sqrt(budget/(size.width*size.height)));
        cache=doc.createElement('canvas');
        canvas.width=cache.width=Math.max(1,Math.floor(size.width*scale));
        canvas.height=cache.height=Math.max(1,Math.floor(size.height*scale));
        if(image)cache.getContext('2d').drawImage(image,0,0,cache.width,cache.height);
        prepare();config.onResize?.(canvas);
        if(preview)draw(s.startDelay);else play();
        config.onTransparentFrame?.();config.onReady?.(image);
    }
    function acquire(src,done){
        if(!src){done(null);return;}
        const {image,isPreloaded}=createEffectImage(config,src);
        if(isPreloaded){done(image);return;}
        if(!image){done(null);return;}
        pending.push(image);
        image.decoding='async';
        const finish=result=>{
            image.onload=image.onerror=null;
            if(!disposed)done(result);
        };
        image.onload=()=>finish(image);image.onerror=()=>finish(null);image.src=src;
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;playing=false;cancel();
        for(const img of pending)img.onload=img.onerror=null;
        pending.length=0;
        for(const c of [cache,layer])if(c)c.width=c.height=1;
        fields.forEach(releaseField);fields.length=0;
        cache=layer=picture=rhythm=null;
        doc.removeEventListener('visibilitychange',visibility);
    }
    cleanup.play=play;cleanup.pause=pause;
    cleanup.seek=(t,showPosition=false)=>{pause();editing=preview&&showPosition;draw(t);};
    cleanup.update=next=>{
        if(disposed)return;
        const before=s.rhythm;
        s=energySettings(next);
        if(before?.duration!==s.rhythm?.duration||before?.chunks.some((chunk,i)=>chunk!==s.rhythm?.chunks[i]))
            rhythm=createAudioRhythm(s.rhythm);
        if(!cache)return;
        prepare();draw(time);
    };
    cleanup.inspect=()=>({active:!disposed,playing,frameScheduled:frame!==null,timerScheduled:timer!==null,
        count:fields.reduce((n,f)=>n+f.seeds.length,0),sources:fields.length,
        surfacePixels:cache?(layer?3:2)*cache.width*cache.height+
            fields.reduce((n,f)=>n+CELL*CELL*VARIANTS+(f.mask?f.mask.width*f.mask.height:0),0):0});
    doc.addEventListener('visibilitychange',visibility);
    const source=config.imgSrc||config.layerImageSrc;
    acquire(source,image=>{
        if(source&&!image){config.onError?.(false);return;}
        if(s.kind!=='custom'&&!s.extraSources.some(p=>p.kind==='custom')){ready(image);return;}
        acquire(config.imgSrc2,custom=>{
            picture=custom;
            if(!custom)config.onError?.(true);
            ready(image);
        });
    });
    return cleanup;
}

export function mount(canvas, ctx, config) {
    if(config?.energyVersion===1)return mountEnergy(canvas,ctx,config);
    return mountPlannerTimedEffect(plannerUntimedMount, canvas, ctx, config);
}
