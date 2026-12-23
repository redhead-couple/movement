import { movementSound } from './movement-sound.js';

// Shared by the two-picture effect, the transition and both offline exporters.
export const SLIDE_STYLES=Object.freeze({
    push:'Classic Push',over:'Slide Over',away:'Slide Away',carousel:'Carousel',
    cards:'Card Stack',cube:'3D Cube',page:'Page Turn',book:'Book Mode',panorama:'Panorama'
});
export const SLIDE_DIRECTIONS=Object.freeze({
    left:[-1,0],right:[1,0],up:[0,-1],down:[0,1],
    'up-left':[-1,-1],'up-right':[1,-1],'down-left':[-1,1],'down-right':[1,1]
});
const clampSlide=(value,min,max,fallback)=>Number.isFinite(value)?Math.max(min,Math.min(value,max)):fallback;
export function slideSettings(input={},transition=false){
    const duration=clampSlide(input.duration,.1,transition?10:86400,transition?1.5:2);
    const hold=clampSlide(input.hold,0,duration*.8,Math.min(.6,duration*.25));
    const cfg={
        style:typeof input.style==='string'&&Object.hasOwn(SLIDE_STYLES,input.style)?input.style:'push',
        direction:typeof input.direction==='string'&&Object.hasOwn(SLIDE_DIRECTIONS,input.direction)?input.direction:'left',
        ease:['linear','smooth','in','out','bounce','settle'].includes(input.ease)?input.ease:'smooth',
        reverse:input.reverse===true,duration,hold,pauseHalf:input.pauseHalf===true,
        stopAt:clampSlide(input.stopAt,.05,.95,.5),
        depth:clampSlide(input.depth,0,100,55)
    };
    // Optional fields leave saved v1 effects and transitions unchanged.
    if(input.paper===1)cfg.paper=1;
    if(cfg.style==='panorama'){
        if(cfg.direction.includes('-'))cfg.direction='left';
        cfg.join=clampSlide(input.join,0,40,12);
    }
    if(cfg.style==='over'){
        const path=slidePath(input.path);
        if(path)cfg.path=path;
    }
    if(input.blur>0)cfg.blur=clampSlide(input.blur,0,100,0);
    if(['in','out'].includes(input.camera)){
        cfg.camera=input.camera;
        cfg.zoomAmount=clampSlide(input.zoomAmount,1,40,12);
    }
    const sound=movementSound(input.sound);
    if(sound)cfg.sound=sound;
    if(transition)return cfg;
    if(input.distance<100)cfg.distance=clampSlide(input.distance,5,100,100);
    cfg.slideVersion=1;
    cfg.startDelay=clampSlide(input.startDelay,0,86400,0);
    cfg.finish=['half','return'].includes(input.finish)?input.finish:'stay';
    if(cfg.pauseHalf&&cfg.finish==='stay'&&Number.isFinite(input.pauseTime)&&input.pauseTime>0&&input.pauseTime+hold<duration)
        cfg.pauseTime=input.pauseTime;
    for(const i of [1,2]){
        cfg['zoom'+i]=clampSlide(input['zoom'+i],1,4,1);
        for(const axis of ['X','Y'])cfg['offset'+axis+i]=clampSlide(input['offset'+axis+i],-2,2,0);
    }
    return cfg;
}
function slideEase(kind,t){
    if(t<=0||t>=1)return t<=0?0:1;
    switch(kind){
        case 'linear':return t;
        case 'in':return t*t;
        case 'out':return t*(2-t);
        case 'bounce':
            // A primary impact and two successively smaller rebounds.
            if(t<.64)return (t/.64)**2;
            if(t<.88)return 1-.12*(1-((t-.76)/.12)**2);
            return 1-.025*(1-((t-.94)/.06)**2);
        case 'settle':return 1-(1-t)**3*(1+.22*Math.sin(4*Math.PI*t));
        default:return t*t*(3-2*t);
    }
}
export function slideProgress(s,seconds){
    const t=clampSlide((seconds-(s.startDelay||0))/s.duration,0,1,0);
    const ease=v=>slideEase(s.ease,v);
    const reverse=s.slideVersion===1&&s.reverse;
    const target=reverse?1-s.stopAt:s.stopAt;
    const hold=s.hold/s.duration;
    let p=ease(t);
    if(s.finish==='return')p=ease(2*Math.min(t,1-t)/(1-hold));
    else if(s.finish==='half')p=target*ease(t);
    else if(s.pauseHalf){
        const at=s.pauseTime?s.pauseTime/s.duration:target*(1-hold);
        p=t<at?target*ease(t/at):t<=at+hold?target:target+(1-target)*ease((t-at-hold)/(1-at-hold));
    }
    if(t===1)p=s.finish==='return'?0:s.finish==='half'?target:1;
    return reverse?1-p:p;
}
export function slideSize(w,h){
    w=Math.max(1,w||1);h=Math.max(1,h||1);
    const factor=Math.min(1,Math.sqrt(680000/(w*h)),4096/Math.max(w,h));
    return {width:Math.max(1,Math.floor(w*factor)),height:Math.max(1,Math.floor(h*factor))};
}

// A rotating face has a linear depth gradient along its direction of travel.
// Project the boundary of each slice, then draw contiguous, pixel-aligned strips.
function projectFace(g,image,w,h,vertical,sign,x0,z0,x1,z1,drift,shade){
    const width=vertical?h:w,height=vertical?w:h;
    const count=Math.min(56,width);
    const start=sign>0?x0:-x1,end=sign>0?x1:-x0;
    const near=sign>0?z0:z1,far=sign>0?z1:z0;
    let edge=Math.round(width*(.5+start*3/(3-near)));
    for(let i=0;i<count;i++){
        const u=(i+1)/count;
        const k=3/(3-near-(far-near)*u);
        const next=Math.round(width*(.5+(start+(end-start)*u)*k));
        const size=next-edge;
        if(size>0){
            const scale=3/(3-near-(far-near)*(i+.5)/count);
            const offset=height*(.5+drift-.5*scale);
            const span=height*scale,source=width*i/count;
            if(vertical)g.drawImage(image,0,source,height,width/count,offset,edge,span,size);
            else g.drawImage(image,source,0,width/count,height,edge,offset,size,span);
            if(shade>0){
                g.fillStyle='rgba(6,12,25,'+shade+')';
                if(vertical)g.fillRect(offset,edge,span,size);
                else g.fillRect(edge,offset,size,span);
            }
        }
        edge=next;
    }
}

function turnPage(g,a,b,w,h,p,dx,dy,depth){
    g.drawImage(b,0,0);
    // Rotate into the fold's local coordinates. Its normal travels from the
    // lifted corner to the opposite edge, with a slight tilt as the paper bends.
    const lift=Math.sin(p*Math.PI);
    const angle=Math.atan2(-dy,-dx)+(.04+.17*depth)*lift;
    const c=Math.cos(angle),s=Math.sin(angle);
    const span=Math.abs(w*c)+Math.abs(h*s);
    const fold=span*(.5-p),reach=Math.hypot(w,h);
    const radius=Math.min(w,h)*(.025+.12*depth)*lift;
    g.save();g.translate(w/2,h/2);g.rotate(angle);g.translate(fold,0);
    const original=()=>{g.translate(-fold,0);g.rotate(-angle);g.translate(-w/2,-h/2);};
    const curve=y=>radius*(1-.44*(y/reach)**2);
    function cut(){
        g.beginPath();g.moveTo(-2*reach,-reach);g.lineTo(curve(-reach),-reach);
        g.quadraticCurveTo(radius*1.44,0,curve(reach),reach);
        g.lineTo(-2*reach,reach);g.closePath();
    }
    g.save();
    g.shadowColor='rgba(4,9,16,'+(.55*lift)+')';g.shadowBlur=radius*.56;
    g.shadowOffsetX=c*radius*.56;g.shadowOffsetY=s*radius*.56;
    cut();g.fillStyle='#fffaf0';g.fill();g.restore();
    cut();g.clip();
    g.save();original();g.drawImage(a,0,0);g.restore();
    // The underside is the reflected sheet with a translucent paper wash.
    g.save();g.translate(radius*1.35,0);g.scale(-1,1);original();
    g.shadowColor='rgba(0,0,0,.48)';g.shadowBlur=radius*.6;
    g.fillStyle='#fffbef';g.fillRect(0,0,w,h);g.shadowBlur=0;
    g.globalAlpha=.17;g.drawImage(a,0,0);g.restore();
    const gloss=g.createLinearGradient(-radius*2.6,0,radius,0);
    gloss.addColorStop(0,'rgba(55,31,14,0)');
    gloss.addColorStop(.42,'rgba(74,48,22,.14)');
    gloss.addColorStop(.72,'rgba(255,255,255,.65)');
    gloss.addColorStop(1,'rgba(55,31,14,.38)');
    g.fillStyle=gloss;g.fillRect(-3*radius,-reach,4*radius,2*reach);
    g.restore();
}

// Keep the user's gesture in frame coordinates. Add an off-screen lead-in
// and a centered landing, then parameterize the smoothed curve by arc length.
export function slidePath(points){
    if(!Array.isArray(points)||points.length<2||points.length>1024)return null;
    const lengths=[0];
    for(let i=0;i<points.length;i++){
        const a=points[i];
        if(!Array.isArray(a)||a.length!==2||!a.every(v=>Number.isFinite(v)&&v>=0&&v<=1))return null;
        if(i)lengths.push(lengths[i-1]+Math.hypot(a[0]-points[i-1][0],a[1]-points[i-1][1]));
    }
    if(lengths.at(-1)<.04)return null;
    if(points.length<=64)return points;
    const out=[];
    for(let i=0,j=1;i<64;i++){
        const d=i/63*lengths.at(-1);
        while(j<points.length-1&&lengths[j]<d)j++;
        const t=(d-lengths[j-1])/(lengths[j]-lengths[j-1]||1);
        out.push(points[j].map((x,k)=>Math.round(10000*(points[j-1][k]*(1-t)+x*t))/10000));
    }
    return out;
}
function curveAt(points,p){
    const first=points[0],dx=first[0]-.5,dy=first[1]-.5;
    const scale=Math.max(Math.abs(dx),Math.abs(dy));
    let x=scale>.01?dx/scale:1,y=scale>.01?dy/scale:0;
    let length=0;
    for(let i=0;i<=points.length;i++){
        const nx=i===points.length?0:points[i][0]-.5,ny=i===points.length?0:points[i][1]-.5;
        length+=Math.hypot(nx-x,ny-y);x=nx;y=ny;
    }
    x=scale>.01?dx/scale:1;y=scale>.01?dy/scale:0;
    let remaining=length*p;
    for(let i=0;i<=points.length;i++){
        const nx=i===points.length?0:points[i][0]-.5,ny=i===points.length?0:points[i][1]-.5;
        const span=Math.hypot(nx-x,ny-y);
        if(span&&remaining<=span){
            const t=remaining/span;
            // Short quadratic blends around the vertices avoid sharp turns.
            const tx=i+1<points.length?points[i+1][0]-.5:0,ty=i+1<points.length?points[i+1][1]-.5:0;
            const px=i>1?points[i-2][0]-.5:scale>.01?dx/scale:1;
            const py=i>1?points[i-2][1]-.5:scale>.01?dy/scale:0;
            const blend=(a,b,c,d)=>b+(c-b)*t+(i>0&&t<.25?(a+c-2*b)*2*(.25-t)**2:
                i<points.length&&t>.75?(b+d-2*c)*2*(t-.75)**2:0);
            return [blend(px,x,nx,tx),blend(py,y,ny,ty)];
        }
        x=nx;y=ny;remaining-=span;
    }
    return [0,0];
}

// Align the inner edges of two pictures in one continuous coordinate system.
// Only the overlap is feathered. Both endpoints retain the full original view.
function panorama(g,a,b,w,h,p,dx,dy,join){
    const vertical=!dx,size=vertical?h:w,sign=dx||dy;
    const overlap=Math.round(size*join/100),travel=size-overlap;
    const start=Math.round(travel*p)*sign,end=start-travel*sign;
    g.drawImage(a,vertical?0:start,vertical?start:0);
    const segment=(from,to,alpha)=>{
        if(to<=from||alpha<=0)return;
        const q=sign<0?from:size-to,span=to-from;
        g.globalAlpha=alpha;
        if(vertical)g.drawImage(b,0,q,w,span,0,q+end,w,span);
        else g.drawImage(b,q,0,span,h,q+end,0,span,h);
    };
    segment(overlap,size,1);
    const steps=Math.min(48,overlap),leading=Math.min(1,p*travel/Math.max(1,overlap));
    const trailing=Math.min(1,(1-p)*travel/Math.max(1,overlap));
    for(let i=0;i<steps;i++){
        const t=(i+.5)/steps;
        segment(Math.round(i*overlap/steps),Math.round((i+1)*overlap/steps),
            1-trailing*(1-leading*t*t*(3-2*t)));
    }
    g.globalAlpha=1;
}

// Two hinged leaves open about a stationary central binding. Their projected
// height grows with the raised outer edge and settles as the spread lies flat.
function openBook(g,a,b,w,h,p,depth,transition){
    g.drawImage(a,0,0);
    const f=Math.sin(p*Math.PI/2),rise=Math.sin(p*Math.PI)*depth,half=w/2;
    const extent=half*f,spine=Math.min(w,h)*.085;
    const paper=transition?Math.min(1,(1-p)*8):1;
    g.save();g.translate(half,h/2);
    g.shadowColor='rgba(0,0,0,.58)';g.shadowBlur=rise*h*.08;g.shadowOffsetY=rise*h*.028;
    g.fillStyle='#fff5d9';
    g.fillRect(-extent-rise*w*.012,-h*.5,2*(extent+rise*w*.012),h);
    g.restore();
    for(const side of [-1,1]){
        for(let i=0;i<32;i++){
            const u=i/32,v=(i+1)/32;
            const deproject=t=>t*(1-rise*.3*(1-t));
            const x0=Math.round(half+side*extent*deproject(u)),x1=Math.round(half+side*extent*deproject(v));
            if(x0===x1)continue;
            const x=Math.min(x0,x1),span=Math.abs(x1-x0),src=side<0?half*(1-v):half*(1+u);
            const height=h*(1+rise*(.19*u+.08*Math.sin(Math.PI*u)));
            g.drawImage(b,src,0,half/32,h,x,(h-height)/2,span,height);
            g.fillStyle='rgba(16,12,26,'+rise*(side<0 ? .12 : .24)*(1-u)+')';
            g.fillRect(x,0,span,h);
        }
    }
    g.save();g.beginPath();g.rect(half-extent,0,extent*2,h);g.clip();
    const shade=g.createLinearGradient(half-spine,0,half+spine,0);
    shade.addColorStop(0,'rgba(0,0,0,0)');shade.addColorStop(.28,'rgba(255,239,205,.13)');
    shade.addColorStop(.49,'rgba(26,12,6,.48)');shade.addColorStop(.5,'rgba(14,6,4,.83)');
    shade.addColorStop(.52,'rgba(42,25,12,.42)');shade.addColorStop(.8,'rgba(255,251,228,.14)');
    shade.addColorStop(1,'rgba(0,0,0,0)');
    g.globalAlpha=paper;g.fillStyle=shade;g.fillRect(half-spine,0,2*spine,h);
    g.restore();
}

// Unroll a sheet along a cylinder. At angle theta, a paper point R*theta
// along the sheet projects to R*sin(theta). The reverse face continues from
// the back tangent. Lighting follows the changing surface normal.
function curlPage(g,a,b,w,h,p,dx,dy,depth){
    g.drawImage(b,0,0);
    const lift=Math.sin(p*Math.PI),reach=Math.hypot(w,h);
    const tilt=(.13+.31*depth)*Math.sin(Math.PI*(.09+.88*p));
    const angle=Math.atan2(-dy,-dx)+tilt;
    const c=Math.cos(angle),s=Math.sin(angle);
    const span=w*Math.abs(c)+h*Math.abs(s);
    const r=Math.max(.001,Math.min(span*p*.26,Math.min(w,h)*(.052+.115*depth)*lift));
    const fold=span*(.5-p)-r*.68;
    const thick=Math.min(2.6,Math.max(.55,Math.min(w,h)*.003))*lift;
    g.save();g.translate(w/2,h/2);g.rotate(angle);g.translate(fold,0);
    function local(){g.translate(-fold,0);g.rotate(-angle);g.translate(-w/2,-h/2);}
    function band(x,width){g.beginPath();g.rect(x,-reach,width,2*reach);g.clip();}
    g.save();band(-2*reach,2*reach);local();g.drawImage(a,0,0);g.restore();
    // Cast the moving fold's shadow on the revealed picture.
    const shadow=g.createLinearGradient(r,0,2.9*r,0);
    shadow.addColorStop(0,'rgba(9,6,5,.48)');shadow.addColorStop(1,'rgba(9,6,5,0)');
    g.fillStyle=shadow;g.fillRect(r,-reach,1.9*r,2*reach);
    g.save();band(-2*reach,2*reach);
    g.translate(Math.PI*r,0);g.scale(-1,1);local();
    g.shadowColor='rgba(13,8,4,.55)';g.shadowBlur=r*.45;g.shadowOffsetY=r*.17;
    g.fillStyle='#b09976';g.fillRect(-thick,-thick,w+thick*2,h+thick*2);
    g.shadowColor='transparent';g.fillStyle='#f8efdb';g.fillRect(0,0,w,h);
    g.globalAlpha=.17;g.drawImage(a,0,0);g.restore();
    // Render the curved paper in strips, back face last. Each strip is clipped
    // to the sheet, so a lifted corner reveals its printed face underneath.
    const steps=Math.min(40,Math.max(10,2*Math.ceil(r/4)));
    for(let i=0;i<steps;i++){
        const a0=i*Math.PI/steps,a1=(i+1)*Math.PI/steps;
        const x0=r*Math.sin(a0),x1=r*Math.sin(a1),back=i>=steps/2;
        const slope=(x1-x0)/(r*(a1-a0));
        g.save();band(Math.min(x0,x1)-.4,Math.abs(x0-x1)+.8);
        g.translate(x0,0);g.scale(slope,1);g.translate(-a0*r,0);local();
        if(back){g.fillStyle='#fcf3e0';g.fillRect(0,0,w,h);g.globalAlpha=.17;}
        g.drawImage(a,0,0);g.globalAlpha=1;
        const normal=Math.cos((a0+a1)*.5);
        const sheen=Math.exp(-(((normal+.76)*5)**2));
        g.fillStyle=back&&sheen<.2?'rgba(73,46,28,'+.54*(1+normal)**2+')':
            'rgba(255,255,255,'+(back ? .72*sheen:.24*(1-normal))+')';
        g.fillRect(0,0,w,h);g.restore();
    }
    g.fillStyle='rgba(250,234,205,.83)';g.fillRect(r-thick*.5,-reach,thick,reach*2);
    g.restore();
}

export function drawSlide(g,a,b,s,progress,at){
    const w=a.width,h=a.height;
    const distance=(s.distance??100)/100;
    const p=progress*distance;
    g.save();g.clearRect(0,0,w,h);
    if(s.camera&&b){
        const zoom=s.zoomAmount*.01;
        const phase=s.camera==='in'?progress:1-progress;
        // Ease back to the live pane at the boundary of a transition.
        const travel=s.slideVersion===1?phase:phase*Math.min(1,(1-phase)*6);
        const scale=1+zoom*travel;
        g.translate(w/2,h/2);g.scale(scale,scale);g.translate(-w/2,-h/2);
    }
    paintSlide(g,a,b,s,p,w,h);
    g.restore();
    if(!s.blur||!b||!Number.isFinite(at)||progress<=0||progress>=1)return;
    const prev=slideProgress(s,at-1/60),next=slideProgress(s,at+1/60);
    if(prev===progress||next===progress)return;
    const v=distance*(next-prev);
    if(Math.abs(v)<.0001)return;
    let [sx,sy]=SLIDE_DIRECTIONS[s.direction];
    if(s.path){
        const [x,y]=curveAt(s.path,Math.max(0,p-.01)),[u,t]=curveAt(s.path,Math.min(1,p+.01));
        const norm=Math.hypot(u-x,t-y)||1;sx=(u-x)/norm;sy=(t-y)/norm;
    }else if(s.style==='book'){sx=1;sy=0;}
    // A bounded directional shutter on the current raster, independent of
    // frame history. Pauses, manual seeks to endpoints and holds stay sharp.
    const size=Math.min(1.5*Math.abs(v),.045)*s.blur/100;
    g.save();
    if(!s.path&&(s.style==='over'||s.style==='away')){
        const shift=s.style==='over'?p-1:p;
        g.beginPath();g.rect(sx*w*shift,sy*h*shift,w,h);g.clip();
    }
    g.globalAlpha=.36;
    for(const tap of [1,-1,2,-2,4,-4])g.drawImage(g.canvas,tap*size*sx*w/8,tap*size*sy*h/8);
    g.restore();
}

function paintSlide(g,a,b,s,p,w,h){
    if(!b||p<=0||p>=1&&s.style!=='book'){
        g.drawImage(b&&p>=1?b:a,0,0);return;
    }
    let [dx,dy]=SLIDE_DIRECTIONS[s.direction];
    if(!s.slideVersion&&s.reverse){dx=-dx;dy=-dy;}
    const x=dx*w,y=dy*h,mid=Math.sin(p*Math.PI),depth=s.depth/100;
    const vertical=!dx,sign=-(dx||dy);
    const drift=dx&&dy?dy*mid*.2:0;
    const surface=s.style==='cube'||s.style==='carousel'||s.style==='cards'||s.style==='push'&&dx&&dy;
    if(surface&&!s.transparent){
        const bg=g.createLinearGradient(0,0,0,h);
        bg.addColorStop(0,'#1b2940');bg.addColorStop(1,'#060a12');
        g.fillStyle=bg;g.fillRect(0,0,w,h);
    }
    function panel(image,u,v,scale,angle,shadow){
        g.save();g.translate(w/2+u,h/2+v);g.rotate(angle);g.scale(scale,scale);
        if(shadow){
            g.shadowColor='rgba(0,0,0,.5)';g.shadowBlur=mid*Math.min(w,h)*.055*depth;
            g.shadowOffsetY=mid*Math.min(w,h)*.018;
        }
        g.drawImage(image,-w/2,-h/2);g.restore();
    }
    switch(s.style){
        case 'page':(s.paper===1?curlPage:turnPage)(g,a,b,w,h,p,dx,dy,depth);break;
        case 'book':openBook(g,a,b,w,h,p,depth,!s.slideVersion);break;
        case 'panorama':panorama(g,a,b,w,h,p,dx,dy,s.join);break;
        case 'cube':{
            const angle=p*Math.PI/2,c=Math.cos(angle)*.5,t=Math.sin(angle)*.5;
            const back=.5+mid*depth*.48;
            const joint=c-t,z=c+t-back;
            projectFace(g,a,w,h,vertical,sign,-c-t,c-t-back,joint,z,drift,.6*depth*p);
            projectFace(g,b,w,h,vertical,sign,joint,z,c+t,t-c-back,drift,.6*depth*(1-p));
            break;
        }
        case 'carousel':{
            const face=(image,u,side)=>{
                const center=-side*(.60*Math.sin(u*Math.PI*.5)+.23*u**5);
                const half=.5*Math.cos(u*1.17),tilt=-side*Math.sin(u*1.17)*depth*1.05;
                const distance=-u*(.45+.8*depth);
                projectFace(g,image,w,h,vertical,sign,center-half,distance-tilt,center+half,distance+tilt,
                    side*drift,.48*depth*u);
            };
            if(p<.5){face(b,1-p,-1);face(a,p,1);}
            else{face(a,p,1);face(b,1-p,-1);}
            break;
        }
        case 'cards':
            panel(b,-x*(1-p)*.07,-y*(1-p)*.07,1-.18*(1-p),-.14*sign*(1-p),true);
            panel(a,x*p*1.25,y*p*1.25,1-.1*mid,sign*mid*(.06+depth*.31),true);
            break;
        case 'over':{
            panel(a,0,0,1,0,false);
            if(s.path){
                const [u,v]=curveAt(s.path,p),flip=!s.slideVersion&&s.reverse?-1:1;
                panel(b,u*w*flip,v*h*flip,1,0,true);
            }else panel(b,x*(p-1),y*(p-1),1,0,true);
            break;
        }
        case 'away':panel(b,0,0,1,0,false);panel(a,x*p,y*p,1,0,true);break;
        default:{
            const u=Math.round(x*p),v=Math.round(y*p);
            g.drawImage(a,u,v);g.drawImage(b,u-x,v-y);
            g.fillStyle='rgba(0,0,0,.3)';
            if(!dx)g.fillRect(0,v+(dy<0?h:0)-1,w,2);
            if(!dy)g.fillRect(u+(dx<0?w:0)-1,0,2,h);
        }
    }
}
