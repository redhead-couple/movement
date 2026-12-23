// effects/slide-engine.js

import { createEffectImage, mountPlannerTimedEffect } from './effect-media.js';
import { createMovementSound } from './movement-sound.js';
import { slideSize, slideSettings, slideProgress, drawSlide } from './slide-motion.js';

function plannerUntimedMount(canvas, ctx, config) {
    let active = true;
    let animationId = null;
    let img1 = null;
    let img2 = null;
    let img1Ready = false;
    let img2Ready = false;
    let startTime = null;

    // Default Configuration
    const cfg = {
        imgSrc: '',       // Leaving Image
        imgSrc2: '',      // Entering Image

        startDelay: 0.0,
        duration: 2.0,

        direction: 'left', // 'left', 'right', 'up', 'down'
        ...config
    };
    const imageResource1 = createEffectImage(cfg, cfg.imgSrc);
    const imageResource2 = createEffectImage(cfg, cfg.imgSrc2);
    img1 = imageResource1.image;
    img2 = imageResource2.image;

    // 1. Load Images
    if (cfg.imgSrc) {
        if (imageResource1.isPreloaded) {
            img1Ready = true;
            checkStart();
        } else {
            img1.crossOrigin = "Anonymous";
            img1.onload = () => { img1Ready = true; checkStart(); };
            img1.src = cfg.imgSrc;
        }
    }

    if (cfg.imgSrc2) {
        if (imageResource2.isPreloaded) {
            img2Ready = true;
            checkStart();
        } else {
            img2.crossOrigin = "Anonymous";
            img2.onload = () => { img2Ready = true; checkStart(); };
            img2.src = cfg.imgSrc2;
        }
    }

    function checkStart() {
        if (!active) return;
        if (img1Ready && img1.width) {
            canvas.width = img1.width;
            canvas.height = img1.height;
        } else if (img2Ready && img2.width) {
            canvas.width = img2.width;
            canvas.height = img2.height;
        }
        if (cfg.onResize) cfg.onResize(canvas);
    }

    function loop(timestamp) {
        if (!active) return;
        if (!startTime) startTime = timestamp;

        const timeElapsed = (timestamp - startTime) / 1000;
        const w = canvas.width;
        const h = canvas.height;

        // 1. Calculate Progress
        let progress = 0;
        if (timeElapsed > cfg.startDelay) {
            progress = (timeElapsed - cfg.startDelay) / cfg.duration;
            if (progress > 1) progress = 1;
        }

        // 2. Calculate Coordinates
        const offX = w * progress;
        const offY = h * progress;

        let x1 = 0, y1 = 0; // Old Image Position
        let x2 = 0, y2 = 0; // New Image Position
        let seamX = 0, seamY = 0, isVertical = false;

        if (cfg.direction === 'left') {
            // Push Left: Old moves Left, New enters from Right
            x1 = -offX;
            x2 = w - offX;
            seamX = x2;
        } else if (cfg.direction === 'right') {
            // Push Right: Old moves Right, New enters from Left
            x1 = offX;
            x2 = offX - w;
            seamX = x1;
        } else if (cfg.direction === 'up') {
            // Push Up: Old moves Up, New enters from Bottom
            y1 = -offY;
            y2 = h - offY;
            seamY = y2;
            isVertical = true;
        } else if (cfg.direction === 'down') {
            // Push Down: Old moves Down, New enters from Top
            y1 = offY;
            y2 = offY - h;
            seamY = y1;
            isVertical = true;
        }

        // 3. Draw
        ctx.clearRect(0, 0, w, h);

        if (img1Ready) ctx.drawImage(img1, x1, y1, w, h);
        if (img2Ready) ctx.drawImage(img2, x2, y2, w, h);

        // 4. Draw Seam (Shadow Line)
        if (progress > 0 && progress < 1) {
            ctx.beginPath();
            ctx.strokeStyle = 'rgba(0,0,0,0.3)';
            ctx.lineWidth = 2;

            if (isVertical) {
                // Horizontal line moving up/down
                ctx.moveTo(0, seamY);
                ctx.lineTo(w, seamY);
            } else {
                // Vertical line moving left/right
                ctx.moveTo(seamX, 0);
                ctx.lineTo(seamX, h);
            }
            ctx.stroke();
        }

        animationId = requestAnimationFrame(loop);
    }

    animationId = requestAnimationFrame(loop);

    return () => {
        active = false;
        cancelAnimationFrame(animationId);
    };
}

// Keep the original timing, stretching and seam for existing slides.
export function mount(canvas, ctx, config) {
    if(config.slideVersion!==1&&!config.slidePreview)
        return mountPlannerTimedEffect(plannerUntimedMount, canvas, ctx, config);
    const doc=canvas.ownerDocument||document,preview=config.slidePreview===true;
    const clock=preview?null:config.playbackClock;
    const reduced=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const pending=[];
    const sound=createMovementSound();
    let cue=-1,previousBlur=false;
    function silence(){cue=-1;sound.stop();}
    function syncSound(at){
        if(!s.sound||!frames[1])return;
        const elapsed=at-s.startDelay;
        if(elapsed<0||elapsed>=s.duration){silence();return;}
        const back=s.finish==='return'?(s.duration+s.hold)/2:Infinity;
        const phase=elapsed>=back?1:0;
        if(phase===cue)return;
        cue=phase;
        sound.play(s.sound,elapsed-(phase?back:0),s.duration-elapsed);
    }
    let s=slideSettings(config),legacy=preview&&config.legacy===true;
    const images=[null,null],frames=[null,null];
    let disposed=false,playing=false,raf=null,timer=null;
    let time=0,epoch=0,last=-Infinity,hidden=null,previous=-1;
    const length=()=>s.startDelay+s.duration;
    const isForeground=config.layerPlacement==='foreground'||config.foreground===true;
    function fit(i){
        const image=images[i];
        if(!image)return;
        const c=frames[i]??=doc.createElement('canvas');
        const w=canvas.width,h=canvas.height;
        if(c.width!==w)c.width=w;
        if(c.height!==h)c.height=h;
        const g=c.getContext('2d');
        g.clearRect(0,0,w,h);
        if(legacy){g.drawImage(image,0,0,w,h);return;}
        const iw=image.naturalWidth||image.width,ih=image.naturalHeight||image.height;
        const n=i+1,scale=Math.max(w/iw,h/ih)*s['zoom'+n];
        const maxX=(iw*scale-w)/2,maxY=(ih*scale-h)/2;
        const dx=Math.max(-maxX,Math.min(maxX,s['offsetX'+n]*w));
        const dy=Math.max(-maxY,Math.min(maxY,s['offsetY'+n]*h));
        g.drawImage(image,dx-maxX,dy-maxY,iw*scale,ih*scale);
        if(preview)config.onFit?.(n,dx/w,dy/h);
    }
    function draw(at,pose,framing=false){
        if(disposed||!frames[0])return;
        time=at;
        const p=pose??slideProgress(s,at);
        config.onSlideTime?.(at,playing,p);
        if(previous===p&&playing&&!previousBlur)return;
        const moving=previous!==p&&pose===undefined;
        previous=p;
        previousBlur=moving&&!!s.blur;
        s.transparent=isForeground;
        if(framing)drawSlide(ctx,frames[0],frames[1],{...s,camera:null,distance:100,style:'push'},p);
        else drawSlide(ctx,frames[0],frames[1],s,p,moving?at:undefined);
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
        if(t<s.startDelay){if(cue>=0)silence();timer=setTimeout(schedule,Math.max(1,Math.min(100,(s.startDelay-t)*1000)));return;}
        playing=t<length();syncSound(t);
        draw(Math.min(t,length()));
        if(playing)schedule();
    }
    function play(offset=0){
        if(disposed||!frames[0])return;
        cancel();silence();last=-Infinity;previous=-1;
        epoch=performance.now()+(clock||preview?0:Number(config.playbackStartDelayMs)||0)-offset*1000;
        playing=!reduced&&!!frames[1];
        draw(reduced?length():offset);
        if(playing)schedule();
    }
    function pause(){cancel();silence();playing=false;config.onSlideTime?.(time,false,previous);}
    function visibility(){
        if(doc.hidden){hidden=performance.now();cancel();silence();}
        else{
            if(hidden!==null&&!clock)epoch+=performance.now()-hidden;
            hidden=null;schedule();
        }
    }
    function ready(a,b){
        if(disposed)return;
        if(!a){config.onError?.(1);return;}
        const size=slideSize(a.naturalWidth||a.width,a.naturalHeight||a.height);
        canvas.width=size.width;canvas.height=size.height;
        images[0]=a;images[1]=b;fit(0);fit(1);
        if(!b&&config.imgSrc2)config.onError?.(2);
        config.onResize?.(canvas);
        if(preview)draw(0);else play();
        config.onReady?.(!!b);config.onTransparentFrame?.();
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
        cancel();sound.dispose();disposed=true;playing=false;
        for(const image of pending)image.onload=image.onerror=null;
        pending.length=0;
        doc.removeEventListener('visibilitychange',visibility);
        for(const c of frames)if(c)c.width=c.height=1;
        frames.fill(null);images.fill(null);
    }
    cleanup.play=play;cleanup.pause=pause;
    cleanup.seek=(at,pose)=>{pause();draw(at,pose);};
    cleanup.follow=at=>{if(!disposed){syncSound(at);draw(at);}};
    cleanup.update=(input,at=time,pose,framing=false)=>{
        if(disposed)return;
        pause();
        const before=s,old=legacy;
        s=slideSettings(input);legacy=preview&&input.legacy===true;
        for(const n of [1,2]){
            if(old!==legacy||['zoom','offsetX','offsetY'].some(k=>before[k+n]!==s[k+n]))fit(n-1);
        }
        draw(at,pose,framing);
    };
    cleanup.inspect=()=>({playing,scheduled:raf!==null||timer!==null,
        pixels:frames[0]?(frames[1]?3:2)*canvas.width*canvas.height:0});
    doc.addEventListener('visibilitychange',visibility);
    acquire(config.imgSrc||config.layerImageSrc,a=>acquire(config.imgSrc2,b=>ready(a,b)));
    return cleanup;
}
