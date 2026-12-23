import { createEffectImage, createAudioRhythm, normalizeAudioRhythm } from './effect-media.js';

export const PUPPET_MOVES = {
    wave:{label:'Wave',angle:26,dx:.115,dy:0,cycle:1.25},
    nod:{label:'Nod',angle:12,dx:0,dy:.065,cycle:1.6},
    breathe:{label:'Breathe',angle:0,dx:0,dy:-.022,cycle:3.6},
    bounce:{label:'Bounce',angle:0,dx:0,dy:-.105,cycle:1.1},
    flap:{label:'Flap',angle:-32,dx:0,dy:-.135,cycle:.85},
    wag:{label:'Wag',angle:-23,dx:-.12,dy:.045,cycle:.75}
};
const limit=(n,lo,hi,other=0)=>Number.isFinite(n)?Math.min(hi,Math.max(lo,n)):other;
const smooth=t=>t*t*(3-2*t);
const grid=80;
export function puppetSettings(input={}){
    const preset=Object.hasOwn(PUPPET_MOVES,input.preset)?input.preset:'wave';
    const move=PUPPET_MOVES[preset];
    const raw=Array.isArray(input.pins)?input.pins.slice(0,12):[
        {x:.48,y:.57,fixed:true},{x:.59,y:.32,joint:0}
    ];
    const pins=raw.map((p,i)=>{
        const point={x:limit(p?.x,0,1,.5),y:limit(p?.y,0,1,.5),fixed:p?.fixed===true};
        if(!point.fixed){
            const j=p?.joint;
            point.joint=Number.isInteger(j)&&j>=0&&j!==i&&raw[j]?.fixed===true?j:-1;
            point.radius=limit(p?.radius,8,100,48);
            point.move=Object.hasOwn(PUPPET_MOVES,p?.move)?p.move:Array.isArray(input.poses)?'custom':preset;
        }
        return point;
    });
    const keys=Array.isArray(input.poses)&&input.poses.length>1?input.poses.slice(0,32):null;
    const poses=(keys||[[],[]]).map((row,k)=>pins.map((p,i)=>{
        if(p.fixed)return null;
        if(!keys&&k)return p.joint>=0&&move.angle?{x:0,y:0,a:move.angle}:{x:move.dx,y:move.dy,a:0};
        const value=row?.[i];
        return {x:limit(value?.x,-2,2),y:limit(value?.y,-2,2),a:limit(value?.a,-180,180)};
    }));
    const mask=Array.isArray(input.mask)&&input.mask.length===grid+1&&
        input.mask.every(row=>typeof row==='string'&&/^[01]{81}$/.test(row))?input.mask.slice():[];
    const rhythm=input.syncAudio?normalizeAudioRhythm(input.rhythm):null;
    const mode=['once','repeat','pingpong'].includes(input.mode)?input.mode:'pingpong';
    // Optional fields stay absent when loading an earlier effect.
    const extra={};
    if(input.seamless===true)extra.seamless=true;
    if(Array.isArray(input.protect)&&input.protect.length===grid+1&&
        input.protect.every(row=>typeof row==='string'&&/^[01]{81}$/.test(row))&&
        input.protect.some(row=>row.includes('1')))extra.protect=input.protect.slice();
    if(Array.isArray(input.timing)){
        const timing=poses.map((_,k)=>({hold:limit(input.timing[k]?.hold,0,120),
            speed:limit(input.timing[k]?.speed,.25,4,1)}));
        if(timing.some(t=>t.hold||t.speed!==1))extra.timing=timing;
    }
    let count=pins.length;
    pins.forEach((p,i)=>{
        if(p.fixed)return;
        const item=raw[i],j=item?.mirror;
        // A follower only references an earlier independent moving pin.
        if(Number.isInteger(j)&&j>=0&&j<i&&!pins[j].fixed&&pins[j].mirror===undefined)p.mirror=j;
        const delay=limit(item?.delay,0,3600),rate=limit(item?.rate,.25,4,1);
        if(delay)p.delay=delay;
        if(rate!==1)p.rate=rate;
        if(p.joint>=0&&count<12&&Number.isFinite(item?.bend?.x)&&Number.isFinite(item.bend.y)){
            p.bend={x:limit(item.bend.x,0,1),y:limit(item.bend.y,0,1)};
            if(item.flip===true)p.flip=true;
            count++;
        }
    });
    return {...extra,preset,pins,poses,mask,mode,untilEnd:mode!=='once'&&input.untilEnd!==false,
        cycle:limit(input.cycle,.25,120,move.cycle),duration:limit(input.duration,.25,86400,6),
        startDelay:limit(input.startDelay,0,86400),strength:limit(input.strength,0,150,100),
        ease:limit(input.ease,0,100,65),flex:limit(input.flex,0,100,35),follow:limit(input.follow,0,100,18),
        syncAudio:!!rhythm,audioTrack:Math.trunc(limit(input.audioTrack,-100,100)),
        responseMode:input.responseMode==='music'?'music':'speech',audioLoop:input.audioLoop===true,
        ...(rhythm?{rhythm}:{})};
}
export function puppetSize(width,height,dense=false){
    const w=limit(width,1,1e8,1),h=limit(height,1,1e8,1);
    const scale=Math.min(1,Math.sqrt((dense?285000:505000)/(w*h)),4096/Math.max(w,h));
    return {width:Math.max(1,Math.floor(w*scale)),height:Math.max(1,Math.floor(h*scale))};
}
export function puppetProgress(s,time){
    const t=limit(time-s.startDelay,0,s.untilEnd?Infinity:s.duration);
    if(s.mode==='once')return t/s.duration;
    const u=(t/s.cycle)%1;
    return s.mode==='pingpong'?1-Math.abs(2*u-1):u;
}
// Holds are in seconds. The time left in the pass is shared between
// outgoing movements according to their relative speeds.
export function puppetTimeline(s){
    const closing=s.mode==='repeat'&&s.seamless;
    if(!s.timing&&!closing)return null;
    const n=s.poses.length,span=s.mode==='once'?s.duration:s.cycle/(s.mode==='pingpong'?2:1);
    const legs=closing?n:n-1,stops=[];
    let holds=0,weight=0;
    for(let i=0;i<n;i++){
        const t=s.timing?.[i];
        holds+=t?.hold||0;
        if(i<legs)weight+=1/(t?.speed||1);
    }
    const scale=holds?Math.min(1,.9*span/holds):1;
    const unit=(span-holds*scale)/weight;
    let time=0;
    for(let i=0;i<n;i++){
        const t=s.timing?.[i];
        time+=(t?.hold||0)*scale;
        const leave=time/span;
        if(i<legs)time+=unit/(t?.speed||1);
        stops.push({leave,end:time/span});
    }
    return stops;
}
export function puppetLength(s){
    if(s.mode!=='once')return s.duration;
    let t=s.duration;
    for(const p of s.pins)if(!p.fixed){
        const src=s.pins[p.mirror]||p;
        t=Math.max(t,(src.delay||0)+s.duration/(src.rate||1));
    }
    return t;
}
function phase(s,plan,p,at,progress){
    if(Number.isFinite(at)&&(p.rate||p.delay)){
        const elapsed=Math.max(0,at-s.startDelay-(p.delay||0))*(p.rate||1);
        if(s.mode==='once')progress=Math.min(1,elapsed/s.duration);
        else{
            const v=elapsed/s.cycle%1;
            progress=s.mode==='pingpong'?1-Math.abs(2*v-1):v;
        }
    }
    if(!plan||!Number.isFinite(at))return progress;
    for(let k=0;k<plan.length;k++){
        const {leave,end}=plan[k];
        if(progress<=leave)return k/(plan.length-1);
        if(progress<end)return (k+(progress-leave)/(end-leave))/(plan.length-1);
    }
    return 1;
}

// Solve the intersection of two circles in picture pixels, clamping the
// hand to the feasible annulus. The rest pose selects the bend direction.
function solveLimb(p,root,target,w,h){
    const rx=root.x*w,ry=root.y*h;
    const ax=p.bend.x*w-rx,ay=p.bend.y*h-ry;
    const bx=p.x*w-rx,by=p.y*h-ry;
    const upper=Math.hypot(ax,ay),lower=Math.hypot(bx-ax,by-ay);
    const elbow=target.bend??={};
    const dx=target.x*w-rx,dy=target.y*h-ry,len=Math.hypot(dx,dy);
    const span=Math.hypot(bx,by);
    const ux=len>1e-7?dx/len:span?bx/span:1,uy=len>1e-7?dy/len:span?by/span:0;
    const reach=Math.min(upper+lower,Math.max(Math.abs(upper-lower),len));
    const along=reach?(upper*upper-lower*lower+reach*reach)/(2*reach):0;
    const side=(bx*ay-by*ax<0?-1:1)*(p.flip?-1:1);
    const height=side*Math.sqrt(Math.max(0,upper*upper-along*along));
    const ex=ux*along-uy*height,ey=uy*along+ux*height;
    target.x=(rx+ux*reach)/w;target.y=(ry+uy*reach)/h;
    elbow.x=(rx+ex)/w;elbow.y=(ry+ey)/h;
    const top=Math.atan2(ey,ex)-Math.atan2(ay,ax);
    const bottom=Math.atan2(uy*reach-ey,ux*reach-ex)-Math.atan2(by-ay,bx-ax);
    elbow.c=Math.cos(top)-1;elbow.b=Math.sin(top);
    target.c=Math.cos(bottom)-1;target.b=Math.sin(bottom);
}
export function puppetSample(s,i,progress,w,h,out={},gain=1,at,plan){
    const p=s.pins[i],index=p.mirror??i;
    if(p.fixed)return p;
    const u=phase(s,plan,s.pins[index],at,progress);
    const key=puppetKey(s,index,u,out.key??={});
    if(p.mirror!==undefined){key.x=-key.x;key.a=-key.a;}
    puppetTarget(s,i,key,w,h,out,gain);
    if(p.bend)solveLimb(p,s.pins[p.joint],out,w,h);
    return out;
}

// Restore protected destination pixels as well as locking mesh vertices.
// This stops a neighboring triangle from painting across a protected face.
function protectedSpans(rows,w,h){
    if(!rows)return null;
    const spans=[];
    for(let j=0;j<=grid;j++){
        const top=Math.max(0,Math.round((j-.5)*h/grid)),bottom=Math.min(h,Math.round((j+.5)*h/grid));
        for(let i=0;i<=grid;){
            if(rows[j][i]!=='1'){i++;continue;}
            const left=Math.max(0,Math.round((i-.5)*w/grid));
            while(rows[j][i]==='1')i++;
            const right=Math.min(w,Math.round((i-.5)*w/grid));
            if(right>left&&bottom>top)spans.push({top,bottom,left,right});
        }
    }
    return spans;
}

// The rotation is in picture pixels, so joints keep their length on wide slides.
export function puppetTarget(s,i,key,w,h,out={},gain=1){
    const p=s.pins[i],pivot=s.pins[p.joint]||p;
    const angle=(key?.a||0)*Math.PI/180*gain;
    const c=Math.cos(angle)-1,b=Math.sin(angle);
    const x=(p.x-pivot.x)*w,y=(p.y-pivot.y)*h;
    out.x=p.x+(c*x-b*y)/w+(key?.x||0)*gain;
    out.y=p.y+(b*x+c*y)/h+(key?.y||0)*gain;
    out.c=c;out.b=b;
    return out;
}
export function puppetKey(s,i,progress,out={}){
    const last=s.poses.length-1,closing=progress>1&&s.seamless&&s.mode==='repeat';
    const u=limit(progress,0,1)*last;
    const n=closing?last:Math.min(last-1,Math.floor(u)),v=closing?limit((progress-1)*last,0,1):u-n;
    const a=s.poses[n][i],b=s.poses[closing?0:n+1][i];
    const join=s.seamless&&s.mode==='repeat'&&(closing||n===0||n===last-1);
    const f=join?smooth(v):v+(smooth(v)-v)*s.ease/100;
    out.x=a.x+(b.x-a.x)*f;out.y=a.y+(b.y-a.y)*f;out.a=a.a+(b.a-a.a)*f;
    return out;
}

// Precompute influence on a regular triangular mesh. The nearest fixed pin
// protects the picture, while the chosen pivot can rotate a whole limb.
function puppetRig(s,w,h){
    const stride=grid+1,count=stride*stride;
    const x=new Float32Array(count),y=new Float32Array(count);
    const moving=[];
    for(const [i,p] of s.pins.entries())if(!p.fixed){
        const hand={i,weights:new Float32Array(count),target:{},tail:{},px:p.x*w,py:p.y*h,
            radius:p.radius*.01*Math.min(w,h)};
        moving.push(hand);
        if(p.bend)moving.push({i,hand,weights:new Float32Array(count),px:p.bend.x*w,py:p.bend.y*h,
            radius:hand.radius*.75});
    }
    const mask=s.mask;
    const short=Math.min(w,h);
    for(let j=0;j<count;j++){
        const u=j%stride,v=Math.floor(j/stride);
        const X=x[j]=u*w/grid,Y=y[j]=v*h/grid;
        if(!u||!v||u===grid||v===grid)continue;
        if(s.protect?.[v][u]==='1')continue;
        let coverage=1;
        if(mask.length){
            let total=0;
            for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)total+=+mask[v+b][u+a];
            coverage=total/9;
            if(!coverage)continue;
        }
        const edge=smooth(Math.min(1,Math.min(X,Y,w-X,h-Y)/(.09*short)));
        let fixed=Infinity;
        for(const p of s.pins)if(p.fixed)fixed=Math.min(fixed,Math.hypot(X-p.x*w,Y-p.y*h));
        let sum=0,peak=0;
        for(const m of moving){
            const d=Math.hypot(X-m.px,Y-m.py);
            if(d>=m.radius)continue;
            const r=d/m.radius;
            const fade=1-smooth(Math.max(0,(r-.12)/.88));
            const lock=fixed===Infinity?1:smooth(fixed*fixed/(fixed*fixed+d*d*.48+.0001));
            const influence=fade*lock;
            const weight=influence/(1+d*d*.002);
            m.weights[j]=weight;sum+=weight;peak=Math.max(peak,influence);
        }
        if(sum)for(const m of moving)m.weights[j]*=coverage*edge*peak/sum;
    }
    return {moving,x,y,X:x.slice(),Y:y.slice(),w,h,protected:protectedSpans(s.protect,w,h)};
}
function deform(rig,s,progress,trail,gain,at,trailAt,plan){
    const {moving,x,y,X,Y,w,h}=rig;
    X.set(x);Y.set(y);
    for(const m of moving){
        const {i,weights,px,py,hand}=m;
        const t=hand?hand.target.bend:puppetSample(s,i,progress,w,h,m.target,gain,at,plan);
        const tail=hand?hand.tail.bend:puppetSample(s,i,trail,w,h,m.tail,gain,trailAt,plan);
        const dx=t.x*w-px,dy=t.y*h-py;
        const lagX=(tail.x-t.x)*w,lagY=(tail.y-t.y)*h;
        const bend=1-s.flex*.01;
        for(let j=0;j<x.length;j++){
            const q=weights[j];if(!q)continue;
            const vx=x[j]-px,vy=y[j]-py;
            const follow=s.follow*.01*(1-q);
            X[j]+=q*(dx+bend*(t.c*vx-t.b*vy)+follow*lagX);
            Y[j]+=q*(dy+bend*(t.b*vx+t.c*vy)+follow*lagY);
        }
    }
    // Cap extreme imported poses and keep folded cells inside the picture.
    for(let j=0;j<x.length;j++){
        X[j]=Math.max(0,Math.min(w,X[j]));Y[j]=Math.max(0,Math.min(h,Y[j]));
    }
}

// Scan the displaced triangles into one reusable output buffer. Sampling the
// immutable source avoids seams from antialiased Canvas clip boundaries.
function puppetRaster(ctx,canvas){
    const w=canvas.width,h=canvas.height;
    let source,frame;
    try{
        source=ctx.getImageData(0,0,w,h);
        frame=ctx.createImageData(w,h);
    }catch{return null;}
    const src=source.data,dst=frame.data;
    const rgba=new Uint32Array(src.buffer),output=new Uint32Array(dst.buffer);
    // Opaque pixels can interpolate two channels in parallel. Keep the alpha-
    // weighted path for the soft contours of transparent illustrations.
    const packed=new Uint8Array(new Uint32Array([1]).buffer)[0]===1;
    let remaining;
    function triangle(r,i,j,k){
        if(remaining<=0)return;
        const {x,y,X,Y}=r;
        let swap;
        if(Y[i]>Y[j]){swap=i;i=j;j=swap;}
        if(Y[j]>Y[k]){swap=j;j=k;k=swap;}
        if(Y[i]>Y[j]){swap=i;i=j;j=swap;}
        const x0=X[i],y0=Y[i],ax=X[j]-x0,ay=Y[j]-y0,bx=X[k]-x0,by=Y[k]-y0;
        const det=ax*by-bx*ay;
        if(Math.abs(det)<.00001)return;
        const du=((x[j]-x[i])*by-(x[k]-x[i])*ay)/det,dv=((y[j]-y[i])*by-(y[k]-y[i])*ay)/det;
        const eu=((x[k]-x[i])*ax-(x[j]-x[i])*bx)/det,ev=((y[k]-y[i])*ax-(y[j]-y[i])*bx)/det;
        const bottom=Math.min(h,Math.ceil(Y[k]-.5));
        for(let line=Math.max(0,Math.ceil(y0-.5));line<bottom;line++){
            const dy=line+.5-y0;
            const l=x0+dy*bx/by,r=dy<ay?x0+dy*ax/ay:X[j]+(dy-ay)*(bx-ax)/(by-ay);
            const left=Math.max(0,Math.ceil(Math.min(l,r)-.5)),right=Math.min(w,Math.ceil(Math.max(l,r)-.5));
            remaining-=Math.max(0,right-left);
            if(remaining<0)return;
            let u=x[i]+(left+.5-x0)*du+dy*eu-.5,v=y[i]+(left+.5-x0)*dv+dy*ev-.5;
            for(let index=line*w+left,end=line*w+right;index<end;index++,u+=du,v+=dv){
                const U=Math.max(0,Math.min(w-1,u)),V=Math.max(0,Math.min(h-1,v));
                const a=U|0,b=V|0,p=b*w+a;
                if(a===w-1||b===h-1){output[index]=rgba[p];continue;}
                const f=U-a,g=V-b;
                const p0=rgba[p],p1=rgba[p+1],p2=rgba[p+w],p3=rgba[p+w+1];
                if(p0===p1&&p1===p2&&p2===p3){output[index]=p0;continue;}
                if(packed&&(p0&p1&p2&p3)>>>24===255){
                    const F=(256*f)|0,G=(256*g)|0,D=(F*G+128)>>8,C=G-D,B=F-D,A=256-G-B;
                    const rb=(p0&0xff00ff)*A+(p1&0xff00ff)*B+(p2&0xff00ff)*C+(p3&0xff00ff)*D;
                    const green=(p0&0xff00)*A+(p1&0xff00)*B+(p2&0xff00)*C+(p3&0xff00)*D;
                    output[index]=0xff000000|((rb+0x800080)>>>8&0xff00ff)|((green+0x8000)>>>8&0xff00);
                    continue;
                }
                const one=(1-g)*(1-f),two=(1-g)*f,three=g*(1-f),four=g*f;
                const z=p*4,n=z+w*4;
                const A=one*src[z+3],B=two*src[z+7],C=three*src[n+3],D=four*src[n+7];
                const alpha=A+B+C+D,offset=index*4;
                if(!alpha){output[index]=0;continue;}
                dst[offset+3]=alpha;
                for(let channel=0;channel<3;channel++)dst[offset+channel]=
                    (A*src[z+channel]+B*src[z+4+channel]+C*src[n+channel]+D*src[n+4+channel])/alpha;
            }
        }
    }
    return {source,paint(r){
        output.set(rgba);
        // Pathological overlapping triangles must not multiply raster work.
        remaining=w*h*4;
        const {x,y,X,Y}=r,stride=grid+1;
        for(let row=0;row<grid;row++)for(let col=0;col<grid;col++){
            const a=row*stride+col,b=a+1,c=a+stride,d=c+1;
            if(X[a]===x[a]&&X[b]===x[b]&&X[c]===x[c]&&X[d]===x[d]&&
                Y[a]===y[a]&&Y[b]===y[b]&&Y[c]===y[c]&&Y[d]===y[d])continue;
            triangle(r,a,b,c);triangle(r,c,b,d);
        }
        if(r.protected)for(const {left,right,top,bottom} of r.protected){
            for(let j=top;j<bottom;j++)for(let k=j*w+left,end=j*w+right;k<end;k++)output[k]=rgba[k];
        }
        ctx.putImageData(frame,0,0);
    }};
}

// Local files may be drawable but protected from pixel reads. In that case
// texture a coarser version of the same mesh with ordinary canvas transforms.
function puppetFallback(ctx,base,rig){
    const {x,y,X,Y}=rig;
    const step=4,stride=(grid+1)*step;
    function draw(a,b,c){
        const A=(X[b]-X[a])/(x[b]-x[a]),B=(Y[b]-Y[a])/(x[b]-x[a]);
        const C=(X[c]-X[a])/(y[c]-y[a]),D=(Y[c]-Y[a])/(y[c]-y[a]);
        ctx.save();ctx.beginPath();ctx.moveTo(X[a],Y[a]);ctx.lineTo(X[b],Y[b]);ctx.lineTo(X[c],Y[c]);
        ctx.closePath();ctx.clip();
        ctx.transform(A,B,C,D,X[a]-A*x[a]-C*y[a],Y[a]-B*x[a]-D*y[a]);
        ctx.drawImage(base,0,0);ctx.restore();
    }
    ctx.clearRect(0,0,base.width,base.height);
    for(let row=0;row<grid;row+=step)for(let col=0;col<grid;col+=step){
        const a=row*(grid+1)+col,b=a+step,c=a+stride,d=c+step;
        draw(a,b,c);draw(d,c,b);
    }
    if(rig.protected)for(const {left,right,top,bottom} of rig.protected){
        ctx.clearRect(left,top,right-left,bottom-top);
        ctx.drawImage(base,left,top,right-left,bottom-top,left,top,right-left,bottom-top);
    }
}

export function mount(canvas,ctx,config){
    const doc=canvas.ownerDocument||document,preview=config.puppetPreview===true;
    const clock=preview?null:config.playbackClock;
    const reduced=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    let s=puppetSettings(config),rig,raster,base,reader,request,disposed=false;
    let raf=null,timer=null,epoch=0,last=-Infinity,hidden=null,playing=false,time=0,previous='',rigKey='';
    let plan,independent=false,runLength;
    const level={},length=()=>preview?(config.previewLength?.()||s.duration+s.startDelay):
        s.untilEnd?Infinity:runLength+s.startDelay;
    function build(){
        plan=puppetTimeline(s);runLength=puppetLength(s);
        independent=s.pins.some(p=>p.rate||p.delay);
        const key=JSON.stringify([s.pins,s.mask,s.protect]);
        if(rigKey!==key){rig=puppetRig(s,canvas.width,canvas.height);rigKey=key;}
        previous='';
    }
    function draw(at,pose){
        if(!rig||disposed)return;
        time=at;
        const editing=Number.isFinite(pose),rest=editing&&pose<0;
        const progress=editing?Math.max(0,pose):puppetProgress(s,at);
        const trailAt=editing||!s.follow||(!s.untilEnd&&at>=runLength+s.startDelay)?at:Math.max(0,at-.09);
        const trail=editing?progress:puppetProgress(s,trailAt);
        let gain=rest||(!editing&&at<s.startDelay)?0:editing?1:s.strength*.01;
        if(!editing&&reader)gain*=reader.sample(at,level,s,0,s.audioLoop).level;
        config.onPuppetTime?.(at,playing);
        if(gain&&!editing&&(plan||independent)){
            // The timeline keeps advancing during holds and pin delays. Reuse
            // the frame while all effective pose positions and audio stay put.
            let changed=previous!==gain;
            for(const m of rig.moving){
                if(m.hand)continue;
                const p=s.pins[s.pins[m.i].mirror??m.i];
                const u=phase(s,plan,p,at,progress),v=phase(s,plan,p,trailAt,trail);
                if(m.u!==u||m.v!==v)changed=true;
                m.u=u;m.v=v;
            }
            if(!changed)return;
            previous=gain;
        }else{
            const stamp=gain?[progress,trail,gain,editing?'pose':'play'].join('/'):'rest';
            if(previous===stamp)return;
            previous=stamp;
        }
        if(!gain||!rig.moving.length){
            if(raster)ctx.putImageData(raster.source,0,0);
            else{ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(base,0,0);}
            return;
        }
        deform(rig,s,progress,trail,gain,editing?undefined:at,editing?undefined:trailAt,plan);
        if(raster)raster.paint(rig);else puppetFallback(ctx,base,rig);
    }
    function pause(){
        playing=false;
        if(raf!==null)cancelAnimationFrame(raf);
        if(timer!==null)clearTimeout(timer);
        timer=raf=null;
    }
    function schedule(){
        timer=null;
        if(playing&&!disposed&&!doc.hidden&&raf===null)raf=requestAnimationFrame(tick);
    }
    function tick(now){
        raf=null;
        if(!playing||disposed||doc.hidden)return;
        if(clock?.isRunning?.()===false){timer=setTimeout(schedule,90);return;}
        if(now-last<1000/30-.5){schedule();return;}
        const at=Math.max(0,clock?.getTime?clock.getTime(now,true):(now-epoch)/1000);
        if(at<s.startDelay){
            if(preview)config.onPuppetTime?.(at,true);
            timer=setTimeout(schedule,Math.min(90,(s.startDelay-at)*1000));return;
        }
        last=now;playing=at<length();draw(Math.min(at,length()));
        if(playing)schedule();
    }
    function play(offset=0){
        if(!rig||disposed)return;
        pause();last=-Infinity;
        epoch=performance.now()+(clock||preview?0:Number(config.playbackStartDelayMs)||0)-offset*1000;
        playing=!reduced&&(preview||!!(rig.moving.length&&s.strength));
        draw(offset,reduced?-1:undefined);
        if(playing)schedule();
    }
    function visibility(){
        if(doc.hidden){
            hidden=performance.now();
            const resume=playing;pause();playing=resume;
        }else{
            if(hidden!==null&&!clock)epoch+=performance.now()-hidden;
            hidden=null;schedule();
        }
    }
    function ready(image){
        if(disposed)return;
        if(!image){config.onError?.();config.onTransparentFrame?.();return;}
        // Cap dense rigs at mount time. Slider changes never resize a live canvas.
        const dense=s.pins.reduce((n,p)=>n+(p.fixed?0:p.bend?2:1),0)>5;
        const {width:w,height:h}=puppetSize(image.naturalWidth||image.width,image.naturalHeight||image.height,dense);
        canvas.width=w;canvas.height=h;ctx.drawImage(image,0,0,w,h);
        raster=puppetRaster(ctx,canvas);
        if(!raster){
            base=doc.createElement('canvas');base.width=w;base.height=h;
            base.getContext('2d').drawImage(canvas,0,0);
        }
        reader=createAudioRhythm(s.rhythm);build();config.onResize?.(canvas);
        if(preview)draw(0,-1);else play();
        config.onReady?.();config.onTransparentFrame?.();
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;pause();doc.removeEventListener('visibilitychange',visibility);
        if(request)request.onload=request.onerror=null;
        if(base)base.width=base.height=1;
        rig=base=raster=request=reader=null;
    }
    cleanup.play=play;cleanup.pause=pause;
    cleanup.source=()=>raster?.source;
    cleanup.seek=at=>{pause();draw(at);};
    cleanup.update=(input,pose=-1,sampleAt)=>{
        if(!rig||disposed)return;
        pause();
        if(input.rhythm!==lastMap){reader=createAudioRhythm(input.rhythm);lastMap=input.rhythm;}
        s=puppetSettings(input);build();
        if(Number.isFinite(sampleAt))draw(sampleAt);else draw(time,pose);
    };
    cleanup.inspect=()=>({pixels:rig?canvas.width*canvas.height*(raster?3:2):0,playing,scheduled:raf!==null||timer!==null});
    let lastMap=config.rhythm;
    doc.addEventListener('visibilitychange',visibility);
    const src=config.imgSrc||config.layerImageSrc;
    const {image,isPreloaded}=createEffectImage(config,src);
    if(!src||!image)ready(null);
    else if(isPreloaded)ready(image);
    else{
        request=image;image.decoding='async';
        const finish=value=>{image.onload=image.onerror=null;request=null;ready(value);};
        image.onload=()=>finish(image);image.onerror=()=>finish(null);image.src=src;
    }
    return cleanup;
}
