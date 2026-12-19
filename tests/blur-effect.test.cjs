const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const { buildPortablePlayerHtml } = require('../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '..');
const source = loadEffectEngineSource(path.join(root, 'effects/blur-engine.js'));

function harness(reduced = false) {
    const frames = new Map(), timers = new Map(), listeners = new Set(), surfaces = [], images = [];
    let id = 0;
    function canvas() {
        const ctx = { calls: [], clearRect() {}, save() {}, restore() {},
            drawImage(...args) { this.calls.push({ args, filter: this.filter }); } };
        return { width: 300, height: 150, ctx, getContext: () => ctx };
    }
    const document = {
        createElement() { const c = canvas(); surfaces.push(c); return c; },
        addEventListener(_, fn) { listeners.add(fn); },
        removeEventListener(_, fn) { listeners.delete(fn); }
    };
    const sandbox = {
        document, performance, matchMedia: () => ({ matches: reduced }),
        Image: class { constructor() { images.push(this); } },
        requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
        cancelAnimationFrame(key) { frames.delete(key); },
        setTimeout(fn) { timers.set(++id, fn); return id; },
        clearTimeout(key) { timers.delete(key); }
    };
    vm.runInNewContext(source + '\nthis.api = {mount, normalizeConfig};', sandbox);
    const image = { naturalWidth: 8000, naturalHeight: 4000 };
    function start(config) {
        const c = canvas();
        const stop = sandbox.api.mount(c, c.ctx, {
            layerImageSrc:'img/test.png', preloadedImages:new Map([['img/test.png', image]]), ...config
        });
        return { c, stop };
    }
    function tick(t) {
        const work = [...frames.values()]; frames.clear();
        work.forEach(fn => fn(t));
    }
    return { ...sandbox.api, start, frames, images, timers, surfaces, listeners, document, tick };
}

test('legacy Blur retains direction, timing and centered 1x framing', () => {
    const { normalizeConfig } = harness();
    for (const mode of ['in','out']) {
        const c = normalizeConfig({ blurIntensity:13, mode, duration:7 });
        assert.deepEqual([c.blurStart,c.blurEnd], mode === 'in' ? [13,0] : [0,13]);
        assert.deepEqual([c.zoomStart,c.zoomEnd,c.xStart,c.yEnd,c.duration,c.easing],[1,1,.5,.5,7,'linear']);
    }
    const c = normalizeConfig({ blurStart:80, blurEnd:-4, zoomEnd:19, zoomStart:-1, xStart:NaN, plannerDuration:125 });
    assert.deepEqual([c.blurStart,c.blurEnd,c.zoomStart,c.zoomEnd,c.xStart,c.duration],[50,0,.1,5,.5,125]);
});

test('saved Blur effects in the bundled slideshows play to their original endpoints', () => {
    for (const project of ['sharing', 'what-this-project-is']) {
        const { slides } = require('../examples/' + project + '/flow.json');
        const effects = slides.map(s => s.background?.effect).filter(e => e?.engine === 'blur');
        assert.ok(effects.length);
        for (const {config} of effects) {
            const h = harness();
            const {c, stop} = h.start({...config, preloadedImages:new Map([[config.imgSrc,{width:1280,height:720}]])});
            const sharp = () => c.ctx.calls.at(-1).filter === 'none' && c.ctx.calls.at(-1).args[0] === h.surfaces[0];
            assert.equal(sharp(),config.mode === 'out');
            h.tick(0);
            h.tick(config.duration * 1000 - 1);
            assert.equal(h.frames.size,1);
            h.tick(config.duration * 1000);
            assert.equal(h.frames.size,0);
            assert.equal(sharp(),config.mode === 'in');
            assert.deepEqual(c.ctx.calls.at(-1).args.slice(-4),[0,0,1280,720]);
            stop();
        }
    }
});

test('framing and focus interpolate together on capped, reused surfaces and stop at End', () => {
    const h = harness(), { c, stop } = h.start({ duration:1, blurStart:8, blurEnd:0, zoomEnd:3, xEnd:.7 });
    assert.equal(h.images.length, 0);
    assert.ok(c.width*c.height <= 2073600 && Math.abs(c.width/c.height-2)<.002);
    const [cache, soft] = h.surfaces;
    assert.ok(soft.width*soft.height<=520000);
    assert.equal(soft.ctx.calls[0].filter,'blur(4px)');
    h.tick(0); h.tick(12);
    assert.equal(c.ctx.calls.length,1);
    h.tick(500);
    const mid = soft.ctx.calls.at(-1);
    assert.equal(mid.filter,'blur(2px)');
    assert.equal(mid.args[3],c.width/2);
    assert.ok(Math.abs(mid.args[1] - .35*c.width)<.001);
    h.tick(1000);
    assert.equal(c.ctx.calls.at(-1).args[3],c.width/3);
    assert.equal(c.ctx.calls.at(-1).filter,'none');
    assert.equal(h.frames.size,0);
    for(let i=0;i<100;i++)stop.showState(i%2);
    assert.equal(cache.ctx.calls.length,1);
    assert.equal(h.surfaces.length,2);
    assert.equal(h.frames.size,0);
    stop(); stop();
    assert.equal(h.listeners.size,0);
    assert.equal(soft.width,1);
});

test('delays, static frames, hidden documents and simultaneous instances remain independent', () => {
    const h = harness(), a = h.start({startDelay:1}), b = h.start({mode:'out'});
    assert.equal(h.timers.size,1);
    for(let i=0;i<30;i++)b.stop.restart();
    assert.equal(h.frames.size,1);
    h.document.hidden=true; h.listeners.forEach(fn=>fn());
    assert.equal(h.timers.size+h.frames.size,0);
    h.document.hidden=false; h.listeners.forEach(fn=>fn());
    assert.equal(h.timers.size,1);
    a.stop(); assert.equal(h.frames.size,1);
    b.stop.restart({blurStart:7,blurEnd:7});
    assert.equal(h.frames.size+h.timers.size,0);
    b.stop();
    const reduced=harness(true), r=reduced.start({startDelay:3});
    assert.equal(reduced.frames.size+reduced.timers.size,0);
    assert.equal(r.c.ctx.calls[0].filter,'none');
    r.stop();
});

test('superseded and late image callbacks cannot restart playback', () => {
    const h = harness(), {stop} = h.start({imgSrc:'one'});
    const old=h.images[0].onload;
    stop.restart({imgSrc:'two'});
    h.images[0].width=h.images[0].height=10;
    old();
    assert.equal(h.surfaces.length,0);
    h.images[1].onerror();
    stop.restart({imgSrc:'three'});
    const late=h.images[2].onload;
    stop(); late();
    assert.equal(h.frames.size+h.timers.size+h.listeners.size,0);
});

test('desktop and PHP offline players embed an executable Blur engine with the same endpoints', () => {
    const effect = {engine:'blur',config:{blurStart:32,blurEnd:6,zoomEnd:2}};
    const html = buildPortablePlayerHtml(root,{schemaVersion:2,title:'Blur',slides:[
        {background:{src:'a.png',effect},foregroundLayers:[{src:'b.png',effect}]}
    ]});
    const php=spawnSync('php',['-r',`require 'templates/player/offline-player-template.php';
        echo buildOfflineBootstrapScript('{}',['blur'=>file_get_contents('effects/blur-engine.js')]);`],{cwd:root,encoding:'utf8'});
    assert.equal(php.status,0,php.stderr);
    for(const script of [html.match(/<script>\s*([\s\S]*?)<\/script>/i)[1],php.stdout]) {
        const box={window:{}};
        vm.runInNewContext(script,box);
        assert.equal(typeof box.window.PLAYER_BOOTSTRAP.inlineEngines.blur.mount,'function');
        assert.match(script,/cfg\.blurEnd/);
        assert.match(script,/cfg\.zoomEnd/);
    }
})
