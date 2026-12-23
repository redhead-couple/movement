import { createEffectImage } from './effect-media.js';

// Values in the preset table are also the initial values in the maker.
export const REFLECTION_PRESETS=Object.freeze({
    water:{label:'Water Reflection',strength:98,fade:43,waves:43,speed:1,perspective:18,y:.50},
    floor:{label:'Shiny Floor',strength:59,fade:95,waves:0,speed:1,perspective:36,y:.65},
    mirror:{label:'Mirror',strength:100,fade:0,waves:0,speed:1,perspective:0,y:.5},
    wet:{label:'Wet Pavement',strength:87,fade:70,waves:64,speed:.7,perspective:62,y:.57},
    kaleidoscope:{label:'Kaleidoscope',strength:100,fade:0,waves:0,speed:.8,perspective:0,y:.5}
});
const MAX_PIXELS=444000,MAX_BANDS=220,FPS=30,TAU=Math.PI*2;
const bound=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const num=(v,lo,hi,f)=>typeof v==='number'&&Number.isFinite(v)?bound(v,lo,hi):f;
const option=(v,list,f)=>list.includes(v)?v:f;

export function reflectionSize(w,h){
    w=num(w,1,100000,960);h=num(h,1,100000,540);
    const factor=Math.min(1,Math.sqrt(MAX_PIXELS/(w*h)),2560/Math.max(w,h));
    return {width:Math.max(1,Math.floor(w*factor)),height:Math.max(1,Math.floor(h*factor))};
}
const TONES={cool:'#408edf',sunset:'#ff9448',silver:'#becad9'};
function maskRows(rows){
    if(!Array.isArray(rows)||!rows.length||rows.length>192)return [];
    const w=rows[0]?.length;
    if(!w||w>192)return [];
    for(const row of rows)if(typeof row!=='string'||row.length!==w||!/^[01]+$/.test(row))return [];
    return rows;
}
export function reflectionSettings(input={}){
    const preset=option(input.preset,Object.keys(REFLECTION_PRESETS),'water'),p=REFLECTION_PRESETS[preset];
    const x=num(input.x,.02,.98,.5),y=num(input.y,.02,.98,p.y);
    const strength=num(input.strength,0,100,p.strength),animate=input.animate===true;
    const side=option(input.side,['below','above','left','right'],preset==='mirror'?'right':'below');
    const endpoint=(side==='left'||side==='right')?'X':'Y';
    const at=endpoint==='X'?x:y;
    const end=num(input['end'+endpoint],.02,.98,at);
    const maxTilt=pos=>2*Math.min(.98-pos,pos-.02);
    const tilt=num(input.tilt,-maxTilt(at),maxTilt(at),0);
    const endTilt=bound(num(input.endTilt,-.96,.96,tilt),-maxTilt(end),maxTilt(end));
    return {
        preset,side,tilt,endTilt:animate?endTilt:tilt,
        seamless:input.seamless!==false,autoFloor:input.autoFloor!==false,floorY:num(input.floorY,0,1,0),
        mask:maskRows(input.mask),softness:num(input.softness,0,100,0),blur:num(input.blur,0,100,0),
        sparkles:num(input.sparkles,0,100,0),
        tone:option(input.tone,['natural','cool','sunset','silver','custom'],'natural'),
        color:typeof input.color==='string'&&/^#[0-9a-f]{6}$/i.test(input.color)?input.color:'#71b8ff',
        x,y,strength,animate,endX:animate?num(input.endX,.02,.98,x):x,
        endY:animate?num(input.endY,.02,.98,y):y,endStrength:animate?num(input.endStrength,0,100,strength):strength,
        fitPicture:input.fitPicture===true,fade:num(input.fade,0,100,p.fade),
        perspective:num(input.perspective,0,100,p.perspective),waves:num(input.waves,0,100,p.waves),
        speed:num(input.speed,0,3,p.speed),segments:option(input.segments,[6,8,10,12,16],10),
        reverse:input.reverse===true,continuous:input.continuous!==false,duration:num(input.duration,.25,86400,6)
    };
}
export function reflectionMoving(s){
    const radial=s.preset==='kaleidoscope',vertical=s.side==='left'||s.side==='right';
    return (s.strength>0||s.endStrength>0)&&(
        s.speed>0&&(radial||s.waves>0||s.sparkles>0&&(s.preset==='water'||s.preset==='wet'))||
        s.animate&&(s.strength!==s.endStrength||!radial&&s.tilt!==s.endTilt||(radial||vertical)&&s.x!==s.endX||(radial||!vertical)&&s.y!==s.endY)
    );
}
export function reflectionPose(s,seconds,out={}){
    const t=s.continuous?Math.max(0,seconds):bound(seconds,0,s.duration);
    const cycle=t/s.duration,progress=s.continuous?1-Math.abs(1-cycle%2):cycle;
    const p=.5+(s.reverse ? .5 : -.5)*Math.cos(Math.PI*progress);
    out.tilt=s.tilt+(s.endTilt-s.tilt)*p;
    out.x=s.x+(s.endX-s.x)*p;out.y=s.y+(s.endY-s.y)*p;
    out.alpha=(s.strength+(s.endStrength-s.strength)*p)/100;
    // Position returns smoothly. Surface motion continues through the turn.
    // One pass controls the pace even when continuous playback is enabled.
    out.phase=(s.reverse?s.duration-t:t)*s.speed*6/s.duration;
    // Wrap the surface on every pass. The line itself repeats on a round trip.
    const fraction=cycle-Math.floor(cycle);
    out.turn=(s.reverse&&fraction?1-fraction:fraction)*TAU;
    return out;
}
function surface(doc,w,h){
    const c=doc.createElement('canvas');c.width=w;c.height=h;return c;
}
function prepare(doc,image,w,h){
    const source=surface(doc,w,h),work=surface(doc,w,h);
    source.getContext('2d').drawImage(image,0,0,w,h);
    const noise=new Float32Array(MAX_BANDS);
    for(let i=0;i<noise.length;i++)noise[i]=Math.sin(37.97*i+5.8)*Math.cos(17.31*i);
    return {doc,source,work,g:work.getContext('2d'),noise,w,h,bands:0};
}
function pavement(doc){
    const c=surface(doc,256,128),g=c.getContext('2d');
    // Seeded highlights and dark gaps break the reflected image into puddles.
    let seed=1205;
    function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
    for(let pass=0;pass<2;pass++){
        g.fillStyle=pass?'#b8d6fb':'#080f20';
        for(let i=0;i<(pass?450:3200);i++){
            g.globalAlpha=random()*(pass ? .32 : .65);
            g.fillRect(random()*256,random()*128,1+random()*(pass?2:6),.35+random());
        }
    }
    return c;
}


// Match a fractional speed with adjacent whole frequencies, so both value
// and velocity agree at the join without a crossfade or a pause.
function oscillate(s,pose,offset,rate){
    if(!s.seamless)return Math.sin(offset+pose.phase*rate);
    const turns=rate*s.speed*6/TAU,k=Math.floor(turns),f=turns-k;
    const a=offset+k*pose.turn;
    return (1-f)*Math.sin(a)+f*Math.sin(a+pose.turn);
}

// Only the maker asks for this measurement. Store the result to keep playback
// independent of file-origin canvas read permissions.
export function floorContact(rgba,w,h){
    let bottom=0,clear=0;
    for(let y=0;y<h;y++){
        let solid=0;
        for(let x=0;x<w;x++){
            const alpha=rgba[4*(y*w+x)+3];
            if(alpha<12)clear++;
            if(alpha>64)solid++;
        }
        if(solid>=Math.max(1,Math.floor(.004*w)))bottom=y+1;
    }
    return clear>w*h*.01&&bottom>h*.02?bottom/h:0;
}

function updateMask(cache,s){
    if(!s.mask.length){cache.maskRows=null;return;}
    if(cache.maskRows===s.mask&&cache.softness===s.softness)return;
    cache.maskRows=s.mask;cache.softness=s.softness;
    const w=s.mask[0].length,h=s.mask.length;
    const c=cache.mask||(cache.mask=surface(cache.doc,w,h));
    if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
    const g=c.getContext('2d'),pixels=g.createImageData(w,h);
    let values=new Float32Array(w*h);
    for(let i=0;i<values.length;i++)values[i]=s.mask[Math.floor(i/w)][i%w]==='1'?255:0;
    if(s.softness){
        const r=Math.max(1,Math.round(Math.min(w,h)*s.softness/2400));
        const temp=new Float32Array(w*h);
        for(let pass=0;pass<2;pass++){
            for(let i=0;i<values.length;i++){
                let sum=0;
                const left=i-i%w;
                for(let d=-r;d<=r;d++)sum+=values[bound(i+d,left,left+w-1)];
                temp[i]=sum/(2*r+1);
            }
            for(let i=0;i<values.length;i++){
                let sum=0;
                for(let d=-r;d<=r;d++)sum+=temp[bound(i+d*w,i%w,(h-1)*w+i%w)];
                values[i]=sum/(2*r+1);
            }
        }
    }
    for(let i=0;i<values.length;i++)pixels.data[4*i+3]=values[i];
    g.putImageData(pixels,0,0);
}

// Transform into the line's own coordinates before sampling the strips.
// Mirrored padding supplies off-image pixels at the corners of tilted photos.
function align(cache,s,pose,vertical){
    const {w,h,source}=cache;
    const angle=vertical?-Math.atan(pose.tilt*w/h):Math.atan(pose.tilt*h/w);
    if(cache.angle===angle&&cache.fit===s.fitPicture)return;
    cache.angle=angle;cache.fit=s.fitPicture;
    const c=cache.cos=Math.cos(angle),d=cache.sin=Math.sin(angle);
    const sx=cache.sx=(w*c+h*Math.abs(d))/w,sy=cache.sy=(h*c+w*Math.abs(d))/h;
    cache.blurSource=null;
    if(!angle)return;
    const aligned=cache.aligned||(cache.aligned=surface(cache.doc,w,h)),g=aligned.getContext('2d');
    g.clearRect(0,0,w,h);g.save();
    g.translate(w/2,h/2);g.scale(1/sx,1/sy);g.rotate(-angle);
    const pad=s.fitPicture?0:1;
    for(let row=-pad;row<=pad;row++)for(let column=-pad;column<=pad;column++){
        g.save();g.translate(column*w,row*h);g.scale(column?-1:1,row?-1:1);
        g.drawImage(source,-w/2,-h/2);g.restore();
    }
    g.restore();
}
function prepareBlur(cache,source,s){
    if(!s.blur||cache.blurSource===source&&cache.blur===s.blur)return;
    // A small, smoothly resampled copy keeps moving lines free of per-frame filters.
    const factor=3+s.blur*.19,w=Math.ceil(cache.w/factor),h=Math.ceil(cache.h/factor);
    const c=cache.soft||(cache.soft=surface(cache.doc,w,h));
    if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
    const g=c.getContext('2d');
    g.clearRect(0,0,w,h);g.save();g.imageSmoothingQuality='high';
    g.drawImage(source,0,0,c.width,c.height);g.restore();
    cache.blurSource=source;cache.blur=s.blur;
}

function glints(cache,s,pose,vertical,line,extent,forward){
    const {g,noise,w,h}=cache;
    g.save();g.globalCompositeOperation='source-atop';
    g.fillStyle='#fffbe0';
    const power=s.sparkles/100;
    for(let i=0;i<60;i++){
        const depth=.05+.9*((i*.618034)%1);
        const light=.5+.5*oscillate(s,pose,i*8.91,2.5+noise[i]*1.2);
        const brightness=light**6;
        if(brightness<.03)continue;
        const along=(vertical?h:w)*(.04+.92*((i*.414214)%1)+.018*oscillate(s,pose,i,1.3));
        const distance=line+(forward?1:-1)*extent*depth;
        const x=vertical?distance:along,y=vertical?along:distance;
        const radius=(1.5+depth*4)*(1+noise[i+64]*.6)*Math.min(2,Math.min(w,h)/380);
        g.globalAlpha=power*brightness;
        g.fillRect(x-radius,y-.7,radius*2,1.4);
        if(light>.91)g.fillRect(x-.55,y-radius*.63,1.1,radius*1.26);
        g.globalAlpha*=.25;
        g.fillRect(x-radius*1.5,y-1.5,radius*3,3);
    }
    g.restore();
}

function finish(cache,s,ctx,pose,tilted){
    const {g,w,h}=cache;
    if(s.tone!=='natural'){
        g.save();g.globalCompositeOperation='source-atop';
        g.fillStyle=s.tone==='custom'?s.color:TONES[s.tone];
        g.globalAlpha=s.tone==='silver' ? .52 : .34;
        g.fillRect(0,0,w,h);g.restore();
    }
    if(s.mask.length){
        g.save();g.globalCompositeOperation='destination-in';
        if(tilted){
            g.translate(w/2,h/2);g.scale(1/cache.sx,1/cache.sy);
            g.rotate(-cache.angle);g.translate(-w/2,-h/2);
        }
        g.drawImage(cache.mask,0,0,w,h);g.restore();
    }
    ctx.globalAlpha=pose.alpha;ctx.drawImage(cache.work,0,0);
}

// Build a reflected surface from horizontal or vertical strips. Never read
// source pixels, so a local file and a decoded project image work alike.
function reflect(cache,s,pose,ctx){
    const {g,w,h,noise}=cache;
    const vertical=s.side==='left'||s.side==='right',forward=s.side==='below'||s.side==='right';
    const across=vertical?h:w,axis=vertical?w:h;
    align(cache,s,pose,vertical);
    const source=cache.angle?cache.aligned:cache.source;
    prepareBlur(cache,source,s);
    if(!s.fitPicture)ctx.drawImage(cache.source,0,0);
    if(cache.angle){
        ctx.translate(w/2,h/2);ctx.rotate(cache.angle);ctx.scale(cache.sx,cache.sy);ctx.translate(-w/2,-h/2);
    }
    const pos=vertical?pose.x:pose.y;
    const line=Math.round((.5+(pos-.5)*cache.cos/(vertical?cache.sx:cache.sy))*axis);
    const available=forward?line:axis-line,space=axis-available;
    const contact=s.preset==='floor'&&s.side==='below'&&s.autoFloor&&s.floorY&&!cache.angle?s.floorY:1;
    const srcEdge=axis*contact;
    const scale=s.fitPicture?Math.min(1,available/srcEdge):1;
    const filled=s.fitPicture?srcEdge*scale:available;
    const breadth=across*scale,offset=(across-breadth)*.5;
    if(s.fitPicture&&available>0){
        const start=forward?line-filled:line;
        if(vertical)ctx.drawImage(source,0,0,srcEdge,h,start,offset,filled,breadth);
        else ctx.drawImage(source,0,0,w,srcEdge,offset,start,breadth,filled);
    }
    cache.bands=0;
    if(!pose.alpha||!available||!space)return;

    const wet=s.preset==='wet',water=s.preset==='water',power=s.waves/100;
    const perspective=s.perspective/100,fade=s.fade/100;
    const stretch=wet?1.42:1;
    // A lake or pavement fills the destination even above the midpoint.
    // A true mirror and a fitted object stop at the edge of the source.
    const extent=(water||wet)&&!s.fitPicture?space:Math.max(1,Math.min(space,Math.round(filled*stretch)));
    const limit=Math.min(filled,extent/stretch);
    const bands=power||fade||perspective||s.softness||s.blur?Math.min(MAX_BANDS,extent):1;
    cache.bands=bands;
    const tint=(water||wet)&&!s.fitPicture;
    g.save();g.clearRect(0,0,w,h);
    g.fillStyle=wet?'#131e30':'#134763';
    if(vertical)g.setTransform(-1,0,0,1,line,0);
    else g.setTransform(1,0,0,-1,0,line);
    const sign=forward?-1:1;
    for(let i=0;i<bands;i++){
        const from=Math.round(i*extent/bands),to=Math.round((i+1)*extent/bands);
        const u=from/extent,v=to/extent,m=(u+v)*.5;
        const ramp=power*Math.sqrt(m);
        // Foreshortening compresses distant detail close to the crease.
        const src0=limit*u*(1+perspective*.65*(1-u));
        const src1=limit*v*(1+perspective*.65*(1-v));
        const wave=power?oscillate(s,pose,49*m+oscillate(s,pose,18*m,-1),2.6)*.55+
            oscillate(s,pose,102*m,-3.2)*.28+oscillate(s,pose,225*m,1.8)*.17:0;
        const rough=wet?noise[i]*oscillate(s,pose,i*.9,2.1):0;
        const wobble=ramp*(wave+rough*.9);
        const shift=limit*wobble*(wet ? .073 : .038);
        const sample=Math.min(axis,(src1-src0)/scale);
        const edge=s.fitPicture?(forward?srcEdge:0):line;
        const start=bound(edge+sign*((forward?src1:src0)+shift)/scale,0,axis-sample);
        const expand=breadth*(perspective*.24*m+ramp*(wet ? .05 : .027));
        const lateral=breadth*ramp*(oscillate(s,pose,39*m,-1.9)*.011+wave*.014+rough*.019);
        const left=offset-expand+lateral,size=breadth+expand*2;
        const at=forward?-to:from;
        const falloff=1-fade*(1-(1-m)**(s.preset==='floor'?2.25:1.3));
        const reflection=bound(falloff*(wet?1-ramp*(.22+.46*noise[i]):1),0,1);
        const feather=s.softness?Math.min(1,Math.min(m,1-m)/(s.softness*.0015)):1;
        g.globalAlpha=(tint?1:reflection)*feather;
        if(vertical)g.drawImage(source,start,0,sample,across,at,left,to-from,size);
        else g.drawImage(source,0,start,across,sample,left,at,size,to-from);
        if(s.blur){
            const soft=cache.soft;
            g.globalCompositeOperation='source-atop';
            g.globalAlpha=Math.min(1,m*1.25);
            if(vertical)g.drawImage(soft,start*soft.width/w,0,sample*soft.width/w,soft.height,at,left,to-from,size);
            else g.drawImage(soft,0,start*soft.height/h,soft.width,sample*soft.height/h,left,at,size,to-from);
            g.globalCompositeOperation='source-over';
        }
        if(tint){
            g.globalCompositeOperation='source-atop';
            g.globalAlpha=1-reflection*(water ? .86 : .92);
            if(vertical)g.fillRect(at,0,to-from,across);
            else g.fillRect(0,at,across,to-from);
            g.globalCompositeOperation='source-over';
        }
    }
    g.restore();
    if(wet){
        g.save();g.globalCompositeOperation='source-atop';
        g.globalAlpha=.8;
        g.drawImage(cache.grain,0,0,w,h);
        g.restore();
    }
    if((water||wet)&&s.sparkles)glints(cache,s,pose,vertical,line,extent,forward);
    if(!s.mask.length&&!s.softness&&!s.fitPicture&&s.preset==='mirror'&&pose.alpha===1&&!fade){
        const at=forward?line:line-extent;
        if(vertical)ctx.clearRect(at,0,extent,h);
        else ctx.clearRect(0,at,w,extent);
    }
    finish(cache,s,ctx,pose,!!cache.angle);
}

// Adjacent wedges share a mirrored edge. One small wedge path is reused for
// all sectors. Cover the farthest corner even when the center is dragged.
function kaleidoscope(cache,s,pose,ctx){
    const {source,g,w,h}=cache;
    cache.bands=0;
    if(pose.alpha<1||s.mask.length)ctx.drawImage(source,0,0);
    if(!pose.alpha)return;
    const x=w*pose.x,y=h*pose.y,angle=TAU/s.segments;
    const r=Math.ceil(Math.hypot(Math.max(x,w-x),Math.max(y,h-y)))+2;
    const half=r*Math.tan(angle/2)+1;
    // Two wedge widths restore the pattern, including its handedness.
    const tilt=s.seamless?(s.speed?pose.turn*angle*2*Math.max(1,Math.round(s.speed)):0):pose.phase*.16;
    const textureX=.07+.055*oscillate(s,pose,0,.39);
    const textureY=.5+.08*oscillate(s,pose,Math.PI/2,.27);
    if(cache.segments!==s.segments){
        const path=new Path2D(),span=Math.tan(angle/2);
        path.moveTo(-.002,0);path.lineTo(1,-span-.001);path.lineTo(1,span+.001);path.closePath();
        cache.wedge=path;cache.segments=s.segments;
    }
    g.save();g.clearRect(0,0,w,h);g.translate(x,y);g.rotate(tilt);g.scale(r,r);
    for(let i=0;i<s.segments;i++){
        g.save();g.clip(cache.wedge);
        if(i%2)g.scale(1,-1);
        g.drawImage(source,-textureX,-half*2.5*textureY/r,1.16,half*2.5/r);
        g.restore();
        g.rotate(angle);
    }
    g.restore();
    finish(cache,s,ctx,pose,false);
}

export function mount(canvas,ctx,config={}){
    const doc=canvas.ownerDocument||document,preview=config.reflectionPreview===true;
    const clock=preview?null:config.playbackClock;
    const calm=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const src=config.imgSrc||config.layerImageSrc;
    const {image,isPreloaded}=createEffectImage(config,src);
    const pose={};
    let s=reflectionSettings(config),cache=null,disposed=false,playing=false;
    let frame=null,timer=null,time=0,last=-Infinity,epoch=0,hiddenAt=null;
    function draw(t){
        if(disposed||!cache)return;
        time=Math.max(0,t);
        reflectionPose(s,calm?0:time,pose);
        ctx.save();
        try{
            ctx.clearRect(0,0,canvas.width,canvas.height);
            ctx.scale(canvas.width/cache.w,canvas.height/cache.h);
            if(s.preset==='kaleidoscope')kaleidoscope(cache,s,pose,ctx);
            else reflect(cache,s,pose,ctx);
        }finally{ctx.restore();}
        config.onReflectionTime?.(time,playing);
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
        if(now-last<1000/FPS-.5){schedule();return;}
        if(clock?.isRunning?.()===false){timer=setTimeout(wake,100);return;}
        last=now;
        const t=clock?.getTime?clock.getTime(now,true):(now-epoch)/1000;
        const end=s.continuous?(preview?(s.animate?2:1)*s.duration:clock?.getDuration?.(true)||Infinity):s.duration;
        if(t>=end)playing=false;
        draw(Math.min(t,end));schedule();
    }
    function pause(){
        cancel();playing=false;
        if(!disposed)config.onReflectionTime?.(time,false);
    }
    function play(offset=0){
        if(!cache||disposed)return;
        cancel();last=-Infinity;
        const delay=preview||clock?0:num(config.playbackStartDelayMs,0,60000,0);
        playing=!calm&&reflectionMoving(s);
        epoch=performance.now()+delay-1000*offset;draw(offset);
        if(playing&&delay)timer=setTimeout(wake,delay);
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
        if(disposed)return;
        const size=reflectionSize(image.naturalWidth||image.width,image.naturalHeight||image.height);
        canvas.width=size.width;canvas.height=size.height;
        cache=prepare(doc,image,size.width,size.height);
        updateMask(cache,s);
        if(s.preset==='wet')cache.grain=pavement(doc);
        config.onResize?.(canvas);
        if(preview)draw(0);else play();
        config.onTransparentFrame?.();config.onReady?.(image);
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;playing=false;cancel();
        if(cache){
            for(const c of [cache.source,cache.work,cache.grain,cache.mask,cache.soft,cache.aligned])if(c)c.width=c.height=1;
            cache=null;
        }
        doc.removeEventListener('visibilitychange',visibility);
        if(image&&!isPreloaded)image.onload=image.onerror=null;
    }
    cleanup.detectFloor=()=>{
        if(!preview||!cache)return 0;
        if(cache.floorContact!==undefined)return cache.floorContact;
        try{
            const {source,w,h}=cache;
            cache.floorContact=floorContact(source.getContext('2d').getImageData(0,0,w,h).data,w,h);
        }catch{cache.floorContact=0;}
        return cache.floorContact;
    };
    cleanup.play=play;cleanup.pause=pause;
    cleanup.seek=t=>{pause();draw(t);};
    cleanup.update=next=>{
        if(disposed)return;
        s=reflectionSettings(next);
        if(cache)updateMask(cache,s);
        if(cache&&s.preset==='wet'&&!cache.grain)cache.grain=pavement(doc);
        if(playing&&!reflectionMoving(s))pause();
        draw(time);
    };
    cleanup.getDiagnostics=()=>({playing,frameScheduled:frame!==null,timerScheduled:timer!==null,
        pixels:cache?[cache.mask,cache.grain,cache.aligned,cache.soft].reduce((n,c)=>n+(c?c.width*c.height:0),3*cache.w*cache.h):0,bands:cache?.bands||0});
    doc.addEventListener('visibilitychange',visibility);
    if(isPreloaded)ready();
    else if(image&&src){
        image.onload=ready;image.onerror=()=>{if(!disposed)config.onError?.();};image.src=src;
    }else config.onError?.();
    return cleanup;
}
