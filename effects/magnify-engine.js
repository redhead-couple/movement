import { createEffectImage } from './effect-media.js';

export const LENS_PRESETS={
    detective:{name:'Detective',style:'classic',shape:'circle',zoom:2.4,size:35,dim:22,blur:0},
    explorer:{name:'Explorer',style:'glass',shape:'circle',zoom:1.9,size:45,dim:12,blur:0},
    microscope:{name:'Microscope',style:'modern',shape:'circle',zoom:4,size:52,dim:58,blur:5},
    magic:{name:'Magic Lens',style:'glass',shape:'oval',zoom:1,size:47,dim:20,blur:0},
    clean:{name:'Clean Focus',style:'none',shape:'rounded',zoom:1.5,size:45,dim:38,blur:8}
};
const lensBound=(n,min,max,fallback)=>Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback;
const lensUnit=n=>Math.max(0,Math.min(1,n));
const lensEase=n=>n*n*(3-2*n);
const lensPoint=p=>({x:lensBound(p?.x,0,1,.5),y:lensBound(p?.y,0,1,.5)});

export function lensSettings(input={}){
    const preset=Object.hasOwn(LENS_PRESETS,input.preset)?input.preset:'detective';
    const base=LENS_PRESETS[preset];
    const duration=lensBound(input.duration,.25,86400,6);
    const raw=Array.isArray(input.points)&&input.points.length>=2?input.points.slice(0,24):
        [{x:.31,y:.5},{x:.69,y:.5}];
    let last=-1;
    const points=raw.map((p,i)=>{
        const point=lensPoint(p);
        if(Number.isFinite(p?.zoom))point.zoom=lensBound(p.zoom,1,8,base.zoom);
        if(Number.isFinite(p?.size))point.size=lensBound(p.size,12,85,base.size);
        if(Number.isFinite(p?.pause))point.pause=lensBound(p.pause,0,10,0);
        if(Number.isFinite(p?.speed))point.speed=lensBound(p.speed,.5,2,1);
        if(i&&Number.isFinite(p?.at)&&p.at>Math.max(0,last)&&p.at<=duration){
            point.at=p.at;last=p.at;
        }
        if(i&&Array.isArray(p?.via)&&p.via.length)point.via=p.via.slice(0,96).map(lensPoint);
        return point;
    });
    const extra={};
    if(input.floatAt)extra.floatAt=lensPoint(input.floatAt);
    if(input.align)extra.align={
        zoom:lensBound(input.align.zoom,.5,4,1),
        x:lensBound(input.align.x,-2,2,0),y:lensBound(input.align.y,-2,2,0)
    };
    if(Array.isArray(input.pins)&&input.pins.length){
        extra.pins=input.pins.slice(0,2).map(p=>({...lensPoint(p),
            size:lensBound(p?.size,12,85,28),zoom:lensBound(p?.zoom,1,8,base.zoom)}));
    }
    if(Number.isFinite(input.feather)&&input.feather>0)extra.feather=Math.min(input.feather,60);
    if(input.optics===true)extra.optics=true;
    return {...extra,preset,points,duration,startDelay:lensBound(input.startDelay,0,86400,0),
        size:lensBound(input.size,12,85,base.size),zoom:lensBound(input.zoom,1,8,base.zoom),
        dim:lensBound(input.dim,0,85,base.dim),blur:lensBound(input.blur,0,18,base.blur),
        pause:lensBound(input.pause,0,10,.6),stationary:input.stationary===true,
        shape:['circle','oval','rectangle','rounded'].includes(input.shape)?input.shape:base.shape,
        style:['classic','glass','modern','none'].includes(input.style)?input.style:base.style,
        entrance:['none','fade','grow'].includes(input.entrance)?input.entrance:'grow',
        exit:['hold','fade','shrink'].includes(input.exit)?input.exit:'hold',
        reveal:input.reveal===undefined?preset==='magic':input.reveal===true};
}

// Cues specify arrival times relative to the start delay. Unmarked legs share
// the time between cues. A drawn leg travels by distance, not pointer speed.
export function lensPlan(s,aspect=1){
    const points=s.points,legs=[],arrivals=[0];
    const intro=s.entrance==='none'?0:Math.min(.55,s.duration*.18);
    const outro=s.exit==='hold'?0:Math.min(.55,s.duration*.18);
    // Leave a brief look at the destination before an automatic exit.
    const finish=s.duration-outro;
    let anchor=0;
    for(let i=1;i<points.length;i++){
        if(points[i].at===undefined&&i!==points.length-1)continue;
        const available=Math.max(0,finish-arrivals[anchor]);
        const end=points[i].at??Math.max(arrivals[anchor],finish-Math.min(.55,available*.15));
        const start=anchor?arrivals[anchor]:Math.min(intro,end*.25);
        // Speed weights only divide the interval between fixed narration marks.
        let weight=0,elapsed=0;
        for(let j=anchor;j<i;j++)weight+=1/(points[j].speed??1);
        for(let j=anchor+1;j<=i;j++){
            elapsed+=1/(points[j-1].speed??1);
            arrivals[j]=start+(end-start)*elapsed/weight;
        }
        anchor=i;
    }
    for(let i=1;i<points.length;i++){
        const path=[points[i-1],...(points[i].via||[]),points[i]];
        const distances=[0];
        for(let j=1;j<path.length;j++)distances.push(distances[j-1]+
            Math.hypot((path[j].x-path[j-1].x)*aspect,path[j].y-path[j-1].y));
        const end=arrivals[i],prev=arrivals[i-1];
        const pause=points[i-1].pause;
        const start=prev+(i===1?Math.min(intro,end*.25)+Math.min(pause??0,end*.5):
            Math.min(pause??s.pause,(end-prev)*.65));
        legs.push({path,distances,start,end});
    }
    return {s,legs,arrivals,intro,outro};
}

export function lensSample(plan,time){
    const {s,legs,intro,outro}=plan,t=time-s.startDelay;
    const first=s.points[0];
    let x=first.x,y=first.y,zoom=first.zoom??s.zoom,size=first.size??s.size;
    if(!s.stationary)for(const {path,distances,start,end} of legs){
        if(t<=start)break;
        const dest=path.at(-1),goalZoom=dest.zoom??s.zoom,goalSize=dest.size??s.size;
        if(t>=end){x=dest.x;y=dest.y;zoom=goalZoom;size=goalSize;continue;}
        const u=(t-start)/(end-start),speed=path[0].speed??1;
        // Even on a single timed leg, vary the pace while honoring both anchors.
        const eased=lensEase(u);
        const progress=speed===1?eased:speed>1?eased+(lensEase(eased)-eased)*(speed-1):
            eased+(u-eased)*(1-speed)*1.6;
        zoom+=(goalZoom-zoom)*progress;
        size+=(goalSize-size)*progress;
        const distance=distances.at(-1)*progress;
        let i=1;
        while(i<path.length-1&&distances[i]<distance)i++;
        const f=(distance-distances[i-1])/(distances[i]-distances[i-1]||1);
        x=path[i-1].x+(path[i].x-path[i-1].x)*f;
        y=path[i-1].y+(path[i].y-path[i-1].y)*f;
        break;
    }
    const enter=t<0?0:intro?lensEase(lensUnit(t/intro)):1;
    const leave=outro?lensEase(lensUnit((s.duration-t)/outro)):1;
    return {x,y,zoom,size,focus:enter*leave,
        opacity:(s.entrance==='grow'?1:enter)*(s.exit==='shrink'?1:leave),
        scale:(s.entrance==='grow'?enter:1)*(s.exit==='shrink'?leave:1)};
}

// The shared offline analyzer records thirty energy values per second. Seek
// quiet intervals between phrases, excluding lead-in and trailing silence.
// Assign each pause to at most one open stop, respecting existing marks.
export function lensPauseMarks(s,rhythm){
    if(!rhythm||!rhythm.chunks?.length||s.stationary)return [];
    const hex=rhythm.chunks.join(''),gaps=[];
    let quiet=-1,spoken=0;
    for(let i=0;i<hex.length/2;i++){
        const value=parseInt(hex.slice(2*i,2*i+2),16)&127;
        if(value<27){
            if(quiet<0)quiet=i;
        }else{
            if(quiet>=0&&i-quiet>=4&&spoken>=4){
                const t=(quiet+i)/60-s.startDelay;
                if(t>.12)gaps.push(t);
            }
            if(quiet>=0)spoken=0;
            quiet=-1;spoken++;
        }
    }
    const {outro}=lensPlan(s),marks=[];
    const limit=Math.min(s.duration-outro,rhythm.duration-s.startDelay);
    const count=s.points.length;
    let from=0;
    for(let i=1;i<count;i++){
        if(s.points[i].at!==undefined){from=s.points[i].at;continue;}
        let j=i+1;
        while(j<count&&s.points[j].at===undefined)j++;
        const end=Math.min(limit,s.points[j]?.at??limit);
        const target=from+(end-from)/(j-i+1);
        let best=null;
        for(const t of gaps){
            if(t<=from+.12||t>=end-.1)continue;
            if(best===null||Math.abs(t-target)<Math.abs(best-target))best=t;
        }
        if(best!==null){
            from=best;
            marks.push({index:i,at:Math.round(best*1000)/1000});
        }
    }
    return marks;
}

// Single-picture mode reserves most of the pixel budget for the sharp
// source behind the lens. A second picture gets its own detail cache.
export function lensDimensions(w,h,two){
    w=lensBound(w,1,1e8,1);h=lensBound(h,1,1e8,1);
    function fit(limit){
        const k=Math.min(1,Math.sqrt(limit/(w*h)),4096/Math.max(w,h));
        return {width:Math.max(1,Math.floor(w*k)),height:Math.max(1,Math.floor(h*k))};
    }
    return {output:fit(two?510000:680000),detail:fit(two?950000:1300000)};
}

// Build in lens-local coordinates. Movement only changes the drawing transform.
function makeRim(ctx,s,w,h){
    const r=Math.min(w,h)*s.size/200;
    const a=s.shape==='circle'?r:Math.min(r*1.38,w*.48),b=s.shape==='circle'?r:r*.83;
    const line=Math.max(1,Math.min(w,h)/460);
    const outline=new Path2D();
    if(s.shape==='circle'||s.shape==='oval')outline.ellipse(0,0,a,b,0,0,2*Math.PI);
    else outline.roundRect(-a,-b,2*a,2*b,s.shape==='rounded'?b*.36:0);
    const metal=ctx.createLinearGradient(-a,-b,a,b);
    for(const [t,color] of [[0,'#384353'],[.17,'#f5fbff'],[.34,'#8794a4'],[.55,'#333e50'],[.8,'#f1f5fd'],[1,'#687586']])
        metal.addColorStop(t,color);
    const sheen=ctx.createLinearGradient(0,-b,0,b);
    sheen.addColorStop(0,'rgba(255,255,255,.4)');sheen.addColorStop(.38,'rgba(215,249,255,0)');
    sheen.addColorStop(.85,'rgba(255,255,255,0)');sheen.addColorStop(1,'rgba(143,231,255,.2)');
    const grip=ctx.createLinearGradient(0,-r*.105,0,r*.105);
    grip.addColorStop(0,'#0d1520');grip.addColorStop(.27,'#596273');grip.addColorStop(.48,'#303745');grip.addColorStop(1,'#080c14');
    function stroke(color,width){
        ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke(outline);
    }
    function paint(){
        if(s.style==='none')return;
        if(s.style==='classic'){
            ctx.save();
            ctx.rotate(Math.atan2(b,a));
            const shaft=Math.hypot(a,b)*(['circle','oval'].includes(s.shape)?.69:.88);
            ctx.fillStyle=metal;ctx.fillRect(shaft,-r*.065,r*.39,r*.13);
            ctx.fillStyle=grip;ctx.beginPath();ctx.roundRect(shaft+r*.19,-r*.105,r*.94,r*.21,r*.075);ctx.fill();
            ctx.fillStyle=metal;ctx.fillRect(shaft+r*.22,-r*.108,r*.07,r*.216);
            ctx.restore();
            stroke('#121c2c',line*6.6);stroke(metal,line*4.2);
        }else if(s.style==='modern'){
            stroke('#0a1a30',line*4);stroke('#6ff2e1',line*2);
            ctx.fillStyle='#edffff';
            for(const sign of [-1,1]){
                ctx.fillRect(sign*a-4*line,-line,8*line,2*line);
                ctx.fillRect(-line,sign*b-4*line,2*line,8*line);
            }
        }else{
            ctx.fillStyle=sheen;ctx.fill(outline);
            stroke('rgba(11,28,53,.45)',line*3.6);stroke('rgba(244,254,255,.94)',line*2);
        }
    }
    const exterior=new Path2D(outline);
    if(s.feather)exterior.rect(-3*a,-3*b,6*a,6*b);
    return {outline,exterior,paint,a,b};
}

export function mount(canvas,ctx,config){
    const doc=canvas.ownerDocument||document;
    const preview=config.lensPreview===true,clock=preview?null:config.playbackClock;
    const reduced=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const pending=[],buffers=[];
    let s=lensSettings(config),plan,base,detail,soft,rim,hasReveal=false;
    let disposed=false,playing=false,raf=null,timer=null,time=0,last=-Infinity,epoch=0,hidden=null,previous=null;
    const length=()=>s.startDelay+s.duration;
    function buffer(width,height){
        const c=doc.createElement('canvas');c.width=width;c.height=height;buffers.push(c);return c;
    }
    function raster(image,size){
        const {width:w,height:h}=size,c=buffer(w,h);
        const iw=image.naturalWidth||image.width,ih=image.naturalHeight||image.height;
        const k=Math.max(w/iw,h/ih);
        c.getContext('2d').drawImage(image,(w-iw*k)/2,(h-ih*k)/2,iw*k,ih*k);
        return c;
    }
    function blurBase(){
        if(!s.blur)return;
        const w=Math.max(1,Math.round(canvas.width/5)),h=Math.max(1,Math.round(canvas.height/5));
        soft??=buffer(w,h);
        const g=soft.getContext('2d');
        g.clearRect(0,0,w,h);g.save();
        g.filter='blur('+Math.max(.45,s.blur*Math.min(w,h)/450)+'px)';
        g.drawImage(base,0,0,w,h);g.restore();
    }
    let detailSize;
    // For manual alignment retain the full second image, including regions
    // outside the original center crop. Reuse one detail cache for both modes.
    let secondary=null,fullDetail=false,scratch=null;
    function cacheDetail(){
        if(!secondary)return;
        const iw=secondary.naturalWidth||secondary.width,ih=secondary.naturalHeight||secondary.height;
        fullDetail=!!s.align;
        const size=fullDetail?lensDimensions(iw,ih,true).detail:detailSize;
        if(!detail)detail=buffer(size.width,size.height);
        else{detail.width=size.width;detail.height=size.height;}
        const k=Math.max(size.width/iw,size.height/ih);
        detail.getContext('2d').drawImage(secondary,(size.width-iw*k)/2,(size.height-ih*k)/2,iw*k,ih*k);
    }
    function content(g,x,y,zoom){
        const w=canvas.width,h=canvas.height;
        if(!s.reveal||!hasReveal){g.drawImage(base,-x*zoom,-y*zoom,w*zoom,h*zoom);return;}
        if(!s.align){g.drawImage(detail,-x*zoom,-y*zoom,w*zoom,h*zoom);return;}
        const k=Math.max(w/detail.width,h/detail.height)*s.align.zoom;
        const width=detail.width*k,height=detail.height*k;
        g.drawImage(detail,((w-width)/2+w*s.align.x-x)*zoom,((h-height)/2+h*s.align.y-y)*zoom,
            width*zoom,height*zoom);
    }
    function connector(x,y,cx,cy){
        ctx.save();ctx.lineWidth=3;ctx.strokeStyle='rgba(6,16,35,.7)';
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(cx,cy);ctx.stroke();
        ctx.lineWidth=1.5;ctx.strokeStyle='white';ctx.stroke();
        ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fillStyle='#163552';ctx.fill();ctx.stroke();
        ctx.restore();
    }
    function opticalImage(x,y,zoom,factor){
        // One shared tile for all three lenses. Its size is bounded even if
        // the source is an 8K image and both picture caches are in use.
        if(!scratch){
            const used=canvas.width*canvas.height+base.width*base.height+(detail?950000:0);
            const side=Math.min(512,Math.floor(Math.sqrt(2073600-used-29000)));
            scratch=buffer(side,side);
        }
        const n=scratch.width,g=scratch.getContext('2d'),{a,b,outline}=rim;
        g.clearRect(0,0,n,n);g.save();
        g.translate(n/2,n/2);g.scale(n/(2*a),n/(2*b));
        g.clip(outline);
        // Refraction gradually falls away from the optical axis. Sampling
        // concentric sections avoids pixel reads from project images.
        const bands=s.optics?18:1;
        for(let i=0;i<bands;i++){
            const r=1-i/bands;
            g.save();
            if(i){g.scale(r,r);g.clip(outline);g.scale(1/r,1/r);}
            content(g,x,y,zoom*(s.optics?1-.085*r*r:1)/factor);
            g.restore();
        }
        if(s.optics){
            const shift=(x/canvas.width-.5)*.38;
            const gleam=g.createLinearGradient(-a,b*.2,a,-b*.7);
            gleam.addColorStop(0,'rgba(225,248,255,0)');
            gleam.addColorStop(.35+shift,'rgba(225,248,255,0)');
            gleam.addColorStop(.48+shift,'rgba(255,255,255,.19)');
            gleam.addColorStop(.51+shift,'rgba(255,255,255,.035)');
            gleam.addColorStop(1,'rgba(198,232,255,.22)');
            g.fillStyle=gleam;g.fillRect(-a,-b,2*a,2*b);
            g.beginPath();g.ellipse(-a*(.34+shift),-b*.57,a*.27,b*.075,-.42,0,Math.PI*2);
            g.fillStyle='rgba(255,255,255,.36)';g.fill();
        }
        if(s.feather){
            // Each progressively smaller cut attenuates the exterior. The
            // compound path follows circles and rectangular corners alike.
            g.globalCompositeOperation='destination-out';g.fillStyle='#000';
            const steps=32;
            for(let i=0;i<steps;i++){
                const radius=1-(i+.5)/steps*s.feather/100;
                g.save();g.scale(radius,radius);
                g.globalAlpha=1-lensEase(i/steps)/lensEase((i+1)/steps);
                g.fill(rim.exterior,'evenodd');g.restore();
            }
        }
        g.restore();
        ctx.drawImage(scratch,-a,-b,2*a,2*b);
    }
    function paintLens(point,animation,offset){
        const w=canvas.width,h=canvas.height,x=point.x*w,y=point.y*h;
        const zoom=point.zoom??s.zoom,factor=animation.scale*((point.size??s.size)/s.size);
        const cx=offset?offset.x*w:x,cy=offset?offset.y*h:y;
        ctx.save();ctx.globalAlpha=animation.opacity;
        if(offset)connector(x,y,cx,cy);
        ctx.translate(cx,cy);
        if(s.optics||s.feather){
            ctx.scale(factor,factor);
            if(s.optics){
                ctx.shadowBlur=Math.min(22,rim.b*factor*.16);
                ctx.shadowOffsetY=4+cy/h*5;ctx.shadowOffsetX=(cx/w-.5)*10;
                ctx.shadowColor='rgba(0,0,0,.43)';
            }
            opticalImage(x,y,zoom,factor);
            ctx.shadowColor='transparent';
            if(s.feather)ctx.globalAlpha*=Math.max(0,1-s.feather/20);
        }else{
            ctx.save();
            ctx.scale(factor,factor);ctx.clip(rim.outline);ctx.scale(1/factor,1/factor);
            content(ctx,x,y,zoom);ctx.restore();
            ctx.scale(factor,factor);
        }
        if(ctx.globalAlpha>0)rim.paint();
        ctx.restore();
    }
    function draw(at,pose,aligning=false){
        if(disposed||!base)return;
        time=at;
        const p=pose?{x:pose.x,y:pose.y,zoom:pose.zoom??s.zoom,size:pose.size??s.size,focus:1,opacity:1,scale:1}:lensSample(plan,at);
        config.onLensTime?.(time,playing,p);
        if(previous&&previous.x===p.x&&previous.y===p.y&&previous.focus===p.focus&&previous.zoom===p.zoom&&previous.size===p.size)return;
        previous=p;
        const w=canvas.width,h=canvas.height;
        ctx.save();ctx.clearRect(0,0,w,h);ctx.drawImage(base,0,0,w,h);
        if(aligning&&preview&&hasReveal){
            ctx.globalAlpha=.5;content(ctx,0,0,1);ctx.restore();previous=null;return;
        }
        if(p.focus>0){
            ctx.globalCompositeOperation='source-atop';
            if(s.blur&&soft){ctx.globalAlpha=p.focus;ctx.drawImage(soft,0,0,w,h);}
            if(s.dim){ctx.globalAlpha=p.focus*s.dim/100;ctx.fillStyle='#020817';ctx.fillRect(0,0,w,h);}
            ctx.globalCompositeOperation='source-over';
            paintLens(p,p,s.floatAt);
            if(s.pins)for(const pin of s.pins)paintLens(pin,p);
        }
        ctx.restore();
    }
    function cancel(){
        if(raf!==null)cancelAnimationFrame(raf);
        if(timer!==null)clearTimeout(timer);
        timer=raf=null;
    }
    function schedule(){
        timer=null;
        if(!disposed&&playing&&!doc.hidden&&raf===null)raf=requestAnimationFrame(tick);
    }
    function tick(now){
        raf=null;
        if(disposed||!playing||doc.hidden)return;
        if(now-last<1000/30-.5){schedule();return;}
        if(clock?.isRunning?.()===false){timer=setTimeout(schedule,100);return;}
        last=now;
        const t=clock?.getTime?clock.getTime(now,true):(now-epoch)/1000;
        if(t<s.startDelay){
            if(previous?.focus)draw(Math.max(0,t));
            if(preview)config.onLensTime?.(Math.max(0,t),true,null);
            timer=setTimeout(schedule,Math.max(1,Math.min(90,(s.startDelay-t)*1000)));return;
        }
        playing=t<length();draw(Math.min(t,length()));
        if(!playing)return;
        if(!preview&&t>=s.startDelay+(s.stationary?plan.intro:plan.arrivals.at(-1))&&t<length()-plan.outro){
            if(!plan.outro){playing=false;return;}
            timer=setTimeout(schedule,Math.min(150,(length()-plan.outro-t)*1000));return;
        }
        schedule();
    }
    function play(offset=0){
        if(disposed||!base)return;
        cancel();last=-Infinity;
        epoch=performance.now()+(clock||preview?0:Number(config.playbackStartDelayMs)||0)-offset*1000;
        playing=!reduced;
        draw(offset,reduced?s.points[0]:null);
        if(playing)schedule();
    }
    function pause(){cancel();playing=false;}
    function visibility(){
        if(doc.hidden){hidden=performance.now();cancel();}
        else{
            if(hidden!==null&&!clock)epoch+=performance.now()-hidden;
            hidden=null;schedule();
        }
    }
    function ready(a,b){
        if(disposed)return;
        if(!a){config.onError?.(1);config.onTransparentFrame?.();return;}
        hasReveal=!!b;
        const sizes=lensDimensions(a.naturalWidth||a.width,a.naturalHeight||a.height,hasReveal);
        canvas.width=sizes.output.width;canvas.height=sizes.output.height;
        base=raster(a,hasReveal?sizes.output:sizes.detail);
        if(hasReveal){secondary=b;detailSize=sizes.detail;cacheDetail();}
        else if(config.imgSrc2)config.onError?.(2);
        plan=lensPlan(s,canvas.width/canvas.height);
        rim=makeRim(ctx,s,canvas.width,canvas.height);blurBase();
        config.onResize?.(canvas);
        if(preview)draw(0,s.points[0]);else play();
        config.onReady?.(hasReveal);config.onTransparentFrame?.();
    }
    function acquire(src,done){
        if(!src){done(null);return;}
        const {image,isPreloaded}=createEffectImage(config,src);
        if(isPreloaded||!image){done(image);return;}
        pending.push(image);image.decoding='async';
        const complete=value=>{image.onload=image.onerror=null;if(!disposed)done(value);};
        image.onload=()=>complete(image);image.onerror=()=>complete(null);image.src=src;
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;pause();
        for(const image of pending)image.onload=image.onerror=null;
        for(const c of buffers)c.width=c.height=1;
        pending.length=buffers.length=0;
        doc.removeEventListener('visibilitychange',visibility);
        base=detail=soft=rim=plan=secondary=scratch=null;
    }
    cleanup.play=play;cleanup.pause=pause;
    cleanup.seek=at=>{pause();draw(at);};
    cleanup.update=(input,at=time,pose,aligning=false)=>{
        if(disposed)return;
        pause();const old=s;s=lensSettings(input);
        if(!base)return;
        if(!!s.align!==fullDetail)cacheDetail();
        if(s.blur!==old.blur)blurBase();
        if(s.size!==old.size||s.style!==old.style||s.shape!==old.shape||!!s.feather!==!!old.feather)rim=makeRim(ctx,s,canvas.width,canvas.height);
        plan=lensPlan(s,canvas.width/canvas.height);previous=null;draw(at,pose,aligning);
    };
    cleanup.inspect=()=>({playing,scheduled:raf!==null||timer!==null,
        pixels:base?canvas.width*canvas.height+buffers.reduce((n,c)=>n+c.width*c.height,0):0});
    doc.addEventListener('visibilitychange',visibility);
    const src=config.imgSrc||config.layerImageSrc;
    acquire(src,a=>{
        if(!a||!config.imgSrc2||!s.reveal&&!preview)ready(a,null);
        else if(config.imgSrc2===src)ready(a,a);
        else acquire(config.imgSrc2,b=>ready(a,b));
    });
    return cleanup;
}
