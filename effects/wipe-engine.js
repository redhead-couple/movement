// effects/wipe-engine.js

import { createEffectImage, mountPlannerTimedEffect } from './effect-media.js';
import { wipeSettings, wipeProgress, wipeMatte, wipeSize, wipeLabels } from './wipe-mask.js';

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
        imgSrc: '',       // Base Image
        imgSrc2: '',      // Wipe Image (The one appearing)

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

        // 1. Clear & Draw Base
        ctx.clearRect(0, 0, w, h);
        if (img1Ready) ctx.drawImage(img1, 0, 0, w, h);

        // 2. Draw Wipe (Clipped)
        if (img2Ready) {
            let progress = 0;
            if (timeElapsed > cfg.startDelay) {
                progress = (timeElapsed - cfg.startDelay) / cfg.duration;
                if (progress > 1) progress = 1;
            }

            // If progress is 0, we don't draw img2 yet
            if (progress > 0) {
                let sx, sy, sw, sh, dx, dy, dw, dh;
                let seamX1, seamY1, seamX2, seamY2;

                // --- DIRECTION LOGIC ---
                if (cfg.direction === 'right') {
                    // Reveal from Right side moving Left
                    // We draw the RIGHT slice of the image
                    const sliceW = w * progress;

                    sx = w - sliceW; sy = 0; sw = sliceW; sh = h;
                    dx = w - sliceW; dy = 0; dw = sliceW; dh = h;

                    // Seam line
                    seamX1 = w - sliceW; seamY1 = 0;
                    seamX2 = w - sliceW; seamY2 = h;

                } else if (cfg.direction === 'up') {
                    // Reveal from Bottom moving Up
                    const sliceH = h * progress;

                    sx = 0; sy = h - sliceH; sw = w; sh = sliceH;
                    dx = 0; dy = h - sliceH; dw = w; dh = sliceH;

                    seamX1 = 0; seamY1 = h - sliceH;
                    seamX2 = w; seamY2 = h - sliceH;

                } else if (cfg.direction === 'down') {
                    // Reveal from Top moving Down
                    const sliceH = h * progress;

                    sx = 0; sy = 0; sw = w; sh = sliceH;
                    dx = 0; dy = 0; dw = w; dh = sliceH;

                    seamX1 = 0; seamY1 = sliceH;
                    seamX2 = w; seamY2 = sliceH;

                } else {
                    // Default: 'left' (Reveal from Left moving Right)
                    const sliceW = w * progress;

                    sx = 0; sy = 0; sw = sliceW; sh = h;
                    dx = 0; dy = 0; dw = sliceW; dh = h;

                    seamX1 = sliceW; seamY1 = 0;
                    seamX2 = sliceW; seamY2 = h;
                }

                // Draw Slice
                ctx.drawImage(img2, sx, sy, sw, sh, dx, dy, dw, dh);

                // Draw Seam Line (White/Frosty)
                if (progress < 1) {
                    ctx.beginPath();
                    ctx.moveTo(seamX1, seamY1);
                    ctx.lineTo(seamX2, seamY2);
                    ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
                    ctx.lineWidth = 3;
                    ctx.stroke();
                }
            }
        }

        animationId = requestAnimationFrame(loop);
    }

    animationId = requestAnimationFrame(loop);

    return () => {
        active = false;
        cancelAnimationFrame(animationId);
    };
}

// Keep the original slice coordinates and seam for unversioned Wipes.
export function mount(canvas, ctx, config) {
    if(config.wipeVersion!==1&&!config.wipePreview)
        return mountPlannerTimedEffect(plannerUntimedMount, canvas, ctx, config);
    const doc=canvas.ownerDocument||document,preview=config.wipePreview===true;
    const clock=preview?null:config.playbackClock;
    const reduced=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const pending=[];
    let nativeWidth=1,nativeHeight=1;
    let s=wipeSettings(config),legacy=config.legacy===true,matte=null,original=null;
    let first=null,second=null,disposed=false,playing=false,raf=null,timer=null;
    let time=0,epoch=0,last=-Infinity,hidden=null,previous=-1;
    const length=()=>s.startDelay+s.duration;
    function raster(image,cover){
        const c=doc.createElement('canvas');
        c.width=canvas.width;c.height=canvas.height;
        if(!cover)c.getContext('2d').drawImage(image,0,0,c.width,c.height);
        return c;
    }
    function align(){
        if(!second)return;
        const w=canvas.width,h=canvas.height;
        const iw=original.naturalWidth||original.width,ih=original.naturalHeight||original.height;
        const scale=Math.max(w/iw,h/ih)*s.zoom;
        const fit=(size,extent,delta)=>{
            const start=(size-extent)/2+delta*size;
            return s.allowEdges?Math.max(.1*size-extent,Math.min(.9*size,start)):Math.max(size-extent,Math.min(0,start));
        };
        const x=fit(w,iw*scale,s.offsetX),y=fit(h,ih*scale,s.offsetY);
        if(!legacy&&preview)config.onAlignment?.((x-(w-iw*scale)/2)/w,(y-(h-ih*scale)/2)/h);
        const g=second.getContext('2d');
        g.clearRect(0,0,w,h);
        if(legacy)g.drawImage(original,0,0,nativeWidth,nativeHeight,0,0,w,h);
        else g.drawImage(original,x,y,iw*scale,ih*scale);
    }
    function draw(at,pose,aligning=false){
        if(disposed||!first)return;
        time=at;
        const p=pose??wipeProgress(s,at);
        config.onWipeTime?.(time,playing,p);
        if(previous===p&&playing)return;
        previous=p;
        const w=canvas.width,h=canvas.height;
        ctx.save();ctx.clearRect(0,0,w,h);
        if(!second||p<=0||aligning){
            ctx.drawImage(first,0,0);
            if(aligning&&second){ctx.globalAlpha=.5;ctx.drawImage(second,0,0);}
        }else{
            ctx.drawImage(second,0,0);
            if(p<1){
                matte.paint(p);
                ctx.globalCompositeOperation='destination-in';ctx.drawImage(matte.mask,0,0,w,h);
            }
            ctx.globalCompositeOperation='destination-over';ctx.drawImage(first,0,0);
            if(p<1&&matte.outline){
                ctx.globalCompositeOperation='source-over';ctx.drawImage(matte.rim,0,0,w,h);
            }
            if(legacy&&p<1){
                ctx.globalCompositeOperation='source-over';ctx.fillStyle='rgba(255,255,255,.6)';
                const seam=3*w/nativeWidth;
                if(s.direction==='up'||s.direction==='down')ctx.fillRect(0,h*(s.direction==='up'?1-p:p)-seam/2,w,seam);
                else ctx.fillRect(w*(s.direction==='right'?1-p:p)-seam/2,0,seam,h);
            }
        }
        if(!aligning&&second&&s.labels){
            ctx.globalCompositeOperation='source-over';
            wipeLabels(ctx,s,p,w,h);
        }
        ctx.restore();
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
        if(clock?.isRunning?.()===false){timer=setTimeout(schedule,100);return;}
        last=now;
        const t=clock?.getTime?clock.getTime(now,true):(now-epoch)/1000;
        if(t<s.startDelay){timer=setTimeout(schedule,Math.max(1,Math.min(100,(s.startDelay-t)*1000)));return;}
        playing=t<length();
        draw(Math.min(t,length()));
        if(playing)schedule();
    }
    function play(offset=0){
        if(disposed||!first)return;
        cancel();last=-Infinity;previous=-1;
        epoch=performance.now()+(clock||preview?0:Number(config.playbackStartDelayMs)||0)-offset*1000;
        playing=!reduced&&!!second;
        draw(reduced?length():offset);
        if(playing)schedule();
    }
    function pause(){cancel();playing=false;config.onWipeTime?.(time,false,previous);}
    function visibility(){
        if(doc.hidden){hidden=performance.now();cancel();}
        else{
            if(hidden!==null&&!clock)epoch+=performance.now()-hidden;
            hidden=null;schedule();
        }
    }
    function ready(a,b){
        if(disposed)return;
        if(!a){config.onError?.(1);return;}
        nativeWidth=a.naturalWidth||a.width;nativeHeight=a.naturalHeight||a.height;
        const size=wipeSize(nativeWidth,nativeHeight,580000);
        canvas.width=size.width;canvas.height=size.height;
        first=raster(a,false);
        if(b){
            original=b;second=raster(b,true);align();
            matte=wipeMatte(doc,s,size.width,size.height);
        }else if(config.imgSrc2)config.onError?.(2);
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
        cancel();disposed=true;playing=false;
        for(const image of pending)image.onload=image.onerror=null;
        pending.length=0;
        doc.removeEventListener('visibilitychange',visibility);
        for(const c of [first,second])if(c)c.width=c.height=1;
        matte?.dispose();first=second=matte=original=null;
    }
    cleanup.play=play;cleanup.pause=pause;
    cleanup.seek=(at,pose,aligning)=>{pause();draw(at,pose,aligning);};
    cleanup.update=(input,at=time,pose,aligning)=>{
        if(disposed)return;
        pause();
        const before=s,old=legacy;
        s=wipeSettings(input);legacy=input.legacy===true;
        if(old!==legacy||before.allowEdges!==s.allowEdges||before.zoom!==s.zoom||before.offsetX!==s.offsetX||before.offsetY!==s.offsetY)align();
        matte?.update(s);draw(at,pose,aligning);
    };
    if(preview)cleanup.match=fn=>first&&original&&fn(first,original);
    cleanup.inspect=()=>({playing,scheduled:raf!==null||timer!==null,
        pixels:first?(second?3:2)*canvas.width*canvas.height+(matte?.pixels||0):0});
    doc.addEventListener('visibilitychange',visibility);
    acquire(config.imgSrc||config.layerImageSrc,a=>acquire(config.imgSrc2,b=>ready(a,b)));
    return cleanup;
}
