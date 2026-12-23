// effects/ripple-engine.js

import { createEffectImage, mountPlannerTimedEffect, plannerEffectDuration } from './effect-media.js';

const MAX_ANIMATED_PIXELS = 2073600;
const TARGET_FRAME_MS = 1000 / 30;
const RIPPLE_BAND_WIDTH = 80;
const RIPPLE_RING_COUNT = 12;

function finiteNumber(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

function calculateCanvasSize(width, height) {
    const safeWidth = Math.max(1, finiteNumber(width, 1));
    const safeHeight = Math.max(1, finiteNumber(height, 1));
    const scale = Math.min(1, Math.sqrt(MAX_ANIMATED_PIXELS / (safeWidth * safeHeight)));
    return {
        width: Math.max(1, Math.round(safeWidth * scale)),
        height: Math.max(1, Math.round(safeHeight * scale))
    };
}

function plannerUntimedMount(canvas, ctx, config) {
    let active = true;
    let ripples = [];
    let baseImage = null;
    let loaded = false;
    let animationId = null;
    let startTimeout = null;
    let spawnInterval = null;
    let lastPaintTime = 0;

    const cfg = {
        imgSrc: '',
        x: 0.5,
        y: 0.5,
        startTime: 0,
        count: 1,
        interval: 800,
        freq: 0.02,
        speed: 15,
        amp: 20,
        decay: 0.03,
        playbackStartDelayMs: 0,
        ...config
    };

    cfg.x = Math.max(0, Math.min(1, finiteNumber(cfg.x, 0.5)));
    cfg.y = Math.max(0, Math.min(1, finiteNumber(cfg.y, 0.5)));
    cfg.startTime = Math.max(0, finiteNumber(cfg.startTime, 0));
    cfg.count = Math.max(-1, Math.floor(finiteNumber(cfg.count, 1)));
    cfg.interval = Math.max(16, finiteNumber(cfg.interval, 800));
    cfg.freq = Math.max(0, finiteNumber(cfg.freq, 0.02));
    cfg.speed = Math.max(0, finiteNumber(cfg.speed, 15));
    cfg.amp = finiteNumber(cfg.amp, 20);
    cfg.decay = Math.max(0.0001, finiteNumber(cfg.decay, 0.03));
    cfg.playbackStartDelayMs = Math.max(0, finiteNumber(cfg.playbackStartDelayMs, 0));
    // Finite ripple sequences retain their relative cadence across the full window.
    const plannerTimeScale = plannerEffectDuration(config) && cfg.count > 0
        ? ((cfg.count - 1) * cfg.interval + 1000 / (60 * cfg.decay)) / (plannerEffectDuration(config) * 1000) : 1;
    const imageResource = createEffectImage(cfg, cfg.imgSrc);
    baseImage = imageResource.image;

    function drawBaseImage() {
        if (!loaded || !canvas.width || !canvas.height) return;
        const canvasRatio = canvas.width / canvas.height;
        const imageRatio = baseImage.naturalWidth / baseImage.naturalHeight;
        let sx = 0;
        let sy = 0;
        let sw = baseImage.naturalWidth;
        let sh = baseImage.naturalHeight;

        if (canvasRatio > imageRatio) {
            sh = baseImage.naturalWidth / canvasRatio;
            sy = (baseImage.naturalHeight - sh) / 2;
        } else {
            sw = baseImage.naturalHeight * canvasRatio;
            sx = (baseImage.naturalWidth - sw) / 2;
        }
        ctx.drawImage(baseImage, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    }

    function drawRipple(ripple) {
        const centerX = cfg.x * canvas.width;
        const centerY = cfg.y * canvas.height;
        const radius = ripple.ageFrames * cfg.speed;
        const bandStart = Math.max(0, radius - RIPPLE_BAND_WIDTH);
        const bandEnd = radius + RIPPLE_BAND_WIDTH;
        const ringWidth = (bandEnd - bandStart) / RIPPLE_RING_COUNT;

        for (let index = 0; index < RIPPLE_RING_COUNT; index++) {
            const innerRadius = bandStart + (index * ringWidth);
            const outerRadius = Math.max(innerRadius + 0.5, innerRadius + ringWidth + 0.75);
            if (innerRadius > Math.hypot(canvas.width, canvas.height)) break;

            const sampleRadius = (innerRadius + outerRadius) / 2;
            const distanceFromFront = sampleRadius - radius;
            const damping = (100 / (sampleRadius + 50)) * ripple.energy;
            const offset = Math.sin(distanceFromFront * cfg.freq) * cfg.amp * damping;
            const scale = Math.max(0.85, Math.min(1.15, 1 + (offset / Math.max(32, sampleRadius))));

            ctx.save();
            ctx.beginPath();
            ctx.arc(centerX, centerY, outerRadius, 0, Math.PI * 2);
            if (innerRadius > 0) {
                ctx.arc(centerX, centerY, innerRadius, 0, Math.PI * 2, true);
            }
            ctx.clip('evenodd');
            ctx.translate(centerX, centerY);
            ctx.scale(scale, scale);
            ctx.translate(-centerX, -centerY);
            drawBaseImage();
            ctx.restore();
        }
    }

    function scheduleFrame() {
        if (!active || animationId !== null) return;
        animationId = requestAnimationFrame(loop);
    }

    function spawn() {
        if (!active) return;
        ripples.push({ ageFrames: 0, energy: 1 });
        scheduleFrame();
    }

    function beginSpawning() {
        if (!active || cfg.count === 0) return;
        spawn();
        let spawnedSoFar = 1;
        if (cfg.count === -1 || cfg.count > 1) {
            spawnInterval = setInterval(() => {
                if (!active) return;
                if (cfg.count !== -1 && spawnedSoFar >= cfg.count) {
                    clearInterval(spawnInterval);
                    spawnInterval = null;
                    return;
                }
                spawn();
                spawnedSoFar += 1;
            }, cfg.interval / plannerTimeScale);
        }
    }

    function loop(timestamp) {
        animationId = null;
        if (!active || !loaded) return;
        if (lastPaintTime && timestamp - lastPaintTime < TARGET_FRAME_MS) {
            scheduleFrame();
            return;
        }

        const elapsedFrames = lastPaintTime
            ? Math.min(4, (timestamp - lastPaintTime) / (1000 / 60))
            : 1;
        lastPaintTime = timestamp;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        drawBaseImage();
        ripples.forEach(drawRipple);

        ripples.forEach(ripple => {
            ripple.ageFrames += elapsedFrames * plannerTimeScale;
            ripple.energy -= cfg.decay * elapsedFrames * plannerTimeScale;
        });
        ripples = ripples.filter(ripple => ripple.energy > 0);
        if (ripples.length > 0) scheduleFrame();
    }

    baseImage.onload = () => {
        if (!active) return;
        loaded = true;
        const size = calculateCanvasSize(
            baseImage.naturalWidth || baseImage.width,
            baseImage.naturalHeight || baseImage.height
        );
        canvas.width = size.width;
        canvas.height = size.height;
        drawBaseImage();
        if (cfg.onResize) cfg.onResize(canvas);
        startTimeout = setTimeout(beginSpawning, cfg.startTime + cfg.playbackStartDelayMs);
    };
    baseImage.onerror = () => {
        loaded = false;
    };
    if (cfg.imgSrc) {
        if (imageResource.isPreloaded) {
            baseImage.onload();
        } else {
            if (!String(cfg.imgSrc).startsWith('data:') && (typeof location === 'undefined' || location.protocol !== 'file:')) {
                baseImage.crossOrigin = 'Anonymous';
            }
            baseImage.src = cfg.imgSrc;
        }
    }

    return () => {
        if (!active) return;
        active = false;
        clearTimeout(startTimeout);
        clearInterval(spawnInterval);
        if (animationId !== null) cancelAnimationFrame(animationId);
        animationId = null;
        baseImage.onload = null;
        baseImage.onerror = null;
        ripples = [];
    };
}


// Version 2 samples a shared displacement field. Time is absolute, so seeking,
// restarting and portable playback reproduce the same wave fronts and rain.
const MAX_SOURCES=12, MAX_WAVES=24, MAX_STROKES=72;
const bound=(n,a,b)=>Math.max(a,Math.min(b,n));
const numberIn=(n,def,a,b)=>bound(finiteNumber(n,def),a,b);
const choice=(v,options,def)=>options.includes(v)?v:def;
const presetNames=['water','pond','rain','splash','underwater','portal','shock','dream','heartbeat'];

function safeLine(line) {
    if(!Array.isArray(line))return [];
    return line.slice(0,256).map(p=>[numberIn(p?.[0],0,0,1),numberIn(p?.[1],0,0,1)]);
}
function safeStrokes(list) {
    const strokes=[];
    if(Array.isArray(list))for(const s of list.slice(0,MAX_STROKES)) {
        const points=safeLine(s?.points);
        if(points.length)strokes.push({erase:s.erase===true,width:numberIn(s.width,.1,.005,1),points});
    }
    return strokes;
}

export function rippleConfig(input={}) {
    const saved=numberIn(input.duration,5,.3,86400);
    const duration=plannerEffectDuration(input)||saved;
    const list=Array.isArray(input.points)?input.points:[{x:input.x??.5,y:input.y??.5}];
    const points=list.slice(0,MAX_SOURCES).map(p=>({
        x:numberIn(p?.x,.5,0,1),y:numberIn(p?.y,.5,0,1),
        size:numberIn(p?.size,1,.1,3),at:Math.min(duration-.01,numberIn(p?.at,0,0,saved)*duration/saved)
    }));
    return {version:2,duration,points,strokes:safeStrokes(input.strokes),floating:safeStrokes(input.floating),
        path:safeLine(input.path),bob:numberIn(input.bob,45,0,100),
        horizon:input.horizon==null?null:numberIn(input.horizon,.35,0,.95),
        softness:numberIn(input.softness,0,0,100),variation:numberIn(input.variation,0,0,100),
        seamless:input.seamless===true,sound:choice(input.sound,['drops','splash','water'],'off'),
        volume:numberIn(input.volume,30,0,100),
        preset:choice(input.preset,presetNames,'water'),
        strength:numberIn(input.strength,55,0,100),speed:numberIn(input.speed,100,20,250),
        size:numberIn(input.size,65,10,160),light:numberIn(input.light,36,0,100),
        direction:choice(input.direction,['out','in','alternate'],'out'),
        shape:choice(input.shape,['circle','ellipse','perspective'],'circle'),
        repeat:input.repeat===true,interval:numberIn(input.interval,1.6,.2,20),
        rain:input.rain===true,density:numberIn(input.density,4,1,10),
        seed:Math.floor(numberIn(input.seed,42,1,100000)),reverse:input.reverse===true};
}

export function paintRippleMask(canvas,strokes,color='#fff') {
    const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    g.clearRect(0,0,w,h);g.save();
    g.lineJoin=g.lineCap='round';g.strokeStyle=g.fillStyle=color;
    for(const stroke of strokes) {
        const p=stroke.points;
        if(!p.length)continue;
        g.globalCompositeOperation=stroke.erase?'destination-out':'source-over';
        g.lineWidth=stroke.width*Math.min(w,h);
        g.beginPath();
        if(p.length===1) {
            g.arc(p[0][0]*w,p[0][1]*h,g.lineWidth/2,0,2*Math.PI);g.fill();
        } else {
            g.moveTo(p[0][0]*w,p[0][1]*h);
            for(let i=1;i<p.length;i++)g.lineTo(p[i][0]*w,p[i][1]*h);
            g.stroke();
        }
    }
    g.restore();
}

// Soften inward so an unpainted shore stays untouched. Cached on mask changes.
function feather(canvas,amount) {
    if(!amount)return;
    const tmp=document.createElement('canvas');
    tmp.width=canvas.width;tmp.height=canvas.height;
    const g=tmp.getContext('2d');
    g.filter='blur('+Math.max(.55,Math.min(tmp.width,tmp.height)*amount*.00032)+'px)';
    g.drawImage(canvas,0,0);
    const target=canvas.getContext('2d');
    target.save();target.globalCompositeOperation='destination-in';
    target.drawImage(tmp,0,0);target.drawImage(tmp,0,0);target.restore();
    tmp.width=tmp.height=1;
}

export function depthScale(cfg,y) {
    if(cfg.shape!=='perspective'||cfg.horizon==null)return 1;
    return .2+.8*bound((y-cfg.horizon)/(1-cfg.horizon),0,1);
}

function seeded(n) {
    const x=Math.sin(n*127.1+311.7)*43758.5453;
    return x-Math.floor(x);
}
function wave(out,cfg,x,y,size,age,cycle,weight,rain=false) {
    const life=(rain?1.15:2.35)*100/cfg.speed;
    if(age<=0||age>=life||out.count>=MAX_WAVES)return;
    const w=out.items[out.count++];
    const p=age/life;
    const inward=(cfg.direction==='in'||(cfg.direction==='alternate'&&cycle%2===1))!==cfg.reverse;
    w.x=x;w.y=y;w.phase=inward?1-p:p;
    w.radius=size*cfg.size/100*depthScale(cfg,y);
    w.age=age;
    w.energy=weight*Math.min(1,p*14,(1-p)*6)*(1-.55*w.phase);
    w.rain=rain;
}

// Distribute wake sources by distance along the stroke, independent of drawing speed.
const wakeCache=new WeakMap();
function wakePoints(path) {
    if(wakeCache.has(path))return wakeCache.get(path);
    const lengths=[0];
    for(let i=1;i<path.length;i++)lengths.push(lengths[i-1]+Math.hypot(
        path[i][0]-path[i-1][0],path[i][1]-path[i-1][1]));
    const total=lengths.at(-1),count=bound(Math.ceil(total*20),2,64),points=[];
    let index=1;
    for(let i=0;i<count;i++){
        const d=total*i/(count-1);
        while(index<path.length-1&&lengths[index]<d)index++;
        const a=path[index-1],b=path[index];
        const u=(d-lengths[index-1])/(lengths[index]-lengths[index-1]||1);
        points.push([a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u]);
    }
    wakeCache.set(path,points);
    return points;
}
const wrap=(index,count)=>((index%count)+count)%count;

function pointFronts(cfg,t,out,back) {
    const life=235/cfg.speed,v=cfg.variation/100;
    let count=cfg.repeat?Math.max(1,Math.round(cfg.duration/cfg.interval)):1;
    if(cfg.seamless&&cfg.repeat&&cfg.direction==='alternate'&&count%2)count++;
    const interval=cfg.seamless?cfg.duration/count:cfg.interval;
    for(let i=0;i<cfg.points.length;i++){
        const p=cfg.points[i],elapsed=t-p.at;
        const index=(cfg.seamless||cfg.repeat?Math.floor(elapsed/interval):0)-back;
        if(!cfg.seamless&&index<0)continue;
        const cycle=cfg.seamless?wrap(index,count):index;
        const seed=cfg.seed+cycle*7+i*347;
        const age=elapsed-index*interval-(cycle&&v?seeded(seed)*interval*.22*v:0);
        if(age<0||age>life*1.3)continue;
        const size=p.size*(1+v*(seeded(seed+1)-.5)*.6);
        let power=1+v*(seeded(seed+2)-.5)*.6;
        if(cfg.seamless)power*=bound((3*interval-age)/(.45*interval),0,1);
        wave(out,cfg,p.x,p.y,size,age,cycle,power);
        if(cfg.preset==='heartbeat'||cfg.preset==='splash') {
            wave(out,cfg,p.x,p.y,size*.86,age-.14*life,cycle,power*.63);
            if(cfg.preset==='splash')wave(out,cfg,p.x,p.y,size*.65,age-.29*life,cycle,power*.35);
        }
    }
}

function drops(cfg,t,out,path) {
    const count=path?path.length:Math.max(1,Math.round(cfg.duration*cfg.density));
    const step=path||cfg.seamless?cfg.duration/count:1/cfg.density;
    const last=Math.floor(t/step),v=cfg.variation/100;
    for(let back=0;back<MAX_WAVES&&out.count<MAX_WAVES;back++) {
        const index=last-back;
        if(!cfg.seamless&&index<0)break;
        const i=cfg.seamless?wrap(index,count):index;
        if(path&&i>=count)continue;
        const k=i*5+cfg.seed+(path?1701:0);
        const age=t-index*step-v*step*.35*seeded(k+17);
        if(age<0)continue;
        if(age>115/cfg.speed+step)break;
        let x,y,size;
        if(path) {
            x=path[i][0];y=path[i][1];size=.43;
        } else {
            x=seeded(k);y=seeded(k+1);size=.38+.55*seeded(k+2);
            const stroke=cfg.strokes[Math.floor(seeded(k+3)*cfg.strokes.length)];
            if(stroke&&!stroke.erase) {
                const p=stroke.points[Math.floor(seeded(k+4)*stroke.points.length)];
                x=p[0];y=p[1];
            }
        }
        wave(out,cfg,x,y,size*(1+v*(seeded(k+9)-.5)*.6),age,i,.86+v*(seeded(k+8)-.5)*.7,true);
    }
}

export function rippleWaves(cfg,t,out={items:Array.from({length:MAX_WAVES},()=>({}))}) {
    out.count=0;
    if(t<0||cfg.strength<=0)return out;
    if(cfg.seamless)t%=cfg.duration;
    else if(t>=cfg.duration)return out;
    // Include fronts from just before the loop boundary, with the same seeds.
    pointFronts(cfg,t,out,0);
    if(cfg.path.length>1)drops(cfg,t,out,wakePoints(cfg.path));
    if(cfg.seamless||cfg.variation||cfg.path.length>1){
        if(cfg.rain)drops(cfg,t,out,null);
    }
    pointFronts(cfg,t,out,1);
    pointFronts(cfg,t,out,2);
    if(cfg.rain&&!cfg.seamless&&!cfg.variation&&cfg.path.length<2)drops(cfg,t,out,null);
    return out;
}

// Reuse one bounded mesh for both renderers. Coordinates are measured in image
// pixels. Each front adds its slope before sampling the undistorted photo.
function makeField(width,height) {
    const step=Math.max(3,Math.sqrt(width*height/15500),width/230,height/180);
    const cols=Math.ceil(width/step),rows=Math.ceil(height/step);
    const vertices=new Float32Array((cols+1)*(rows+1)*5);
    const indices=new Uint16Array(cols*rows*6);
    let n=0;
    for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++) {
        const i=y*(cols+1)+x;
        vertices[i*5]=x/cols;vertices[i*5+1]=y/rows;
        if(x===cols||y===rows)continue;
        const j=i+cols+1;
        indices[n++]=i;indices[n++]=j;indices[n++]=i+1;
        indices[n++]=j;indices[n++]=j+1;indices[n++]=i+1;
    }
    return {width,height,cols,rows,vertices,indices};
}

function displace(field,cfg,waves,t) {
    const {width,height,cols,rows,vertices:v}=field;
    const short=Math.min(width,height),dx=width/cols,dy=height/rows;
    const fade=cfg.seamless?1:Math.min(1,(cfg.duration-t)/Math.min(.55,cfg.duration*.25));
    const gain=cfg.strength*.01*fade;
    const soft=cfg.preset==='dream'||cfg.preset==='underwater';
    const shock=cfg.preset==='shock';
    const tilt=cfg.shape==='perspective';
    const aspect=tilt ? .46:cfg.shape==='ellipse' ? .63:1;
    for(let i=2;i<v.length;i+=5)v[i]=v[i+1]=v[i+2]=0;
    for(let a=0;a<waves.count;a++) {
        const w=waves.items[a],cx=w.x*width,cy=w.y*height;
        const radius=w.radius*short,front=w.phase*radius;
        const band=Math.max(3*dx,radius*(soft ? .54:shock ? .12:.26));
        const extent=front+band;
        const start=Math.max(0,Math.floor((cx-extent)/dx)),end=Math.min(cols,Math.ceil((cx+extent)/dx));
        const top=Math.max(0,Math.floor((cy-extent*aspect*1.4)/dy));
        const bottom=Math.min(rows,Math.ceil((cy+extent*aspect*1.4)/dy));
        const power=gain*w.energy*Math.min(short*.034,radius*.085);
        for(let y=top;y<=bottom;y++) {
            const yy=(y*dy-cy)/aspect;
            const py=tilt?yy/bound(1+.45*yy/radius,.68,1.4):yy;
            for(let x=start;x<=end;x++) {
                const px=x*dx-cx;
                const distance=Math.sqrt(px*px+py*py);
                const u=(distance-front)/band;
                if(u<=-1||u>=1)continue;
                const i=(y*(cols+1)+x)*5;
                const envelope=(1-u*u)*(1-u*u);
                const phase=u*(soft?4:shock?5:9);
                const slope=Math.sin(phase)*envelope*power/Math.max(dx,distance);
                v[i+2]+=slope*px;v[i+3]+=slope*py*aspect;
                v[i+4]+=Math.cos(phase)*envelope*w.energy*gain*cfg.light*.0045;
            }
        }
    }
}

function gpuRenderer(base,field) {
    const surface=document.createElement('canvas');
    surface.width=base.width;surface.height=base.height;
    let gl;
    function release() {
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
        surface.width=surface.height=1;
    }
    try {
        gl=surface.getContext('webgl',{antialias:false,depth:false,stencil:false,preserveDrawingBuffer:true});
        if(!gl)return null;
        const program=gl.createProgram();
        function attach(type,source) {
            const shader=gl.createShader(type);
            gl.shaderSource(shader,source);gl.compileShader(shader);
            if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error('Shader unavailable');
            gl.attachShader(program,shader);gl.deleteShader(shader);
        }
        attach(gl.VERTEX_SHADER,`
            attribute vec2 pos;
            attribute vec3 shift;
            uniform vec2 pixel;
            varying vec2 uv;
            varying float light;
            void main(){
                gl_Position=vec4(pos.x*2.-1.,1.-pos.y*2.,0.,1.);
                uv=pos+shift.xy*pixel;
                light=shift.z;
            }`);
        attach(gl.FRAGMENT_SHADER,`
            precision highp float;
            varying vec2 uv;
            varying float light;
            uniform sampler2D photo;
            void main(){
                vec4 c=texture2D(photo,uv);
                float f=clamp(light,-.5,.5);
                c.rgb=c.rgb*(1.-abs(f))+max(f,0.)*c.a;
                gl_FragColor=c;
            }`);
        gl.linkProgram(program);
        if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Program unavailable');
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER,field.vertices.byteLength,gl.DYNAMIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,field.indices,gl.STATIC_DRAW);
        for(const [name,size,offset] of [['pos',2,0],['shift',3,8]]) {
            const loc=gl.getAttribLocation(program,name);
            gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,20,offset);
        }
        gl.uniform2f(gl.getUniformLocation(program,'pixel'),1/base.width,1/base.height);
        gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,base);
        if(gl.getError()!==gl.NO_ERROR)throw Error('Texture unavailable');
        return {release,draw(ctx){
            if(gl.isContextLost())return false;
            gl.bufferSubData(gl.ARRAY_BUFFER,0,field.vertices);
            gl.drawElements(gl.TRIANGLES,field.indices.length,gl.UNSIGNED_SHORT,0);
            ctx.drawImage(surface,0,0);return true;
        }};
    } catch {release();return null;}
}

// Local files may be displayed by Canvas even when the browser forbids
// uploading them to a GPU texture. Reuse the mesh without reading pixels.
function drawTiles(ctx,base,field) {
    const {vertices:v,width:w,height:h,cols,rows}=field;
    const stride=5*(cols+1);
    ctx.drawImage(base,0,0);
    for(let row=0;row<rows;row++) {
        const y=Math.round(row*h/rows),bh=Math.round((row+1)*h/rows)-y;
        for(let col=0;col<cols;col++) {
            const i=row*stride+col*5+2,j=i+stride;
            const dx=(v[i]+v[i+5]+v[j]+v[j+5])*.25;
            const dy=(v[i+1]+v[i+6]+v[j+1]+v[j+6])*.25;
            const f=bound((v[i+2]+v[i+7]+v[j+2]+v[j+7])*.25,-.5,.5);
            if(Math.abs(dx)+Math.abs(dy)<.015&&Math.abs(f)<.005)continue;
            const x=Math.round(col*w/cols),bw=Math.round((col+1)*w/cols)-x;
            ctx.clearRect(x,y,bw,bh);
            ctx.drawImage(base,bound(x+dx,0,w-bw),bound(y+dy,0,h-bh),bw,bh,x,y,bw,bh);
            if(Math.abs(f)>.005) {
                ctx.globalCompositeOperation='source-atop';
                ctx.globalAlpha=Math.abs(f);ctx.fillStyle=f>0?'#fff':'#000';
                ctx.fillRect(x,y,bw,bh);
                ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
            }
        }
    }
}

// Local mono samples. A muted effect never creates an AudioContext.
function waterSound() {
    let audio,volume,buffer,kind='',bed,last=-1,nextHit=0;
    const voices=new Set();
    function pause(){
        for(const source of voices){source.onended=null;source.stop();source.disconnect();}
        voices.clear();bed=null;last=-1;nextHit=0;
    }
    function start(cfg){
        if(!globalThis.AudioContext||cfg.sound==='off'||!cfg.volume)return;
        try {
            if(!audio){
                audio=new AudioContext();volume=audio.createGain();volume.connect(audio.destination);
            }
            if(audio.state==='suspended')audio.resume().catch(()=>{});
            volume.gain.value=cfg.volume/100;
            if(kind===cfg.sound)return;
            pause();kind=cfg.sound;
            const rate=22050,seconds=kind==='water'?3:kind==='splash' ? .65:.25;
            buffer=audio.createBuffer(1,Math.floor(seconds*rate),rate);
            const samples=buffer.getChannelData(0);
            let low=0,phase=0;
            for(let i=0;i<samples.length;i++) {
                const t=i/rate,noise=Math.random()*2-1;
                low+=.14*(noise-low);
                phase+=2*Math.PI*(450+1150*(1-Math.exp(-23*t)))/rate;
                if(kind==='water')samples[i]=low*(.28+.09*Math.sin(2*Math.PI*t/3));
                else if(kind==='splash')samples[i]=(low+.14*noise)*Math.exp(-6*t)*Math.min(1,t*65);
                else samples[i]=.37*Math.sin(phase)*Math.exp(-22*t)*Math.min(1,t*450);
            }
        } catch {pause();}
    }
    function play(loop){
        if(!audio||audio.state!=='running'||!buffer||voices.size>=4)return;
        const source=audio.createBufferSource();
        source.buffer=buffer;source.loop=loop;source.connect(volume);
        voices.add(source);source.onended=()=>{voices.delete(source);source.disconnect();};
        source.start();return source;
    }
    function tick(cfg,time,waves){
        if(!audio||time<0||!cfg.volume||cfg.sound==='off')return;
        if(!cfg.seamless&&time>=cfg.duration){pause();return;}
        if(kind==='water'){
            if(!bed)bed=play(true);
        } else if(audio.currentTime>=nextHit) {
            const delta=last<0||time<last ? .14:Math.min(.16,time-last);
            for(let i=0;i<waves.count;i++)if(waves.items[i].age<=delta+.001) {
                play(false);nextHit=audio.currentTime+(kind==='splash' ? .32:.095);break;
            }
        }
        last=time;
    }
    return {start,tick,pause,close(){pause();audio?.close().catch(()=>{});audio=buffer=null;}};
}

function mountWater(canvas,ctx,config) {
    const preview=config.ripplePreview===true;
    const reduced=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const resource=createEffectImage(config,config.imgSrc),img=resource.image;
    let cfg=rippleConfig(config),base,field,mask,gpu,maskKey='',waves;
    let active=true,frame=null,epoch=0,hiddenAt=null,last=-Infinity,time=0,previous=-Infinity,plain=false;
    let floating=null,floatKey='',compare=false;
    const sound=waterSound();
    const infinite=cfg.seamless&&!plannerEffectDuration(config);
    function updateFloating(){
        const key=JSON.stringify(cfg.floating);
        if(floatKey===key)return;
        floatKey=key;
        if(!cfg.floating.length){floating=null;return;}
        floating??=document.createElement('canvas');
        floating.width=base.width;floating.height=base.height;
        // Carry a small margin of the surrounding photo with the object.
        // This covers the old location as it rises and falls.
        const margin=Math.max(.014,5/Math.min(base.width,base.height));
        paintRippleMask(floating,cfg.floating.map(s=>s.erase?s:{...s,width:s.width+margin}));
        feather(floating,8);
        const g=floating.getContext('2d');
        g.globalCompositeOperation='source-in';g.drawImage(base,0,0);
    }
    function drawFloating(t){
        const cycles=cfg.duration*cfg.speed/290;
        const phase=t/cfg.duration*2*Math.PI*(cfg.seamless?Math.max(1,Math.round(cycles)):cycles);
        const fade=cfg.seamless?1:bound(Math.min(t,cfg.duration-t)/.45,0,1);
        const amount=Math.min(base.width,base.height)*cfg.bob*.000063*fade;
        ctx.drawImage(floating,.28*amount*Math.sin(phase*2),-amount*Math.sin(phase));
    }
    function updateMask() {
        if(!base)return;
        updateFloating();
        const key=cfg.softness+JSON.stringify(cfg.strokes);
        if(maskKey===key)return;
        maskKey=key;
        if(!cfg.strokes.length){mask=null;return;}
        if(!mask){
            mask=document.createElement('canvas');
            const scale=Math.min(1,768/Math.max(base.width,base.height));
            mask.width=Math.max(1,Math.round(base.width*scale));mask.height=Math.max(1,Math.round(base.height*scale));
        }
        paintRippleMask(mask,cfg.strokes);feather(mask,cfg.softness);
    }
    function paint(seconds,audible=false) {
        time=seconds;
        if(!base||!active||time===previous)return;
        previous=time;
        const local=cfg.seamless&&time>=0?time%cfg.duration:time;
        waves=rippleWaves(cfg,local,waves);
        if(audible)sound.tick(cfg,local,waves);
        if(compare)return;
        const floatActive=floating&&cfg.bob&&local>=0&&local<cfg.duration;
        if(!waves.count&&!floatActive&&plain)return;
        ctx.clearRect(0,0,base.width,base.height);
        plain=!waves.count&&!floatActive;
        if(!waves.count){
            ctx.drawImage(base,0,0);
            if(floatActive)drawFloating(local);
            return;
        }
        displace(field,cfg,waves,local);
        if(!gpu?.draw(ctx))drawTiles(ctx,base,field);
        if(mask){
            ctx.save();ctx.globalCompositeOperation='destination-in';
            ctx.drawImage(mask,0,0,base.width,base.height);
            ctx.globalCompositeOperation='destination-over';
            ctx.drawImage(base,0,0);ctx.restore();
        }
        if(floatActive)drawFloating(local);
    }
    function schedule() {
        if(active&&!document.hidden&&frame===null)frame=requestAnimationFrame(tick);
    }
    function tick(now) {
        frame=null;
        if(!active||document.hidden)return;
        if(now-last<TARGET_FRAME_MS-.5){schedule();return;}
        last=now;
        const t=config.playbackClock?.getTime?config.playbackClock.getTime(now):(now-epoch)/1000;
        paint(t,true);
        if(infinite||t<cfg.duration&&(cfg.rain||cfg.repeat||floating||cfg.path.length>1||cfg.sound==='water'||t<lastWave))schedule();
        else if(t>=cfg.duration)sound.pause();
    }
    let lastWave=0;
    function visibility() {
        if(document.hidden) {
            hiddenAt=performance.now();sound.pause();
            if(frame!==null)cancelAnimationFrame(frame);
            frame=null;
        } else if(hiddenAt!==null){
            epoch+=performance.now()-hiddenAt;hiddenAt=null;
            if(infinite||time<cfg.duration)schedule();
        }
    }
    function ready() {
        if(!active||base)return;
        const w=img?.naturalWidth||img?.width||1280,h=img?.naturalHeight||img?.height||720;
        const scale=Math.min(1,Math.sqrt(1200000/(w*h)),4096/w,4096/h);
        base=document.createElement('canvas');
        canvas.width=base.width=Math.max(1,Math.floor(w*scale));
        canvas.height=base.height=Math.max(1,Math.floor(h*scale));
        if(img&&(img.naturalWidth||img.width))base.getContext('2d').drawImage(img,0,0,base.width,base.height);
        field=makeField(base.width,base.height);
        if(!reduced)gpu=gpuRenderer(base,field);
        updateMask();config.onResize?.(canvas);
        if(preview){paint(time);return;}
        epoch=performance.now()+Math.max(0,finiteNumber(config.playbackStartDelayMs,0));
        paint(-1);config.onTransparentFrame?.();
        if(!reduced&&(floating||cfg.strength&&(cfg.points.length||cfg.rain||cfg.path.length>1))) {
            sound.start(cfg);
            lastWave=Math.max(0,...cfg.points.map(p=>p.at))+305/cfg.speed;
            document.addEventListener('visibilitychange',visibility);schedule();
        }
    }
    function stop() {
        if(!active)return;
        active=false;
        if(frame!==null)cancelAnimationFrame(frame);
        document.removeEventListener('visibilitychange',visibility);
        if(img&&!resource.isPreloaded)img.onload=img.onerror=null;
        sound.close();gpu?.release();
        if(floating)floating.width=floating.height=1;
        floating=null;
        if(base)base.width=base.height=1;
        gpu=mask=field=base=waves=null;
    }
    if(preview) {
        stop.paint=paint;stop.playAudio=()=>sound.start(cfg);stop.pauseAudio=sound.pause;
        stop.compare=value=>{
            compare=value;
            if(!base)return;
            if(value){ctx.clearRect(0,0,base.width,base.height);ctx.drawImage(base,0,0);}
            else {previous=-Infinity;plain=false;paint(time);}
        };
        stop.update=next=>{cfg=rippleConfig(next);previous=-Infinity;updateMask();};
        stop.renderer=()=>gpu?'WebGL':'Canvas';
    }
    if(resource.isPreloaded||!img||!config.imgSrc)ready();
    else {
        img.onload=ready;img.onerror=ready;
        if(!String(config.imgSrc).startsWith('data:')&&location.protocol!=='file:')img.crossOrigin='anonymous';
        img.src=config.imgSrc;
    }
    return stop;
}

export function mount(canvas, ctx, config) {
    return runRipple(canvas, ctx, config);
}

export function runRipple(canvas, ctx, config) {
    if(config?.version===2)return mountWater(canvas,ctx,config);
    return mountPlannerTimedEffect(plannerUntimedMount, canvas, ctx, config);
}
