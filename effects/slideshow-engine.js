// effects/slideshow-engine.js

import { createEffectImage, mountPlannerTimedEffect } from './effect-media.js';

import { slideSettings, drawSlide, SLIDE_STYLES } from './slide-motion.js';
import { wipeSettings, wipeMatte, WIPE_STYLES } from './wipe-mask.js';
import { movementSound, createMovementSound } from './movement-sound.js';

// --- TRANSITION DRAWING FUNCTIONS ---
function drawTransition(img1, img2, p, w, h, type, ctx, drawImageProp) {
    if (type === 'fade' || type === 'dissolve') {
        drawImageProp(img1, 0, 0, w, h);
        ctx.globalAlpha = p;
        drawImageProp(img2, 0, 0, w, h);
        ctx.globalAlpha = 1.0;
    }
    else if (type.startsWith('push')) {
        let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
        const ease = p;

        if (type === 'push-left') {
            x1 = -w * ease; x2 = w * (1 - ease);
        } else if (type === 'push-right') {
            x1 = w * ease; x2 = -w * (1 - ease);
        } else if (type === 'push-up') {
            y1 = -h * ease; y2 = h * (1 - ease);
        } else if (type === 'push-down') {
            y1 = h * ease; y2 = -h * (1 - ease);
        }

        drawImageProp(img1, x1, y1, w, h);
        drawImageProp(img2, x2, y2, w, h);
    }
    else if (type.startsWith('wipe')) {
        drawImageProp(img1, 0, 0, w, h);

        if (type === 'wipe-left') {
            ctx.save();
            ctx.beginPath();
            ctx.rect(w * (1 - p), 0, w * p, h);
            ctx.clip();
            drawImageProp(img2, 0, 0, w, h);
            ctx.restore();
        }
        else if (type === 'wipe-right') {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, w * p, h);
            ctx.clip();
            drawImageProp(img2, 0, 0, w, h);
            ctx.restore();
        }
        else if (type === 'wipe-up') {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, h * (1 - p), w, h * p);
            ctx.clip();
            drawImageProp(img2, 0, 0, w, h);
            ctx.restore();
        }
        else if (type === 'wipe-down') {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, w, h * p);
            ctx.clip();
            drawImageProp(img2, 0, 0, w, h);
            ctx.restore();
        }
    }
    else if (type === 'zoom') {
        ctx.save();
        ctx.globalAlpha = 1.0;
        const s1 = 1.0 + (0.5 * p);
        ctx.translate(w / 2, h / 2);
        ctx.scale(s1, s1);
        ctx.translate(-w / 2, -h / 2);
        drawImageProp(img1, 0, 0, w, h);
        ctx.restore();

        ctx.save();
        ctx.globalAlpha = p;
        const s2 = 1.5 - (0.5 * p);
        ctx.translate(w / 2, h / 2);
        ctx.scale(s2, s2);
        ctx.translate(-w / 2, -h / 2);
        drawImageProp(img2, 0, 0, w, h);
        ctx.restore();
    }
    else {
        drawImageProp(img2, 0, 0, w, h);
    }
}


function plannerUntimedMount(canvas, ctx, config) {
    let active = true;
    let animationId = null;
    let startTime = null;

    // Configuration
    const cfg = {
        images: [],       // Array of image paths/URLs
        interval: 3.0,    // Time to hold each image
        transDuration: 1.0, // Time to animate between images
        transition: 'fade', // 'push-left', 'wipe-down', 'zoom', etc.
        fit: 'cover',     // 'cover' or 'contain'
        ...config
    };

    // State
    const imageObjects = [];
    let loadedCount = 0;
    let allLoaded = false;
    let canvasResized = false; // New Flag

    // 1. PRELOADER LOGIC
    if (cfg.images && cfg.images.length > 0) {
        cfg.images.forEach((src, index) => {
            const imageResource = createEffectImage(cfg, src);
            const img = imageResource.image;
            const imageReady = () => {
                loadedCount++;

                // FIX: Resize canvas based on the FIRST image loaded
                // (We try to stick to the first image in the list if possible)
                if (!canvasResized && index === 0) {
                    canvas.width = img.width;
                    canvas.height = img.height;
                    canvasResized = true;
                    if (cfg.onResize) cfg.onResize(canvas);
                }

                if (loadedCount === cfg.images.length) {
                    allLoaded = true;
                }
            };
            const imageError = () => {
                loadedCount++;
                if (loadedCount === cfg.images.length) allLoaded = true;
            };
            if (imageResource.isPreloaded) {
                imageReady();
            } else {
                img.crossOrigin = "Anonymous";
                img.onload = imageReady;
                img.onerror = imageError;
                img.src = src;
            }
            imageObjects.push(img);
        });
    }

    function drawImageProp(img, x, y, w, h, offsetX, offsetY) {
        if (!img.width) return;

        // Default to "Cover" fit
        let iw = img.width, ih = img.height;
        let r = Math.min(w / iw, h / ih);
        let nw = iw * r, nh = ih * r;
        let ar = 1;

        if (cfg.fit === 'cover') {
            const scale = Math.max(w / iw, h / ih);
            const sw = w / scale;
            const sh = h / scale;
            const sx = (iw - sw) / 2;
            const sy = (ih - sh) / 2;
            ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
        } else {
            ctx.drawImage(img, x, y, w, h);
        }
    }

    function loop(timestamp) {
        if (!active) return;

        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        // 1. Loading Screen
        if (!allLoaded) {
            // Do not reveal incremental loading progress inside a visual effect.
            // The slideshow begins only when its complete image set is ready.
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, w, h);
            animationId = requestAnimationFrame(loop);
            return;
        }

        // FIX: Fallback resize if preloader missed it (e.g. cached images)
        if (!canvasResized && imageObjects[0] && imageObjects[0].width) {
            canvas.width = imageObjects[0].width;
            canvas.height = imageObjects[0].height;
            canvasResized = true;
            if (cfg.onResize) cfg.onResize(canvas);
        }

        // 2. Logic
        if (!startTime) startTime = timestamp;
        const totalTime = (timestamp - startTime) / 1000;
        const cycleDuration = cfg.interval + cfg.transDuration;
        const totalCycleIndex = Math.floor(totalTime / cycleDuration);

        const count = imageObjects.length;
        const currentIndex = totalCycleIndex % count;
        const nextIndex = (currentIndex + 1) % count;

        const timeInCycle = totalTime % cycleDuration;
        const img1 = imageObjects[currentIndex];
        const img2 = imageObjects[nextIndex];

        // 3. Draw
        if (timeInCycle < cfg.interval) {
            drawImageProp(img1, 0, 0, w, h);
        } else {
            const transTime = timeInCycle - cfg.interval;
            let progress = transTime / cfg.transDuration;
            if (progress > 1) progress = 1;
            drawTransition(img1, img2, progress, w, h, cfg.transition, ctx, drawImageProp);
        }

        animationId = requestAnimationFrame(loop);
    }

    animationId = requestAnimationFrame(loop);

    return () => {
        active = false;
        cancelAnimationFrame(animationId);
    };
}

// Each slot includes its outgoing transition. Relative lengths allow a story
// to fit a new recording without losing its individual picture timings.
export const STORY_PRESETS={
    storybook:{name:'Storybook',transition:'page',motion:'gentle',transDuration:.9,sound:{kind:'page',volume:18}},
    cinematic:{name:'Cinematic',transition:'fade',motion:'pan',transDuration:1.2},
    album:{name:'Photo Album',transition:'cards',motion:'still',transDuration:.7,sound:{kind:'card',volume:22}},
    memories:{name:'Memories',transition:'ink',motion:'gentle',transDuration:1.25},
    classic:{name:'Classic Slideshow',transition:'fade',motion:'still',transDuration:1}
};
export const STORY_CHANGES={
    fade:'Dissolve',zoom:'Zoom crossfade',cut:'Cut',...SLIDE_STYLES,...WIPE_STYLES
};
const storyNumber=(n,min,max,fallback)=>Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback;
// Smart choices are deterministic so a seek, replay and offline export agree.
const storyStyles={
    storybook:['page','book','fade','page','soft','book'],
    cinematic:['fade','panorama','soft','light'],
    memories:['ink','watercolor','fade','brush'],
    album:['cards','carousel','over','push'],
    classic:['fade','soft','classic','fade','push','soft']
};
function storyChoice(input,index,previous){
    const list=Object.hasOwn(storyStyles,input.preset)?storyStyles[input.preset]:storyStyles.classic;
    const i=index%list.length;
    return list[i]===previous?list[(i+1)%list.length]:list[i];
}
function storyPose(s){
    return {zoom:storyNumber(s.zoom,1,5,1),x:storyNumber(s.x,-10,10,0),y:storyNumber(s.y,-10,10,0)};
}
export function storyCamera(pic,at,reduced=false){
    if(pic.fit!=='cover')return {zoom:1,x:0,y:0};
    if(reduced)return storyPose(pic);
    const span=pic.cameraEnd?pic.changeAt-pic.start:pic.seconds;
    const phase=Math.min(1,Math.max(0,(at-pic.start)/span));
    const t=phase*phase*(3-2*phase);
    if(pic.cameraEnd){
        const mix=k=>pic[k]+(pic.cameraEnd[k]-pic[k])*t;
        return {zoom:mix('zoom'),x:mix('x'),y:mix('y')};
    }
    const motion=pic.motion;
    const reverse=motion==='out'||motion==='gentle'&&pic.index%2;
    const pan=motion==='pan'?(pic.index%2?-1:1)*.055*(2*t-1):0;
    const zoom=motion==='still'?1:motion==='pan'?1.12:1+.09*(reverse?1-t:t);
    return {zoom:pic.zoom*zoom,x:pic.x+pan,y:pic.y};
}

function storyCaption(g,pic,at,w,h,still){
    if(!pic.caption)return;
    g.save();
    const size=Math.min(w*.061,h*.056);
    const width=w*.86,margin=size*.4;
    g.font='600 '+size+'px "Segoe UI", sans-serif';
    g.textAlign='center';g.textBaseline='middle';
    // Prefer word boundaries, including with mixed-direction text. Constrain
    // the final line so a long unbroken word stays in the safe area.
    const words=pic.caption.split(/\s+/),lines=[''];
    for(const word of words){
        const i=lines.length-1,trial=lines[i]?lines[i]+' '+word:word;
        if(lines[i]&&i<2&&g.measureText(trial).width>width)lines.push(word);
        else lines[i]=trial;
    }
    const lineHeight=1.24*size,boxHeight=lines.length*lineHeight+margin;
    const boxWidth=Math.min(width,Math.max(...lines.map(line=>g.measureText(line).width)))+2*margin;
    const y=pic.captionPosition==='top'?h*.065:pic.captionPosition==='middle'?(h-boxHeight)/2:h*.935-boxHeight;
    if(!still&&pic.captionFade){
        const fade=Math.min(.35,pic.seconds*.22);
        g.globalAlpha=Math.max(0,Math.min(1,(at-pic.start)/fade,pic.next<0?1:(pic.end-at)/fade));
    }
    if(pic.captionStyle!=='shadow'){
        g.fillStyle=pic.captionStyle==='paper'?'rgba(255,249,229,.94)':'rgba(5,12,24,.77)';
        g.fillRect((w-boxWidth)/2,y,boxWidth,boxHeight);
    }else{
        g.shadowColor='#000';g.shadowBlur=size*.16;g.lineWidth=size*.09;g.strokeStyle='rgba(0,0,0,.75)';
    }
    g.fillStyle=pic.captionStyle==='paper'?'#192334':'#ffffff';
    lines.forEach((line,i)=>{
        const cy=y+margin/2+lineHeight*(i+.5);
        if(pic.captionStyle==='shadow')g.strokeText(line,w/2,cy,width);
        g.fillText(line,w/2,cy,width);
    });
    g.restore();
}

export function storyPlan(input,count=input.images?.length||0){
    const legacy=input.storyVersion!==1;
    const delay=legacy?0:storyNumber(input.startDelay,0,86400,0);
    const loop=legacy||input.loop===true;
    const change=storyNumber(input.transDuration,0,60,1);
    const duration=legacy?(storyNumber(input.interval,.01,86400,3)+change)*count:
        storyNumber(input.duration,.1,86400,Math.max(4,count*4));
    const slots=Array.from({length:count},(_,i)=>legacy?{}:input.shots?.[i]||{});
    const weights=slots.map(s=>storyNumber(s.weight,.000001,86400,1));
    const sum=weights.reduce((a,b)=>a+b,0),sound=movementSound(input.sound);
    let at=delay,total=0,previous='';
    const pictures=slots.map((s,index)=>{
        const start=at;
        total+=weights[index];
        at=delay+duration*(total/sum);
        const seconds=at-start;
        const next=index+1<count?index+1:loop&&count>1?0:-1;
        const requested=s.transition||input.transition;
        const style=!legacy&&requested==='smart'?storyChoice(input,index,previous):requested;
        previous=style;
        const transition=typeof style==='string'&&(legacy||Object.hasOwn(STORY_CHANGES,style))?style:'fade';
        const span=next<0||transition==='cut'?0:legacy?change:Math.min(seconds*.8,storyNumber(s.transDuration,0,60,change));
        const cue=s.sound==='off'?null:s.sound?movementSound({kind:s.sound,volume:sound?.volume??25}):sound;
        return {index,start,end:at,seconds,next,span,changeAt:at-span,transition,cue,
            motion:legacy?'still':s.motion||input.motion||'still',
            ...storyPose(s),cameraEnd:s.cameraEnd?storyPose(s.cameraEnd):null,
            fit:!legacy&&['contain','blur'].includes(s.frameFit||input.frameFit)?s.frameFit||input.frameFit:'cover',
            caption:typeof s.caption==='string'?s.caption.trim().slice(0,100):'',
            captionStyle:s.captionStyle,captionPosition:s.captionPosition,captionFade:s.captionFade===true,
            opening:!legacy&&index===0&&['fade','dark'].includes(input.opening)?input.opening:null,
            closing:!legacy&&next<0&&['fade','zoom'].includes(input.closing)?input.closing:null};
    });
    return {pictures,delay,duration,end:delay+duration,loop,legacy,hold:input.holdLast!==false};
}

function storyMount(canvas,ctx,config){
    const doc=canvas.ownerDocument||document,preview=config.storyPreview===true;
    const clock=preview?null:config.playbackClock;
    const reduced=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const sound=createMovementSound(),pending=[],frames=[],images=[],sources=config.images||[];
    let plan=storyPlan(config),matte=null,matteStyle='',cue=null,lastIndex=-1;
    let disposed=false,playing=false,raf=null,timer=null,hidden=null;
    let time=0,epoch=0,last=-Infinity,stopAt=Infinity;
    function silence(){cue=null;sound.stop();}
    // Two small cached backdrops are sufficient even during a page turn.
    const backdrops=[];
    function backdrop(g,image,which,w,h,iw,ih){
        let entry=backdrops[which];
        if(!entry||entry.image!==image){
            const tile=entry?.tile||doc.createElement('canvas');
            const shrink=Math.min(1,160/Math.max(w,h));
            tile.width=Math.max(1,Math.round(w*shrink));tile.height=Math.max(1,Math.round(h*shrink));
            const bg=tile.getContext('2d'),tw=tile.width,th=tile.height;
            const blur=Math.max(1,Math.min(tw,th)*.065);
            const k=Math.max((tw+6*blur)/iw,(th+6*blur)/ih);
            bg.fillStyle='#111827';bg.fillRect(0,0,tw,th);
            bg.filter='blur('+blur+'px)';
            bg.drawImage(image,(tw-iw*k)/2,(th-ih*k)/2,iw*k,ih*k);
            bg.filter='none';bg.fillStyle='rgba(0,0,0,.24)';bg.fillRect(0,0,tw,th);
            entry=backdrops[which]={tile,image};
        }
        g.drawImage(entry.tile,0,0,w,h);
    }
    function frame(which,pic,at,pose=null){
        const image=images[pic.index],c=frames[which],g=c.getContext('2d');
        const w=c.width,h=c.height,iw=image.naturalWidth||image.width,ih=image.naturalHeight||image.height;
        const camera=pose||storyCamera(pic,at,reduced);
        const whole=pic.fit!=='cover';
        const finish=pic.closing==='zoom'&&!pose&&!reduced&&!whole?
            Math.max(0,1-(pic.end-at)/Math.min(pic.seconds,1.5)):0;
        const scale=(whole?Math.min(w/iw,h/ih):Math.max(w/iw,h/ih))*camera.zoom*(1+.13*finish*finish);
        const mx=(iw*scale-w)/2,my=(ih*scale-h)/2;
        const x=whole?0:Math.min(mx,Math.max(-mx,camera.x*w)),y=whole?0:Math.min(my,Math.max(-my,camera.y*h));
        g.clearRect(0,0,w,h);
        if(pic.fit==='blur')backdrop(g,image,which,w,h,iw,ih);
        else if(whole){g.fillStyle='#0b1220';g.fillRect(0,0,w,h);}
        if(plan.legacy&&config.fit&&config.fit!=='cover')g.drawImage(image,0,0,w,h);
        else g.drawImage(image,x-mx,y-my,iw*scale,ih*scale);
        storyCaption(g,pic,at,w,h,reduced||!!pose);
        return c;
    }
    function render(pic,now,p,firstPass){
        const w=canvas.width,h=canvas.height,a=frame(0,pic,now);
        ctx.clearRect(0,0,w,h);
        if(!p||reduced){
            const entering=!reduced&&firstPass&&pic.opening;
            const leaving=!reduced&&pic.closing==='fade';
            if(!entering&&!leaving){ctx.drawImage(a,0,0);return;}
            const edge=Math.min(.85,pic.seconds*.4);
            const opacity=Math.max(0,Math.min(1,entering?(now-pic.start)/Math.min(edge,pic.changeAt-pic.start):1,
                leaving?(pic.end-now)/edge:1));
            ctx.save();
            if(entering&&pic.opening==='dark'&&now<pic.start+edge){
                ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
            }
            ctx.globalAlpha=opacity;ctx.drawImage(a,0,0);ctx.restore();
            return;
        }
        const next=plan.pictures[pic.next],b=frame(1,next,next.start),style=pic.transition;
        if(plan.legacy||style==='fade'||style==='zoom'){
            drawTransition(a,b,p,w,h,style,ctx,(...args)=>ctx.drawImage(...args));
        }else if(Object.hasOwn(SLIDE_STYLES,style)){
            drawSlide(ctx,a,b,slideSettings({style,paper:1},true),p*p*(3-2*p));
        }else{
            if(style!==matteStyle){
                const settings=wipeSettings({style,direction:['ink','watercolor'].includes(style)?'circle':'right'},true);
                if(matte)matte.update(settings);else matte=wipeMatte(doc,settings,w,h);
                matteStyle=style;
            }
            matte.paint(p);
            ctx.save();ctx.drawImage(b,0,0);
            ctx.globalCompositeOperation='destination-in';ctx.drawImage(matte.mask,0,0,w,h);
            ctx.globalCompositeOperation='destination-over';ctx.drawImage(a,0,0);
            if(matte.outline){ctx.globalCompositeOperation='source-over';ctx.drawImage(matte.rim,0,0,w,h);}
            ctx.restore();
        }
    }
    function draw(at,audible=false){
        if(disposed||!frames.length)return;
        time=at;
        const {pictures,loop,end,delay,duration}=plan;
        const now=loop&&at>=end?delay+(at-delay)%duration:Math.min(end,at);
        const pic=pictures.find(s=>now<s.end)||pictures.at(-1);
        const p=pic.span?Math.max(0,1-(pic.end-now)/pic.span):0;
        const active=audible&&!reduced&&pic.cue&&pic.span&&now>=pic.changeAt;
        const key=active?pic.index+':'+Math.floor((at-delay)/duration):null;
        if(key!==cue){
            silence();cue=key;
            if(active)sound.play(pic.cue,now-pic.changeAt,pic.end-now);
        }
        config.onStoryTime?.(now,playing,pic.index);
        if(!loop&&at>=end&&!plan.hold){ctx.clearRect(0,0,canvas.width,canvas.height);lastIndex=-1;return;}
        const still=pic.motion==='still'&&!pic.cameraEnd&&!pic.captionFade&&!pic.opening&&!pic.closing;
        if(!p&&lastIndex===pic.index&&(reduced||still))return;
        lastIndex=p?-1:pic.index;
        render(pic,now,p,at<end||!loop);
    }
    function cancel(){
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
        if(now-last<1000/30-.5){schedule();return;}
        if(clock?.isRunning?.()===false){silence();timer=setTimeout(schedule,100);return;}
        last=now;
        const t=clock?.getTime?clock.getTime(now,true):(now-epoch)/1000;
        if(t<plan.delay){timer=setTimeout(schedule,Math.max(1,Math.min(100,(plan.delay-t)*1000)));return;}
        const limit=plan.loop?stopAt:Math.min(stopAt,plan.end);
        playing=t<limit;
        draw(Math.min(t,limit),playing);
        if(playing)schedule();
    }
    function play(offset=0,until=Infinity){
        if(disposed||!frames.length)return;
        cancel();silence();last=-Infinity;stopAt=until;
        epoch=performance.now()+(clock||preview?0:Number(config.playbackStartDelayMs)||0)-offset*1000;
        playing=true;draw(offset,true);schedule();
    }
    function pause(){cancel();silence();playing=false;}
    function visibility(){
        if(doc.hidden){hidden=performance.now();cancel();silence();}
        else{
            if(hidden!==null&&!clock)epoch+=performance.now()-hidden;
            hidden=null;schedule();
        }
    }
    function cleanup(){
        if(disposed)return;
        pause();sound.dispose();disposed=true;
        for(const image of pending)image.onload=image.onerror=null;
        doc.removeEventListener('visibilitychange',visibility);
        for(const c of frames)c.width=c.height=1;
        for(const entry of backdrops)if(entry)entry.tile.width=entry.tile.height=1;
        backdrops.length=0;
        matte?.dispose();matte=null;
        pending.length=frames.length=images.length=0;
    }
    cleanup.play=play;cleanup.pause=pause;
    cleanup.seek=at=>{pause();draw(at);};
    cleanup.follow=at=>draw(at,true);
    cleanup.update=(input,at=time,edit=null)=>{
        pause();lastIndex=-1;plan=storyPlan(input,sources.length);
        const pic=preview&&edit&&plan.pictures[edit.index];
        if(!pic||!frames.length){draw(at);return;}
        // Edit an unobscured pose even at a cut, a fade or the last frame.
        time=at;
        const pose=pic.fit!=='cover'?{zoom:1,x:0,y:0}:edit.end&&pic.cameraEnd||storyPose(pic);
        ctx.clearRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(frame(0,pic,at,pose),0,0);
        config.onStoryTime?.(at,false,pic.index);
    };
    cleanup.inspect=()=>({playing,scheduled:raf!==null||timer!==null,
        pixels:frames.length?3*canvas.width*canvas.height+(matte?.pixels||0)
            +backdrops.reduce((n,b)=>n+b.tile.width*b.tile.height,0):0});
    doc.addEventListener('visibilitychange',visibility);
    // Deduplicate repeated pictures and wait for the whole set before playback.
    const unique=new Map();
    sources.forEach((src,i)=>{
        if(!unique.has(src))unique.set(src,[]);
        unique.get(src).push(i);
    });
    let remaining=unique.size;
    function loaded(indices,img){
        if(disposed)return;
        for(const i of indices)images[i]=img;
        if(--remaining)return;
        const first=images.find(Boolean);
        if(!first){config.onError?.(0);return;}
        for(let i=0;i<images.length;i++)if(!images[i]){
            config.onError?.(i);images[i]=images[i-1]||first;
        }
        const w=first.naturalWidth||first.width,h=first.naturalHeight||first.height;
        const scale=Math.min(1,Math.sqrt(560000/(w*h)),4096/Math.max(w,h));
        canvas.width=Math.max(1,Math.floor(w*scale));canvas.height=Math.max(1,Math.floor(h*scale));
        for(let i=0;i<2;i++){
            const c=doc.createElement('canvas');c.width=canvas.width;c.height=canvas.height;frames.push(c);
        }
        config.onResize?.(canvas);
        if(preview)draw(0);else play();
        config.onReady?.();config.onTransparentFrame?.();
    }
    for(const [src,indices] of unique){
        if(!src){loaded(indices,null);continue;}
        const {image,isPreloaded}=createEffectImage(config,src);
        if(isPreloaded||!image){loaded(indices,image);continue;}
        pending.push(image);image.decoding='async';
        const done=value=>{image.onload=image.onerror=null;loaded(indices,value);};
        image.onload=()=>done(image);image.onerror=()=>done(null);image.src=src;
    }
    if(!sources.length)config.onError?.(0);
    return cleanup;
}

export function mount(canvas, ctx, config) {
    if(config.storyVersion===1||config.storyPreview)return storyMount(canvas,ctx,config);
    return mountPlannerTimedEffect(plannerUntimedMount, canvas, ctx, config);
}
