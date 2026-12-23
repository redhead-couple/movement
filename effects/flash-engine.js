import { createEffectImage } from './effect-media.js';

// All coordinates are relative to the picture. Angle turns the light itself,
// independently of the path defined by Start and End.
export const LIGHT_PRESETS=Object.freeze({
    sweep:{label:'Light Sweep',tint:'#bceaff',power:72,x:.12,y:.5,endX:.88,endY:.5,angle:22,size:38},
    flare:{label:'Lens Flare',tint:'#ffba80',power:83,x:.22,y:.21,endX:.69,endY:.35,angle:-10,size:49},
    camera:{label:'Camera Flash',tint:'#edf5ff',power:81,x:.5,y:.44,endX:.5,endY:.44,angle:0,size:66},
    lightning:{label:'Lightning Flash',tint:'#9bbfff',power:88,x:.32,y:.08,endX:.73,endY:.13,angle:-15,size:78},
    gold:{label:'Golden Shine',tint:'#ffc245',power:89,x:.13,y:.57,endX:.87,endY:.43,angle:28,size:34},
    sun:{label:'Sunburst',tint:'#ffce77',power:80,x:.66,y:.28,endX:.58,endY:.22,angle:8,size:63}
});
const TAU=Math.PI*2, FPS=30;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const num=(v,lo,hi,f)=>typeof v==='number'&&Number.isFinite(v)?clamp(v,lo,hi):f;
const color=(v,f)=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v:f;
const smooth=t=>t*t*(3-2*t);
const isBurst=p=>p==='camera'||p==='lightning';

export function lightSize(w,h){
    w=num(w,1,100000,960);h=num(h,1,100000,540);
    const scale=Math.min(1,Math.sqrt(810000/(w*h)),2560/Math.max(w,h));
    return {width:Math.max(1,Math.floor(w*scale)),height:Math.max(1,Math.floor(h*scale))};
}

// Older slides store attack speed, frame hold and exponential decay.
// Evaluate that curve at its original 60 Hz reference rate, or stretch it
// over an existing planner duration. Never write runtime handles to a slide.
export function classicFlash(input={}){
    if(input.lightVersion===1||input.preset||!['intensity','speed','hold','decay','bloom','triggerAtStart','tint'].some(k=>k in input))return null;
    const result={intensity:num(input.intensity,0,5,2),speed:num(input.speed,1,20,10),
        hold:num(input.hold,0,60,0),decay:num(input.decay,.01,.999,.95),bloom:num(input.bloom,0,100,20),
        tint:color(input.tint,'#ffffff'),triggerAtStart:input.triggerAtStart!==false};
    const planned=num(input.plannerDuration,0,86400,0);
    if(planned>2)result.plannerDuration=planned;
    return result;
}
function classicLength(c){
    const attack=c.triggerAtStart?Math.max(1,c.intensity/(c.speed*.1)):0;
    return attack+c.hold+Math.log(.01/Math.max(.01,c.intensity))/Math.log(c.decay);
}
function maskRows(rows){
    if(!Array.isArray(rows)||!rows.length||rows.length>160)return [];
    const w=rows[0]?.length;
    if(!w||w>160)return [];
    for(const row of rows)if(typeof row!=='string'||row.length!==w||!/^[01]+$/.test(row))return [];
    return rows;
}
export function lightSettings(input={}){
    const old=classicFlash(input);
    const preset=old?'camera':Object.hasOwn(LIGHT_PRESETS,input.preset)?input.preset:'sweep';
    const p=LIGHT_PRESETS[preset];
    const gentle=old?false:input.gentle!==false;
    const continuous=old?false:typeof input.continuous==='boolean'?input.continuous:!isBurst(preset);
    const min=isBurst(preset)?(gentle?1.6:1):.6;
    const duration=old?old.plannerDuration||Math.max(.2,classicLength(old)/60):num(input.duration,min,86400,6);
    const power=old?Math.min(100,old.intensity*40):num(input.power,0,100,p.power);
    const x=num(input.x,0,1,p.x),y=num(input.y,0,1,p.y);
    const endX=num(input.endX,0,1,p.endX),endY=num(input.endY,0,1,p.endY);
    return {lightVersion:1,preset,duration,continuous,gentle,power,x,y,endX,endY,separate:input.separate===true,
        pattern:['return','breathe','sparkles'].includes(input.pattern)?input.pattern:'oneWay',
        texture:['sharp','dreamy','cinematic'].includes(input.texture)?input.texture:'soft',
        startDelay:num(input.startDelay,0,86400,0),mask:maskRows(input.mask),
        curved:input.curved===true,midX:num(input.midX,0,1,(x+endX)/2),midY:num(input.midY,0,1,(y+endY)/2),
        endPower:num(input.endPower,0,100,power),reverse:input.reverse===true,
        size:num(input.size,5,100,p.size),angle:num(input.angle,-180,180,p.angle),
        tint:color(input.tint,p.tint),warmth:num(input.warmth,-100,100,0),fade:num(input.fade,0,100,38)};
}
// Keep the first light at the top level for single-light slides and players.
export function lightList(input={}){
    const list=[lightSettings(input)];
    if(Array.isArray(input.extraLights)){
        for(const item of input.extraLights.slice(0,4)){
            if(item&&typeof item==='object'&&!Array.isArray(item))list.push(lightSettings({...item,lightVersion:1}));
        }
    }
    return list;
}
// Two quadratics meet at the draggable midpoint with the same tangent.
// Limit each tangent component to keep the entire path inside the picture.
function bend(a,b,m,t){
    if(t===0)return a;
    if(t===1)return b;
    const d=clamp((b-a)/4,-Math.min(m,1-m),Math.min(m,1-m));
    const u=Math.abs(2*t-1),sign=t<.5?-1:1;
    return m+2*(1-u)*u*sign*d+u*u*((t<.5?a:b)-m);
}
export function lightPoint(s,t,out={}){
    out.x=s.curved?bend(s.x,s.endX,s.midX,t):s.x+(s.endX-s.x)*t;
    out.y=s.curved?bend(s.y,s.endY,s.midY,t):s.y+(s.endY-s.y)*t;
    return out;
}
function pulse(t,peak,rise,fall){
    const d=t-peak;
    return smooth(clamp(1-Math.abs(d)/(d<0?rise:fall),0,1));
}
export function lightPose(s,seconds,out={},editing=false){
    const elapsed=editing?seconds:seconds-s.startDelay;
    const cycle=Math.max(0,elapsed)/s.duration;
    const t=!editing&&s.continuous&&cycle>1?cycle%1:Math.min(1,cycle);
    const travel=!editing&&(s.pattern==='return'||s.pattern==='breathe')?1-Math.abs(1-2*t):t;
    const p=s.reverse?1-travel:travel,move=smooth(p);
    lightPoint(s,move,out);
    out.progress=p;out.phase=s.reverse?1-t:t;
    if(elapsed<0||(!editing&&!s.continuous&&cycle>=1)){out.alpha=0;return out;}
    let gain=1;
    if(isBurst(s.preset)){
        const storm=s.preset==='lightning';
        if(!editing){
            // A quick exposure followed by an afterglow. Duration controls
            // the tail even on long slides, without stretching out the attack.
            const peak=Math.min(s.duration*.28,s.gentle? .42:.19);
            const time=t*s.duration,rise=s.gentle?peak:Math.min(.09,peak);
            const width=Math.min(s.duration-peak,Math.min(.8,s.duration*.36)*(.55+s.fade/65));
            gain=pulse(time,peak,rise,width);
            if(time>peak){
                const tail=(1-clamp((time-peak)/(s.duration-peak),0,1))**(3.5-s.fade*.025);
                gain=gain*.72+tail*.28;
            }
            if(storm){
                // Stagger the distant and near light within successive storms.
                const pass=Math.floor(cycle);
                const second=s.duration*(.56+.113*Math.sin(2.37*pass));
                if(second-peak>=(s.gentle?1.6:.85)){
                    const fall=Math.min(s.duration-second,s.gentle?1.24:.36+s.fade/210);
                    const echo=pulse(time,second,s.gentle? .85:.13,fall);
                    gain=Math.max(gain,echo*(s.gentle? .56:.76));
                }
            }
        }
        if(s.gentle)gain*=storm? .12 : .21;
    }else if(!editing){
        const edge=.035+.0044*s.fade;
        gain=smooth(clamp(Math.min(t,1-t)/edge,0,1));
    }
    if(!editing&&s.pattern==='breathe'){
        const breath=.5-.5*Math.cos(TAU*t);
        // Fade a one-shot at its edges. A repeating breath never jumps to black.
        if(!isBurst(s.preset)&&s.continuous)gain=1;
        gain*=.16+.84*breath;
    }
    out.alpha=gain*(s.power+(s.endPower-s.power)*move)/100;
    return out;
}
function tintFor(s){
    const target=s.warmth>0?[255,149,50]:[90,159,255],amount=Math.abs(s.warmth)*.008;
    const values=target.map((n,i)=>Math.round(parseInt(s.tint.slice(1+i*2,3+i*2),16)*(1-amount)+n*amount));
    return '#'+values.map(n=>n.toString(16).padStart(2,'0')).join('');
}

function haze(g,x,y,r,c,opacity){
    const gradient=g.createRadialGradient(x,y,0,x,y,r);
    gradient.addColorStop(0,c);gradient.addColorStop(.26,c+'99');
    gradient.addColorStop(.63,c+'31');gradient.addColorStop(1,c+'00');
    g.globalAlpha=opacity;g.fillStyle=gradient;g.fillRect(x-r,y-r,r*2,r*2);
}
function streak(g,x,y,w,h,c,a){
    g.save();g.translate(x,y);g.scale(w,h);haze(g,0,0,1,c,a);g.restore();
}
function star(g,x,y,r,a,c){
    haze(g,x,y,r,c,a*.6);
    streak(g,x,y,r*1.35,r*.067,'#ffffff',a);
    streak(g,x,y,r*.066,r,'#ffffff',a);
    haze(g,x,y,r*.16,'#ffffff',a);
}
function glint(g,sprite,x,y,r,a,c){
    if(!sprite){star(g,x,y,r,a,c);return;}
    g.globalAlpha=a;g.drawImage(sprite,x-r*1.35,y-r,r*2.7,r*2);
}
function sweep(g,s,pose,r,span,c,sprite){
    const a=pose.alpha,gold=s.preset==='gold';
    const width=r*(gold? .53:.85);
    const beam=g.createLinearGradient(-width,0,width,0);
    beam.addColorStop(0,c+'00');beam.addColorStop(.28,c+'50');
    beam.addColorStop(.48,c+'cb');beam.addColorStop(.54,'#fffef5');
    beam.addColorStop(.59,c+'ae');beam.addColorStop(.82,c+'32');beam.addColorStop(1,c+'00');
    g.globalAlpha=a*(gold? .89:.68);g.fillStyle=beam;
    g.fillRect(-width,-span,width*2,span*2);
    if(!gold)return;
    // A narrow secondary glint with small, staggered highlights.
    g.globalAlpha=a*.4;g.fillStyle='#fff7bb';g.fillRect(-width*.42,-span,Math.max(1,r*.025),span*2);
    for(let i=0;i<11;i++){
        const pulse=.5+.5*Math.cos(i*7.9+pose.progress*TAU*2);
        const y=(i-5)*span*.082;
        glint(g,sprite,width*.35*Math.sin(i*27),y,r*(.07+.19*pulse),a*(.19+.81*pulse),c);
    }
}
function flare(g,pose,r,c,dx,dy){
    const a=pose.alpha;
    haze(g,0,0,r*1.7,c,a*.72);
    streak(g,0,0,r*2.6,r*.052,c,a);
    streak(g,0,0,r*1.8,r*.013,'#ffffff',a);
    star(g,0,0,r*.56,a,'#fff2c2');
    haze(g,0,0,r*.21,'#ffffff',a);
    // Aperture ghosts lie along the optical axis through the frame center.
    for(let i=0;i<7;i++){
        const t=.34+i*.256,rad=r*(.055+.26*((i*.618)%1));
        const x=dx*t,y=dy*t,ink=i%3===1?'#87deff':c;
        const ring=g.createRadialGradient(x,y,0,x,y,rad);
        ring.addColorStop(0,ink+'12');ring.addColorStop(.82,ink+'45');ring.addColorStop(1,ink);
        g.globalAlpha=a*(i%2? .38:.22);g.fillStyle=ring;
        g.beginPath();
        for(let j=0;j<8;j++)g.lineTo(x+Math.cos(j*TAU/8)*rad,y+Math.sin(j*TAU/8)*rad);
        g.closePath();g.fill();
    }
}
function sun(g,pose,r,c,rays){
    const a=pose.alpha;
    haze(g,0,0,r*1.9,c,a*.72);
    g.save();g.rotate(pose.progress*.35);
    const light=g.createLinearGradient(0,0,1,0);
    light.addColorStop(0,'#ffffef');light.addColorStop(.23,c+'cf');light.addColorStop(1,c+'00');
    g.fillStyle=light;
    for(let i=0;i<rays;i++){
        const length=r*(1.4+.8*Math.cos(i*8.12+pose.progress*2));
        const width=i%3? .019:.09;
        g.save();g.scale(length,length);
        g.globalAlpha=a*(i%3? .69:.41);
        g.beginPath();g.moveTo(0,0);g.lineTo(1,-width);g.lineTo(1,width);g.closePath();g.fill();
        g.restore();
        g.rotate(TAU/rays);
    }
    g.restore();haze(g,0,0,r*.27,'#ffffff',a);haze(g,0,0,r*.12,'#ffffff',a);
}
function twinkles(g,pose,r,c,index,sprite){
    // Fixed offsets and phases make scrubbing and offline playback identical.
    for(let i=0;i<9;i++){
        const seed=i+index*13;
        const phase=pose.phase*TAU*(1+i%3)+seed*14.37;
        const strength=(.5+.5*Math.cos(phase))**4;
        if(strength<.025)continue;
        const x=r*1.24*Math.sin(seed*47.7+1),y=r*Math.sin(seed*25.61+4);
        glint(g,sprite,x,y,r*(.07+.16*strength),pose.alpha*strength,c);
    }
}
function illuminate(g,w,h,s,pose,c,index=0,isolated=false,sprite=null,rays=32){
    const a=pose.alpha;
    if(!a)return;
    const x=w*pose.x,y=h*pose.y,base=Math.min(w,h)*(.048+s.size*.0062);
    const r=base*(s.texture==='sharp'? .64:s.texture==='dreamy'?1.32:1);
    const span=Math.hypot(w,h),angle=s.angle*TAU/360;
    g.save();
    // Keep all light inside the original alpha, including cutout foregrounds.
    g.globalCompositeOperation=isolated?'source-over':'source-atop';
    g.translate(x,y);g.rotate(angle);
    if(s.texture==='dreamy'){
        haze(g,0,0,r*2.6,c,a*.52);
        haze(g,0,0,r*1.65,'#fff4f2',a*.36);
    }
    switch(s.preset){
        case 'sweep':case 'gold':sweep(g,s,pose,r,span,c,sprite);break;
        case 'flare':{
            const dx=w/2-x,dy=h/2-y;
            flare(g,pose,r,c,dx*Math.cos(angle)+dy*Math.sin(angle),dy*Math.cos(angle)-dx*Math.sin(angle));
            break;
        }
        case 'sun':sun(g,pose,r,c,rays);break;
        case 'lightning':
            g.globalAlpha=a*.44;g.fillStyle=c;g.fillRect(-span,-span,span*2,span*2);
            streak(g,0,0,r*2.75,r*1.35,c,a*.87);
            for(let i=-3;i<=3;i++)haze(g,i*r*.41,Math.sin(i*38)*r*.16,r*(.75+.19*Math.cos(i*13.9)),'#f4faff',a*.52);
            break;
        case 'camera':
            g.globalAlpha=a*.8;g.fillStyle=c;g.fillRect(-span,-span,span*2,span*2);
            haze(g,0,0,r*1.8,'#ffffff',a);
            streak(g,0,0,r*1.75,r*.12,'#ffffff',a);
            break;
    }
    if(s.texture==='sharp'){
        streak(g,0,0,r*.034,r*1.65,'#ffffff',a*.94);
        star(g,0,0,r*.48,a,c);
    }else if(s.texture==='cinematic'){
        streak(g,0,0,span,r*.14,'#559dff',a*.64);
        streak(g,0,0,span*.81,r*.014,'#ecfaff',a*.98);
        streak(g,-r*.7,r*.11,r*1.4,r*.024,c,a*.42);
    }
    if(s.pattern==='sparkles')twinkles(g,pose,base,c,index,sprite);
    g.restore();
}

// A tiny local scene makes the preset buttons useful before a photo is chosen.
export function lightThumbnail(canvas,preset){
    const w=canvas.width,h=canvas.height,g=canvas.getContext('2d');
    const s=lightSettings({preset}),sky=g.createLinearGradient(0,0,0,h);
    sky.addColorStop(0,'#121937');sky.addColorStop(.7,'#506795');sky.addColorStop(1,'#efa96e');
    g.fillStyle=sky;g.fillRect(0,0,w,h);
    for(let i=0;i<22;i++){
        g.fillStyle=i%2?'#fff9':'#fff4';g.fillRect((i*41)%w,(i*29)%(h*.6),1.4,1.4);
    }
    g.fillStyle='#25335a';g.beginPath();g.moveTo(0,h);
    for(let i=0;i<=10;i++)g.lineTo(i*w/10,h*(.72+.14*Math.sin(i*8.5)));
    g.lineTo(w,h);g.fill();
    g.fillStyle='#101f39';g.beginPath();g.moveTo(0,h*.66);g.lineTo(w*.43,h*.93);
    g.lineTo(w,h*.68);g.lineTo(w,h);g.lineTo(0,h);g.fill();
    const pose=lightPose(s,2.5,{},true);
    pose.alpha=preset==='camera'? .47:preset==='lightning'? .34:1;
    illuminate(g,w,h,s,pose,s.tint);
    if(preset==='camera')star(g,w*.5,h*.44,h*.49,1,'#ffffff');
    if(preset==='lightning'){
        g.beginPath();g.moveTo(w*.6,0);g.lineTo(w*.43,h*.43);g.lineTo(w*.51,h*.4);
        g.lineTo(w*.39,h*.85);g.lineTo(w*.56,h*.33);g.lineTo(w*.49,h*.36);g.lineTo(w*.63,0);
        g.fillStyle='#fff';g.fill();
    }
}

function classicDraw(ctx,cache,c,progress){
    if(progress>=1||!c.intensity)return;
    const attack=c.triggerAtStart?Math.max(1,c.intensity/(c.speed*.1)):0;
    const frame=progress*classicLength(c);
    const exposure=frame<attack?c.intensity*frame/attack:c.intensity*c.decay**Math.max(0,frame-attack-c.hold);
    if(exposure<.01)return;
    // Cache the original bloom once at reduced size instead of filtering
    // the full picture on every frame.
    if(!cache.bloom){
        const bloom=cache.bloom=cache.doc.createElement('canvas');
        bloom.width=Math.max(1,Math.floor(cache.w/2));bloom.height=Math.max(1,Math.floor(cache.h/2));
        const g=bloom.getContext('2d');
        g.filter='blur('+c.bloom*.5+'px) brightness(140%)';
        g.drawImage(cache.source,0,0,bloom.width,bloom.height);
    }
    ctx.globalCompositeOperation='lighter';ctx.globalAlpha=Math.min(1,exposure);
    ctx.drawImage(cache.bloom,0,0,cache.w,cache.h);
    ctx.globalCompositeOperation='screen';ctx.globalAlpha=Math.min(1,exposure*.5);
    ctx.fillStyle=c.tint;ctx.fillRect(0,0,cache.w,cache.h);
}


// Score small groups of bright pixels against their surroundings. Ignore
// transparent margins, flat backgrounds and nearby duplicates.
export function findBrightSpots(data,w,h){
    if(!w||!h||w>128||h>128||data.length!==w*h*4)return [];
    const luma=new Float32Array(w*h);
    let sum=0,weight=0,max=0;
    for(let i=0;i<w*h;i++){
        const a=data[i*4+3]/255;
        if(a<.45)continue;
        const v=(data[i*4]*.213+data[i*4+1]*.715+data[i*4+2]*.072)*a;
        sum+=v;weight+=a;max=Math.max(max,v);luma[i]=v;
    }
    if(!weight||max<95||max-sum/weight<8)return [];
    const threshold=Math.max(80,max*.68,sum/weight+6);
    const scores=new Float32Array(w*h);
    for(let i=0;i<w*h;i++){
        if(luma[i]<threshold)continue;
        const x=i%w,y=Math.floor(i/w);
        let center=0,surround=0;
        for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++){
            center+=luma[clamp(y+j,0,h-1)*w+clamp(x+k,0,w-1)];
            surround+=luma[clamp(y+j*6,0,h-1)*w+clamp(x+k*6,0,w-1)];
        }
        scores[i]=luma[i]+(center*.66-surround*.56)/9;
    }
    const found=[];
    for(let pass=0;pass<5;pass++){
        let best=-1;
        for(let i=0;i<scores.length;i++)if(scores[i]>0&&(best<0||scores[i]>scores[best]))best=i;
        if(best<0)break;
        const x=best%w,y=Math.floor(best/w);
        found.push({x:(x+.5)/w,y:(y+.5)/h});
        const radius=Math.max(3,.18*Math.min(w,h));
        for(let i=0;i<scores.length;i++)if((i%w-x)**2+(Math.floor(i/w)-y)**2<radius*radius)scores[i]=0;
    }
    return found;
}
function readBrightSpots(cache){
    if(cache.spots)return cache.spots;
    const thumb=cache.doc.createElement('canvas');
    const scale=Math.min(1,128/Math.max(cache.w,cache.h));
    const w=thumb.width=Math.max(1,Math.round(cache.w*scale));
    const h=thumb.height=Math.max(1,Math.round(cache.h*scale));
    try{
        const g=thumb.getContext('2d',{willReadFrequently:true});
        g.drawImage(cache.source,0,0,w,h);
        cache.spots=findBrightSpots(g.getImageData(0,0,w,h).data,w,h);
    }catch{cache.spots=[];}
    finally{thumb.width=thumb.height=1;}
    return cache.spots;
}

function syncSurfaces(cache,lights,tints){
    const rays=Math.floor(120/lights.length);
    cache.rays=Math.min(32,rays-(lights.some(s=>s.pattern==='sparkles')?9:0));
    for(let i=0;i<Math.max(lights.length,cache.sprites.length);i++){
        const s=lights[i],existing=cache.sprites[i];
        if(s?.pattern!=='sparkles'&&s?.preset!=='gold'){
            if(existing)existing.canvas.width=existing.canvas.height=1;
            cache.sprites[i]=null;
        }else if(existing?.tint!==tints[i]){
            const canvas=existing?.canvas||cache.doc.createElement('canvas');
            canvas.width=72;canvas.height=56;
            star(canvas.getContext('2d'),36,28,26,1,tints[i]);
            cache.sprites[i]={canvas,tint:tints[i]};
        }
    }
    cache.sprites.length=lights.length;
    // Each small grid is immutable. Only rebuild the edited light's mask.
    for(let i=0;i<Math.max(lights.length,cache.masks.length);i++){
        const rows=lights[i]?.mask,existing=cache.masks[i];
        if(!rows?.length){
            if(existing)existing.canvas.width=existing.canvas.height=1;
            cache.masks[i]=null;
            continue;
        }
        if(existing?.rows===rows)continue;
        const c=existing?.canvas||cache.doc.createElement('canvas'),w=rows[0].length,h=rows.length;
        if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
        const g=c.getContext('2d'),pixels=g.createImageData(w,h);
        for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(rows[y][x]==='1')pixels.data[(y*w+x)*4+3]=255;
        g.putImageData(pixels,0,0);
        cache.masks[i]={rows,canvas:c};
    }
    cache.masks.length=lights.length;
}
function drawLight(ctx,cache,s,pose,tint,index){
    if(!pose.alpha)return;
    const {w,h}=cache,mask=cache.masks[index],sprite=cache.sprites[index]?.canvas;
    if(!mask){illuminate(ctx,w,h,s,pose,tint,index,false,sprite,cache.rays);return;}
    // Reuse a single half-resolution light layer for all painted sources.
    // Composite the masked light atop the photograph, preserving cutout alpha.
    if(!cache.layer){
        const c=cache.layer=cache.doc.createElement('canvas');
        c.width=Math.max(1,Math.floor(w/2));c.height=Math.max(1,Math.floor(h/2));
    }
    const c=cache.layer,g=c.getContext('2d');
    g.clearRect(0,0,c.width,c.height);
    illuminate(g,c.width,c.height,s,pose,tint,index,true,sprite,cache.rays);
    g.save();g.globalCompositeOperation='destination-in';g.drawImage(mask.canvas,0,0,c.width,c.height);g.restore();
    ctx.save();ctx.globalCompositeOperation='source-atop';ctx.drawImage(c,0,0,w,h);ctx.restore();
}

export function mount(canvas,ctx,config={}){
    const doc=canvas.ownerDocument||document,preview=config.lightPreview===true;
    const clock=preview?null:config.playbackClock;
    const calm=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const src=config.imgSrc||config.layerImageSrc;
    const {image,isPreloaded}=createEffectImage(config,src);
    const pose={};
    let old,lights,tints,length,repeat,moving,comparing=false,editProgress=0;
    function configure(input){
        old=classicFlash(input);lights=lightList(input);tints=lights.map(tintFor);
        length=Math.max(...lights.map(l=>l.startDelay+l.duration));
        repeat=lights.some(l=>l.continuous&&(l.power||l.endPower));
        moving=lights.some(l=>l.power||l.endPower);
    }
    configure(config);
    let cache=null,disposed=false,playing=false,editing=preview;
    let frame=null,timer=null,time=0,last=-Infinity,epoch=0,hiddenAt=null,idle=false;
    function draw(t){
        if(disposed||!cache)return;
        time=Math.max(0,t);
        const {w,h,source}=cache;
        ctx.save();
        try{
            ctx.clearRect(0,0,canvas.width,canvas.height);
            ctx.scale(canvas.width/w,canvas.height/h);
            ctx.drawImage(source,0,0);
            if(!comparing&&old){
                if(!calm)classicDraw(ctx,cache,old,time/length);
            }else if(!comparing){
                for(let i=0;i<lights.length;i++){
                    const s=lights[i];
                    if(calm&&isBurst(s.preset))continue;
                    const sample=editing?editProgress*s.duration:calm?s.startDelay+s.duration*.5:time;
                    lightPose(s,sample,pose,editing);
                    drawLight(ctx,cache,s,pose,tints[i],i);
                }
            }
        }finally{ctx.restore();}
        config.onLightTime?.(time,playing);
    }
    function cancel(){
        if(frame!==null)cancelAnimationFrame(frame);
        if(timer!==null)clearTimeout(timer);
        frame=timer=null;
    }
    function schedule(){
        if(!disposed&&playing&&!comparing&&!doc.hidden&&frame===null&&timer===null)frame=requestAnimationFrame(tick);
    }
    function wake(){timer=null;schedule();}
    // A single wake-up covers a shared delay or a gap between one-shot lights.
    // Poll the slide clock sparingly so pauses and seeks still take effect.
    function waitForLight(t,end){
        if(!playing||old)return false;
        let next=end;
        for(const s of lights){
            if(!s.power&&!s.endPower)continue;
            if(t<s.startDelay)next=Math.min(next,s.startDelay);
            else if(s.continuous||t<s.startDelay+s.duration)return false;
        }
        if(next<=t)return false;
        const ms=Math.min((next-t)*1000,clock||preview?100:86400000);
        timer=setTimeout(wake,Math.max(1,ms));
        return true;
    }
    function tick(now){
        frame=null;
        if(disposed||!playing||doc.hidden)return;
        if(now-last<1000/FPS-.5){schedule();return;}
        if(clock?.isRunning?.()===false){timer=setTimeout(wake,100);return;}
        last=now;
        const t=clock?.getTime?clock.getTime(now,true):(now-epoch)/1000;
        const end=repeat&&!preview?clock?.getDuration?.(true)||Infinity:length;
        if(t>=end)playing=false;
        if(waitForLight(t,end)){
            if(!idle)draw(t);
            else{time=t;config.onLightTime?.(t,true);}
            idle=true;return;
        }
        idle=false;draw(Math.min(t,end));schedule();
    }
    function pause(){
        cancel();playing=false;
        if(!disposed)config.onLightTime?.(time,false);
    }
    function play(offset=0){
        if(!cache||disposed)return;
        cancel();last=-Infinity;editing=false;
        const delay=preview||clock?0:num(config.playbackStartDelayMs,0,60000,0);
        playing=!calm&&moving;
        epoch=performance.now()+delay-1000*offset;draw(offset);
        idle=false;
        if(playing&&delay)timer=setTimeout(wake,delay);
        else if(waitForLight(offset,length))idle=true;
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
        const size=lightSize(image.naturalWidth||image.width,image.naturalHeight||image.height);
        const source=doc.createElement('canvas');
        const w=source.width=canvas.width=size.width,h=source.height=canvas.height=size.height;
        source.getContext('2d').drawImage(image,0,0,w,h);
        cache={doc,w,h,source,masks:[],sprites:[]};
        syncSurfaces(cache,lights,tints);
        config.onResize?.(canvas);
        if(preview)draw(0);else play();
        config.onTransparentFrame?.();config.onReady?.(image);
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;playing=false;cancel();
        if(cache){
            for(const c of [cache.source,cache.bloom,cache.layer,...cache.sprites.map(s=>s?.canvas),...cache.masks.map(mask=>mask?.canvas)])if(c)c.width=c.height=1;
            cache=null;
        }
        doc.removeEventListener('visibilitychange',visibility);
        if(image&&!isPreloaded)image.onload=image.onerror=null;
    }
    cleanup.play=play;cleanup.pause=pause;
    cleanup.seek=(t,showSource=false,progress=0)=>{
        pause();editing=preview&&showSource;editProgress=clamp(progress,0,1);draw(t);
    };
    cleanup.compare=show=>{
        if(!preview||disposed||show===comparing)return;
        comparing=show;
        cancel();draw(time);
        // Holding Before pauses the preview at the exact frame being compared.
        if(!show&&playing){
            epoch=performance.now()-time*1000;
            if(!waitForLight(time,length))schedule();
        }
    };
    cleanup.findSpots=()=>preview&&cache?readBrightSpots(cache):[];
    cleanup.update=next=>{
        if(disposed)return;
        configure(next);
        if(cache)syncSurfaces(cache,lights,tints);
        if(cache?.bloom){cache.bloom.width=cache.bloom.height=1;cache.bloom=null;}
        if(playing&&!moving)pause();
        draw(time);
    };
    cleanup.getDiagnostics=()=>({playing,frameScheduled:frame!==null,timerScheduled:timer!==null,
        pixels:cache?[cache.bloom,cache.layer,...cache.sprites.map(s=>s?.canvas),...cache.masks.map(m=>m?.canvas)].reduce((n,c)=>n+(c?c.width*c.height:0),2*cache.w*cache.h):0});
    doc.addEventListener('visibilitychange',visibility);
    if(isPreloaded)ready();
    else if(image&&src){
        image.onload=ready;image.onerror=()=>{if(!disposed)config.onError?.();};image.src=src;
    }else config.onError?.();
    return cleanup;
}
