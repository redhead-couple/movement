const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const { buildPortablePlayerHtml } = require('../desktop/services/portable-project-service.cjs');

const root = path.resolve(__dirname, '..');
const source = loadEffectEngineSource(path.join(root, 'effects/frame-animation-engine.js'));
const maker = fs.readFileSync(path.join(root, 'effects/frame-animation-maker.html'), 'utf8');
const keys = ['startX', 'startY', 'endX', 'endY'];

function engine(config, portable = false) {
  const frames = new Map();
  let id = 0;
  const sandbox = { window: {}, requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
    cancelAnimationFrame(key) { frames.delete(key); } };
  let mount;
  if (portable) {
    const html = buildPortablePlayerHtml(root, { schemaVersion: 2, slides: [
      { foregroundLayers: [{ effect: { engine: 'frame-animation', config } }] }
    ] });
    vm.runInNewContext([...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1], sandbox);
    mount = sandbox.window.PLAYER_BOOTSTRAP.inlineEngines['frame-animation'].mount;
    assert.deepEqual(JSON.parse(JSON.stringify(sandbox.window.PLAYER_BOOTSTRAP.flowData.slides[0].foregroundLayers[0].effect.config)), config);
  } else {
    vm.runInNewContext(source + '\nthis.api = { mount, normalizeFrameCoordinate };', sandbox);
    mount = sandbox.api.mount;
  }
  const images = ['background', 'frame1', 'frame2'].map(name => ({ name, complete: true,
    naturalWidth: name === 'background' ? 1000 : 100, naturalHeight: name === 'background' ? 500 : 50,
    width: name === 'background' ? 1000 : 100, height: name === 'background' ? 500 : 50 }));
  const calls = [];
  const ctx = { globalAlpha: 1, save() {}, restore() { this.globalAlpha = 1; }, clearRect() {},
    drawImage(image, ...args) { if (image.name !== 'background') calls.push({ name: image.name, args, opacity: this.globalAlpha }); } };
  const canvas = { width: 1000, height: 500 };
  const stop = mount(canvas, ctx, { imgSrc: 'background', frames: ['frame1', 'frame2'],
    travelDuration: 1, sequenceDuration: 0.5, loops: 1, ...config,
    preloadedImages: new Map(images.map(image => [image.name, image])) });
  return { stop, frames, api: sandbox.api, tick(ms) {
    calls.length = 0;
    const [key, fn] = frames.entries().next().value;
    frames.delete(key); fn(100 + ms);
    assert.equal(frames.size, 1);
    return calls.at(-1);
  } };
}

for (const axis of ['X', 'Y']) {
  for (const [name, start, end] of [
    ['enter from negative', -0.5, 0.5], ['exit beyond positive edge', 0.5, 1.5],
    ['cross from outside to outside', -0.5, 1.5], ['enter from positive', 1.5, 0.5],
    ['exit beyond negative edge', 0.5, -0.5], ['reverse outside crossing', 1.5, -0.5]
  ]) {
    test(`${axis}: ${name}, including portable embedded engine`, () => {
      for (const portable of [false, true]) {
        const h = engine({ ['start' + axis]: start, ['end' + axis]: end }, portable);
        for (const progress of [0, 0.25, 0.5, 0.75, 0.999]) {
          const call = h.tick(progress * 1000);
          const index = axis === 'X' ? 0 : 1;
          const dimension = axis === 'X' ? 1000 : 500;
          const center = call.args[index] + call.args[index + 2] / 2;
          assert.ok(Math.abs(center - dimension * (start + (end - start) * progress)) < 1e-8);
        }
        assert.equal(h.tick(1001), undefined, 'existing finite-loop completion still removes the frame');
        h.stop(); assert.equal(h.frames.size, 0);
      }
    });
  }
}

test('in-stage paths retain center anchoring, interpolation, start delay, sequence timing and repetitions', () => {
  const h = engine({ startX: 0.2, endX: 0.8, startY: 0.3, endY: 0.7,
    startSize: 0.1, endSize: 0.3, startOpacity: 0.2, endOpacity: 0.8, startDelay: 0.2, loops: 2 });
  assert.equal(h.tick(0), undefined);
  assert.equal(h.tick(199), undefined);
  assert.deepEqual(h.tick(200), { name: 'frame1', args: [150, 125, 100, 50], opacity: 0.2 });
  const middle = h.tick(700);
  assert.deepEqual(middle.args, [400, 200, 200, 100]);
  assert.equal(middle.opacity, 0.5);
  assert.equal(h.tick(950).name, 'frame2');
  assert.deepEqual(h.tick(1200).args, [150, 125, 100, 50]);
  assert.ok(h.tick(2200), 'existing final millisecond draw is retained');
  assert.equal(h.tick(2201), undefined);
  h.stop();
  const infinite = engine({ loops: 0 });
  infinite.tick(0); assert.ok(infinite.tick(100000)); infinite.stop();
});

test('engine rejects non-finite/invalid coordinates without clipping finite ones', () => {
  const h = engine({ startX: Infinity, startY: NaN, endX: '-1.25', endY: '1.75' });
  assert.deepEqual(h.tick(0).args.slice(0, 2), [375, 187.5]);
  for (const value of [NaN, Infinity, -Infinity, 'Infinity', '1oops', '', ' ', null, true, {}, []]) {
    assert.equal(h.api.normalizeFrameCoordinate(value), 0.5);
  }
  for (const value of [-1000, 1200, -0.125, 1.75]) assert.equal(h.api.normalizeFrameCoordinate(value), value);
  h.stop();
});

test('long travel and sequence durations retain seconds and existing completion in direct and portable engines', () => {
  for (const portable of [false, true]) {
    const h = engine({ startX: -0.5, endX: 1.5, startY: 0.5, endY: 0.5,
      travelDuration: 60, sequenceDuration: 30 }, portable);
    assert.equal(h.tick(0).name, 'frame1');
    const quarter = h.tick(15000);
    assert.equal(quarter.name, 'frame2');
    assert.equal(quarter.args[0] + quarter.args[2] / 2, 0);
    const middle = h.tick(30000);
    assert.equal(middle.name, 'frame1');
    assert.equal(middle.args[0] + middle.args[2] / 2, 500);
    assert.ok(h.tick(60000));
    assert.equal(h.tick(60001), undefined);
    h.stop();
  }
});

function makerHarness() {
  const elements = new Map();
  const element = () => ({ value: '', style: {}, dataset: {}, children: [], handlers: {}, width: 1000, height: 500,
    classList: { toggle() {} },
    get valueAsNumber() { return this.value.trim() ? Number(this.value) : NaN; },
    addEventListener(name, fn) { this.handlers[name] = fn; },
    append(...children) { this.children.push(...children); },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { left: parseFloat(this.style.left) || 0, top: parseFloat(this.style.top) || 0,
      width: parseFloat(this.style.width) || 1000, height: parseFloat(this.style.height) || 500 }; },
    getContext() { return {}; } });
  const document = { activeElement: null, handlers: {},
    addEventListener(name, fn) { this.handlers[name] = fn; }, createElement: element,
    getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); } };
  const window = { addEventListener() {} };
  const normalizer = {};
  vm.runInNewContext(source + '\nthis.normalize = normalizeFrameCoordinate;', normalizer);
  const sandbox = { document, window, console, setTimeout() {},
    normalizeFrameCoordinate: normalizer.normalize, mount() { return () => {}; } };
  const code = maker.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^\s*import .*;$/gm, '');
  vm.runInNewContext(code, sandbox);
  return { document, elements, api: window.MakerAPI, input(key, text) {
    const el = document.getElementById(key + 'Input'); document.activeElement = el;
    el.value = text; el.handlers.input({ target: el }); return el;
  } };
}

test('all numeric controls allow out-of-stage percents, preserve typing and round-trip saved coordinates', () => {
  const h = makerHarness();
  const values = [-125.5, 175.5, 225, -75];
  for (const [index, key] of keys.entries()) {
    const tag = maker.match(new RegExp(`<input[^>]*id="${key}Input"[^>]*>`))[0];
    assert.doesNotMatch(tag, /\b(?:min|max)=/);
    const el = h.input(key, String(values[index]));
    assert.equal(el.value, String(values[index]), 'active text is not reformatted during input');
    assert.equal(h.api.getExportJSON().config[key], values[index] / 100);
    for (const text of ['-', '', 'Infinity', 'NaN', '1oops']) {
      h.input(key, text);
      assert.equal(h.api.getExportJSON().config[key], values[index] / 100);
    }
    el.handlers.change();
    assert.equal(el.value, values[index].toFixed(1));
  }
  const saved = JSON.parse(JSON.stringify(h.api.getExportJSON()));
  const reopened = makerHarness(); reopened.api.loadEditConfig(saved.config);
  assert.deepEqual(JSON.parse(JSON.stringify(reopened.api.getExportJSON())), saved);
  for (const key of keys) {
    reopened.api.loadEditConfig({ [key]: Infinity });
    assert.equal(reopened.api.getExportJSON().config[key], saved.config[key]);
  }
});

test('S and E drag beyond every stage edge without moving the view during the drag', () => {
  const h = makerHarness(), canvas = h.document.getElementById('cvs');
  h.api.loadEditConfig({ startX: .2, startY: .3, endX: .8, endY: .7 });
  for (const key of ['start', 'end']) for (const [x, y] of [[-.2, .4], [1.2, .6], [.4, -.3], [.6, 1.3]]) {
    const rect = canvas.getBoundingClientRect();
    h.document.getElementById('m-' + key).handlers.mousedown({ preventDefault() {} });
    h.document.handlers.mousemove({ clientX: rect.left + x * rect.width, clientY: rect.top + y * rect.height });
    const cfg = h.api.getExportJSON().config;
    assert.equal(cfg[key + 'X'], x); assert.equal(cfg[key + 'Y'], y);
    assert.deepEqual(canvas.getBoundingClientRect(), rect, 'no view change under the pointer');
    h.document.handlers.mousemove({ clientX: Infinity, clientY: NaN });
    assert.deepEqual(h.api.getExportJSON().config, cfg, 'invalid pointer coordinates are ignored');
    h.document.handlers.mouseup();
    assert.deepEqual(h.api.getExportJSON().config, cfg, 'fitting the view does not change coordinates');
    const marker = h.document.getElementById('m-' + key);
    assert.ok(parseFloat(marker.style.left) >= 24 - 1e-6 && parseFloat(marker.style.left) <= 976 + 1e-6);
    assert.ok(parseFloat(marker.style.top) >= 24 - 1e-6 && parseFloat(marker.style.top) <= 476 + 1e-6);
  }
  const saved = JSON.parse(JSON.stringify(h.api.getExportJSON()));
  const reopened = makerHarness(); reopened.api.loadEditConfig(saved.config);
  assert.deepEqual(JSON.parse(JSON.stringify(reopened.api.getExportJSON())), saved);
  const rect = canvas.getBoundingClientRect();
  canvas.handlers.click({ clientX: rect.left + rect.width * .35, clientY: rect.top + rect.height * .65 });
  assert.equal(h.api.getExportJSON().config.endX, .35);
  assert.equal(h.api.getExportJSON().config.endY, .65);
});

test('travel and sequence durations accept more than 12 seconds without accepting invalid edits', () => {
  const h = makerHarness();
  for (const [key, value, minimum] of [['travelDuration', 3600.5, 0.5], ['sequenceDuration', 120.5, 0.1]]) {
    const tag = maker.match(new RegExp(`<input[^>]*id="${key}"[^>]*>`))[0];
    assert.match(tag, /type="number"/);
    assert.doesNotMatch(tag, /\bmax=/);
    const el = h.document.getElementById(key);
    el.value = String(value); el.handlers.input();
    assert.equal(h.api.getExportJSON().config[key], value);
    for (const invalid of ['', '-', 'Infinity', 'NaN', '-2', '0', String(minimum / 2)]) {
      el.value = invalid; el.handlers.input();
      assert.equal(h.api.getExportJSON().config[key], value);
    }
    el.handlers.change();
    assert.equal(Number(el.value), value);
  }
  const saved = JSON.parse(JSON.stringify(h.api.getExportJSON()));
  const reopened = makerHarness(); reopened.api.loadEditConfig(saved.config);
  assert.deepEqual(JSON.parse(JSON.stringify(reopened.api.getExportJSON())), saved);
  assert.equal(Number(reopened.document.getElementById('travelDuration').value), 3600.5);
  assert.equal(Number(reopened.document.getElementById('sequenceDuration').value), 120.5);
});
