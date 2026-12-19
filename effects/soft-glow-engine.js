import { createEffectImage, mountPlannerTimedEffect, plannerEffectDuration } from './effect-media.js';

export const MAX_ANIMATED_PIXELS = 2073600;
export const MAX_DIMENSION = 2048;
export const TARGET_FRAME_MS = 1000 / 30;
export const DEFAULTS = Object.freeze({ strength: 45, pulseSpeed: 12 });

function bounded(value, fallback, min, max) {
    const number = value === null || value === '' || typeof value === 'boolean' ? NaN : Number(value);
    return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
}

export function normalizeConfig(input = {}) {
    const source = input && typeof input === 'object' ? input : {};
    return {
        ...source,
        imgSrc: typeof source.imgSrc === 'string' ? source.imgSrc : '',
        strength: bounded(source.strength, DEFAULTS.strength, 0, 100),
        pulseSpeed: bounded(source.pulseSpeed, DEFAULTS.pulseSpeed, 0, 24),
        playbackStartDelayMs: bounded(source.playbackStartDelayMs, 0, 0, 60000)
    };
}

export function calculateCanvasSize(width, height) {
    const w = bounded(width, 1, 1, Number.MAX_SAFE_INTEGER);
    const h = bounded(height, 1, 1, Number.MAX_SAFE_INTEGER);
    const scale = Math.min(1, Math.sqrt(MAX_ANIMATED_PIXELS / w / h), MAX_DIMENSION / w, MAX_DIMENSION / h);
    return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)) };
}

function plannerUntimedMount(canvas, ctx, config = {}) {
    let cfg = normalizeConfig(config);
    let active = true, ready = false, dirty = false, delayed = false, canvasVisible = true;
    let frame = null, delayTimer = null, lastPaint = -Infinity, lastTick = null, phase = 0;
    let base = null, glow = null, image = null;
    const owner = canvas.ownerDocument || document;
    const motion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

    function animated() { return cfg.strength > 0 && cfg.pulseSpeed > 0 && !motion?.matches; }
    function cancelFrame() {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        lastTick = null;
    }
    function schedule() {
        if (active && ready && !delayed && !owner.hidden && canvasVisible && frame === null) frame = requestAnimationFrame(tick);
    }

    // Two bounded static caches, plus one animated output canvas. The source
    // image is scaled once; the soft shadow is also rasterized only on rebuild.
    function rebuild() {
        const size = calculateCanvasSize(canvas.width, canvas.height);
        canvas.width = size.width;
        canvas.height = size.height;
        if (!base) { base = owner.createElement('canvas'); glow = owner.createElement('canvas'); }
        base.width = glow.width = size.width;
        base.height = glow.height = size.height;
        const inset = Math.min(size.width, size.height) * 0.10;
        const iw = image.naturalWidth || image.width;
        const ih = image.naturalHeight || image.height;
        const scale = Math.min((size.width - inset * 2) / iw, (size.height - inset * 2) / ih);
        const w = iw * scale, h = ih * scale;
        base.getContext('2d').drawImage(image, (size.width - w) / 2, (size.height - h) / 2, w, h);
        const glowContext = glow.getContext('2d');
        glowContext.shadowColor = 'rgba(255, 239, 207, 0.95)';
        glowContext.shadowBlur = inset * 0.65;
        glowContext.drawImage(base, 0, 0);
        if (typeof cfg.onResize === 'function') cfg.onResize(canvas);
    }

    function paint() {
        if (!active || !ready || owner.hidden) return;
        if (canvas.width !== base.width || canvas.height !== base.height) rebuild();
        const opacity = cfg.strength / 100 * (animated() ? 0.55 + 0.45 * (1 - Math.cos(phase)) / 2 : 0.75);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.filter = 'none';
        ctx.shadowBlur = 0;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (opacity > 0) { ctx.globalAlpha = opacity; ctx.drawImage(glow, 0, 0); }
        ctx.globalAlpha = 1;
        ctx.drawImage(base, 0, 0);
        ctx.restore();
        dirty = false;
    }

    function tick(timestamp) {
        frame = null;
        if (!active || !ready || owner.hidden || !canvasVisible || delayed) return;
        if (lastTick !== null && animated()) phase = (phase + Math.min(100, Math.max(0, timestamp - lastTick)) * cfg.pulseSpeed * Math.PI * 2 / 60000) % (Math.PI * 2);
        lastTick = timestamp;
        if (timestamp - lastPaint >= TARGET_FRAME_MS) { paint(); lastPaint = timestamp; }
        if (animated() || dirty) schedule();
    }

    function refresh() {
        if (!active) return;
        dirty = true;
        if (owner.hidden || !canvasVisible) cancelFrame();
        else schedule();
    }

    function loaded() {
        if (!active || ready || !(image.naturalWidth || image.width) || !(image.naturalHeight || image.height)) return;
        const size = calculateCanvasSize(image.naturalWidth || image.width, image.naturalHeight || image.height);
        canvas.width = size.width; canvas.height = size.height;
        rebuild();
        ready = true;
        dirty = true;
        paint();
        lastPaint = performance.now();
        if (cfg.playbackStartDelayMs > 0 && animated()) {
            delayed = true;
            delayTimer = setTimeout(() => {
                delayTimer = null; delayed = false;
                if (active && (animated() || dirty)) schedule();
            }, cfg.playbackStartDelayMs);
        } else if (animated() || dirty) schedule();
    }

    owner.addEventListener('visibilitychange', refresh);
    motion?.addEventListener('change', refresh);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver((entries = []) => {
        if (!active) return;
        const entry = entries.find(item => item.target === canvas);
        if (entry) {
            const visible = entry.contentRect.width > 0 && entry.contentRect.height > 0;
            if (visible !== canvasVisible) { canvasVisible = visible; refresh(); }
        }
        if (ready && (canvas.width !== base.width || canvas.height !== base.height)) refresh();
    }) : null;
    observer?.observe(canvas);
    const resource = createEffectImage(cfg, cfg.imgSrc);
    image = resource.image;
    if (resource.isPreloaded) loaded();
    else if (image && cfg.imgSrc) {
        image.onload = loaded;
        image.onerror = () => { if (active) { ctx.clearRect(0, 0, canvas.width, canvas.height); cancelFrame(); } };
        image.src = cfg.imgSrc;
    }

    function cleanup() {
        if (!active) return;
        active = false;
        cancelFrame();
        if (delayTimer !== null) clearTimeout(delayTimer);
        delayTimer = null;
        owner.removeEventListener('visibilitychange', refresh);
        motion?.removeEventListener('change', refresh);
        observer?.disconnect();
        if (image && !resource.isPreloaded) image.onload = image.onerror = null;
        if (base) { base.width = base.height = glow.width = glow.height = 1; }
        base = glow = image = null;
    }
    // Maker control changes reuse the decoded image and both caches.
    cleanup.update = controls => {
        if (!active) return;
        const next = normalizeConfig({ ...cfg, strength: controls.strength, pulseSpeed: controls.pulseSpeed });
        cfg.strength = next.strength; cfg.pulseSpeed = next.pulseSpeed;
        refresh();
    };
    return cleanup;
}

// Version 2 stores light positions and selections relative to the unscaled image.
// The old two-control engine above is kept for existing projects and exports.
export const lightPresets={
    sunshine: ['Golden Sunshine','#ffbf50',78,52,'steady',12],
    candle: ['Candlelight','#ff943e',88,19,'flicker',28],
    fire: ['Fireplace','#ff651e',83,37,'flicker',19],
    moon: ['Moonlight','#96c9ff',57,43,'steady',9],
    magic: ['Magical Glow','#b787ff',86,29,'breathe',21],
    neon: ['Neon Light','#35edff',92,18,'shimmer',19],
    eyes: ['Glowing Eyes','#8aff76',94,6,'breathe',18],
    fairy: ['Fairy Lights','#ffdb85',98,12,'twinkle',27],
    storm: ['Lightning','#d4deff',100,82,'flash',13],
    torch: ['Flashlight','#fff5cb',92,30,'steady',12],
    dream: ['Dreamy Atmosphere','#ffbada',64,68,'shimmer',10],
    halo: ['Warm Halo','#ffdb93',85,21,'breathe',12]
};
const animations=['steady','breathe','flicker','shimmer','twinkle','flash','rise'];
const point=p=>[bounded(p?.[0],.5,0,1),bounded(p?.[1],.5,0,1)];
function selection(m){
    if(!m||!Number.isInteger(m.w)||!Number.isInteger(m.h)||m.w<=0||m.h<=0||m.w>768||m.h>768
        ||typeof m.runs!=='string'||m.runs.length>65536||m.runs.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(m.runs))return null;
    return {w:m.w,h:m.h,runs:m.runs};
}
function brushList(list){
    if(!Array.isArray(list))return [];
    return list.slice(0,60).filter(s=>Array.isArray(s?.points)&&s.points.length).map(s=>({
        erase:s.erase===true,width:bounded(s.width,.1,.005,.6),points:s.points.slice(0,200).map(point),mask:selection(s.mask)
    }));
}

export function light(input={}){
    const a=input||{},preset=Object.hasOwn(lightPresets,a.preset)?a.preset:'sunshine';
    const [,color,power,size,animation,speed]=lightPresets[preset];
    return {preset,kind:['spot','paint','smart','halo'].includes(a.kind)?a.kind:preset==='halo'?'halo':'spot',
        name:typeof a.name==='string'?a.name.trim().slice(0,36):'',locked:a.locked===true,
        shape:['round','beam','rays','star'].includes(a.shape)?a.shape:'round',
        angle:bounded(a.angle,90,-180,180),spread:bounded(a.spread,48,8,150),softness:bounded(a.softness,55,0,100),
        spill:bounded(a.spill,0,0,100),flare:bounded(a.flare,0,0,100),independent:a.independent===true,
        delay:bounded(a.delay,0,0,86400),length:bounded(a.length,0,0,86400),
        fadeIn:bounded(a.fadeIn,0,0,86400),fadeOut:bounded(a.fadeOut,0,0,86400),
        reflection:bounded(a.reflection,0,0,100),waterline:bounded(a.waterline,65,0,99),
        reach:bounded(a.reach,30,1,100),shimmer:bounded(a.shimmer,40,0,100),
        color:typeof a.color==='string'&&/^#[0-9a-f]{6}$/i.test(a.color)?a.color:color,
        power:bounded(a.power,power,0,100),size:bounded(a.size,size,2,110),
        animation:animations.includes(a.animation)?a.animation:animation,speed:bounded(a.speed,speed,1,60),
        start:point(a.start),end:Array.isArray(a.end)?point(a.end):null,reverse:a.reverse===true,
        strokes:brushList(a.strokes),mask:selection(a.mask),threshold:bounded(a.threshold,80,30,100)};
}
export function glowConfig(input={}){
    const lights=Array.isArray(input.lights)?input.lights.slice(0,8).map(light):[];
    return {version:2,lights:lights.length?lights:[light()],protect:brushList(input.protect),
        duration:plannerEffectDuration(input)||bounded(input.duration,5,.3,86400),
        darkness:bounded(input.darkness,0,0,100),fade:bounded(input.fade,0,0,5),seamless:input.seamless!==false};
}

export function paintGlowMask(canvas,list,whole=false,color='#fff') {
    const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    ctx.clearRect(0,0,w,h);ctx.save();
    ctx.lineJoin=ctx.lineCap='round';ctx.strokeStyle=ctx.fillStyle=color;
    if(whole)ctx.fillRect(0,0,w,h);
    for(const stroke of list){
        const points=stroke.points;
        if(!points.length)continue;
        ctx.globalCompositeOperation=stroke.erase?'destination-out':'source-over';
        if(stroke.mask){
            // The editor saves the selection itself. A file-origin player never needs to read the photo.
            const {w:mw,h:mh,runs}=stroke.mask,bytes=atob(runs);
            ctx.save();ctx.scale(w/mw,h/mh);ctx.beginPath();
            for(let i=0;i+3<bytes.length;i+=4){
                const code=(bytes.charCodeAt(i)<<24)|(bytes.charCodeAt(i+1)<<16)|(bytes.charCodeAt(i+2)<<8)|bytes.charCodeAt(i+3);
                const x=code&1023,y=(code>>>10)&1023,length=(code>>>20)&1023;
                if(x<mw&&y<mh)ctx.rect(x,y,Math.min(length,mw-x),1);
            }
            ctx.fill();ctx.restore();continue;
        }
        ctx.lineWidth=stroke.width*Math.min(w,h);ctx.beginPath();
        if(points.length===1) {
            ctx.arc(points[0][0]*w,points[0][1]*h,ctx.lineWidth/2,0,2*Math.PI);ctx.fill();
        } else {
            for(const p of points)ctx.lineTo(p[0]*w,p[1]*h);
            ctx.stroke();
        }
    }
    ctx.restore();
}

function surface(width,height){
    const c=document.createElement('canvas');c.width=width;c.height=height;return c;
}

// A deterministic periodic signal keeps editing, scrubbing and offline playback in sync.
export function lightState(a,i,u,seconds,loop,still=false){
    const p=a.reverse?1-u:u;
    const travel=loop ? .5-.5*Math.cos(2*Math.PI*u):u;
    const q=still?0:a.reverse?1-travel:travel;
    const end=a.end||a.start;
    const cycles=a.speed*seconds/60;
    const phase=(p*(loop?Math.max(1,Math.round(cycles)):cycles)+i*.317)*Math.PI*2;
    let energy=1;
    const wave=(k,offset=0)=>.5+.5*Math.sin(k*phase+offset);
    if(!still)switch(a.animation){
        case 'breathe':energy=.4+.6*wave(1,-Math.PI/2);break;
        case 'flicker':energy=.48+.27*wave(6)+.15*wave(11,1.2)+.1*wave(19,3);break;
        case 'shimmer':energy=.67+.2*wave(3)+.13*wave(7,2);break;
        case 'twinkle':energy=.16+.84*wave(2)**5;break;
        case 'flash':energy=.025+.96*wave(1)**38;break;
        case 'rise':energy=a.reverse?1-travel:travel;break;
    }
    return {x:a.start[0]+q*(end[0]-a.start[0]),y:a.start[1]+q*(end[1]-a.start[1]),energy:energy*a.power/100};
}

// Evaluate each light against its own window. Editing shows the full light
// even outside its window so delayed lights can still be positioned.
function timedState(a,index,u,duration,loop,editing,reduced){
    if(editing)return lightState(a,index,0,duration,loop,true);
    const elapsed=u*duration-a.delay;
    const span=Math.min(a.length||duration,duration-a.delay);
    if(span<=0||elapsed<0||elapsed>span||(elapsed===span&&a.delay+span<duration))return null;
    const cycle=loop&&span===duration;
    const state=lightState(a,index,elapsed/span,span,cycle,reduced);
    if(!reduced){
        const k=Math.max(0,Math.min(1,a.fadeIn?elapsed/a.fadeIn:1,a.fadeOut?(span-elapsed)/a.fadeOut:1));
        state.energy*=k*k*(3-2*k);
    }
    return state;
}

// Cache the angular profile. Rotation, movement and scale are inexpensive
// canvas transforms, shared by the WebGL and Canvas compositors.
function shapeMap(a){
    const side=384,c=surface(side,side),g=c.getContext('2d');
    const image=g.createImageData(side,side),rgba=image.data;
    const color=[1,3,5].map(i=>parseInt(a.color.slice(i,i+2),16));
    const half=a.spread*Math.PI/360,feather=.012+.92*a.softness/100;
    for(let y=0;y<side;y++)for(let x=0;x<side;x++){
        const dx=(x+.5)/192-1,dy=(y+.5)/192-1,r=Math.sqrt(dx*dx+dy*dy);
        if(r>=1)continue;
        const angle=Math.atan2(dy,dx),core=Math.exp(-r*16);
        let alpha;
        if(a.shape==='star'){
            const major=Math.exp(-Math.min(Math.abs(dx),Math.abs(dy))*74);
            const minor=Math.exp(-Math.abs(Math.abs(dx)-Math.abs(dy))*83-r*3);
            alpha=core+Math.exp(-r*4)*.46+(major+.65*minor)*(1-r);
        }else{
            const t=Math.min(1,Math.max(0,(1-Math.abs(angle)/half)/feather));
            const cone=t*t*(3-2*t);
            const shafts=.53+.24*Math.sin(27*angle)+.15*Math.cos(55*angle)+.08*Math.sin(93*angle);
            alpha=core+cone*(a.shape==='rays'?shafts:1)*Math.pow(1-r,.78);
        }
        const i=(y*side+x)*4;
        for(let j=0;j<3;j++)rgba[i+j]=color[j]+(255-color[j])*core;
        rgba[i+3]=255*Math.min(1,alpha)*(1-r**8);
    }
    g.putImageData(image,0,0);return c;
}

function lightMap(a,base,w,h){
    if(a.kind==='spot'){
        if(a.shape!=='round')return shapeMap(a);
        const c=surface(384,384),g=c.getContext('2d');
        const grad=g.createRadialGradient(192,192,0,192,192,192);
        for(const [v,color] of [[0,'#fffef6'],[.065,a.color+'fa'],[.20,a.color+'c9'],[.44,a.color+'65'],[.73,a.color+'22'],[1,a.color+'00']])grad.addColorStop(v,color);
        g.fillStyle=grad;g.fillRect(0,0,384,384);return c;
    }
    const mask=surface(w,h),g=mask.getContext('2d');
    if(a.kind==='halo')g.drawImage(base,0,0,w,h);
    else if(a.kind==='smart'&&a.mask)paintGlowMask(mask,[{mask:a.mask,points:[[0,0]]}]);
    else if(a.kind==='paint')paintGlowMask(mask,a.strokes);
    return bloom(a,mask,w,h);
}

function bloom(a,mask,w,h){
    const g=mask.getContext('2d'),out=surface(w,h),blur=out.getContext('2d');
    g.globalCompositeOperation='source-in';g.fillStyle=a.color;g.fillRect(0,0,w,h);
    // A fine core and two progressively broader, softer blooms.
    const radius=Math.max(1,a.size*.004*Math.min(w,h));
    for(const [scale,opacity] of [[1,1],[.35,.84],[.06,.62]]){
        blur.globalAlpha=opacity;blur.filter='blur('+Math.max(.6,radius*scale)+'px)';
        blur.drawImage(mask,0,0);
    }
    blur.filter='none';blur.globalAlpha=1;
    if(a.kind==='halo'){
        // Keep the outer aura on cutouts and an inner rim on opaque pictures.
        blur.globalCompositeOperation='destination-out';blur.drawImage(mask,0,0);
        const rim=surface(w,h),r=rim.getContext('2d');
        r.drawImage(mask,0,0);r.globalCompositeOperation='destination-out';
        r.filter='blur('+radius+'px)';r.drawImage(mask,0,0);
        blur.globalCompositeOperation='source-over';blur.drawImage(rim,0,0);
    }
    return out;
}
// Split separate painted marks and Smart Glow islands after erasing. Only
// the stored selection is read. Pool very busy selections into phase groups
// to keep a sky full of stars within the same memory budget as twelve dots.
function separateMaps(a,w,h){
    const scale=Math.min(1,384/Math.max(w,h));
    w=Math.max(1,Math.round(w*scale));h=Math.max(1,Math.round(h*scale));
    const mask=surface(w,h),g=mask.getContext('2d',{willReadFrequently:true});
    if(a.kind==='smart'&&a.mask)paintGlowMask(mask,[{mask:a.mask,points:[[0,0]]}]);
    else if(a.kind==='paint')paintGlowMask(mask,a.strokes);
    const alpha=g.getImageData(0,0,w,h).data,queue=new Int32Array(w*h);
    const groups=[];
    let count=0;
    for(let i=0;i<w*h;i++){
        if(!alpha[4*i+3])continue;
        const slot=count++%12;
        const pixels=groups[slot]??=g.createImageData(w,h);
        let tail=0;
        function visit(k){
            const p=k*4+3;
            if(!alpha[p])return;
            pixels.data[p]=alpha[p];alpha[p]=0;queue[tail++]=k;
        }
        visit(i);
        for(let j=0;j<tail;j++){
            const k=queue[j];
            if(k%w)visit(k-1);
            if(k%w<w-1)visit(k+1);
            if(k>=w)visit(k-w);
            if(k+w<w*h)visit(k+w);
        }
    }
    return groups.map(pixels=>{
        g.putImageData(pixels,0,0);
        return bloom(a,mask,w,h);
    });
}

function flareSprite(color){
    const c=surface(192,192),g=c.getContext('2d');
    const gradient=g.createRadialGradient(96,96,0,96,96,96);
    for(const [p,opacity] of [[0,'aa'],[.36,'23'],[.79,'0a'],[.85,'55'],[1,'00']]){
        gradient.addColorStop(p,color+opacity);
    }
    g.fillStyle=gradient;g.fillRect(0,0,192,192);return c;
}

function drawFlare(g,sprite,x,y,w,h,r){
    g.save();
    const amount=g.globalAlpha;
    for(const [d,size,opacity] of [[0,1,1],[.65,.34,.55],[1.25,.16,.85],[1.6,.57,.47],[1.9,.12,.6]]){
        const s=size*r,px=x+(w/2-x)*d,py=y+(h/2-y)*d;
        g.globalAlpha=amount*opacity;
        g.drawImage(sprite,px-s,py-s,2*s,2*s);
    }
    g.globalAlpha=amount*.68;g.drawImage(sprite,x-2*r,y-.045*r,4*r,.09*r);
    g.restore();
}

// The reflection samples the light itself, so a moving light and separate
// flickers remain synchronized. Reflections start at the chosen waterline.
function drawReflection(g,src,a,state,u,still){
    const {width:w,height:h}=src;
    const line=Math.round(a.waterline*h/100),length=Math.max(1,Math.round(a.reach*h/100));
    if(line<=0||line>=h)return;
    const phase=u*2*Math.PI,amount=a.shimmer/100;
    const center=a.kind==='spot'?state.y*h:line;
    const extent=a.kind==='spot'?Math.min(h,a.size/100*Math.min(w,h)):line;
    const top=a.kind==='spot'?center+extent*.22:line;
    const step=Math.max(1,Math.ceil(length/112));
    g.save();
    for(let j=0;j<length&&line+j<h;j+=step){
        const p=j/length,sy=top-extent*p;
        if(sy<0||sy>=h)continue;
        const wave=Math.sin(j*.93+phase*3)+.65*Math.sin(j*.31-phase*2);
        const offset=still?0:wave*(.3+p)*amount*w*.035;
        const sparkle=still?1:1-amount*(.5+.5*Math.sin(j*1.9+phase*4));
        g.globalAlpha=a.reflection*.01*(1-p)**1.35*sparkle;
        g.drawImage(src,0,sy,w,Math.max(1,step*extent/length),offset,line+j,w,step);
    }
    g.restore();
}

// Spread lower-intensity light onto the surrounding scene. The luminance of
// the underlying image modulates the spill to retain texture in shadows.
function makeSpill(bitmap,spot){
    const ratio=Math.min(1,320/Math.max(bitmap.width,bitmap.height));
    const c=surface(Math.max(1,Math.round(bitmap.width*ratio)),Math.max(1,Math.round(bitmap.height*ratio)));
    const g=c.getContext('2d');
    g.filter='blur('+Math.max(1,Math.min(c.width,c.height)*(spot ? .04:.055))+'px)';
    g.drawImage(bitmap,0,0,c.width,c.height);
    return c;
}

function drawSource(g,a,state,bitmap,w,h,scale=1){
    if(a.kind!=='spot'){g.drawImage(bitmap,0,0,w,h);return;}
    const r=a.size*Math.min(w,h)*scale/100;
    g.save();g.translate(state.x*w,state.y*h);
    if(a.shape!=='round')g.rotate(a.angle*Math.PI/180);
    g.drawImage(bitmap,-r,-r,2*r,2*r);g.restore();
}

// Light maps share a bounded working resolution. The GPU composites at the
// photograph's resolution. The Canvas path uses the same premultiplied screen blend.
function compositor(base){
    const c=surface(base.width,base.height);
    let gl;
    function release(){gl?.getExtension('WEBGL_lose_context')?.loseContext();c.width=c.height=1;}
    try{
        gl=c.getContext('webgl',{antialias:false,depth:false,alpha:true,preserveDrawingBuffer:true});
        if(!gl)return null;
        const program=gl.createProgram();
        function attach(type,src){
            const s=gl.createShader(type);
            gl.shaderSource(s,src);gl.compileShader(s);
            if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error('Light shader unavailable');
            gl.attachShader(program,s);gl.deleteShader(s);
        }
        attach(gl.VERTEX_SHADER,`
            attribute vec2 pos;
            varying vec2 uv;
            void main(){uv=vec2(pos.x,1.-pos.y);gl_Position=vec4(pos*2.-1.,0.,1.);}`);
        attach(gl.FRAGMENT_SHADER,`
            precision highp float;
            varying vec2 uv;
            uniform sampler2D photo;
            uniform sampler2D light;
            uniform sampler2D guard;
            uniform float darkness;
            void main(){
                vec4 b=texture2D(photo,uv);
                vec4 l=texture2D(light,uv);
                float openArea=1.-texture2D(guard,uv).a;
                b.rgb*=1.-darkness*(1.-l.a)*openArea;
                l*=openArea;
                gl_FragColor=b+l-b*l;
            }`);
        gl.linkProgram(program);
        if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Light compositor unavailable');
        gl.useProgram(program);
        const pos=gl.getAttribLocation(program,'pos');
        gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),gl.STATIC_DRAW);
        gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
        const darkness=gl.getUniformLocation(program,'darkness');
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
        for(const [i,name] of ['photo','light','guard'].entries()){
            gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
            gl.uniform1i(gl.getUniformLocation(program,name),i);
            for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR);
            for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
        }
        function upload(i,src){
            gl.activeTexture(gl.TEXTURE0+i);
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src);
        }
        upload(0,base);
        if(gl.getError()!==gl.NO_ERROR)throw Error('Photo texture unavailable');
        let previous;
        return {release,draw(ctx,map,guard,dim){
            if(gl.isContextLost())return false;
            upload(1,map);
            if(previous!==guard){upload(2,guard);previous=guard;}
            gl.uniform1f(darkness,dim);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
            ctx.drawImage(c,0,0);return true;
        }};
    }catch{release();return null;}
}

function composite2D(ctx,base,map,guard,shade,dim){
    const {width:w,height:h}=base;
    ctx.drawImage(base,0,0);
    if(dim){
        const g=shade.getContext('2d');
        g.fillStyle='black';g.fillRect(0,0,shade.width,shade.height);
        g.globalCompositeOperation='destination-out';g.drawImage(map,0,0);g.drawImage(guard,0,0);
        g.globalCompositeOperation='source-over';
        ctx.save();ctx.globalAlpha=dim;ctx.globalCompositeOperation='source-atop';ctx.drawImage(shade,0,0,w,h);ctx.restore();
    }
    const m=map.getContext('2d');
    m.globalCompositeOperation='destination-out';m.drawImage(guard,0,0);m.globalCompositeOperation='source-over';
    ctx.save();ctx.globalCompositeOperation='screen';ctx.drawImage(map,0,0,w,h);ctx.restore();
}

function mountLights(canvas,ctx,config){
    const preview=config.lightPreview===true;
    const thumbnail=preview&&config.thumbnail&&config.thumbnailCanvas?.getContext;
    const resource=thumbnail?{image:config.thumbnailCanvas,isPreloaded:true}:createEffectImage(config,config.imgSrc);
    const image=resource.image;
    const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    let cfg=glowConfig(config),base,map,shade,guard,gpu,layers=[],guardKey='';
    let reflection,spill,material,texture;
    let disposed=false,original=false,frame=null,epoch=0,hiddenAt=null,last=-Infinity,time=0,still=false;
    function prepare(){
        if(!base)return;
        const w=map.width,h=map.height;
        const key=JSON.stringify(cfg.protect);
        if(key!==guardKey){
            guardKey=key;guard=surface(w,h);paintGlowMask(guard,cfg.protect);
        }
        layers=cfg.lights.map((a,i)=>{
            const multi=a.independent&&['paint','smart'].includes(a.kind)&&['flicker','twinkle','shimmer','breathe'].includes(a.animation);
            const key=JSON.stringify([a.kind,a.color,a.kind==='spot'?null:a.size,a.strokes,a.mask,
                a.shape,a.spread,a.softness,multi,!!a.spill,!!a.flare]);
            if(layers[i]?.key===key)return layers[i];
            const maps=multi?separateMaps(a,w,h):[lightMap(a,base,w,h)];
            return {key,maps,spill:a.spill?maps.map(m=>makeSpill(m,a.kind==='spot')):null,
                flare:a.flare&&a.kind==='spot'?flareSprite(a.color):null};
        });
        if(cfg.lights.some(a=>a.reflection))reflection??=surface(w,h);
        if(!material&&cfg.lights.some(a=>a.spill)){
            const ratio=Math.min(1,480/Math.max(w,h));
            const sw=Math.max(1,Math.round(w*ratio)),sh=Math.max(1,Math.round(h*ratio));
            spill=surface(sw,sh);material=surface(sw,sh);texture=surface(sw,sh);
            const m=material.getContext('2d');
            m.fillStyle='#555';m.fillRect(0,0,sw,sh);
            m.filter='grayscale(1) brightness(1.7)';m.globalCompositeOperation='screen';
            m.drawImage(base,0,0,sw,sh);
        }
    }
    function paint(seconds,guide=false){
        time=seconds;still=guide;
        if(!base||disposed)return;
        const {width:w,height:h}=map;
        ctx.clearRect(0,0,canvas.width,canvas.height);
        if(original||seconds<0){ctx.drawImage(base,0,0);return;}
        const fixed=guide||(!preview&&reduced?.matches);
        const u=guide?0:cfg.seamless?seconds%cfg.duration/cfg.duration:Math.min(1,seconds/cfg.duration);
        let fade=1;
        if(cfg.fade&&!fixed){
            const k=Math.min(1,Math.min(u,1-u)*cfg.duration/Math.min(cfg.fade,cfg.duration*.5));
            fade=k*k*(3-2*k);
        }
        if(!fade){ctx.drawImage(base,0,0);return;}
        const g=map.getContext('2d');
        g.clearRect(0,0,w,h);g.save();g.globalCompositeOperation='screen';
        const flood=spill?.getContext('2d');
        if(flood){
            flood.clearRect(0,0,spill.width,spill.height);
            flood.globalCompositeOperation='screen';
        }
        cfg.lights.forEach((a,i)=>{
            if(!a.power)return;
            const layer=layers[i];
            const state=timedState(a,i,u,cfg.duration,cfg.seamless,guide,fixed);
            if(!state)return;
            const dest=a.reflection?reflection.getContext('2d'):g;
            if(dest!==g){dest.clearRect(0,0,w,h);dest.globalCompositeOperation='screen';}
            layer.maps.forEach((bitmap,j)=>{
                const sample=j?timedState(a,i+j*1.724,u,cfg.duration,cfg.seamless,guide,fixed):state;
                dest.globalAlpha=sample.energy*fade;
                drawSource(dest,a,sample,bitmap,w,h);
                if(layer.spill){
                    flood.globalAlpha=dest.globalAlpha*a.spill/100;
                    drawSource(flood,a,sample,layer.spill[j],spill.width,spill.height,2.2);
                }
            });
            if(dest!==g){
                g.globalAlpha=1;g.drawImage(reflection,0,0);
                drawReflection(g,reflection,a,state,u,fixed);
            }
            if(layer.flare){
                g.globalAlpha=state.energy*fade*a.flare/100;
                drawFlare(g,layer.flare,state.x*w,state.y*h,w,h,Math.min(w,h)*a.size*.009);
            }
        });
        if(flood){
            const m=texture.getContext('2d');
            m.globalCompositeOperation='copy';m.drawImage(material,0,0);
            m.globalCompositeOperation='multiply';m.drawImage(spill,0,0);
            m.globalCompositeOperation='destination-in';m.drawImage(spill,0,0);
            g.globalAlpha=.65;g.drawImage(texture,0,0,w,h);
        }
        g.restore();
        const dim=cfg.darkness*.01*fade;
        if(!gpu?.draw(ctx,map,guard,dim))composite2D(ctx,base,map,guard,shade,dim);
    }
    function schedule(){
        if(!disposed&&frame===null&&!document.hidden)frame=requestAnimationFrame(tick);
    }
    function tick(now){
        frame=null;
        if(disposed||document.hidden)return;
        if(now-last<TARGET_FRAME_MS-.5){schedule();return;}
        last=now;
        const t=config.playbackClock?.getTime?config.playbackClock.getTime(now):(now-epoch)/1000;
        const timed=plannerEffectDuration(config)>0;
        paint(timed?Math.min(t,cfg.duration):t);
        if(t<0)return schedule();
        if(reduced?.matches)return;
        if((cfg.seamless&&!timed||t<cfg.duration)&&(cfg.fade||cfg.lights.some(a=>a.power&&(a.animation!=='steady'||a.end||a.delay||a.length||a.fadeIn||a.fadeOut||(a.reflection&&a.shimmer)))))schedule();
    }
    function visibility(){
        if(document.hidden){
            hiddenAt=performance.now();cancelAnimationFrame(frame);frame=null;
        }else{
            if(hiddenAt!==null)epoch+=performance.now()-hiddenAt;
            hiddenAt=null;schedule();
        }
    }
    function ready(){
        if(disposed||base)return;
        const size=calculateCanvasSize(image?.naturalWidth||image?.width||1200,image?.naturalHeight||image?.height||720);
        canvas.width=size.width;canvas.height=size.height;
        base=surface(size.width,size.height);
        if(image&&(image.naturalWidth||image.width))base.getContext('2d').drawImage(image,0,0,size.width,size.height);
        const ratio=Math.min(1,960/Math.max(size.width,size.height));
        map=surface(Math.max(1,Math.round(size.width*ratio)),Math.max(1,Math.round(size.height*ratio)));
        shade=surface(map.width,map.height);
        if(!config.thumbnail&&config.imgSrc)gpu=compositor(base);
        prepare();config.onResize?.(canvas);
        if(preview){paint(time,still);return;}
        epoch=performance.now()+bounded(config.playbackStartDelayMs,0,0,60000);
        document.addEventListener('visibilitychange',visibility);
        reduced?.addEventListener('change',visibility);
        paint(-1);config.onTransparentFrame?.();schedule();
    }
    function stop(){
        if(disposed)return;
        disposed=true;cancelAnimationFrame(frame);
        document.removeEventListener('visibilitychange',visibility);reduced?.removeEventListener('change',visibility);
        if(image&&!resource.isPreloaded)image.onload=image.onerror=null;
        gpu?.release();layers=[];gpu=base=map=shade=guard=reflection=material=texture=spill=null;
    }
    if(preview){
        stop.update=next=>{cfg=glowConfig(next);prepare();};
        stop.paint=paint;stop.renderer=()=>gpu?'WebGL':'Canvas';
        stop.compare=value=>{original=value;paint(time,still);};
        stop.pick=(x,y)=>{
            if(!base||!config.imgSrc)return null;
            const ox=Math.max(0,Math.min(base.width-1,Math.floor(x*base.width)));
            const oy=Math.max(0,Math.min(base.height-1,Math.floor(y*base.height)));
            try{
                const rgb=base.getContext('2d').getImageData(ox,oy,1,1).data;
                return rgb[3]?'#'+[...rgb.slice(0,3)].map(n=>n.toString(16).padStart(2,'0')).join(''):null;
            }catch{return null;}
        };
        stop.brushSource=()=>{
            if(!base||!image||!config.imgSrc)return null;
            const scale=Math.min(1,768/Math.max(base.width,base.height));
            const w=Math.max(1,Math.round(base.width*scale)),h=Math.max(1,Math.round(base.height*scale));
            const small=surface(w,h),g=small.getContext('2d',{willReadFrequently:true});
            g.drawImage(base,0,0,w,h);
            try{return g.getImageData(0,0,w,h);}catch{return null;}
        };
    }
    if(resource.isPreloaded||!image||!config.imgSrc)ready();
    else {image.onload=ready;image.onerror=ready;image.src=config.imgSrc;}
    return stop;
}

export function mount(canvas,ctx,config={}){
    if(config.version===2||Array.isArray(config.lights))return mountLights(canvas,ctx,config);
    return mountPlannerTimedEffect(plannerUntimedMount,canvas,ctx,config);
}
