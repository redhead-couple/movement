import { createEffectImage, mountPlannerTimedEffect, plannerEffectDuration } from './effect-media.js';

function plannerUntimedMount(canvas, ctx, config) {
    let active = true;
    let animationId = null;
    let lastTime = performance.now();
    const mountTime = performance.now();

    let bgImage = null;
    let bgReady = false;

    const cfg = {
        imgSrc: '',
        symbol: '!',
        color: '#ffffff',
        opacity: 0.85,
        count: 90,
        speed: 1.2,
        size: 64,
        spread: 1.0,
        shape: 'tunnel',
        startDelay: 0,
        duration: 4,
        ...config
    };

    const particles = [];

    if (cfg.imgSrc) {
        const imageResource = createEffectImage(cfg, cfg.imgSrc);
        bgImage = imageResource.image;
        const backgroundReady = () => {
            if (!active) return;
            canvas.width = bgImage.width || 1920;
            canvas.height = bgImage.height || 1080;
            bgReady = true;
            if (typeof cfg.onResize === 'function') cfg.onResize(canvas);
        };
        if (imageResource.isPreloaded) {
            backgroundReady();
        } else {
            bgImage.crossOrigin = 'Anonymous';
            bgImage.onload = backgroundReady;
            bgImage.src = cfg.imgSrc;
        }
    } else {
        canvas.width = 1920;
        canvas.height = 1080;
        bgReady = true;
        if (typeof cfg.onResize === 'function') cfg.onResize(canvas);
    }

    function rand(min, max) {
        return Math.random() * (max - min) + min;
    }

    function pickShapeSeed(shape) {
        const side = Math.random() < 0.5 ? -1 : 1;
        if (shape === 'ring') {
            return {
                angle: rand(0, Math.PI * 2),
                radius: rand(0.75, 1.15),
                spin: rand(-0.3, 0.3)
            };
        }

        if (shape === 'spiral') {
            return {
                angle: rand(0, Math.PI * 2),
                radius: rand(0.45, 1.15),
                spin: rand(1.8, 3.8) * (Math.random() < 0.5 ? -1 : 1)
            };
        }

        if (shape === 'stream') {
            return {
                side,
                yBias: rand(-0.8, 0.8),
                bend: rand(0.15, 0.5)
            };
        }

        if (shape === 'cloud') {
            return {
                x: rand(-1, 1),
                y: rand(-1, 1)
            };
        }

        return {
            lane: rand(-1, 1),
            yBias: rand(-0.2, 1.0),
            curve: rand(0.15, 0.65) * (Math.random() < 0.5 ? -1 : 1)
        };
    }

    function spawnParticle(initialProgress = Math.random()) {
        return {
            progress: initialProgress,
            speedFactor: rand(0.75, 1.35),
            phase: rand(0, Math.PI * 2),
            seed: pickShapeSeed(cfg.shape)
        };
    }

    function syncParticleCount() {
        const target = Math.max(1, Math.floor(cfg.count));
        while (particles.length < target) particles.push(spawnParticle());
        while (particles.length > target) particles.pop();
    }

    function getParticlePosition(p, w, h) {
        const centerX = w * 0.5;
        const centerY = h * 0.5;
        const factor = Math.pow(1 - p.progress, 1.8);
        const spreadX = w * 0.48 * cfg.spread;
        const spreadY = h * 0.38 * cfg.spread;

        let x = centerX;
        let y = centerY;

        if (cfg.shape === 'cloud') {
            x += p.seed.x * spreadX * factor;
            y += p.seed.y * spreadY * factor;
        } else if (cfg.shape === 'tunnel') {
            const lane = p.seed.lane * spreadX;
            const roadCurve = p.seed.curve * spreadX * factor * 0.3;
            x += lane * factor + roadCurve;
            y += (0.15 + p.seed.yBias) * spreadY * factor;
        } else if (cfg.shape === 'spiral') {
            const angle = p.seed.angle + (1 - factor) * p.seed.spin * Math.PI * 2;
            const radiusX = spreadX * p.seed.radius * factor;
            const radiusY = spreadY * p.seed.radius * factor;
            x += Math.cos(angle) * radiusX;
            y += Math.sin(angle) * radiusY;
        } else if (cfg.shape === 'ring') {
            const angle = p.seed.angle + p.seed.spin * Math.PI * 2 * (1 - factor);
            const radiusX = spreadX * p.seed.radius * factor;
            const radiusY = spreadY * p.seed.radius * factor;
            x += Math.cos(angle) * radiusX;
            y += Math.sin(angle) * radiusY;
        } else if (cfg.shape === 'stream') {
            const sideX = p.seed.side * spreadX * (0.9 + 0.1 * factor);
            const bend = p.seed.side * p.seed.bend * spreadX * factor * 0.25;
            x += sideX * factor + bend;
            y += p.seed.yBias * spreadY * factor;
        }

        return { x, y, factor };
    }

    function drawBackground(w, h) {
        ctx.clearRect(0, 0, w, h);
        if (bgReady && bgImage?.src) {
            ctx.drawImage(bgImage, 0, 0, w, h);
        } else {
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, w, h);
        }
    }

    function loop(now) {
        if (!active) return;

        const delta = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;

        syncParticleCount();

        const w = canvas.width || 1920;
        const h = canvas.height || 1080;
        const symbolText = String(cfg.symbol || '!').slice(0, 1);
        const elapsed = (now - mountTime) / 1000;
        const delay = Math.max(0, cfg.startDelay);
        const duration = Math.max(0.1, cfg.duration);

        drawBackground(w, h);

        if (elapsed < delay) {
            animationId = requestAnimationFrame(loop);
            return;
        }

        for (let i = 0; i < particles.length; i++) {
            const p = particles[i];
            p.progress += delta * (cfg.speed / duration) * 1.2 * p.speedFactor;

            if (p.progress >= 1) {
                particles[i] = spawnParticle(0);
                continue;
            }

            const { x, y, factor } = getParticlePosition(p, w, h);
            const depthBoost = Math.pow(factor, 1.4);
            const drawSize = Math.max(4, cfg.size * (0.08 + depthBoost * 2.6));
            const alpha = Math.max(0, Math.min(1, cfg.opacity * (0.08 + depthBoost * 1.1)));

            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = cfg.color;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = `700 ${drawSize}px Arial, sans-serif`;
            ctx.fillText(symbolText, x, y);
            ctx.restore();
        }

        animationId = requestAnimationFrame(loop);
    }

    syncParticleCount();
    animationId = requestAnimationFrame(loop);

    return () => {
        active = false;
        if (animationId) cancelAnimationFrame(animationId);
    };
}

// Old Route slides continue to use the original perspective renderer above.
// Each expression is drawn once into a reusable local sprite.
const PIXELS=860000, FPS=30, MAX_SYMBOLS=96, TAU=2*Math.PI;
const bound=(v,min,max,fallback)=>Number.isFinite(v)?Math.max(min,Math.min(max,v)):fallback;
export const EXPRESSION_PRESETS=Object.freeze({
    question:{name:'Curious',color:'#ffca38',shape:'wiggle'},
    surprise:{name:'Surprise',color:'#ff644a',shape:'pop'},
    idea:{name:'Idea',color:'#ffdb4b',shape:'pop'},
    love:{name:'Love',color:'#fa4672',shape:'pulse'},
    thought:{name:'Thinking',color:'#fcfcff',shape:'float'},
    sleep:{name:'Sleep',color:'#94c5ff',shape:'float'},
    anger:{name:'Anger',color:'#ff5341',shape:'shake'},
    star:{name:'Excitement',color:'#ffcf30',shape:'bounce'},
    music:{name:'Music',color:'#b08aff',shape:'wiggle'},
    warning:{name:'Warning',color:'#ffbf26',shape:'pulse'},
    yes:{name:'Success',color:'#22c58c',shape:'bounce'},
    no:{name:'Mistake',color:'#f34858',shape:'shake'}
});
export const GROUP_STYLES=['rise','burst','tunnel','ring','spiral','stream','cloud'];
const styles=['pop','bounce','pulse','wiggle','shake','float',...GROUP_STYLES];
export function expressionText(v,limit=24){
    if(typeof v!=='string')return '';
    const clean=v.slice(0,256).replace(/[\u0000-\u001f\u007f]/g,' ');
    // Keep joined emoji, flags and combining accents intact.
    if(typeof Intl.Segmenter==='function'){
        const chunks=new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(clean);
        let text='',n=0;
        for(const item of chunks){if(n++===limit)break;text+=item.segment;}
        return text;
    }
    return Array.from(clean).slice(0,limit).join('');
}
export function expressionSettings(input={}){
    const v=input||{},preset=typeof v.preset==='string'&&Object.hasOwn(EXPRESSION_PRESETS,v.preset)?v.preset:'question';
    const d=EXPRESSION_PRESETS[preset],shape=styles.includes(v.shape)?v.shape:d.shape;
    return {expressionVersion:1,preset,kind:['text','custom'].includes(v.kind)?v.kind:'icon',
        style:['speech','thought','comic'].includes(v.style)?v.style:'plain',
        tipX:bound(v.tipX,0,1,null),tipY:bound(v.tipY,0,1,null),
        entrance:['none','fade','grow','bounce'].includes(v.entrance)?v.entrance:'pop',
        exit:['fade','shrink','pop','bounce','disappear'].includes(v.exit)?v.exit:'auto',
        settle:v.settle===true,sound:['pop','bell','success','surprise'].includes(v.sound)?v.sound:'off',
        volume:bound(v.volume,0,1,.4),at:bound(v.at,0,86400,0),until:bound(v.until,0,86400,0),
        arrangement:['together','manual'].includes(v.arrangement)?v.arrangement:'sequence',
        symbol:expressionText(v.symbol??'?',v.style&&v.style!=='plain'?64:24),shape,x:bound(v.x,0,1,.5),y:bound(v.y,0,1,.33),
        color:typeof v.color==='string'&&/^#[a-f\d]{6}$/i.test(v.color)?v.color:
            v.kind==='text'&&['speech','thought'].includes(v.style)?'#172039':d.color,
        size:bound(v.size,3,80,GROUP_STYLES.includes(shape)?13:28),opacity:bound(v.opacity,0,1,1),
        speed:bound(v.speed,.2,4,1),count:Math.round(bound(v.count,1,MAX_SYMBOLS,shape==='rise'?9:26)),
        spread:bound(v.spread,.1,2,1),angle:bound(v.angle,-180,180,0),outline:v.outline!==false,
        reverse:v.reverse===true,startDelay:bound(v.startDelay,0,86400,0),duration:bound(v.duration,.1,86400,4),
        mode:v.mode==='once'?'once':'continuous',keepUntilSlideEnd:v.keepUntilSlideEnd!==false,
        keepFinal:v.keepFinal!==false,fitSlide:v.fitSlide===true};
}
export const MAX_EXPRESSIONS=8;
export function expressionPlan(input={}){
    const root=expressionSettings(input);
    const items=[root];
    if(Array.isArray(input.extra))for(const saved of input.extra.slice(0,MAX_EXPRESSIONS-1)){
        if(saved&&typeof saved==='object')items.push(expressionSettings(saved));
    }
    const step=root.duration/items.length;
    for(let i=0;i<items.length;i++){
        const item=items[i],manual=root.arrangement==='manual'&&items.length>1;
        const sequence=root.arrangement==='sequence'&&items.length>1;
        item.begin=sequence?step*i:manual?item.at:0;
        item.finish=sequence?step*(i+1):manual&&item.until?Math.min(item.until,root.duration):root.duration;
        item.toEnd=sequence?i===items.length-1:!manual||!item.until;
        item.hold=item.toEnd&&item.exit==='auto'&&(root.mode==='continuous'||root.keepFinal);
        if(!sequence)item.count=Math.min(item.count,Math.floor(MAX_SYMBOLS/items.length));
    }
    return items;
}

export function editRoute(input={}){
    if(input.expressionVersion===1||!['shape','symbol','speed','count','spread','size','opacity'].some(k=>k in input))return expressionSettings(input);
    return expressionSettings({...input,kind:'text',symbol:input.symbol||'!',x:.5,y:.5,outline:false,
        shape:input.shape||'tunnel',color:input.color||'#ffffff',opacity:input.opacity??.85,
        count:input.count??90,size:Math.round((input.size??64)/.54)/10,speed:input.speed??1.2});
}
export function expressionSize(w,h){
    w=bound(w,1,100000,960);h=bound(h,1,100000,540);
    const z=Math.min(1,Math.sqrt(PIXELS/(w*h)),4096/w,4096/h);
    return {width:Math.max(1,Math.floor(w*z)),height:Math.max(1,Math.floor(h*z))};
}

// Artwork uses a common 100-unit view box and no external fonts or assets.
export function drawExpressionIcon(g,id,color,outline=true){
    const ink='#172039',white='#ffffff';
    g.lineJoin=g.lineCap='round';
    function path(d,fill,stroke,width=4){
        const p=new Path2D(d);
        if(stroke){g.strokeStyle=stroke;g.lineWidth=width;g.stroke(p);}
        if(fill){g.fillStyle=fill;g.fill(p);}
    }
    function sticker(d){
        if(outline)path(d,null,white,11);
        path(d,color,ink,5);
    }
    function line(d,stroke,width){path(d,null,stroke,width);}
    function dot(x,y,r,fill){
        g.fillStyle=fill;g.beginPath();g.arc(x,y,r,0,TAU);g.fill();
    }
    switch(id){
    case 'question':
        sticker('M20 32 C19 0 82 -3 82 31 Q82 46 66 54 Q58 58 58 65 L40 65 Q39 49 53 41 C69 32 60 20 48 24 Q40 25 38 36 Z M59 82 A10 10 0 1 1 39 82 A10 10 0 1 1 59 82 Z');
        line('M30 24 Q35 16 46 15',white,4);break;
    case 'surprise':
        sticker('M36 16 Q35 7 49 7 Q65 6 64 16 L58 62 Q50 66 42 62 Z M60 81 A10 10 0 1 1 40 81 A10 10 0 1 1 60 81 Z');
        line('M45 15 L46 36',white,4);
        line('M14 18 L24 27 M86 18 L76 27 M11 42 L22 44 M89 42 L78 44',color,6);break;
    case 'idea':
        sticker('M37 67 C37 58 22 54 24 35 A26 26 0 0 1 76 35 C78 54 63 58 63 67 Z');
        line('M34 35 Q35 25 44 22',white,5);
        line('M46 64 L41 43 L50 49 L59 43 L54 64',ink,3);
        line('M38 74 H62 M41 82 H59 M47 89 H53',ink,6);
        line('M37 74 H60 M41 82 H57','#add2ec',3);
        line('M10 37 H15 M85 37 H90 M15 13 L21 19 M85 13 L79 19 M14 62 L20 56 M86 62 L80 56',color,5);break;
    case 'love':
        sticker('M50 89 C44 85 7 61 7 36 C7 10 35 4 50 25 C65 4 93 10 93 36 C93 61 56 85 50 89 Z');
        line('M18 36 Q19 24 30 23',white,5);break;
    case 'thought':
        sticker('M27 66 C3 64 0 35 18 31 C17 16 34 9 44 16 C56 1 78 12 78 25 C101 29 96 62 79 62 Q68 76 54 67 Q40 76 27 66 Z');
        dot(32,42,4,ink);dot(50,42,4,ink);dot(68,42,4,ink);
        dot(29,79,8,ink);dot(29,79,5.5,color);dot(16,90,4,ink);dot(16,90,2.6,color);break;
    case 'sleep':case 'music':{
        const d=id==='sleep'?'M9 64 H32 L10 90 H34 M33 38 H59 L34 66 H59 M57 10 H89 L58 44 H90':
            'M35 69 V25 L79 13 V59 M35 41 L79 29';
        if(outline)line(d,white,15);
        line(d,ink,11);line(d,color,7);
        if(id==='music'){
            sticker('M38 71 A15 12 -22 1 1 8 71 A15 12 -22 1 1 38 71 Z M82 61 A15 12 -22 1 1 52 61 A15 12 -22 1 1 82 61 Z');
        }
        break;
    }
    case 'anger':
        for(let i=0;i<4;i++){
            g.save();g.translate(50,50);g.rotate(i*Math.PI/2);
            sticker('M-39 -17 Q-17 -14 -17 -39 L-5 -41 Q-3 -3 -41 -5 Z');g.restore();
        }
        break;
    case 'star':
        sticker('M50 6 L63 34 L94 38 L71 59 L78 90 L50 75 L22 90 L29 59 L6 38 L37 34 Z');
        line('M44 38 L50 24',white,4);break;
    case 'warning':
        sticker('M43 15 Q50 3 57 15 L92 76 Q96 86 84 86 H16 Q4 86 8 76 Z');
        line('M50 35 V58',ink,8);dot(50,72,5,ink);break;
    case 'yes':case 'no':
        sticker('M92 50 A42 42 0 1 1 8 50 A42 42 0 1 1 92 50 Z');
        line(id==='yes'?'M27 50 L43 65 L74 33':'M34 34 L66 66 M34 66 L66 34',white,11);break;
    }
}
function surface(doc,w,h){
    const el=doc.createElement('canvas');el.width=w;el.height=h;return el;
}
// Wrap on word boundaries where possible. The caller supplies a bounded grapheme string.
function textLines(g,text){
    if(g.measureText(text).width<=1260)return [text];
    const pieces=typeof Intl.Segmenter==='function'
        ?Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text),s=>s.segment)
        :Array.from(text);
    const lines=[],target=g.measureText(text).width/(pieces.length>36?3:2);
    let part='';
    for(const ch of pieces){
        part+=ch;
        const width=g.measureText(part).width;
        if(lines.length<2&&((/\s/.test(ch)&&width>target*.75)||width>target*1.18)){
            lines.push(part.trim());part='';
        }
    }
    if(part.trim())lines.push(part.trim());
    return lines;
}
function prepareTile(doc,c,picture,budget){
    if(c.kind==='custom'&&picture)return picture;
    if(c.kind==='text'){
        const tile=surface(doc,1,1),g=tile.getContext('2d');
        const text=c.symbol.trim()||'?';
        const font=c.style==='comic'?' "Arial Black", Impact, sans-serif':' "Segoe UI", "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        const weight=c.style==='comic'?'italic 900 ':'bold ';
        g.font=weight+'118px'+font;
        const lines=c.style==='plain'?[text]:textLines(g,text);
        const width=Math.max(1,...lines.map(line=>g.measureText(line).width))+36,height=lines.length*148+32;
        const scale=Math.min(1,780/width,Math.sqrt(budget/(width*height)));
        tile.width=Math.max(1,Math.floor(width*scale));
        tile.height=Math.max(1,Math.floor(height*scale));
        g.font=weight+118*scale+'px'+font;
        g.lineJoin='round';g.textAlign='center';g.textBaseline='middle';
        const plain=c.style==='plain',comic=c.style==='comic';
        g.lineWidth=(comic?17:12)*scale;g.strokeStyle=plain?'#16223a':'#ffffff';
        g.fillStyle=comic?'#be1b39':c.color;
        for(let i=0;i<lines.length;i++){
            const y=tile.height/2+(i-(lines.length-1)/2)*148*scale;
            if(c.outline||comic)g.strokeText(lines[i],tile.width/2,y);
            g.fillText(lines[i],tile.width/2,y);
        }
        return tile;
    }
    const side=Math.min(360,Math.floor(Math.sqrt(budget)));
    const tile=surface(doc,side,side),g=tile.getContext('2d');
    g.scale(side/100,side/100);drawExpressionIcon(g,c.preset,c.color,c.outline);
    return tile;
}
// Bubble artwork is cached. Only the pointer to the speaker changes with motion.
function framePath(style){
    if(style==='speech')return new Path2D('M-68 -50H68Q100 -50 100 -28V28Q100 50 68 50H-68Q-100 50 -100 28V-28Q-100 -50 -68 -50Z');
    if(style==='thought')return new Path2D('M-84 -22Q-83 -43 -51 -40Q-33 -56 -9 -46Q14 -58 39 -44Q72 -49 79 -27Q106 -21 95 1Q107 22 79 27Q75 46 43 42Q18 57 -7 46Q-32 57 -51 41Q-81 45 -84 24Q-108 18 -95 -1Q-104 -17 -84 -22Z');
    return new Path2D('M-100 -9L-72 -16L-94 -39L-52 -28L-64 -50L-25 -34L-11 -51L9 -34L42 -50L39 -30L87 -44L68 -19L100 -15L77 0L99 21L64 18L84 46L41 31L25 51L2 34L-30 51L-37 31L-84 46L-65 22L-99 23L-75 4Z');
}
export function expressionTip(c){
    return {x:c.tipX??Math.max(.04,c.x-.09),y:c.tipY??(c.y>.66?c.y-.28:c.y+.28)};
}
function pointer(ctx,item,x,y,w,h,scale){
    const dx=item.tip.x*w-x,dy=item.tip.y*h-y,len=Math.hypot(dx,dy);
    const r=scale*.095;
    if(len<r*3)return;
    const ux=dx/len*r,uy=dy/len*r;
    ctx.lineJoin='round';ctx.strokeStyle='#15213a';ctx.lineWidth=Math.max(1,r*.36);
    ctx.fillStyle='#fff';
    if(item.c.style==='speech'){
        ctx.beginPath();ctx.moveTo(x-uy*1.5,y+ux*1.5);ctx.lineTo(x+dx,y+dy);
        ctx.lineTo(x+uy*1.5,y-ux*1.5);ctx.stroke();ctx.fill();
    }else{
        for(let i=0;i<3;i++){
            const f=1-i*.19;
            ctx.beginPath();ctx.arc(x+f*dx,y+f*dy,r*(.43+i*.27),0,TAU);
            ctx.fill();ctx.stroke();
        }
    }
}
function decoration(ctx,item,width,height){
    const comic=item.c.style==='comic';
    ctx.save();ctx.scale(width/200,height/100);
    ctx.lineJoin='round';ctx.lineWidth=comic?5:3.5;ctx.strokeStyle='#15213a';
    if(comic){
        ctx.fillStyle='#f63737';ctx.translate(1,4);ctx.stroke(item.path);ctx.fill(item.path);
        ctx.translate(-1,-4);
    }
    ctx.fillStyle=comic?'#ffdb35':'#fff';ctx.stroke(item.path);ctx.fill(item.path);
    ctx.restore();
}
export function expressionPosition(c,i,t,w,h,out){
    const short=Math.min(w,h),a=i*2.39996323,seed=(i*.618033989)%1;
    const beat=t*c.speed*(c.reverse?-1:1),wave=Math.sin(beat*TAU);
    let x=c.x*w,y=c.y*h,z=1,alpha=1,angle=c.angle*Math.PI/180;
    const distance=GROUP_STYLES.includes(c.shape)?c.spread*short:short;
    switch(c.shape){
    case 'wiggle':
        angle+=.22*wave;y-=.026*distance*Math.sin(beat*Math.PI);break;
    case 'pop':
        z=1+.24*Math.exp(-5*(Math.abs(beat)%1))*Math.sin(beat*TAU*2);break;
    case 'bounce':
        y-=(c.reverse?-1:1)*distance*.115*Math.abs(Math.sin(Math.PI*beat));z=1-.09*Math.cos(beat*TAU);break;
    case 'pulse':
        z=1+.14*wave+.055*Math.sin(beat*TAU*2);break;
    case 'shake':
        x+=distance*.022*Math.sin(beat*TAU*4);angle+=.07*Math.cos(beat*TAU*3);break;
    case 'float':
        x+=distance*.03*Math.cos(beat*Math.PI);y+=distance*.055*Math.sin(beat*Math.PI);break;
    default:{
        // Stratified positions give a stable spread even when starting halfway through a slide.
        const raw=i/c.count+beat*(.22+.1*seed),p=raw-Math.floor(raw);
        const fade=Math.min(1,p*9,(1-p)*6);
        const depth=(1-p)**1.8,rx=w*.48*c.spread,ry=h*.4*c.spread;
        const dx=Math.cos(a),dy=Math.sin(a);
        alpha=fade*(.5+.5*depth);z=.14+1.25*depth;
        if(c.shape==='rise'){
            x+=distance*(.06*Math.sin(p*TAU+a)+dx*.17);y-=distance*p*.52;
            angle+=.18*dy;z=.58+.52*p;alpha=fade;
        }else if(c.shape==='burst'){
            const radius=distance*.46*(1-(1-p)**2);
            x+=dx*radius;y+=dy*radius+distance*.12*p*p;
            z=1-.75*p;alpha=fade;angle+=dy*p;
        }else if(c.shape==='tunnel'){
            x+=rx*dx*depth;y+=ry*(.32+dy)*depth;
        }else if(c.shape==='stream'){
            x+=(i%2?-1:1)*rx*depth;y+=ry*dy*depth;
        }else if(c.shape==='cloud'){
            x+=rx*dx*depth*seed;y+=ry*dy*depth*Math.sqrt(seed);
        }else{
            const theta=a+(c.shape==='ring' ? .28:2.3)*(1-depth)*TAU;
            x+=Math.cos(theta)*rx*depth;y+=Math.sin(theta)*ry*depth;
        }
    }}
    out.x=x;out.y=y;out.scale=z;out.alpha=alpha*c.opacity;out.angle=angle;
    return out;
}
// Synthesized locally. One short cue per entrance, never during editing or scrubbing.
function expressionAudio(config){
    const tones={
        pop:[[0,360,850,.105]],bell:[[0,880,880,.44],[0,1760,1760,.26]],
        success:[[0,523,523,.16],[.1,659,659,.16],[.2,784,784,.28]],
        surprise:[[0,330,560,.12],[.11,600,1020,.19]]
    };
    let audio;
    const playing=new Map();
    function stop(){
        for(const [osc,level] of playing){osc.onended=null;osc.stop();osc.disconnect();level.disconnect();}
        playing.clear();
    }
    function play(c,soft=false){
        if(c.sound==='off'||!c.volume)return;
        try{
            audio??=new AudioContext();
            if(audio.state==='suspended')audio.resume().catch(()=>config.onSoundBlocked?.());
            for(const [offset,from,to,length] of tones[c.sound]){
                const osc=audio.createOscillator(),level=audio.createGain(),at=audio.currentTime+offset;
                osc.frequency.setValueAtTime(from,at);
                osc.frequency.exponentialRampToValueAtTime(to,at+length);
                level.gain.setValueAtTime(0,at);
                level.gain.linearRampToValueAtTime(c.volume*(soft ? .065:.16),at+.008);
                level.gain.exponentialRampToValueAtTime(.0001,at+length);
                osc.connect(level);level.connect(audio.destination);playing.set(osc,level);
                osc.onended=()=>{playing.delete(osc);osc.disconnect();level.disconnect();};
                osc.start(at);osc.stop(at+length);
            }
        }catch{config.onSoundBlocked?.();}
    }
    return {stop,play,close(){stop();audio?.close().catch(()=>{});audio=null;}};
}
function transition(type,p){
    if(type==='grow'||type==='shrink')return p*p*(3-2*p);
    if(type==='pop')return 1-(1-p)**3+.15*Math.sin(p*Math.PI);
    return 1;
}
function mountExpressions(canvas,ctx,config){
    const doc=canvas.ownerDocument||document,preview=config.expressionPreview===true;
    const clock=preview?null:config.playbackClock;
    const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    let c=expressionSettings(config),source,picture;
    let disposed=false,ready=false,playing=!preview,epoch=0,time=0,last=-Infinity,hiddenAt=null,frame=null,timer=null;
    const resources=[],pose={};
    const end=()=>c.startDelay+c.duration;
    const follow=()=>c.mode==='continuous'?c.keepUntilSlideEnd:c.fitSlide;
    const indefinite=()=>!preview&&c.mode==='continuous'&&c.keepUntilSlideEnd&&!(clock?.getDuration?.(true)>0);
    let items=[],audible=false,previous=-Infinity,still=false;
    const sounds=expressionAudio(config);
    function prepare(settings){
        if(!ready)return;
        const plan=expressionPlan(settings);
        c=plan[0];
        const budget=Math.floor(218000/plan.length);
        const next=plan.map((s,i)=>{
            const key=[budget,s.kind,s.preset,s.color,s.outline,s.style,s.symbol].join(':');
            const old=items[i];
            if(old?.key===key){old.c=s;old.tip=expressionTip(s);return old;}
            const tile=prepareTile(doc,s,picture,budget);
            return {key,tile,c:s,tip:expressionTip(s),path:s.style==='plain'?null:framePath(s.style)};
        });
        items.forEach((old,i)=>{
            if(old!==next[i]&&old.tile!==picture)old.tile.width=old.tile.height=1;
        });
        items=next;still=false;
    }
    function renderItem(item,w,h,elapsed,editing,reducedMotion){
        const {c:s,tile,path}=item;
        const grouped=GROUP_STYLES.includes(s.shape)&&!path,n=grouped?s.count:1;
        const short=Math.min(w,h),base=short*s.size/100;
        const aspect=tile.width/tile.height,comic=s.style==='comic';
        const span=path?Math.max(1.35,Math.min(4.4,aspect*1.14)):aspect;
        const height=Math.min(base,(grouped?w*.55:w*(path ? .86:.94))/span),width=span*height;
        const fit=path?Math.min(width/tile.width,height/tile.height)*(comic ? .61:s.style==='thought' ? .67:.79):height/tile.height;
        const edge=Math.min(.28,(s.finish-s.begin)*.22);
        const frozen=editing||reducedMotion;
        const enter=frozen||s.entrance==='none'?1:Math.min(1,elapsed/edge);
        const leave=frozen||s.hold||s.exit==='disappear'?1:Math.min(1,(s.finish-s.begin-elapsed)/edge);
        const zoom=(grouped&&s.entrance==='pop'?1:transition(s.entrance,enter))*transition(s.exit,leave);
        const bounce=(s.entrance==='bounce'?Math.sin(enter*Math.PI*2)*(1-enter):0)
            +(s.exit==='bounce'?Math.sin(leave*Math.PI*2)*(1-leave):0);
        const rest=frozen?1:s.settle?bound((elapsed-.5)/.3,0,1,0):0;
        for(let i=0;i<n;i++){
            expressionPosition(s,i,frozen ? .45:s.settle?Math.min(.8,elapsed):elapsed,w,h,pose);
            if(rest&&!grouped){
                pose.x+=(s.x*w-pose.x)*rest;pose.y+=(s.y*h-pose.y)*rest;
                pose.scale+=(1-pose.scale)*rest;pose.angle+=(s.angle*Math.PI/180-pose.angle)*rest;
            }
            const scale=pose.scale*zoom,cos=Math.cos(pose.angle)*scale,sin=Math.sin(pose.angle)*scale;
            let x=pose.x,y=pose.y-bounce*height*.48;
            if(!grouped){
                const margin=path?1.1:1;
                const padX=Math.min(w/2,margin*(Math.abs(cos)*width+Math.abs(sin)*height)/2);
                const padY=Math.min(h/2,margin*(Math.abs(sin)*width+Math.abs(cos)*height)/2);
                x=Math.max(padX,Math.min(w-padX,x));y=Math.max(padY,Math.min(h-padY,y));
            }
            ctx.globalAlpha=pose.alpha*enter*leave;
            if(ctx.globalAlpha<=.001||scale<=0)continue;
            if(path&&!comic){
                ctx.setTransform(1,0,0,1,0,0);
                pointer(ctx,item,x,y,w,h,height*scale);
            }
            ctx.setTransform(cos,sin,-sin,cos,x,y);
            if(path)decoration(ctx,item,width,height);
            const tw=tile.width*fit,th=tile.height*fit;
            ctx.drawImage(tile,-tw/2,-th/2,tw,th);
        }
    }
    function render(t,selected=-1){
        const w=canvas.width,h=canvas.height,elapsed=t-c.startDelay;
        const reducedMotion=!preview&&reduced?.matches;
        ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
        ctx.clearRect(0,0,w,h);ctx.drawImage(source,0,0);
        still=true;
        for(let i=0;i<items.length;i++){
            const s=items[i].c,editing=i===selected;
            if(preview&&((s.kind==='custom'&&!picture)||(s.kind==='text'&&!s.symbol.trim())))continue;
            if(!editing){
                if(elapsed<s.begin||s.finish<=s.begin||(!s.hold&&elapsed>=s.finish))continue;
                if(!reducedMotion&&(!s.settle||elapsed-s.begin<.8||!s.hold&&elapsed>s.finish-.33))still=false;
            }
            renderItem(items[i],w,h,elapsed-s.begin,editing,reducedMotion);
        }
        ctx.restore();
    }
    function draw(t){
        if(disposed||!ready)return;
        time=bound(t,0,indefinite()?Infinity:end(),0);
        render(time);
        config.onExpressionTime?.(time,playing);
    }
    function syncAudio(t){
        if(!audible)return;
        const elapsed=t-c.startDelay;
        if(elapsed<previous)sounds.stop();
        for(const item of items){
            const s=item.c;
            if(previous<s.begin&&elapsed>=s.begin&&elapsed<s.finish&&elapsed-s.begin<.25)
                sounds.play(s,clock?.isNarrating?.());
        }
        previous=elapsed;
    }
    function idleTime(t){
        if(!still)return 0;
        const elapsed=t-c.startDelay;
        let wait=indefinite()?60:end()-t;
        for(const {c:s} of items){
            if(elapsed<s.begin)wait=Math.min(wait,s.begin-elapsed);
            else if(!s.hold&&elapsed<s.finish){
                const edge=s.exit==='disappear'||reduced?.matches?0:Math.min(.28,(s.finish-s.begin)*.22);
                wait=Math.min(wait,s.finish-elapsed-edge);
            }
        }
        return Math.max(0,wait);
    }
    function cancel(){
        if(frame!==null)cancelAnimationFrame(frame);
        if(timer!==null)clearTimeout(timer);
        frame=timer=null;
    }
    function schedule(wait=0){
        if(disposed||!playing||!ready||doc.hidden||frame!==null||timer!==null)return;
        if(wait>.04)timer=setTimeout(wake,Math.min(clock ? .16 : 60,wait)*1000);
        else frame=requestAnimationFrame(tick);
    }
    function wake(){timer=null;schedule();}
    function tick(now){
        frame=null;
        if(disposed||!playing||doc.hidden)return;
        if(now-last<1000/FPS-.5){schedule();return;}
        last=now;
        if(clock?.isRunning?.()===false){sounds.stop();schedule(.1);return;}
        const t=clock?.getTime?clock.getTime(now,true):(now-epoch)/1000;
        if(follow()&&clock){
            const duration=clock.getDuration?.(true);
            if(Number.isFinite(duration)&&duration>0&&Math.abs(duration-end())>.0001){
                prepare({...c,duration:Math.max(.1,duration-c.startDelay),extra:items.slice(1).map(item=>item.c)});
            }
        }
        if(t<c.startDelay){
            if(time>=c.startDelay)draw(t);
            time=Math.max(0,t);config.onExpressionTime?.(time,true);
            syncAudio(t);schedule(preview?0:c.startDelay-t);return;
        }
        if(t>=end()&&!indefinite()){
            playing=false;sounds.stop();draw(end());return;
        }
        syncAudio(t);
        if(t!==time){
            if(still&&t>time&&idleTime(time)>t-time){
                time=t;config.onExpressionTime?.(time,true);
            }else draw(t);
        }
        schedule(preview?0:idleTime(t));
    }
    function play(offset=0,withSound=true){
        if(disposed)return;
        cancel();sounds.stop();audible=withSound;playing=true;last=-Infinity;
        previous=offset-c.startDelay-.00001;
        const wait=clock||preview?0:bound(config.playbackStartDelayMs,0,60000,0);
        epoch=performance.now()-offset*1000+wait;
        draw(offset);
        if(preview&&!doc.hidden)syncAudio(offset);
        if(!preview&&reduced?.matches&&items.length===1&&!c.startDelay&&c.hold&&c.sound==='off'){
            playing=false;return;
        }
        schedule(!preview&&!clock?c.startDelay+wait/1000-offset:0);
    }
    function pause(){playing=false;cancel();sounds.stop();config.onExpressionTime?.(time,false);}
    function visibility(){
        if(doc.hidden){hiddenAt=performance.now();cancel();sounds.stop();}
        else{
            if(hiddenAt!==null)epoch+=performance.now()-hiddenAt;
            hiddenAt=null;schedule();
        }
    }
    let pending=1+(config.imgSrc2?1:0);
    function loaded(image,custom){
        if(disposed)return;
        if(custom){
            if(image){
                const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
                const s=Math.min(1,360/Math.max(w,h));
                picture=surface(doc,Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s)));
                picture.getContext('2d').drawImage(image,0,0,picture.width,picture.height);
            }
        }else{
            const size=expressionSize(image?.naturalWidth||image?.width,image?.naturalHeight||image?.height);
            canvas.width=size.width;canvas.height=size.height;
            source=surface(doc,size.width,size.height);
            if(image)source.getContext('2d').drawImage(image,0,0,size.width,size.height);
        }
        if(!image)config.onError?.(custom);
        if(--pending)return;
        ready=true;prepare(config);config.onResize?.(canvas);
        if(playing)play(time);else draw(time);
        config.onTransparentFrame?.();config.onReady?.();
    }
    function acquire(url,custom){
        if(!url){loaded(null,custom);return;}
        const resource=createEffectImage(config,url),image=resource.image;
        if(!image||resource.isPreloaded){loaded(image,custom);return;}
        resources.push(image);
        const finish=ok=>{
            image.onload=image.onerror=null;
            const at=resources.indexOf(image);if(at>=0)resources.splice(at,1);
            loaded(ok?image:null,custom);
        };
        image.onload=()=>finish(true);image.onerror=()=>finish(false);image.src=url;
    }
    function cleanup(){
        if(disposed)return;
        disposed=true;cancel();sounds.close();doc.removeEventListener('visibilitychange',visibility);
        for(const image of resources)image.onload=image.onerror=null;
        resources.length=0;
        for(const el of [source,picture,...items.map(item=>item.tile)])if(el)el.width=el.height=1;
        source=picture=null;items=[];
    }
    cleanup.restart=(settings,withSound=false)=>{
        if(disposed||!ready)return;
        prepare(settings);play(0,withSound);
    };
    cleanup.listen=settings=>{if(!disposed){pause();sounds.play(expressionSettings(settings));}};
    cleanup.seek=t=>{if(!disposed){pause();draw(t);}};
    cleanup.pause=pause;cleanup.play=play;
    cleanup.edit=(settings,index=0)=>{
        if(!ready||disposed)return;
        pause();prepare(settings);
        const s=items[index]?.c||c;
        time=c.startDelay+s.begin+Math.min(.45,Math.max(0,(s.finish-s.begin)/2));
        render(time,index);config.onExpressionTime?.(time,false);
    };
    cleanup.getDiagnostics=()=>({pixels:ready&&!disposed?source.width*source.height*2+
        items.reduce((total,item)=>total+(item.tile===picture?0:item.tile.width*item.tile.height),0)+(picture?picture.width*picture.height:0):0,
        playing,frameScheduled:frame!==null,timerScheduled:timer!==null});
    doc.addEventListener('visibilitychange',visibility);
    acquire(config.imgSrc||config.layerImageSrc,false);
    if(config.imgSrc2)acquire(config.imgSrc2,true);
    return cleanup;
}

export function mount(canvas,ctx,config){
    if(config?.expressionVersion===1)return mountExpressions(canvas,ctx,config);
    return mountPlannerTimedEffect(plannerUntimedMount,canvas,ctx,config);
}
