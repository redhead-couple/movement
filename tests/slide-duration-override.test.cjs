const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const source = fs.readFileSync(path.join(__dirname, '../studio/player/player-runtime.js'), 'utf8');
function fn(name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.ok(start >= 0, name);
    return source.slice(start, source.indexOf('\n    }', start) + 6);
}
function player(slide) {
    let id = 0, now = 0;
    const timers = new Map(), frames = new Map(), paints = [];
    class Audio {
        currentTime = 0; duration = 4; paused = true;
        play() { this.paused = false; return Promise.resolve(); }
        pause() { this.paused = true; }
        removeAttribute() { this.src = ''; } load() {}
    }
    const c = vm.createContext({ Audio, performance: { now: () => now },
        state: { slides: [slide], i: 0, playing: true },
        el: { speech: new Audio(), status: {}, playPause: {} },
        activeAudioElements: [], audioPlaybackRequestId: 0, nextTimer: null, textFrame: null,
        PAD_AFTER_SPEECH: .8, nextCalls: 0,
        setTimeout(f, ms) { timers.set(++id, { f, ms }); return id; }, clearTimeout(id) { timers.delete(id); },
        requestAnimationFrame(f) { frames.set(++id, f); return id; }, cancelAnimationFrame(id) { frames.delete(id); },
        syncGlobalAudioForCurrentSlide() {}, stopGlobalAudio() {}, preparedAudioSource: s => s,
        nextSlide() { c.nextCalls++; }
    });
    for (const name of ['slideDurationOverride', 'createSlidePlaybackClock', 'clearTimer', 'scheduleNext',
        'stopActiveAudio', 'stopTextPlayback', 'startTextPlayback', 'startTimingForCurrent', 'pause', 'onSpeechEnded']) {
        vm.runInContext(fn(name), c);
    }
    c.textPlaybackLayer = { _playbackClock: c.createSlidePlaybackClock(), _textViews: [{ paint(time, duration) { paints.push({ time, duration }); } }] };
    return { c, timers, frames, paints, tick(t) {
        now = t; const tasks = [...frames.values()]; frames.clear(); tasks.forEach(f => f(t));
    } };
}
test('valid explicit durations take precedence; malformed values use Auto', () => {
    const { c } = player({});
    for (const seconds of [1, 2.5, 45, '3.5']) assert.equal(c.slideDurationOverride({ seconds }), Number(seconds));
    for (const seconds of [undefined, null, '', ' ', true, false, -1, 0, NaN, Infinity, 'wrong', {}]) {
        assert.equal(c.slideDurationOverride({ seconds }), null);
    }
});
test('normalization retains a zero delay and rejects malformed delays without promoting music', () => {
    const context = vm.createContext({ resolveAssetPath: s => s, addSessionMediaVersion: s => s, normalizeV2Effect: () => null });
    vm.runInContext(fn('slideDurationOverride') + '\n' + fn('normalizeV2Slide'), context);
    for (const value of [0, 2.5, false, null, undefined, '', -1, NaN, Infinity, {}]) {
        const slide = context.normalizeV2Slide({ afterSpeechSeconds: value, audioLayers: [{ src: '' }, { src: 'music.wav' }] });
        assert.equal(slide.afterSpeechSeconds, value === 0 || value === 2.5 ? value : null);
        assert.equal(slide.audioLayers[0].src, null);
        assert.equal(slide.audioLayers[1].src, 'music.wav');
    }
});
test('speech plays while a shorter override sets the advance timer', () => {
    const { c, timers } = player({ seconds: 1, audioLayers: [{ src: 'long.wav' }] });
    c.startTimingForCurrent();
    assert.equal(c.el.speech.paused, false);
    assert.equal(timers.size, 1); assert.equal([...timers.values()][0].ms, 1000);
    [...timers.values()][0].f(); assert.equal(c.nextCalls, 1);
});
test('speech ending early cannot replace a longer override timer with the speech padding', () => {
    const { c, timers, paints, tick } = player({ seconds: 8, audioLayers: [{ src: 'short.wav' }] });
    c.startTimingForCurrent(); const timer = [...timers.keys()][0];
    c.el.speech.currentTime = 1; c.el.speech.duration = 1; c.onSpeechEnded();
    assert.equal([...timers.keys()][0], timer); assert.equal(timers.get(timer).ms, 8000);
    tick(3500); assert.deepEqual(paints.at(-1), { time: 3.5, duration: 8 });
});
test('Auto speech still waits for ended and padding; its visual clock follows audio', () => {
    const { c, timers, paints, tick } = player({ audioLayers: [{ src: 'voice.wav' }] });
    c.startTimingForCurrent(); assert.equal(timers.size, 0);
    c.el.speech.currentTime = .75; tick(9000);
    assert.deepEqual(paints.at(-1), { time: .75, duration: 4 });
    c.onSpeechEnded(); assert.equal([...timers.values()][0].ms, 800);
});
test('After speech waits for actual completion, then continues animation and text through the delay', () => {
    const { c, timers, paints, tick } = player({ afterSpeechSeconds: 2.5, audioLayers: [{ src: 'voice.wav' }] });
    c.startTimingForCurrent();
    c.el.speech.currentTime = 1; tick(9000);
    assert.deepEqual(paints.at(-1), { time: 1, duration: 6.5 });
    assert.equal(timers.size, 0);
    c.el.speech.currentTime = 4; c.onSpeechEnded();
    assert.equal([...timers.values()][0].ms, 2500);
    tick(10500);
    assert.deepEqual(paints.at(-1), { time: 5.5, duration: 6.5 });
    c.pause(); assert.equal(timers.size, 0);
});
test('zero extra time advances at the end, and Fixed takes precedence over an extra time', () => {
    for (const seconds of [null, 7]) {
        const { c, timers } = player({ seconds, afterSpeechSeconds: 0, audioLayers: [{ src: 'voice.wav' }] });
        c.startTimingForCurrent(); c.onSpeechEnded();
        assert.equal([...timers.values()][0].ms, seconds ? 7000 : 0);
    }
});
test('music in a secondary slot does not delay a slide without speech', () => {
    for (const extra of [null, 0, 2.5]) {
        const { c, timers, paints, tick } = player({ afterSpeechSeconds: extra, audioLayers: [{ src: '' }, { src: 'music.wav' }] });
        c.startTimingForCurrent(); tick(500);
        // Playback keeps the original track indices for effects that follow audio.
        assert.equal(c.activeAudioElements.filter(Boolean).length, 1);
        assert.equal(c.activeAudioElements[0], undefined);
        assert.equal(c.activeAudioElements[1].src, 'music.wav');
        assert.equal(c.activeAudioElements[1].paused, false);
        assert.equal(c.el.speech.paused, true);
        assert.equal([...timers.values()][0].ms, (extra ?? 5) * 1000);
        assert.deepEqual(paints.at(-1), { time: .5, duration: extra ?? 5 });
    }
});
test('silent slides retain explicit and automatic timing; pause and replay cancel old timers', () => {
    for (const [seconds, expected] of [[2.5, 2500], [null, 5000], [-1, 5000]]) {
        const { c, timers } = player({ seconds, audioLayers: [] });
        c.startTimingForCurrent(); assert.equal([...timers.values()][0].ms, expected);
        c.pause(); assert.equal(timers.size, 0); c.onSpeechEnded(); assert.equal(timers.size, 0);
        c.state.playing = true; c.startTimingForCurrent(); c.startTimingForCurrent(); assert.equal(timers.size, 1);
    }
});
test('navigating between override and Auto slides does not retain the previous timing rule', () => {
    const { c, timers } = player({ seconds: 2, audioLayers: [{ src: 'voice.wav' }] });
    c.state.slides.push({ audioLayers: [{ src: 'voice2.wav' }] });
    c.startTimingForCurrent(); assert.equal(timers.size, 1);
    c.state.i = 1; c.startTimingForCurrent(); assert.equal(timers.size, 0);
    c.onSpeechEnded(); assert.equal([...timers.values()][0].ms, 800);
    c.state.i = 0; c.startTimingForCurrent(); assert.equal(timers.size, 1);
    assert.equal([...timers.values()][0].ms, 2000);
});
