const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../studio/editor/json-maker-logic.js'), 'utf8');
function section(start, end) {
  const from = source.indexOf(start), to = end ? source.indexOf(end, from) : source.length;
  assert.ok(from >= 0 && to > from, start);
  return source.slice(from, to) + '\n';
}
const selected = section('function getFileName(', 'function normalizeLocalAssetKey(')
  + section('function normalizeAudioLayersForSlide(', 'function normalizeGlobalAudioLayers(')
  + section('// --- Audio Preview ---', '// --- Actions ---')
  + section('async function chooseDesktopProjectMedia(', 'window.chooseMediaForTarget =')
  + section('function bindEditorEvents()', 'function bindTransitionDraftEvents()')
  + section('function handleAudioLayerInput(', 'function updatePreview()')
  + section('window.selectMediaFromLib =');
const plain = x => JSON.parse(JSON.stringify(x));

function harness() {
  const elements = new Map(), audios = [], revoked = [];
  function el(id) {
    if (!elements.has(id)) elements.set(id, { value: '', textContent: 'Play', style: {}, listeners: {},
      addEventListener(type, fn) { this.listeners[type] = fn; } });
    return elements.get(id);
  }
  class Audio {
    constructor(src) { this.src = src; this.paused = true; this.events = {}; audios.push(this); }
    play() { this.paused = false; return this.pending = new Promise((resolve, reject) => { this.resolve = resolve; this.reject = reject; }); }
    pause() { this.paused = true; }
    removeAttribute(name) { if (name === 'src') this.src = ''; }
    load() { this.released = true; }
    addEventListener(type, fn) { this.events[type] = fn; }
  }
  const slides = [0, 1].map(() => ({ audio: 'speech/A.wav', duration: 9,
    audioLayers: [{ name: 'Speech', src: 'speech/A.wav', volume: .7 },
      { name: 'Music', src: 'audio/A.wav', volume: .35 }], bgImage: 'keep.png' }));
  const c = { File, Audio, AbortController, clearTimeout, console, setTimeout() {}, state: { slides }, activeSlideIndex: 0,
    URL: { createObjectURL: f => `blob:${f.name}`, revokeObjectURL: u => revoked.push(u) },
    window: {}, document: { getElementById: el, querySelector: s => el('play-' + s.match(/audio-index="(\d+)"/)[1]) },
    DESKTOP_MODE: true, PROJECT_CONTEXT: { workspaceId: 'test', project: 'test' },
    DESKTOP_BRIDGE: { chooseProjectMedia: async () => ({ status: 'success', filename: 'B.wav', disposition: 'imported' }) },
    activeMediaLibTarget: '', markUnsaved() {}, renderTimeline() {}, renderEditor() {}, updatePreview() {}, bindTransitionDraftEvents() {},
    resolveAudioPreviewUrl: (src, index) => c.audioPreviewSourceKey(src, index),
    postUploadWithConfirmation: async () => ({ res: { ok: true }, data: { status: 'success' } }),
    alert() {}, els: Object.fromEntries(['slideText', 'duration', 'transition', 'bgInput', 'bgName', 'fgInput', 'fgName', 'audioInput', 'audioName', 'delBtn'].map(id => [id, el(id)])) };
  vm.createContext(c); vm.runInContext(selected, c); c.bindEditorEvents();
  const button = i => el(i ? `play-${i}` : 'playAudioBtn');
  const play = i => { c.window.toggleAudioPreview(button(i), i); return audios.at(-1); };
  return { c, slides, el, audios, revoked, button, play, current: () => vm.runInContext('currentAudioPreview', c) };
}

for (const index of [0, 1]) {
  const folder = index ? 'audio' : 'speech', target = index ? 'audioLayerName-1' : 'editAudioName';
  for (const route of ['library', 'native', 'typed', 'browser-upload', 'same-name-native', 'library-overwrite']) {
    test(`${route}, layer ${index}: releases A and next click plays B, preserving other data`, async () => {
      const h = harness(), before = plain(h.slides[0]), old = h.play(index);
      if (route === 'library') {
        h.c.activeMediaLibTarget = target; h.c.window.selectMediaFromLib('B.wav');
      } else if (route === 'typed') {
        if (!index) h.c.els.audioName.listeners.input({ target: { value: 'speech/B.wav' } });
        else h.c.handleAudioLayerInput({ target: { dataset: { audioAction: 'name', audioIndex: '1' }, value: 'audio/B.wav' } });
      } else if (route === 'browser-upload') {
        const file = new File(['new audio'], 'A.wav', { type: 'audio/wav' });
        if (index) await h.c.uploadAudioLayerFile(index, file);
        else await h.c.els.audioInput.listeners.change({ target: { files: [file] } });
      } else {
        if (route !== 'native') h.c.DESKTOP_BRIDGE.chooseProjectMedia = async () => ({ status: 'success', filename: 'A.wav', disposition: 'replaced' });
        await h.c.chooseDesktopProjectMedia(folder, target, route !== 'library-overwrite');
      }
      assert.ok(old.paused && old.released); assert.equal(h.current(), null);
      assert.equal(h.button(index).textContent, 'Play');
      const next = h.play(index);
      assert.notEqual(next, old); assert.equal(next.paused, false);
      assert.equal(next.src, route === 'browser-upload' ? 'blob:A.wav' : `${folder}/${route.includes('overwrite') || route === 'same-name-native' ? 'A' : 'B'}.wav`);
      assert.equal(next.volume, before.audioLayers[index].volume);
      const after = plain(h.slides[0]);
      before.audioLayers[index].src = after.audioLayers[index].src;
      before.audio = after.audio;
      assert.deepEqual(after, before);
    });
  }
}

test('other fields/slides, volume, unchanged references and image imports preserve active preview', async () => {
  const h = harness(), a = h.play(0);
  h.c.setAudioLayerValue(0, { volume: .4 });
  h.c.setAudioLayerValue(1, { src: 'audio/B.wav' });
  h.c.setAudioLayerValue(0, { src: 'A.wav' }); // equivalent speech/ spelling
  h.c.activeSlideIndex = 1; h.c.setAudioLayerValue(0, { src: 'speech/B.wav' });
  for (const [folder, filename] of [['img', 'A.wav'], ['audio', 'A.wav'], ['speech', 'Other.wav']]) {
    h.c.DESKTOP_BRIDGE.chooseProjectMedia = async () => ({ status: 'success', filename, disposition: 'replaced' });
    await h.c.chooseDesktopProjectMedia(folder, '', false);
  }
  assert.equal(h.current(), a); assert.equal(a.paused, false);
});

test('cancel, failure and Use Existing on the current file keep playback; selecting another existing file stops it', async () => {
  const h = harness(), a = h.play(0);
  for (const response of [{ cancelled: true }, { status: 'error' }, { status: 'success', filename: 'A.wav', disposition: 'existing' }]) {
    h.c.DESKTOP_BRIDGE.chooseProjectMedia = async () => response;
    if (response.status === 'error') await assert.rejects(h.c.chooseDesktopProjectMedia('speech', 'editAudioName'));
    else await h.c.chooseDesktopProjectMedia('speech', 'editAudioName');
    assert.equal(h.current(), a); assert.equal(a.paused, false);
  }
  for (const response of [{ cancelled: true }, { res: { ok: false }, data: {} }]) {
    h.c.postUploadWithConfirmation = async () => response;
    await h.c.uploadAudioLayerFile(0, new File([], 'B.wav'));
    assert.equal(h.current(), a); assert.equal(a.paused, false);
  }
  h.c.DESKTOP_BRIDGE.chooseProjectMedia = async () => ({ status: 'success', filename: 'B.wav', disposition: 'existing' });
  await h.c.chooseDesktopProjectMedia('speech', 'editAudioName');
  assert.ok(a.paused && a.released);
});

test('old asynchronous play rejection/ended cannot reset B; File object URLs are released', async () => {
  const h = harness(); h.slides[0].audioLayers[0].src = new File(['A'], 'A.wav');
  const a = h.play(0);
  h.c.setAudioLayerValue(0, { src: 'speech/B.wav' });
  assert.deepEqual(h.revoked, ['blob:A.wav']);
  const b = h.play(0);
  a.reject(new Error('aborted by replacement')); a.events.ended();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.button(0).textContent, 'Stop'); assert.equal(h.current(), b); assert.equal(b.paused, false);
  b.paused = true; b.events.ended();
  h.c.setAudioLayerValue(0, { src: 'speech/C.wav' });
  assert.equal(h.play(0).src, 'speech/C.wav');
});

test('same-name overwrite matches exact project folder, not an external URL basename', async () => {
  const h = harness(); h.slides[0].audioLayers[0].src = 'https://example.invalid/A.wav';
  const a = h.play(0);
  h.c.DESKTOP_BRIDGE.chooseProjectMedia = async () => ({ status: 'success', filename: 'A.wav', disposition: 'replaced' });
  await h.c.chooseDesktopProjectMedia('speech', '', false);
  assert.equal(h.current(), a); assert.equal(a.paused, false);
});

test('live totals ignore stale metadata and distinguish missing duration from silent slides', async () => {
  const { c, slides, el, audios } = harness();
  const controls = c.els;
  for (const name of ['durationMode', 'durationField', 'durationLabel', 'durationSpeech', 'durationTotal', 'durationHint']) {
    controls[name] = el(name);
  }
  controls.duration.setAttribute = () => {};
  controls.durationHint.classList = { toggle() {} };
  Object.defineProperty(controls.duration, 'valueAsNumber', { get() { return Number(this.value); } });
  Object.assign(slides[0], { duration: null, afterSpeechSeconds: 2 });
  const replace = src => c.setAudioLayerValue(0, { src });
  replace('speech/old.wav'); const old = audios.at(-1);
  replace('speech/new.wav'); const current = audios.at(-1);
  assert.equal(controls.durationTotal.textContent, 'Loading…');
  current.duration = 12.4; await current.onloadedmetadata();
  old.duration = 40; await old.onloadedmetadata();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controls.durationTotal.textContent, '14.4 s');
  replace('speech/broken.wav'); audios.at(-1).onerror();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controls.durationTotal.textContent, 'Unavailable');
  replace(null);
  assert.equal(controls.durationSpeech.textContent, '0 s');
  assert.equal(controls.durationTotal.textContent, '2 s');
  assert.equal(slides[0].afterSpeechSeconds, 2);
});
