import { createEffectImage } from './effect-media.js';

// All persisted coordinates are relative to the original layer, before camera motion.
const MAX_POINTS=160, PIXELS=796000, FPS=30, TAU=2*Math.PI;
export const MAX_STOPS=16;
export const TRAVELERS=Object.freeze({
    plane:{name:'Airplane',curve:'arc',line:'dotted',sound:'airplane'},
    car:{name:'Car',curve:'straight',line:'dashed',sound:'engine'},
    ship:{name:'Ship',curve:'smooth',line:'solid',sound:'engine'},
    train:{name:'Train',curve:'smooth',line:'dashed',sound:'engine'},
    bike:{name:'Bicycle',curve:'smooth',line:'dotted',sound:'off'},
    walk:{name:'Walk',curve:'smooth',line:'footprints',sound:'steps'},
    rocket:{name:'Rocket',curve:'arc',line:'glow',sound:'engine'},
    custom:{name:'Picture',curve:'smooth',line:'dashed',sound:'off'}
});
export const JOURNEYS=Object.freeze({
    world:{name:'World Tour',kind:'plane',curve:'arc',line:'dotted',marker:'pin',color:'#ffce42',follow:true,zoom:1.55,effect:'pulse'},
    road:{name:'Road Trip',kind:'car',curve:'straight',line:'dashed',marker:'flag',color:'#fff4c2',follow:true,zoom:1.8,effect:'bounce'},
    treasure:{name:'Treasure Hunt',kind:'walk',curve:'smooth',line:'dashed',marker:'flag',color:'#ff6545',follow:false,zoom:1.5,effect:'glow'},
    space:{name:'Space Adventure',kind:'rocket',curve:'arc',line:'glow',marker:'circle',color:'#8b68ff',follow:true,zoom:1.4,effect:'glow'},
    walking:{name:'Walking Tour',kind:'walk',curve:'smooth',line:'footprints',marker:'pin',color:'#ffcf52',follow:true,zoom:2,effect:'bounce'}
});
const effects=['bounce','glow','pulse','none'];
const vehicles=Object.keys(TRAVELERS).filter(id=>id!=='custom');
export function localAnnouncement(src){
    return typeof src==='string'&&/^audio\/[^\\/?:#\x00-\x1f]+\.(mp3|wav|ogg|aac|m4a|flac)$/i.test(src)?src:'';
}
const bound=(v,min,max,d)=>Number.isFinite(v)?Math.min(max,Math.max(min,v)):d;
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
const option=(list,v,d)=>list.includes(v)?v:d;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export function travelPoints(input){
    if(!Array.isArray(input))input=[{x:.18,y:.68},{x:.81,y:.38}];
    const points=[];
    let stops=0;
    for(const p of input.slice(0,MAX_POINTS)){
        if(!Number.isFinite(p?.x)||!Number.isFinite(p?.y))continue;
        const via=p.via===true&&points.length>0;
        if(!via&&++stops>MAX_STOPS)break;
        points.push({x:clamp(p.x,0,1),y:clamp(p.y,0,1),via,
            label:typeof p.label==='string'?Array.from(p.label.trim().replace(/[\x00-\x1f]/g,' ')).slice(0,32).join(''):'',
            vehicle:option(vehicles,p.vehicle,''),effect:option(effects,p.effect,''),
            bend:Number.isFinite(p.bend?.x)&&Number.isFinite(p.bend?.y)?
                {x:bound(p.bend.x,-1,2,.5),y:bound(p.bend.y,-1,2,.5)}:null,
            recording:localAnnouncement(p.recording),clipSeconds:bound(p.clipSeconds,0,600,0),
            pause:bound(p.pause,0,60,0)});
    }
    if(stops>=MAX_STOPS)while(points.at(-1)?.via)points.pop();
    if(points.length)points[points.length-1].via=false;
    return points;
}
export function travelSettings(v={}){
    const kind=typeof v.kind==='string'&&Object.hasOwn(TRAVELERS,v.kind)?v.kind:'plane';
    const d=TRAVELERS[kind];
    return {kind,points:travelPoints(v.points),curve:option(['smooth','straight','arc'],v.curve,d.curve),
        line:option(['solid','dotted','dashed','glow','footprints','none'],v.line,d.line),
        color:typeof v.color==='string'&&/^#[a-f0-9]{6}$/i.test(v.color)?v.color:'#ffce42',
        size:bound(v.size,4,38,14),thickness:bound(v.thickness,1,12,5),
        preset:Object.hasOwn(JOURNEYS,v.preset)?v.preset:'',
        effect:option(effects,v.effect,'none'),animate:v.animate!==false,
        zoomIn:bound(v.zoomIn,.1,10,1),zoomOut:bound(v.zoomOut,.1,10,1),
        roundTrip:v.roundTrip===true,returnPause:bound(v.returnPause,0,60,1),
        marker:option(['pin','flag','circle','none'],v.marker,'pin'),
        reveal:v.reveal!==false,rotate:v.rotate!==false,reverse:v.reverse===true,
        follow:v.follow===true,zoom:bound(v.zoom,1.1,3,1.65),
        duration:bound(v.duration,.25,86400,6),startDelay:bound(v.startDelay,0,86400,0),
        fitSlide:v.fitSlide===true,keepFinal:v.keepFinal!==false,
        sound:option(['engine','airplane','steps'],v.sound,'off'),arrival:v.arrival===true,volume:bound(v.volume,0,1,.35)};
}
export function travelSize(w,h){
    w=bound(w,1,100000,960);h=bound(h,1,100000,540);
    const f=Math.min(1,4096/w,4096/h,Math.sqrt(PIXELS/(w*h)));
    return {width:Math.max(1,Math.floor(w*f)),height:Math.max(1,Math.floor(h*f))};
}
// Resample freehand input by distance so long strokes keep their endpoints.
export function traceTravelPath(raw,w,h){
    if(raw.length<2)return [];
    const lengths=[0];
    for(let i=1;i<raw.length;i++)lengths.push(lengths[i-1]+Math.hypot((raw[i].x-raw[i-1].x)*w,(raw[i].y-raw[i-1].y)*h));
    const len=lengths[lengths.length-1];
    if(len<2)return [];
    const count=clamp(Math.ceil(len/Math.max(4,Math.min(w,h)*.018)),2,MAX_POINTS-16);
    const out=[raw[0]];
    for(let i=1,j=1;i<count;i++){
        const d=len*i/count;
        while(j<raw.length-1&&lengths[j]<d)j++;
        const a=raw[j-1],b=raw[j],f=(d-lengths[j-1])/(lengths[j]-lengths[j-1]||1);
        out.push({x:a.x+f*(b.x-a.x),y:a.y+f*(b.y-a.y),via:true});
    }
    out.push(raw[raw.length-1]);
    return travelPoints(out);
}
// Build geometry once in image pixels. The distance table gives a uniform speed
// on curves, independent of pointer sampling and of the frame rate.
export function travelPlan(settings,w,h){
    const c=travelSettings(settings);
    const nodes=c.points.map((p,index)=>({...p,index,x:p.x*w,y:p.y*h}));
    const path=[];
    if(nodes.length)path.push({...nodes[0]});
    for(let i=1;i<nodes.length;i++){
        const a=nodes[i-1],b=nodes[i],prev=nodes[i-2]||a,next=nodes[i+1]||b;
        const dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy);
        const steps=b.bend?32:c.curve==='straight'?1:clamp(Math.ceil(l/Math.max(4,Math.min(w,h)*.012)),3,nodes.length>24?8:64);
        const bend=Math.min(h*.43,l*.42),side=dx>=0?1:-1;
        const tangentA=Math.min(1,l/(dist(prev,a)||1)),tangentB=Math.min(1,l/(dist(b,next)||1));
        for(let j=1;j<steps;j++){
            const t=j/steps,u=1-t;
            let x,y;
            if(b.bend){
                x=a.x+dx*t+4*t*u*(b.bend.x*w-(a.x+b.x)/2);
                y=a.y+dy*t+4*t*u*(b.bend.y*h-(a.y+b.y)/2);
            }else if(c.curve==='arc'){
                const f=2*t*u*bend*side/(l||1);
                x=a.x+t*dx+dy*f;y=a.y+t*dy-dx*f;
            }else{
                const f=t*t*(3-2*t),g=t*u*u*.5*tangentA,k=u*t*t*.5*tangentB;
                x=a.x+dx*f+(b.x-prev.x)*g-(next.x-a.x)*k;
                y=a.y+dy*f+(b.y-prev.y)*g-(next.y-a.y)*k;
            }
            path.push({x:clamp(x,0,w),y:clamp(y,0,h),via:true,edge:i,fraction:t});
        }
        path.push({...b,edge:i,fraction:1});
    }
    if(c.reverse)path.reverse();
    const stops=[];
    let length=0;
    for(let i=0;i<path.length;i++){
        const p=path[i];
        if(i)length+=dist(path[i-1],p);
        p.d=length;
        if(!p.via)stops.push(p);
    }
    // Geometry is shared by the outward and return legs. Visits carry timing
    // and direction, so drawing and audio agree even when the preview seeks.
    const visits=[],last=stops.length-1,roundTrip=c.roundTrip&&last>0;
    let pauses=0;
    for(let i=0;i<=(roundTrip?2*last:last);i++){
        const back=i>last,index=back?last*2-i:i;
        const s=stops[index],turn=roundTrip&&i===last;
        const final=i===(roundTrip?2*last:last);
        const next=final?index+(back?1:-1):index+(back||turn?-1:1);
        const edge=stops[next]&&stops[next].index<s.index?stops[next]:s;
        const kind=edge.vehicle||c.kind;
        const effect=i>0?s.effect||c.effect:'none';
        const hold=Math.max(s.pause+(turn?c.returnPause:0),i>0&&s.recording?s.clipSeconds:0,final&&effect!=='none' ? .66:0);
        const tripDistance=back?2*length-s.d:s.d;
        visits.push({index,kind,effect,turn,back:back||turn,tripDistance,hold,origin:s,final});
        pauses+=hold;
    }
    const pauseScale=pauses?Math.min(1,c.duration*.9/pauses):1;
    const moving=c.duration-pauses*pauseScale,total=length*(roundTrip?2:1);
    let waited=0;
    for(const v of visits){
        v.arrive=waited+moving*v.tripDistance/(total||1);
        waited+=v.hold*pauseScale;
        v.depart=v.arrive+v.hold*pauseScale;
        if(!v.back||v.turn)Object.assign(v.origin,{arrive:v.arrive,depart:v.depart});
    }
    return {c,path,stops,nodes,visits,length,total,pauses,pauseScale,moving};
}
function sample(plan,d,out){
    const path=plan.path;
    if(path.length<2){out.x=path[0]?.x||0;out.y=path[0]?.y||0;out.angle=0;out.index=0;return out;}
    let lo=1,hi=path.length-1;
    while(lo<hi){const mid=(lo+hi)>>1;if(path[mid].d<d)lo=mid+1;else hi=mid;}
    const a=path[lo-1],b=path[lo],f=clamp((d-a.d)/(b.d-a.d||1),0,1);
    out.index=lo;out.x=a.x+(b.x-a.x)*f;out.y=a.y+(b.y-a.y)*f;
    out.angle=Math.atan2(b.y-a.y,b.x-a.x);
    return out;
}
export function travelPose(plan,t,out={}){
    let current=0;
    while(current+1<plan.visits.length&&t>=plan.visits[current+1].arrive)current++;
    const visit=plan.visits[current];
    const d=visit?visit.tripDistance+Math.max(0,t-visit.depart)*plan.total/plan.moving:0;
    out.d=clamp(visit?.back?2*plan.length-d:d,0,plan.length);
    out.stop=visit?.index||0;out.visit=current;out.waiting=!!visit&&t<visit.depart;
    const leg=out.waiting&&current>0?plan.visits[current-1]:visit;
    out.kind=leg?.kind||plan.c.kind;out.back=!!leg?.back;
    sample(plan,out.d,out);
    if(out.back)out.angle+=Math.PI;
    return out;
}
// Find the original segment even on a curved, reversed, or hand-drawn path.
export function nearestTravelEdge(plan,x,y){
    let best=null;
    for(let i=1;i<plan.path.length;i++){
        const a=plan.path[i-1],b=plan.path[i],dx=b.x-a.x,dy=b.y-a.y;
        const t=clamp(((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
        const px=a.x+t*dx,py=a.y+t*dy,d=Math.hypot(x-px,y-py);
        if(!best||d<best.distance){
            const first=plan.c.reverse?b:a,last=plan.c.reverse?a:b;
            const start=first.fraction===1?0:first.fraction||0;
            best={index:last.edge,x:px,y:py,distance:d,
                fraction:start+(last.fraction-start)*(plan.c.reverse?1-t:t)};
        }
    }
    return best;
}
// Icons face right. Side views are mirrored on leftward trips to stay upright.
export function drawTraveler(g,id,bodyOnly=false){
    const ink='#14223b',white='#fff',blue='#3886eb',sky='#92e2ff',yellow='#ffcc39',red='#ff504e';
    g.lineCap=g.lineJoin='round';
    function shape(d,fill,stroke=ink,width=3){
        const p=new Path2D(d);
        if(stroke){g.strokeStyle=stroke;g.lineWidth=width;g.stroke(p);}
        if(fill){g.fillStyle=fill;g.fill(p);}
    }
    function dot(x,y,r,fill,border=ink){
        g.beginPath();g.arc(x,y,r,0,TAU);
        if(border){g.strokeStyle=border;g.lineWidth=3;g.stroke();}
        g.fillStyle=fill;g.fill();
    }
    function wheel(x,y,r){dot(x,y,r,ink,white);dot(x,y,r*.47,white,null);}
    switch(id){
    case 'car':
        shape('M6 62L8 44Q9 39 19 38L32 24Q36 20 44 20H58Q65 20 78 39L90 43Q95 45 95 52V64Q95 69 89 69H11Q5 69 6 62Z',red);
        shape('M26 39L38 27H47V39ZM53 27H59Q63 27 71 39H53Z',sky);
        shape('M10 58H91',null,'#fc9b74',4);shape('M87 48H93V54H84Z',yellow);
        wheel(25,67,11);wheel(76,67,11);break;
    case 'train':
        shape('M6 67V27Q6 20 14 20H57Q76 20 90 46Q100 65 84 68Z',white);
        shape('M63 28H68Q78 33 84 45H63Z',sky);
        shape('M8 50H90L92 58H8Z',blue,null);
        for(let i=0;i<3;i++)shape('M'+(13+i*16)+' 29h10v13h-10Z',sky);
        shape('M8 69H80',null,ink,5);wheel(23,72,8);wheel(63,72,8);
        dot(86,54,3,yellow);break;
    case 'ship':
        shape('M23 50L27 31H43V14H56V30H70L77 47Z',white);
        shape('M43 14H56V23H43Z',red);
        shape('M7 47L93 42L75 74H25Z',blue);
        shape('M21 67L80 64L75 74H25Z',red);
        for(let i=0;i<3;i++)dot(39+i*12,38,3,sky);
        shape('M9 80Q19 72 29 80T49 80T69 80T89 80',null,white,10);
        shape('M9 80Q19 72 29 80T49 80T69 80T89 80',null,'#108ecd',5);break;
    case 'bike':
        for(const x of [22,78]){dot(x,67,17,ink,white);dot(x,67,12,sky,null);}
        shape('M22 67L38 44H68L48 67H22M48 67L36 39M78 67L64 31H73M29 38H42',null,ink,7);
        shape('M22 67L38 44H68L48 67H22M48 67L36 39M78 67L64 31H73',null,yellow,3.8);
        dot(48,67,5,white);break;
    case 'walk':
        if(bodyOnly){
            shape('M26 49L38 32L49 31L63 47L78 40',null,white,15);
            shape('M26 49L38 32L49 31L63 47L78 40',null,ink,10);
        }else{
        shape('M45 53L40 69L23 84M47 53L62 65L67 85M26 49L38 32L49 31L63 47L78 40',null,white,15);
        shape('M45 53L40 69L23 84M47 53L62 65L67 85M26 49L38 32L49 31L63 47L78 40',null,ink,10);
        }
        shape('M41 29Q48 24 57 31L51 56L34 52Z',yellow);
        dot(55,15,9,'#ffb780');shape('M46 13Q49 0 62 8L68 13Z',red);break;
    case 'rocket':
        shape('M39 39L46 19L67 20L78 39M39 61L46 81L67 80L78 61',red);
        shape('M32 38Q14 36 5 50Q14 64 32 62Z',yellow);
        shape('M25 33Q68 24 94 50Q68 76 25 67Z',white);
        shape('M73 36Q87 41 94 50Q85 59 73 64Z',red);
        shape('M25 33H33V67H25Z',blue);dot(56,50,10,sky);break;
    case 'custom':
        shape('M11 17H89V83H11Z',white);dot(35,38,8,yellow);
        shape('M15 76L37 53L46 61L65 36L85 63V79H15Z','#48ccab');break;
    default:
        shape('M38 44L29 9L40 7L66 42M38 56L29 91L40 93L66 58',white,ink,4);
        shape('M9 50L6 29H14L28 42L75 41Q88 41 96 50Q88 59 75 59L28 58L14 71H6Z',white,ink,4);
        shape('M11 46H69V54H11Z',blue,null);
        shape('M77 45Q84 45 87 50Q84 55 77 55Z',ink,null);
        shape('M30 11L40 9L46 17L32 19ZM30 89L40 91L46 83L32 81Z',red,null);
    }
}
function surface(doc,width,height){
    const el=doc.createElement('canvas');el.width=width;el.height=height;return el;
}
function travelerTile(doc,kind){
    const tile=surface(doc,164,164),g=tile.getContext('2d');
    g.scale(1.64,1.64);drawTraveler(g,kind,true);return tile;
}

function prepareRoute(doc,plan,w,h){
    const {path,c}=plan;
    const unit=Math.min(w,h)/540;
    plan.unit=unit;plan.wake={};plan.camera=cameraTimes(c);
    plan.chunks=[];
    plan.front={};
    // Completed sections are cached. Only the leading section is traced live.
    for(let start=0;start<path.length-1;start+=48){
        const last=Math.min(path.length-1,start+48),p=new Path2D();
        p.moveTo(path[start].x,path[start].y);
        for(let i=start+1;i<=last;i++)p.lineTo(path[i].x,path[i].y);
        plan.chunks.push({start,last,p});
    }
    const width=c.thickness*unit;
    plan.dash=c.line==='dotted'?[.01,width*2.25]:c.line==='dashed'?[width*2.6,width*1.9]:[];
    plan.feet=[];
    if(c.line==='footprints'){
        const stride=Math.max(plan.length/100,unit*(9+c.thickness*2.5));
        for(let i=0;i<100&&(i+.5)*stride<=plan.length;i++)plan.feet.push(sample(plan,(i+.5)*stride,{d:(i+.5)*stride}));
        plan.foot=new Path2D('M-5 -3Q-1 -5 7 -3Q11 2 5 4L-5 2ZM-7 -3L-7 2Q-14 0 -7 -3Z');
    }
    plan.pin=new Path2D('M0 0C-4 -6 -12 -13 -12 -21A12 12 0 1 1 12 -21C12 -13 4 -6 0 0Z');
    plan.flag=new Path2D('M0 0V-34L24 -27L0 -18Z');
    for(const s of plan.stops){
        if(!s.label)continue;
        const tile=surface(doc,224,40),g=tile.getContext('2d');
        g.font='bold 23px "Segoe UI",sans-serif';g.textBaseline='middle';g.textAlign='center';
        const tw=Math.min(224,Math.ceil(g.measureText(s.label).width)+22);
        g.fillStyle='#0c192fee';g.beginPath();g.roundRect((224-tw)/2,0,tw,40,11);g.fill();
        g.fillStyle='white';g.fillText(s.label,112,19,202);s.tag=tile;s.tagWidth=tw;
    }
}
function paintTrack(g,plan,d){
    const {c,path,unit,dash}=plan;
    if(c.line==='none'||!d||path.length<2)return;
    g.save();g.lineJoin=g.lineCap='round';
    if(c.line==='footprints'){
        const scale=unit*(.52+c.thickness*.085);
        g.fillStyle=c.color;g.strokeStyle='#15223b';g.lineWidth=2;
        for(let i=0;i<plan.feet.length;i++){
            const p=plan.feet[i];if(p.d>d)break;
            g.save();g.translate(p.x,p.y);g.rotate(p.angle);g.scale(scale,scale);
            g.translate(0,i%2?5:-5);g.stroke(plan.foot);g.fill(plan.foot);g.restore();
        }
    }else{
        const width=c.thickness*unit,glow=c.line==='glow',tip=sample(plan,d,plan.front);
        g.setLineDash(dash);
        for(const section of plan.chunks){
            if(section.start>=tip.index)break;
            const full=section.last<tip.index||d>=path[section.last].d;
            if(!full){
                g.beginPath();g.moveTo(path[section.start].x,path[section.start].y);
                for(let i=section.start+1;i<tip.index;i++)g.lineTo(path[i].x,path[i].y);
                g.lineTo(tip.x,tip.y);
            }
            g.lineDashOffset=path[section.start].d;
            const passes=glow?4:2;
            for(let i=0;i<passes;i++){
                if(glow){
                    g.strokeStyle=i===3?'white':c.color;
                    g.globalAlpha=i===0 ? .14:i===1 ? .36:1;
                    g.lineWidth=width*(i===0?5:i===1?2.8:i===2?1.35:.42);
                }else{
                    g.strokeStyle=i===0?'#14223bc4':c.color;g.lineWidth=i===0?width+unit*2.8:width;
                }
                if(full)g.stroke(section.p);else g.stroke();
            }
        }
    }
    g.restore();
}
function markers(g,plan,w,h,visit,t){
    const {c,unit}=plan;
    for(let i=0;i<plan.stops.length;i++){
        const s=plan.stops[i];
        g.save();g.translate(s.x,s.y);g.scale(unit,unit);
        if(visit?.origin===s&&visit.effect==='bounce'&&t-visit.arrive<.7){
            const p=(t-visit.arrive)/.7;
            g.translate(0,-42*Math.abs(Math.sin(p*TAU))*(1-p));
        }
        g.fillStyle=i===0?'#19b498':i===plan.stops.length-1?'#f84c4c':'#347bed';
        g.strokeStyle='#12203c';g.lineJoin='round';g.lineWidth=4;
        if(c.marker==='circle'){
            g.beginPath();g.arc(0,0,9,0,TAU);g.stroke();g.fill();
        }else if(c.marker==='pin'){
            g.stroke(plan.pin);g.fill(plan.pin);g.beginPath();g.arc(0,-21,5,0,TAU);g.fillStyle='#fff';g.fill();
        }else if(c.marker==='flag'){
            g.stroke(plan.flag);g.fill(plan.flag);
        }
        g.restore();
        if(s.tag){
            const pad=s.tagWidth*unit/2;
            const x=clamp(s.x,pad,w-pad),offset=unit*Math.max(43,c.size*3.1);
            const y=s.y>offset+unit*32?s.y-offset-unit*32:s.y+offset;
            g.drawImage(s.tag,x-112*unit,clamp(y,0,h-40*unit),224*unit,40*unit);
        }
    }
}
function movingLegs(g,phase){
    const stride=16*Math.sin(phase);
    for(let i=-1;i<=1;i+=2){
        const lift=10*Math.max(0,i*Math.cos(phase));
        const x=44+stride*i,y=86-lift;
        const kneeX=46+i*stride*.45+lift*.8;
        g.beginPath();g.moveTo(43,51);g.lineTo(kneeX,68-lift*.32);g.lineTo(x,y);g.lineTo(x+6,y);
        g.lineCap=g.lineJoin='round';g.strokeStyle='white';g.lineWidth=13;g.stroke();
        g.strokeStyle=i===1?'#14223b':'#394f6b';g.lineWidth=9;g.stroke();
    }
}
function wheelSpokes(g,x,y,r,phase){
    g.save();g.translate(x,y);g.rotate(phase);g.lineWidth=1.65;
    g.strokeStyle='#f8ffff';g.beginPath();
    for(let i=0;i<3;i++){
        const dx=r*Math.cos(i*Math.PI/3),dy=r*Math.sin(i*Math.PI/3);
        g.moveTo(dx,dy);g.lineTo(-dx,-dy);
    }
    g.stroke();g.restore();
}
function wake(g,plan,pose,size){
    const ship=pose.kind==='ship',p=plan.wake;
    g.save();g.strokeStyle='white';g.lineCap='round';g.lineWidth=size*(ship ? .045:.026);
    for(let i=1;i<=10;i++){
        const d=pose.d+(pose.back?1:-1)*size*(.23+i*.115);
        const start=plan.visits[pose.visit].origin.d;
        if(pose.back?d>start:d<start)break;
        sample(plan,d,p);
        const a=p.angle+(pose.back?Math.PI:0);
        const half=size*(ship ? .12+i*.026:.125);
        g.globalAlpha=.87-i*.079;
        g.beginPath();
        for(let sign=-1;sign<=1;sign+=2){
            const side=sign*half+(ship?size*.22:0);
            const x=p.x-Math.sin(a)*side,y=p.y+Math.cos(a)*side;
            g.moveTo(x,y);g.lineTo(x+size*.122*Math.cos(a),y+size*.122*Math.sin(a));
        }
        g.stroke();
    }
    g.restore();
}
function decorateTraveler(g,kind,phase){
    if(kind==='bike'){
        wheelSpokes(g,22,67,12,phase);wheelSpokes(g,78,67,12,phase);
    }else if(kind==='car'||kind==='train'){
        const car=kind==='car';
        wheelSpokes(g,car?25:23,car?67:72,car?8:6,phase);
        wheelSpokes(g,car?76:63,car?67:72,car?8:6,phase);
    }else if(kind==='rocket'){
        for(let i=0;i<2;i++){
            g.beginPath();g.moveTo(24,40+i*4);
            g.lineTo(-17+9*Math.sin(phase*2)+i*16,50+Math.sin(phase)*3);
            g.lineTo(24,60-i*4);g.fillStyle=i?'#fff396':'#ff722c';g.fill();
        }
    }
}
function arrivalRing(g,visit,t,unit){
    const p=(t-visit.arrive)/.7;
    if(p<0||p>=1||visit.effect==='none')return;
    const {x,y}=visit.origin;
    g.save();g.translate(x,y);g.scale(unit,unit);
    if(visit.effect==='bounce'){
        g.translate(0,-Math.abs(Math.sin(p*Math.PI*2))*34*(1-p));
        g.fillStyle='#ffce42';g.strokeStyle='#17233e';g.lineWidth=3;
        g.beginPath();g.arc(0,0,8,0,TAU);g.fill();g.stroke();
    }else{
        const glow=visit.effect==='glow';
        for(let i=0;i<(glow?4:2);i++){
            const r=glow?22+i*8:12+p*46-i*11;
            g.globalAlpha=(1-p)*(glow ? .32:.94);
            g.beginPath();g.arc(0,0,r,0,TAU);
            g.lineWidth=glow?18:4;g.strokeStyle=i===0?'#ffffff':'#ffd449';g.stroke();
        }
    }
    g.restore();
}
function cameraTimes(c){
    const f=Math.min(1,c.duration*.88/(c.zoomIn+c.zoomOut));
    return {in:c.zoomIn*f,out:c.zoomOut*f};
}
function paintJourney(g,source,tiles,plan,t,editing,calm,pose){
    const {c,length,unit}=plan,w=source.width,h=source.height;
    const local=t-c.startDelay,end=local>=c.duration;
    g.save();g.setTransform(1,0,0,1,0,0);g.globalAlpha=1;g.globalCompositeOperation='source-over';
    g.clearRect(0,0,w,h);
    const visible=editing||local>=0&&(!end||c.keepFinal);
    const position=calm?c.duration:clamp(local,0,c.duration);
    travelPose(plan,position,pose);
    if(visible&&c.follow&&!editing&&!calm&&length){
        const f=clamp(Math.min(position/plan.camera.in,(c.duration-position)/plan.camera.out),0,1);
        const zoom=1+(c.zoom-1)*f*f*(3-2*f);
        const left=clamp(w*.5-zoom*pose.x,w*(1-zoom),0),top=clamp(h*.5-zoom*pose.y,h*(1-zoom),0);
        g.setTransform(zoom,0,0,zoom,left,top);
    }
    g.drawImage(source,0,0);
    if(visible&&plan.path.length){
        const {kind}=pose,tile=tiles.get(kind);
        const visit=plan.visits[pose.visit];
        const active=!editing&&!calm&&!end;
        const moving=c.animate&&active&&!pose.waiting;
        paintTrack(g,plan,editing||!c.reveal||pose.back?length:pose.d);
        markers(g,plan,w,h,active?visit:null,position);
        if(tile){
            const size=c.size*unit*5.4,scale=size/Math.max(tile.width,tile.height);
            const x=clamp(pose.x,size*.4,w-size*.4),y=clamp(pose.y,size*.4,h-size*.4);
            const phase=pose.d/(unit*24)*Math.PI;
            if(moving&&(kind==='plane'||kind==='ship'))wake(g,plan,pose,size);
            g.save();g.translate(x,y);
            if(c.rotate){
                if(kind==='plane'||kind==='rocket'||kind==='custom')g.rotate(pose.angle);
                else{
                    const sign=Math.cos(pose.angle)<0?-1:1;
                    g.scale(sign,1);
                    if(kind!=='walk')g.rotate(clamp(Math.atan2(Math.sin(pose.angle),Math.abs(Math.cos(pose.angle))),-.68,.68));
                }
            }
            if(kind==='walk'){
                if(moving)g.translate(0,-size*.04*Math.abs(Math.cos(phase)));
                g.save();g.scale(size/100,size/100);g.translate(-50,-50);
                movingLegs(g,moving?phase:.48);g.restore();
            }
            g.drawImage(tile,-tile.width*scale/2,-tile.height*scale/2,tile.width*scale,tile.height*scale);
            if(moving){
                g.scale(size/100,size/100);g.translate(-50,-50);
                decorateTraveler(g,kind,phase);
            }
            g.restore();
        }
        if(active&&visit)arrivalRing(g,visit,position,unit);
    }
    g.restore();
}

// Deterministic, short local sound buffers. They are created only on request.
export function travelSamples(kind){
    const rate=22050,n=kind==='arrival'?13230:rate;
    const data=new Float32Array(n);
    let seed=51,low=0;
    for(let i=0;i<n;i++){
        const t=i/rate;
        seed=seed*16807%2147483647;
        const noise=seed/1073741824-1;
        low=low*.84+noise*.16;
        if(kind==='steps'){
            const p=t%.5;
            data[i]=(low+Math.sin(TAU*(t<.5?95:78)*p)*.36)*Math.exp(-p*24)*Math.min(1,p*160);
        }else if(kind==='airplane'){
            const jet=Math.sin(TAU*198*t+.5*Math.sin(TAU*2*t));
            data[i]=(.19*noise+.38*low+.055*jet)*(.82-.18*Math.cos(TAU*t));
        }else if(kind==='arrival'){
            const p=Math.max(0,t-.15);
            data[i]=.48*(Math.sin(TAU*660*t)*Math.exp(-t*10)+Math.sin(TAU*990*p)*Math.exp(-p*8))*Math.min(1,(.6-t)*24);
        }else{
            data[i]=.19*Math.sin(TAU*67*t+.6*Math.sin(TAU*4*t))+.1*Math.sin(TAU*134*t)+.21*low;
        }
    }
    return data;
}
function travelAudio(config,urls){
    let audio,motor,bell,failed=false;
    const buffers=new Map();
    function stopMotor(){if(motor){motor.stop();motor.disconnect();motor=null;}}
    function silence(){stopMotor();stopClip();spoken=-1;if(bell){bell.stop();bell.disconnect();bell=null;}}
    function start(kind,volume,loop){
        if(failed)return;
        try{
            audio??=new AudioContext();
            if(audio.state==='suspended')audio.resume().catch(()=>config.onSoundBlocked?.());
            if(!buffers.has(kind)){
                const data=travelSamples(kind),buffer=audio.createBuffer(1,data.length,22050);
                buffer.getChannelData(0).set(data);buffers.set(kind,buffer);
            }
            const node=audio.createBufferSource(),level=audio.createGain();
            node.buffer=buffers.get(kind);node.loop=loop;level.gain.value=volume;
            node.connect(level);level.connect(audio.destination);
            node.onended=()=>{node.disconnect();level.disconnect();if(node===bell)bell=null;};
            node.start();return node;
        }catch{failed=true;config.onSoundBlocked?.();}
    }
    let clip=null,spoken=-1;
    function stopClip(){
        if(!clip)return;
        clip.onerror=null;clip.pause();clip.removeAttribute('src');clip=null;
    }
    function announce(key,offset,volume){
        stopClip();
        try{
            const url=config.resolveRecording?config.resolveRecording(key):config.preparedAudioSource?.(urls.get(key)||key)||key;
            if(!url)throw Error('Missing recording');
            const item=clip=new Audio();
            item.volume=volume;
            const warn=()=>{if(clip===item)config.onSoundBlocked?.();};
            item.onerror=warn;item.src=url;
            if(offset>.08)item.currentTime=offset;
            item.play().catch(warn);
        }catch{config.onSoundBlocked?.();}
    }
    function sync(plan,t,last,soft){
        const {c,visits}=plan,level=c.volume*(soft ? .45:1);
        if(t<last)silence();
        const info=travelPose(plan,t,state);
        if(!plan.length||t<0||t>=c.duration||info.waiting||!level||c.sound==='off')stopMotor();
        else if(!motor)motor=start(c.sound,level,true);
        const s=visits[info.visit];
        if(!info.visit||!s)return;
        const elapsed=t-s.arrive;
        // A slow frame can span a short recording. Trigger crossed cues once
        // from the beginning, but do not replay skipped stops after a large seek.
        const crossed=last<s.arrive&&elapsed>=0&&t-last<1.5;
        if(level&&c.arrival&&crossed){
            if(bell)bell.stop();
            bell=start('arrival',level,false);
        }
        if(s.origin.recording&&spoken!==info.visit&&(crossed||elapsed>=0&&elapsed<s.origin.clipSeconds)){
            spoken=info.visit;
            announce(s.origin.recording,crossed&&elapsed>=s.origin.clipSeconds?0:elapsed,soft ? .65:1);
        }
    }
    const state={};
    return {sync,silence,close(){silence();buffers.clear();audio?.close().catch(()=>{});audio=null;}};
}

export function mount(canvas,ctx,config={}){
    const doc=canvas.ownerDocument||document,preview=config.travelPreview===true;
    const clock=preview?null:config.playbackClock;
    const calm=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    // The player expands project paths before mounting. Keep those URLs
    // runtime-only, separate from the portable audio/<file> references.
    const urls=new Map();
    let initial=config;
    if(config.preparedAudioSource&&Array.isArray(config.points)){
        initial={...config,points:config.points.slice(0,MAX_POINTS).map(p=>{
            const src=p?.recording;
            if(typeof src!=='string'||!src.includes('/audio/'))return p;
            const key=localAnnouncement(src.slice(src.lastIndexOf('/audio/')+1).split(/[?#]/)[0]);
            if(key)urls.set(key,src);
            return {...p,recording:key};
        })};
    }
    const sound=travelAudio(config,urls),pendingImages=new Set(),pose={},tiles=new Map();
    let settings=travelSettings(initial),plan,source,picture;
    let pending=1+(config.imgSrc2?1:0),ready=false,disposed=false;
    let frame=null,timer=null,time=0,playing=false,epoch=0,last=-Infinity,previous=-1,hiddenAt=null;
    const end=()=>settings.startDelay+settings.duration;
    function releasePlan(){
        if(plan)for(const s of plan.stops)if(s.tag)s.tag.width=s.tag.height=1;
        plan=null;
    }
    function prepare(next){
        settings=travelSettings(next);
        if(!ready)return;
        releasePlan();
        plan=travelPlan(settings,canvas.width,canvas.height);
        prepareRoute(doc,plan,canvas.width,canvas.height);
        for(const id of new Set([settings.kind,...plan.visits.map(v=>v.kind)])){
            if(!tiles.has(id))tiles.set(id,id==='custom'&&picture?picture:travelerTile(doc,id==='custom'?'plane':id));
        }
    }
    function draw(t,editing=false){
        if(!ready||disposed)return;
        time=clamp(t,0,end());
        paintJourney(ctx,source,tiles,plan,time,editing,calm,pose);
        config.onTravelTime?.(time,playing);
    }
    function cancel(){
        if(frame!==null)cancelAnimationFrame(frame);
        if(timer!==null)clearTimeout(timer);
        frame=timer=null;
    }
    function wake(){timer=null;schedule();}
    function schedule(wait=0){
        if(!ready||!playing||disposed||doc.hidden||frame!==null||timer!==null)return;
        if(wait>.04)timer=setTimeout(wake,1000*Math.min(clock ? .12:60,wait));
        else frame=requestAnimationFrame(tick);
    }
    function fit(){
        if(!settings.fitSlide||!clock)return;
        const duration=clock.getDuration?.(true);
        if(Number.isFinite(duration)&&duration>0){
            const target=Math.max(.25,duration-settings.startDelay);
            if(Math.abs(target-settings.duration)>.001)prepare({...settings,duration:target});
        }
    }
    function tick(now){
        frame=null;
        if(disposed||!playing||doc.hidden)return;
        if(now-last<1000/FPS-.5){schedule();return;}
        last=now;
        if(clock?.isRunning?.()===false){sound.silence();schedule(.1);return;}
        fit();
        const t=clock?.getTime?clock.getTime(now,true):(now-epoch)/1000;
        const local=t-settings.startDelay;
        if(local<0){
            if(previous>=0){sound.silence();draw(t);}
            previous=local;time=Math.max(0,t);config.onTravelTime?.(time,true);
            schedule(preview?0:-local);return;
        }
        if(!calm)sound.sync(plan,local,previous,clock?.isNarrating?.());
        const done=t>=end(),stop=plan.visits[pose.visit];
        const cameraMoving=settings.follow&&(local<=plan.camera.in||local>=settings.duration-plan.camera.out);
        const marking=stop&&stop.effect!=='none'&&previous<stop.arrive+.7;
        const unchanged=previous>=0&&!done&&local>=previous&&(calm||
            (pose.waiting&&local<stop.depart&&!cameraMoving&&!marking));
        previous=local;
        if(done)playing=false;
        if(!unchanged)draw(t);
        else{time=t;config.onTravelTime?.(time,true);}
        if(done)return;
        const hold=pose.waiting&&!cameraMoving&&!marking?plan.visits[pose.visit].depart-local:0;
        const wait=calm?end()-time:settings.follow?Math.min(hold,settings.duration-plan.camera.out-local):hold;
        schedule(preview?0:wait);
    }
    function play(offset=0){
        if(disposed||!ready)return;
        cancel();sound.silence();fit();playing=true;last=-Infinity;
        const wait=clock||preview?0:bound(config.playbackStartDelayMs,0,60000,0);
        epoch=performance.now()-offset*1000+wait;
        previous=offset-settings.startDelay-.00001;
        draw(offset);
        if(preview&&!doc.hidden){
            sound.sync(plan,offset-settings.startDelay,previous,false);
            previous=offset-settings.startDelay;
        }
        if(calm&&!settings.startDelay&&settings.keepFinal){playing=false;return;}
        schedule(!preview&&!clock?settings.startDelay+wait/1000-offset:0);
    }
    function pause(){
        cancel();playing=false;sound.silence();config.onTravelTime?.(time,false);
    }
    function visibility(){
        if(doc.hidden){hiddenAt=performance.now();cancel();sound.silence();}
        else{
            if(hiddenAt!==null)epoch+=performance.now()-hiddenAt;
            hiddenAt=null;schedule();
        }
    }
    function loaded(image,custom){
        if(disposed)return;
        const w=image?.naturalWidth||image?.width||960,h=image?.naturalHeight||image?.height||540;
        if(custom){
            if(image){
                const f=Math.min(1,300/Math.max(w,h));
                picture=surface(doc,Math.max(1,Math.floor(w*f)),Math.max(1,Math.floor(h*f)));
                picture.getContext('2d').drawImage(image,0,0,picture.width,picture.height);
            }
        }else{
            const size=travelSize(w,h);
            canvas.width=size.width;canvas.height=size.height;source=surface(doc,size.width,size.height);
            if(image)source.getContext('2d').drawImage(image,0,0,source.width,source.height);
        }
        if(!image)config.onError?.(custom);
        if(--pending)return;
        ready=true;prepare(settings);config.onResize?.(canvas);
        if(preview)draw(settings.startDelay,true);else play();
        config.onTransparentFrame?.();config.onReady?.();
    }
    function acquire(url,custom){
        if(!url){loaded(null,custom);return;}
        const resource=createEffectImage(config,url),image=resource.image;
        if(!image||resource.isPreloaded){loaded(image,custom);return;}
        pendingImages.add(image);
        const finish=ok=>{
            image.onload=image.onerror=null;pendingImages.delete(image);loaded(ok?image:null,custom);
        };
        image.onload=()=>finish(true);image.onerror=()=>finish(false);image.src=url;
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;playing=false;ready=false;cancel();sound.close();releasePlan();
        doc.removeEventListener('visibilitychange',visibility);
        for(const image of pendingImages)image.onload=image.onerror=null;
        pendingImages.clear();
        for(const el of [source,picture,...tiles.values()])if(el)el.width=el.height=1;
        tiles.clear();source=picture=null;
    }
    cleanup.update=next=>{
        if(disposed)return;
        pause();prepare(next);draw(settings.startDelay,true);
    };
    cleanup.play=play;cleanup.pause=pause;
    cleanup.seek=t=>{if(!disposed&&ready){pause();draw(t);}};
    cleanup.getDiagnostics=()=>({pixels:ready?2*source.width*source.height+
        [...new Set([...tiles.values(),picture])].reduce((n,s)=>n+(s?s.width*s.height:0),0)+plan.stops.reduce((n,s)=>n+(s.tag?224*40:0),0):0,
        playing,frameScheduled:frame!==null,timerScheduled:timer!==null});
    doc.addEventListener('visibilitychange',visibility);
    acquire(config.imgSrc||config.layerImageSrc,false);
    if(config.imgSrc2)acquire(config.imgSrc2,true);
    return cleanup;
}
