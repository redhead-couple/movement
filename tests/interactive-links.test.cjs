const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { normalizeExternalLink } = require('../desktop/services/external-link-service.cjs');
const { buildPortablePlayerHtml } = require('../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '..');
const runtime = fs.readFileSync(path.join(root, 'studio/player/player-runtime.js'), 'utf8');
const editor = fs.readFileSync(path.join(root, 'studio/editor/json-maker-logic.js'), 'utf8');
const controls = fs.readFileSync(path.join(root, 'studio/editor/interactive-links-editor.js'), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
function extract(source, name, indent = '') {
  const start = source.indexOf(`${indent}function ${name}(`);
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf('\n' + indent + '}', start) + indent.length + 2);
}
function policies() {
  const sandbox = { window: { PLAYER_BOOTSTRAP: { securityPolicyTestMode: true } }, document: {}, URL, URLSearchParams, location: { search: '' } };
  vm.runInNewContext(runtime, sandbox);
  return sandbox.window.__PLAYER_SECURITY_POLICY__;
}
function editorModel() {
  let id = 0;
  const sandbox = { URL, crypto: { randomUUID: () => `test-${++id}` }, structuredClone,
    state: { title: 'Links', description: '', defaultDuration: 5, globalAudioLayers: [], slides: [] }, activeSlideIndex: 0,
    createDefaultTransitionDraft: () => ({ enabled: false }), markUnsaved() {}, clearUnsaved() {}, renderAll() {},
    normalizeGlobalAudioLayers: () => [], normalizeAudioLayersForSlide: () => [],
    normalizeTransitionDraft: () => ({ enabled: false }), getFileName: src => src,
    alert(message) { throw new Error(message); } };
  vm.createContext(sandbox); vm.runInContext(controls, sandbox);
  for (const name of ['createEmptySlide', 'normalizeForegroundLayersForSlide', 'cloneSlide', 'duplicateCurrentSlide', 'generateFinalJSON', 'loadFromObject']) {
    vm.runInContext(extract(editor, name), sandbox);
  }
  return sandbox;
}

test('editor, player and Electron opener agree on absolute HTTP(S) validation', () => {
  const p = policies(), e = editorModel();
  for (const value of ['https://example.com/path?q=1#part', 'http://localhost:8123/', 'HTTPS://example.com', ' https://example.com ']) {
    const expected = new URL(value.trim()).href;
    for (const validate of [p.externalLinkUrl, e.externalLinkUrl, normalizeExternalLink]) assert.equal(validate(value), expected);
  }
  for (const value of ['', null, {}, 'javascript:alert(1)', 'data:text/html,test', 'file:///C:/test', '//example.com', '/local',
    'mailto:a@example.com', 'ftp://example.com', 'http://', 'https://user:secret@example.com', 'https://exa\nmple.com', 'https://example.com/a b']) {
    for (const validate of [p.externalLinkUrl, e.externalLinkUrl, normalizeExternalLink]) assert.equal(validate(value), null, String(value));
  }
});

test('stable optional slide IDs survive ordering and round trips; duplicates get a new ID', () => {
  const h = editorModel(), p = policies();
  h.state.slides = [h.createEmptySlide(), h.createEmptySlide(), h.createEmptySlide()];
  assert.ok(h.generateFinalJSON().slides.every(s => !('id' in s)), 'unlinked legacy slides are not migrated');
  h.ensureSlideLinkIds();
  const target = h.state.slides[2].id;
  h.state.slides[0].textLinks = [{ label: '<img src=x onerror=alert(1)>', link: { type: 'slide', slideId: target } }];
  const effect = { name: 'Transform', json: { engine: 'transform', config: { x: 35, opacity: .7, anchor: 'top-left' } } };
  h.state.slides[0].foregroundLayers = [{ name: 'Clickable', src: 'a.png', effect,
    link: { type: 'url', url: 'https://example.com/' } }];
  h.state.slides.reverse();
  assert.equal(p.linkTargetIndex(h.state.slides, target), 0);
  h.activeSlideIndex = 0; h.duplicateCurrentSlide();
  assert.notEqual(h.state.slides[1].id, target);
  assert.equal(p.linkTargetIndex(h.state.slides, target), 0);
  const saved = plain(h.generateFinalJSON()); h.loadFromObject(saved);
  assert.deepEqual(plain(h.generateFinalJSON()), saved);
  const restoredLayer = h.state.slides.at(-1).foregroundLayers[0];
  assert.deepEqual(plain(restoredLayer.effect.json.config), plain(effect.json.config));
  assert.equal(restoredLayer.effect.json.engine, effect.json.engine);
  assert.equal(restoredLayer.effect.name, effect.name);
  h.state.slides.splice(0, 1);
  assert.equal(p.linkTargetIndex(h.state.slides, target), -1);
  assert.match(h.linkWarning({ type: 'slide', slideId: target }), /missing/);
  assert.equal(p.linkTargetIndex([{ id: 'a' }, { id: 'a' }], 'a'), -1, 'ambiguous targets never guess');
});

test('unlinked legacy flow retains its serialized shape and image effects', () => {
  const h = editorModel();
  const flow = { title: 'Old', schemaVersion: 2, defaultBeatSeconds: 5,
    slides: [{ text: 'Ordinary text', background: { src: '', effect: null },
      foregroundLayers: [{ name: 'Image', src: 'a.png', effect: { name: 'Zoom', engine: 'zoom', config: { zoomEnd: 2.3 } } }], audioLayers: [] }] };
  h.loadFromObject(flow); assert.deepEqual(plain(h.generateFinalJSON()), flow);
});

test('unsupported effects and masks fail closed and bounded masks preserve aspect ratio', () => {
  const p = policies(), e = editorModel();
  assert.equal(p.imageLinkSupported(null), true);
  assert.equal(p.imageLinkSupported({ engine: 'transform', config: { opacity: 0 } }), true);
  for (const effect of [{ engine: 'zoom' }, { engine: 'frame-animation' }, { engine: 'appear' }, { engine: 'transform', config: { blur: 2 } }]) {
    assert.equal(p.imageLinkSupported(effect), false);
    assert.match(e.imageLinkSupportMessage({ effect }), /not clickable/);
  }
  assert.match(e.imageLinkSupportMessage({}, [{ effect: { engine: 'appear' } }]), /disabled/);
  for (const [w, h] of [[1920, 1080], [12000, 8000], [100, 200]]) {
    const size = p.linkMaskSize(w, h, 262144);
    assert.ok(size.width * size.height <= 262144);
    assert.ok(Math.abs(size.width / size.height - w / h) < .01);
  }
});

test('portable HTML preserves optional IDs/actions and treats labels only as data', () => {
  const flow = { schemaVersion: 2, slides: [{ id: 'a', textLinks: [{ label: '</script><script>window.injected=1</script>', link: { type: 'slide', slideId: 'b' } }],
    foregroundLayers: [{ src: 'a.png', link: { type: 'url', url: 'http://example.com/' } }] }, { id: 'b' }] };
  const html = buildPortablePlayerHtml(root, flow);
  const scripts = [...html.matchAll(/<script>\s*([\s\S]*?)<\/script\s*>/gi)]; assert.equal(scripts.length, 2);
  const sandbox = { window: {} }; vm.runInNewContext(scripts[0][1], sandbox);
  assert.deepEqual(plain(sandbox.window.PLAYER_BOOTSTRAP.flowData), flow);
  assert.equal(sandbox.window.injected, undefined);
  assert.match(scripts[1][1], /'noopener,noreferrer'/);
});

test('isolated Electron editor and portable player exercise interactive links', {
  skip: process.env.MOVEMENT_TEST_INTERACTIVE_LINKS !== '1', timeout: 150000
}, () => {
  const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/interactive-links-browser.cjs')], {
    cwd: root, windowsHide: true, encoding: 'utf8', timeout: 140000,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined }
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /INTERACTIVE_LINKS_OK/);
});
