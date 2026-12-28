// Draw & Annotate. The registered effect ID stays "highlight".
import { createEffectImage, plannerEffectDuration } from './effect-media.js';

const tools = ['pen','marker','arrow','underline','ellipse','rectangle','check','cross','eraser'];
const clamp = (n,min,max,fallback) => Number.isFinite(+n) ? Math.max(min,Math.min(max,+n)) : fallback;
const coordinate = n => Math.round(clamp(n,0,1,0)*100000)/100000;
const inkColor = v => /^#[a-f0-9]{6}$/i.test(v) ? v : '#ed394f';

export function drawingSize(w,h) {
    w=clamp(w,1,1e7,1600);
    h=clamp(h,1,1e7,900);
    const scale=Math.min(1,Math.sqrt(2073600/(w*h)),8192/w,8192/h);
    return {width:Math.max(1,Math.floor(w*scale)),height:Math.max(1,Math.floor(h*scale))};
}

// A stroke is either a sampled gesture or two corners of a geometric shape.
// Storing coordinates as fractions keeps annotations aligned at any resolution.
export function drawingStrokes(items) {
    if (!Array.isArray(items)) return [];
    const result=[];
    for (const stroke of items.slice(0,120)) {
        if (!tools.includes(stroke?.tool) || !Array.isArray(stroke.points)) continue;
        const points=[];
        for (const p of stroke.points.slice(0,480)) {
            if (Array.isArray(p) && p.length>=2) points.push([coordinate(p[0]),coordinate(p[1])]);
        }
        if(!points.length)continue;
        const item={tool:stroke.tool,color:inkColor(stroke.color),width:clamp(stroke.width,1,100,6),points};
        if(Number.isFinite(stroke.drawAt))item.drawAt=clamp(stroke.drawAt,0,172800,0);
        if(Number.isFinite(stroke.drawDuration))item.drawDuration=clamp(stroke.drawDuration,.04,86400,.5);
        if(Number.isFinite(stroke.autoDuration))item.autoDuration=clamp(stroke.autoDuration,.04,.99,.5);
        if(Number.isFinite(stroke.slotDuration))item.slotDuration=clamp(stroke.slotDuration,.000001,86400,.5);
        if(Number.isInteger(stroke.inkOrder)&&stroke.inkOrder>=0&&stroke.inkOrder<120)item.inkOrder=stroke.inkOrder;
        if(stroke.natural===true)item.natural=true;
        if(Number.isFinite(stroke.rotation)&&stroke.rotation)item.rotation=clamp(stroke.rotation,-180,180,0);
        if(['fade','erase'].includes(stroke.finish)){
            item.finish=stroke.finish;
            item.linger=clamp(stroke.linger,0,86400,.5);
        }
        result.push(item);
    }
    return result;
}

export function drawingBox(stroke) {
    let left=1,top=1,right=0,bottom=0;
    for(const [x,y] of stroke.points){
        left=Math.min(left,x);right=Math.max(right,x);
        top=Math.min(top,y);bottom=Math.max(bottom,y);
    }
    if(stroke.tool==='underline')top=bottom=stroke.points[0][1];
    return {x:(left+right)/2,y:(top+bottom)/2,width:right-left,height:bottom-top};
}

// Once a drawing crosses an eraser, preserve the original ink stack
// independently of the sequence in which the drawings appear.
export function drawingInkOrder(strokes){
    return strokes.map((_,i)=>i).sort((a,b)=>(strokes[a].inkOrder??120)-(strokes[b].inkOrder??120));
}

// Moving a drawing pins its neighbors to their existing slide times.
// Dropping onto an occupied start uses that slot, rotating the intervening
// drawings through the vacated slots without creating simultaneous starts.
export function moveDrawing(strokes,steps,from,at){
    const slots=steps.map(s=>s.at);
    const occupied=slots.findIndex(t=>Math.abs(t-at)<1e-7);
    const order=strokes.map((_,i)=>i);
    order.splice(from,1);
    let to=occupied;
    if(to===-1){
        to=order.filter(i=>steps[i].at<at).length;
        slots.splice(from,1);
        slots.splice(to,0,at);
    }
    order.splice(to,0,from);
    const crossed=strokes.slice(Math.min(from,to),Math.max(from,to)+1);
    const keepInk=from!==to&&crossed.some(s=>s.tool==='eraser');
    const stack=keepInk?drawingInkOrder(strokes):null;
    const items=order.map((i,j)=>{
        const s=strokes[i];
        const item={...s,drawAt:slots[j],slotDuration:s.slotDuration??(steps[i].end-steps[i].at)};
        if(stack)item.inkOrder=stack.indexOf(i);
        return item;
    });
    return {items,selected:to};
}

// Explicit starts divide the slide clock into intervals. After a move,
// fit even a manual duration into its new slot, keeping the requested
// value for later moves. Legacy drawings retain length-based timing.
export function drawingSchedule(strokes,weights,delay,duration) {
    const steps=[],end=delay+duration,n=strokes.length;
    let conflict=false,first=0,start=delay;
    const flexibleTime=s=>s.slotDuration!=null ? (s.drawDuration??s.autoDuration??s.slotDuration)
        : s.drawDuration==null ? s.autoDuration : undefined;
    const legacyFloor=Math.min(.04,duration/(n||1));
    const floor=strokes.some(s=>s.slotDuration!=null) ? .000001 :
        strokes.some(s=>flexibleTime(s)!=null) ? Math.min(.001,legacyFloor) : legacyFloor;
    while(first<n){
        let next=first+1;
        while(next<n&&strokes[next].drawAt==null)next++;
        const requested=strokes[first].drawAt??start;
        start=Math.max(start,Math.min(requested,end-(n-first)*floor));
        if(Math.abs(start-requested)>1e-6)conflict=true;
        const stop=next===n?end:Math.max(start+(next-first)*floor,Math.min(strokes[next].drawAt,end-(n-next)*floor));
        if(next<n&&Math.abs(stop-strokes[next].drawAt)>1e-6)conflict=true;
        let fixed=0,preferred=0,quickCount=0,weight=0,legacyCount=0;
        for(let i=first;i<next;i++){
            const s=strokes[i];
            const preferredTime=flexibleTime(s);
            if(preferredTime!=null){preferred+=preferredTime;quickCount++;}
            else if(s.drawDuration!=null)fixed+=s.drawDuration;
            else {weight+=weights[i];legacyCount++;}
        }
        const last=strokes[next-1],span=stop-start;
        const minimum=legacyCount*legacyFloor+quickCount*floor;
        // Reserve the final hold and exit without squeezing a short
        // automatic stroke to a dot. Legacy sequences keep the old reserve.
        const free=Math.max(0,span-fixed);
        const drawingRoom=Math.max(minimum,Math.min(free/2,preferred));
        const reserve=last.finish&&next===n?Math.min(last.linger+.5,Math.max(0,free-drawingRoom)):0;
        const room=span-reserve;
        const scale=fixed?Math.min(1,Math.max(0,room-minimum)/fixed):1;
        if(scale<1-1e-6)conflict=true;
        const available=room-fixed*scale;
        const legacyMinimum=Math.min(legacyCount*legacyFloor,Math.max(0,available-quickCount*floor));
        const quickTime=Math.min(preferred,Math.max(0,available-legacyMinimum));
        const quickScale=preferred?quickTime/preferred:1;
        let at=start;
        for(let i=first;i<next;i++){
            const s=strokes[i];
            const preferredTime=flexibleTime(s);
            const length=preferredTime!=null?preferredTime*quickScale:
                s.drawDuration!=null?s.drawDuration*scale:(available-quickTime)*weights[i]/weight;
            let done=Math.min(stop,at+length);
            if(s.finish&&s.slotDuration!=null)done=Math.min(done,end-Math.min(.04,(end-at)/2));
            const exitStart=s.finish?Math.max(done,Math.min(done+s.linger,end-.5)):end;
            if(s.finish&&s.slotDuration==null&&end-done<.04-1e-6)conflict=true;
            steps.push({at,end:done,exitStart,exitEnd:Math.min(end,exitStart+.5)});
            at=done;
        }
        first=next;start=stop;
    }
    return {steps,conflict};
}

function strokeGeometry(s,w,h) {
    const pts=s.points.map(p=>[p[0]*w,p[1]*h]);
    const first=pts[0], last=pts[pts.length-1];
    const [x,y]=first, [u,v]=last;
    const dx=u-x, dy=v-y;
    const unit=Math.max(w,h)/1000;
    const width=s.width*unit;
    let paths=[pts];
    switch (s.tool) {
        case 'underline': paths=[[first,[u,y]]]; break;
        case 'rectangle': paths=[[first,[u,y],last,[x,v],first]]; break;
        case 'ellipse': {
            const ring=[];
            for (let i=0;i<=96;i++) {
                const angle=i*Math.PI/48;
                ring.push([x+dx*(1+Math.sin(angle))/2,y+dy*(1-Math.cos(angle))/2]);
            }
            paths=[ring]; break;
        }
        case 'arrow': {
            const a=Math.atan2(dy,dx), length=Math.min(Math.hypot(dx,dy)*.42,Math.max(22*unit,4*width));
            const wing=angle=>[u-length*Math.cos(angle),v-length*Math.sin(angle)];
            paths=[[first,last],[wing(a-.55),last,wing(a+.55)]];
            break;
        }
        case 'check':
        case 'cross': {
            const left=Math.min(x,u),right=Math.max(x,u),top=Math.min(y,v),bottom=Math.max(y,v);
            paths=s.tool==='check'
                ? [[[left,top+.52*(bottom-top)],[left+.34*(right-left),bottom],[right,top]]]
                : [[[left,top],[right,bottom]],[[right,top],[left,bottom]]];
            break;
        }
        default:
            // Light corner smoothing for handwriting without shifting the endpoints.
            if (pts.length>2) {
                let line=pts;
                for(let pass=0;pass<(s.natural?2:1);pass++){
                    const smooth=[first],k=s.natural?2:6;
                    for(let i=1;i<line.length-1;i++){
                        const a=line[i-1],b=line[i],c=line[i+1];
                        smooth.push([(a[0]+k*b[0]+c[0])/(k+2),(a[1]+k*b[1]+c[1])/(k+2)]);
                    }
                    smooth.push(last);line=smooth;
                }
                paths=[line];
            }
    }
    if(s.rotation){
        const box=drawingBox(s),cx=box.x*w,cy=box.y*h;
        const angle=s.rotation*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
        paths=paths.map(line=>line.map(([x,y])=>[
            cx+(x-cx)*cos-(y-cy)*sin,cy+(x-cx)*sin+(y-cy)*cos
        ]));
    }
    let length=0;
    const segments=[];
    const path=new Path2D();
    for (const line of paths) {
        let [a,b]=line[0];
        path.moveTo(a,b);
        for (let i=1;i<line.length;i++) {
            const [c,d]=line[i],distance=Math.hypot(c-a,d-b);
            if (distance>0) {
                segments.push({x:a,y:b,dx:c-a,dy:d-b,move:i===1,at:length,distance});
                length+=distance;
                path.lineTo(c,d);
            }
            a=c; b=d;
        }
    }
    return {tool:s.tool,color:s.color,width,length,segments,path,first:paths[0][0],natural:s.natural,finish:s.finish,mirror:(x+u)/2>w*.81,
        weight:Math.max(40*unit,length)+25*unit};
}

function canvasOf(w,h) {
    const c=document.createElement('canvas');
    c.width=w; c.height=h;
    return c;
}

// Original, locally drawn hand and pencil. The tip is at (0,0).
function handSprite() {
    const canvas=canvasOf(440,400), g=canvas.getContext('2d');
    g.scale(2,2); g.translate(4,68);
    g.lineJoin='round'; g.lineCap='round';
    function shape(path,fill,outline='#542f36',width=2) {
        const p=new Path2D(path);
        g.fillStyle=fill; g.fill(p);
        if (outline) {g.lineWidth=width;g.strokeStyle=outline;g.stroke(p);}
    }
    shape('M45 4 Q60 -14 86 -7 Q113 -4 130 22 L174 56 L142 101 L112 81 Q88 76 73 66 L42 51 Q30 40 45 33 L36 22 Q31 13 45 4Z','#e59769');
    shape('M45 14 Q63 10 87 31 L99 40 Q103 53 90 56 L61 38 L40 26 Q35 18 45 14Z','#f1aa7d');
    shape('M51 31 L80 48 Q91 60 75 64 L44 47 Q35 39 51 31Z','#ffbd8c');
    g.save(); g.rotate(-.47);
    shape('M1 0 L23 -8 H142 Q150 -8 150 0 Q150 8 142 8 H23Z','#ffcc52','#29324a');
    shape('M24 3 H136 V7 H24Z','#e88825',null);
    shape('M1 0 L23 -8 L26 0 L23 8Z','#ffe2ae','#29324a',1.4);
    shape('M1 0 L9 -3 L9 3Z','#29324a',null);
    shape('M136 -8 H145 Q154 0 145 8 H136Z','#ff7771','#29324a',1.5);
    shape('M127 -8 H136 V8 H127Z','#d7e6ed','#29324a',1.5);
    g.restore();
    shape('M130 27 Q117 1 100 -14 Q84 -28 66 -29 L40 -27 Q24 -25 25 -11 Q27 1 40 -1 L63 -7 L83 13 Q98 36 118 40Z','#ffbf91');
    shape('M80 36 Q68 17 53 14 L31 8 Q20 2 28 -8 Q33 -15 48 -10 L79 -3 Q98 3 105 24 Q110 48 130 49 L159 72 L139 96 L108 78 Q95 76 78 63','#ffc295',null);
    const curve=new Path2D('M80 36 Q68 17 53 14 L31 8 Q20 2 28 -8 Q33 -15 48 -10 L79 -3 Q98 3 105 24');
    g.strokeStyle='#542f36';g.lineWidth=2;g.stroke(curve);
    shape('M29 -6 Q36 -13 48 -6 L45 4 Q29 6 29 -6Z','#ffdfc5','#cf866d',1);
    shape('M139 94 L170 49 L207 73 L175 122Z','#3574cb','#172c51',2.5);
    shape('M138 93 L168 49 L177 55 L147 100Z','#91d3ff','#172c51',1.5);
    return canvas;
}

function drawInstrument(g,name,color) {
    g.rotate(-.65);
    g.lineWidth=1.6;g.strokeStyle='#263349';
    function shape(d,fill){
        const p=new Path2D(d);g.fillStyle=fill;g.fill(p);g.stroke(p);
    }
    if(name==='marker'){
        shape('M0 0L16 -8H32V8H16Z',color);
        shape('M24 -12H126Q134 -12 134 0T126 12H24Z','#e7edf4');
        shape('M95 -12H126Q134 -12 134 0T126 12H95Z',color);
    } else if(name==='chalk'){
        shape('M0 -4L6 -10H76L80 -7V7L73 10H6L0 5Z',color);
        g.fillStyle='#ffffff85';g.fillRect(8,-7,65,4);
    } else {
        shape('M0 0L24 -9H146Q158 0 146 9H24Z','#ffca55');
        shape('M0 0L24 -9V9Z','#ffe7bd');
        shape('M0 0L9 -3V3Z','#30384a');
        shape('M127 -9H146Q158 0 146 9H127Z','#ef8487');
        g.fillStyle='#d79029';g.fillRect(25,3,100,4);
    }
}

export function mount(canvas,ctx,config) {
    const preview=config.drawingPreview===true;
    const image=createEffectImage(config,config.imgSrc);
    let bg,ink,pen,hand,alive=true,ready=false,frame=null;
    let shapes=[],completed=0,duration=5,delay=0,instrument='none',scheduleInfo={steps:[]},dynamic=false;
    let inkOrder=[],layered=false;
    let epoch=null,hiddenAt=null,previous=-Infinity,lastTime=-1;
    let pending=config,position=preview?Infinity:0;

    function update(cfg) {
        if (!alive) return;
        pending=cfg;
        if (!ready) return;
        duration=plannerEffectDuration(cfg) || clamp(cfg.duration,.1,86400,5);
        delay=clamp(cfg.startDelay,0,86400,0);
        instrument=['pencil','marker','chalk','hand','none'].includes(cfg.instrument)?cfg.instrument:cfg.showHand?'hand':'none';
        if(instrument==='hand'&&!hand)hand=handSprite();
        const strokes=drawingStrokes(cfg.strokes);
        shapes=strokes.map(s=>strokeGeometry(s,canvas.width,canvas.height));
        scheduleInfo=drawingSchedule(strokes,shapes.map(s=>s.weight),delay,duration);
        dynamic=strokes.some(s=>s.finish);
        inkOrder=drawingInkOrder(strokes);
        layered=inkOrder.some((i,j)=>i!==j);
        completed=0;
        pen.clearRect(0,0,canvas.width,canvas.height);
    }

    function drawStroke(g,s,fraction,withHand=false,opacity=1) {
        if (fraction<=0) return;
        g.save();
        g.globalCompositeOperation=s.tool==='eraser'?'destination-out':'source-over';
        g.globalAlpha=opacity*(s.tool==='marker' ? .42:1);
        g.lineWidth=s.width;
        g.lineJoin='round'; g.lineCap='round';
        g.strokeStyle=g.fillStyle=s.color;
        let x=s.first[0],y=s.first[1];
        if (s.length===0) {
            g.beginPath();g.arc(x,y,s.width/2,0,2*Math.PI);g.fill();
        } else if (fraction>=1 && !withHand) {
            g.stroke(s.path);
        } else {
            const progress=s.natural?fraction-.65*Math.sin(2*Math.PI*fraction)/(2*Math.PI):fraction;
            const distance=progress*s.length;
            g.beginPath();
            for (const part of s.segments) {
                if (part.move) g.moveTo(part.x,part.y);
                const f=Math.min(1,(distance-part.at)/part.distance);
                x=part.x+part.dx*f; y=part.y+part.dy*f;
                g.lineTo(x,y);
                if (f<1) break;
            }
            g.stroke();
        }
        g.restore();
        if(withHand)return {s,x,y};
    }
    function drawTip(g,tip){
        if(tip){
            const {s,x,y}=tip;
            const scale=Math.min(canvas.width,canvas.height)/800;
            g.save(); g.translate(x,y);
            if (s.tool==='eraser') {
                g.lineWidth=2*scale;g.strokeStyle='#273146';
                g.beginPath();g.arc(0,0,s.width/2,0,Math.PI*2);g.stroke();
                g.strokeStyle='#fff';g.lineWidth=scale;g.stroke();
            } else {
                g.scale(s.mirror?-scale:scale,scale);
                if(instrument==='hand')g.drawImage(hand,-4,-68,220,200);
                else drawInstrument(g,instrument,s.color);
            }
            g.restore();
        }
    }

    // Cache finished permanent strokes separately from the photo. An
    // eraser can never remove pixels from the source image.
    function paint(seconds) {
        position=seconds;
        if (!alive || !ready) return;
        const edit=seconds===Infinity&&preview;
        const steps=scheduleInfo.steps;
        ctx.save();
        ctx.clearRect(0,0,canvas.width,canvas.height);
        // Keep the original fast path for permanent ink. When strokes leave,
        // recompose cached paths in their original order, including erasers.
        const complete=!dynamic&&seconds>=steps.at(-1)?.end;
        if((layered||dynamic)&&!edit&&!complete){
            let tip;
            for(const i of inkOrder){
                const s=shapes[i],t=steps[i];
                if(seconds<t.at)continue;
                const drawing=seconds<t.end;
                let fraction=drawing?(seconds-t.at)/(t.end-t.at):1,opacity=1;
                if(s.finish&&seconds>=t.exitStart){
                    if(seconds>=t.exitEnd)continue;
                    const left=(t.exitEnd-seconds)/(t.exitEnd-t.exitStart);
                    if(s.finish==='fade')opacity=left;
                    else fraction=left;
                }
                tip=drawStroke(ctx,s,fraction,drawing&&instrument!=='none',opacity)||tip;
            }
            drawTip(ctx,tip);
        } else {
            if(completed&&steps[completed-1].end>seconds){
                pen.clearRect(0,0,canvas.width,canvas.height);
                completed=0;
            }
            while(completed<shapes.length&&steps[completed].end<=seconds){
                drawStroke(pen,shapes[inkOrder[completed++]],1);
            }
            ctx.drawImage(ink,0,0);
            const active=shapes[completed],t=steps[completed];
            if(active&&seconds>=t.at)drawTip(ctx,drawStroke(ctx,active,(seconds-t.at)/(t.end-t.at),instrument!=='none'));
        }
        ctx.globalCompositeOperation='destination-over';
        ctx.drawImage(bg,0,0);
        ctx.restore();
    }

    function schedule() {
        if (alive && frame===null && !document.hidden) frame=requestAnimationFrame(tick);
    }
    function tick(now) {
        frame=null;
        if (!alive || document.hidden) return;
        epoch??=now;
        if (now-previous<1000/30-.5) {schedule();return;}
        previous=now;
        const t=config.playbackClock?.getTime ? config.playbackClock.getTime(now) : (now-epoch)/1000;
        if (t!==lastTime && (t>=delay || lastTime>=delay)) paint(t);
        lastTime=t;
        if (t<duration+delay) schedule();
    }
    function cancel() {
        if (frame!==null) cancelAnimationFrame(frame);
        frame=null;
    }
    function visibility() {
        if (document.hidden) {hiddenAt=performance.now();cancel();}
        else {
            if (epoch!==null && hiddenAt!==null) epoch+=performance.now()-hiddenAt;
            hiddenAt=null;
            if (lastTime<duration+delay) schedule();
        }
    }
    function start() {
        if (!alive || ready) return;
        const img=config.imgSrc && image.image;
        const {width,height}=drawingSize(img?(img.naturalWidth||img.width):1600,img?(img.naturalHeight||img.height):900);
        canvas.width=width; canvas.height=height;
        bg=canvasOf(width,height);
        const base=bg.getContext('2d');
        if (img) base.drawImage(img,0,0,width,height);
        else {base.fillStyle='white';base.fillRect(0,0,width,height);}
        ink=canvasOf(width,height); pen=ink.getContext('2d');
        ready=true;update(pending);
        const reduced=!preview && globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        paint(reduced?Infinity:position);
        config.onResize?.(canvas);
        if (!preview && !reduced && shapes.length) {
            document.addEventListener('visibilitychange',visibility);
            schedule();
        }
    }
    if (!config.imgSrc || image.isPreloaded) start();
    else if (image.image) {
        image.image.onload=start;
        image.image.onerror=()=>{if (alive) config.onError?.();};
        image.image.src=config.imgSrc;
    }
    function stop() {
        if (!alive) return;
        alive=false;cancel();
        document.removeEventListener('visibilitychange',visibility);
        if (!image.isPreloaded && image.image) image.image.onload=image.image.onerror=null;
        for (const item of [bg,ink,hand]) if (item) item.width=item.height=1;
        shapes=[];bg=ink=pen=hand=null;
    }
    if (preview) {
        stop.update=update;
        stop.paint=paint;
        stop.schedule=()=>scheduleInfo;
        // Transform just the selected path during a drag. Committing or
        // cancelling rebuilds the schedule once, using the saved geometry.
        stop.transform=(index,stroke)=>{
            if(!alive||!ready||!shapes[index])return;
            shapes[index]=strokeGeometry(stroke,canvas.width,canvas.height);
            completed=0;
            pen.clearRect(0,0,canvas.width,canvas.height);
            paint(Infinity);
        };
        stop.hit=(x,y,pad)=>{
            pen.lineCap='round';pen.lineJoin='round';
            for(let j=inkOrder.length-1;j>=0;j--){
                const i=inkOrder[j];
                const s=shapes[i];
                pen.lineWidth=s.width+2*pad;
                if(pen.isPointInStroke(s.path,x,y)||(!s.length&&Math.hypot(x-s.first[0],y-s.first[1])<=pen.lineWidth/2))return i;
            }
            return -1;
        };
        // The editor keeps immutable, completed strokes while dragging.
        stop.draft=stroke=>{
            if (!alive || !ready) return;
            if (completed!==shapes.length) paint(Infinity);
            const s=drawingStrokes([stroke])[0];
            if (!s) return;
            ctx.clearRect(0,0,canvas.width,canvas.height);
            ctx.drawImage(ink,0,0);
            drawStroke(ctx,strokeGeometry(s,canvas.width,canvas.height),1);
            ctx.save();ctx.globalCompositeOperation='destination-over';ctx.drawImage(bg,0,0);ctx.restore();
        };
    }
    return stop;
}
