// Split & Join keeps the original engine ID so saved Diverge slides still load.
import { createEffectImage, normalizeAudioRhythm, createAudioRhythm, audioRhythmSettings } from './effect-media.js';

const clampSplit=(v,min,max)=>Math.max(min,Math.min(max,v));
const numberIn=(v,a,b,d)=>Number.isFinite(v)?clampSplit(v,a,b):d;
const choice=(v,values,d)=>values.includes(v)?v:d;
const color=(v,d)=>typeof v==='string'&&/^#[\da-f]{6}$/i.test(v)?v:d;
const TAU=Math.PI*2;

// A stroke is kept in image-relative coordinates, independent of preview size.
export function splitStroke(points){
    if(!Array.isArray(points)||points.length<2||points.length>2048)return null;
    if(points.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||v<0||v>1)))return null;
    const first=points[0],last=points.at(-1);
    const dx=last[0]-first[0],dy=last[1]-first[1];
    if(Math.max(Math.abs(dx),Math.abs(dy))<.06)return null;
    const vertical=Math.abs(dx)>Math.abs(dy);
    // Cap serialized cuts without changing the first or last point.
    const n=Math.min(points.length,128),backwards=(vertical?dx:dy)<0;
    const line=Array.from({length:n},(_,i)=>{
        const p=points[Math.round((backwards?n-1-i:i)*(points.length-1)/(n-1))];
        return [Math.round(p[0]*10000)/10000,Math.round(p[1]*10000)/10000];
    });
    return {line,axis:vertical?'vertical':'horizontal'};
}

export function splitSettings(input={}){
    const preset=choice(input.preset,['split','join','open','close','beams','paper','zipper','magnet'],input.splitVersion===1?'split':'beams');
    const curtain=preset==='open'||preset==='close';
    const simple=preset==='beams'||preset==='zipper';
    const stroke=!simple&&input.edge==='draw'?splitStroke(input.line):null;
    const rhythm=input.syncAudio===true?normalizeAudioRhythm(input.rhythm):null;
    const duration=numberIn(input.duration,.2,86400,3);
    return {
        splitVersion:1,preset,
        edge:simple?'straight':stroke?'draw':choice(input.edge,['straight','curved','zigzag','wavy','torn'],preset==='paper'?'torn':'straight'),
        ...(stroke?{line:stroke.line}:{}),
        shadow:numberIn(input.shadow,0,100,['paper','zipper','magnet'].includes(preset)?65:0),
        stagger:simple?0:numberIn(input.stagger,0,80,0),
        backwards:['paper','zipper','magnet'].includes(preset)&&input.backwards===true,
        revealImage:preset!=='beams'&&input.revealImage===true,
        ...audioRhythmSettings(input),syncAudio:!!rhythm,
        audioTrack:Number.isSafeInteger(input.audioTrack)?clampSplit(input.audioTrack,-1024,1024):0,
        ...(rhythm?{rhythm}:{}),
        axis:stroke?.axis||choice(input.axis,simple?['horizontal','vertical']:['horizontal','vertical','diagonal','radial'],'horizontal'),
        x:numberIn(input.x,.05,.95,.5),y:numberIn(input.y,.05,.95,.5),
        sections:stroke||simple?2:choice(input.sections,[2,4,6,8],2),
        distance:numberIn(input.distance,1,100,curtain||preset==='zipper'?100:preset==='paper'?48:28),
        motion:choice(input.motion,['flat','tilt','rotate','fold'],curtain?'fold':'flat'),
        glow:numberIn(input.glow,0,100,curtain?25:0),
        edgeColor:color(input.edgeColor,'#ffda8e'),
        easing:choice(input.easing,['smooth','bounce','linear'],'smooth'),
        finish:choice(input.finish,['hold','return','repeat'],'hold'),
        holdSeconds:numberIn(input.holdSeconds,0,.8*duration,Math.min(.6,duration*.2)),
        duration,startDelay:numberIn(input.startDelay,0,86400,0),
        color1:color(input.color1,'#3b82f6'),color2:color(input.color2,'#ef4444'),
        thickness:numberIn(input.thickness,1,1080,200),intensity:numberIn(input.intensity,0,1,.8),
        reverseBeams:input.reverseBeams===true
    };
}

// Duration covers the entire round trip including the hold. At the exact
// cycle boundary the first and last pose are identical for repeating trips.
export function splitPhase(s,seconds,level=0){
    const elapsed=seconds-s.startDelay;
    let t=seconds>=s.startDelay+s.duration?1:clampSplit(elapsed/s.duration,0,1);
    if(s.finish==='repeat'&&elapsed>0)t=(elapsed%s.duration)/s.duration;
    if(s.preset==='beams')return t;
    if(s.finish!=='hold'){
        const edge=(1-s.holdSeconds/s.duration)*.5;
        t=Math.min(1,Math.min(t,1-t)/edge);
    }
    // Audio accents move the panels while preserving the two exact poses and hold.
    t+=level*.87*t*(1-t);
    if(s.preset==='magnet'){
        // Slow attraction, a quick catch and two small damped rebounds.
        const approach=s.backwards?1-t:t;
        if(approach<=.73)return 1-(approach/.73)**3;
        const rest=(approach-.73)/.27;
        return .14*Math.abs(Math.sin(rest*Math.PI*2))*(1-rest)**2;
    }
    if(s.easing==='bounce'){
        // A short rebound that settles exactly on the chosen pose.
        if(t<.7)t=1-(1-t/.7)**2;
        else t=1-.105*Math.abs(Math.sin((t-.7)*Math.PI/.15))*(1-t)/.3;
    }else if(s.easing!=='linear')t=t*t*(3-2*t);
    return s.preset==='join'||s.preset==='close'||s.backwards?1-t:t;
}

// Clip actual image corners against a line in normal coordinates. Both the
// editor guides and the renderer use these same cut boundaries.
function cut(points,nx,ny,bound){
    const out=[];
    if(!points.length)return out;
    let a=points.at(-1),da=a[0]*nx+a[1]*ny-bound;
    for(const b of points){
        const db=b[0]*nx+b[1]*ny-bound;
        if((da<0)!==(db<0)){
            const f=da/(da-db);
            out.push([a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]);
        }
        if(db>=0)out.push(b);
        a=b;da=db;
    }
    return out;
}
// Build each interior edge in a canonical direction. Adjacent pieces
// traverse the identical curve in reverse, even for a random-looking tear.
function panelEdges(corners,s,w,h){
    const points=[],seams=[];
    for(let i=0;i<corners.length;i++){
        const a=corners[i],b=corners[(i+1)%corners.length];
        const [x,y]=a,[u,v]=b,len=Math.hypot(u-x,v-y);
        if(len<1e-6)continue;
        if((x===u&&(x===0||x===w))||(y===v&&(y===0||y===h))){points.push(a);continue;}
        const flip=Math.abs(x-u)<1e-6?y>v:x>u;
        const [sx,sy]=flip?b:a,[ex,ey]=flip?a:b;
        const path=[a],nx=(sy-ey)/len,ny=(ex-sx)/len;
        const steps=s.edge==='torn'?96:s.edge==='zigzag'?20:s.edge==='straight'?1:48;
        const amp=Math.min(len*.075,Math.min(w,h)*.14/s.sections);
        for(let j=1;j<steps;j++){
            const k=flip?steps-j:j,t=k/steps;
            let offset=0;
            switch(s.edge){
                case 'curved':offset=Math.sin(t*Math.PI);break;
                case 'wavy':offset=.5*Math.sin(t*8*Math.PI);break;
                case 'zigzag':offset=(k%2?1:-1)*.38;break;
                case 'torn':offset=.21*Math.sin(k*73.93)+.09*Math.cos(k*13.37)+.2*Math.sin(k*.26);break;
            }
            path.push([sx+(ex-sx)*t+amp*nx*offset,sy+(ey-sy)*t+amp*ny*offset]);
        }
        points.push(...path);path.push(b);seams.push(path);
    }
    return {points,seams};
}

export function splitPanels(s,w,h){
    const cx=w*s.x,cy=h*s.y,n=s.sections;
    const rect=[[0,0],[w,0],[w,h],[0,h]],panels=[];
    let stroke=null;
    if(s.edge==='draw'){
        const line=s.line.map(([x,y])=>[x*w,y*h]);
        const a=line[0],b=line.at(-1);
        stroke=s.axis==='vertical'?[[0,a[1]],...line,[w,b[1]]]:[[a[0],0],...line,[b[0],h]];
    }
    let nx=1,ny=0;
    if(s.axis==='vertical'){nx=0;ny=1;}
    if(s.axis==='diagonal'){const length=Math.hypot(w,h);nx=h/length;ny=w/length;}
    const mid=cx*nx+cy*ny,span=w*nx+h*ny;
    for(let i=0;i<n;i++){
        let ux,uy,points,travel,side;
        if(s.axis==='radial'){
            const angle=TAU*i/n,half=Math.PI/n;
            ux=Math.cos(angle);uy=Math.sin(angle);side=i%2?1:-1;
            const ax=-Math.sin(angle-half),ay=Math.cos(angle-half);
            const bx=Math.sin(angle+half),by=-Math.cos(angle+half);
            points=cut(rect,ax,ay,cx*ax+cy*ay);
            if(n>2)points=cut(points,bx,by,cx*bx+cy*by);
        }else{
            const at=j=>j<=n/2?mid*j*2/n:mid+(span-mid)*(2*j/n-1);
            points=cut(cut(rect,nx,ny,at(i)),-nx,-ny,-at(i+1));
            side=i<n/2?-1:1;ux=nx*side;uy=ny*side;
        }
        let seams;
        if(stroke){
            const border=s.axis==='vertical'?(i?[rect[2],rect[3]]:[rect[1],rect[0]]):
                (i?[rect[2],rect[1]]:[rect[3],rect[0]]);
            points=[...stroke,...border];seams=[stroke];
        }else{
            const edges=panelEdges(points,s,w,h);
            points=edges.points;seams=edges.seams;
        }
        const projection=points.map(([x,y])=>x*ux+y*uy);
        const near=Math.min(...projection),far=Math.max(...projection);
        const limit=Math.max(0,w*ux)+Math.max(0,h*uy);
        travel=limit-near;
        const center=stroke||s.edge!=='straight'?[(Math.min(...points.map(p=>p[0]))+Math.max(...points.map(p=>p[0])))/2,
            (Math.min(...points.map(p=>p[1]))+Math.max(...points.map(p=>p[1])))/2]:null;
        const x=center?center[0]:points.reduce((a,b)=>a+b[0],0)/points.length;
        const y=center?center[1]:points.reduce((a,b)=>a+b[1],0)/points.length;
        panels.push({points,seams,ux,uy,side,x,y,near,far,travel,limit,index:i});
    }
    return panels;
}

function gradient(ctx,stops){
    const g=ctx.createLinearGradient(0,0,1,0);
    for(const [at,c] of stops)g.addColorStop(at,c);
    return g;
}
function makeArt(ctx,s,w,h){
    if(s.preset==='beams')return [s.color1,s.color2].map(c=>gradient(ctx,[[0,c],[1,'transparent']]));
    const panels=splitPanels(s,w,h);
    const bands=[[0,'#00000055'],[.45,'#ffffff19'],[.68,'#ffffff05'],[1,'#00000055']];
    const pleats=Math.max(2,Math.round(14/s.sections)),stops=[];
    for(let i=0;i<pleats;i++)for(const [p,c] of bands)stops.push([(i+p)/pleats,c]);
    const shade=gradient(ctx,stops);
    for(const panel of panels){
        const path=new Path2D();
        for(const [x,y] of panel.points)path.lineTo(x,y);
        path.closePath();panel.path=path;
        const seam=new Path2D();
        for(const line of panel.seams){
            seam.moveTo(...line[0]);
            for(let i=1;i<line.length;i++)seam.lineTo(...line[i]);
        }
        panel.seam=seam;
    }
    return {panels,shade};
}

function beams(ctx,s,art,w,h,t,scale,level){
    if(t<=0||t>=1)return;
    const length=s.reverseBeams?(1-t)**3:1-(1-t)**3;
    const vertical=s.axis==='vertical',thickness=s.thickness*scale;
    ctx.save();
    ctx.translate(w*s.x,h*s.y);
    if(vertical)ctx.rotate(Math.PI/2);
    ctx.globalCompositeOperation='lighter';
    ctx.globalAlpha=s.intensity*Math.min(1,(1-t)*5)*(s.syncAudio? .58+.42*level:1);
    for(let i=0;i<2;i++){
        const size=vertical?h:w,position=vertical?s.y:s.x;
        ctx.save();ctx.scale(size*(i?1-position:-position)*length,1);
        ctx.fillStyle=art[i];ctx.fillRect(0,-thickness/2,1,thickness);
        ctx.restore();
    }
    ctx.restore();
}

// Feather the shadow with a few translucent contours behind the painted
// image. No full-frame blur or per-frame mask readback is required.
function shadeCut(ctx,path,strength,size){
    if(strength<=0)return;
    ctx.save();
    ctx.globalCompositeOperation='destination-over';
    ctx.lineJoin='round';ctx.strokeStyle='#09101b';
    ctx.translate(size*.18,size*.26);
    for(let i=1;i<=5;i++){
        ctx.lineWidth=size*i*.48;
        ctx.globalAlpha=strength*(.32-.05*i);
        ctx.stroke(path);
    }
    ctx.restore();
}

// Unfasten from one end. The two sides move progressively farther apart
// behind the slider. At full travel the opening is uniform along the cut.
function drawZipper(ctx,image,s,t){
    const vertical=s.axis==='vertical';
    const w=vertical?image.height:image.width,h=vertical?image.width:image.height;
    const cut=w*(vertical?s.y:s.x),tip=t*1.58,span=Math.min(w,h);
    const gap=y=>s.distance*.01*clampSplit((tip-y/h)/.58,0,1);
    const width=y=>{const p=gap(y);return p*p*(3-2*p);};
    const location=(side,y)=>cut+side*width(y)*(side<0?cut:w-cut);
    if(t<=0){ctx.drawImage(image,0,0);return;}
    if(t>=1&&s.distance===100){ctx.save();ctx.globalAlpha=0;ctx.drawImage(image,0,0);ctx.restore();return;}
    const bands=Math.min(72,h);
    for(const side of [-1,1]){
        // Clip bands in source coordinates and shear them at the moving front.
        const x0=side<0?0:cut,x1=side<0?cut:w;
        const path=new Path2D();
        for(let i=0;i<bands;i++){
            const y=Math.floor(i*h/bands),end=Math.floor((i+1)*h/bands);
            const a=location(side,y),b=location(side,end);
            if(i===0)path.moveTo(a,0);
            path.lineTo(b,end);
            if(side<0?a===0&&b===0:a===w&&b===w)continue;
            ctx.save();
            const shear=(b-a)/(end-y),shift=a-cut-shear*y;
            if(vertical){
                ctx.transform(1,shear,0,1,0,shift);
                ctx.drawImage(image,y,x0,end-y,x1-x0,y,x0,end-y,x1-x0);
            }else{
                ctx.transform(1,0,shear,1,shift,0);
                ctx.drawImage(image,x0,y,x1-x0,end-y,x0,y,x1-x0,end-y);
            }
            ctx.restore();
        }
        ctx.save();
        if(vertical)ctx.transform(0,1,1,0,0,0);
        shadeCut(ctx,path,s.shadow*.01,span*.023);
        const tooth=span*.009;
        ctx.globalAlpha=Math.min(1,t*18,(1-t)*12);
        ctx.strokeStyle='#182c41';ctx.lineWidth=tooth*1.7;ctx.stroke(path);
        ctx.strokeStyle=s.glow?s.edgeColor:'#eed39d';ctx.lineWidth=tooth;
        ctx.setLineDash([tooth,tooth*.65]);ctx.stroke(path);
        ctx.restore();
    }
    if(tip<1.06){
        ctx.save();if(vertical)ctx.transform(0,1,1,0,0,0);
        ctx.translate(cut,tip*h);ctx.scale(span*.014,span*.014);
        ctx.fillStyle='#fff0bc';ctx.strokeStyle='#594325';ctx.lineWidth=.27;
        ctx.beginPath();ctx.roundRect(-1.25,-1.7,2.5,2.7,.55);ctx.fill();ctx.stroke();
        ctx.beginPath();ctx.roundRect(-.72,-.5,1.44,3.3,.5);ctx.fill();ctx.stroke();
        ctx.restore();
    }
}

function drawPanels(ctx,image,s,art,phase){
    const w=image.width,h=image.height;
    if(s.preset==='zipper'){drawZipper(ctx,image,s,phase);return;}
    if(phase<=.000001){ctx.drawImage(image,0,0);return;}
    const curtain=s.preset==='open'||s.preset==='close';
    if(curtain&&phase*s.distance>=99.9999){
        // Signal a complete, intentionally transparent first frame to players.
        ctx.save();ctx.globalAlpha=0;ctx.drawImage(image,0,0);ctx.restore();return;
    }
    const radial=s.axis==='radial';
    const min=Math.min(w,h);
    for(const p of art.panels){
        const {x,y,ux,uy,near,far,side}=p;
        const stagger=s.stagger*.01;
        const t=clampSplit((phase-stagger*p.index/(s.sections-1))/(1-stagger),0,1);
        const amount=t*s.distance*.01;
        if(curtain&&amount>=.999999)continue;
        const along=x*ux+y*uy;
        const angle=t*(s.motion==='fold'?1.34:s.motion==='tilt'? .86:0);
        // Project each rigid panel after a turn about the cut. An oblique
        // viewing direction exposes the depth of alternating folded panels.
        const fold=s.motion==='fold';
        const remaining=curtain?1-amount:1;
        const stretch=Math.cos(angle)*remaining*(curtain?1-.72*amount:1);
        const shear=remaining*Math.sin(angle)*(fold?(p.index%2?-.16:.16):.23);
        const turn=s.motion==='rotate'?side*t*.39*remaining:0;
        // Keep the outer hems pinned to the frame while each section
        // gathers toward its own outer fold and the panels slide apart.
        const travel=curtain?
            (p.limit-along)*amount+(far-along)*(remaining-stretch):
            amount*(radial?Math.min(p.travel,min*.68):Math.abs(p.index-(s.sections-1)*.5)*2/s.sections*(w*Math.abs(ux)+h*Math.abs(uy)));
        ctx.save();
        const hem=curtain?shear*(along-far):0;
        ctx.translate(x+ux*travel-uy*hem,y+uy*travel+ux*hem);
        if(turn)ctx.rotate(turn);
        const a=Math.atan2(uy,ux);
        ctx.rotate(a);
        ctx.transform(stretch,shear,0,1,0,0);
        ctx.rotate(-a);ctx.translate(-x,-y);
        shadeCut(ctx,p.seam,s.shadow*.01*Math.min(1,5*t),min*(.015+.025*t));
        ctx.clip(p.path,'evenodd');
        ctx.drawImage(image,0,0);
        // Shade only painted pixels on cutout images. Use clipped lighting
        // bands rather than a live per-panel blur or extra full-size canvases.
        if(curtain||angle){
            ctx.save();ctx.globalCompositeOperation='source-atop';
            ctx.globalAlpha=t*(curtain? .86:.48);
            ctx.translate(x,y);ctx.rotate(a);
            ctx.translate(near-along,0);ctx.scale(Math.max(.01,far-near),1);
            ctx.fillStyle=art.shade;ctx.fillRect(0,-w-h,1,2*(w+h));ctx.restore();
        }
        if(s.edge==='torn'&&t>0){
            ctx.globalCompositeOperation='source-atop';ctx.lineJoin='round';
            ctx.strokeStyle='#fff7e2';ctx.lineWidth=min*(p.index%2? .013:.008);
            ctx.globalAlpha=Math.min(.96,t*7);ctx.stroke(p.seam);
        }
        if(s.glow>0){
            ctx.globalCompositeOperation='source-atop';
            ctx.strokeStyle=s.edgeColor;
            const intensity=Math.min(1,t*5)*s.glow*.01;
            for(let k=3;k>=1;k--){
                ctx.lineWidth=min*(k===3? .042:k===2? .019:.006);
                ctx.globalAlpha=intensity*(k===3? .12:k===2? .32:1);
                ctx.stroke(p.path);
            }
        }
        ctx.restore();
    }
}

export function mount(canvas,ctx,config={}){
    const doc=canvas.ownerDocument||document;
    const preview=config.splitPreview===true,clock=preview?null:config.playbackClock;
    const reduced=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    let s=splitSettings(config),source=null,art=null,scale=1,loading=null;
    let underneath=null,rhythm=createAudioRhythm(s.rhythm);
    const sound={};
    let frame=null,timer=null,hidden=null,epoch=0,last=-Infinity,time=0,playing=false,disposed=false;
    function draw(seconds,pose){
        if(!source||disposed)return;
        time=seconds;
        let level=0;
        if(rhythm&&pose===undefined){
            const at=clock?.getAudioTime?clock.getAudioTime(s.audioTrack,rhythm.duration):time;
            const loop=clock?.isAudioLooping?.(s.audioTrack)||preview&&config.previewLoop?.();
            rhythm.sample(at,sound,s,0,loop);
            level=Math.min(1,sound.level*.85+sound.beat*Math.max(0,1-sound.age/.25)*.6);
        }
        const t=pose??splitPhase(s,time,level);
        ctx.clearRect(0,0,canvas.width,canvas.height);
        if(s.preset==='beams'){
            ctx.drawImage(source,0,0);
            beams(ctx,s,art,source.width,source.height,t,scale,level);
        }else drawPanels(ctx,source,s,art,t);
        if(underneath&&s.revealImage){
            ctx.save();ctx.globalCompositeOperation='destination-over';
            ctx.drawImage(underneath,0,0);ctx.restore();
        }
        config.onSplitTime?.(time,playing,level);
    }
    function cancel(){
        if(frame!==null)cancelAnimationFrame(frame);
        if(timer!==null)clearTimeout(timer);
        frame=timer=null;
    }
    function schedule(){
        timer=null;
        if(!disposed&&playing&&!doc.hidden&&frame===null)frame=requestAnimationFrame(tick);
    }
    function tick(now){
        frame=null;
        if(disposed||!playing||doc.hidden)return;
        if(now-last<1000/30-.5){schedule();return;}
        if(clock?.isRunning?.()===false){timer=setTimeout(schedule,100);return;}
        last=now;
        let t=clock?.getTime?clock.getTime(now,true):(now-epoch)/1000;
        if(preview&&rhythm){
            const position=config.previewTime?.();
            if(Number.isFinite(position)){t=position;epoch=now-t*1000;}
        }
        const end=!preview&&s.finish==='repeat'?clock?.getDuration?.(true)||Infinity:s.startDelay+s.duration;
        if(t<s.startDelay&&t<end){
            time=t;config.onSplitTime?.(time,true);
            timer=setTimeout(schedule,Math.min(100,Math.max(1,(s.startDelay-t)*1000)));return;
        }
        playing=t<end;
        draw(Math.min(end,t));if(playing)schedule();
    }
    function play(offset=0){
        if(disposed||!source)return;
        cancel();last=-Infinity;
        const delay=clock||preview?0:numberIn(config.playbackStartDelayMs,0,60000,0);
        epoch=performance.now()+delay-offset*1000;
        playing=!reduced;
        if(reduced){
            draw(s.startDelay+s.duration,s.preset==='open'&&s.finish==='hold'?1:0);return;
        }
        draw(offset);schedule();
    }
    function pause(){cancel();playing=false;config.onSplitTime?.(time,false);}
    function visibility(){
        if(doc.hidden){hidden=performance.now();cancel();}
        else{
            if(hidden!==null&&!clock)epoch+=performance.now()-hidden;
            hidden=null;schedule();
        }
    }
    function ready(image,second){
        if(disposed)return;
        const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
        if(!w||!h){config.onError?.();return;}
        scale=Math.min(1,Math.sqrt((second?680000:1000000)/(w*h)),4096/Math.max(w,h));
        source=doc.createElement('canvas');
        source.width=canvas.width=Math.max(1,Math.floor(w*scale));
        source.height=canvas.height=Math.max(1,Math.floor(h*scale));
        source.getContext('2d').drawImage(image,0,0,source.width,source.height);
        if(second){
            underneath=doc.createElement('canvas');
            underneath.width=source.width;underneath.height=source.height;
            const iw=second.naturalWidth||second.width,ih=second.naturalHeight||second.height;
            const z=Math.max(source.width/iw,source.height/ih);
            underneath.getContext('2d').drawImage(second,(source.width-iw*z)/2,(source.height-ih*z)/2,iw*z,ih*z);
        }
        art=makeArt(ctx,s,source.width,source.height);
        config.onResize?.(canvas);
        if(preview)draw(0);else play();
        config.onTransparentFrame?.();config.onReady?.();
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;cancel();playing=false;
        doc.removeEventListener('visibilitychange',visibility);
        if(loading)loading.onload=loading.onerror=null;
        if(source)source.width=source.height=1;
        if(underneath)underneath.width=underneath.height=1;
        source=art=underneath=rhythm=loading=null;
    }
    cleanup.play=play;
    cleanup.pause=pause;
    cleanup.seek=(t,pose)=>{pause();draw(t,pose);};
    cleanup.update=(next,t=time,pose)=>{
        if(disposed)return;
        pause();
        const previous=s.rhythm;
        s=splitSettings(next);
        if(previous?.duration!==s.rhythm?.duration||previous?.chunks.some((v,i)=>v!==s.rhythm.chunks[i]))
            rhythm=createAudioRhythm(s.rhythm);
        if(!source)return;
        art=makeArt(ctx,s,source.width,source.height);draw(t,pose);
    };
    cleanup.inspect=()=>({surfacePixels:source?(underneath?3:2)*source.width*source.height:0,playing,
        frameScheduled:frame!==null,timerScheduled:timer!==null});
    doc.addEventListener('visibilitychange',visibility);
    function acquire(src,done){
        if(!src){done(null);return;}
        const {image,isPreloaded}=createEffectImage(config,src);
        if(isPreloaded){done(image);return;}
        if(!image){done(null);return;}
        loading=image;image.decoding='async';
        const finish=result=>{
            image.onload=image.onerror=null;loading=null;
            if(!disposed)done(result);
        };
        image.onload=()=>finish(image);image.onerror=()=>finish(null);image.src=src;
    }
    acquire(config.imgSrc||config.layerImageSrc,image=>{
        if(!image){config.onError?.(false);return;}
        if(!s.revealImage){ready(image);return;}
        acquire(config.imgSrc2,second=>{
            if(!second)config.onError?.(true);
            ready(image,second);
        });
    });
    return cleanup;
}
