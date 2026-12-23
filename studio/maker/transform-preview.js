import { mount, transformGeometry, resizeTransform } from '../../effects/transform-engine.js';

// Project the new pivot onto the two visible image edges. These already
// include rotation, fitting and both flips. Moving X/Y to the same stage
// point keeps every pixel in place while changing the rotation origin.
function moveTransformAnchor(g, stageW, stageH, dx = 0, dy = 0, reset = false) {
    const [origin, right, , bottom] = g.corners;
    const px = g.posX + dx - origin.x, py = g.posY + dy - origin.y;
    function fraction(end) {
        if (reset) return .5;
        const vx = end.x - origin.x, vy = end.y - origin.y;
        return Math.max(0, Math.min(1, (px * vx + py * vy) / (vx * vx + vy * vy)));
    }
    const x = fraction(right), y = fraction(bottom);
    const position = axis => origin[axis] + (right[axis] - origin[axis]) * x + (bottom[axis] - origin[axis]) * y;
    return {
        anchor: reset ? 'center' : { x, y },
        x: position('x') / stageW * 100,
        y: position('y') / stageH * 100
    };
}

// Axis-aligned bounds of the visible, transformed rectangle in stage pixels.
export function transformBounds(g) {
    const xs=g.corners.map(p=>p.x), ys=g.corners.map(p=>p.y);
    const left=Math.min(...xs), right=Math.max(...xs), top=Math.min(...ys), bottom=Math.max(...ys);
    return {left,right,top,bottom,middleX:(left+right)/2,middleY:(top+bottom)/2};
}

function nearestGuide(min, mid, max, length, delta, threshold) {
    let closest=null;
    for (const [from,to] of [[mid,length/2],[min,0],[max,length]]) {
        const correction=to-(from+delta);
        if (Math.abs(correction)<=threshold && (!closest || Math.abs(correction)<Math.abs(closest.correction))) {
            closest={to,correction};
        }
    }
    return closest;
}

export function createTransformPreview(canvas, cfg, onChange) {
    const area = document.getElementById('preview-area');
    const composition = document.getElementById('composition');
    const stage = document.getElementById('image-stage');
    const background = document.getElementById('background-layer');
    const selection = document.getElementById('selection');
    const outline = document.getElementById('image-outline');
    const rotate = document.getElementById('rotate-handle');
    const stem = document.getElementById('rotate-stem');
    const angleLabel = document.getElementById('angle');
    const guideX = document.getElementById('guide-x'), guideY = document.getElementById('guide-y');
    const snap = document.getElementById('snap');
    let comparison = null;
    const handles = [...document.querySelectorAll('.resize-handle')];
    const anchor = document.getElementById('anchor-handle');
    const showAnchor = document.getElementById('show-anchor');
    const resetAnchor = document.getElementById('reset-anchor');
    const status = document.getElementById('preview-status');
    let image = null, source = null, pending = null, cleanup = null, stopBackground = null;
    let backgroundRatio = null, disposed = false, drag = null;
    let backgroundStatus = 'No slide background. Open from a foreground layer to preview it.';
    const width = () => Number(cfg.stageWidth) || 1920;
    const height = () => Number(cfg.stageHeight) || 1080;
    const geometry = () => transformGeometry(cfg, width(), height(), image.naturalWidth, image.naturalHeight);

    function layout() {
        const ratio = backgroundRatio || width() / height();
        const w = Math.max(1,Math.min(area.clientWidth-40, (area.clientHeight-96) * ratio));
        const h = w / ratio;
        composition.style.width = `${w}px`;
        composition.style.height = `${h}px`;
        const scale = Math.min(w / width(), h / height());
        Object.assign(stage.style, { width: `${width() * scale}px`, height: `${height() * scale}px`,
            left: `${(w - width() * scale) / 2}px`, top: `${(h - height() * scale) / 2}px` });
        selection.setAttribute('viewBox', `0 0 ${width()} ${height()}`);
        const g = image && geometry();
        outline.setAttribute('points', g ? g.corners.map(p => `${p.x},${p.y}`).join(' ') : '');
        anchor.hidden = !g || !showAnchor.checked;
        resetAnchor.disabled = !g || cfg.anchor === 'center';
        if (!anchor.hidden) {
            anchor.style.left = `${g.posX / width() * 100}%`;
            anchor.style.top = `${g.posY / height() * 100}%`;
        }
        rotate.hidden = !g;
        stem.style.display = g ? '' : 'none';
        if (g) {
            const a=(Number(cfg.rotation)||0)*Math.PI/180;
            const center=transformBounds(g);
            const dx=Math.sin(a), dy=-Math.cos(a);
            const topX=center.middleX+dx*g.visibleH/2, topY=center.middleY+dy*g.visibleH/2;
            const offset=32/scale;
            let x=topX+dx*offset, y=topY+dy*offset;
            // Keep the control reachable even when the rotated frame extends off stage.
            const limitX=(area.clientWidth-32)/scale/2,limitY=(area.clientHeight-32)/scale/2;
            x=Math.max(width()/2-limitX,Math.min(width()/2+limitX,x));
            y=Math.max(height()/2-limitY,Math.min(height()/2+limitY,y));
            rotate.style.left=x/width()*100+'%';
            rotate.style.top=y/height()*100+'%';
            for (const [key,value] of Object.entries({x1:topX,y1:topY,x2:x,y2:y})) stem.setAttribute(key,value);
            angleLabel.textContent=Math.round(cfg.rotation)+'°';
        }
        handles.forEach((handle, i) => {
            handle.hidden = !image;
            if (!image) return;
            const p = g.corners[i];
            handle.style.left = `${p.x / width() * 100}%`;
            handle.style.top = `${p.y / height() * 100}%`;
            const opposite = g.corners[(i + 2) % 4];
            const angle = (Math.atan2(p.y - opposite.y, p.x - opposite.x) * 180 / Math.PI + 360) % 180;
            handle.style.cursor = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][Math.round(angle / 45) % 4];
        });
    }

    function draw() {
        if (disposed) return;
        const current=comparison ? {...cfg,...comparison} : cfg;
        if (cleanup && canvas.width === width() && canvas.height === height()) cleanup.update(current);
        else {
            cleanup?.();
            cleanup = mount(canvas, canvas.getContext('2d'), { ...current, imgSrc: image ? source : '',
                preloadedImages: new Map(image ? [[source, image]] : []) });
        }
        layout();
    }

    function render(nextSource) {
        if (nextSource === source) { draw(); return; }
        source = nextSource;
        image = null;
        cleanup?.(); cleanup = null;
        if (pending) { pending.onload = pending.onerror = null; pending = null; }
        draw();
        if (!source) { status.textContent = 'Choose an image to start. ' + backgroundStatus; return; }
        status.textContent = 'Loading image…';
        const loaded = new Image(); pending = loaded;
        loaded.onload = () => {
            if (disposed || pending !== loaded) return;
            image = loaded; pending = null;
            cleanup?.(); cleanup = null;
            draw(); status.textContent = backgroundStatus;
        };
        loaded.onerror = () => { if (pending === loaded) { pending = null; status.textContent = 'Could not load the image. Choose it again from the library.'; } };
        loaded.src = source;
    }

    function align(action) {
        if (!image) return;
        const current = geometry();
        const w=width(), h=height();
        if (action==='fit' || action==='fill') {
            // Fit the rotated image inside the stage or cover all four corners.
            const a=cfg.rotation*Math.PI/180, c=Math.abs(Math.cos(a)), s=Math.abs(Math.sin(a));
            const iw=image.naturalWidth, ih=image.naturalHeight;
            const factor=Math.min(w/(iw*c+ih*s),h/(iw*s+ih*c));
            const bw=action==='fit' ? iw*factor : w*c+h*s;
            const bh=action==='fit' ? ih*factor : h*c+w*s;
            cfg.scale=Math.min(3,Math.max(1,bw/(3*w),bh/(3*h)));
            cfg.width=Math.min(300,Math.max(1,100*bw/w/cfg.scale));
            cfg.height=Math.min(300,Math.max(1,100*bh/h/cfg.scale));
            cfg.fit=action==='fit'?'contain':'cover';
            action='center';
        }
        const box=transformBounds(action==='center' ? geometry() : current);
        if (action==='left') cfg.x-=box.left/w*100;
        if (action==='right') cfg.x+=(w-box.right)/w*100;
        if (action==='top') cfg.y-=box.top/h*100;
        if (action==='bottom') cfg.y+=(h-box.bottom)/h*100;
        if (action==='middleX' || action==='center') cfg.x+=(w/2-box.middleX)/w*100;
        if (action==='middleY' || action==='center') cfg.y+=(h/2-box.middleY)/h*100;
    }

    function cornerColor() {
        if (!image) return null;
        const c=document.createElement('canvas');
        c.width=c.height=1;
        const g=c.getContext('2d');
        try {
            g.drawImage(image,0,0,1,1,0,0,1,1);
            const rgba=g.getImageData(0,0,1,1).data;
            return rgba[3]<128 ? null : '#'+[...rgba.slice(0,3)].map(v=>v.toString(16).padStart(2,'0')).join('');
        } catch { return null; }
    }

    function commit(before) {
        onChange(before);
        area.dispatchEvent(new Event('change',{bubbles:true}));
    }
    showAnchor.addEventListener('change', layout);
    resetAnchor.addEventListener('click', () => {
        if (!image) return;
        const before={...cfg};
        Object.assign(cfg,moveTransformAnchor(geometry(),width(),height(),0,0,true));
        commit(before);
    });

    function applyDrag(event) {
        if (!drag || event.pointerId!==drag.id) return;
        const dx=(event.clientX-drag.x)*width()/drag.rect.width;
        const dy=(event.clientY-drag.y)*height()/drag.rect.height;
        const g=drag.geometry, start=drag.config;
        if (!dx && !dy) {
            Object.assign(cfg,start);
            guideX.hidden=guideY.hidden=true;
        } else if (drag.target===anchor) {
            Object.assign(cfg,moveTransformAnchor(g,width(),height(),dx,dy));
        } else if (drag.target===rotate) {
            const change=Math.atan2(drag.vy+dy,drag.vx+dx)-Math.atan2(drag.vy,drag.vx);
            const step=event.shiftKey ? 15 : 1;
            const angle=Math.round((start.rotation+change*180/Math.PI)/step)*step;
            cfg.rotation=((angle+540)%360)-180;
        } else if (drag.target===outline) {
            const bounds=transformBounds(g);
            const horizontal=nearestGuide(bounds.left,bounds.middleX,bounds.right,width(),dx,6*width()/drag.rect.width);
            const vertical=nearestGuide(bounds.top,bounds.middleY,bounds.bottom,height(),dy,6*height()/drag.rect.height);
            const magnet=snap.checked && !event.altKey;
            guideX.hidden=!horizontal;
            guideY.hidden=!vertical;
            if (horizontal) guideX.style.left=horizontal.to/width()*100+'%';
            if (vertical) guideY.style.top=vertical.to/height()*100+'%';
            cfg.x=start.x+(dx+(magnet && horizontal ? horizontal.correction : 0))/width()*100;
            cfg.y=start.y+(dy+(magnet && vertical ? vertical.correction : 0))/height()*100;
        } else {
            Object.assign(cfg,resizeTransform(start,g,Number(drag.target.dataset.corner),dx,dy,width(),height()));
        }
        onChange();
    }
    function begin(event) {
        if (!image || drag || comparison || event.button!==0) return;
        event.preventDefault();
        const g=geometry(), rect=stage.getBoundingClientRect();
        area.focus({preventScroll:true});
        drag={id:event.pointerId,x:event.clientX,y:event.clientY,target:event.currentTarget,
            config:{...cfg},geometry:g,rect,
            vx:(event.clientX-rect.left)*width()/rect.width-g.posX,
            vy:(event.clientY-rect.top)*height()/rect.height-g.posY};
        angleLabel.hidden=drag.target!==rotate;
        event.currentTarget.setPointerCapture(event.pointerId);
    }
    function finish(event,cancel) {
        if (!drag || drag.id!==event.pointerId) return;
        const before=drag.config;
        if (cancel) Object.assign(cfg,before);
        else applyDrag(event);
        drag=null;
        guideX.hidden=guideY.hidden=angleLabel.hidden=true;
        if (cancel) onChange(); else commit(before);
    }
    for (const target of [outline,...handles,anchor,rotate]) {
        target.addEventListener('pointerdown',begin);
        target.addEventListener('pointermove',applyDrag);
        target.addEventListener('pointerup',e=>finish(e,false));
        target.addEventListener('pointercancel',e=>finish(e,true));
        target.addEventListener('lostpointercapture',e=>finish(e,true));
    }
    rotate.addEventListener('dblclick',()=>{
        const before={...cfg}; cfg.rotation=0; commit(before);
    });
    area.addEventListener('keydown',event=>{
        if (!image || drag || comparison || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        const amount=event.shiftKey ? 10 : 1;
        const dx=event.key==='ArrowRight'?amount:event.key==='ArrowLeft'?-amount:0;
        const dy=event.key==='ArrowDown'?amount:event.key==='ArrowUp'?-amount:0;
        const before={...cfg};
        if (event.target===anchor) Object.assign(cfg,moveTransformAnchor(geometry(),width(),height(),dx,dy));
        else if (handles.includes(event.target)) Object.assign(cfg,resizeTransform(cfg,geometry(),handles.indexOf(event.target),dx,dy,width(),height()));
        else if (event.target===rotate) cfg.rotation=Math.max(-180,Math.min(180,cfg.rotation+(dx||dy)));
        else {cfg.x+=dx/width()*100;cfg.y+=dy/height()*100;}
        commit(before);
    });

    async function loadBackground() {
        let context;
        try { context = window.top?.getMakerPreviewBackground?.(); } catch { /* Standalone maker. */ }
        if (!context?.src && !context?.effect) return;
        try {
            if (context.effect) {
                const slug = context.effect.engine;
                const registry = await fetch(new URL('../../effects/registry.json', import.meta.url)).then(r => r.json());
                const approved = registry.some(group => (group.engines || '').split(',').map(s => s.trim()).includes(slug));
                if (!approved || !/^[a-z0-9-]+$/.test(slug)) throw new Error('Unavailable background effect');
                const engine = await import(new URL(`../../effects/${slug}-engine.js`, import.meta.url));
                if (disposed) return;
                const bgCanvas = document.createElement('canvas');
                background.replaceChildren(bgCanvas);
                stopBackground = engine.mount(bgCanvas, bgCanvas.getContext('2d'), { ...context.effect.config,
                    layerPlacement: 'background', layerImageSrc: context.src || '',
                    onResize: c => { backgroundRatio = c.width / c.height; layout(); } });
                backgroundRatio = bgCanvas.width / bgCanvas.height;
                backgroundStatus = 'Slide background effect is playing behind the image.';
            } else {
                const bgImage = new Image(); bgImage.src = context.src;
                await bgImage.decode();
                if (disposed) return;
                backgroundRatio = bgImage.naturalWidth / bgImage.naturalHeight;
                background.replaceChildren(bgImage);
                backgroundStatus = 'Slide background preview';
            }
            status.textContent = backgroundStatus; layout();
        } catch {
            backgroundStatus = 'Could not preview the slide background.';
            status.textContent = backgroundStatus;
        }
    }
    const observer = new ResizeObserver(layout); observer.observe(area);
    window.addEventListener('pagehide', () => {
        disposed = true; cleanup?.(); stopBackground?.(); observer.disconnect();
        if (pending) pending.onload = pending.onerror = null;
    }, { once: true });
    loadBackground();
    return {render,align,cornerColor,compare(original) {
        comparison=original;
        document.getElementById('stage').classList.toggle('comparing',!!original);
        draw();
    }};
}
