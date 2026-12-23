// effects/darken-engine.js

import { createEffectImage, mountPlannerTimedEffect, plannerEffectDuration } from './effect-media.js';

function plannerUntimedMount(canvas, ctx, config) {
    let active = true;
    let baseImage = null;
    let loaded = false;
    let animationId = null;
    let startTimeStamp = null;

    // Default Config
    const cfg = {
        imgSrc: '',
        startTime: 0,
        duration: 5000,
        yoyo: false,        // Animate back?
        resetAtEnd: false,  // <-- NEW: Snap back?

        zoomStart: 1.0,
        zoomEnd: 1.2,

        driftX: 0,
        driftY: 0,

        darknessStart: 0.0,
        darknessEnd: 0.5,

        vignette: 0.5,

        ...config
    };
    const imageResource = createEffectImage(cfg, cfg.imgSrc);
    baseImage = imageResource.image;

    // 1. Load Image
    if (cfg.imgSrc) {
        const markImageReady = () => {
            loaded = true;
            canvas.width = baseImage.width;
            canvas.height = baseImage.height;
            if (cfg.onResize) cfg.onResize(canvas);

            animationId = requestAnimationFrame(loop);
        };
        if (imageResource.isPreloaded) {
            markImageReady();
        } else {
            baseImage.crossOrigin = "Anonymous";
            baseImage.onload = markImageReady;
            baseImage.src = cfg.imgSrc;
        }
    }

    function loop(timestamp) {
        if (!active) return;
        if (!startTimeStamp) startTimeStamp = timestamp;

        const w = canvas.width;
        const h = canvas.height;

        // 1. Calculate Progress
        let timePassed = timestamp - startTimeStamp;
        let progress = 0;

        if (timePassed > cfg.startTime) {
            let t = (timePassed - cfg.startTime) / cfg.duration;

            if (t >= 1) {
                // Time is up
                if (cfg.yoyo) {
                    progress = 0; // Yoyo finishes at 0
                } else if (cfg.resetAtEnd) {
                    progress = 0; // SNAP back to start
                } else {
                    progress = 1; // Stay at end state
                }
            } else {
                // Animation in progress
                if (cfg.yoyo) {
                    // Yoyo Logic (0 -> 1 -> 0)
                    if (t <= 0.5) {
                        progress = t * 2;
                    } else {
                        progress = 1 - ((t - 0.5) * 2);
                    }
                } else {
                    // Normal Logic (0 -> 1)
                    progress = t;
                }
            }
        }

        // 2. Clear
        ctx.clearRect(0, 0, w, h);

        if (loaded) {
            // 3. Zoom & Pan Math
            const scale = cfg.zoomStart + (cfg.zoomEnd - cfg.zoomStart) * progress;
            const dx = cfg.driftX * progress;
            const dy = cfg.driftY * progress;

            const sw = w / scale;
            const sh = h / scale;
            const sx = (w - sw) / 2 + dx;
            const sy = (h - sh) / 2 + dy;

            ctx.drawImage(baseImage, sx, sy, sw, sh, 0, 0, w, h);
        }

        // 4. Darkness Overlay
        const currentDarkness = cfg.darknessStart + (cfg.darknessEnd - cfg.darknessStart) * progress;

        if (currentDarkness > 0) {
            const safeAlpha = Math.max(0, Math.min(1, currentDarkness));
            ctx.fillStyle = `rgba(0, 0, 0, ${safeAlpha})`;
            ctx.fillRect(0, 0, w, h);
        }

        // 5. Vignette
        if (cfg.vignette > 0) {
            const radius = Math.sqrt(w * w + h * h) / 1.5;
            const grad = ctx.createRadialGradient(w / 2, h / 2, w / 4, w / 2, h / 2, radius);
            grad.addColorStop(0, "rgba(0,0,0,0)");
            grad.addColorStop(1, `rgba(0,0,0,${cfg.vignette})`);
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, w, h);
        }

        animationId = requestAnimationFrame(loop);
    }

    return () => {
        active = false;
        cancelAnimationFrame(animationId);
    };
}

// Versioned so saved Darken effects retain their original timing and framing.
export const SPOTLIGHT_PIXELS=445000;
export const SPOTLIGHT_LIMIT=6;
const MASK_PIXELS=65536, STAMP=144, FPS=30;
export const LIGHT_PRESETS=Object.freeze({
    spotlight:{name:'Spotlight',start:[.28,.52,21,100],end:[.72,.44,26,100],dark:78},
    flashlight:{name:'Flashlight',kind:'beam',start:[.22,.58,18,95],end:[.73,.35,24,100],dark:92,tint:'warm',angle:24},
    candle:{name:'Candlelight',start:[.5,.58,33,84],end:[.5,.56,36,95],dark:87,tint:'amber',softness:86,flicker:'candle',mode:'continuous'},
    moon:{name:'Moonlight',start:[.28,.25,47,60],end:[.6,.37,54,70],dark:80,tint:'cool',aspect:125,softness:92},
    window:{name:'Window Light',kind:'window',start:[.32,.46,51,88],end:[.58,.55,54,100],dark:61,tint:'warm',angle:-15,aspect:140,softness:22},
    blinds:{name:'Venetian Blinds',kind:'blinds',start:[.39,.42,68,89],end:[.56,.62,68,93],dark:70,tint:'warm',angle:-13,aspect:165,softness:19},
    shadow:{name:'Passing Shadow',kind:'shadow',start:[-.34,.5,22,90],end:[1.34,.5,22,90],dark:72,angle:20,softness:58},
    mystery:{name:'Mystery',start:[.5,.5,4,0],end:[.5,.5,42,100],dark:99,softness:40},
    focus:{name:'Cinematic Focus',start:[.36,.46,24,100],end:[.62,.47,30,100],dark:58,blur:10,aspect:124},
    out:{name:'Lights Out',darkStart:0,dark:100},
    guided:{name:'Guided Spotlight',guided:true,path:[.22,.55,.5,.3,.78,.55],start:[.22,.55,19,100],end:[.78,.55,19,100],dark:78},
    sunrise:{name:'Sunrise',kind:'sun',start:[-.16,.85,38,64],end:[.32,.18,110,100],darkStart:91,dark:10,
        color:'#ffae50',colorStrength:48,aspect:145,softness:98,tint:'neutral'},
    rays:{name:'Light Rays',kind:'rays',start:[.78,-.1,71,92],end:[.65,-.065,77,95],angle:29,
        color:'#fff0bc',colorStrength:42,dust:true,dark:48,mode:'continuous'},
    shimmer:{name:'Shimmer',kind:'shimmer',start:[-.28,.5,12,94],end:[1.28,.5,12,94],angle:16,
        color:'#fffdeb',colorStrength:60,dark:12,softness:75}
});
const limit=(v,min,max,fallback)=>Number.isFinite(v)?Math.max(min,Math.min(max,v)):fallback;
const oneOf=(v,set,def)=>set.includes(v)?v:def;
const number=(v,min,max,d)=>limit(typeof v==='string'&&v.trim()?Number(v):v,min,max,d);
function coordinates(points,max){
    const arr=[];
    if(Array.isArray(points))for(let i=0;i+1<points.length&&i<max;i+=2){
        if(Number.isFinite(points[i])&&Number.isFinite(points[i+1]))arr.push(limit(points[i],0,1,0),limit(points[i+1],0,1,0));
    }
    return arr;
}
function endpoint(v,def){
    return [number(v?.[0],-.6,1.6,def[0]),number(v?.[1],-.6,1.6,def[1]),
        number(v?.[2],2,150,def[2]),number(v?.[3],0,100,def[3])];
}
export function spotlightLight(input={}){
    const v=input||{},d=LIGHT_PRESETS.spotlight;
    const path=coordinates(v.path,v.guided===true?48:256);
    const onAt=number(v.onAt,0,86400,0),offAt=number(v.offAt,0,86400,0);
    const start=endpoint(v.start,d.start),end=endpoint(v.end,d.end);
    if(path.length>=4){
        path[0]=start[0];path[1]=start[1];path[path.length-2]=end[0];path[path.length-1]=end[1];
    }
    return {kind:oneOf(v.kind,['spot','beam','window','blinds','shadow','sun','rays','shimmer'],'spot'),start,end,
        path:path.length>=4?path:[],guided:v.guided===true&&path.length>=4,
        pause:number(v.pause,0,85,52),lock:v.lock===true,dust:v.dust===true,
        color:typeof v.color==='string'&&/^#[0-9a-f]{6}$/i.test(v.color)?v.color:'#fff1cb',
        colorStrength:number(v.colorStrength,0,100,0),onAt,offAt:offAt>onAt?offAt:0,
        switchStyle:oneOf(v.switchStyle,['instant','fade','flicker'],'fade'),
        aspect:number(v.aspect,10,1000,100),angle:number(v.angle,-180,180,0),
        softness:number(v.softness,0,100,47),flicker:oneOf(v.flicker,['off','candle','bulb','pulse'],'off'),
        flickerStrength:number(v.flickerStrength,0,100,45)};
}
export function spotlightSettings(input={}){
    const v=input||{};
    const preset=typeof v.preset==='string'&&Object.hasOwn(LIGHT_PRESETS,v.preset)?v.preset:'spotlight';
    const d=LIGHT_PRESETS[preset];
    const lights=(Array.isArray(v.lights)?v.lights.slice(0,SPOTLIGHT_LIMIT):preset==='out'?[]:[d]).map(spotlightLight);
    const strokes=[];
    if(Array.isArray(v.strokes))for(const s of v.strokes.slice(0,48)){
        const points=coordinates(s?.points,500);
        if(points.length)strokes.push({points,size:number(s.size,1,60,14),erase:s.erase===true});
    }
    return {spotlightVersion:1,preset,lights,strokes,mode:oneOf(v.mode,['once','return','continuous'],d.mode||'once'),
        startDelay:number(v.startDelay,0,86400,0),duration:number(v.duration,.1,86400,5),period:number(v.period,1,60,7),
        fitSlide:v.fitSlide===true,keepUntilSlideEnd:v.keepUntilSlideEnd!==false,keepFinal:v.keepFinal!==false,reverse:v.reverse===true,
        darkStart:number(v.darkStart,0,100,d.darkStart??d.dark),darkEnd:number(v.darkEnd,0,100,d.dark),
        tint:oneOf(v.tint,['neutral','warm','amber','cool'],d.tint||'neutral'),
        blur:number(v.blur,0,20,d.blur||0),vignette:number(v.vignette,0,100,0),
        zoomStart:number(v.zoomStart,1,3,1),zoomEnd:number(v.zoomEnd,1,3,1),
        driftX:number(v.driftX,-500,500,0),driftY:number(v.driftY,-500,500,0)};
}
export function editDarken(v={}){
    if(v.spotlightVersion===1)return spotlightSettings(v);
    if(!['darknessStart','darknessEnd','startTime','zoomStart','zoomEnd','driftX','driftY','vignette','yoyo','resetAtEnd'].some(k=>k in v))
        return spotlightSettings(v);
    return spotlightSettings({preset:'out',lights:[],startDelay:(v.startTime??0)/1000,
        duration:(v.duration??5000)/1000,mode:v.yoyo?'return':'once',keepFinal:!v.resetAtEnd,
        darkStart:(v.darknessStart??0)*100,darkEnd:(v.darknessEnd??.5)*100,vignette:(v.vignette??.5)*100,
        zoomStart:v.zoomStart,zoomEnd:v.zoomEnd??1.2,driftX:v.driftX,driftY:v.driftY});
}

export function spotlightPhase(c,t,linear=false){
    const elapsed=Math.max(0,t-c.startDelay);
    let p=limit(elapsed/c.duration,0,1,0);
    if(c.mode==='continuous')p=linear?1-Math.abs(2*((elapsed/c.period)%1)-1):.5-.5*Math.cos(2*Math.PI*elapsed/c.period);
    else{
        if(c.mode==='return')p=1-Math.abs(2*p-1);
        if(!c.keepFinal&&t>=c.startDelay+c.duration)p=0;
        if(!linear)p=p*p*(3-2*p);
    }
    return c.reverse?1-p:p;
}
// Switch times are measured from the end of the scene delay. They stay
// chronological when the user reverses motion or repeats a movement.
export function switchLevel(l,t){
    if(t<l.onAt||(l.offAt&&t>=l.offAt))return 0;
    if(l.switchStyle==='instant'||(!l.onAt&&!l.offAt))return 1;
    const fade=Math.min(.45,l.offAt?(l.offAt-l.onAt)/2:Infinity);
    const distance=Math.min(l.onAt?t-l.onAt:Infinity,l.offAt?l.offAt-t:Infinity);
    if(distance>=fade)return 1;
    const u=distance/fade;
    if(l.switchStyle==='flicker'){
        const dim=u<.12||(u>.24&&u<.33)||(u>.52&&u<.63);
        return dim ? .07 : 1;
    }
    return u*u*(3-2*u);
}

// x and y are offsets in normalized picture coordinates, including drift.
export function lightCamera(c,p,width,height,out={}){
    const z=c.zoomStart+(c.zoomEnd-c.zoomStart)*p;
    out.z=z;out.x=(1-z)*.5-c.driftX*p*z/width;out.y=(1-z)*.5-c.driftY*p*z/height;
    return out;
}
export function lightTrack(l,w,h){
    const a=l.path,dist=[0];
    for(let i=2;i<a.length;i+=2)dist.push(dist.at(-1)+Math.hypot((a[i]-a[i-2])*w,(a[i+1]-a[i-1])*h));
    return dist;
}
export function lightPose(l,dist,p,t,index,out){
    const a=l.start,b=l.end,line=l.path;
    out.x=a[0]+(b[0]-a[0])*p;out.y=a[1]+(b[1]-a[1])*p;
    if(l.guided&&line.length>=4){
        // Equal time for each stop, including both endpoints, even on uneven paths.
        const n=line.length/2,hold=l.pause/100/n,travel=(1-l.pause/100)/(n-1);
        const i=Math.min(n-2,Math.floor(p/(hold+travel))),k=i*2;
        const u=Math.max(0,Math.min(1,(p-i*(hold+travel)-hold)/travel));
        const q=u*u*(3-2*u);
        out.x=line[k]+(line[k+2]-line[k])*q;
        out.y=line[k+1]+(line[k+3]-line[k+1])*q;
    }else if(line.length>=4&&dist.at(-1)>0){
        const at=p*dist.at(-1);
        let i=1;
        while(i<dist.length-1&&dist[i]<at)i++;
        const u=(at-dist[i-1])/(dist[i]-dist[i-1]||1),k=i*2;
        out.x=line[k-2]+(line[k]-line[k-2])*u;
        out.y=line[k-1]+(line[k+1]-line[k-1])*u;
    }
    out.radius=(a[2]+(b[2]-a[2])*p)/100;
    let f=0;
    if(l.flicker!=='off'){
        const s=t+index*2.3;
        if(l.flicker==='candle')f=.25+.12*Math.sin(s*11)+.08*Math.sin(s*19.3)+.05*Math.cos(s*7.1);
        if(l.flicker==='pulse')f=.35-.35*Math.cos(2.85*s);
        if(l.flicker==='bulb')f=.06+.7*Math.pow(Math.max(0,Math.sin(s*3.4+.6*Math.sin(s*2))),12);
        f*=l.flickerStrength/100;
        if(l.flicker==='candle')out.radius*=1.04-.27*f;
    }
    out.alpha=(a[3]+(b[3]-a[3])*p)/100*(1-f);
    return out;
}
export function lightBrush(g,strokes,w,h){
    g.save();g.lineJoin=g.lineCap='round';g.strokeStyle='#fff';
    for(const s of strokes){
        g.globalCompositeOperation=s.erase?'destination-out':'source-over';
        g.lineWidth=s.size*Math.min(w,h)/100;g.beginPath();
        g.moveTo(s.points[0]*w,s.points[1]*h);
        for(let i=2;i<s.points.length;i+=2)g.lineTo(s.points[i]*w,s.points[i+1]*h);
        if(s.points.length===2)g.lineTo(s.points[0]*w+.01,s.points[1]*h);
        g.stroke();
    }
    g.restore();
}
function surface(doc,w,h){
    const el=doc.createElement('canvas');el.width=w;el.height=h;return el;
}
export function spotlightSize(w,h,pixels=SPOTLIGHT_PIXELS){
    w=number(w,1,100000,960);h=number(h,1,100000,540);
    const scale=Math.min(1,Math.sqrt(pixels/(w*h)),4096/w,4096/h);
    return {width:Math.max(1,Math.floor(w*scale)),height:Math.max(1,Math.floor(h*scale))};
}
// Bake the shafts once. Playback only moves the stamp and the small dust motes.
function sunbeams(g,soft){
    const gradient=g.createLinearGradient(0,0,0,STAMP);
    gradient.addColorStop(0,'transparent');gradient.addColorStop(.085,'white');
    gradient.addColorStop(.38,'#ffffffbe');
    gradient.addColorStop(1,'transparent');
    g.fillStyle=gradient;g.filter='blur('+(soft*2.3+.35)+'px)';
    for(const [offset,width,strength] of [[0,68,.2],[-49,8,.58],[-28,13,.91],[-10,3,.7],[6,7,.52],[28,10,.94],[52,4,.7]]){
        const mid=STAMP/2;
        g.globalAlpha=strength;g.beginPath();
        g.moveTo(mid+(offset-width)*.12,0);g.lineTo(mid+(offset+width)*.12,0);
        g.lineTo(mid+offset+width,STAMP);g.lineTo(mid+offset-width,STAMP);
        g.closePath();g.fill();
    }
    g.filter='none';g.globalAlpha=1;
}
function dustMotes(g,rx,ry,t,alpha,color){
    g.fillStyle=color;
    for(let i=0;i<20;i++){
        const a=i*8.31+t*.67,y=.1+.81*((i*.618)%1)+.04*Math.sin(a);
        const x=(.68*Math.sin(i*14.72)+.055*Math.cos(a))*y;
        g.globalAlpha=alpha*(.52+.38*Math.cos(a*1.7));
        g.beginPath();g.arc(rx*x,ry*2*y,Math.max(.55,ry*(.002+i%3*.0015)),0,Math.PI*2);g.fill();
    }
}
function lightStamp(doc,l){
    const tile=surface(doc,STAMP,STAMP),g=tile.getContext('2d'),r=STAMP/2;
    const soft=l.softness/100;
    if(l.kind==='rays')sunbeams(g,soft);
    else if(l.kind==='shimmer'){
        const shine=g.createLinearGradient(0,0,STAMP,0);
        const edge=.48-soft*.4;
        shine.addColorStop(0,'transparent');shine.addColorStop(edge,'#ffffff44');
        shine.addColorStop(.5,'white');shine.addColorStop(1-edge,'#ffffff44');shine.addColorStop(1,'transparent');
        g.fillStyle=shine;g.fillRect(0,0,STAMP,STAMP);
    }else if(l.kind==='window'||l.kind==='blinds'){
        const blinds=l.kind==='blinds',rows=blinds?12:2,cols=blinds?1:3;
        const dx=116/cols,dy=116/rows;
        g.fillStyle='white';g.filter='blur('+(soft*(blinds?3.6:6))+ 'px)';
        g.beginPath();
        for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){
            g.rect(14+i*dx,14+j*dy,dx-(blinds?0:3.3),dy-(blinds?4.4:4));
        }
        g.fill();
    }else{
        const shade=l.kind==='shadow';
        const grad=shade?g.createLinearGradient(0,0,STAMP,0):g.createRadialGradient(r,r,0,r,r,r);
        if(shade){
            grad.addColorStop(0,'transparent');grad.addColorStop(.015+soft*.44,'white');
            grad.addColorStop(.985-soft*.44,'white');grad.addColorStop(1,'transparent');
        }else{
            grad.addColorStop(0,'white');grad.addColorStop(.985-soft*.97,'white');
            grad.addColorStop(.997-soft*.42,'#ffffff60');grad.addColorStop(1,'transparent');
        }
        g.fillStyle=grad;g.fillRect(0,0,STAMP,STAMP);
    }
    if(l.colorStrength){
        g.globalCompositeOperation='source-in';g.fillStyle=l.color;g.fillRect(0,0,STAMP,STAMP);
    }
    return tile;
}


// Full-size surfaces are the output, source, softened source and light layer.
// Two small masks and six cached stamps keep the total below 2,073,600 pixels.
function flashlightBeam(doc){
    const image=surface(doc,96,176),g=image.getContext('2d');
    const beam=g.createLinearGradient(0,0,0,176);
    beam.addColorStop(0,'#ffffff11');beam.addColorStop(.24,'#ffffff60');
    beam.addColorStop(.6,'#ffffff40');beam.addColorStop(1,'transparent');
    g.fillStyle=beam;g.filter='blur(3.5px)';
    g.beginPath();g.moveTo(12,0);g.lineTo(45,176);g.lineTo(51,176);g.lineTo(84,0);
    g.closePath();g.fill();
    return image;
}
function mountSpotlight(canvas,ctx,config){
    const doc=canvas.ownerDocument||document,preview=!!config.spotlightPreview;
    const clock=preview?null:config.playbackClock;
    const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    let c=spotlightSettings(config),source,blurred,work,mask,painted,resource,shade,beam;
    let disposed=false,ready=false,playing=!preview,epoch=0,time=0,last=-Infinity,hiddenAt=null,frame=null,timer=null;
    let blurKey=-1,strokeKey='',naturalWidth=1,naturalHeight=1;
    const stamps=[],tracks=[],poses=[],camera={};
    const end=()=>c.startDelay+c.duration;
    const follow=()=>c.mode==='continuous'?c.keepUntilSlideEnd:c.fitSlide;
    const indefinite=()=>!preview&&c.mode==='continuous'&&c.keepUntilSlideEnd&&!(clock?.getDuration?.(true)>0);
    const tint={neutral:null,warm:'#ffbb5f32',amber:'#ff902852',cool:'#77baff55'};
    const night={neutral:'#02050e',warm:'#110b0a',amber:'#160903',cool:'#061533'};

    function prepare(){
        if(!ready)return;
        const w=source.width,h=source.height;
        if(blurKey!==c.blur){
            blurKey=c.blur;
            const b=blurred.getContext('2d');b.clearRect(0,0,w,h);
            if(c.blur){
                b.save();b.filter='blur('+c.blur*Math.min(w,h)/540+'px)';
                b.drawImage(source,0,0);b.filter='none';
                b.globalCompositeOperation='destination-over';b.fillStyle=night.neutral;b.fillRect(0,0,w,h);
                b.globalCompositeOperation='destination-in';b.drawImage(source,0,0);b.restore();
            }
        }
        const key=JSON.stringify(c.strokes);
        if(key!==strokeKey){
            strokeKey=key;
            const p=painted.getContext('2d');
            p.clearRect(0,0,painted.width,painted.height);
            lightBrush(p,c.strokes,painted.width,painted.height);
        }
        for(let i=0;i<c.lights.length;i++){
            const l=c.lights[i],id=l.kind+':'+l.softness+':'+(l.colorStrength?l.color:'');
            if(stamps[i]?.id!==id){
                if(stamps[i])stamps[i].tile.width=stamps[i].tile.height=1;
                stamps[i]={id,tile:lightStamp(doc,l)};
            }
            tracks[i]=lightTrack(l,w,h);poses[i]??={};
        }
        while(stamps.length>c.lights.length){const old=stamps.pop().tile;old.width=old.height=1;}
        tracks.length=c.lights.length;
    }
    function illuminate(g,l,i,w,h,camera,seconds,strength){
        const pose=poses[i];
        const r=Math.min(w,h)*pose.radius*(l.lock?camera.z:1);
        let rx=r*l.aspect/100,ry=r;
        g.save();
        const x=l.lock?camera.x+pose.x*camera.z:pose.x;
        const y=l.lock?camera.y+pose.y*camera.z:pose.y;
        g.translate(x*w,y*h);g.rotate(l.angle*Math.PI/180);
        g.globalAlpha=pose.alpha*strength;
        if(l.kind==='shadow'){
            g.globalCompositeOperation='destination-out';ry=2*Math.hypot(w,h);
        }else if(l.kind==='shimmer')ry=2*Math.hypot(w,h);
        else if(l.kind==='window'||l.kind==='blinds'){
            g.transform(1,0,-.23,1,0,0);
        }else if(l.kind==='beam'){
            g.drawImage(beam,-rx*1.2,0,rx*2.4,r*4.4);
        }
        if(l.kind==='rays'){
            g.drawImage(stamps[i].tile,-rx,0,2*rx,2*ry);
            if(l.dust)dustMotes(g,rx,ry,seconds,pose.alpha*strength,l.colorStrength?l.color:'white');
        }else g.drawImage(stamps[i].tile,-rx,-ry,2*rx,2*ry);
        g.restore();
    }
    function render(p,seconds,original=false,elapsed=null,linear=p){
        const {width:w,height:h}=source,m=mask.getContext('2d'),g=work.getContext('2d');
        const mw=mask.width,mh=mask.height;
        ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
        ctx.clearRect(0,0,w,h);
        if(original){ctx.drawImage(source,0,0);ctx.restore();return;}
        lightCamera(c,p,naturalWidth,naturalHeight,camera);
        const z=camera.z,x=camera.x*w,y=camera.y*h;
        const darkness=(c.darkStart+(c.darkEnd-c.darkStart)*p)/100;
        ctx.drawImage(c.blur?blurred:source,x,y,w*z,h*z);
        ctx.globalCompositeOperation='source-atop';ctx.globalAlpha=darkness;
        ctx.fillStyle=darkness===1?'#000':night[c.tint];ctx.fillRect(0,0,w,h);
        if(c.vignette){ctx.globalAlpha=c.vignette/100;ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);}
        if(c.lights.length||c.strokes.length){
            m.clearRect(0,0,mw,mh);
            let shadows=false,colored=false;
            for(let i=0;i<c.lights.length;i++){
                const l=c.lights[i],pose=lightPose(l,tracks[i],l.guided?linear:p,seconds,i,poses[i]);
                if(elapsed!==null)pose.alpha*=switchLevel(l,elapsed);
                if(l.colorStrength&&l.kind!=='shadow'&&pose.alpha>0)colored=true;
            }
            for(let i=0;i<c.lights.length;i++){
                const l=c.lights[i];if(l.kind!=='shadow')continue;
                if(!shadows){m.fillStyle='white';m.fillRect(0,0,mw,mh);shadows=true;}
                illuminate(m,l,i,mw,mh,camera,seconds,1);
            }
            for(let i=0;i<c.lights.length;i++){
                const l=c.lights[i];if(l.kind==='shadow')continue;
                illuminate(m,l,i,mw,mh,camera,seconds,1);
            }
            if(c.strokes.length)m.drawImage(painted,x*mw/w,y*mh/h,mw*z,mh*z);
            // Crossfade premultiplied layers to keep the foreground alpha intact.
            ctx.globalAlpha=1;ctx.globalCompositeOperation='destination-out';ctx.drawImage(mask,0,0,w,h);
            g.save();g.clearRect(0,0,w,h);g.drawImage(source,x,y,w*z,h*z);
            if(tint[c.tint]){
                g.globalCompositeOperation='source-atop';g.fillStyle=tint[c.tint];g.fillRect(0,0,w,h);
            }
            g.globalCompositeOperation='destination-in';g.drawImage(mask,0,0,w,h);g.restore();
            ctx.globalCompositeOperation='lighter';ctx.drawImage(work,0,0);
            // The first pass used only stamp alpha. Reuse that mask for local
            // colors so overlaps blend and transparent foreground edges stay intact.
            if(colored){
                m.clearRect(0,0,mw,mh);
                for(let i=0;i<c.lights.length;i++){
                    const l=c.lights[i];
                    if(!l.colorStrength||l.kind==='shadow')continue;
                    const strength=l.colorStrength/100*(l.kind==='sun'?1-.76*p:1);
                    illuminate(m,l,i,mw,mh,camera,seconds,strength);
                }
                ctx.globalCompositeOperation='source-atop';ctx.drawImage(mask,0,0,w,h);
            }
        }
        ctx.restore();
    }
    function draw(t){
        if(disposed||!ready)return;
        time=limit(t,0,indefinite()?Infinity:end(),0);
        const still=!preview&&reduced?.matches,at=still?end():time;
        const p=spotlightPhase(c,at),elapsed=Math.max(0,at-c.startDelay);
        render(p,c.reverse?(c.mode==='continuous'?c.period/2:c.duration)-elapsed:elapsed,false,elapsed,spotlightPhase(c,at,true));
        config.onSpotlightTime?.(time,playing);
    }
    function cancel(){
        if(frame!==null)cancelAnimationFrame(frame);
        if(timer!==null)clearTimeout(timer);
        frame=timer=null;
    }
    function schedule(wait=0){
        if(disposed||!playing||!ready||doc.hidden||frame!==null||timer!==null)return;
        if(wait>.04)timer=setTimeout(wake,Math.min(clock ? .16 : 60,wait)*1000);
        else frame=requestAnimationFrame(tick);
    }
    function wake(){timer=null;schedule();}
    function tick(now){
        frame=null;
        if(disposed||!playing||doc.hidden)return;
        if(now-last<1000/FPS-.5){schedule();return;}
        last=now;
        if(clock?.isRunning?.()===false){schedule(.1);return;}
        const t=clock?.getTime?clock.getTime(now,true):(now-epoch)/1000;
        if(follow()&&clock){
            const duration=clock.getDuration?.(true);
            if(Number.isFinite(duration)&&duration>0)c.duration=Math.max(.1,duration-c.startDelay);
        }
        if(t<c.startDelay){
            if(time>c.startDelay)draw(t);
            time=Math.max(0,t);config.onSpotlightTime?.(time,true);
            schedule(preview?0:c.startDelay-t);return;
        }
        if((t>=end()&&!indefinite())||(!preview&&reduced?.matches)){
            playing=false;draw(end());return;
        }
        if(t!==time)draw(t);
        schedule();
    }
    function play(offset=0){
        if(disposed)return;
        cancel();playing=true;last=-Infinity;
        const wait=clock||preview?0:number(config.playbackStartDelayMs,0,60000,0);
        epoch=performance.now()-offset*1000+wait;
        draw(offset);
        if(!preview&&reduced?.matches){playing=false;return;}
        schedule(!preview&&!clock?c.startDelay+wait/1000-offset:0);
    }
    function pause(){playing=false;cancel();config.onSpotlightTime?.(time,false);}
    function visibility(){
        if(doc.hidden){hiddenAt=performance.now();cancel();}
        else{
            if(hiddenAt!==null)epoch+=performance.now()-hiddenAt;
            hiddenAt=null;schedule();
        }
    }
    function loaded(ok){
        if(disposed)return;
        const img=resource?.image;
        if(img&&!resource.isPreloaded)img.onload=img.onerror=null;
        naturalWidth=ok?img.naturalWidth||img.width:960;naturalHeight=ok?img.naturalHeight||img.height:540;
        const {width:w,height:h}=spotlightSize(naturalWidth,naturalHeight),size=spotlightSize(w,h,MASK_PIXELS);
        canvas.width=w;canvas.height=h;
        source=surface(doc,w,h);blurred=surface(doc,w,h);work=surface(doc,w,h);
        mask=surface(doc,size.width,size.height);painted=surface(doc,size.width,size.height);
        if(ok)source.getContext('2d').drawImage(img,0,0,w,h);
        else config.onError?.();
        shade=ctx.createRadialGradient(w/2,h/2,w/4,w/2,h/2,Math.hypot(w,h)/1.5);
        shade.addColorStop(0,'transparent');shade.addColorStop(1,'black');
        beam=flashlightBeam(doc);
        resource=null;ready=true;prepare();config.onResize?.(canvas);
        if(playing)play(time);else draw(time);
        config.onReady?.();
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;cancel();doc.removeEventListener('visibilitychange',visibility);
        if(resource?.image&&!resource.isPreloaded)resource.image.onload=resource.image.onerror=null;
        for(const layer of [source,blurred,work,mask,painted,beam,...stamps.map(s=>s.tile)])if(layer)layer.width=layer.height=1;
        stamps.length=tracks.length=0;
        source=blurred=work=mask=painted=resource=shade=beam=null;
    }
    cleanup.restart=settings=>{
        if(disposed)return;
        c=spotlightSettings({...c,...settings});prepare();play(0);
    };
    cleanup.seek=t=>{if(!disposed){pause();draw(t);}};
    cleanup.pause=pause;cleanup.play=play;
    cleanup.camera=p=>lightCamera(c,p,naturalWidth,naturalHeight);
    cleanup.inspect=()=>{if(!disposed&&ready){pause();render(0,0,true);}};
    cleanup.edit=(settings,p)=>{
        if(disposed||!ready)return;
        pause();c=spotlightSettings(settings);prepare();render(p,p*c.duration);
    };
    cleanup.getDiagnostics=()=>({pixels:ready&&!disposed?source.width*source.height*4+mask.width*mask.height*2+beam.width*beam.height+stamps.length*STAMP*STAMP:0,
        playing,frameScheduled:frame!==null,timerScheduled:timer!==null});
    doc.addEventListener('visibilitychange',visibility);
    resource=preview&&typeof config.sample?.getContext==='function'?{image:config.sample,isPreloaded:true}:
        config.imgSrc?createEffectImage(config,config.imgSrc):null;
    if(!resource?.image)loaded(false);
    else if(resource.isPreloaded)loaded(true);
    else{
        resource.image.onload=()=>loaded(true);resource.image.onerror=()=>loaded(false);
        resource.image.src=config.imgSrc;
    }
    return cleanup;
}

export function mount(canvas, ctx, config) {
    return runDarken(canvas, ctx, config);
}

export function runDarken(canvas, ctx, config) {
    if(config?.spotlightVersion===1)return mountSpotlight(canvas,ctx,config);
    return mountPlannerTimedEffect(plannerUntimedMount, canvas, ctx, config);
}
