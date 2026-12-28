// Shared view for a centered, clipped maker stage. The surface contains
// the artwork AND its editing controls. Resize its CSS box so handles keep
// their screen size and the canvas backing buffers never grow with zoom.
(() => {
    function create(stage, surface, { toolbar, focusPoint, canNavigate = () => true, onResize }) {
        const win = stage.ownerDocument.defaultView;
        const events = new AbortController();
        const listen = (node, type, handler, options) =>
            node.addEventListener(type, handler, { ...options, signal: events.signal });
        const buttons = [...toolbar.querySelectorAll('[data-view-zoom]')];
        const label = toolbar.querySelector('[data-view-level]');
        let fitWidth = 0, fitHeight = 0, scale = 1, manualCenter = false;
        let centerX = .5, centerY = .5, space = false, pan = null;

        function position(x, y) {
            // Keep the entire fitted area covered, including at both edges.
            const limit = .5 / scale;
            centerX = Math.max(limit, Math.min(1 - limit, x));
            centerY = Math.max(limit, Math.min(1 - limit, y));
            const dx = (.5 - centerX) * fitWidth * scale;
            const dy = (.5 - centerY) * fitHeight * scale;
            surface.style.transform = scale === 1 ? '' : 'translate(' + dx + 'px,' + dy + 'px)';
        }
        function updateCursor() {
            stage.classList.toggle('can-pan', space && scale > 1);
            stage.classList.toggle('panning', !!pan);
        }
        function resize() {
            if (scale === 1) manualCenter = false;
            surface.style.width = fitWidth * scale + 'px';
            surface.style.height = fitHeight * scale + 'px';
            position(centerX, centerY);
            for (const button of buttons) {
                button.setAttribute('aria-pressed', String(+button.dataset.viewZoom === scale));
            }
            if (label) label.textContent = buttons.some(b => +b.dataset.viewZoom === scale)
                ? 'Zoom' : Math.round(scale * 100) + '%';
            updateCursor();
            onResize?.();
        }
        function fit() {
            scale = 1;
            if (fitWidth) resize();
        }
        function reveal(point) {
            if (!point || scale === 1) return;
            manualCenter = false;
            const box = surface.getBoundingClientRect(), viewport = stage.getBoundingClientRect();
            const x = box.left + point.x * box.width, y = box.top + point.y * box.height;
            if (x < viewport.left + 20 || x > viewport.right - 20 ||
                y < viewport.top + 20 || y > viewport.bottom - 20) position(point.x, point.y);
        }
        for (const button of buttons) {
            listen(button, 'click', event => {
                if (pan || !canNavigate()) return;
                // Recenter the selection at each preset, including a point
                // that could only be partially centered at the previous scale.
                const point = !manualCenter && focusPoint?.();
                if (point) { centerX = point.x; centerY = point.y; }
                scale = Math.max(1, Math.min(8, +button.dataset.viewZoom));
                resize();
                if (event.detail) stage.focus({ preventScroll:true });
            });
        }
        listen(stage, 'wheel', event => {
            if (!event.deltaY || !fitWidth) return;
            event.preventDefault();
            if (pan || !canNavigate()) return;
            // Quarter-octave steps hit every preset exactly. Preserve the
            // normalized slide location under the pointer across the resize.
            const step = Math.round(Math.log2(scale) * 4) - Math.sign(event.deltaY);
            const next = 2 ** (Math.max(0, Math.min(12, step)) / 4);
            if (next === scale) return;
            const box = surface.getBoundingClientRect();
            centerX += ((event.clientX - box.left) / box.width - .5) * (1 - scale / next);
            centerY += ((event.clientY - box.top) / box.height - .5) * (1 - scale / next);
            manualCenter = true;
            scale = next;
            resize();
        }, { passive:false });

        function finishPan() {
            const old = pan;
            pan = null;
            if (old && stage.hasPointerCapture(old.id)) stage.releasePointerCapture(old.id);
            updateCursor();
        }
        function resetKeys() { space = false; finishPan(); }
        listen(win, 'keydown', event => {
            if (event.code !== 'Space' || scale === 1 || !canNavigate() || event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.target.isContentEditable || event.target.matches?.('input, textarea, select, summary')) return;
            if (event.target.closest?.('button') && !stage.matches(':hover')) return;
            event.preventDefault();
            space = true;
            updateCursor();
        });
        listen(win, 'keyup', event => {
            if (event.code === 'Space') { space = false; updateCursor(); }
        });
        listen(win, 'blur', resetKeys);
        listen(stage.ownerDocument, 'visibilitychange', resetKeys);
        // Capture before the maker can interpret a pan as a new click or edit.
        listen(stage, 'pointerdown', event => {
            if (!space || scale === 1 || !canNavigate() || !event.isPrimary || event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            stage.setPointerCapture(event.pointerId);
            pan = { id:event.pointerId, x:event.clientX, y:event.clientY, centerX, centerY };
            updateCursor();
        }, { capture:true });
        function movePan(event) {
            if (event.pointerId !== pan?.id) return;
            event.stopPropagation();
            manualCenter = true;
            position(pan.centerX - (event.clientX - pan.x) / (fitWidth * scale),
                pan.centerY - (event.clientY - pan.y) / (fitHeight * scale));
        }
        listen(stage, 'pointermove', movePan, { capture:true });
        for (const type of ['pointerup','pointercancel','lostpointercapture']) {
            listen(stage, type, event => {
                if (event.pointerId !== pan?.id) return;
                // The final move can be coalesced with pointerup on a fast drag.
                if (type === 'pointerup') movePan(event);
                else event.stopPropagation();
                finishPan();
            }, { capture:true });
        }
        return {
            layout(width, height) {
                fitWidth = width;
                fitHeight = height;
                resize();
            },
            fit, reveal,
            dispose() { resetKeys(); events.abort(); }
        };
    }
    window.MovementCanvasZoom = { create };
})();
