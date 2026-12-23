// Magic & Celebration. "affection" remains the project and export identifier.
import { createEffectImage, mountPlannerTimedEffect } from './effect-media.js';

export const MAX_ANIMATED_PIXELS=1280*720;
export const MAX_PARTICLES=120;
export const TARGET_FPS=30;
export const MAX_PATH_POINTS=250;
export const MAX_CENTERS=6;
const TAU=2*Math.PI;
export const KINDS=Object.freeze({
    hearts:'Hearts',confetti:'Confetti',sparkles:'Sparkles',fireworks:'Fireworks',
    trail:'Magic trail',balloons:'Balloons',custom:'Custom',orb:'Orbs'
});
// Label, style, movement, playback, amount, speed, size, spread, palette.
export const PRESETS=Object.freeze({
    love:['Love and Friendship','hearts','up','continuous',44,90,34,36,'rose'],
    wish:['Make a Wish','sparkles','up','continuous',54,72,32,55,'gold'],
    reward:['Well Done','confetti','points','burst',60,110,16,84,'candy'],
    party:['Party Time','confetti','down','continuous',60,106,16,40,'candy'],
    sky:['Festival Sky','fireworks','points','continuous',60,94,15,76,'bright'],
    finale:['Grand Finale','fireworks','points','burst',98,95,17,90,'gold'],
    wand:['Magic Wand','trail','path','continuous',56,100,27,22,'bright'],
    discovery:['Magical Discovery','sparkles','points','burst',80,95,44,66,'gold'],
    birthday:['Happy Birthday','balloons','up','continuous',46,74,60,42,'candy'],
    surprise:['Birthday Surprise','balloons','points','burst',60,100,54,86,'pastel'],
    pictures:['My Pictures','custom','up','continuous',38,85,54,26,'candy'],
    affection:['Heart to Heart','hearts','path','continuous',38,110,27,23,'rose'],
    classic:['Classic Orbs','orb','path','continuous',40,100,15,20,'single']
});
const COLORS={
    rose:['#ff3971','#ff87a1','#f32056','#ff5349','#ffc3d9'],
    candy:['#fa4075','#ffb81c','#14d6bc','#7560ff','#ff7044','#49b7ff'],
    bright:['#ffdb54','#3de9ff','#ff60cc','#8a83ff','#75ffad'],
    pastel:['#ff92c4','#94e4ff','#ffe59c','#c0a0ff','#81edc7'],
    gold:['#fff4bb','#ffb028','#ffe073','#fffaf3']
};
function number(v,fallback,min,max){
    const n=typeof v==='number'||typeof v==='string'&&v.trim()?Number(v):NaN;
    return Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback;
}
const unit=x=>Math.min(1,Math.max(0,x));
const wrap=x=>x-Math.floor(x);
const valid=(o,k)=>typeof k==='string'&&Object.hasOwn(o,k);
export function celebrationPreset(key){
    const [,kind,motion,mode,level,speed,size,spread,palette]=PRESETS[valid(PRESETS,key)?key:'love'];
    return {kind,motion,mode,speed,size,spread,palette,startIntensity:level,endIntensity:level,
        color:kind==='hearts'?'#ff4884':'#ffe793',opacity:1,inward:false};
}
function cleanPairs(raw,limit){
    const out=[];
    if(Array.isArray(raw))for(let i=0;i+1<raw.length&&i<limit*2;i+=2){
        if(Number.isFinite(raw[i])&&Number.isFinite(raw[i+1]))out.push(unit(raw[i]),unit(raw[i+1]));
    }
    return out;
}
export const MAX_BURSTS=32,MAX_EXTRAS=7,MAX_STROKES=40;
function cleanStrokes(raw){
    if(!Array.isArray(raw))return [];
    const strokes=[];
    for(const stroke of raw.slice(0,MAX_STROKES)){
        const points=cleanPairs(stroke?.points,MAX_PATH_POINTS);
        if(points.length)strokes.push({points,width:number(stroke.width,.1,.01,.6)});
    }
    return strokes;
}
export function celebrationSettings(input={}){
    const c=input&&typeof input==='object'?input:{};
    const legacy=!c.magicVersion&&!c.kind&&('shape' in c||'flowRate' in c||'startX' in c);
    const kind=legacy?(c.shape==='heart'?'hearts':'orb'):valid(KINDS,c.kind)?c.kind:'hearts';
    const d=celebrationPreset(Object.keys(PRESETS).find(key=>PRESETS[key][1]===kind));
    const n=(key,fallback,min=0,max=100)=>number(c[key],fallback,min,max);
    const path=cleanPairs(c.path,MAX_PATH_POINTS),centers=cleanPairs(c.centers,MAX_CENTERS);
    const mode=c.mode==='burst'||c.mode==='continuous'?c.mode:d.mode;
    const speed=legacy?n('speed',.5,.1,3)*100:n('speed',d.speed,10,300);
    const level=legacy?Math.round(n('flowRate',5,0,10)*10):n('startIntensity',d.startIntensity);
    const motion=['up','down','left','right','path','points','collect','shape'].includes(c.motion)?c.motion:d.motion;
    return {
        // Version 1 used duration only for the intensity ramp. Preserve
        // that playback until the author chooses a new duration.
        magicVersion:legacy||c.magicVersion===1?1:2,kind,mode,speed,
        // Only new Continuous effects opt in. A saved finite duration stays finite.
        keepUntilSlideEnd:mode==='continuous'&&c.keepUntilSlideEnd===true,
        motion:legacy?'path':kind==='trail'&&!['collect','shape'].includes(motion)?'path':motion,
        targetX:n('targetX',.5,0,1),targetY:n('targetY',.5,0,1),
        outline:['circle','star','heart','drawn'].includes(c.outline)?c.outline:'heart',
        ending:['fade','finish'].includes(c.ending)?c.ending:'stop',
        magic:['appear','hide'].includes(c.magic)?c.magic:'none',
        strokes:cleanStrokes(c.strokes),
        repeats:Math.round(n('repeats',1,1,MAX_BURSTS)),interval:n('interval',1,.1,86400),
        cues:Array.isArray(c.cues)?[...new Set(c.cues.slice(0,MAX_BURSTS).filter(v=>Number.isFinite(v)&&v>=0&&v<86400))].sort((a,b)=>a-b):[],
        startX:n('startX',legacy ? .2:.14,0,1),startY:n('startY',legacy ? .5:.68,0,1),
        endX:n('endX',legacy ? .8:.86,0,1),endY:n('endY',legacy ? .5:.32,0,1),
        curveHeight:n('curveHeight',-100,-300,300),path:path.length>=4?path:[],
        centers:centers.length?centers:kind==='fireworks'?[.26,.38,.7,.32,.49,.55]:[.5,.56],
        inward:c.inward===true,startIntensity:level,endIntensity:n('endIntensity',level),
        spread:n('spread',legacy?20:d.spread),size:n('size',legacy?15:d.size,4,120),
        opacity:n('opacity',1,0,1),palette:legacy?'single':valid(COLORS,c.palette)||c.palette==='single'?c.palette:d.palette,
        color:typeof c.color==='string'&&/^#[0-9a-f]{6}$/i.test(c.color)?c.color:legacy?'#ffb6c1':d.color,
        delay:n('delay',0,0,86400),duration:n('duration',mode==='burst'?2.5:5,.1,86400),
        seed:Math.round(n('seed',2013,1,2147483647)),classic:legacy||c.classic===true,
        sound:['match','chime','pop','applause','cheer','recording'].includes(c.sound)?c.sound:'off',
        volume:n('volume',28),duck:c.duck!==false,recording:typeof c.recording==='string'?c.recording:''
    };
}

export function celebrationSize(width,height){
    const w=number(width,1280,1,1e9),h=number(height,720,1,1e9);
    const s=Math.min(1,8192/w,8192/h,Math.sqrt(MAX_ANIMATED_PIXELS/(w*h)));
    return {width:Math.max(1,Math.floor(w*s)),height:Math.max(1,Math.floor(h*s))};
}
function timed(c){
    if(c.awaitingDuration)return false;
    return c.keepUntilSlideEnd||c.mode==='burst'||c.magic!=='none'||c.ending!=='stop'||c.magicVersion!==1||c.endIntensity===0;
}
// Cues use slide time. For a sequence, each burst has its own clock within
// the overall duration. Gaps are quiet and seeking needs no particle history.
export function celebrationBeat(c,t){
    const local=t-c.delay;
    if(c.mode!=='burst'||(!c.cues.length&&c.repeats===1))return {local,duration:c.duration,index:0};
    let index,start,next;
    if(c.cues.length){
        index=c.cues.findLastIndex(at=>at<=t);
        if(index<0||c.cues[index]<c.delay)return null;
        start=c.cues[index]-c.delay;
        next=c.cues[index+1]??Infinity;
    }else{
        index=Math.min(c.repeats-1,Math.floor((local+1e-9)/c.interval));
        if(index<0)return null;
        start=index*c.interval;
        next=c.delay+start+c.interval;
    }
    const duration=Math.min(2.5,next-c.delay-start,c.duration-start);
    return local-start<duration?{local:Math.max(0,local-start),duration,index}:null;
}
export function celebrationAmount(c,t){
    if(t<c.delay||timed(c)&&t>=c.delay+c.duration)return 0;
    const f=unit((t-c.delay)/c.duration);
    return (c.startIntensity+(c.endIntensity-c.startIntensity)*f*f*(3-2*f))/100;
}
export function particleLimit(kind){
    return kind==='balloons'?36:kind==='custom'?60:kind==='trail'?84:MAX_PARTICLES;
}
function randomSource(seed){
    let state=seed>>>0;
    return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
}
function particles(seed){
    const rnd=randomSource(seed);
    return Array.from({length:MAX_PARTICLES},()=>({
        phase:rnd(),x:rnd()-.5,y:rnd()-.5,scale:.6+rnd()*.64,
        speed:.75+rnd()*.5,spin:rnd()*TAU,a:rnd()*TAU,shade:Math.floor(rnd()*60)
    }));
}

// Store equal-distance samples so a slow mouse stroke doesn't slow down
// the animation. A quadratic curve retains the original Affection anchors.
export function celebrationRoute(c,w,h,scale=1){
    const shape=c.motion==='shape'&&c.outline!=='drawn';
    const xy=shape?[]:c.path.slice(),distance=[0];
    if(shape){
        const count=c.outline==='star'?10:160;
        const radius=Math.min(w,h)*.38;
        for(let i=0;i<=count;i++){
            const a=TAU*i/count;
            const r=c.outline==='star'&&i%2 ? .44 : 1;
            const x=c.outline==='heart'?Math.sin(a)**3:Math.sin(a)*r;
            const y=c.outline==='heart'?(-13*Math.cos(a)+5*Math.cos(2*a)+2*Math.cos(3*a)+Math.cos(4*a)-2)/16:-Math.cos(a)*r;
            xy.push(.5+radius*x/w,.5+radius*y/h);
        }
    }
    if(!xy.length){
        for(let i=0;i<=96;i++){
            const t=i/96;
            xy.push(c.startX+(c.endX-c.startX)*t,c.startY+(c.endY-c.startY)*t+2*t*(1-t)*c.curveHeight*scale/h);
        }
    }
    let total=0;
    for(let i=2;i<xy.length;i+=2){
        total+=Math.hypot(w*(xy[i]-xy[i-2]),h*(xy[i+1]-xy[i-1]));
        distance.push(total);
    }
    const route=new Float32Array(514);
    let j=1;
    for(let i=0;i<=256;i++){
        const pos=total*i/256;
        while(j<distance.length-1&&pos>distance[j])j++;
        const f=(pos-distance[j-1])/(distance[j]-distance[j-1]||1);
        route[i*2]=w*(xy[j*2-2]*(1-f)+xy[j*2]*f);
        route[i*2+1]=h*(xy[j*2-1]*(1-f)+xy[j*2+1]*f);
    }
    return route;
}
function sample(route,u,axis){
    const p=unit(u)*256,i=Math.min(255,Math.floor(p)),j=i*2+axis;
    return route[j]+(route[j+2]-route[j])*(p-i);
}
function surface(doc,w,h){
    const s=doc.createElement('canvas');s.width=w;s.height=h;return s;
}


// Cache every gradient, highlight and outline once at a bounded size.
function sprite(doc,kind,color,index){
    const tile=surface(doc,128,kind==='balloons'?246:128),g=tile.getContext('2d');
    g.translate(64,64);g.fillStyle=color;
    if(kind==='orb'){
        g.beginPath();g.arc(0,0,61,0,TAU);g.fill();
    }else if(kind==='confetti'){
        const paper=g.createLinearGradient(-30,-45,30,45);
        paper.addColorStop(0,'#ffffff');paper.addColorStop(.19,color);paper.addColorStop(1,color);
        g.fillStyle=paper;
        if(index%3===1){
            g.strokeStyle=paper;g.lineWidth=20;
            g.beginPath();g.moveTo(-24,-54);g.bezierCurveTo(50,-28,-50,28,24,54);g.stroke();
        }else{
            g.fillRect(-30,-55,60,110);g.fillStyle='#00000024';g.fillRect(17,-55,13,110);
        }
    }else if(kind==='hearts'||kind==='balloons'){
        const fill=g.createRadialGradient(-24,-29,4,0,0,67);
        fill.addColorStop(0,'#ffffff');fill.addColorStop(.25,color);
        fill.addColorStop(.86,color);fill.addColorStop(1,'#522249');
        g.fillStyle=fill;g.strokeStyle='#47154735';g.lineWidth=2;
        if(kind==='hearts'){
            const heart=new Path2D('M0 56 C-12 44 -61 16 -61 -18 C-61 -54 -20 -64 0 -34 C20 -64 61 -54 61 -18 C61 16 12 44 0 56Z');
            g.fill(heart);g.stroke(heart);
        }else{
            const body=new Path2D('M0 59 C-29 49 -50 18 -50 -12 A50 49 0 0 1 50 -12 C50 18 29 49 0 59Z');
            g.fill(body);g.stroke(body);
            g.fillStyle=color;g.fill(new Path2D('M0 55 L-7 68 H7Z'));
            g.strokeStyle='#fffceddc';g.lineWidth=2.3;
            g.stroke(new Path2D(index%2?'M0 67 C25 114 -31 122 -9 178':'M0 67 C-25 114 31 122 9 178'));
        }
        g.fillStyle='#ffffff92';g.beginPath();g.ellipse(-26,-30,6,13,.64,0,TAU);g.fill();
    }else{
        const glow=g.createRadialGradient(0,0,0,0,0,64);
        glow.addColorStop(0,'#ffffff');glow.addColorStop(.19,color);glow.addColorStop(.45,color+'69');glow.addColorStop(1,color+'00');
        g.fillStyle=glow;g.fillRect(-64,-64,128,128);
        g.fillStyle='#fffef5';
        g.fill(new Path2D('M0 -60 Q5 -5 46 0 Q5 5 0 60 Q-5 5 -46 0 Q-5 -5 0 -60'));
    }
    return tile;
}
function palette(c){return c.palette==='single'?[c.color]:COLORS[c.palette];}

function render(g,c,w,h,beat,amount,points,tiles,colors,route,scale,remaining,fade){
    const {local,duration}=beat;
    const burst=c.mode==='burst',fire=c.kind==='fireworks',trail=c.kind==='trail';
    const sparkle=c.kind==='sparkles'||trail||fire,balloon=c.kind==='balloons';
    const path=c.motion==='path',fixed=c.motion==='points';
    const ratio=local/duration,speed=c.speed*.01;
    const count=particleLimit(c.kind)*amount,n=Math.ceil(count);
    const period=fire?1.9:trail?3.1:balloon?6.2:4.1;
    // Stop spawning during the tail. Ease the last cycle forward just
    // enough for the slowest particle to leave before the deadline.
    const tail=Math.min(duration*.7,period/speed);
    const finish=c.ending==='finish'&&!burst?unit(1-remaining/tail):0;
    const extra=finish*finish*Math.max(0,1/.75-tail*speed/period);
    const seconds=local*speed+extra*period;
    const phase=burst?unit(ratio)**(1/Math.sqrt(speed)):seconds/period;
    const elapsed=finish*tail*speed/period+extra;
    const cycle=c.inward?1-unit(phase):unit(phase);
    const centers=c.centers.length/2;
    const size=c.size*scale,spread=c.spread*scale;
    const margin=size*(balloon?1.45:.7);
    const width=w+2*margin,height=h+2*margin;
    const sideways=c.motion==='left'||c.motion==='right';
    const direction=c.motion==='up'||c.motion==='left'?-1:1;
    g.lineCap='round';
    for(let i=0;i<n;i++){
        const p=points[i];
        let u,x,y,rotation=0,squash=1,d=size*p.scale;
        let alpha=c.opacity*fade*Math.min(1,count-i);
        if(finish){
            // Each motion has its own stagger and speed. A completed
            // cycle must never wrap and reappear during the tail.
            let distance=elapsed*p.speed,age=wrap(phase*p.speed+p.phase);
            if(fixed){distance=elapsed;age=wrap(phase-(i%centers)/centers);}
            else if(c.motion==='shape'){
                distance=elapsed;age=wrap(phase+(c.inward?-1:1)*i/n);
                alpha*=unit((1-age)*10);
            }else if(path&&trail){distance=elapsed;age=wrap(phase);}
            else if(path&&c.classic){distance*=period*.3;age=wrap(seconds*.3*p.speed-p.phase);}
            if(age<distance)continue;
        }
        let color=(c.kind==='custom'?i+beat.index:p.shade)%tiles.length;
        if(c.motion==='collect'){
            const travel=burst?unit((phase-p.phase*.32)/.68):wrap(phase*p.speed+p.phase);
            u=c.inward?1-travel:travel;
            const t=1-(1-u)**2,arc=Math.sin(Math.PI*t)*spread;
            x=(p.x+.5)*(1-t)*w+c.targetX*w*t+arc*Math.cos(p.a);
            y=(p.y+.5)*(1-t)*h+c.targetY*h*t+arc*Math.sin(p.a);
            d*=1-.65*t;alpha*=unit(u*10)*unit((1-u)*9);
        }else if(c.motion==='shape'){
            const offset=(c.inward?-1:1)*phase;
            u=wrap(i/Math.max(1,n)+offset);
            if(c.outline==='drawn')u=1-Math.abs(2*u-1);
            x=sample(route,u,0)+p.x*spread*.23;
            y=sample(route,u,1)+p.y*spread*.23;
            if(burst)alpha*=unit(phase*6)*unit((1-phase)*6);
        }else if(path){
            if(trail){
                const head=burst?phase:wrap(phase);
                const lag=i===0?0:.32*p.phase;
                u=head*1.33-lag;
                if(u<0||u>1)continue;
                const fuzz=lag*spread*4;
                x=sample(route,u,0)+p.x*fuzz;
                y=sample(route,u,1)+p.y*fuzz+lag*lag*h*.16;
                alpha*=1-lag*2.65;d*=i===0?1.9:1-lag*2;
            }else{
                const progress=burst?phase*1.28-p.phase*.28:
                    c.classic?seconds*.3*p.speed-p.phase:wrap(phase*p.speed+p.phase);
                if(progress<0&&!burst)continue;
                u=burst?progress:wrap(progress);
                if(u<0||u>1)continue;
                x=sample(route,u,0)+p.x*spread;
                y=sample(route,u,1)+p.y*spread;
                if(c.classic)d*=.77;
            }
            alpha*=unit(Math.min(u,1-u)*(c.classic?5:14));
        }else if(fixed){
            const k=i%centers;
            const elapsed=burst?(phase-k*.32/centers)/(1-k*.32/centers):wrap(phase-k/centers);
            if(elapsed<0||elapsed>1)continue;
            u=c.inward?1-elapsed:elapsed;
            const radius=Math.min(w,h)*(.08+c.spread*.005)*p.speed;
            const distance=radius*(1-(1-u)**3);
            const sx=c.centers[k*2]*w,sy=c.centers[k*2+1]*h;
            const dx=Math.cos(p.a),dy=Math.sin(p.a);
            x=sx+dx*distance;
            y=sy+dy*distance;
            if(balloon||c.kind==='hearts'){
                y=sy-h*u*.88+dy*distance*.4;
                x+=Math.sin(6*u+p.spin)*spread*.35;
            }else if(fire){
                y+=h*.21*u*u;
                color=(k+Math.floor((burst?0:phase-k/centers))+colors.length)%colors.length;
                alpha*=unit(u*25)*unit((1-u)*2.5);
                const tail=radius*.25*(1-u)**2;
                g.globalAlpha=alpha*.85;g.strokeStyle=colors[color];g.lineWidth=Math.max(.7,d*.16);
                g.beginPath();g.moveTo(x,y);g.lineTo(x-dx*tail,y-dy*tail-h*u*.018);g.stroke();
            }else if(c.kind==='confetti'){
                y+=h*(u*u*1.08-.58*u);
            }
            alpha*=unit(u*16)*unit((1-u)*4);
        }else{
            u=burst?unit(cycle*1.38-p.phase*.38):wrap(phase*p.speed+p.phase);
            const along=direction===1?u:1-u;
            const drift=spread*Math.sin(p.spin+u*TAU*p.speed)*.6;
            x=sideways?along*width-margin:(p.x+.5)*w+drift;
            y=sideways?(p.y+.5)*h+drift:along*height-margin;
            if(c.kind==='sparkles'){
                x=(p.x+.5)*w+(sideways?direction:0)*(u-.5)*spread;
                y=(p.y+.5)*h+(sideways?0:direction)*(u-.5)*spread;
            }
            alpha*=unit(u*9)*unit((1-u)*5);
        }
        if(alpha<.003)continue;
        if(c.kind==='confetti'){
            rotation=p.spin+u*p.speed*13;squash=.14+.86*Math.abs(Math.cos(p.spin+u*17));
        }else if(sparkle){
            const pulse=.54+.46*Math.sin(u*TAU*3+p.spin);
            d*=.57+.76*pulse;alpha*=.42+.58*pulse;rotation=u+p.spin*.2;
        }else if(balloon||c.kind==='hearts'&&!c.classic){
            rotation=.25*Math.sin(p.spin+u*TAU*1.5);
        }
        const tile=tiles[color];
        if(c.kind==='custom')d*=Math.min(1,tile.width/tile.height);
        const th=d*tile.height/tile.width;
        g.globalAlpha=alpha;
        if(rotation){g.save();g.translate(x,y);g.rotate(rotation);g.scale(squash,1);}
        g.drawImage(tile,(rotation?0:x)-d/2,(rotation?0:y)-(balloon?d:th)/2,d,th);
        if(rotation)g.restore();
    }
}


// Local sound effects. Create a single short buffer only when sound is enabled.
export function celebrationSamples(kind,rate=22050){
    const rnd=randomSource(336);
    const data=new Float32Array(Math.round(rate*2.6));
    function tone(start,freq,length,level,sweep=0){
        const at=Math.floor(start*rate),n=Math.min(data.length-at,Math.floor(length*rate));
        let phase=0;
        for(let i=0;i<n;i++){
            const u=i/n;
            phase+=TAU*freq*(1+sweep*u)/rate;
            data[at+i]+=level*Math.min(1,i/(rate*.008))*(1-u)**3*Math.sin(phase);
        }
    }
    if(kind==='pop'){
        for(let i=0;i<5;i++)tone(.125*i,260+rnd()*250,.17,.58,3);
    }else if(kind==='chime'){
        [784,988,1175,1568,1976].forEach((f,i)=>{
            tone(i*.12,f,1.44,.28);tone(i*.12,2.01*f,.66,.09);
        });
    }else{
        // Overlapping handclaps with a short, filtered decay.
        for(let i=0;i<115;i++){
            const at=Math.floor(rnd()*rate*2.25),gain=.08+.19*rnd();
            let prev=0;
            for(let j=0;j<rate*.095;j++){
                const r=2*rnd()-1;
                data[at+j]+=gain*(r-.46*prev)*(1-j/(rate*.095))**4;
                prev=r;
            }
        }
        if(kind==='cheer'){
            for(let i=0;i<38;i++){
                const start=rnd()*.74,f=200+rnd()*350,duration=.8+rnd()*1.03;
                tone(start,f,duration,.047,.65);
                tone(start,2*f,duration,.034,.65);
            }
            tone(.19,1150,1.2,.055,.94);
        }
    }
    for(let i=0;i<data.length;i++)data[i]=Math.max(-.96,Math.min(.96,data[i]));
    return data;
}
function celebrationAudio(config){
    let audio,source,gain,buffer,clip,key='',failed=false,active=false,last=-1,lastBeat=-1;
    const warn=()=>config.onSoundBlocked?.();
    function pause(){
        if(source){source.stop();source.disconnect();source=null;}
        if(clip)clip.pause();
        active=false;last=-1;
    }
    function close(){
        pause();
        if(audio){audio.close().catch(()=>{});audio=null;}
        if(clip){clip.onerror=null;clip.removeAttribute('src');clip.load();clip=null;}
        buffer=gain=null;key='';failed=false;
    }
    function sync(c,t,narrating){
        const beat=celebrationBeat(c,t),burst=c.mode==='burst';
        if(c.sound==='off'||!c.volume||!beat||t<c.delay||timed(c)&&t>=c.delay+c.duration){if(active)pause();return;}
        if(lastBeat!==beat.index){pause();lastBeat=beat.index;}
        const {local,duration}=beat;
        const sound=c.sound==='match'?({confetti:'applause',fireworks:'cheer',balloons:'pop'}[c.kind]||'chime'):c.sound;
        const next=sound==='recording'?c.recording:sound;
        if(key!==next){close();key=next;}
        if(!next||failed)return;
        if(last>local+.05 || last>=0&&local-last>.75)pause();
        last=local;
        const gainTail=c.ending==='fade'?Math.min(1,c.duration*.35):.2;
        const volume=c.volume/100*(narrating&&c.duck ? .28 : 1)*(timed(c)?unit((duration-local)/gainTail):1);
        try{
            if(sound==='recording'){
                if(!clip){
                    const url=config.resolveRecording?.(key)??config.preparedAudioSource?.(key)??key;
                    if(!url){failed=true;warn();return;}
                    const item=clip=new Audio();
                    clip.onerror=()=>{if(item===clip){failed=true;warn();}};
                    clip.src=url;
                }
                clip.volume=volume;clip.loop=!burst;
                if(!active){
                    const current=clip;active=true;
                    clip.currentTime=clip.duration && !burst?local%clip.duration:local;
                    clip.play().catch(()=>{if(active&&current===clip){failed=true;warn();}});
                }
                return;
            }
            if(!audio){
                audio=new AudioContext();
                gain=audio.createGain();gain.gain.value=0;gain.connect(audio.destination);
                const samples=celebrationSamples(sound);
                buffer=audio.createBuffer(1,samples.length,22050);
                buffer.getChannelData(0).set(samples);
            }
            gain.gain.setTargetAtTime(volume,audio.currentTime,.035);
            if(!active){
                active=true;
                if(burst&&local>=buffer.duration)return;
                if(audio.state==='suspended')audio.resume().catch(warn);
                source=audio.createBufferSource();source.buffer=buffer;source.loop=!burst;
                source.connect(gain);source.start(0,local%buffer.duration);
            }
        }catch{pause();failed=true;warn();}
    }
    return {sync,pause,close};
}


// A normalized brush stroke has the same coverage in preview and export.
export function paintProtection(g,strokes,w,h){
    g.save();g.lineCap=g.lineJoin='round';g.strokeStyle='#fff';
    for(const {points,width} of strokes){
        g.lineWidth=Math.min(w,h)*width;
        g.beginPath();g.moveTo(points[0]*w,points[1]*h);
        for(let i=2;i<points.length;i+=2)g.lineTo(points[i]*w,points[i+1]*h);
        if(points.length===2)g.lineTo(points[0]*w+.01,points[1]*h);
        g.stroke();
    }
    g.restore();
}
function reveal(g,source,w,h,f){
    if(f<=0)return;
    g.drawImage(source,0,0);
    if(f>=1)return;
    const x=w/2,y=h/2,r=Math.hypot(x,y),edge=r*.085;
    const radius=(r+2*edge)*f-edge;
    const glow=g.createRadialGradient(x,y,Math.max(0,radius-edge),x,y,radius+edge);
    glow.addColorStop(0,'#fff');glow.addColorStop(1,'#fff0');
    g.globalCompositeOperation='destination-in';g.fillStyle=glow;g.fillRect(0,0,w,h);
    g.globalCompositeOperation='source-over';
}
function shimmer(g,w,h,f,points,star,scale,opacity){
    const x=w/2,y=h/2,r=Math.hypot(x,y),edge=r*.085,radius=(r+2*edge)*f-edge;
    for(const p of points){
        const a=p.a+f*.6,b=radius+edge*p.x*2;
        const d=scale*p.scale*(18+14*Math.sin(p.spin+f*24));
        g.globalAlpha=opacity*unit(Math.min(f,1-f)*8);
        g.drawImage(star,x+b*Math.cos(a)-d/2,y+b*Math.sin(a)-d/2,d,d);
    }
    g.globalAlpha=1;
}

function plannerUntimedMount(canvas,ctx,config){
    const doc=canvas.ownerDocument||document;
    const media=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    const preview=config.celebrationPreview===true,clock=preview?null:config.playbackClock;
    const src=config.imgSrc||config.layerImageSrc||'',custom=config.imgSrc2||'';
    const sound=celebrationAudio(config);
    let c=celebrationSettings(config),points=particles(c.seed);
    const extras=Array.isArray(config.images)?config.images.slice(0,MAX_EXTRAS).filter(url=>typeof url==='string'&&url):[];
    const pictures=[],urls=[custom,...extras].filter(Boolean);
    let source=null,tiles=[],colors=[],route,scale=1,artKey='',routeKey='';
    let mask=null,maskKey='',layer=null,star=null;
    let ready=false,disposed=false,remaining=1+urls.length;
    const owned=[];
    let frame=null,timer=null,last=-Infinity,time=0,epoch=0,hiddenAt=null;
    let playing=!preview,previous=-1,lastAdvance=0,audible=!preview;
    const length=()=>c.delay+c.duration;
    function followSlide(){
        if(!c.keepUntilSlideEnd||!clock)return;
        // The clock starts after the first paint. Narration metadata may
        // arrive later, so never stop at the cached preview length.
        const end=clock.getDuration?.(true);
        c.awaitingDuration=!(Number.isFinite(end)&&end>0);
        if(!c.awaitingDuration)c.duration=Math.max(.001,end-c.delay);
    }
    const plannerEnd=preview&&config.plannerDuration>2?Number(config.plannerDuration):Infinity;
    function releaseTiles(){
        for(const item of tiles)if(!pictures.includes(item))item.width=item.height=1;
        tiles=[];
    }
    function prepare(){
        const w=canvas.width,h=canvas.height;
        const next=[c.kind,c.palette,c.color].join('/');
        if(next!==artKey){
            artKey=next;releaseTiles();colors=palette(c);
            if(c.kind==='custom'&&pictures.some(Boolean))tiles=pictures.filter(Boolean);
            else tiles=colors.map((color,i)=>sprite(doc,c.kind,color,i));
        }
        if(c.magic!=='none'&&source&&!star)star=sprite(doc,'sparkles','#ffe177',0);
        const protection=JSON.stringify(c.strokes);
        if(maskKey!==protection){
            maskKey=protection;
            if(c.strokes.length){
                mask??=surface(doc,w,h);layer??=surface(doc,w,h);
                const g=mask.getContext('2d');
                g.clearRect(0,0,w,h);paintProtection(g,c.strokes,w,h);
            }else if(mask){
                mask.width=layer.width=1;mask=layer=null;
            }
        }
        const line=JSON.stringify([c.motion,c.outline,c.startX,c.startY,c.endX,c.endY,c.curveHeight,c.path,c.classic]);
        if(routeKey!==line){
            routeKey=line;
            scale=c.classic&&source?source.originalScale:Math.max(.08,Math.min(w/960,h/540));
            route=celebrationRoute(c,w,h,scale);
        }
    }
    function cancel(){
        if(frame!==null)cancelAnimationFrame(frame);
        if(timer!==null)clearTimeout(timer);
        frame=timer=null;
    }
    function wake(){timer=null;schedule();}
    function schedule(wait=0){
        if(disposed||!playing||!ready||doc.hidden||frame!==null||timer!==null)return;
        if(wait>.045)timer=setTimeout(wake,Math.min(clock ? .15 : 60,wait)*1000);
        else frame=requestAnimationFrame(tick);
    }
    function paint(t,force=false,motion=t){
        time=Math.max(0,t);
        if(disposed||!ready)return;
        const still=media?.matches&&!preview;
        const at=still&&time>=c.delay && !(timed(c)&&time>=length())?c.delay+c.duration*.42:time;
        const beat=celebrationBeat(c,still?at:motion);
        const remaining=c.awaitingDuration?Infinity:length()-at;
        const fade=c.ending==='fade'?unit(remaining/Math.min(1,c.duration*.35)):1;
        const amount=beat?celebrationAmount(c,at):0;
        const visible=amount*c.opacity*fade;
        const magic=source&&c.magic!=='none';
        if(force||previous!==visible||visible>0&&!still||magic){
            const w=canvas.width,h=canvas.height;
            ctx.save();ctx.setTransform(1,0,0,1,0,0);
            ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
            ctx.clearRect(0,0,w,h);
            let f=0;
            if(magic){
                const progress=time>=length()?1:still?Number(time>=c.delay):unit((time-c.delay)/c.duration);
                f=c.magic==='hide'?1-progress:progress;
                reveal(ctx,source,w,h,f);
            }else if(source)ctx.drawImage(source,0,0);
            else if(previous<0){
                ctx.fillStyle='transparent';ctx.fillRect(0,0,1,1);
                config.onTransparentFrame?.();
            }
            const shine=f>0&&f<1&&c.opacity;
            if(visible||shine){
                const g=mask?layer.getContext('2d'):ctx;
                if(mask){g.save();g.clearRect(0,0,w,h);}
                if(shine)shimmer(g,w,h,f,points,star,scale,c.opacity*fade);
                if(visible)render(g,c,w,h,beat,amount,points,tiles,colors,route,scale,remaining,fade);
                if(mask){
                    g.globalAlpha=1;g.globalCompositeOperation='destination-out';
                    g.drawImage(mask,0,0);g.restore();ctx.drawImage(layer,0,0);
                }
            }
            ctx.restore();previous=visible;
        }
        config.onCelebrationTime?.(time,playing);
    }
    function tick(now){
        frame=null;
        if(disposed||!playing||doc.hidden)return;
        if(now-last<1000/TARGET_FPS-.5){schedule();return;}
        last=now;
        followSlide();
        const sample=clock?.getTime?clock.getTime(now,c.keepUntilSlideEnd):(now-epoch)/1000;
        if(clock && (clock.isRunning?.()===false||sample===time&&now-lastAdvance>180)){
            sound.pause();schedule(.08);return;
        }
        if(sample!==time)lastAdvance=now;
        const repeatPreview=preview&&!timed(c);
        const t=repeatPreview?Math.max(0,sample)%length():sample;
        const local=repeatPreview&&!c.delay&&c.startIntensity===c.endIntensity?sample:t;
        const end=timed(c)&&t>=length();
        if(!end&&!c.keepUntilSlideEnd&&sample>=plannerEnd+c.delay){
            playing=false;sound.pause();paint(t,true,local);return;
        }
        if(end)playing=false;
        paint(end?length():t,false,local);
        if(end){sound.pause();return;}
        if(audible)sound.sync(c,local,clock?.isNarrating?.());
        if(!preview){
            if(t<c.delay){schedule(c.delay-t);return;}
            if(media?.matches||c.magic==='none'&&(!c.opacity||!c.startIntensity&&!c.endIntensity)){
                if(c.awaitingDuration||c.sound!=='off'&&c.volume)schedule(.15);
                else if(timed(c)&&(c.magic!=='none'||c.opacity&&(c.startIntensity||c.endIntensity)))schedule(length()-t);
                return;
            }
        }
        schedule();
    }
    function play(offset=0,withSound=true){
        if(disposed)return;
        cancel();sound.pause();playing=true;audible=withSound;last=-Infinity;
        lastAdvance=performance.now();
        const wait=preview||clock?0:number(config.playbackStartDelayMs,0,0,60000);
        epoch=lastAdvance-offset*1000+wait;
        paint(offset,true);
        if(ready&&preview&&audible&&!doc.hidden)sound.sync(c,offset,false);
        schedule();
    }
    function visibility(){
        if(doc.hidden){cancel();hiddenAt=performance.now();sound.pause();}
        else{
            if(hiddenAt!==null)epoch+=performance.now()-hiddenAt;
            hiddenAt=null;schedule();
        }
    }
    function motion(){if(!disposed){paint(time,true);schedule();}}
    function load(url,index=-1){
        const isParticle=index>=0;
        const resource=url?createEffectImage(config,url):null;
        const image=resource?.image;
        let done=false;
        function finish(ok){
            if(disposed||done)return;
            done=true;
            const w=image?.naturalWidth||image?.width,h=image?.naturalHeight||image?.height;
            if(ok&&w&&h){
                if(isParticle){
                    const s=Math.min(1,256/w,256/h);
                    const picture=pictures[index]=surface(doc,Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s)));
                    picture.getContext('2d').drawImage(image,0,0,picture.width,picture.height);
                }else{
                    const size=celebrationSize(w,h);
                    source=surface(doc,size.width,size.height);source.originalScale=size.width/w;
                    source.getContext('2d').drawImage(image,0,0,size.width,size.height);
                }
            }else if(url)config.onError?.(isParticle);
            if(--remaining)return;
            canvas.width=source?.width||1280;canvas.height=source?.height||720;
            ready=true;prepare();config.onResize?.(canvas);
            if(playing)play(time,audible);else paint(time,true);
            config.onReady?.();
        }
        if(!image)finish(false);
        else if(resource.isPreloaded)finish(true);
        else{owned.push(image);image.onload=()=>finish(true);image.onerror=()=>finish(false);image.src=url;}
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;cancel();sound.close();
        doc.removeEventListener('visibilitychange',visibility);
        media?.removeEventListener?.('change',motion);
        for(const img of owned)img.onload=img.onerror=null;
        owned.length=0;releaseTiles();
        if(source)source.width=source.height=1;
        for(const tile of [...pictures,mask,layer,star])if(tile)tile.width=tile.height=1;
        pictures.length=0;
        source=mask=layer=star=route=points=null;
    }
    cleanup.update=settings=>{
        if(disposed)return;
        const next=celebrationSettings(settings);
        if(next.seed!==c.seed)points=particles(next.seed);
        if(next.sound!==c.sound||next.recording!==c.recording)sound.close();
        if(!next.volume)sound.pause();
        c=next;
        if(ready){prepare();paint(time,true);schedule();}
    };
    cleanup.play=play;
    cleanup.pause=()=>{
        if(disposed)return;
        playing=false;cancel();sound.pause();config.onCelebrationTime?.(time,false);
    };
    cleanup.seek=t=>{if(!disposed){cleanup.pause();paint(number(t,0,0,length()),true);}};
    doc.addEventListener('visibilitychange',visibility);
    media?.addEventListener?.('change',motion);
    load(src);
    urls.forEach(load);
    return cleanup;
}

export function mount(canvas,ctx,config={}){
    // Preview controls update the active renderer directly, including in Planner.
    // A finite celebration must clear itself even if the Planner clock
    // reaches its limit between the final two animation frames.
    const follow=config.keepUntilSlideEnd===true&&config.mode==='continuous';
    if(config.celebrationPreview||follow||config.magicVersion===2 && config.duration<=config.plannerDuration)
        return plannerUntimedMount(canvas,ctx,config);
    return mountPlannerTimedEffect(plannerUntimedMount,canvas,ctx,config);
}
export const runAffection=mount;
