const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const helper = require('../studio/maker/image-import.js');

const frame = n => `frame_${String(n).padStart(3, '0')}_delay-0.03s.webp`;
const unrelated = ['other_001_delay-0.03s.webp', 'frame_001_delay-0.03s.png',
  'frame_001_delay-0.04s.webp', 'frame_001_delay-0.03s-copy-2.webp'];

test('delay-labelled frames use the frame index for matching, ordering and gap warnings', () => {
  assert.equal(helper.sameSequence(frame(0), frame(13)), true);
  assert.equal(helper.pattern(frame(13)).number, 13n);
  for (const name of unrelated) assert.equal(helper.sameSequence(frame(0), name), false, name);
  assert.deepEqual([frame(10), frame(2), frame(0)].sort(helper.naturalCompare), [frame(0), frame(2), frame(10)]);
  assert.deepEqual(helper.warnings([frame(0), frame(1), frame(2)]), []);
  assert.match(helper.warnings([frame(0), frame(2)]).join(' '), /Missing numbers 1–1/);
  assert.match(helper.warnings([frame(1), 'frame_1_delay-0.03s.webp']).join(' '), /Duplicate frame number 1/);
  assert.equal(helper.sameSequence('walk1.png', 'walk2.png'), true);
});

function maker(accept) {
  const html = fs.readFileSync(path.join(__dirname, '../effects/frame-animation-maker.html'), 'utf8');
  const files = [frame(10), frame(2), frame(0), ...unrelated];
  let offered, reviewOptions;
  const loaded = [], statuses = [];
  const window = {
    frameFileNames: ['existing.png'], frameDataUrls: ['data:existing'],
    top: {
      getMakerMediaList: async type => { assert.equal(type, 'img'); return files; },
      resolveMakerMediaUrl: (type, name) => `/project/${type}/${name}`
    },
    MovementImageImport: {
      ...helper,
      review: async (items, options) => {
        offered = items; reviewOptions = options;
        if (!accept) return null;
        return { items: items.slice().sort((a, b) => helper.naturalCompare(a.name, b.name)), mode: 'append' };
      },
      decode: async () => {},
      showStatus: (_element, message) => statuses.push(message)
    }
  };
  const context = {
    window, document: { getElementById: () => ({}) },
    renderFramesList() {}, run() {},
    fetch: async url => { loaded.push(url); return { ok: true, blob: async () => url }; },
    FileReader: class { readAsDataURL(blob) { this.onload({ target: { result: 'data:' + blob } }); } },
    alert: message => assert.fail(message)
  };
  vm.runInNewContext(html.slice(html.indexOf('        async function listProjectImages()'),
    html.indexOf('        window.chooseFrameImages =')), context);
  return { window, loaded, statuses, get offered() { return offered; }, get reviewOptions() { return reviewOptions; } };
}

test('Browse Lib offers matching delay-labelled frames for confirmation and cancel preserves the list', async () => {
  const h = maker(false);
  await h.window.handleFrameLibrarySelection(frame(0));
  assert.deepEqual(Array.from(h.offered, item => item.name), [frame(0), frame(10), frame(2)]);
  assert.ok(h.offered.slice(1).every(item => item.suggested && item.library));
  assert.equal(helper.needsReview(h.offered, { frames: true }), true);
  assert.equal(h.reviewOptions.frames, true);
  assert.deepEqual(h.window.frameFileNames, ['existing.png']);
  assert.deepEqual(h.window.frameDataUrls, ['data:existing']);
  assert.deepEqual(h.loaded, []);
});

test('accepting the offered series loads matching frames in numeric order', async () => {
  const h = maker(true);
  await h.window.handleFrameLibrarySelection(frame(0));
  const names = [frame(0), frame(2), frame(10)];
  assert.deepEqual(Array.from(h.window.frameFileNames), ['existing.png', ...names]);
  assert.deepEqual(h.loaded, names.map(name => '/project/img/' + name));
  assert.equal(h.window.frameDataUrls.length, 4);
  assert.match(h.statuses[0], /Added 3 frames/);
});
