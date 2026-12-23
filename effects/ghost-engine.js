// effects/ghost-engine.js

import { createEffectImage, mountPlannerTimedEffect, plannerEffectDuration } from './effect-media.js';

function plannerUntimedMount(canvas, ctx, config) {
    let active = true;
    let animationId = null;
    let baseImage = null;
    let imageReady = false;
    let time = 0;

    // Default Config
    const cfg = {
        imgSrc: '',
        opacity: 0.5,       // How visible is the ghost?
        blendMode: 'screen',// 'screen', 'overlay', 'source-over', 'lighter'

        driftX: 20,         // Max horizontal drift (pixels)
        driftY: 0,          // Max vertical drift (pixels)

        scalePulse: 0.05,   // How much it zooms in/out (0.05 = 5%)
        speed: 2,           // Speed of the movement

        mirror: false,      // If true, flips the ghost (Reflection style)

        ...config
    };
    const imageResource = createEffectImage(cfg, cfg.imgSrc);
    baseImage = imageResource.image;

    // 1. Load Image
    if (cfg.imgSrc) {
        const markImageReady = () => {
            if (!active) return;
            imageReady = true;
            canvas.width = baseImage.width;
            canvas.height = baseImage.height;
            if (cfg.onResize) cfg.onResize(canvas);
        };
        if (imageResource.isPreloaded) {
            markImageReady();
        } else {
            baseImage.crossOrigin = "Anonymous";
            baseImage.onload = markImageReady;
            baseImage.src = cfg.imgSrc;
        }
    }

    function loop() {
        if (!active) return;

        // Update Time
        time += 0.01 * cfg.speed;

        const w = canvas.width;
        const h = canvas.height;

        // 1. Clear & Draw Main Image (The "Real" World)
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1.0;
        ctx.clearRect(0, 0, w, h);

        if (imageReady) {
            ctx.drawImage(baseImage, 0, 0, w, h);

            // 2. Calculate Ghost Position
            // We use Sine waves to make it "float"
            const offsetX = Math.sin(time) * cfg.driftX;
            const offsetY = Math.cos(time * 0.7) * cfg.driftY; // 0.7 makes it out of sync with X
            const scale = 1 + (Math.sin(time * 1.5) * cfg.scalePulse);

            // 3. Draw The Ghost (The "Memory")
            ctx.save(); // Save current state

            // Set Blend Mode
            ctx.globalCompositeOperation = cfg.blendMode;
            ctx.globalAlpha = cfg.opacity;

            // Move to center to handle scaling correctly
            ctx.translate(w / 2, h / 2);

            // Apply Transformations
            ctx.translate(offsetX, offsetY);
            ctx.scale(scale, scale);

            if (cfg.mirror) {
                ctx.scale(-1, 1); // Flip horizontally
            }

            // Draw image centered at (0,0)
            ctx.drawImage(baseImage, -w / 2, -h / 2, w, h);

            ctx.restore(); // Restore state
        }

        animationId = requestAnimationFrame(loop);
    }

    animationId = requestAnimationFrame(loop);

    return () => {
        active = false;
        cancelAnimationFrame(animationId);
    };
}

// Versioned settings keep existing Ghost projects on their original renderer.
// Maximum with a cutout: output 700k, two 480k source buffers, six
// 64k rainbow sprites and one 48x48 sparkle. No per-frame pixel reads.
const FPS=30, PIXELS=700000, MAX_COPIES=16;
const rainbow=['#ff496d','#ff972f','#ffdc49','#29ef9a','#36b6ff','#b483ff'];
export const ECHO_PRESETS=Object.freeze({
    trail:{name:'Motion Trail',copies:6,span:36,strength:62},
    speed:{name:'Super Speed',copies:16,span:30,strength:45,blur:5,easing:'linear',color:'#a8eaff',tone:'color'},
    dream:{name:'Dream',copies:4,span:46,strength:47,blur:14,float:6,pulse:6,mode:'continuous',tone:'color',color:'#e8d5ff'},
    memory:{name:'Memory',copies:4,span:68,strength:69,blur:2,tone:'sepia',appearance:'out',linger:25},
    ghost:{name:'Ghost',copies:3,span:45,strength:40,float:8,pulse:8,blur:4,mode:'continuous',appearance:'both',tone:'color',color:'#b1fff3'},
    magic:{name:'Magic Trail',copies:9,span:48,strength:76,blur:8,tone:'glow',color:'#60f9ff'},
    rainbow:{name:'Rainbow Echo',copies:6,span:59,strength:87,tone:'rainbow'},
    freeze:{name:'Time Freeze',copies:4,span:100,strength:85,freeze:true,easing:'linear'},
    rise:{name:'Spirit Rise',copies:5,span:40,strength:55,blur:4,tone:'glow',color:'#f3d8ff',appearance:'out',linger:20},
    cinema:{name:'Cinematic Echo',copies:10,span:13,strength:23,blur:4,easing:'linear'},
    star:{name:'Shooting Star',copies:12,span:46,strength:65,blur:6,follow:true,tone:'glow',color:'#ffda66',
        sparkles:54,taper:18,easing:'linear',from:[.15,.77,23],to:[.84,.22,27]},
    butterfly:{name:'Butterfly Flight',copies:4,span:21,strength:34,follow:true,pulse:5,mode:'continuous',
        taper:55,points:[[.16,.65],[.35,.3],[.59,.59],[.83,.28]],from:[.16,.65,23],to:[.83,.28,25]},
    ball:{name:'Bouncing Ball',copies:5,span:13,strength:40,landing:'bounce',easing:'linear',taper:65,
        from:[.14,.22,21],to:[.85,.8,21]},
    distance:{name:'Into the Distance',copies:8,span:46,strength:41,landing:'soft',taper:142,
        from:[.23,.7,52],to:[.63,.27,9]}
});
const bound=(x,a,b,d)=>Number.isFinite(x)?Math.max(a,Math.min(b,x)):d;
const choose=(x,list,d)=>list.includes(x)?x:d;
function point(p,d){
    return [bound(p?.[0],0,1,d[0]),bound(p?.[1],0,1,d[1]),bound(p?.[2],5,250,d[2]),bound(p?.[3],0,100,d[3])];
}
export function echoSettings(input={}){
    const v=input||{},preset=typeof v.preset==='string'&&Object.hasOwn(ECHO_PRESETS,v.preset)?v.preset:'trail';
    const d=ECHO_PRESETS[preset],back=v.keepOriginal??(v.layerPlacement!=='foreground');
    const size=back?100:preset==='freeze'?21:preset==='speed'?29:36;
    const alpha=back?45:preset==='ghost'?76:100;
    const start=point(v.start,d.from?[...d.from,alpha]:preset==='rise'?[.5,back ? .58:.76,size,alpha]:[back ? .42:.2,.56,size,alpha]);
    const end=point(v.end,d.to?[...d.to,alpha]:preset==='rise'?[.5,back ? .38:.2,size*1.18,alpha]:[back ? .58:.8,.44,size,alpha]);
    const path=[];
    if(Array.isArray(v.path))for(let i=0;i+1<v.path.length&&i<256;i+=2){
        if(Number.isFinite(v.path[i])&&Number.isFinite(v.path[i+1]))path.push(bound(v.path[i],0,1,0),bound(v.path[i+1],0,1,0));
    }
    if(path.length<4)path.length=0;
    else{path[0]=start[0];path[1]=start[1];path[path.length-2]=end[0];path[path.length-1]=end[1];}
    const points=[];
    const anchors=Array.isArray(v.points)?v.points:d.points;
    if(!path.length&&anchors)for(const a of anchors.slice(0,24)){
        if(!Number.isFinite(a?.[0])||!Number.isFinite(a?.[1]))continue;
        points.push([bound(a[0],0,1,0),bound(a[1],0,1,0),bound(a[2],.25,4,1),bound(a[3],0,60,0)]);
    }
    if(points.length<2)points.length=0;
    else{
        if(!v.start)start.splice(0,2,points[0][0],points[0][1]);
        if(!v.end)end.splice(0,2,points.at(-1)[0],points.at(-1)[1]);
        points[0].splice(0,2,start[0],start[1]);points.at(-1).splice(0,2,end[0],end[1]);
    }
    const cutout=validCutout(v.cutout);
    const freeze=v.freeze===undefined?!!d.freeze:v.freeze===true;
    const fade=bound(v.linger,0,60,d.linger||0);
    const trailEnd=choose(v.trailEnd,['keep','fade','remove'],v.mode==='return'?'remove':fade&&!freeze?'fade':'keep');
    return {echoVersion:1,preset,start,end,path,points,cutout,
        follow:typeof v.follow==='boolean'?v.follow:!!d.follow,angle:bound(v.angle,-180,180,0),
        taper:bound(v.taper,5,240,d.taper||100),sparkles:Math.round(bound(v.sparkles,0,60,d.sparkles||0)),
        landing:choose(v.landing,['none','bounce','over','soft','spring'],d.landing||'none'),
        trailEnd,keepOriginal:back===true,stageRatio:v.stageRatio?bound(v.stageRatio,.05,20,0):0,
        copies:Math.round(bound(v.copies,1,MAX_COPIES,d.copies)),span:bound(v.span,1,100,d.span),strength:bound(v.strength,0,100,d.strength),
        freeze,linger:fade||20,
        blur:bound(v.blur,0,20,d.blur||0),pulse:bound(v.pulse,0,30,d.pulse||0),float:bound(v.float,0,25,d.float||0),
        tone:choose(v.tone,['natural','color','glow','rainbow','sepia'],d.tone||'natural'),
        color:typeof v.color==='string'&&/^#[0-9a-f]{6}$/i.test(v.color)?v.color:d.color||'#68e2ff',
        appearance:choose(v.appearance,['steady','in','out','both'],d.appearance||'steady'),
        blendMode:choose(v.blendMode,['source-over','screen','overlay','multiply','lighter'],'source-over'),mirror:v.mirror===true,
        easing:choose(v.easing,['smooth','linear','accelerate','slow'],d.easing||'smooth'),reverse:v.reverse===true,
        mode:choose(v.mode,['once','return','continuous'],d.mode||'once'),
        startDelay:bound(v.startDelay,0,86400,0),duration:bound(v.duration,.1,86400,5),period:bound(v.period,1,60,6),
        fitSlide:v.fitSlide===true,keepUntilSlideEnd:v.keepUntilSlideEnd!==false,keepFinal:v.keepFinal!==false};
}
export function editGhost(input={},foreground=false){
    if(input.echoVersion===1)return echoSettings(input);
    if(!['driftX','driftY','opacity','speed','scalePulse','mirror','blendMode'].some(k=>k in input))
        return echoSettings({...input,layerPlacement:foreground?'foreground':'background'});
    // The old effect always included the still original. Preserve that choice
    // on conversion and translate pixel drift after the picture has loaded.
    const opacity=100*bound(input.opacity,0,1,.5);
    return echoSettings({preset:'ghost',keepOriginal:true,mode:'continuous',appearance:'steady',
        strength:0,blur:0,pulse:100*bound(input.scalePulse,0,.3,.05),float:0,
        mirror:input.mirror,blendMode:input.blendMode,period:2*Math.PI/(.6*bound(input.speed,.1,10,2)),
        start:[.48,.5,100,opacity],end:[.52,.5,100,opacity]});
}
export function echoSize(w,h,pixels=PIXELS){
    w=bound(w,1,100000,960);h=bound(h,1,100000,540);
    const scale=Math.min(1,Math.sqrt(pixels/(w*h)),4096/w,4096/h);
    return {width:Math.max(1,Math.floor(w*scale)),height:Math.max(1,Math.floor(h*scale))};
}
export function echoTrack(path,w,h){
    const dist=[0];
    for(let i=2;i<path.length;i+=2)dist.push(dist.at(-1)+Math.hypot((path[i]-path[i-2])*w,(path[i+1]-path[i-1])*h));
    return dist;
}
// Each clicked point stores x, y, outgoing speed and pause in seconds.
// Sample a smooth curve once, then measure it in display pixels. Both the
// editor guide and every delayed pose use this same route.
const SUBDIVISIONS=14;
export function echoRoute(c,w,h){
    const points=c.points;
    if(!points.length)return {line:c.path,dist:echoTrack(c.path,w,h),legs:[]};
    const line=[points[0][0],points[0][1]],legs=[];
    for(let i=0;i<points.length-1;i++){
        const a=points[Math.max(0,i-1)],b=points[i],d=points[i+1],e=points[Math.min(points.length-1,i+2)];
        for(let k=1;k<=SUBDIVISIONS;k++){
            const u=k/SUBDIVISIONS,v=1-u;
            for(let j=0;j<2;j++){
                const value=b[j]+(d[j]-b[j])*u*u*(3-2*u)+.5*u*v*((d[j]-a[j])*v-(e[j]-b[j])*u);
                line.push(bound(value,0,1,b[j]));
            }
        }
    }
    const dist=echoTrack(line,w,h),total=dist.at(-1)||1;
    let weight=0,pauses=0;
    for(let i=0;i<points.length;i++){
        const from=dist[i*SUBDIVISIONS]/total,to=dist[(i+1)*SUBDIVISIONS]/total;
        pauses+=points[i][3];
        if(i===points.length-1)break;
        const amount=(to-from)/points[i][2];
        legs.push({from,to,amount,hold:points[i][3]});weight+=amount;
    }
    return {line,dist,legs,pauses,weight:weight||1};
}
function eased(u,easing){
    if(easing==='smooth')return u*u*(3-2*u);
    if(easing==='accelerate')return u*u;
    if(easing==='slow')return u*(2-u);
    return u;
}
function landingPhase(c,p){
    if(c.landing==='soft')p=1-(1-p)**2;
    if((c.landing==='over'||c.landing==='spring')&&p>.68){
        const t=(p-.68)/.32;
        const wave=c.landing==='over'?Math.cos(t*2.8):Math.cos(t*11);
        p=1-.32*(1-t)*wave;
    }
    return p;
}
function routePhase(c,r,u,seconds){
    // Preserve relative pause lengths on short slides and leave time to move.
    const pauseScale=Math.min(1,seconds*.8/(r.pauses||1));
    const travel=(seconds-r.pauses*pauseScale)/r.weight;
    let left=u*seconds;
    for(let i=0;i<r.legs.length;i++){
        const leg=r.legs[i];
        left-=leg.hold*pauseScale;
        if(left<=0)return leg.from;
        const span=travel*leg.amount;
        if(left<span){
            const t=left/span;
            let q=eased(t,c.easing);
            if(c.easing==='smooth'){
                // Carry speed through ordinary waypoints, stopping only at a pause.
                const enter=i>0&&!leg.hold?1:0;
                const exit=i+1<r.legs.length&&!r.legs[i+1].hold?1:0;
                q+=t*(1-t)*(enter*(1-t)-exit*t);
            }
            if(c.reverse&&i===0)q=1-landingPhase(c,1-q);
            if(!c.reverse&&i===r.legs.length-1)q=landingPhase(c,q);
            return leg.from+(leg.to-leg.from)*q;
        }
        left-=span;
    }
    return 1;
}
function bounceHeight(t){
    // Flight times shrink with the square root of each successive height.
    if(t<.5||t>=1)return 0;
    let start=.5,length=.5/(1+.55+.55*.55);
    for(let n=0;n<3;n++){
        if(t<=start+length){
            const u=(t-start)/length;
            return 4*u*(1-u)*length*length*2.9;
        }
        start+=length;length*=.55;
    }
    return 0;
}
export function echoPose(c,route,p,out){
    const dist=route.dist||route;
    const a=c.start,b=c.end,line=route.line||c.path;
    out.x=a[0]+(b[0]-a[0])*p;out.y=a[1]+(b[1]-a[1])*p;
    if(line.length&&dist.at(-1)>0){
        const at=p*dist.at(-1);
        let i=1;
        while(i<dist.length-1&&dist[i]<at)i++;
        const u=(at-dist[i-1])/(dist[i]-dist[i-1]||1),k=i*2;
        out.x=line[k-2]+(line[k]-line[k-2])*u;
        out.y=line[k-1]+(line[k+1]-line[k-1])*u;
    }
    const legs=route.legs;
    let local=p;
    if(legs?.length){
        let n=0;
        while(n<legs.length-1&&legs[n].to<p)n++;
        const leg=legs[n];
        local=(p-leg.from)/(leg.to-leg.from||1);
    }
    if(c.landing==='bounce'){
        let progress=c.reverse?1-p:p;
        if(legs?.length)progress=c.reverse?1-p/(legs[0].to||1):(p-legs.at(-1).from)/(1-legs.at(-1).from||1);
        if(!line.length){
            const from=c.reverse?b:a,to=c.reverse?a:b;
            const fall=Math.min(1,progress*2);
            out.y=from[1]+(to[1]-from[1])*fall*fall;
        }
        out.y-=bounceHeight(progress);
    }
    p=bound(p,0,1,0);
    out.y+=c.float/100*Math.sin(2*Math.PI*local);
    out.scale=(a[2]+(b[2]-a[2])*p)/100*(1+c.pulse/100*Math.sin(4*Math.PI*p));
    out.alpha=(a[3]+(b[3]-a[3])*p)/100;
    if(c.appearance==='in'||c.appearance==='both')out.alpha*=Math.min(1,p*3);
    if(c.appearance==='out'||c.appearance==='both')out.alpha*=Math.min(1,(1-p)*3);
    return out;
}
// Sample past positions from the clock instead of accumulating pixels.
// This makes a seek, replay or dropped frame reproduce the same trail.
export function echoPhase(c,trip,route){
    let u=c.mode==='once'?Math.min(1,trip):1-Math.abs(1-trip%2);
    const fade=c.mode!=='continuous'&&c.trailEnd==='fade'?c.linger/100:0;
    if(c.mode==='once')u=Math.min(1,u/(1-fade));
    const seconds=c.mode==='continuous'?c.period/2:c.duration*(1-fade)/(c.mode==='return'?2:1);
    if(route?.legs.length)return routePhase(c,route,c.reverse?1-u:u,seconds);
    const p=landingPhase(c,eased(u,c.easing));
    return c.reverse?1-p:p;
}
function surface(doc,size){
    const el=doc.createElement('canvas');el.width=size.width;el.height=size.height;return el;
}
function sprite(doc,src,c,tone){
    const result=surface(doc,echoSize(src.width,src.height,tone==='rainbow'?64000:180000));
    const g=result.getContext('2d'),w=result.width,h=result.height;
    const blur=c.blur*Math.min(w,h)/400;
    g.filter=(blur?'blur('+blur+'px) ':'')+(tone==='sepia'?'sepia(100%)':blur?'':'none');
    g.drawImage(src,0,0,w,h);g.filter='none';
    if(tone==='color'||tone==='glow'){
        g.globalCompositeOperation='source-atop';g.globalAlpha=tone==='glow' ? .88:.56;
        g.fillStyle=c.color;g.fillRect(0,0,w,h);
    }
    return result;
}
// Four-connected flood fill keeps matching colors inside the subject intact.
// Work is bounded by the cached source and runs only when the selection changes.
export function clearConnected(data,w,h,cut,mask){
    const start=Math.min(h-1,Math.floor(cut.y*h))*w+Math.min(w-1,Math.floor(cut.x*w));
    const at=start*4,r=data[at],g=data[at+1],b=data[at+2];
    const stack=new Uint32Array(w*h);
    let count=0,head=0;
    function visit(i){
        const k=4*i;
        if(!data[k+3]||Math.abs(data[k]-r)>cut.tolerance||Math.abs(data[k+1]-g)>cut.tolerance||
            Math.abs(data[k+2]-b)>cut.tolerance)return;
        if(mask)mask[i>>2]|=1<<(i&3);
        data[k+3]=0;stack[count++]=i;
    }
    visit(start);
    while(head<count){
        const i=stack[head++],x=i%w;
        if(x>0)visit(i-1);
        if(x<w-1)visit(i+1);
        if(i>=w)visit(i-w);
        if(i+w<w*h)visit(i+w);
    }
    return count;
}
// Store one bit per source pixel in short chunks so portable file playback
// can composite a local image without reading any of its pixels.
const MASK_CHUNK=1600;
function validCutout(cut){
    if(!cut||!Number.isFinite(cut.x)||!Number.isFinite(cut.y))return null;
    const {w,h,bits}=cut;
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>4096||h>4096||w*h>480000)return null;
    const n=Math.ceil(w*h/4);
    if(!Array.isArray(bits)||bits.length!==Math.ceil(n/MASK_CHUNK))return null;
    for(let i=0;i<bits.length;i++){
        if(typeof bits[i]!=='string'||bits[i].length!==Math.min(MASK_CHUNK,n-i*MASK_CHUNK)||!/^[0-9a-f]+$/.test(bits[i]))return null;
    }
    return {x:bound(cut.x,0,1,0),y:bound(cut.y,0,1,0),tolerance:bound(cut.tolerance,0,120,32),
        w,h,bits:bits.slice(),count:bound(cut.count,0,w*h,0)};
}
export function sampleCutout(data,w,h,selection){
    if(data.length!==w*h*4||w*h>480000)return null;
    const mask=new Uint8Array(Math.ceil(w*h/4));
    const count=clearConnected(data,w,h,selection,mask);
    const bits=[];
    for(let i=0;i<mask.length;i+=MASK_CHUNK){
        let str='';
        for(let j=i;j<Math.min(mask.length,i+MASK_CHUNK);j++)str+=mask[j].toString(16);
        bits.push(str);
    }
    return {...selection,w,h,bits,count};
}
function applyCutout(g,original,cut){
    const w=original.width,h=original.height;
    if(w===cut.w&&h===cut.h){
        const image=g.createImageData(w,h);
        let i=3;
        for(const chunk of cut.bits){
            for(let j=0;j<chunk.length;j++){
                const value=parseInt(chunk[j],16);
                for(let bit=1;bit<=8;bit*=2,i+=4)image.data[i]=value&bit?0:255;
            }
        }
        g.putImageData(image,0,0);
        g.globalCompositeOperation='source-in';
    }
    g.drawImage(original,0,0);
    g.globalCompositeOperation='source-over';
}
function sparkleTile(doc,color){
    const tile=surface(doc,{width:48,height:48}),g=tile.getContext('2d');
    const glow=g.createRadialGradient(24,24,0,24,24,24);
    glow.addColorStop(0,'white');glow.addColorStop(.22,color+'ce');glow.addColorStop(1,color+'00');
    g.fillStyle=glow;g.fillRect(0,0,48,48);
    g.fillStyle='white';g.beginPath();g.moveTo(24,1);
    for(const [x,y] of [[27,21],[44,24],[27,27],[24,47],[21,27],[4,24],[21,21]])g.lineTo(x,y);
    g.closePath();g.fill();return tile;
}
function mountEcho(canvas,ctx,config){
    const doc=canvas.ownerDocument||document,preview=!!config.echoPreview;
    const clock=preview?null:config.playbackClock;
    const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    let c=echoSettings(config),source,resource,original,star,cutKey=null;
    let disposed=false,ready=false,playing=!preview,epoch=0,time=0,last=-Infinity,hiddenAt=null,frame=null,timer=null;
    let spriteKey='',track=[],width=0,height=0;
    const sprites=[],pose={},nextPose={},prevPose={};
    let ratio=0;
    const end=()=>c.startDelay+c.duration;
    const follow=()=>c.mode==='continuous'?c.keepUntilSlideEnd:c.fitSlide;
    const indefinite=()=>!preview&&c.mode==='continuous'&&c.keepUntilSlideEnd&&!(clock?.getDuration?.(true)>0);
    function releaseSprites(){
        for(const s of sprites)s.width=s.height=1;
        sprites.length=0;
    }
    function prepare(){
        if(!ready)return;
        if(preview&&c.stageRatio&&ratio!==c.stageRatio){
            ratio=c.stageRatio;
            const size=echoSize(2000*ratio,2000);
            canvas.width=size.width;canvas.height=size.height;
            config.onResize?.(canvas);
        }
        const w=canvas.width,h=canvas.height;
        const scale=Math.min(w/source.width,h/source.height);
        width=source.width*scale;height=source.height*scale;
        track=echoRoute(c,w,h);
        const selection=c.cutout,cut=selection?selection.x+':'+selection.y+':'+selection.tolerance:'';
        if(cutKey!==cut){
            if(source!==original)source.width=source.height=1;
            source=original;
            if(selection){
                source=surface(doc,original);
                applyCutout(source.getContext('2d'),original,selection);
            }
            cutKey=cut;
        }
        const key=c.tone+':'+c.blur+':'+c.color+':'+!!c.sparkles+':'+cut;
        if(key===spriteKey)return;
        spriteKey=key;releaseSprites();
        if(star)star.width=star.height=1;
        star=c.sparkles?sparkleTile(doc,c.color):null;
        if(c.tone==='rainbow'){
            for(const color of rainbow){
                const tile=sprite(doc,source,c,'rainbow'),g=tile.getContext('2d');
                g.globalCompositeOperation='source-atop';g.globalAlpha=.82;g.fillStyle=color;
                g.fillRect(0,0,tile.width,tile.height);sprites.push(tile);
            }
        }else sprites.push(sprite(doc,source,c,c.tone));
    }
    function stamp(img,p,alpha,primary,age,sampleTime){
        echoPose(c,track,p,pose);
        const opacity=alpha*pose.alpha;
        if(opacity<=.001)return;
        const scale=pose.scale*(1+(c.taper/100-1)*age);
        const w=width*scale,h=height*scale;
        let angle=0;
        if(c.follow){
            echoPose(c,track,p-.006,prevPose);echoPose(c,track,p+.006,nextPose);
            const dx=(nextPose.x-prevPose.x)*canvas.width,dy=(nextPose.y-prevPose.y)*canvas.height;
            const backward=c.mode!=='once'&&sampleTime%2>1;
            if(Math.abs(dx)+Math.abs(dy)>1e-6)angle=Math.atan2(dy,dx)+(backward!==c.reverse?Math.PI:0);
            angle+=c.angle*Math.PI/180;
        }
        const cos=Math.cos(angle),sin=Math.sin(angle),flip=c.mirror?-1:1;
        ctx.setTransform(cos*flip,sin*flip,-sin,cos,pose.x*canvas.width,pose.y*canvas.height);
        if(!primary&&c.preset==='speed'&&c.follow)ctx.scale(1.4,1);
        if(!primary&&c.preset==='speed'&&!c.follow){
            // Stretch the softened copies along the local tangent of the route.
            echoPose(c,track,p>.995 ? p-.005 : p+.005,nextPose);
            const dx=(nextPose.x-pose.x)*canvas.width,dy=(nextPose.y-pose.y)*canvas.height;
            const d=dx*dx+dy*dy;
            if(d>1e-6){
                const stretch=Math.min(.8,Math.sqrt(d)*40/Math.max(1,w))/d;
                const xy=dx*dy*stretch*(c.mirror?-1:1);
                ctx.transform(1+dx*dx*stretch,xy,xy,1+dy*dy*stretch,0,0);
            }
        }
        ctx.globalAlpha=Math.min(1,opacity);
        ctx.globalCompositeOperation=!primary&&c.tone==='glow'?'screen':c.blendMode;
        ctx.drawImage(img,-w/2,-h/2,w,h);
    }
    function scatter(trip,fade){
        if(!star||!fade||!trip)return;
        const unit=Math.min(canvas.width,canvas.height);
        ctx.setTransform(1,0,0,1,0,0);ctx.globalCompositeOperation='source-over';
        for(let i=1;i<=c.sparkles;i++){
            const seed=i*.618033989;
            const life=(trip*2.4+seed)%1;
            const past=trip-life*.36;
            if(past<0)continue;
            echoPose(c,track,echoPhase(c,past,track),pose);
            const radius=(.012+.06*life)*unit;
            const x=pose.x*canvas.width+radius*Math.cos(26*seed);
            const y=pose.y*canvas.height+radius*Math.sin(26*seed)+life*life*.06*unit;
            const size=unit*(.019+.059*(.5+.5*Math.sin(i*43.12)))*(1-.5*life);
            ctx.globalAlpha=pose.alpha*fade*Math.sin(Math.PI*life);
            ctx.drawImage(star,x-size/2,y-size/2,size,size);
        }
    }
    function render(trip,endpoint=null,fade=1){
        const w=canvas.width,h=canvas.height;
        ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
        ctx.clearRect(0,0,w,h);
        if(c.keepOriginal)ctx.drawImage(source,(w-width)/2,(h-height)/2,width,height);
        const p=endpoint===null?echoPhase(c,trip,track):endpoint;
        if(endpoint===null&&c.strength&&fade){
            // Time Freeze exposes fixed samples as the subject passes them.
            // Other trails use delayed poses, including the previous leg on turns.
            const progress=c.reverse?1-p:p;
            for(let i=c.copies;i>=1;i--){
                const f=i/c.copies;
                let past,opacity,sample=trip;
                if(c.freeze){
                    const mark=(i-1)/c.copies;
                    if(mark>=progress)continue;
                    past=c.reverse?1-mark:mark;
                    opacity=c.strength/100;
                }else{
                    const age=f*c.span/100;
                    if(trip<age)continue;
                    sample=trip-age;past=echoPhase(c,sample,track);
                    opacity=c.strength/100*(1-i/(c.copies+1));
                }
                stamp(sprites[(i-1)%sprites.length],past,opacity*fade,false,c.freeze?1-(i-1)/c.copies:f,sample);
            }
        }
        if(endpoint===null)scatter(trip,fade);
        stamp(source,p,1,true,0,trip);
        ctx.restore();
    }
    function draw(t){
        if(disposed||!ready)return;
        time=bound(t,0,indefinite()?Infinity:end(),0);
        const at=!preview&&reduced?.matches?end():time;
        const elapsed=Math.max(0,at-c.startDelay);
        const finished=at>=end()&&!indefinite();
        const fading=c.trailEnd==='fade'&&(c.mode!=='continuous'||!c.keepUntilSlideEnd);
        const fadeTime=fading?c.duration*c.linger/100:0;
        const travel=c.duration-fadeTime;
        let trip;
        if(c.mode==='continuous')trip=(fading?Math.min(elapsed,travel):elapsed)*2/c.period;
        else if(c.mode==='return')trip=finished?2:Math.min(2,elapsed*2/travel);
        else trip=finished?(c.keepFinal?1:0):elapsed/c.duration;
        const fade=finished&&c.trailEnd==='remove'?0:fading?bound((end()-at)/fadeTime,0,1,0):1;
        render(trip,null,fade);
        config.onEchoTime?.(time,playing);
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
            time=Math.max(0,t);config.onEchoTime?.(time,true);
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
        const wait=clock||preview?0:bound(config.playbackStartDelayMs,0,60000,0);
        epoch=performance.now()-offset*1000+wait;
        draw(offset);
        if(!preview&&reduced?.matches){playing=false;return;}
        schedule(!preview&&!clock?c.startDelay+wait/1000-offset:0);
    }
    function pause(){playing=false;cancel();config.onEchoTime?.(time,false);}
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
        const nw=ok?img.naturalWidth||img.width:960,nh=ok?img.naturalHeight||img.height:540;
        const bg=config.slideBackgroundImage;
        ratio=c.stageRatio||(config.layerPlacement==='foreground'&&bg?(bg.naturalWidth||bg.width)/(bg.naturalHeight||bg.height):0);
        const size=ratio?echoSize(2000*ratio,2000):echoSize(nw,nh);
        canvas.width=size.width;canvas.height=size.height;
        original=source=surface(doc,echoSize(nw,nh,preview||c.cutout?480000:PIXELS));
        if(ok)source.getContext('2d').drawImage(img,0,0,source.width,source.height);
        else config.onError?.();
        resource=null;ready=true;prepare();config.onResize?.(canvas);
        if(playing)play(time);else draw(time);
        config.onTransparentFrame?.();config.onReady?.(nw,nh);
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;cancel();doc.removeEventListener('visibilitychange',visibility);
        if(resource?.image&&!resource.isPreloaded)resource.image.onload=resource.image.onerror=null;
        releaseSprites();
        if(source)source.width=source.height=1;
        if(original)original.width=original.height=1;
        if(star)star.width=star.height=1;
        original=source=resource=star=track=null;
    }
    cleanup.restart=settings=>{
        if(disposed)return;
        const next={...c,...settings};
        if(settings?.linger!==undefined&&settings.trailEnd===undefined)delete next.trailEnd;
        c=echoSettings(next);prepare();play(0);
    };
    cleanup.seek=t=>{if(!disposed){pause();draw(t);}};
    cleanup.pause=pause;cleanup.play=play;
    cleanup.inspect=()=>source;
    cleanup.pick=selection=>{
        if(!preview||disposed||!ready)return null;
        const {width:w,height:h}=original;
        const pixels=original.getContext('2d').getImageData(0,0,w,h);
        return sampleCutout(pixels.data,w,h,selection);
    };
    cleanup.picture=settings=>{
        if(disposed||!ready)return;
        pause();c=echoSettings(settings);prepare();
        ctx.clearRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(source,(canvas.width-width)/2,(canvas.height-height)/2,width,height);
        return [width/canvas.width,height/canvas.height];
    };
    cleanup.edit=(settings,p)=>{
        if(disposed||!ready)return;
        pause();c=echoSettings(settings);prepare();render(0,p);
    };
    cleanup.getDiagnostics=()=>({pixels:ready&&!disposed?source.width*source.height+canvas.width*canvas.height+
        (original===source?0:original.width*original.height)+(star?2304:0)+sprites.reduce((sum,s)=>sum+s.width*s.height,0):0,playing,frameScheduled:frame!==null,timerScheduled:timer!==null});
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

export function mount(canvas,ctx,config){
    if(config?.echoVersion===1)return mountEcho(canvas,ctx,config);
    return mountPlannerTimedEffect(plannerUntimedMount,canvas,ctx,config);
}
