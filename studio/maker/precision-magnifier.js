// Shared editing aid. Supply a positioned surface and a back-to-front list
// of visible images, canvases and positioned text. Points are normalized to
// the surface, so grabbing the edge of a handle still targets its center.
(() => {
    function create(surface, sources, keepClear = null) {
        const doc = surface.ownerDocument, win = doc.defaultView;
        const panel = doc.createElement('div'), target = doc.createElement('div');
        const content = doc.createElement('div');
        const overlay = 'pointer-events:none;z-index:2147483647;border-radius:50%;';
        panel.className = 'precision-magnifier';
        panel.style.cssText = overlay + 'position:fixed;left:0;top:0;overflow:hidden;background:#182432;outline:2px solid white;box-shadow:0 0 0 4px #101826,0 5px 22px #0009;';
        target.style.cssText = overlay + 'position:absolute;width:16px;height:16px;transform:translate(-50%,-50%);border:1.5px solid white;box-shadow:0 0 0 1px #101826,inset 0 0 0 1px #101826;';
        panel.inert = target.inert = true;
        panel.setAttribute('aria-hidden','true');
        target.setAttribute('aria-hidden','true');
        panel.hidden = target.hidden = true;
        panel.append(content);
        // The gap leaves the exact pixel under the crosshair unobstructed.
        const cross = doc.createElementNS('http://www.w3.org/2000/svg','svg');
        cross.setAttribute('viewBox','-24 -24 48 48');
        cross.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:48px;height:48px;';
        for (const [color, width] of [['#081424',4],['#fff',2]]) {
            const lines = doc.createElementNS(cross.namespaceURI,'path');
            lines.setAttribute('d','M-22 0H-4 M4 0H22 M0 -22V-4 M0 4V22');
            lines.setAttribute('stroke',color);
            lines.setAttribute('stroke-width',width);
            cross.append(lines);
        }
        panel.append(cross);
        doc.body.append(panel);
        surface.append(target);

        let point, zoom, frame, size, groups = [];
        function prepare() {
            content.replaceChildren();
            groups = [];
            let group;
            for (const source of sources()) {
                if (!source || source.hidden) continue;
                if (!source.matches('canvas,img')) {
                    // Keep line wrapping, fonts and inline formatting at the
                    // original stage width, then scale the whole text layer.
                    group = null;
                    const box = doc.createElement('div');
                    box.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;overflow:hidden;';
                    const clone = source.cloneNode(true);
                    clone.style.zIndex = 'auto';
                    box.append(clone);
                    content.append(box);
                    groups.push({ box });
                    continue;
                }
                if (!group) {
                    const canvas = doc.createElement('canvas');
                    canvas.width = canvas.height = Math.ceil(size * Math.min(2, win.devicePixelRatio || 1));
                    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;max-width:none;max-height:none;box-shadow:none;';
                    group = { ctx:canvas.getContext('2d'), media:[] };
                    groups.push(group);
                    content.append(canvas);
                }
                group.media.push(source);
            }
        }
        function render() {
            frame = null;
            const rect = surface.getBoundingClientRect();
            const x = point.x * rect.width, y = point.y * rect.height;
            const cx = rect.left + x, cy = rect.top + y;
            const dx = size / 2 - x * zoom, dy = size / 2 - y * zoom;
            const gap = 28;
            const maxX = win.innerWidth - size - 6, maxY = win.innerHeight - size - 6;
            let left = cx + gap <= maxX ? cx + gap : cx - size - gap;
            let top = Math.min(maxY, Math.max(6, cy - size / 2));
            // A maker may supply a live outline to leave unobstructed. Choose
            // its nearest free side, falling back to the usual pointer offset.
            const bounds = keepClear?.getBoundingClientRect();
            if (bounds && (bounds.width || bounds.height)) {
                const middle = Math.min(maxX, Math.max(6, cx - size / 2));
                const choices = [
                    [Math.max(bounds.right, cx) + gap, top],
                    [Math.min(bounds.left, cx) - gap - size, top],
                    [middle, Math.min(bounds.top, cy) - gap - size],
                    [middle, Math.max(bounds.bottom, cy) + gap]
                ];
                let best = Infinity;
                for (const [u,v] of choices) {
                    if (u < 6 || v < 6 || u > maxX || v > maxY) continue;
                    const distance = Math.hypot(u + size/2 - cx, v + size/2 - cy);
                    if (distance < best) { best = distance; left = u; top = v; }
                }
            }
            panel.style.transform = 'translate(' + Math.max(6,left) + 'px,' + top + 'px)';
            target.style.left = point.x * 100 + '%';
            target.style.top = point.y * 100 + '%';
            for (const { box, ctx, media } of groups) {
                if (box) {
                    box.style.width = rect.width + 'px';
                    box.style.height = rect.height + 'px';
                    box.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + zoom + ')';
                    continue;
                }
                // Draw only into the small lens. No pixel reads, exports or
                // network requests, even for protected desktop project images.
                const ratio = ctx.canvas.width / size;
                ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
                ctx.clearRect(0,0,size,size);
                ctx.save();
                ctx.translate(dx,dy);
                ctx.scale(zoom,zoom);
                ctx.beginPath();
                ctx.rect(0,0,rect.width,rect.height);
                ctx.clip();
                for (const source of media) {
                    const bounds = source.getBoundingClientRect();
                    const w = source.naturalWidth ?? source.width, h = source.naturalHeight ?? source.height;
                    if (!w || !h || !bounds.width || !bounds.height) continue;
                    const style = win.getComputedStyle(source);
                    const scale = Math.min(bounds.width / w, bounds.height / h);
                    const width = style.objectFit === 'contain' ? w * scale : bounds.width;
                    const height = style.objectFit === 'contain' ? h * scale : bounds.height;
                    ctx.globalAlpha = Number(style.opacity);
                    ctx.drawImage(source, bounds.left - rect.left + (bounds.width - width) / 2,
                        bounds.top - rect.top + (bounds.height - height) / 2, width, height);
                }
                ctx.restore();
            }
        }
        function hide() {
            if (frame != null) win.cancelAnimationFrame(frame);
            frame = point = null;
            panel.hidden = target.hidden = true;
            content.replaceChildren();
            groups = [];
        }
        return {
            show(position, factor = 4) {
                point = position;
                zoom = [2,4,8].includes(factor) ? factor : 4;
                size = Math.min(176, Math.floor(win.innerWidth * .38), win.innerHeight - 16);
                panel.style.width = panel.style.height = size + 'px';
                prepare();
                panel.hidden = target.hidden = false;
                render();
            },
            move(position) {
                if (!point) return;
                point = position;
                if (frame == null) frame = win.requestAnimationFrame(render);
            },
            hide,
            dispose() { hide(); panel.remove(); target.remove(); }
        };
    }
    window.MovementPrecisionMagnifier = { create };
})();
