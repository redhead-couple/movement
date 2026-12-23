const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'studio/editor/json-maker-logic.js'), 'utf8');
const section = (start, end) => {
  const from = source.indexOf(start), to = end ? source.indexOf(end, from) : source.length;
  assert.ok(from >= 0 && to > from, `${start} .. ${end}`);
  return source.slice(from, to) + '\n';
};
const selected = section('function getFileName(', 'function normalizeLocalAssetKey(')
  + section('function mediaSrcForFolder(', 'function resolveAudioPreviewUrl(')
  + section('function normalizeForegroundLayersForSlide(', 'function parseForegroundTarget(')
  + section('async function chooseDesktopProjectMedia(', 'window.chooseMediaForTarget =')
  + section('function bindEditorEvents()', 'function bindTransitionDraftEvents()')
  + section('async function uploadForegroundLayerFile(', 'function handleAudioLayerInput(')
  + section('window.selectMediaFromLib =');

const plain = value => JSON.parse(JSON.stringify(value));
const effect = (engine = 'zoom', config = {}) => ({ name: 'Keep this name', json: {
  name: 'Original title', enabled: true, engine,
  config: { imgSrc: 'img/A.png', zoomEnd: 2.3, duration: 7, startDelay: 0.4, ...config }
} });
function harness(engine = 'zoom') {
  const elements = new Map();
  const el = id => {
    if (!elements.has(id)) elements.set(id, { value: '', style: {}, listeners: {},
      addEventListener(type, fn) { this.listeners[type] = fn; } });
    return elements.get(id);
  };
  const config = engine === 'appear' ? {
    x: 38, y: 62, size: 74, opacity: 85, delay: 1.2, until: 5.6, duration: 0.7, style: 'rise',
    imgSrc2: 'img/A.png', images: ['img/A.png'], frames: ['img/A.png', 'img/C.png'],
    nested: { imgSrc: 'img/A.png' }
  } : {};
  const slide = { bgImage: 'A.png', bgEffect: effect(engine, config),
    foregroundLayers: [0, 1].map(i => ({ name: `Layer ${i}`, src: 'A.png', effect: effect(engine, config) })) };
  const context = {
    File, console, setTimeout() {}, state: { slides: [slide] }, activeSlideIndex: 0,
    window: {}, document: { getElementById: el }, activeMediaLibTarget: '',
    DESKTOP_MODE: true, PROJECT_CONTEXT: { workspaceId: 'test', project: 'test' },
    DESKTOP_BRIDGE: { chooseProjectMedia: async () => ({ status: 'success', filename: 'B.png' }) },
    markUnsaved() {}, renderTimeline() {}, renderEditor() {}, updatePreview() {}, bindTransitionDraftEvents() {},
    postUploadWithConfirmation: async () => ({ res: { ok: true }, data: { status: 'success' } }),
    alert(message) { assert.fail(message); },
    els: Object.fromEntries(['slideText', 'duration', 'transition', 'bgInput', 'bgName',
      'fgInput', 'fgName', 'audioInput', 'audioName', 'delBtn'].map(id => [id, el(id)]))
  };
  vm.createContext(context);
  vm.runInContext(selected, context);
  context.bindEditorEvents();
  return { context, slide, el };
}

for (const engine of ['zoom', 'appear', 'puppet','magnify']) {
  for (const target of ['editBgName', 'editFgName', 'foregroundLayerName-0', 'foregroundLayerName-1']) {
    for (const route of ['library', 'desktop-import']) {
      test(`${engine} ${route}: ${target} follows B and retains all effect parameters`, async () => {
        const h = harness(engine);
        const before = plain(h.slide);
        if (route === 'library') {
          h.context.activeMediaLibTarget = target;
          h.context.window.selectMediaFromLib('B.png');
        } else await h.context.chooseDesktopProjectMedia('img', target);
        const fgIndex = target.endsWith('-1') ? 1 : 0;
        const actual = target === 'editBgName' ? h.slide.bgEffect : h.slide.foregroundLayers[fgIndex].effect;
        const expected = target === 'editBgName' ? before.bgEffect : before.foregroundLayers[fgIndex].effect;
        expected.json.config.imgSrc = 'img/B.png';
        assert.deepEqual(plain(actual), expected);
        assert.equal(target === 'editBgName' ? h.slide.bgImage : h.slide.foregroundLayers[fgIndex].src, 'B.png');
        if (target !== 'editBgName') {
          assert.deepEqual(plain(h.slide.foregroundLayers[1 - fgIndex]), before.foregroundLayers[1 - fgIndex]);
          assert.deepEqual(plain(h.slide.bgEffect), before.bgEffect);
        }
      });
    }
  }

  for (const kind of ['bg', 'fg', 'foreground-1']) {
    test(`${engine} browser file upload: ${kind} syncs only after success; cancellation/failure keeps state`, async () => {
      const h = harness(engine);
      const file = new File(['test image bytes'], 'B.png', { type: 'image/png' });
      const replace = () => kind === 'foreground-1' ? h.context.uploadForegroundLayerFile(1, file)
        : h.context.els[kind + 'Input'].listeners.change({ target: { files: [file] } });
      const before = plain(h.slide);
      h.context.postUploadWithConfirmation = async () => ({ cancelled: true });
      await replace();
      assert.deepEqual(plain(h.slide), before);
      h.context.alert = () => {};
      h.context.postUploadWithConfirmation = async () => ({ res: { ok: false }, data: {} });
      await replace();
      assert.deepEqual(plain(h.slide), before);
      h.context.postUploadWithConfirmation = async () => ({ res: { ok: true }, data: { status: 'success' } });
      await replace();
      const actual = kind === 'bg' ? h.slide.bgEffect : h.slide.foregroundLayers[kind === 'fg' ? 0 : 1].effect;
      assert.equal(actual.json.config.imgSrc, 'img/B.png');
      const expected = kind === 'bg' ? before.bgEffect : before.foregroundLayers[kind === 'fg' ? 0 : 1].effect;
      expected.json.config.imgSrc = 'img/B.png';
      assert.deepEqual(plain(actual), expected, 'preserve every effect setting and secondary reference');
    });
  }

}

test('replacing a picture clears all painted light areas while preserving independent paths and timing', () => {
  const { context } = harness();
  const original = effect('flash', { lightVersion: 1, mask: ['01'], x: .3,
    extraLights: [{ startDelay: 2, mask: ['10'] }, { preset: 'sun', pattern: 'breathe' }] });
  const next = plain(context.syncEffectLayerImage(original, 'A.png', 'B.png')).json.config;
  assert.equal(next.imgSrc, 'img/B.png');
  assert.deepEqual(next.mask, []);assert.equal(next.x, .3);
  assert.deepEqual(next.extraLights, [{ startDelay: 2, mask: [] }, { preset: 'sun', pattern: 'breathe' }]);
  assert.deepEqual(original.json.config.extraLights[0].mask, ['10']);
});

test('replacing a particle background retains the sprite and removes the previous brush region', () => {
  const { context } = harness();
  const original = effect('focus-formation', { energyVersion: 1, mask: ['10'],
    extraSources: [{ mask: ['01'], outline: [[0, 0], [1, 1]] }],
    preset: 'shape', kind: 'custom', imgSrc2: 'img/star.png' });
  const next = plain(context.syncEffectLayerImage(original, 'A.png', 'B.png')).json.config;
  assert.equal(next.imgSrc, 'img/B.png');
  assert.equal(next.imgSrc2, 'img/star.png');
  assert.deepEqual(next.extraSources, [{ mask: [], outline: [[0, 0], [1, 1]] }]);
  assert.deepEqual(original.json.config.extraSources[0].mask, ['01']);
  assert.deepEqual(next.mask, []);
  assert.deepEqual(original.json.config.mask, ['10']);
});

test('replacing a picture clears pulse masks and retains the rhythm and points', () => {
  const { context } = harness();
  const original = effect('pulses', { pulseVersion: 1, mask: ['10'], interval: .74,
    extraPulses: [{ x: .6, mask: ['11'] }] });
  const next = plain(context.syncEffectLayerImage(original, 'A.png', 'B.png')).json.config;
  assert.deepEqual(next.mask, []);
  assert.equal(next.interval, .74);
  assert.deepEqual(next.extraPulses, [{ x: .6, mask: [] }]);
  assert.deepEqual(original.json.config.extraPulses[0].mask, ['11']);
});

test('replacing a picture clears only its reflection and depth measurements', () => {
  const { context } = harness();
  for (const [engine, data, cleared] of [
    ['reflections', { mask: ['01','10'], floorY: .7 }, { mask: [], floorY: 0 }],
    ['depth', { depthMap: [1], edits: [1], protection: [1], estimate: 'local' },
      { depthMap: [], edits: [], protection: [], estimate: 'simple' }]
  ]) {
    const original = effect(engine, { ...data, tilt: .14, strength: 50 });
    const expected = plain(original);
    Object.assign(expected.json.config, cleared, { imgSrc: 'img/B.png' });
    assert.deepEqual(plain(context.syncEffectLayerImage(original, 'A.png', 'B.png')), expected);
    assert.deepEqual(plain(context.syncEffectLayerImage(original, 'A.png', 'A.png')), plain(original));
    assert.equal(original.json.config.imgSrc, 'img/A.png');
  }
});

test('audited engines follow only imgSrc, including same-path secondary inputs', () => {
  const { context } = harness();
  const engines = JSON.parse(fs.readFileSync(path.join(root, 'effects/registry.json')))
    .flatMap(group => group.engines.split(',').map(s => s.trim()))
    .filter(engine => !['slideshow', 'scattered-orbs'].includes(engine));
  for (const engine of engines) {
    const original = effect(engine, { imgSrc2: 'img/A.png', frames: ['img/A.png', 'img/C.png'],
      images: ['img/A.png'], nested: { imgSrc: 'img/A.png' } });
    const expected = plain(original);
    expected.json.config.imgSrc = 'img/B.png';
    const actual = context.syncEffectLayerImage(original, 'A.png', 'B.png');
    assert.deepEqual(plain(actual), expected, engine);
    assert.equal(original.json.config.imgSrc, 'img/A.png', 'do not mutate another layer sharing the effect');
  }
});

test('path conventions: prefixed/bare names, File objects, Unicode and exact direct URLs', () => {
  const { context } = harness();
  for (const [image, previous, next, expected] of [
    ['img/A.png', 'img/A.png', 'img/B.png', 'img/B.png'],
    ['A.png', 'img/A.png', 'img/B.png', 'B.png'],
    ['img/A.png', new File([], 'A.png'), new File([], "צילום B's.png"), "img/צילום B's.png"],
    ['https://example.invalid/A.png', 'https://example.invalid/A.png', 'B.png', 'B.png'],
    ['img/A.png', 'A.png', 'data:image/png;base64,BBBB', 'data:image/png;base64,BBBB']
  ]) assert.equal(context.syncEffectLayerImage(effect('zoom', { imgSrc: image }), previous, next).json.config.imgSrc, expected);
});

test('unproven links, unknown engines, legacy effects and independent sequences are untouched', () => {
  const { context } = harness();
  for (const value of [null, 'legacy-effect', { name: 'legacy-effect' },
    effect('custom-effect'), effect('appear', { imgSrc: 'img/Other.png' }), effect('slideshow', { images: ['img/A.png', 'img/C.png'] }),
    effect('scattered-orbs'), effect('zoom', { imgSrc: '' }), effect('zoom', { imgSrc: 'img/Other.png' }),
    effect('zoom', { imgSrc: 'other/A.png' }), effect('zoom', { imgSrc: 'audio/A.png' }),
    effect('zoom', { imgSrc: 'speech/A.png' }), effect('zoom', { imgSrc: 'img/a.png' }),
    effect('zoom', { imgSrc: 'https://example.invalid/A.png' })]) {
    const before = plain(value);
    assert.equal(context.syncEffectLayerImage(value, 'A.png', 'B.png'), value);
    assert.deepEqual(plain(value), before);
  }
  const value = effect();
  assert.equal(context.syncEffectLayerImage(value, null, 'B.png'), value);
  assert.equal(context.syncEffectLayerImage(value, 'A.png', null), value);
  // A saved mismatch is not repaired even when its current layer image is reselected.
  assert.equal(context.syncEffectLayerImage(value, 'B.png', 'B.png'), value);
});

test('no-effect image replacement works and explicit effect assignment is authoritative', () => {
  const { context, slide } = harness();
  slide.bgEffect = null;
  slide.foregroundLayers[0].effect = null;
  context.setBackgroundImage(slide, 'B.png');
  context.setForegroundLayerValue(0, { src: 'B.png' });
  assert.equal(slide.bgImage, 'B.png');
  assert.equal(slide.bgEffect, null);
  assert.equal(slide.foregroundLayers[0].src, 'B.png');
  assert.equal(slide.foregroundLayers[0].effect, null);
  const explicit = effect('morph', { imgSrc: 'img/C.png' });
  context.setForegroundLayerValue(0, { src: 'D.png', effect: explicit });
  assert.equal(slide.foregroundLayers[0].effect, explicit);
});
