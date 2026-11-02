// Run with Electron and a new absolute MOVEMENT_APPEAR_FIXTURE directory.
// Uses the real main process, editor, save pipeline and player with isolated data.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const root = path.resolve(__dirname, '../..');
const fixture = process.env.MOVEMENT_APPEAR_FIXTURE;
if (!fixture || !path.isAbsolute(fixture) || fs.existsSync(fixture)) {
  throw Error('MOVEMENT_APPEAR_FIXTURE must name a new absolute directory');
}
fs.mkdirSync(fixture, { recursive: true });
for (const name of ['userData', 'documents', 'downloads']) {
  const dir = path.join(fixture, name);
  fs.mkdirSync(dir);
  app.setPath(name, dir);
}
app.disableHardwareAcceleration();
app.getAppPath = () => root;
app.getVersion = () => require(path.join(root, 'package.json')).version;
Object.defineProperty(app, 'isPackaged', { value: true });
const storage = require(path.join(root, 'desktop/services/storage-location-service.cjs'));
const storageRoot = path.join(fixture, 'workspaces');
storage.resolvePortableStorageRoot = storage.resolvePackagedStorageRoot = () => storageRoot;
const errors = [], network = [], report = { cases: [], screenshots: [] };
dialog.showErrorBox = (title, message) => errors.push(title + ': ' + message);
app.on('web-contents-created', (_, contents) => {
  contents.setBackgroundThrottling(false);
  contents.on('console-message', event => {
    if (event.level === 'error') errors.push(event.message);
  });
});
app.whenReady().then(() => session.defaultSession.webRequest.onBeforeRequest(
  { urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    network.push(details.url);
    callback({ cancel: true });
  }
));
const js = (window, code) => window.webContents.executeJavaScript(code, true).catch(error => {
  error.message += ' Code: ' + code.slice(0, 250);
  throw error;
});
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
  for (let count = 0; count < 300; count++) {
    if (await check()) return;
    await delay(30);
  }
  throw Error('Timeout: ' + label + ' ' + errors.join('\n'));
}
require(path.join(root, 'desktop/main.cjs'));
app.whenReady().then(async () => {
  setTimeout(() => { console.error('APPEAR_TIMEOUT'); app.exit(2); }, 90000);
  let library, editor;
  await until(() => library = BrowserWindow.getAllWindows().find(window =>
    window.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
  const workspace = await js(library, "movementDesktop.createWorkspace('Appear Replacement')");
  const dir = path.join(storageRoot, 'Appear Replacement', 'replacement');
  fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
  const images = await js(library, `['A','B','neutral'].map(name => {
    const canvas = document.createElement('canvas'); canvas.width = 1000; canvas.height = 560;
    const context = canvas.getContext('2d');
    context.fillStyle = name === 'A' ? '#d52b30' : name === 'B' ? '#1765d1' : '#e9e7e1';
    context.fillRect(0, 0, 1000, 560); context.fillStyle = '#ffffff'; context.font = 'bold 90px sans-serif';
    if (name !== 'neutral') context.fillText(name + ' — ' + (name === 'A' ? 'ORIGINAL' : 'REPLACED'), 60, 120);
    return canvas.toDataURL();
  })`);
  ['A', 'B', 'neutral'].forEach((name, index) => fs.writeFileSync(path.join(dir, 'img', name + '.png'),
    Buffer.from(images[index].split(',')[1], 'base64')));
  const effect = {
    name: 'Retain Appear settings', enabled: true, engine: 'appear',
    config: { imgSrc: 'img/A.png', x: 50, y: 50, size: 75, opacity: 100,
      delay: 0.15, until: 0, duration: 0.25, style: 'rise',
      imgSrc2: 'img/A.png', images: ['img/A.png'], frames: ['img/A.png', 'img/B.png'],
      nested: { imgSrc: 'img/A.png' } }
  };
  const initial = { schemaVersion: 2, title: 'Appear replacement', defaultBeatSeconds: 30,
    slides: [
      { id: 'foreground', text: 'Foreground Appear', seconds: 30, transition: 'none',
        background: { src: 'neutral.png' }, foregroundLayers: [{ name: 'Appear image', src: 'A.png', effect }], audioLayers: [] },
      { id: 'background', text: 'Background Appear', seconds: 30, transition: 'none',
        background: { src: 'A.png', effect }, foregroundLayers: [], audioLayers: [] }
    ] };
  // Keep an untouched synthetic presentation and edit only its copy.
  const original = path.join(fixture, 'original-test-flow.json');
  fs.writeFileSync(original, JSON.stringify(initial, null, 2));
  fs.copyFileSync(original, path.join(dir, 'flow.json'));
  async function openEditor() {
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'replacement')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(window =>
      window.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'project loaded');
    editor.setSize(1440, 1000);
    library.hide();
  }
  await openEditor();
  const before = await js(editor, 'generateFinalJSON()');
  async function preview(index, color, label) {
    await js(editor, `selectSlide(${index}); new Promise(resolve => {
      const frame = document.getElementById('playback-iframe');
      function ready(event) {
        if (event.source === frame.contentWindow && event.data?.type === 'movement-editor-preview-ready') {
          window.removeEventListener('message', ready); resolve();
        }
      }
      window.addEventListener('message', ready);
      openPlaybackModal({ startSlide: ${index}, autoPlay: 0 });
    })`);
    const ev = code => js(editor, "document.getElementById('playback-iframe').contentWindow.eval(" + JSON.stringify(code) + ')');
    await until(() => ev(`document.getElementById('posLabel').textContent === '${index + 1}' && !document.getElementById('startBtn').disabled`), 'player ready');
    await ev("document.getElementById('playPauseBtn').click()");
    // Project images use a separate protocol origin. Read the composed screenshot,
    // not canvas pixels: keep normal canvas origin protection fully enabled.
    async function sample() {
      const rect = await js(editor, `(() => {
        const frame = document.getElementById('playback-iframe');
        const active = [...frame.contentDocument.querySelectorAll('.slideLayer')].find(layer => layer.style.display === 'block');
        const canvas = active?.querySelector('canvas.${index === 0 ? 'layer-fg' : 'layer-bg'}');
        if (!canvas) return null;
        const outer = frame.getBoundingClientRect(), inner = canvas.getBoundingClientRect();
        return { x: Math.floor(outer.left + inner.left + inner.width / 2),
          y: Math.floor(outer.top + inner.top + inner.height / 2), width: 1, height: 1 };
      })()`);
      if (!rect) return null;
      const bitmap = (await editor.webContents.capturePage(rect)).toBitmap();
      report.lastSample = { label, rect, pixel: [bitmap[2], bitmap[1], bitmap[0], bitmap[3]] };
      return report.lastSample.pixel;
    }
    // Native screenshots are display-color-managed, so test the distinct red/blue
    // image identity rather than requiring exact unconverted source RGB bytes.
    await until(async () => {
      const pixel = await sample();
      if (!pixel || pixel[3] !== 255) return false;
      return color === 'red' ? pixel[0] > pixel[1] + 80 && pixel[0] > pixel[2] + 80
        : pixel[2] > pixel[0] + 80 && pixel[2] > pixel[1] + 40;
    }, 'rendered ' + label);
    // Let the entrance settle and flush the screenshot compositor before saving
    // the full-page evidence, especially across repeated iframe previews.
    await delay(600);
    await editor.webContents.capturePage();
    await delay(100);
    const filename = label + '.png';
    fs.writeFileSync(path.join(fixture, filename), (await editor.webContents.capturePage()).toPNG());
    report.screenshots.push(filename);
    report.cases.push({ label, centerPixel: await sample() });
    await js(editor, 'closePlaybackModal()');
  }
  await preview(0, 'red', 'foreground-before-A');
  await preview(1, 'red', 'background-before-A');
  for (const filename of ['B.png', 'A.png', 'B.png']) {
    await js(editor, `selectSlide(0); activeMediaLibTarget = 'foregroundLayerName-0'; window.selectMediaFromLib('${filename}');
      selectSlide(1); activeMediaLibTarget = 'editBgName'; window.selectMediaFromLib('${filename}');`);
    const actual = await js(editor, 'generateFinalJSON()');
    const expected = structuredClone(before);
    for (const target of [expected.slides[0].foregroundLayers[0], expected.slides[1].background]) {
      target.src = filename;
      target.effect.config.imgSrc = 'img/' + filename;
    }
    assert.deepEqual(actual, expected, 'only primary images change; settings and secondary references survive');
  }
  const saved = await js(editor, 'generateFinalJSON()');
  await js(editor, 'saveProject()');
  editor.destroy();
  await openEditor();
  assert.deepEqual(await js(editor, 'generateFinalJSON()'), saved, 'save/close/reopen');
  assert.deepEqual(JSON.parse(fs.readFileSync(original, 'utf8')), initial, 'original fixture unchanged');
  report.cases.push('Repeated A/B replacements and save/close/reopen preserve all other fields');
  await preview(0, 'blue', 'foreground-after-B-reopened');
  await preview(1, 'blue', 'background-after-B-reopened');
  assert.deepEqual(errors, []);
  assert.deepEqual(network, []);
  Object.assign(report, { errors, network, saved });
  fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify(report, null, 2));
  console.log('APPEAR_REPLACEMENT_BROWSER_OK ' + fixture);
  app.exit(0);
}).catch(error => {
  console.error(error.stack);
  fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2));
  app.exit(1);
});
