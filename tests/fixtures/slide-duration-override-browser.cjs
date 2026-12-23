// Isolated real editor, desktop player and portable-file regression. No network.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_DURATION_FIXTURE;
if (!fixture || !path.isAbsolute(fixture) || fs.existsSync(fixture)) throw Error('Expected a new absolute fixture directory');
fs.mkdirSync(fixture, { recursive: true });
for (const name of ['userData', 'documents', 'downloads']) {
    const dir = path.join(fixture, name); fs.mkdirSync(dir); app.setPath(name, dir);
}
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.getAppPath = () => root;
app.getVersion = () => require('../../package.json').version;
Object.defineProperty(app, 'isPackaged', { value: true });
const storage = require('../../desktop/services/storage-location-service.cjs');
const storageRoot = path.join(fixture, 'workspaces');
storage.resolvePortableStorageRoot = storage.resolvePackagedStorageRoot = () => storageRoot;
const errors = [], network = [], results = [];
dialog.showErrorBox = (title, message) => errors.push(title + ': ' + message);
app.on('browser-window-created', (_, win) => win.on('show', () => win.hide()));
app.on('web-contents-created', (_, contents) => {
    contents.setBackgroundThrottling(false);
    contents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
});
app.whenReady().then(() => session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*'] }, (details, callback) => { network.push(details.url); callback({ cancel: true }); }
));
const js = (win, code) => win.webContents.executeJavaScript(code, true);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) { if (await check()) return; await sleep(25); }
    throw Error('Timed out: ' + label + '\n' + errors.join('\n'));
}
function wav(seconds) {
    const data = Buffer.alloc(44 + 8000 * 2 * seconds);
    data.write('RIFF'); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8);
    data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
    data.writeUInt32LE(8000, 24); data.writeUInt32LE(16000, 28); data.writeUInt16LE(2, 32);
    data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(data.length - 44, 40);
    return data;
}
async function verifyPlayback(run, mode) {
    await until(() => run("document.getElementById('maxLabel')?.textContent === '6' && !document.getElementById('startBtn').disabled"), mode + ' ready');
    await run(`(() => {
        window.durationEvents = [];
        const position = () => document.getElementById('posLabel').textContent;
        const record = type => durationEvents.push({ type, slide: position(), at: performance.now(), audio: document.getElementById('speech').currentTime });
        for (const type of ['playing', 'ended']) document.getElementById('speech').addEventListener(type, () => record(type));
        new MutationObserver(() => record('slide')).observe(document.getElementById('posLabel'), { childList: true, characterData: true, subtree: true });
        document.getElementById('startBtn').click();
    })()`);
    await until(() => run("document.getElementById('speech').currentTime > .1"), mode + ' speech');
    await run("document.getElementById('playPauseBtn').click()");
    await sleep(1300);
    assert.equal(await run("document.getElementById('posLabel').textContent"), '1', mode + ' pause cancels override');
    await run("document.getElementById('playPauseBtn').click()");
    await until(() => run("document.getElementById('posLabel').textContent === '2'"), mode + ' shorter override');
    assert.equal(await run("durationEvents.some(e => e.type === 'ended' && e.slide === '1')"), false, mode + ' long speech is cut by override');
    await until(() => run("durationEvents.some(e => e.type === 'ended' && e.slide === '2')"), mode + ' short speech ends');
    await sleep(1000); // Past Auto's 0.8s padding, still before the 3s override.
    assert.equal(await run("document.getElementById('posLabel').textContent"), '2', mode + ' longer override holds after speech');
    await until(() => run("document.getElementById('posLabel').textContent === '3'"), mode + ' longer override');
    await until(() => run("document.getElementById('posLabel').textContent === '4'"), mode + ' Auto');
    await until(() => run("document.getElementById('posLabel').textContent === '5'"), mode + ' After speech');
    await until(() => run("document.getElementById('posLabel').textContent === '6'"), mode + ' no speech');
    const events = await run('durationEvents');
    const started = slide => events.filter(e => e.type === 'playing' && e.slide === slide).at(-1).at;
    const entered = slide => events.find(e => e.type === 'slide' && e.slide === slide).at;
    const ended = events.find(e => e.type === 'ended' && e.slide === '4').at;
    const timings = [entered('2') - started('1'), entered('3') - started('2'), entered('4') - started('3'),
        entered('5') - ended, entered('6') - entered('5')];
    for (const [index, expected] of [1000, 3000, 1800, 1600, 1200].entries()) {
        assert.ok(Math.abs(timings[index] - expected) < 650, mode + ' timing ' + JSON.stringify(timings));
    }
    assert.ok(events.some(e => e.type === 'ended' && e.slide === '3'), mode + ' Auto waits for speech');
    await run("document.getElementById('prevBtn').click()");
    await until(() => run("document.getElementById('posLabel').textContent === '5'"), mode + ' previous');
    assert.equal(await run("document.getElementById('speech').paused"), true);
    results.push({ mode, durationsMs: timings, pause: 'passed', auto: 'passed', navigation: 'passed' });
}
require('../../desktop/main.cjs');
app.whenReady().then(async () => {
    setTimeout(() => { console.error('DURATION_TIMEOUT'); app.exit(2); }, 100000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Duration Test')");
    const dir = path.join(storageRoot, 'Duration Test', 'timing');
    fs.mkdirSync(path.join(dir, 'speech'), { recursive: true }); fs.mkdirSync(path.join(dir, 'img'));
    fs.mkdirSync(path.join(dir, 'audio'));
    fs.writeFileSync(path.join(dir, 'audio/music.wav'), wav(4));
    fs.writeFileSync(path.join(dir, 'speech/long.wav'), wav(4)); fs.writeFileSync(path.join(dir, 'speech/short.wav'), wav(1));
    fs.writeFileSync(path.join(dir, 'img/cover.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'));
    const flow = { schemaVersion: 2, title: 'Duration override verification', openingImage: 'cover.png', slides: [
        { text: 'Shorter than speech', audioLayers: [{ src: 'speech/long.wav' }] },
        { text: 'Longer than speech', audioLayers: [{ src: 'speech/short.wav' }] },
        { text: 'Auto', audioLayers: [{ src: 'speech/short.wav' }] },
        { text: 'After speech', audioLayers: [{ src: 'speech/long.wav' }] },
        { text: 'Music only', audioLayers: [{ src: '' }, { src: 'audio/music.wav' }] },
        { text: 'Finished', seconds: 60, audioLayers: [] }
    ].map(slide => ({ transition: 'none', background: { src: 'cover.png' }, ...slide })) };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    async function openEditor() {
        await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'timing')`);
        await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
        await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'editor loaded');
    }
    await openEditor();
    await js(editor, `window.setTiming = (mode, value) => {
        const control = document.getElementById('editDurationMode');
        control.value = mode; control.dispatchEvent(new Event('change'));
        if (value != null) {
            const input = document.getElementById('editDuration');
            input.value = value; input.dispatchEvent(new Event('input'));
        }
    }; void 0;`);
    const total = value => until(() => js(editor, `els.durationTotal.textContent === '${value} s'`), 'total ' + value);
    await total(4.8);
    await js(editor, "setTiming('fixed', 1)");
    assert.equal(await js(editor, "els.durationHint.classList.contains('warning')"), true);
    await js(editor, "selectSlide(1); setTiming('fixed', 3); selectSlide(2); setTiming('after', 0)");
    await total(1);
    await js(editor, "setTiming('auto')");
    await total(1.8);
    await js(editor, "selectSlide(3); setTiming('after', 1.6)");
    await total(5.6);
    await js(editor, "setAudioLayerValue(0, {src: null})"); await total(1.6);
    await js(editor, "setAudioLayerValue(0, {src: 'speech/short.wav'})"); await total(2.6);
    await js(editor, "selectSlide(4)"); await total(5);
    await js(editor, "setTiming('after', 1.2)"); await total(1.2);
    await js(editor, 'saveProject()');
    await until(() => {
        const saved = JSON.parse(fs.readFileSync(path.join(dir, 'flow.json'), 'utf8'));
        return saved.slides[0].seconds === 1 && saved.slides[1].seconds === 3 && !('seconds' in saved.slides[2])
            && !('afterSpeechSeconds' in saved.slides[2]) && saved.slides[3].afterSpeechSeconds === 1.6
            && !('seconds' in saved.slides[3]) && saved.slides[4].afterSpeechSeconds === 1.2;
    }, 'duration controls saved');
    editor.destroy(); await openEditor();
    for (const [index, mode, value] of [[0, 'fixed', '1'], [1, 'fixed', '3'], [2, 'auto', ''], [3, 'after', '1.6'], [4, 'after', '1.2'], [5, 'fixed', '60']]) {
        assert.deepEqual(await js(editor, `selectSlide(${index}); [els.durationMode.value, els.duration.value]`), [mode, value], 'saved timing reload');
    }
    await js(editor, "selectSlide(3)"); await total(2.6);
    assert.equal(await js(editor, "els.durationSpeech.textContent"), '1 s');
    const rect = await js(editor, `(() => {
        const panel = els.durationMode.closest('.slide-timing');
        panel.scrollIntoView({block:'center',behavior:'instant'});
        const {x,y,width,height} = panel.getBoundingClientRect();
        return { x:Math.floor(x), y:Math.floor(y), width:Math.ceil(width), height:Math.ceil(height) };
    })()`);
    await editor.webContents.capturePage();
    await sleep(300);
    const capture = await editor.webContents.capturePage(rect);
    fs.writeFileSync(path.join(fixture, 'timing.png'), capture.resize({ width: 720 }).toPNG());
    await js(editor, 'openPlaybackModal({ startSlide: 0, autoPlay: 0 })');
    const preview = code => js(editor, `document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
    await verifyPlayback(preview, 'editor preview'); await js(editor, 'closePlaybackModal()');
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'timing')`);
    let full;
    await until(() => full = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/player/local-player.html')), 'full player');
    await verifyPlayback(code => js(full, code), 'desktop player'); full.destroy();
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'flow.json'), 'utf8'));
    fs.writeFileSync(path.join(dir, 'player.html'), buildPortablePlayerHtml(root, saved));
    const portable = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    await portable.loadFile(path.join(dir, 'player.html'));
    await verifyPlayback(code => js(portable, code), 'portable file');
    assert.deepEqual(errors, []); assert.deepEqual(network, []);
    fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify({ results, errors, network }, null, 2));
    console.log('SLIDE_DURATION_BROWSER_OK ' + fixture + '\n' + JSON.stringify(results)); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, results, errors, network }, null, 2)); app.exit(1);
});
