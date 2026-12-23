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
        if (points.length) result.push({
            tool:stroke.tool, color:inkColor(stroke.color),
            width:clamp(stroke.width,1,100,6),points
        });
    }
    return result;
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
                const smooth=[first];
                for (let i=1;i<pts.length-1;i++) {
                    const a=pts[i-1],b=pts[i],c=pts[i+1];
                    smooth.push([(a[0]+6*b[0]+c[0])/8,(a[1]+6*b[1]+c[1])/8]);
                }
                smooth.push(last); paths=[smooth];
            }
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
    return {tool:s.tool,color:s.color,width,length,segments,path,first,mirror:(x+u)/2>w*.81,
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

export function mount(canvas,ctx,config) {
    const preview=config.drawingPreview===true;
    const image=createEffectImage(config,config.imgSrc);
    let bg,ink,pen,hand,alive=true,ready=false,frame=null;
    let shapes=[],weight=0,completed=0,duration=5,delay=0,showHand=false;
    let epoch=null,hiddenAt=null,previous=-Infinity,lastTime=-1;
    let pending=config,position=preview?Infinity:0;

    function update(cfg) {
        if (!alive) return;
        pending=cfg;
        if (!ready) return;
        duration=plannerEffectDuration(cfg) || clamp(cfg.duration,.1,86400,5);
        delay=clamp(cfg.startDelay,0,86400,0);
        showHand=cfg.showHand===true;
        if (showHand && !hand) hand=handSprite();
        const strokes=drawingStrokes(cfg.strokes);
        shapes=strokes.map(s=>strokeGeometry(s,canvas.width,canvas.height));
        weight=0;
        for (const shape of shapes) { shape.at=weight; weight+=shape.weight; }
        completed=0;
        pen.clearRect(0,0,canvas.width,canvas.height);
    }

    function drawStroke(g,s,fraction,withHand=false) {
        if (fraction<=0) return;
        g.save();
        g.globalCompositeOperation=s.tool==='eraser'?'destination-out':'source-over';
        g.globalAlpha=s.tool==='marker' ? .42 : 1;
        g.lineWidth=s.width;
        g.lineJoin='round'; g.lineCap='round';
        g.strokeStyle=g.fillStyle=s.color;
        let x=s.first[0],y=s.first[1];
        if (s.length===0) {
            g.beginPath();g.arc(x,y,s.width/2,0,2*Math.PI);g.fill();
        } else if (fraction>=1 && !withHand) {
            g.stroke(s.path);
        } else {
            const distance=fraction*s.length;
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
        if (withHand) {
            const scale=Math.min(canvas.width,canvas.height)/800;
            g.save(); g.translate(x,y);
            if (s.tool==='eraser') {
                g.lineWidth=2*scale;g.strokeStyle='#273146';
                g.beginPath();g.arc(0,0,s.width/2,0,Math.PI*2);g.stroke();
                g.strokeStyle='#fff';g.lineWidth=scale;g.stroke();
            } else {
                g.scale(s.mirror?-scale:scale,scale);
                g.drawImage(hand,-4,-68,220,200);
            }
            g.restore();
        }
    }

    // Only the current stroke changes. Cache finished strokes separately from
    // the photo, so an eraser can never remove pixels from the source image.
    function paint(seconds) {
        position=seconds;
        if (!alive || !ready) return;
        const elapsed=Math.max(0,seconds-delay);
        const target=seconds>=duration+delay?weight:weight*elapsed/duration;
        if (completed && shapes[completed-1].at+shapes[completed-1].weight>target) {
            pen.clearRect(0,0,canvas.width,canvas.height);
            completed=0;
        }
        while (completed<shapes.length && shapes[completed].at+shapes[completed].weight<=target) {
            drawStroke(pen,shapes[completed++],1);
        }
        ctx.save();
        ctx.clearRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(ink,0,0);
        const active=shapes[completed];
        if (active) drawStroke(ctx,active,(target-active.at)/active.weight,showHand);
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
