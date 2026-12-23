import { mount, zoomImageRect, resizeZoomState } from '../../effects/zoom-engine.js';

export function createZoomPreview(canvas, cfg, onChange, mountEffect = mount) {
    const area = document.getElementById('preview-area');
    const composition = document.getElementById('composition');
    const stage = document.getElementById('image-stage');
    const background = document.getElementById('background-layer');
    const selection = document.getElementById('selection');
    const outline = document.getElementById('image-outline');
    const handles = [...document.querySelectorAll('.resize-handle')];
    const status = document.getElementById('preview-status');
    let controller = null, stopBackground = null, backgroundRatio = null;
    let mode = 'start', imageStatus = 'empty', drag = null, disposed = false;
    const state = () => {
        const suffix = mode === 'end' ? 'End' : 'Start';
        return { zoom: cfg['zoom' + suffix], x: cfg['x' + suffix], y: cfg['y' + suffix] };
    };
    const patch = value => {
        const suffix = mode === 'end' ? 'End' : 'Start';
        onChange(Object.fromEntries(Object.entries(value).map(([key, v]) => [key + suffix, v])));
    };

    function layout() {
        const w = canvas.width || 1920, h = canvas.height || 1080;
        const ratio = backgroundRatio || w / h;
        // Composition and effect canvas use the player's centered contain layout.
        const cw = Math.max(w, h * ratio), ch = cw / ratio;
        const offsetX = (cw - w) / 2, offsetY = (ch - h) / 2;
        const current = state(), rect = zoomImageRect(current.zoom, current.x, current.y, w, h);
        const editing = mode !== 'play' && imageStatus === 'ready';
        const points = [[rect.x, rect.y], [rect.x + rect.width, rect.y],
            [rect.x + rect.width, rect.y + rect.height], [rect.x, rect.y + rect.height]];
        // Frame both states together so switching Start/End/Play never changes
        // the apparent size of the slideshow frame. Keep oversized corners in
        // reach, and freeze the view during a drag so the pointer stays stable.
        if (!drag) {
            const states = imageStatus === 'ready' ? ['Start', 'End'].map(suffix =>
                zoomImageRect(cfg['zoom' + suffix], cfg['x' + suffix], cfg['y' + suffix], w, h)) : [];
            const left = Math.min(0, ...states.map(r => offsetX + r.x));
            const top = Math.min(0, ...states.map(r => offsetY + r.y));
            const right = Math.max(cw, ...states.map(r => offsetX + r.x + r.width));
            const bottom = Math.max(ch, ...states.map(r => offsetY + r.y + r.height));
            const scale = Math.max(0, Math.min((area.clientWidth - 40) / (right - left), (area.clientHeight - 40) / (bottom - top)));
            Object.assign(composition.style, { width: `${cw * scale}px`, height: `${ch * scale}px`,
                left: `${(area.clientWidth - (right - left) * scale) / 2 - left * scale}px`,
                top: `${(area.clientHeight - (bottom - top) * scale) / 2 - top * scale}px` });
            Object.assign(stage.style, { width: `${w * scale}px`, height: `${h * scale}px`, left: `${offsetX * scale}px`, top: `${offsetY * scale}px` });
        }
        selection.setAttribute('viewBox', `0 0 ${w} ${h}`);
        selection.style.display = editing ? '' : 'none';
        outline.setAttribute('points', points.map(p => p.join(',')).join(' '));
        handles.forEach((handle, i) => {
            handle.hidden = !editing;
            handle.style.left = `${points[i][0] / w * 100}%`;
            handle.style.top = `${points[i][1] / h * 100}%`;
        });
        status.textContent = imageStatus === 'error' ? 'Could not load the image. Choose it again from the library.'
            : imageStatus === 'loading' ? 'Loading image…'
            : imageStatus === 'empty' ? 'Choose an image to start.'
            : mode === 'play' ? 'Animation preview — choose Start or End to edit.'
            : `Editing ${mode === 'start' ? 'Start' : 'End'}${backgroundRatio ? ' over the slide background' : ''}`;
    }

    function render(source, nextMode) {
        if (disposed) return;
        if (mode !== nextMode) drag = null;
        mode = nextMode;
        if (!controller && !source) { layout(); return; }
        const config = { ...cfg, imgSrc: source, onResize: layout,
            onImageStatus: value => { imageStatus = value; layout(); } };
        if (!controller) controller = mountEffect(canvas, canvas.getContext('2d'), config);
        if (mode === 'play') controller.restart(config);
        else controller.showState(mode === 'end' ? 1 : 0, config);
        layout();
    }

    function begin(event, corner) {
        if (mode === 'play' || imageStatus !== 'ready' || drag || event.button !== 0) return;
        event.preventDefault();
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, corner,
            state: state(), rect: stage.getBoundingClientRect() };
        event.currentTarget.setPointerCapture(event.pointerId);
    }
    function move(event) {
        if (!drag || event.pointerId !== drag.id) return;
        const dx = (event.clientX - drag.x) * canvas.width / drag.rect.width;
        const dy = (event.clientY - drag.y) * canvas.height / drag.rect.height;
        patch(drag.corner === null ? {
            x: Math.max(0, Math.min(1, drag.state.x - dx / (canvas.width * drag.state.zoom))),
            y: Math.max(0, Math.min(1, drag.state.y - dy / (canvas.height * drag.state.zoom)))
        } : resizeZoomState(drag.state, drag.corner, dx, dy, canvas.width, canvas.height));
    }
    [outline, ...handles].forEach(target => {
        target.addEventListener('pointerdown', e => begin(e, target === outline ? null : Number(target.dataset.corner)));
        target.addEventListener('pointermove', move);
        target.addEventListener('pointerup', e => { move(e); drag = null; layout(); });
        target.addEventListener('pointercancel', () => { if (drag) { const old = drag.state; drag = null; patch(old); } });
        target.addEventListener('lostpointercapture', () => { drag = null; layout(); });
    });
    handles.forEach((handle, corner) => handle.addEventListener('keydown', event => {
        if (mode === 'play' || imageStatus !== 'ready' || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        const amount = event.shiftKey ? 10 : 1;
        patch(resizeZoomState(state(), corner,
            event.key === 'ArrowRight' ? amount : event.key === 'ArrowLeft' ? -amount : 0,
            event.key === 'ArrowDown' ? amount : event.key === 'ArrowUp' ? -amount : 0, canvas.width, canvas.height));
    }));

    async function loadBackground() {
        let context;
        try { context = window.top?.getMakerPreviewBackground?.(); } catch { /* Standalone/Planner preview. */ }
        // The editor returns null when editing the background layer itself.
        if (!context?.src && !context?.effect) return;
        try {
            if (context.effect) {
                const slug = context.effect.engine;
                const registry = await fetch(new URL('../../effects/registry.json', import.meta.url)).then(r => r.json());
                if (!/^[a-z0-9-]+$/.test(slug) || !registry.some(group => (group.engines || '').split(',').map(s => s.trim()).includes(slug))) throw Error('Unavailable effect');
                const engine = await import(new URL(`../../effects/${slug}-engine.js`, import.meta.url));
                if (disposed) return;
                const bgCanvas = document.createElement('canvas');
                background.replaceChildren(bgCanvas);
                stopBackground = engine.mount(bgCanvas, bgCanvas.getContext('2d'), { ...context.effect.config,
                    layerPlacement: 'background', layerImageSrc: context.src || '',
                    onResize: c => { backgroundRatio = c.width / c.height; layout(); } });
                backgroundRatio = bgCanvas.width / bgCanvas.height;
            } else {
                const img = new Image(); img.src = context.src; await img.decode();
                if (disposed) return;
                background.replaceChildren(img); backgroundRatio = img.naturalWidth / img.naturalHeight;
            }
            layout();
        } catch { status.textContent = 'Could not preview the slide background.'; }
    }
    const observer = new ResizeObserver(layout); observer.observe(area);
    loadBackground();
    return { render, dispose() { disposed = true; drag = null; controller?.(); stopBackground?.(); observer.disconnect(); } };
}
