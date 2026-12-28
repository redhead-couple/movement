// A maker supplies its own active canvas and time. Everything else in this
// composition is read-only and lives only as long as the preview.
(() => {
    const timelineUrl = new URL('layer-timeline.js', document.currentScript.src);
    function scene() {
        if (window.PlannerPreviewScene) return window.PlannerPreviewScene;
        try { return window.top.getMakerPreviewScene?.(); } catch { return null; }
    }
    function local(src) {
        if (!src || typeof src !== 'string') return '';
        try {
            const url = new URL(src, document.baseURI);
            return (url.protocol === location.protocol && url.host === location.host)
                || url.protocol === 'movement-project:' || url.protocol === 'blob:'
                || /^data:image\//i.test(src) ? url.href : '';
        } catch { return ''; }
    }
    function prepareConfig(value, sources) {
        if (Array.isArray(value)) return value.map(item => prepareConfig(item, sources));
        if (value && typeof value === 'object') return Object.fromEntries(
            Object.entries(value).map(([key,item]) => [key,prepareConfig(item, sources)]));
        if (typeof value !== 'string') return value;
        if (/^(?:https?:|movement-project:|blob:|data:|\/\/|\/api\/)/i.test(value)
            || /\.(?:png|jpe?g|webp|gif|avif|bmp|svg)(?:[?#]|$)/i.test(value)) {
            const src = local(value);
            if (src && !/\.(?:mp3|wav|ogg|m4a|aac|flac)(?:[?#]|$)/i.test(src)) sources.add(src);
            return src;
        }
        return value;
    }
    function create(surface, canvas, data) {
        const { target, foregroundLayers, background } = data;
        const layers = [], texts = [], animated = [], images = new Map();
        let frame, timeline, disposed = false, visible = true, seconds = 0, editing = true;
        let duration, previous = -1, lastEditing, activeBase;
        const top = foregroundLayers.length + 3;
        const fill = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
        const media = fill + 'display:block;object-fit:contain;max-width:none;max-height:none;box-shadow:none;';
        function decoded(src) {
            if (!src) return null;
            if (!images.has(src)) {
                const image = new Image();
                image.src = src;
                images.set(src, image.decode().then(() => image, () => null));
            }
            return images.get(src);
        }
        function add(layer, index) {
            if (!layer || (index >= 0 && index === target)) return;
            const box = document.createElement('div');
            box.inert = true;
            box.setAttribute('aria-hidden', 'true');
            box.dataset.previewLayer = String(index);
            const effect = layer.effect;
            const raised = effect?.engine === 'cursor-move-and-click' && Array.isArray(effect.config?.actions)
                && effect.config.alwaysOnTop === true;
            box.style.cssText = fill + 'overflow:hidden;z-index:' + (raised ? top : index < 0 ? 1 : index + 3);
            surface.insertBefore(box, canvas);
            layers.push(box);
            if (layer.kind === 'text') {
                const options = { link: !!layer.link };
                texts.push({ view: MovementText.mount(box, layer, options), options });
                return;
            }
            const image = new Image();
            image.style.cssText = media;
            box.append(image);
            if (index < 0 && target < 0) activeBase = image;
            const src = local(layer.src);
            if (src) image.src = src;
            if (raised && index < 0) {
                image.style.zIndex = '1';
                surface.insertBefore(image, box);
                layers.push(image);
            }
            if (!effect?.engine) return;
            const sources = new Set();
            const config = prepareConfig(effect.config && typeof effect.config === 'object' ? effect.config : {}, sources);
            config.imgSrc = local(config.imgSrc) || src;
            if (config.imgSrc) sources.add(config.imgSrc);
            if (src) sources.add(src);
            if (effect.engine === 'appear') {
                config.appearPreview = true;
            }
            animated.push({ box, image, index, src, engine: effect.engine, config, sources, raised });
        }
        add(background, -1);
        foregroundLayers.forEach(add);
        function unmount(rewind = false) {
            for (const item of animated) {
                // Static transforms and directly sampled layers can keep their
                // decoded surfaces across backward seeks and repeated loops.
                if (rewind && (item.timing || item.engine === 'transform')) continue;
                if (typeof item.stop === 'function') item.stop();
                item.stop = null;
                item.canvas?.remove();
                item.canvas = null;
                item.image.hidden = false;
            }
            timeline?.reset();
            previous = -1;
        }
        function start() {
            for (const item of animated) {
                if (item.canvas || !item.module?.mount) continue;
                const layer = document.createElement('canvas');
                layer.style.cssText = media;
                layer.width = 1920;
                layer.height = 1080;
                item.box.append(layer);
                const bg = item.index < 0;
                try {
                    item.stop = item.module.mount(layer, layer.getContext('2d'), {
                        ...item.config, preloadedImages: item.preloaded, playbackClock: timeline.clock,
                        slideBackgroundImage: item.slideImage, layerImageSrc: item.src,
                        layerPlacement: bg ? 'background' : 'foreground',
                        sound: 'off', interactive: false, cursorOverlay: !!(bg && item.raised),
                        onDepthMotion: bg && item.config.syncLayers ? transform => {
                            for (const box of layers) {
                                const ref = foregroundLayers[box.dataset.previewLayer];
                                if (ref && !ref.link && !ref.effect && ref.kind !== 'text') box.firstChild.style.transform = transform;
                            }
                        } : undefined
                    });
                    item.canvas = layer;
                    if (item.engine === 'appear') {
                        item.timing = item.module.appearTiming(item.module.normalizeConfig(item.config));
                    }
                    item.image.hidden = !(bg && item.raised);
                } catch {
                    layer.remove(); // Keep the original image if an engine cannot mount.
                }
            }
            timeline.advance(0);
            previous = 0;
        }
        function draw() {
            if (disposed || !visible) return;
            for (const { view, options } of texts) {
                options.preview = editing;
                view.paint(seconds, duration);
            }
            if (!timeline || (seconds === previous && lastEditing === editing)) return;
            if (seconds < previous) unmount(true);
            if (previous < 0) start();
            if (seconds > previous) timeline.advance(seconds);
            // While placing points, keep a delayed or departed object at its
            // nearest visible endpoint. Play and scrub use exact visibility.
            for (const item of animated) {
                if (!item.timing || !item.stop?.paint) continue;
                const { entered, leave, exits } = item.timing;
                const endpoint = !editing ? null : seconds < entered ? 0 : exits && seconds >= leave ? 1 : null;
                item.stop.paint(seconds, endpoint);
            }
            lastEditing = editing;
            previous = seconds;
        }
        if (animated.length) {
            // Use a private realm for older engines that use timers or RAF.
            // No scripts, callbacks or clocks are replaced in the editor.
            frame = document.createElement('iframe');
            frame.hidden = true;
            frame.setAttribute('aria-hidden', 'true');
            document.body.append(frame);
            const script = frame.contentDocument.createElement('script');
            script.src = timelineUrl.href;
            script.onload = async () => {
                if (disposed) return;
                const driver = frame.contentWindow.layerTimeline;
                const slide = decoded(local(background?.effect?.config?.imgSrc || background?.src));
                await Promise.all(animated.map(async item => {
                    const module = driver.engine(item.engine).catch(() => null);
                    const entries = await Promise.all([...item.sources].map(async src => [src, await decoded(src)]));
                    item.preloaded = new Map(entries.filter(([,image]) => image));
                    item.slideImage = await slide;
                    item.module = await module;
                }));
                if (disposed) return;
                timeline = driver;
                draw();
            };
            frame.contentDocument.head.append(script);
        }
        return {
            paint(time, options) {
                seconds = Math.max(0, time);
                editing = !!options.editing;
                duration = options.duration;
                if (visible !== options.visible) {
                    visible = options.visible;
                    for (const box of layers) box.hidden = !visible;
                }
                if (activeBase && options.src && activeBase.src !== options.src) {
                    const src = local(options.src);
                    if (src) activeBase.src = src;
                }
                const order = String(options.onTop ? top : target + 3);
                if (canvas.style.zIndex !== order) canvas.style.zIndex = order;
                draw();
            },
            // Exclude the maker's own canvas, pins and path from precision tools.
            sources() {
                if (!visible) return [];
                return layers.filter(layer => !layer.hidden)
                    .sort((a,b) => Number(a.style.zIndex) - Number(b.style.zIndex))
                    .map(layer => layer.matches('img') ? layer :
                        layer.querySelector('canvas:not([hidden]),img:not([hidden]),.movement-foreground-text'))
                    .filter(Boolean);
            },
            dispose() {
                if (disposed) return;
                disposed = true;
                unmount();
                for (const { view } of texts) view.cleanup();
                for (const box of layers) box.remove();
                frame?.remove();
                images.clear();
                canvas.style.zIndex = '';
            }
        };
    }
    window.MovementLayerPreview = { create, scene };
})();
