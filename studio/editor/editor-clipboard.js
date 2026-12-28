// A single, project-local clipboard. Native text copy/paste stays with the browser.
function createEditorClipboard() {
    const names = {
        background: 'background', foreground: 'foreground layer', speech: 'narration',
        audio: 'audio layer', global: 'global audio layer', transition: 'transition'
    };
    const status = document.getElementById('layerClipboardStatus');
    let clip, timer;

    function announce(message) {
        clearTimeout(timer);
        status.textContent = message;
        timer = setTimeout(() => { status.textContent = ''; }, 2400);
    }

    // Read without normalizing or changing the source, even if a paste is cancelled.
    function source(kind, index) {
        const slide = state.slides[activeSlideIndex];
        if (kind === 'global') return state.globalAudioLayers[index]?.src && state.globalAudioLayers[index];
        if (!slide) return;
        switch (kind) {
            case 'background':
                if (slide.bgImage || slide.bgEffect) return { bgImage: slide.bgImage, bgEffect: slide.bgEffect };
                break;
            case 'transition':
                return { transition: slide.transition, transitionDraft: slide.transitionDraft };
            case 'foreground': {
                const layer = slide.foregroundLayers[index];
                if (layer && (layer.kind === 'text' || layer.src || layer.effect)) return layer;
                break;
            }
            case 'speech':
                return slide.audioLayers[0]?.src && slide.audioLayers[0];
            case 'audio':
                if (index > 0 && slide.audioLayers[index]?.src) return slide.audioLayers[index];
        }
    }

    function refresh() {
        for (const button of document.querySelectorAll('[data-layer-copy]')) {
            const { layerCopy, layerIndex } = button.dataset;
            const disabled = !source(layerCopy, Number(layerIndex));
            if (button.disabled !== disabled) button.disabled = disabled;
        }
    }

    // Paste controls persist across slide changes. Only the clipboard changes their type.
    function refreshPaste() {
        for (const button of document.querySelectorAll('[data-layer-paste]')) {
            const kind = button.dataset.layerPaste;
            button.disabled = clip?.kind !== kind;
            button.title = button.disabled ? 'Copy a compatible layer or transition first' : 'Paste ' + clip.name;
        }
    }

    function copy(kind, index) {
        const value = source(kind, index);
        if (!value) return;
        const name = value.kind === 'text' ? 'text layer' : names[kind];
        clip = { kind, name, value: structuredClone(value) };
        refreshPaste();
        announce('Copied ' + name);
    }

    function paste(kind) {
        const slide = state.slides[activeSlideIndex];
        if (!clip || clip.kind !== kind || (!slide && kind !== 'global')) return;
        const replacing = ['speech', 'background', 'transition'].includes(kind) && source(kind);
        if (replacing && !window.confirm(`Replace the ${names[kind]} and its settings on slide ${activeSlideIndex + 1}?`)) return;

        // Clone on every paste so edits to one copy never affect the next.
        const value = structuredClone(clip.value);
        switch (kind) {
            case 'background':
            case 'transition':
                Object.assign(slide, value);
                break;
            case 'foreground':
                slide.foregroundLayers.push(value);
                normalizeForegroundLayersForSlide(slide);
                break;
            case 'speech':
                slide.audioLayers[0] = value;
                slide.audio = value.src;
                break;
            case 'audio':
                getAudioLayer(slide, 0); // Reserve the speech slot even on a silent slide.
                slide.audioLayers.push(value);
                break;
            case 'global':
                state.globalAudioLayers.push(value);
                break;
        }
        markUnsaved();
        if (kind === 'global') renderGlobalAudioLayers();
        else {
            stopCurrentAudioPreview();
            renderTimeline();
            renderEditor();
        }
        announce('Pasted ' + clip.name);
    }

    document.addEventListener('click', event => {
        const button = event.target.closest('[data-layer-copy], [data-layer-paste]');
        if (!button || button.disabled) return;
        const { layerCopy, layerPaste, layerIndex } = button.dataset;
        if (layerCopy) copy(layerCopy, Number(layerIndex));
        else paste(layerPaste);
    });
    refresh();
    refreshPaste();
    return {
        refresh,
        reset() {
            clip = null;
            clearTimeout(timer);
            status.textContent = '';
            refreshPaste();
        }
    };
}
