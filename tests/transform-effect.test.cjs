const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const { buildPortablePlayerHtml } = require('../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '..');
const sandbox = {};
vm.runInNewContext(loadEffectEngineSource(path.join(root, 'effects/transform-engine.js')) + '\nthis.api = { transformGeometry, resizeTransform };', sandbox);
const { transformGeometry, resizeTransform } = sandbox.api;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);

test('all corner drags preserve the opposite visible corner, proportions and playback geometry', () => {
    for (const anchor of ['center', 'top-left', 'top', 'top-right', 'left', 'right', 'bottom-left', 'bottom', 'bottom-right', {x:.26,y:.94}]) {
        for (const rotation of [-135, 0, 35, 90]) for (const flipX of [false, true]) for (const flipY of [false, true]) {
            for (const fit of ['contain', 'cover', 'stretch']) for (const corner of [0, 1, 2, 3]) {
                const cfg = { x: 42, y: 57, width: 70, height: 40, scale: .75, anchor, rotation, flipX, flipY, fit };
                const original = transformGeometry(cfg, 1920, 1080, 300, 800);
                const fixed = original.corners[(corner + 2) % 4], moving = original.corners[corner];
                const delta = { x: (moving.x - fixed.x) * .3, y: (moving.y - fixed.y) * .3 };
                const resized = resizeTransform(cfg, original, corner, delta.x, delta.y, 1920, 1080);
                const after = transformGeometry({ ...cfg, ...resized }, 1920, 1080, 300, 800);
                near(after.corners[(corner + 2) % 4].x, fixed.x); near(after.corners[(corner + 2) % 4].y, fixed.y);
                near(after.corners[corner].x, moving.x + delta.x); near(after.corners[corner].y, moving.y + delta.y);
                near(resized.width / resized.height, cfg.width / cfg.height);
                near(resized.width, 91);
            }
        }
    }
});

test('dragging through the opposite corner or far outside respects size limits', () => {
    const cfg = { x: 50, y: 50, width: 70, height: 40, scale: 1, fit: 'contain' };
    const g = transformGeometry(cfg, 1920, 1080, 300, 800);
    for (const delta of [-100000, 100000]) {
        const resized = resizeTransform(cfg, g, 2, delta, delta, 1920, 1080);
        assert.ok(resized.width >= 1 && resized.width <= 300);
        assert.ok(resized.height >= 1 && resized.height <= 300);
    }
});

test('custom pivots track the visible image, old named anchors keep the original fit box', () => {
    const cfg={x:50,y:50,width:100,height:100,fit:'contain'};
    const legacy=transformGeometry({...cfg,anchor:'top-left'},1000,500,100,200);
    near(legacy.corners[0].x,875); near(legacy.corners[0].y,250);
    const custom=transformGeometry({...cfg,anchor:{x:0,y:0}},1000,500,100,200);
    near(custom.corners[0].x,500); near(custom.corners[0].y,250);
    for (const fit of ['contain','stretch','cover']) for (const rotation of [18,-120,90]) {
        for (const flipX of [true,false]) for (const flipY of [true,false]) {
            const anchor={x:.18,y:.63};
            const {corners:[o,r,,b]}=transformGeometry({...cfg,fit,rotation,flipX,flipY,anchor},1000,500,100,200);
            for(const axis of ['x','y']) near(o[axis]+(r[axis]-o[axis])*anchor.x+(b[axis]-o[axis])*anchor.y,axis==='x'?500:250);
        }
    }
});

test('portable export still embeds and runs transform geometry and live updates', () => {
    const html = buildPortablePlayerHtml(root, { schemaVersion: 2, slides: [
        { foregroundLayers: [{ effect: { engine: 'transform', config: {} } }] }
    ] });
    const runtime = { window: {} };
    vm.runInNewContext([...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1], runtime);
    let draws = 0;
    const translations=[];
    const ctx = { save() {}, restore() {}, clearRect() {}, translate(x,y) {translations.push([x,y]);}, rotate() {}, scale() {}, beginPath() {}, rect() {}, clip() {}, drawImage() { draws++; } };
    const image = { width: 300, height: 800, naturalWidth: 300, naturalHeight: 800 };
    const stop = runtime.window.PLAYER_BOOTSTRAP.inlineEngines.transform.mount({}, ctx, { imgSrc: 'item', preloadedImages: new Map([['item', image]]) });
    assert.equal(draws, 1); stop.update({ width: 30, height: 30, anchor:{x:1,y:.25} }); assert.equal(draws, 2);
    near(translations.at(-1)[0],-348.75); near(translations.at(-1)[1],-81);
    stop(); stop.update({ width: 40 }); assert.equal(draws, 2);
});
