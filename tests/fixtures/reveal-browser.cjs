// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_REVEAL_BROWSER=1 node --test tests/reveal-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_REVEAL_FIXTURE;
if (!fixture || !path.isAbsolute(fixture) || fs.existsSync(fixture)) throw Error('Expected a new absolute fixture directory');
fs.mkdirSync(fixture, { recursive: true });
for (const name of ['userData', 'documents', 'downloads']) { const dir = path.join(fixture, name); fs.mkdirSync(dir); app.setPath(name, dir); }
app.disableHardwareAcceleration();
app.getAppPath = () => root;
app.getVersion = () => require('../../package.json').version;
Object.defineProperty(app, 'isPackaged', { value: true });
const storage = require('../../desktop/services/storage-location-service.cjs');
const storageRoot = path.join(fixture, 'workspaces');
storage.resolvePortableStorageRoot = storage.resolvePackagedStorageRoot = () => storageRoot;
const errors = [], network = [], report = { cases: [] };
dialog.showErrorBox = (title, message) => errors.push(title + ': ' + message);
app.on('browser-window-created', (_, win) => { win.on('show', () => win.hide()); });
app.on('web-contents-created', (_, contents) => {
    contents.setBackgroundThrottling(false);
    contents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
    contents.on('render-process-gone', (_, detail) => errors.push(JSON.stringify(detail)));
});
app.whenReady().then(() => session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*'] }, (details, callback) => { network.push(details.url); callback({ cancel: true }); }
));
const js = (win, code) => win.webContents.executeJavaScript(code, true);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
    for (let i = 0; i < 300; i++) { if (await check()) return; await delay(30); }
    throw Error('Timeout: ' + label + '\n' + errors.join('\n'));
}
require('../../desktop/main.cjs');
app.whenReady().then(async () => {
    setTimeout(() => { console.error('REVEAL_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Reveal Test')");
    const dir = path.join(storageRoot, 'Reveal Test', 'reveal'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
    // A genuinely large raster image exercises decode and downsampling in Chromium.
    const large = await js(library, `(() => {
        const c = document.createElement('canvas'); c.width = 8000; c.height = 6000;
        const g = c.getContext('2d'); g.fillStyle = '#172d45'; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#213d56'; for (let i = 0; i < 8; i++) g.fillRect(i * 1000, 0, 450, 6000);
        const result = c.toDataURL('image/png'); c.width = c.height = 1; return result;
    })()`);
    fs.writeFileSync(path.join(dir, 'img/large.png'), Buffer.from(large.split(',')[1], 'base64'));
    const item = await js(library, `(() => {
        const c = document.createElement('canvas'); c.width = c.height = 256;
        const g = c.getContext('2d'); g.fillStyle = '#ffb454'; g.beginPath(); g.arc(128,128,110,0,Math.PI*2); g.fill();
        g.fillStyle = '#fff0d4'; g.fillRect(70,70,30,30); return c.toDataURL();
    })()`);
    fs.writeFileSync(path.join(dir, 'img/item.png'), Buffer.from(item.split(',')[1], 'base64'));
    const flow = { schemaVersion: 2, title: 'Reveal', openingImage: 'large.png', defaultBeatSeconds: 8, slides: [
        { id: 'both', seconds: 8, text: 'Two instances', transition: 'none', background: { src: 'large.png' },
            foregroundLayers: [{ name: 'Closing', src: 'item.png', effect: { enabled:true, engine:'reveal',
                config:{ mode:'hide', duration:4, imgSrc:'img/item.png' } } }], audioLayers: [] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'reveal')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Reveal & Hide')`;
    await until(() => js(editor, '!!'+button), 'Hub effect');
    await js(editor, button+'.click()');
    const makerPath = "document.getElementById('effects-iframe').contentDocument.getElementById('toolFrame').contentWindow";
    await until(() => js(editor, `!!document.getElementById('effects-iframe').contentDocument?.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'hub maker');
    const maker = code => js(editor, `${makerPath}.eval(${JSON.stringify(code)})`);
    await delay(600);
    const config = () => maker("MakerAPI.getExportJSON().config");
    const alpha = (x,y) => maker("document.querySelector('canvas').getContext('2d').getImageData("+x+","+y+",1,1).data[3]");
    const click = id => maker("document.getElementById('"+id+"').click()");
    await until(() => maker("!document.querySelector('#runBtn').disabled"), 'image ready');
    const {w,h} = await maker("({w:cvs.width,h:cvs.height})");
    assert.ok(w*h<=921600 && w>900);
    assert.equal((await config()).imgSrc,'img/large.png');
    assert.equal(await alpha(w/2,h/2),255);
    assert.equal(await alpha(0,0),0);
    const seek = t => maker("timeline.value="+t+";timeline.dispatchEvent(new Event('input'));void 0");
    for (const shape of ['circle','square','diamond','star','heart','bloom']) {
        await maker("document.querySelector('[data-shape="+shape+"]').click()");
        await click('start'); assert.equal(await alpha(w/2,h/2),0);
        await seek(.45); assert.equal(await alpha(w/2,h/2),255);
        assert.equal(await alpha(0,0),0);
        await click('end'); assert.equal(await alpha(0,0),255);
    }
    await click('reverse');
    assert.equal((await config()).mode,'hide');
    await click('start'); assert.equal(await alpha(0,0),255);
    await click('end'); assert.equal(await alpha(w/2,h/2),0);
    await click('outward');
    await maker("document.querySelector('[data-shape=circle]').click()");
    await seek(1); assert.equal(await alpha(w/2,h/2),0);assert.equal(await alpha(0,0),255);
    await click('outward'); await click('reveal');
    await maker(`for(let i=0;i<200;i++){softness.value=i%46;softness.dispatchEvent(new Event("input"))}void 0`);
    await seek(1);
    assert.equal(await alpha(w/2,h/2),255);assert.equal(await alpha(0,0),0);
    const feather = await alpha(w/2+Math.hypot(w,h)*.27,h/2);
    assert.ok(feather>0 && feather<255, 'feather alpha '+feather);
    await click('reverseAfter');await click('fit');
    const settings=await config();
    assert.equal(settings.duration,3.5);assert.equal(settings.softness,15);
    report.cases.push('Hub, all shapes, direction, endpoints, rapid edits, feather and fit');

    await js(editor, "document.getElementById('effects-iframe').contentDocument.getElementById('globalApplyBtn').click()");
    await delay(200);
    assert.deepEqual((await js(editor, 'generateFinalJSON()')).slides[0].background.effect.config, settings);
    await js(editor, "openEffectInHub('bg')");
    await until(() => js(editor, `!!document.getElementById('effects-iframe').contentDocument?.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'hub maker');
    await until(() => maker("!document.querySelector('#runBtn').disabled"), 'reopened');
    await delay(250);
    assert.deepEqual(await config(),settings);

    await js(editor, "document.getElementById('effects-iframe').contentDocument.getElementById('globalApplyBtn').click()");
    await delay(200);
    await js(editor, "openEffectInHub('fg:0')");
    await until(() => js(editor, `!!${hub}.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'foreground');
    await until(() => maker("!reference.hidden && !runBtn.disabled"), 'reference behind foreground');
    await delay(250);
    assert.equal((await config()).mode,'hide');
    const fit = await maker(`(() => {
        const s=stage.getBoundingClientRect(),c=cvs.getBoundingClientRect();
        return Math.abs(c.width-Math.min(s.width*.75,s.height)*.97)<2;
    })()`);
    assert.ok(fit,'foreground matches the 4:3 background');
    await maker(`(() => {
        const r=cvs.getBoundingClientRect();
        const old=cvs.setPointerCapture;
        cvs.setPointerCapture=()=>{};
        cvs.onpointerdown({isPrimary:true,button:0,pointerId:1,clientX:r.left,clientY:r.top});
        cvs.onpointermove({pointerId:1,clientX:r.left+r.width*.25,clientY:r.top+r.height*.75});
        cvs.onlostpointercapture();cvs.setPointerCapture=old;
    })()`);
    const moved=await config();
    assert.deepEqual([moved.x,moved.y],[25,75]);
    await click('center'); assert.equal((await config()).x,50);
    await js(editor, hub+".getElementById('globalApplyBtn').click()");
    await delay(200);
    report.cases.push('Foreground background alignment, drag and reset');
    await js(editor, 'saveProject()');
    // Real editor playback preview, both placements, reopen, slide navigation.
    for (let visit = 0; visit < 2; visit++) {
        await js(editor, 'openPlaybackModal({ startSlide: 0, autoPlay: 0 })');
        const player = code => js(editor, `document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
        await until(() => player("document.getElementById('posLabel')?.textContent === '1' && !document.getElementById('startBtn').disabled"), 'preview ready');
        await player("document.getElementById('playPauseBtn').click()"); await delay(1300);
        const dimensions = await player("[...document.querySelectorAll('canvas.layer-bg, canvas.layer-fg')].map(c => ({layer:c.className, pixels:c.width*c.height}))");
        assert.ok(dimensions.some(c => c.layer === 'layer-bg')); assert.ok(dimensions.some(c => c.layer === 'layer-fg'));
        assert.ok(dimensions.every(c => c.pixels <= 921600));
        await player("document.getElementById('nextBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '2'"), 'next');
        await player("document.getElementById('prevBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '1'"), 'previous');
        await js(editor, 'closePlaybackModal()');
    }
    report.cases.push('Editor preview: both placements, repeated reopening and next/previous navigation');
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'reveal')`);
    let full;
    await until(() => full = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/player/local-player.html')), 'full player');
    await until(() => js(full, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'full ready');
    await js(full, "document.getElementById('startBtn').click()"); await delay(1400);
    assert.ok(await js(full, "document.querySelector('canvas.layer-bg') && document.querySelector('canvas.layer-fg') !== null"));
    report.cases.push('Full desktop player: background and foreground');
    full.destroy();
    // Portable player is loaded directly from file with all network blocked.
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'flow.json'), 'utf8'));
    fs.writeFileSync(path.join(dir, 'player.html'), buildPortablePlayerHtml(root, saved));
    const portable = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    await portable.loadFile(path.join(dir, 'player.html'));
    await until(() => js(portable, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'portable ready');
    await js(portable, "document.getElementById('startBtn').click()"); await delay(1400);
    assert.ok(await js(portable, "document.querySelector('canvas.layer-bg') && document.querySelector('canvas.layer-fg') !== null"));
    await js(portable, "document.getElementById('nextBtn').click()"); await until(() => js(portable, "document.getElementById('posLabel').textContent === '2'"), 'portable next');
    await js(portable, "document.getElementById('prevBtn').click()"); await delay(1200);
    report.cases.push('Portable file playback: both placements, inherited background, navigation, zero network');
    assert.deepEqual(errors, []); assert.deepEqual(network, []);
    fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify({ ...report, errors, network }, null, 2));
    console.log('REVEAL_BROWSER_OK ' + fixture + '\n' + JSON.stringify(report.cases)); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
