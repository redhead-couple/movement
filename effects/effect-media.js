// Shared media acquisition for effect engines.
// Player playback supplies decoded image nodes through config.preloadedImages;
// maker previews and standalone engine mounts fall back to a normal Image.

export function createEffectImage(config, source) {
    const normalizedSource = typeof source === 'string' ? source.trim() : '';
    const preloadedImages = config && config.preloadedImages;
    const preloadedImage = normalizedSource
        && preloadedImages
        && typeof preloadedImages.get === 'function'
        ? preloadedImages.get(normalizedSource)
        : null;

    if (preloadedImage && (preloadedImage.naturalWidth || preloadedImage.width)) {
        return { image: preloadedImage, isPreloaded: true };
    }

    return {
        image: typeof Image === 'function' ? new Image() : null,
        isPreloaded: false
    };
}

// Opt-in planner timing. Old slideshow effects keep their original lifecycle.
export function plannerEffectDuration(config) {
    const n = config?.plannerDuration;
    return typeof n === 'number' && Number.isFinite(n) && n > 2 && n <= 86400 ? n : 0;
}
export function mountPlannerTimedEffect(mountEffect, canvas, ctx, config) {
    let controller = mountEffect(canvas, ctx, config);
    const duration = plannerEffectDuration(config);
    if (!duration) return controller;
    let remaining, timer = null, started = 0, exhausted = false, disposed = false;
    const owner = typeof document === 'undefined' ? null : document;
    const stop = hold => {
        clearTimeout(timer); timer = null;
        if (exhausted) return;
        exhausted = true;
        let pixels;
        if (hold && canvas.width && canvas.height) { try { pixels = ctx.getImageData(0, 0, canvas.width, canvas.height); } catch {} }
        if (typeof controller === 'function') controller();
        if (pixels) ctx.putImageData(pixels, 0, 0);
    };
    const arm = () => { started = performance.now(); timer = setTimeout(() => stop(true), remaining); };
    const resetTimer = () => {
        clearTimeout(timer); timer = null;
        remaining = (duration + Math.max(0, Number(config.startDelay ?? config.delay ?? (Number(config.startTime || 0) / 1000)) || 0)) * 1000 + Math.max(0, Number(config.playbackStartDelayMs) || 0);
        if (!owner?.hidden) arm();
    };
    const visibility = () => {
        if (disposed || exhausted) return;
        if (owner.hidden) { if (timer !== null) { clearTimeout(timer); timer = null; remaining = Math.max(0, remaining - (performance.now() - started)); } }
        else if (timer === null) arm();
    };
    const cleanup = () => { if (disposed) return; disposed = true; stop(false); owner?.removeEventListener?.('visibilitychange', visibility); };
    // Makers use methods attached to their cleanup function for live editing.
    for (const key of Object.keys(controller || {})) {
        if (typeof controller[key] !== 'function') continue;
        cleanup[key] = (...args) => {
            if (disposed) return;
            if (key === 'restart' || key === 'update') {
                stop(false);
                config = {...config, ...args[0], plannerDuration: duration};
                exhausted = false; controller = mountEffect(canvas, ctx, config); resetTimer();
            } else return controller[key](...args);
        };
    }
    owner?.addEventListener?.('visibilitychange', visibility); resetTimer();
    return cleanup;
}
