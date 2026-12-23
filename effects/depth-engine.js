import { createEffectImage } from './effect-media.js';

// The editor estimates depth once. Playback only needs the picture and these rows.
export const DEPTH_CODES='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
export const DEPTH_PRESETS={
    drift:{label:'Gentle Drift',direction:'right',strength:35},
    push:{label:'Push In',direction:'forward',strength:45},
    pull:{label:'Pull Back',direction:'backward',strength:45},
    float:{label:'Floating',direction:'up',strength:28},
    fly:{label:'Fly Through',direction:'forward',strength:70},
    portrait:{label:'Portrait',cinematic:true,direction:'forward',strength:28,softness:5},
    landscape:{label:'Landscape',cinematic:true,direction:'right',strength:45,horizonLock:true,path:'arc'},
    dreamy:{label:'Dreamy',cinematic:true,direction:'right',strength:25,softness:7,path:'orbit'},
    dramatic:{label:'Dramatic',cinematic:true,direction:'forward',strength:72,path:'arc',softness:4,travelFocus:'far-near'},
    discovery:{label:'Slow Discovery',cinematic:true,direction:'backward',strength:38,softness:6,travelFocus:'near-far'}
};
const LIMIT=384000, FPS=30;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const number=(v,a,b,f)=>Number.isFinite(Number(v))?clamp(Number(v),a,b):f;
const choice=(v,choices,f)=>choices.includes(v)?v:f;

export function depthSize(w,h){
    w=number(w,1,100000,960);h=number(h,1,100000,540);
    const s=Math.min(1,Math.sqrt(LIMIT/(w*h)),2048/Math.max(w,h));
    return {width:Math.max(1,Math.floor(w*s)),height:Math.max(1,Math.floor(h*s))};
}
function rows(v,w,h,edit=false,protect=false){
    if(!Array.isArray(v)||!v.length||v.length>160||(h&&h!==v.length))return [];
    const width=w||v[0]?.length;
    if(!width||width>160)return [];
    const valid=protect?/^[1.]+$/:edit?/^[0-9A-Za-z_.-]+$/:/^[0-9A-Za-z_-]+$/;
    for(const row of v)if(typeof row!=='string'||row.length!==width||!valid.test(row))return [];
    return v;
}
export function depthSettings(v={}){
    const preset=choice(v.preset,Object.keys(DEPTH_PRESETS),'drift'),p=DEPTH_PRESETS[preset];
    const depthMap=rows(v.depthMap);
    return {
        preset,direction:choice(v.direction,['right','left','up','down','forward','backward','up-right','down-right','up-left','down-left','custom'],p.direction),
        angle:number(v.angle,-180,180,0),strength:number(v.strength,0,100,p.strength),
        duration:number(v.duration,.25,86400,6),continuous:v.continuous!==false,reverse:v.reverse===true,
        focusX:number(v.focusX,0,1,.5),focusY:number(v.focusY,0,1,.5),focused:v.focused===true,
        path:choice(v.path,['straight','arc','orbit'],p.path||'straight'),
        horizonLock:typeof v.horizonLock==='boolean'?v.horizonLock:!!p.horizonLock,
        travelFocus:choice(v.travelFocus,['off','near-far','far-near'],p.travelFocus||'off'),
        smartDepth:v.smartDepth!==false,syncLayers:v.syncLayers===true,
        protection:depthMap.length?rows(v.protection,depthMap[0].length,depthMap.length,true,true):[],
        softness:number(v.softness,0,10,p.softness||0),layer:choice(v.layer,['auto','near','middle','far'],'auto'),
        depthMap,edits:depthMap.length?rows(v.edits,depthMap[0].length,depthMap.length,true):[],
        estimate:choice(v.estimate,['local','simple','manual'],'simple')
    };
}
export function depthRows(s){
    if(!s.edits.length)return s.depthMap;
    return s.depthMap.map((row,y)=>Array.from(row,(c,x)=>s.edits[y][x]==='.'?c:s.edits[y][x]).join(''));
}
// Suppress isolated depth mistakes without averaging across strong edges.
// A thin feature supported on opposite sides is kept, as are painted values.
export function refinedDepth(s,data){
    const w=data[0].length,h=data.length,raw=new Uint8Array(w*h);
    for(let i=0;i<raw.length;i++)raw[i]=DEPTH_CODES.indexOf(data[Math.floor(i/w)][i%w]);
    if(!s.smartDepth)return raw;
    const out=raw.slice(),directions=[1,w,w-1,w+1];
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
        if(s.edits.length&&s.edits[y][x]!=='.')continue;
        const i=y*w+x,n=raw[i];
        let total=2*n,count=2,support=false,neighbors=0;
        for(const d of directions){
            const a=raw[i-d],b=raw[i+d],da=Math.abs(n-a),db=Math.abs(n-b);
            neighbors+=a+b;
            if(da<9&&db<9)support=true;
            if(da<12){total+=a;count++;}
            if(db<12){total+=b;count++;}
        }
        out[i]=Math.round(!support&&count<=3?neighbors/8:total/count);
    }
    return out;
}

// Every connected brush region gets a single depth. Blend a narrow margin
// outside it so that a face stays rigid even as the surroundings bend.
function protectRegions(depth,mask,w,h,feather){
    if(!mask.length)return;
    const marked=new Uint8Array(depth.length),queue=new Int32Array(depth.length);
    for(let i=0;i<depth.length;i++)marked[i]=mask[Math.floor(i/w)][i%w]==='1'?1:0;
    function visit(i){
        if(marked[i]===1){marked[i]=2;queue[tail++]=i;}
    }
    let tail=0;
    for(let i=0;i<depth.length;i++){
        if(!marked[i]||marked[i]===2)continue;
        tail=0;visit(i);
        let sum=0;
        for(let j=0;j<tail;j++){
            const at=queue[j];
            sum+=depth[at];
            if(at%w)visit(at-1);
            if(at%w<w-1)visit(at+1);
            if(at>=w)visit(at-w);
            if(at<depth.length-w)visit(at+w);
        }
        for(let j=0;j<tail;j++)depth[queue[j]]=sum/tail;
    }
    if(!feather)return;
    const margin=Math.max(2,Math.round(Math.min(w,h)*.05));
    const target=depth.slice();
    for(let step=1;step<=margin;step++){
        for(let i=0;i<depth.length;i++){
            if(marked[i])continue;
            const next=step+1;
            const from=i%w&&marked[i-1]===next?i-1:i%w<w-1&&marked[i+1]===next?i+1:
                marked[i-w]===next?i-w:marked[i+w]===next?i+w:-1;
            if(from<0)continue;
            marked[i]=next+1;target[i]=target[from];
            depth[i]+=(target[i]-depth[i])*(1-step/(margin+1));
        }
    }
}

export function simpleDepth(w=96,h=64){
    return Array.from({length:h},(_,y)=>Array.from({length:w},(_,x)=>{
        const u=(x+.5)/w-.5,v=(y+.5)/h;
        return DEPTH_CODES[Math.round(63*clamp(.84*v+.34*Math.exp(-18*(u*u+(v-.57)**2)),0,1))];
    }).join(''));
}
export function depthAngle(s){
    return ({left:180,right:0,up:-90,down:90,'up-right':-45,'down-right':45,'up-left':-135,'down-left':135,custom:s.angle})[s.direction]??0;
}
function plane(n){return n<21?0:n<42?1:2;}
function surface(doc,w,h){
    const c=doc.createElement('canvas');c.width=w;c.height=h;return c;
}
// Interpolate motion through depth boundaries when pixels are available.
// A single inverse sample avoids splitting fine details (hair, grass, fences)
// across multiple exposed planes. File-based players may prohibit readback.
function prepareWarp(ctx,canvas,doc,values,mw,mh,s,focus){
    const w=canvas.width,h=canvas.height;
    if(!ctx.getImageData||!ctx.putImageData)return null;
    let source;
    try{source=ctx.getImageData(0,0,w,h);}
    catch{return null;}
    const depth=Float32Array.from(values,n=>clamp((n-8)/46,0,1));
    const tmp=new Float32Array(depth.length);
    // Separable box passes soften the displacement field, not the image.
    function smooth(src,dst,across,lines,stride,step,r){
        for(let j=0;j<lines;j++){
            const start=j*step;
            let sum=src[start]*r;
            for(let i=0;i<=r;i++)sum+=src[start+Math.min(i,across-1)*stride];
            for(let i=0;i<across;i++){
                dst[start+i*stride]=sum/(2*r+1);
                sum+=src[start+Math.min(across-1,i+r+1)*stride]-src[start+Math.max(0,i-r)*stride];
            }
        }
    }
    for(let i=0;i<3;i++){
        smooth(depth,tmp,mw,mh,1,mw,Math.max(1,Math.round(mw*.032)));
        smooth(tmp,depth,mh,mw,mw,1,Math.max(1,Math.round(mh*.032)));
    }
    protectRegions(depth,s.protection,mw,mh,true);
    const anchor=depth[Math.round((mh-1)*s.focusY)*mw+Math.round((mw-1)*s.focusX)];
    let soft=null;
    if(s.softness&&(focus||s.travelFocus!=='off')){
        const c=surface(doc,w,h),g=c.getContext('2d');
        g.filter='blur('+Math.min(10,s.softness*w/800)+'px)';g.drawImage(canvas,0,0);
        const blurred=g.getImageData(0,0,w,h).data;
        if(s.travelFocus!=='off'){
            for(let i=3;i<blurred.length;i+=4)blurred[i]=source.data[i];
            soft=new Uint32Array(blurred.buffer);
        }else for(let y=0;y<h;y++)for(let x=0;x<w;x++){
            const i=y*w+x,k=Math.floor(y*mh/h)*mw+Math.floor(x*mw/w);
            const a=clamp((s.focused?anchor:1)-depth[k],0,1);
            for(let ch=4*i;ch<4*i+3;ch++)source.data[ch]+=(blurred[ch]-source.data[ch])*a;
        }
        c.width=c.height=1;
    }
    if(s.horizonLock){
        // Anchor the entire far range at its original screen coordinates.
        for(let i=0;i<depth.length;i++)depth[i]=clamp((depth[i]-.28)/.72,0,1);
    }
    const frame=ctx.createImageData(w,h);
    return {source:new Uint32Array(source.data.buffer),frame,output:new Uint32Array(frame.data.buffer),
        depth,mw,mh,anchor,soft,line:new Float32Array(mw),layers:[]};
}

// Interpolate two packed colour channels at a time (8-bit fixed point).
function mix(a,b,t){
    const m=0x00ff00ff,k=256-t;
    return ((((a&m)*k+(b&m)*t)>>>8)&m)|((((a>>>8)&m)*k+((b>>>8)&m)*t)&0xff00ff00);
}
function warp(ctx,w,h,cache,pose){
    const {depth,mw,mh,source,soft,frame,output,line}=cache;
    const far=1/(1+pose.far),near=1/(1+pose.near);
    const fx=-pose.farX*w*far,fy=-pose.farY*h*far;
    const nx=-pose.nearX*w*near,ny=-pose.nearY*h*near;
    const dx=nx-fx,dy=ny-fy,ds=near-far;
    const stepX=mw/w*(near+far)*.5,originX=mw/w*(fx+nx)*.5-.5;
    for(let j=0;j<h;j++){
        const y0=fy+(j+.5)*far-.5,yd=dy+(j+.5)*ds;
        const gy=clamp((y0+.5+.5*yd)*mh/h-.5,0,mh-1),row=gy|0;
        const a=row*mw,b=Math.min(mh-1,row+1)*mw;
        for(let k=0;k<mw;k++)line[k]=depth[a+k]+(depth[b+k]-depth[a+k])*(gy-row);
        for(let i=0;i<w;i++){
            const gx=clamp(originX+(i+.5)*stepX,0,mw-1),col=gx|0;
            const d=line[col]+(line[Math.min(mw-1,col+1)]-line[col])*(gx-col);
            const u=clamp(fx+(i+.5)*far-.5+(dx+(i+.5)*ds)*d,0,w-1);
            const v=clamp(y0+yd*d,0,h-1);
            const ix=u|0,iy=v|0,id=iy*w+ix,right=ix<w-1?1:0,down=iy<h-1?w:0;
            const t=((u-ix)*256)|0;
            const color=mix(mix(source[id],source[id+right],t),
                mix(source[id+down],source[id+down+right],t),((v-iy)*256)|0);
            output[j*w+i]=soft?mix(color,soft[id],(256*Math.abs(d-pose.focus))|0):color;
        }
    }
    ctx.putImageData(frame,0,0);
}

// Build feathered planes once, using only canvas compositing. This also works
// for file images where the browser prohibits pixel readback.
function build(doc,canvas,ctx,image,s){
    const w=canvas.width,h=canvas.height;
    function layer(c,index){
        if(!s.softness||s.travelFocus==='off')return {index,c};
        // Downsample the blurred copy. This bounds file-player memory and
        // keeps all filtering out of the frame loop.
        const soft=surface(doc,Math.ceil(w/3),Math.ceil(h/3)),g=soft.getContext('2d');
        g.filter='blur('+Math.min(10,s.softness*w/800)/3+'px)';
        g.drawImage(c,0,0,soft.width,soft.height);
        return {index,c,soft};
    }
    const layers=[],map=depthRows(s),data=map.length?map:simpleDepth();
    const mw=data[0].length,mh=data.length;
    const focus=s.focused?plane(DEPTH_CODES.indexOf(data[Math.round((mh-1)*s.focusY)][Math.round((mw-1)*s.focusX)])):2;
    ctx.save();ctx.clearRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);ctx.restore();
    if(s.layer!=='auto'){
        const c=surface(doc,w,h);
        c.getContext('2d').drawImage(canvas,0,0);
        return {layers:[layer(c,['far','middle','near'].indexOf(s.layer))],focus};
    }
    const values=refinedDepth(s,data);
    protectRegions(values,s.protection,mw,mh,false);
    const field=prepareWarp(ctx,canvas,doc,values,mw,mh,s,focus);
    if(field)return field;
    const mask=surface(doc,mw,mh),g=mask.getContext('2d'),pixels=g.createImageData(mw,mh);
    function apply(target,low,high){
        for(let i=0;i<values.length;i++){
            const n=values[i];
            pixels.data[i*4+3]=255*clamp(Math.min(n-low,high-n)/4,0,1);
        }
        g.putImageData(pixels,0,0);
        target.globalCompositeOperation='destination-in';target.drawImage(mask,0,0,w,h);
        target.globalCompositeOperation='source-over';
    }
    const first=plane(Math.min(...values)),last=plane(Math.max(...values));
    for(let index=first;index<=last;index++){
        if(!values.some(n=>plane(n)===index))continue;
        const c=surface(doc,w,h),t=c.getContext('2d');
        t.drawImage(canvas,0,0);
        if(index<last){
            apply(t,index===first?-5:index*21-2,(index+1)*21+1);
            // Extend hidden edges behind nearer objects, so movement doesn't
            // reveal a second copy of the subject or transparent seams.
            t.globalCompositeOperation='destination-over';
            for(let d=1;d<=Math.max(w,h);d*=2){
                t.drawImage(c,-d,0);t.drawImage(c,d,0);
                t.drawImage(c,0,-d);t.drawImage(c,0,d);
            }
            t.drawImage(canvas,0,0);t.globalCompositeOperation='source-over';
        }
        if(s.travelFocus==='off'&&s.softness&&index<focus){
            t.filter='blur('+Math.min(10,s.softness*(focus-index)*.5*w/800)+'px)';
            t.drawImage(c,0,0);t.filter='none';
        }
        if(index>first)apply(t,index*21-3,70);
        else if(index<last){
            t.globalCompositeOperation='destination-in';t.drawImage(canvas,0,0);
        }
        layers.push(layer(c,index));
    }
    mask.width=mask.height=1;
    return {layers,focus};
}

export function depthProgress(s,seconds){
    const t=Math.max(0,seconds)/s.duration;
    const p=s.continuous?1-Math.abs(1-t%2):Math.min(1,t);
    const smooth=(1-Math.cos(Math.PI*p))/2;
    return s.reverse?1-smooth:smooth;
}
// Camera offsets are fractions of the image, shared with synchronized layers.
// Use the same progress for motion, focus and reversal, including a return trip.
export function depthCamera(s,p,anchor=1,calm=false,out={}){
    const amount=calm?0:s.strength/100;
    const axial=s.direction==='forward'||s.direction==='backward',fly=s.preset==='fly';
    const angle=depthAngle(s)*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
    const float=s.preset==='float'?Math.sin(2*Math.PI*p)*.018*amount:0;
    const orbit=s.path==='orbit',arc=s.path==='arc';
    const along=orbit?-Math.cos(Math.PI*p)*.055:axial?0:(p-.5)*.12;
    const across=orbit ? .04*Math.sin(Math.PI*p) : arc ? -.046*Math.sin(Math.PI*p) : 0;
    const x=(cos*along-sin*across)*amount+float;
    const y=(sin*along+cos*across)*amount*(7/6)+float*.45;
    const crop=axial&&!orbit&&!arc&&s.preset!=='float'?0:amount*(s.preset==='float' ? .18 : .145);
    const zoom=(axial?(s.direction==='backward'?1-p:p):fly?p*.45:0)*amount*(fly ? .5 : .26);
    const pivot=s.focused&&!s.horizonLock ? .18+.82*anchor : 0;
    out.focus=s.travelFocus==='off'?-1:s.travelFocus==='near-far'?1-p:p;
    out.far=crop+(s.horizonLock?0:.25*zoom);
    out.near=crop+zoom;
    out.farX=s.horizonLock?-crop/2:clamp(x*(.18-pivot)-crop/2-.25*zoom*s.focusX,-out.far,0);
    out.farY=s.horizonLock?-crop/2:clamp(y*(.18-pivot)-crop/2-.25*zoom*s.focusY,-out.far,0);
    out.nearX=clamp(x*(1-pivot)-crop/2-zoom*s.focusX,-out.near,0);
    out.nearY=clamp(y*(1-pivot)-crop/2-zoom*s.focusY,-out.near,0);
    return out;
}

function paint(ctx,w,h,cache,s,time,calm,pose){
    const p=calm?0:depthProgress(s,time);
    depthCamera(s,p,cache.anchor??cache.focus/2,calm,pose);
    if(cache.depth){
        warp(ctx,w,h,cache,pose);
        return;
    }
    ctx.save();ctx.clearRect(0,0,w,h);
    for(let i=0;i<cache.layers.length;i++){
        const layer=cache.layers[i],d=layer.index/2;
        const scale=1+pose.far+(pose.near-pose.far)*d;
        const dx=(pose.farX+(pose.nearX-pose.farX)*d)*w;
        const dy=(pose.farY+(pose.nearY-pose.farY)*d)*h;
        ctx.drawImage(layer.c,dx,dy,w*scale,h*scale);
        if(layer.soft){
            ctx.globalAlpha=Math.abs(d-pose.focus);
            ctx.drawImage(layer.soft,dx,dy,w*scale,h*scale);
            ctx.globalAlpha=1;
        }
    }
    ctx.restore();
}

export function mount(canvas,ctx,config={}){
    const doc=canvas.ownerDocument||document,preview=config.depthPreview===true;
    const clock=preview?null:config.playbackClock;
    const calm=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const src=config.imgSrc||config.layerImageSrc;
    const {image,isPreloaded}=createEffectImage(config,src);
    const pose={};
    let s=depthSettings(config),cache=null,disposed=false,playing=false;
    let frame=null,timer=null,time=0,last=-Infinity,epoch=0,hiddenAt=null;
    function release(){
        if(cache)for(const layer of cache.layers){
            layer.c.width=layer.c.height=1;
            if(layer.soft)layer.soft.width=layer.soft.height=1;
        }
        cache=null;
    }
    function draw(t){
        if(disposed||!cache)return;
        time=Math.max(0,t);
        paint(ctx,canvas.width,canvas.height,cache,s,time,calm,pose);
        if(typeof config.onDepthMotion==='function'){
            const dx=(pose.nearX+pose.near/2)*100,dy=(pose.nearY+pose.near/2)*100;
            config.onDepthMotion(s.syncLayers&&!calm?'translate('+dx+'%,'+dy+'%) scale('+(1+pose.near)+')':'');
        }
        config.onDepthTime?.(time,playing);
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
        const end=s.continuous?(preview?2*s.duration:clock?.getDuration?.(true)||Infinity):s.duration;
        if(t>=end)playing=false;
        draw(Math.min(t,end));schedule();
    }
    function pause(){
        cancel();playing=false;
        if(!disposed)config.onDepthTime?.(time,false);
    }
    function play(offset=0){
        if(!cache||disposed)return;
        cancel();last=-Infinity;
        const delay=preview||clock?0:number(config.playbackStartDelayMs,0,60000,0);
        playing=!calm&&(s.strength>0||s.travelFocus!=='off'&&s.softness>0);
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
        const size=depthSize(image.naturalWidth||image.width,image.naturalHeight||image.height);
        canvas.width=size.width;canvas.height=size.height;
        cache=build(doc,canvas,ctx,image,s);
        config.onResize?.(canvas);
        if(preview)draw(0);else play();
        config.onTransparentFrame?.();config.onReady?.(image);
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;playing=false;cancel();release();
        if(typeof config.onDepthMotion==='function')config.onDepthMotion('');
        doc.removeEventListener('visibilitychange',visibility);
        if(image&&!isPreloaded)image.onload=image.onerror=null;
    }
    cleanup.play=play;cleanup.pause=pause;
    cleanup.seek=t=>{pause();draw(t);};
    cleanup.update=next=>{
        if(disposed)return;
        const n=depthSettings(next);
        const rebuild=(n.depthMap!==s.depthMap&&(n.depthMap.length||s.depthMap.length))||
            (n.edits!==s.edits&&(n.edits.length||s.edits.length))||n.layer!==s.layer||
            (n.protection!==s.protection&&(n.protection.length||s.protection.length))||
            n.horizonLock!==s.horizonLock||n.smartDepth!==s.smartDepth||n.travelFocus!==s.travelFocus||
            n.softness!==s.softness||n.focusX!==s.focusX||n.focusY!==s.focusY||n.focused!==s.focused;
        s=n;
        if(cache&&rebuild){release();cache=build(doc,canvas,ctx,image,s);}
        draw(time);
    };
    cleanup.getDiagnostics=()=>({playing,frameScheduled:frame!==null,timerScheduled:timer!==null,
        pixels:cache?(cache.depth?(cache.soft?4:3)*canvas.width*canvas.height:
            cache.layers.reduce((sum,l)=>sum+canvas.width*canvas.height+(l.soft?l.soft.width*l.soft.height:0),canvas.width*canvas.height)):0});
    doc.addEventListener('visibilitychange',visibility);
    if(isPreloaded)ready();
    else if(image&&src){
        image.onload=ready;image.onerror=()=>{if(!disposed)config.onError?.();};image.src=src;
    }else config.onError?.();
    return cleanup;
}
