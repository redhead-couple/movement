const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const root = path.resolve(__dirname, '..');
const runtime = fs.readFileSync(path.join(root, 'studio/player/player-runtime.js'), 'utf8');
function fn(name) {
    const start = runtime.indexOf('    function ' + name + '(');
    assert.ok(start >= 0);
    return runtime.slice(start, runtime.indexOf('\n    }', start) + 6);
}
const sandbox = {};
vm.runInNewContext(fn('createSlidePlaybackClock'), sandbox);
const clock = sandbox.createSlidePlaybackClock;

test('slide clock holds preparation, samples media once per frame, buffers and follows seeks', () => {
    let now = 2000;
    const c = clock(() => now), media = { currentTime: 7 };
    assert.equal(c.getTime(6000), 0);
    media.currentTime = 0; c.start(media);
    assert.equal(c.getTime(6000), 0, 'audio readiness does not start a wall timer');
    media.currentTime = 0.999;
    assert.equal(c.getTime(6016), 0.999);
    media.currentTime = 1.001;
    assert.equal(c.getTime(6016), 0.999, 'same browser frame cannot straddle the boundary');
    assert.equal(c.getTime(6032), 1.001);
    assert.equal(c.getTime(9000), 1.001, 'buffering holds media time');
    media.currentTime = 3.2; assert.equal(c.getTime(9016), 3.2);
    media.currentTime = 0.2; assert.equal(c.getTime(9032), 0.2, 'backward seek');
    c.pause(); media.currentTime = 9;
    assert.equal(c.getTime(10000), 0.2);
    media.currentTime = 0; c.start(media);
    assert.equal(c.getTime(10016), 0, 'restart resets cached sample');
});

test('silent slide uses monotonic elapsed time and independent paused/navigation clocks', () => {
    let now = 1000;
    const a = clock(() => now), b = clock(() => now);
    a.start(); assert.equal(a.getTime(2250), 1.25);
    a.pause(); now = 5000;
    assert.equal(a.getTime(now), 1.25);
    assert.equal(b.getTime(now), 0);
    b.start(); assert.equal(b.getTime(6000), 1);
    assert.equal(a.getTime(6000), 1.25);
    a.start(); assert.equal(a.getTime(6000), 1);
});

function frameEngine(config = {}) {
    const frames = new Map(), drawn = [];
    let id = 0;
    const ctx = { clearRect() {}, save() {}, restore() {}, drawImage(img, ...args) { if (img.name) drawn.push({ name: img.name, args }); } };
    const env = { Image: class { width = 0; height = 0; }, requestAnimationFrame(f) { frames.set(++id, f); return id; }, cancelAnimationFrame(id) { frames.delete(id); } };
    vm.runInNewContext(loadEffectEngineSource(path.join(root, 'effects/frame-animation-engine.js')) + '\nthis.mount = mount;', env);
    const images = new Map(['a', 'b'].map(name => [name, { name, complete: true, naturalWidth: 100, naturalHeight: 100 }]));
    const stop = env.mount({ width: 1000, height: 500 }, ctx, { frames: ['a', 'b'], preloadedImages: images,
        startX: 0, endX: 1, startY: 0.5, endY: 0.5, startSize: 0.1, endSize: 0.1,
        travelDuration: 4, sequenceDuration: 2, loops: 1, ...config });
    return { stop, frames, tick(timestamp) {
        drawn.length = 0;
        const [key, f] = frames.entries().next().value;
        frames.delete(key); f(timestamp);
        assert.equal(frames.size, 1);
        return drawn.at(-1);
    } };
}

test('frame engine uses slide time for delay, sequence, travel, loops, pause and seek', () => {
    const media = { currentTime: 0 }, c = clock(() => 0);
    const h = frameEngine({ playbackClock: c, startDelay: 0.5 });
    assert.equal(h.tick(9000), undefined, 'preparation cannot consume startDelay');
    c.start(media);
    media.currentTime = 0.49; assert.equal(h.tick(9016), undefined);
    media.currentTime = 0.5; assert.equal(h.tick(9032).name, 'a');
    media.currentTime = 1.5;
    const drawn = h.tick(9048); assert.equal(drawn.name, 'b'); assert.equal(drawn.args[0], 200);
    c.pause(); media.currentTime = 3;
    assert.equal(h.tick(12000).name, 'b');
    c.start(media); assert.equal(h.tick(12016).name, 'a');
    media.currentTime = 0.5; assert.equal(h.tick(12032).args[0], -50);
    media.currentTime = 4.6; assert.equal(h.tick(12048), undefined, 'finite loops end');
    h.stop(); h.stop(); assert.equal(h.frames.size, 0);
    const infinite = frameEngine({ playbackClock: c, loops: 0 });
    media.currentTime = 101; assert.equal(infinite.tick(13000).name, 'b'); infinite.stop();
});

test('legacy host and maker keep their own epoch, including timestamp zero', () => {
    const h = frameEngine();
    assert.equal(h.tick(0).name, 'a');
    assert.equal(h.tick(1000).name, 'b');
    assert.equal(h.tick(2000).name, 'a');
    h.stop();
});

test('text and canvas share exact boundary samples irrespective of callback order', () => {
    const media = { currentTime: 0 }, c = clock(() => 0);
    const h = frameEngine({ playbackClock: c }); c.start(media);
    for (const boundary of [1, 2, 3]) {
        media.currentTime = boundary - 0.001;
        const timestamp = boundary * 1000;
        const textTime = c.getTime(timestamp);
        media.currentTime = boundary + 0.001;
        assert.equal(h.tick(timestamp).name, Math.floor(textTime) % 2 ? 'b' : 'a');
        const image = h.tick(timestamp + 16);
        media.currentTime += 0.01;
        assert.equal(image.name, Math.floor(c.getTime(timestamp + 16)) % 2 ? 'b' : 'a');
    }
    h.stop();
});
