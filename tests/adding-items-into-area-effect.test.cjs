const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { spawnSync } = require('node:child_process');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const { buildPortablePlayerHtml } = require('../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '..');
const slug = 'adding-items-into-area';
function context() {
    return { draws: [], depth: 0, save() { this.depth++; }, restore() { this.depth--; },
        setTransform() {}, clearRect() {}, fillRect() {}, drawImage(...args) { this.draws.push(args); } };
}
function harness({ hidden = false, reduced = false } = {}) {
    const frames = new Map(), timers = new Map(), listeners = new Map(), images = [], surfaces = [];
    let now = 0, id = 0;
    const doc = { hidden, addEventListener(k, f) { if (!listeners.has(k)) listeners.set(k, new Set()); listeners.get(k).add(f); },
        removeEventListener(k, f) { listeners.get(k)?.delete(f); },
        createElement(tag) { assert.equal(tag, 'canvas'); const c = context(); const s = { width: 0, height: 0, getContext: () => c, context: c }; surfaces.push(s); return s; } };
    class Image { constructor() { images.push(this); } }
    const sandbox = { document: doc, Image, performance: { now: () => now },
        matchMedia: () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }),
        requestAnimationFrame(f) { frames.set(++id, f); return id; }, cancelAnimationFrame(i) { frames.delete(i); },
        setTimeout(f, ms) { timers.set(++id, { f, at: now + ms }); return id; }, clearTimeout(i) { timers.delete(i); } };
    vm.runInNewContext(loadEffectEngineSource(path.join(root, 'effects', slug + '-engine.js')) +
        '\n globalThis.api = { mount, normalizeConfig, exportConfig, buildPlan, calculateCappedSize, DEFAULTS, MAX_ANIMATED_PIXELS, MAX_TOTAL_SURFACE_PIXELS, TARGET_FPS, MAX_COUNT };', sandbox);
    return { api: sandbox.api, frames, timers, listeners, images, surfaces, doc,
        canvas: () => ({ width: 8000, height: 6000, ownerDocument: doc }),
        advance(t) { now = t; for (const [i, timer] of [...timers]) if (timer.at <= now) { timers.delete(i); timer.f(); }
            const jobs = [...frames]; frames.clear(); jobs.forEach(([, f]) => f(now)); },
        visible(visible) { doc.hidden = !visible; for (const f of listeners.get('visibilitychange') || []) f(); } };
}
test('registration is unique, limits normalize, runtime values never export, rectangles stay on canvas', () => {
    const h = harness(), a = h.api;
    const groups = JSON.parse(fs.readFileSync(path.join(root, 'effects/registry.json')));
    assert.deepEqual(groups.flatMap(g => g.engines.split(',').map(s => [g.Category, s.trim()])).filter(p => p[1] === slug), [['Experimental', slug]]);
    const runtime = new Map();
    const c = a.normalizeConfig({ count: 9999, size: 999, opacity: -3, duration: NaN, origins: Array(50).fill({ x: -1, y: 9 }),
        position: { x: 1, y: 0 }, area: { width: 8, height: .001 }, preloadedImages: runtime });
    assert.equal(c.count, 96); assert.equal(c.size, 30); assert.equal(c.opacity, 0);
    assert.equal(c.duration, a.DEFAULTS.duration); assert.equal(c.origins.length, 7);
    assert.equal(c.position.x, .5); assert.equal(c.position.y, .025);
    assert.equal(c.preloadedImages, runtime);
    assert.deepEqual(Object.keys(a.exportConfig(c)).sort(), Object.keys(a.DEFAULTS).sort());
    assert.ok(!JSON.stringify(a.exportConfig(c)).includes('preloadedImages'));
    assert.equal(a.TARGET_FPS, 30); assert.ok(a.MAX_TOTAL_SURFACE_PIXELS <= 2073600);
    for (const [w, h] of [[8000, 6000], [3840, 2160], [1e9, 1], [1, 1e9], [NaN, Infinity]]) {
        const s = a.calculateCappedSize(w, h); assert.ok(s.width * s.height <= a.MAX_ANIMATED_PIXELS);
        if (w === 8000) assert.ok(Math.abs(s.width / s.height - w / h) < .003);
    }
});
test('every landed item fits the rectangle with no pairwise overlap, across extreme counts and aspect ratios', () => {
    const { api } = harness();
    for (const layout of ['random', 'grid']) for (const count of [1, 2, 12, 31, 96]) for (const [w, h] of [[1280, 720], [600, 1000], [4000, 10]]) {
        const c = api.normalizeConfig({ layout, count, size: 30, position: { x: .98, y: .02 }, area: { width: .05, height: .1 } });
        const plan = api.buildPlan(w, h, c); assert.equal(plan.length, count);
        for (let i = 0; i < plan.length; i++) {
            const p = plan[i], epsilon = 1e-7;
            assert.ok(p.x - p.size / 2 >= (c.position.x - c.area.width / 2) * w - epsilon);
            assert.ok(p.x + p.size / 2 <= (c.position.x + c.area.width / 2) * w + epsilon);
            assert.ok(p.y - p.size / 2 >= (c.position.y - c.area.height / 2) * h - epsilon);
            assert.ok(p.y + p.size / 2 <= (c.position.y + c.area.height / 2) * h + epsilon);
            for (const q of plan.slice(i + 1)) assert.ok(Math.abs(p.x - q.x) >= p.size || Math.abs(p.y - q.y) >= p.size);
        }
    }
});
test('random is the stable default, ordered rows remain selectable, and speed defaults to 10 with a ceiling of 20', () => {
    const { api } = harness();
    assert.equal(api.normalizeConfig().speed, 10);
    assert.equal(api.normalizeConfig({ speed: 500 }).speed, 20);
    assert.equal(api.normalizeConfig({ speed: 20 }).speed, 20);
    assert.equal(api.normalizeConfig().layout, 'random');
    assert.equal(api.normalizeConfig({ layout: 'invalid' }).layout, 'random');
    const random = api.buildPlan(1280, 720, {}), grid = api.buildPlan(1280, 720, { layout: 'grid' });
    assert.equal(new Set(random.map(p => p.y)).size, random.length, 'random placement should not form rows');
    assert.ok(new Set(grid.map(p => p.y)).size < grid.length);
    assert.deepEqual(random, api.buildPlan(1280, 720, {}), 'replay and edit preserve the random arrangement');
    assert.equal(api.exportConfig({ layout: 'grid', speed: 20 }).layout, 'grid');
    assert.equal(api.exportConfig({ layout: 'grid', speed: 20 }).speed, 20);
});
test('maker ranges agree with normalized defaults, including step alignment and all requested controls', () => {
    const html = fs.readFileSync(path.join(root, 'effects', slug + '-maker.html'), 'utf8');
    const { api } = harness();
    const keys = new Set();
    const pattern = /range\('[^']+', '([^']+)', '[^']+', ([\d.]+), ([\d.]+), ([\d.]+), '[^']*'(?:, ([\d.]+))?\);/g;
    for (const match of html.matchAll(pattern)) {
        const [, key, minText, maxText, stepText, scaleText] = match;
        keys.add(key); const value = key.split('.').reduce((v, k) => v[k], api.DEFAULTS) * Number(scaleText || 1);
        const min = Number(minText), max = Number(maxText), step = Number(stepText);
        assert.ok(value >= min && value <= max, key + ' default in range');
        assert.ok(Math.abs((value - min) / step - Math.round((value - min) / step)) < 1e-7, key + ' default on slider step');
    }
    for (const key of ['opacity', 'startDelay', 'duration', 'speed', 'size', 'count', 'position.x', 'position.y', 'area.width', 'area.height', 'arc', 'gap']) assert.ok(keys.has(key), key);
    assert.match(html, /select\('timing', 'easing'/);
    assert.match(html, /window\.MakerAPI = \{ run, getExportJSON, loadEditConfig \}/);
    assert.match(html, /request !== previewRequest/);
    assert.match(html, /<base href="\.\.\/">/);
});
test('one loop per instance; start and inter-throw holds idle; completion and cleanup stop everything', () => {
    const h = harness(), c = context(), cleanup = h.api.mount(h.canvas(), c, { count: 2, startDelay: 1, duration: .5, gap: .5, speed: 1 });
    assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 1);
    h.advance(1000); assert.equal(h.frames.size, 1);
    h.advance(1550); assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 1);
    h.advance(2050); assert.equal(h.frames.size, 1);
    h.advance(2600); assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
    cleanup.restart({ startDelay: 0 }); assert.equal(h.frames.size, 1);
    const second = h.api.mount(h.canvas(), context(), { startDelay: 0 }); assert.equal(h.frames.size, 2);
    cleanup.restart({ count: 96 }); assert.equal(h.frames.size, 2);
    h.visible(false); assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
    h.advance(5000); h.visible(true); assert.equal(h.frames.size, 2);
    cleanup(); cleanup(); assert.equal(h.frames.size, 1); second();
    assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); assert.equal(h.listeners.get('visibilitychange').size, 0);
    assert.equal(c.depth, 0);
    assert.ok(h.surfaces.every(s => s.width === 1 && s.height === 1));
});
test('predecoded images are reused without new Image or request; cached surfaces and replays remain bounded', () => {
    const h = harness(), bg = { naturalWidth: 8000, naturalHeight: 6000 }, item = { naturalWidth: 6000, naturalHeight: 8000 };
    const c = h.canvas(), stop = h.api.mount(c, context(), { layerImageSrc: 'img/bg.png', imgSrc2: 'img/item.png',
        preloadedImages: new Map([['img/bg.png', bg], ['img/item.png', item]]) });
    assert.equal(h.images.length, 0);
    assert.ok(c.width * c.height + h.surfaces.reduce((s, x) => s + x.width * x.height, 0) <= h.api.MAX_TOTAL_SURFACE_PIXELS + 1);
    const surfaces = h.surfaces.length;
    for (let i = 0; i < 30; i++) stop.restart({ count: 96, size: 30 });
    assert.equal(h.surfaces.length, surfaces); assert.equal(h.images.length, 0); stop();
});
test('stale media callbacks cannot revive changed or disposed effects; missing media remains playable', () => {
    const h = harness(), stop = h.api.mount(h.canvas(), context(), { imgSrc2: 'img/old.png', startDelay: 0 });
    const old = h.images[0], oldLoaded = old.onload;
    stop.restart({ imgSrc2: 'img/new.png' }); assert.equal(old.onload, null);
    old.naturalWidth = old.naturalHeight = 100; oldLoaded(); assert.equal(h.frames.size, 0);
    h.images[1].onerror(); assert.equal(h.frames.size, 1);
    stop.restart({ imgSrc2: 'img/last.png' }); const late = h.images[2].onload; stop(); late();
    assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
});
test('using the same image for background and items acquires it once in a standalone maker', () => {
    const h = harness(), stop = h.api.mount(h.canvas(), context(), { imgSrc: 'same.png', imgSrc2: 'same.png', startDelay: 0 });
    assert.equal(h.images.length, 1);
    h.images[0].naturalWidth = 8000; h.images[0].naturalHeight = 6000; h.images[0].onload();
    assert.equal(h.frames.size, 1); stop.restart({ size: 20 }); assert.equal(h.images.length, 1); stop();
});
test('final snapshot waits for pending media and never starts an animation loop', () => {
    const h = harness(), c = context(), stop = h.api.mount(h.canvas(), c, { imgSrc2: 'item.png', count: 12 });
    stop.showState('final'); assert.equal(c.draws.length, 0);
    h.images[0].naturalWidth = h.images[0].naturalHeight = 100; h.images[0].onload();
    assert.equal(c.draws.length, 12); assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); stop();
});
test('reduced motion and snapshot states remain idle; both placements reuse provided media', () => {
    const h = harness({ reduced: true }), c = context();
    const stop = h.api.mount(h.canvas(), c, { count: 96 });
    assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0); assert.equal(c.draws.length, 96); stop();
    const h2 = harness(), image = { naturalWidth: 100, naturalHeight: 100 };
    for (const layerPlacement of ['foreground', 'background']) {
        const stop2 = h2.api.mount(h2.canvas(), context(), { layerPlacement, layerImageSrc: 'img/a.png', preloadedImages: new Map([['img/a.png', image]]) });
        stop2.showState('final'); assert.equal(h2.frames.size, 0); assert.equal(h2.timers.size, 0); stop2();
    }
    assert.equal(h2.images.length, 0);
});
test('portable HTML includes one engine for both placements and no external imports', () => {
    const definition = { enabled: true, name: 'Adding items into area', engine: slug, config: { imgSrc2: 'img/item.png' } };
    const html = buildPortablePlayerHtml(root, { schemaVersion: 2, title: 'Throw test', slides: [
        { background: { src: 'img/bg.png', effect: definition }, foregroundLayers: [{ src: 'img/item.png', effect: definition }] }
    ] });
    assert.equal((html.match(/inlineEngines\["adding-items-into-area"\]/g) || []).length, 1);
    const script = [...html.matchAll(/<script>\s*([\s\S]*?)<\/script\s*>/gi)][0][1];
    const sandbox = { window: {} }; vm.runInNewContext(script, sandbox);
    const b = sandbox.window.PLAYER_BOOTSTRAP;
    assert.equal(typeof b.inlineEngines[slug].mount, 'function');
    assert.equal(b.flowData.slides[0].background.effect.engine, slug);
    assert.equal(b.flowData.slides[0].foregroundLayers[0].effect.engine, slug);
    assert.doesNotMatch(script, /import\s.*effect-media|export function/);
});
test('PHP portable exporter inlines the effect', () => {
    const p = spawnSync('php', ['tests/php/adding-items-into-area-offline-player.test.php'], { cwd: root, encoding: 'utf8', timeout: 30000 });
    assert.equal(p.status, 0, p.stdout + p.stderr); assert.match(p.stdout, /ADDING_ITEMS_PHP_OK/);
});
