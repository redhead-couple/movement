// Weather & Atmosphere keeps the original "rain" project and player identifier.
import { createEffectImage } from './effect-media.js';

export const MAX_ANIMATED_PIXELS = 1280 * 720;
export const MAX_PARTICLES = 120;
export const TARGET_FPS = 30;
const TAU = Math.PI*2;

// Angle is measured clockwise from north, like the preview arrow.
export const WEATHER = Object.freeze({
    rain:     {label:'Rain',      color:'#bfddff', angle:170, velocity:.86, limit:120, sound:'rain'},
    snow:     {label:'Snow',      color:'#ffffff', angle:165, velocity:.11, limit:120, sound:'wind'},
    leaves:   {label:'Leaves',    color:'#f29b35', angle:150, velocity:.16, limit:62,  sound:'leaves'},
    dust:     {label:'Dust',      color:'#ffedb8', angle:35,  velocity:.035,limit:110, sound:'wind'},
    fog:      {label:'Fog',       color:'#e0ebf4', angle:90,  velocity:.045,limit:2,   sound:'wind'},
    fireflies:{label:'Fireflies', color:'#e2ff71', angle:340, velocity:.032,limit:56,  sound:'night'}
});
export const PRESETS = Object.freeze({
    shower: ['Spring Shower','rain',55,100,170,100],
    drizzle:['Light Drizzle','rain',28,72,183,58],
    storm:  ['Stormy Night','rain',100,160,146,145],
    soft:   ['Gentle Snow','snow',52,76,171,105],
    flurry: ['Snow Flurry','snow',95,148,128,115],
    autumn: ['Autumn Breeze','leaves',52,88,151,110],
    gust:   ['Gust of Leaves','leaves',83,138,112,93],
    light:  ['Sunlit Dust','dust',55,66,38,115],
    mist:   ['Morning Mist','fog',43,68,90,105],
    bank:   ['Rolling Fog','fog',84,117,272,130],
    forest: ['Magical Forest','fireflies',54,84,346,110],
    dusk:   ['Midsummer Night','fireflies',79,120,42,85]
});

function clamp(n,lo,hi){return Math.min(hi,Math.max(lo,n));}
function number(n,fallback,lo,hi){
    const v=typeof n==='number'||typeof n==='string'&&n.trim()?Number(n):NaN;
    return Number.isFinite(v)?clamp(v,lo,hi):fallback;
}
const valid=(object,key)=>typeof key==='string' && Object.hasOwn(object,key);

export function weatherPreset(key){
    const [,kind,intensity,speed,angle,size]=PRESETS[valid(PRESETS,key)?key:'shower'];
    return {kind,startIntensity:intensity,endIntensity:intensity,speed,angle,size,
        color:WEATHER[kind].color,depth:75,opacity:kind==='rain' ? .68:.94,
        length:20,splashBounce:.3,darknessReact:0,blendMode:'source-over'};
}

// Brush coordinates are normalized to the source image. Bound imported work
// as well as strokes created by the editor.
export const MAX_STROKES=96, MAX_POINTS=6144;
function cleanPoints(input,limit){
    const points=[];
    if(Array.isArray(input)){
        for(let i=0;i+1<input.length && i<limit*2;i+=2){
            if(!Number.isFinite(input[i])||!Number.isFinite(input[i+1]))continue;
            points.push(clamp(input[i],0,1),clamp(input[i+1],0,1));
        }
    }
    return points;
}
function cleanStrokes(input){
    const result=[];
    let remaining=MAX_POINTS;
    if(Array.isArray(input))for(const item of input.slice(0,MAX_STROKES)){
        const points=cleanPoints(item?.points,remaining);
        if(!points.length)continue;
        result.push({protect:item.protect===true,size:number(item.size,12,1,60),points});
        remaining-=points.length/2;
        if(!remaining)break;
    }
    return result;
}

function options(c,kind){
    const second=valid(WEATHER,c.second)&&kind!==c.second?c.second:'';
    return {
        strokes:cleanStrokes(c.strokes),ground:cleanPoints(c.ground,256),
        second,secondIntensity:number(c.secondIntensity,38,0,100),
        secondSpeed:number(c.secondSpeed,100,10,300),
        gusts:number(c.gusts,0,0,100),seamless:c.seamless===true,
        loopSeconds:number(c.loopSeconds,6,2,60),
        lightning:c.lightning===true,brightness:number(c.brightness,35,1,100),
        interval:number(c.interval,12,6,60),thunder:c.thunder===true,
        pile:number(c.pile,0,0,25),
        fadeIn:number(c.fadeIn,0,0,60),fadeOut:number(c.fadeOut,0,0,60),
        duck:c.duck===true,recording:typeof c.recording==='string'?c.recording:''
    };
}

// Protect always wins, regardless of painting order. The maker uses this
// same brush geometry for its colored guides.
export function weatherStroke(g,s,w,h){
    const pts=s.points;
    g.lineWidth=Math.max(1,s.size*Math.min(w,h)/100);
    g.lineJoin=g.lineCap='round';
    g.beginPath();g.moveTo(pts[0]*w,pts[1]*h);
    if(pts.length===2)g.lineTo(pts[0]*w+.01,pts[1]*h);
    for(let i=2;i<pts.length;i+=2)g.lineTo(pts[i]*w,pts[i+1]*h);
    g.stroke();
}

function paintMask(doc,w,h,strokes){
    const mask=surface(doc,w,h),g=mask.getContext('2d');
    if(!strokes.some(s=>!s.protect))g.fillRect(0,0,w,h);
    for(const protect of [false,true]){
        g.globalCompositeOperation=protect?'destination-out':'source-over';
        for(const s of strokes)if(s.protect===protect)weatherStroke(g,s,w,h);
    }
    return mask;
}

function snowProfile(w,h,ground,seed){
    const random=randomSource(seed),line=new Path2D(),bank=new Path2D();
    const samples=ground.slice();
    if(samples.length && samples[0]>samples[samples.length-2]){
        for(let i=0,j=samples.length-2;i<j;i+=2,j-=2){
            [samples[i],samples[j]]=[samples[j],samples[i]];
            [samples[i+1],samples[j+1]]=[samples[j+1],samples[i+1]];
        }
    }
    line.moveTo(0,0);bank.moveTo(0,2*h);
    let j=0;
    for(let i=0;i<=180;i++){
        const x=i/180;
        while(j+2<samples.length && samples[j+2]<=x)j+=2;
        let y=samples[j+1]??1;
        if(j+3<samples.length && samples[j+2]>samples[j]){
            y+=(samples[j+3]-y)*clamp((x-samples[j])/(samples[j+2]-samples[j]),0,1);
        }
        line.lineTo(x*w,y*h);
        bank.lineTo(x*w,h*(y+.008+.004*Math.sin(i*.34)+.003*Math.cos(i*.19)+.002*random()));
    }
    line.lineTo(w,0);bank.lineTo(w,h*2);
    line.closePath();bank.closePath();return {line,bank};
}
function drawSnow(g,profile,h,height,opacity){
    if(height<=0)return;
    g.save();g.clip(profile.line);g.globalAlpha=opacity;
    g.translate(0,-h*height);g.fillStyle='#f8fcff';g.fill(profile.bank);
    g.translate(0,h*height*.25);g.fillStyle='#d2e5f8';g.fill(profile.bank);
    g.restore();
}

function rainy(c){return c.kind==='rain'||c.second==='rain'&&c.secondIntensity>0;}
function snowy(c){return c.kind==='snow'||c.second==='snow'&&c.secondIntensity>0;}
export function stormPhase(c,t){
    if(!c.lightning||!rainy(c)||t<0)return -1;
    return wrap(t,c.interval)-1;
}
export function weatherGain(c,t,end,narrating){
    const local=t-c.delay;
    if(local<0)return 0;
    const up=c.fadeIn?clamp(local/c.fadeIn,0,1):1;
    const down=c.fadeOut && Number.isFinite(end)?clamp((end-t)/c.fadeOut,0,1):1;
    return up*down*(narrating&&c.duck ? .28 : 1);
}

export function weatherSettings(input={}){
    const c=input && typeof input==='object'?input:{};
    const kind=valid(WEATHER,c.kind)?c.kind:'rain';
    const legacy=!c.weatherVersion && !c.kind && ('count' in c || 'wind' in c || 'speed' in c);
    const def=weatherPreset(Object.keys(PRESETS).find(k=>PRESETS[k][1]===kind));
    const wind=number(c.wind,0,-10,10), fall=number(c.speed,15,5,50);
    // Old Rain started drops above the frame. Roughly half its count was
    // visible at once. Compress very high counts into the safe density range.
    const count=number(c.count,100,0,1000);
    const density=Math.round(count<=120?count/2.4:50+50*(count-120)/880);
    const start=number(c.startIntensity,legacy?density:def.startIntensity,0,100);
    const end=number(c.endIntensity,start,0,100);
    // Older steady weather was meant to last the whole slide. A saved
    // intensity ramp without a timing choice still holds its final value.
    const keepUntilSlideEnd=typeof c.keepUntilSlideEnd==='boolean'?c.keepUntilSlideEnd:start===end?true:null;
    return {
        weatherVersion:3,kind,...options(c,kind),keepUntilSlideEnd,
        startIntensity:start,endIntensity:end,
        speed:legacy?clamp(Math.round(Math.hypot(wind,fall)*6),10,300):number(c.speed,def.speed,10,300),
        angle:legacy?Math.round(Math.atan2(wind,-fall)*360/TAU+360)%360:number(c.angle,def.angle,0,360),
        depth:number(c.depth,legacy?12:def.depth,0,100),size:number(c.size,def.size,25,225),
        length:number(c.length,20,5,100),splashBounce:number(c.splashBounce,.3,0,1),
        color:typeof c.color==='string' && /^#[0-9a-f]{6}$/i.test(c.color)?c.color:legacy?'#a3c1e0':def.color,
        opacity:number(c.opacity,legacy ? .6:def.opacity,0,1),darknessReact:number(c.darknessReact,0,0,1),
        blendMode:['screen','overlay','source-over'].includes(c.blendMode)?c.blendMode:'source-over',
        delay:number(c.delay,0,0,86400),duration:number(c.duration,5,.1,86400),
        sound:['recording','match','rain','wind','leaves','night'].includes(c.sound)?c.sound:'off',
        volume:number(c.volume,25,0,100),seed:Math.round(number(c.seed,5213,1,2147483647))
    };
}

export function weatherSize(width,height){
    const w=number(width,1280,1,1e9),h=number(height,720,1,1e9);
    const scale=Math.min(1,8192/w,8192/h,Math.sqrt(MAX_ANIMATED_PIXELS/(w*h)));
    return {width:Math.max(1,Math.floor(w*scale)),height:Math.max(1,Math.floor(h*scale))};
}

export function weatherIntensity(c,t){
    if(t<c.delay)return 0;
    const f=clamp((t-c.delay)/c.duration,0,1);
    return (c.startIntensity+(c.endIntensity-c.startIntensity)*f*f*(3-2*f))/100;
}
function randomSource(seed){
    let state=seed>>>0;
    return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
}

function surface(doc,w,h){
    const canvas=doc.createElement('canvas');
    canvas.width=w;canvas.height=h;return canvas;
}
function particles(seed){
    const random=randomSource(seed);
    return Array.from({length:MAX_PARTICLES},()=>({
        x:random(),y:random(),z:random(),phase:random()*TAU,
        rate:.7+.6*random(),variation:random(),sprite:Math.floor(random()*3)
    }));
}

// Tile periodic noise at several scales so mist can drift in any direction
// without a visible seam. Both depth planes reuse this small texture.
function mist(doc,seed,color){
    const w=256,h=128, tile=surface(doc,w,h),g=tile.getContext('2d');
    const random=randomSource(seed),field=new Float32Array(w*h);
    for(let scale=64;scale>=4;scale/=2){
        const nx=w/scale,ny=h/scale,values=Float32Array.from({length:nx*ny},random);
        const at=(x,y)=>values[(y%ny)*nx+x%nx];
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
            const i=Math.floor(x/scale),j=Math.floor(y/scale);
            let a=x/scale-i,b=y/scale-j;
            a*=a*(3-2*a);b*=b*(3-2*b);
            field[y*w+x]+=Math.sqrt(scale/64)*((1-b)*((1-a)*at(i,j)+a*at(i+1,j))
                +b*((1-a)*at(i,j+1)+a*at(i+1,j+1))-.5);
        }
    }
    const pixels=g.createImageData(w,h),rgb=parseInt(color.slice(1),16);
    for(let i=0;i<field.length;i++){
        pixels.data[4*i]=rgb>>16;pixels.data[4*i+1]=rgb>>8&255;pixels.data[4*i+2]=rgb&255;
        pixels.data[4*i+3]=clamp(120+field[i]*190,5,245);
    }
    g.putImageData(pixels,0,0);return tile;
}

function leaf(g,color,index){
    g.translate(48,48);
    const path=new Path2D([
        'M0 35 Q-38 6 -6 -42 Q36 6 0 35',
        'M0 34 L-25 26 -17 20 -42 0 -30 -4 -32 -23 -12 -11 0 -43 12 -11 32 -23 30 -4 42 0 17 20 25 26 Z',
        'M0 35 Q-25 25 -16 14 Q-36 1 -20 -4 Q-29 -21 -12 -20 Q0 -53 12 -20 Q29 -21 20 -4 Q36 1 16 14 Q25 25 0 35'
    ][index]);
    const gradient=g.createLinearGradient(-24,-14,26,20);
    gradient.addColorStop(0,['#fff0a1','#ffaf4d','#ffd26b'][index]);
    gradient.addColorStop(.46,color);gradient.addColorStop(1,['#995521','#b0361d','#712d13'][index]);
    g.fillStyle=gradient;g.fill(path);
    g.strokeStyle='#5d301699';g.lineWidth=2;g.stroke(path);
    g.beginPath();g.moveTo(1,44);g.quadraticCurveTo(-5,11,0,-32);
    for(const y of [15,3,-9]){
        g.moveTo(-2,y);g.lineTo(-12,y-10);g.moveTo(-2,y);g.lineTo(10,y-10);
    }
    g.stroke();
}

function sprites(doc,c){
    if(c.kind==='fog')return [mist(doc,c.seed,c.color)];
    if(c.kind==='rain')return [];
    const items=[];
    for(let i=0;i<3;i++){
        const tile=surface(doc,96,96),g=tile.getContext('2d');
        if(c.kind==='leaves')leaf(g,c.color,i);
        else{
            const fly=c.kind==='fireflies',snow=c.kind==='snow';
            const grad=g.createRadialGradient(48,48,0,48,48,47);
            grad.addColorStop(0,fly?'#fffff2':c.color);
            grad.addColorStop(fly ? .11:snow ? .45:.22,c.color);
            grad.addColorStop(fly ? .24:snow ? .73:.51,c.color+(fly?'85':snow?'bd':'56'));
            grad.addColorStop(1,c.color+'00');
            g.fillStyle=grad;g.fillRect(0,0,96,96);
            if(snow && i===1){
                g.strokeStyle=c.color;g.lineWidth=4;g.translate(48,48);
                for(let j=0;j<6;j++){
                    g.rotate(TAU/6);g.beginPath();g.moveTo(0,0);g.lineTo(0,44);
                    g.moveTo(-9,34);g.lineTo(0,24);g.lineTo(9,34);g.stroke();
                }
            }
        }
        items.push(tile);
    }
    return items;
}

// Everything is positioned from elapsed time, including flutter and splash.
// Seeking and preview replay never need to simulate preceding frames.
function wrap(x,span){return x-Math.floor(x/span)*span;}
function drawWeather(ctx,c,w,h,time,amount,points,tiles,luminanceMap,budget,masked){
    const type=c.kind,def=WEATHER[type],depth=c.depth/100;
    const t=time*c.speed/100,angle=c.angle*TAU/360,dx=Math.sin(angle),dy=-Math.cos(angle);
    const unit=Math.max(.08,Math.min(w/960,h/540)),size=c.size/100;
    const cycle=c.seamless?wrap(time,c.loopSeconds)*TAU/c.loopSeconds:time*.79;
    // Integrate a smooth gust into displacement. Rotating the entire path
    // instead would send particles jumping sideways late in long slides.
    const gust=c.gusts/100;
    const push=gust*(.23*Math.sin(cycle)+.08*Math.sin(3*cycle+.7));
    const cross=gust*unit*(26*Math.sin(cycle+.8)+10*Math.sin(2*cycle));
    const velocity=def.velocity*h;
    ctx.globalCompositeOperation=masked?'source-over':c.blendMode;
    if(type==='fog'){
        for(let i=0;i<2;i++){
            const scale=.55+.45*size;
            const tw=Math.ceil(w*scale*(1+depth*i*.44)),th=Math.ceil(h*scale*(1+depth*i*.42));
            const drift=c.seamless?Math.sin(cycle+i)*c.loopSeconds*c.speed/(100*TAU):t;
            const shift=(drift+push)*velocity*(1+(i-.5)*depth);
            const left=Math.round(wrap(shift*dx+cross*dy+i*w*.38,tw))-tw;
            const top=Math.round(wrap(shift*dy-cross*dx+i*h*.51+Math.sin((c.seamless?cycle:t*.17)+i)*h*.035,th))-th;
            ctx.globalAlpha=amount*c.opacity*(i ? .89:.77);
            for(let y=top;y<h;y+=th)for(let x=left;x<w;x+=tw)ctx.drawImage(tiles[0],x,y,tw,th);
        }
        return;
    }
    const rain=type==='rain',leaves=type==='leaves',fly=type==='fireflies',snow=type==='snow';
    const density=Math.min(def.limit,budget)*amount;
    const count=Math.min(def.limit,Math.ceil(density));
    const diameter=unit*size*(fly?30:leaves?29:snow?6.3:8);
    const drift=unit*(leaves?30:fly?36:snow?14:9);
    ctx.lineCap='round';ctx.strokeStyle=c.color;ctx.fillStyle=c.color;
    for(let i=0;i<count;i++){
        const p=points[i],z=1+depth*(p.z*1.65-.8);
        // Each particle wraps at its own phase while invisible, so a
        // seamless loop never cuts or fades the whole scene at once.
        const age=c.seamless?wrap(time/c.loopSeconds+p.variation,1):0;
        const local=c.seamless?age*c.loopSeconds*c.speed/100:t;
        const v=(local+push)*velocity*p.rate*(1+depth*(p.z-.5));
        const phase=p.phase+local*p.rate;
        let alpha=c.opacity*Math.min(1,density-i)*(.96-depth*(1-p.z)*.56);
        if(c.seamless)alpha*=Math.min(1,age*14,(1-age)*14);
        const d=diameter*z*(.72+p.variation*.64);
        const pad=rain?c.length*unit*size*z:d*.55;
        let x=p.x*(w+2*pad)+dx*v+cross*dy*z, y=p.y*(h+2*pad)+dy*v-cross*dx*z;
        if(!rain){
            x+=Math.sin(phase)*drift*z;
            y+=Math.cos(phase*(fly?1.37:.87))*drift*z*(fly ? .78:.37);
            if(fly)alpha*=.12+.88*(.5+.5*Math.sin(phase*2.52))**2;
            if(type==='dust')alpha*=.45+.4*Math.sin(phase);
        }
        x=wrap(x,w+2*pad)-pad;y=wrap(y,h+2*pad)-pad;
        if(luminanceMap && c.darknessReact && x>=0 && x<w && y>=0 && y<h){
            const lum=luminanceMap[Math.floor(y)*w+Math.floor(x)];
            alpha=Math.max(0,alpha-lum*c.darknessReact/255);
        }
        if(alpha<.002)continue;
        ctx.globalAlpha=alpha;
        if(rain){
            const len=pad*(.55+.85*p.variation);
            const tilt=gust*.28*Math.cos(cycle+.8);
            ctx.lineWidth=Math.max(.5,unit*size*z*1.38);
            ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-(dx+tilt*dy)*len,y-(dy-tilt*dx)*len);ctx.stroke();
            if(c.splashBounce && dy>.3 && y>h && p.variation>.38){
                const f=(y-h)/pad;
                ctx.globalAlpha=alpha*(1-f);
                const height=unit*c.splashBounce*34*4*f*(1-f);
                ctx.beginPath();ctx.arc(x+unit*f*13,h-height,1.6*unit*z,0,TAU);ctx.fill();
            }
        }else if(leaves){
            ctx.save();ctx.translate(x,y);ctx.rotate(p.phase+phase*.65+.8*Math.sin(phase*2));
            ctx.scale(.2+.8*Math.abs(Math.cos(phase*1.8)),1);
            ctx.drawImage(tiles[p.sprite],-d/2,-d/2,d,d);ctx.restore();
        }else{
            ctx.drawImage(tiles[p.sprite],x-d/2,y-d/2,d,d);
        }
    }
}

// Generate one reusable, lightly crossfaded mono loop locally. No downloads,
// microphone access or audio graph for silent slides.
export function weatherSamples(kind,rate=22050){
    const n=rate*6,fade=Math.floor(rate*.15),samples=new Float32Array(n+fade);
    const random=randomSource(7149);
    let low=0,mid=0,burst=0,bass=0;
    for(let i=0;i<samples.length;i++){
        const t=i/rate,noise=random()*2-1;
        low+=.021*(noise-low);mid+=.32*(noise-mid);
        const gust=.62+.22*Math.sin(TAU*t/3)+.14*Math.sin(TAU*t/2);
        if(kind==='thunder'){
            bass+=.013*(low-bass);
            samples[i]=bass*3.4+low*.35;
        }else if(kind==='night'){
            const chirp=Math.max(0,Math.sin(TAU*t*2))**5*(.56+.44*Math.sin(TAU*t*33));
            samples[i]=.21*low+.034*mid+.067*chirp*Math.sin(TAU*t*3080);
        }else if(kind==='rain'){
            if(random()<.003)burst=random()*.43;
            burst*=.991;
            samples[i]=.46*low+(.17+.08*gust)*mid+noise*(.075+burst);
        }else if(kind==='leaves'){
            if(random()<.00055)burst=random()*.4;
            burst*=.998;
            samples[i]=gust*(.86*low+mid*(.065+burst));
        }else samples[i]=low*1.65*gust;
    }
    for(let i=0;i<fade;i++)samples[i]=samples[n+i]*(1-i/fade)+samples[i]*(i/fade);
    return samples.subarray(0,n);
}
function weatherAudio(config){
    let audio,recording,recordingKey='',broken=false,playing=false;
    const bed={},rumble={};
    const warn=()=>config.onSoundBlocked?.();
    function stop(channel){
        if(!channel.source)return;
        channel.source.stop();channel.source.disconnect();channel.source=null;
    }
    function pause(){
        stop(bed);stop(rumble);
        if(playing)recording?.pause();
        playing=false;
    }
    function clearRecording(){
        if(recording){
            recording.onerror=null;recording.pause();recording.removeAttribute('src');recording.load();
        }
        recording=null;recordingKey='';broken=playing=false;
    }
    function close(){
        pause();clearRecording();
        if(audio){audio.close().catch(()=>{});audio=null;}
        for(const ch of [bed,rumble])ch.buffer=ch.gain=ch.kind=null;
    }
    function clip(key,volume){
        if(!key){if(recording)clearRecording();return;}
        if(key!==recordingKey){
            clearRecording();recordingKey=key;
            const url=config.resolveRecording?.(key)??config.preparedAudioSource?.(key)??key;
            if(!url){broken=true;warn();return;}
            const item=recording=new Audio();
            item.onerror=()=>{if(item===recording){broken=true;warn();}};
            item.loop=true;item.src=url;
        }
        if(!recording||broken)return;
        // Plain media playback also works in file:// exports without CORS.
        recording.volume=playing?recording.volume*.65+volume*.35:volume;
        if(!playing){
            playing=true;
            const current=recording;
            current.play().catch(()=>{if(playing&&current===recording){broken=true;warn();}});
        }
    }
    function synth(channel,kind,level){
        if(!level){stop(channel);return;}
        if(!audio)audio=new AudioContext();
        if(!channel.gain){
            channel.gain=audio.createGain();channel.gain.gain.value=0;
            channel.gain.connect(audio.destination);
        }
        if(channel.kind!==kind){
            stop(channel);channel.kind=kind;
            const data=weatherSamples(kind);
            channel.buffer=audio.createBuffer(1,data.length,22050);
            channel.buffer.getChannelData(0).set(data);
        }
        if(!channel.source){
            if(audio.state==='suspended')audio.resume().catch(warn);
            const source=channel.source=audio.createBufferSource();
            source.buffer=channel.buffer;source.loop=true;source.connect(channel.gain);source.start();
        }
        channel.gain.gain.setTargetAtTime(level,audio.currentTime,.045);
    }
    let failed=false;
    function sync(c,t,end,narrating,reduced,motionTime){
        const amount=weatherIntensity(c,t);
        const level=Math.sqrt(amount)*c.volume/100*weatherGain(c,t,end,narrating);
        if(!level){pause();return;}
        if(failed)return;
        const phase=stormPhase(c,motionTime-c.delay)-.45;
        const thunder=c.thunder&&!reduced&&phase>=0&&phase<3.3;
        try{
            if(c.sound==='recording'){
                stop(bed);clip(c.recording,level);
            }else{
                if(recording)clearRecording();
                synth(bed,c.sound==='match'?WEATHER[c.kind].sound:c.sound,c.sound==='off'?0:level);
            }
            const boom=thunder?Math.min(1,phase*14)*Math.exp(-1.12*phase)*(.8+.2*Math.cos(phase*13)):0;
            synth(rumble,'thunder',level*boom);
        }catch{close();failed=true;warn();}
    }
    return {sync,pause,close};
}

// Follow the live playback clock, not a timer captured by the Planner
// before the slide was edited or the narration began.
export function mount(canvas,ctx,config={}){
    const doc=canvas.ownerDocument||document;
    const media=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    const preview=config.weatherPreview===true,clock=preview?null:config.playbackClock;
    const src=config.imgSrc||config.layerImageSrc||'';
    const resource=createEffectImage(config,src),image=resource.image;
    const sound=weatherAudio(config);
    let c=weatherSettings(config),points=particles(c.seed),tiles=[];
    let source=null,luminanceMap=null,readAttempted=false,disposed=false,ready=false;
    let frame=null,timer=null,last=-Infinity,time=0,epoch=0,hiddenAt=null;
    let playing=!preview,previous=-1,lastAdvance=0,audible=!preview;
    const length=()=>c.delay+c.duration;
    const manual=()=>c.keepUntilSlideEnd===false;
    function slideEnd(){
        const end=clock?.getDuration?.(true);
        if(Number.isFinite(end)&&end>0)return end;
        // Until narration metadata arrives, a cached preview length must
        // never stop the effect or fade the soundtrack.
        return clock?Infinity:length();
    }
    function stopTime(){
        if(manual())return Math.min(length(),slideEnd());
        if(c.keepUntilSlideEnd&&clock)return slideEnd();
        return Infinity;
    }
    let second=null,extraPoints=null,extraTiles=[],mask=null,layer=null,bank=null;
    let maskKey='',bankKey='';
    function prepareExtras(){
        const w=canvas.width,h=canvas.height;
        const key=c.strokes.length?JSON.stringify(c.strokes):'';
        if(maskKey!==key){
            maskKey=key;
            if(mask)mask.width=mask.height=1;
            mask=key?paintMask(doc,w,h,c.strokes):null;
            if(mask&&!layer)layer=surface(doc,w,h);
            if(!mask&&layer){layer.width=layer.height=1;layer=null;}
        }
        const shapeKey=c.pile&&snowy(c)?JSON.stringify([c.seed,c.ground]):'';
        if(shapeKey!==bankKey){
            bankKey=shapeKey;bank=shapeKey?snowProfile(w,h,c.ground,c.seed):null;
        }
        const id=c.secondIntensity?c.second:'';
        if((second?.kind||'')!==id || (second&&second.seed!==c.seed+101)){
            for(const item of extraTiles)item.width=item.height=1;
            second=null;extraPoints=null;extraTiles=[];
            if(id){
                second={...weatherSettings({kind:id}),seed:c.seed+101};
                extraPoints=particles(second.seed);
                extraTiles=sprites(doc,second);
            }
        }
        if(second){
            second.speed=c.secondSpeed;second.depth=c.depth;second.gusts=c.gusts;
            second.seamless=c.seamless;second.loopSeconds=c.loopSeconds;
            second.angle=id==='fog'?WEATHER.fog.angle:c.angle;
        }
    }
    function drawLayers(w,h,local,amount,reduced){
        const g=layer?layer.getContext('2d'):ctx;
        if(layer){g.save();g.clearRect(0,0,w,h);}
        // Share the particle budget instead of rendering two full storms.
        const both=second && second.kind!=='fog' && c.kind!=='fog';
        const secondAmount=c.secondIntensity*amount/Math.max(1,c.startIntensity,c.endIntensity);
        if(amount){
            drawWeather(g,c,w,h,local,amount,points,tiles,luminanceMap,both?80:120,!!mask);
            if(second)drawWeather(g,second,w,h,local,secondAmount,extraPoints,extraTiles,null,both?40:120,!!mask);
        }
        g.globalCompositeOperation='source-over';
        if(bank && (c.startIntensity||c.endIntensity)){
            const growth=reduced?1:c.seamless?(.5-.5*Math.cos(TAU*local/c.loopSeconds)):Math.min(1,local/c.duration);
            drawSnow(g,bank,h,growth*c.pile/100,c.opacity);
        }
        const phase=stormPhase(c,local);
        if(!reduced && phase>=0 && phase<1.6 && amount){
            // A single slow wash, never more than once in six seconds.
            g.globalAlpha=.23*c.brightness/100*Math.sin(phase*Math.PI/1.6)**2*amount*c.opacity;
            g.fillStyle='#e6edff';g.fillRect(0,0,w,h);
        }
        if(mask){
            g.globalCompositeOperation='destination-in';g.globalAlpha=1;g.drawImage(mask,0,0);
            g.restore();ctx.globalCompositeOperation=c.blendMode;ctx.drawImage(layer,0,0);
        }
    }
    function playSound(t,motionTime=t){
        if(!audible)return;
        sound.sync(c,t,manual()?stopTime():slideEnd(),clock?.isNarrating?.()||false,media?.matches,motionTime);
    }
    function releaseTiles(){
        for(const tile of tiles)tile.width=tile.height=1;
        tiles=[];
    }
    function prepare(){
        prepareExtras();
        if(!tiles.length && c.kind!=='rain')tiles=sprites(doc,c);
        if(!source||!c.darknessReact||readAttempted||c.kind==='fog')return;
        readAttempted=true;
        try{
            const pixels=source.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
            luminanceMap=new Uint8Array(canvas.width*canvas.height);
            for(let i=0;i<luminanceMap.length;i++){
                luminanceMap[i]=pixels[i*4]*.299+pixels[i*4+1]*.587+pixels[i*4+2]*.114;
            }
        }catch (error) {
            // File-origin restrictions can disable this optional feature.
            luminanceMap = null;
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
    function paint(t,force=false,motionTime=t,finished=false){
        time=Math.max(0,t);
        if(disposed||!ready)return;
        const reduced=media?.matches && !preview;
        const stillTime=c.endIntensity?length():c.delay+c.duration*.5;
        const amount=finished?0:weatherIntensity(c,reduced && time>=c.delay?stillTime:time);
        const visible=amount*c.opacity;
        if(force||previous!==visible||visible>0&&!reduced){
            const w=canvas.width,h=canvas.height;
            ctx.save();ctx.setTransform(1,0,0,1,0,0);
            ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
            ctx.clearRect(0,0,w,h);
            if(source)ctx.drawImage(source,0,0);
            else{
                ctx.fillStyle='transparent';ctx.fillRect(0,0,1,1);
                if(previous<0)config.onTransparentFrame?.();
            }
            if(!finished&&(visible||bank&&time>=c.delay))drawLayers(w,h,reduced?0:Math.max(0,motionTime-c.delay),amount,!!media?.matches);
            ctx.restore();previous=visible;
        }
        config.onWeatherTime?.(time,playing);
    }
    function tick(now){
        frame=null;
        if(disposed||!playing||doc.hidden)return;
        if(now-last<1000/TARGET_FPS-.5){schedule();return;}
        last=now;
        const sample=clock?.getTime?clock.getTime(now,true):(now-epoch)/1000;
        if(clock && (clock.isRunning?.()===false || sample===time && now-lastAdvance>180)){
            sound.pause();schedule(.08);return;
        }
        if(sample!==time)lastAdvance=now;
        const end=stopTime();
        if(c.keepUntilSlideEnd&&Number.isFinite(end))c.duration=Math.max(.001,end-c.delay);
        if(sample>=end){
            playing=false;sound.pause();paint(end,true,end,true);return;
        }
        const loop=preview&&!manual();
        const t=loop?Math.max(0,sample)%length():sample;
        // A steady preview keeps drifting across timeline loops.
        const motionTime=loop && (c.seamless||!c.delay && c.startIntensity===c.endIntensity)?sample:t;
        paint(t,false,motionTime);
        playSound(t,motionTime);
        if(!preview){
            if(t<c.delay){schedule(Math.min(c.delay,end)-t);return;}
            const silent=c.sound==='off'&&!c.thunder||!c.volume;
            if(!c.startIntensity&&!c.endIntensity)return;
            if(!c.keepUntilSlideEnd&&t>=length()&&!c.endIntensity)return;
            if(media?.matches||!c.opacity){
                if(!silent&&(clock||t<length()))schedule(.12);
                else if(Number.isFinite(end))schedule(end-t);
                else if(clock&&c.keepUntilSlideEnd)schedule(.15);
                return;
            }
        }
        schedule();
    }
    function play(offset=0,withSound=true){
        if(disposed)return;
        cancel();playing=true;audible=withSound;last=-Infinity;
        if(!audible)sound.pause();
        lastAdvance=performance.now();
        const wait=preview||clock?0:number(config.playbackStartDelayMs,0,0,60000);
        epoch=lastAdvance-offset*1000+wait;
        paint(offset,true);
        if(ready&&preview&&audible&&!doc.hidden)playSound(offset);
        schedule();
    }
    function visible(){
        if(doc.hidden){cancel();hiddenAt=performance.now();sound.pause();}
        else{
            if(hiddenAt!==null)epoch+=performance.now()-hiddenAt;
            hiddenAt=null;schedule();
        }
    }
    function motion(){if(!disposed){paint(time,true);schedule();}}
    function loaded(ok){
        if(disposed)return;
        const size=ok?weatherSize(image.naturalWidth||image.width,image.naturalHeight||image.height)
            :weatherSize(1280,720);
        canvas.width=size.width;canvas.height=size.height;
        if(ok){
            source=surface(doc,size.width,size.height);
            source.getContext('2d').drawImage(image,0,0,size.width,size.height);
        }else if(src)config.onError?.();
        ready=true;prepare();config.onResize?.(canvas);
        if(playing)play(time,audible);else paint(time,true);
        config.onReady?.();
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;cancel();sound.close();
        doc.removeEventListener('visibilitychange',visible);
        media?.removeEventListener?.('change',motion);
        if(image&&!resource.isPreloaded)image.onload=image.onerror=null;
        if(source)source.width=source.height=1;
        for(const tile of extraTiles)tile.width=tile.height=1;
        if(mask)mask.width=mask.height=1;
        if(layer)layer.width=layer.height=1;
        extraPoints=mask=layer=bank=null;extraTiles=[];
        releaseTiles();source=points=luminanceMap=null;
    }
    cleanup.update=settings=>{
        if(disposed)return;
        const next=weatherSettings(settings);
        if(next.kind!==c.kind||next.color!==c.color||next.seed!==c.seed)releaseTiles();
        if(next.seed!==c.seed)points=particles(next.seed);
        if(next.recording!==c.recording || next.sound==='off'&&!next.thunder)sound.close();
        else if(!next.volume)sound.pause();
        c=next;
        if(ready){prepare();paint(time,true);schedule();}
    };
    cleanup.play=play;
    cleanup.pause=()=>{
        if(disposed)return;
        playing=false;cancel();sound.pause();config.onWeatherTime?.(time,false);
    };
    cleanup.seek=t=>{if(!disposed){cleanup.pause();paint(clamp(t,0,length()),true,t,manual()&&t>=length());}};
    doc.addEventListener('visibilitychange',visible);
    media?.addEventListener?.('change',motion);
    if(!src||!image)loaded(false);
    else if(resource.isPreloaded)loaded(true);
    else{image.onload=()=>loaded(true);image.onerror=()=>loaded(false);image.src=src;}
    return cleanup;
}
