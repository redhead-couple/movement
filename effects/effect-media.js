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

// Shared, opt-in voice player. Call update with the effect's slide clock.
// Each cue is {at, key, text}. Recordings are local project assets. No
// synthesis request is made unless an installed local voice matches.
export function localEffectVoices() {
    return (globalThis.speechSynthesis?.getVoices?.() || []).filter(v => v.localService === true);
}

export function createEffectVoice(voice, cues, warn = () => {}, resolveAudio = src => src, onCue = () => {}) {
    let cursor = 0, last = -1, playing = null, utterance = null;
    let paused = false, closed = false, reported = false;
    const cache = new Map();
    const synth = globalThis.speechSynthesis;
    if (voice.type === 'device') localEffectVoices(); // Start local voice enumeration before the first cue.
    const volume = Math.min(1, Math.max(0, Number(voice.volume ?? 1)));
    const fail = () => {
        if (reported || closed) return;
        reported = true;
        warn('Speech unavailable. Check the recordings or install the selected offline voice.');
    };
    function reset(position = 0) {
        if (playing) {
            playing.onended = playing.onerror = null;
            playing.pause();
            playing = null;
        }
        if (utterance) {
            utterance.onend = utterance.onerror = null;
            utterance = null;
            synth.cancel();
            if (paused) synth.resume();
        }
        paused = false;
        cursor = 0;
        while (cursor < cues.length && cues[cursor].at < position - .001) cursor++;
        last = position;
    }
    function recordingFor(cue) {
        const clip = cue && voice.clips?.[cue.key];
        if (!clip?.src || typeof Audio === 'undefined') return null;
        if (!cache.has(clip.src)) cache.set(clip.src, new Audio(resolveAudio(clip.src)));
        return cache.get(clip.src);
    }
    function pump() {
        if (closed || paused || playing || utterance || cursor >= cues.length || cues[cursor].at > last) return;
        const cue = cues[cursor++];
        onCue(cue);
        speak(cue);
    }
    function speak(cue) {
        if (voice.type === 'device') {
            const selected = localEffectVoices().find(v => v.name === voice.name && v.lang === voice.lang);
            if (!selected || !cue.text || !globalThis.SpeechSynthesisUtterance) return fail();
            const message = new SpeechSynthesisUtterance(cue.text);
            message.voice = selected;
            message.lang = selected.lang;
            message.volume = volume;
            message.onend = () => { if (utterance === message) { utterance = null; pump(); } };
            message.onerror = () => { message.onend(); fail(); };
            utterance = message;
            synth.speak(message);
            return;
        }
        const audio = recordingFor(cue);
        if (!audio) return;
        recordingFor(cues[cursor]);
        playing = audio;
        audio.volume = volume;
        audio.currentTime = 0;
        audio.onended = () => { if (playing === audio) { playing = null; pump(); } };
        audio.onerror = () => { if (playing === audio) { playing = null; fail(); } };
        audio.play().catch(audio.onerror);
    }
    function hold(value) {
        if (paused === value) return;
        paused = value;
        if (playing) {
            if (paused) playing.pause();
            else playing.play().catch(playing.onerror);
        }
        if (utterance) paused ? synth.pause() : synth.resume();
    }
    function update(time) {
        if (closed || volume === 0) return;
        if (time < last - .01) reset(time);
        last = time;
        hold(false);
        // Serial playback preserves every number on slower devices. Explicit
        // seeks reset the cursor instead of replaying skipped words.
        pump();
    }
    return { update, reset, busy: () => !!(playing || utterance), pause: () => hold(true), close() {
        closed = true;
        reset();
        for (const audio of cache.values()) audio.removeAttribute('src');
        cache.clear();
    } };
}

// Reusable audio sync for makers and offline players. Only makers decode.
// Each 1/30 s window stores a 7-bit normalized level and a transient flag.
// Chunking keeps the result small and within the planner's string limits.
export function decodeAudioRhythm(bytes) {
    const decoder = new OfflineAudioContext(1, 1, 12000);
    return decoder.decodeAudioData(bytes).then(analyzeAudioRhythm);
}

export function analyzeAudioRhythm(buffer) {
    const rate = buffer.sampleRate, frames = Math.ceil(buffer.length * 30 / rate);
    if (!(frames > 0 && frames <= 54000) || !buffer.numberOfChannels) return null;
    const energy = new Float32Array(frames);
    const channels = Math.min(2, buffer.numberOfChannels);
    for (let ch = 0; ch < channels; ch++) {
        const samples = buffer.getChannelData(ch);
        for (let i = 0; i < frames; i++) {
            const from = Math.floor(i * rate / 30), to = Math.min(samples.length, Math.floor((i+1) * rate / 30));
            let sum = 0;
            for (let j = from; j < to; j++) sum += samples[j] * samples[j];
            energy[i] += sum / Math.max(1, (to - from) * channels);
        }
    }
    let peak = 0;
    for (let i = 0; i < frames; i++) {
        energy[i] = Math.sqrt(energy[i]);
        peak = Math.max(peak, energy[i]);
    }
    if (peak < .0005) return null;
    const chunks = [];
    let encoded = '', average = 0, previous = 0, held = 0, lastBeat = -6;
    for (let i = 0; i < frames; i++) {
        const level = energy[i] / peak;
        const onset = i - lastBeat >= 5 && level > .065 && level > average * 1.28
            && level - previous > Math.max(.025, previous * .12);
        if (onset) lastBeat = i;
        average += (level - average) * .14;
        previous = level;
        held = Math.max(level < .018 ? 0 : Math.sqrt(level), held * .72);
        encoded += (Math.round(held * 127) + (onset ? 128 : 0)).toString(16).padStart(2, '0');
        if (encoded.length === 1800 || i === frames - 1) { chunks.push(encoded); encoded = ''; }
    }
    return { version: 1, duration: buffer.length / rate, chunks };
}

export function normalizeAudioRhythm(input) {
    if (input?.version !== 1 || !Number.isFinite(input.duration) || input.duration <= 0 || input.duration > 1800
        || !Array.isArray(input.chunks) || !input.chunks.length || input.chunks.length > 60) return null;
    let frames = 0;
    for (let i = 0; i < input.chunks.length; i++) {
        const part = input.chunks[i];
        if (typeof part !== 'string' || !part.length || part.length > 1800 || part.length % 2
            || (i < input.chunks.length - 1 && part.length !== 1800) || !/^[0-9a-f]+$/.test(part)) return null;
        frames += part.length / 2;
    }
    if (Math.abs(frames - input.duration * 30) > 1.001) return null;
    return { version: 1, duration: input.duration, chunks: input.chunks.slice() };
}

// Only call from the editor with an editor-provided asset. Playback never
// dereferences a URL from a saved effect or opens a second media element.
export function localRhythmSource(url) {
    if (typeof url !== 'string' || !url) return false;
    try {
        const u = new URL(url, location.href);
        return ['movement-project:', 'blob:', 'data:'].includes(u.protocol)
            || (location.origin !== 'null' && u.origin === location.origin);
    } catch { return false; }
}

export function readAudioRhythm(url, signal) {
    if (!localRhythmSource(url)) return Promise.reject(Error('Choose local audio.'));
    return fetch(url, { signal, cache: 'no-store', redirect: 'error' })
        .then(response => {
            if (!response.ok) throw Error('Audio unavailable.');
            return response.arrayBuffer();
        })
        .then(bytes => signal?.aborted ? null : decodeAudioRhythm(bytes));
}

export function audioRhythmSettings(input = {}) {
    return {
        responseMode: ['speech', 'strong'].includes(input.responseMode) ? input.responseMode : 'music',
        audioOffset: Number.isFinite(input.audioOffset) ? Math.max(-500, Math.min(500, input.audioOffset)) : 0,
        continueQuiet: input.continueQuiet === true
    };
}

// Prepare once per mount or track change. A positive offset delays the
// response. Look behind the playhead so seeking produces the same frame.
export function createAudioRhythm(input) {
    const map = normalizeAudioRhythm(input);
    if (!map) return null;
    const hex = map.chunks.join('');
    const values = new Uint8Array(hex.length / 2);
    for (let i = 0; i < values.length; i++) values[i] = parseInt(hex.slice(i*2, i*2+2), 16);
    return {
        duration: map.duration,
        sample(time, out = {}, options, stagger = 0, loop = false) {
            out.level = out.beat = out.quiet = 0;
            out.age = Infinity;
            if (!Number.isFinite(time) || time < 0) {
                if (options?.continueQuiet) out.quiet = 1;
                return out;
            }
            const mode = options?.responseMode;
            time -= (options?.audioOffset || 0) / 1000 + stagger;
            if (loop) time = (time % map.duration + map.duration) % map.duration;
            if (time < 0) return out;
            if (time >= map.duration) {
                if (options?.continueQuiet) out.quiet = 1;
                return out;
            }
            const at = time * 30, i = Math.min(values.length - 1, Math.floor(at));
            const a = values[i] & 127, b = values[Math.min(i + 1, values.length - 1)] & 127;
            const level = (a + (b - a) * (at - i)) / 127;
            let recent = level, syllable = level;
            for (let j = i; j >= 0 && j >= i - 36; j--) {
                const energy = (values[j] & 127) / 127;
                if (i - j < 10) recent = Math.max(recent, energy * (1 - (i-j)/10));
                if (i - j < 5) syllable = Math.max(syllable, energy * (1 - (i-j)/5));
                if ((values[j] & 128) && out.age === Infinity && (mode !== 'strong' || energy >= .74)) {
                    out.age = (at - j) / 30;
                    out.beat = energy;
                }
                if (i-j >= 9 && out.age !== Infinity) break;
            }
            if (mode === 'strong') out.level = out.beat * Math.max(0, 1 - out.age / .32);
            else if (mode === 'speech') out.level = Math.min(1, Math.max(0, syllable - .035) * 1.6);
            else out.level = level;
            // Use actual silence, not weak beats removed by the strong-beat filter.
            if (options?.continueQuiet) out.quiet = Math.max(0, 1 - recent * 10);
            return out;
        }
    };
}
