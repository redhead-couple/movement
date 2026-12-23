// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_ADDING_ITEMS_BROWSER=1 node --test tests/adding-items-into-area-browser.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_ADDING_ITEMS_FIXTURE;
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
const errors = [], network = [], report = { cases: [], screenshots: [] };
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
    setTimeout(() => { console.error('ADDING_ITEMS_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Throw Effect Test')");
    const dir = path.join(storageRoot, 'Throw Effect Test', 'throws'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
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
    const definition = { enabled: true, name: 'Adding items into area', engine: 'adding-items-into-area', config: {
        opacity: .83, startDelay: .2, duration: .15, speed: 10, easing: 'elastic', size: 9, count: 12, arc: 45, gap: 0, layout: 'random',
        position: { x: .62, y: .6 }, area: { width: .52, height: .55 }, origin: { x: .08, y: .2 },
        origins: [{ x: .15, y: .85 }, { x: .94, y: .12 }], initialState: 'hidden', finalState: 'settled',
        imgSrc: '', imgSrc2: 'img/item.png'
    } };
    const flow = { schemaVersion: 2, title: 'Adding items verification', openingImage: 'large.png', defaultBeatSeconds: 60, slides: [
        { id: 'both', seconds: 60, text: 'Two simultaneous effect instances', transition: 'none',
            background: { src: 'large.png', effect: definition },
            foregroundLayers: [{ name: 'Thrown images', src: 'item.png', effect: definition }], audioLayers: [] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'throws')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectInHub('bg')");
    const makerPath = "document.getElementById('effects-iframe').contentDocument.getElementById('toolFrame').contentWindow";
    await until(() => js(editor, `!!document.getElementById('effects-iframe').contentDocument?.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'hub maker');
    const maker = code => js(editor, `${makerPath}.eval(${JSON.stringify(code)})`);
    await delay(600);
    assert.deepEqual(await maker('MakerAPI.getExportJSON().config'), definition.config, 'real Hub edit hydration preserves every value and media path');
    assert.equal(await maker("document.getElementById('useSlideImage').checked"), true);
    assert.equal(await maker("document.getElementById('cvs').width * document.getElementById('cvs').height <= 921600"), true);
    report.cases.push('Effects Hub loads registered maker; full edit restoration including nested values and media');
    // Exercise non-default states and every creative control through the API and DOM.
    const varied = { ...definition.config, count: 28, startDelay: 1.1, duration: .75, speed: 20, gap: .25, opacity: .48, layout: 'grid',
        easing: 'smooth', arc: 0, size: 12.5, initialState: 'origins', finalState: 'hidden',
        origin: { x: .21, y: .83 }, origins: [{ x: .7, y: .1 }], position: { x: .6, y: .4 }, area: { width: .6, height: .4 }, imgSrc: 'img/large.png' };
    await maker(`MakerAPI.loadEditConfig(${JSON.stringify(varied)})`);
    assert.deepEqual(await maker('MakerAPI.getExportJSON().config'), varied);
    await maker(`MakerAPI.loadEditConfig(${JSON.stringify({ ...definition.config, imgSrc: 'img/large.png', preloadedData1: large, preloadedData2: item })}); document.getElementById('finalBtn').click()`);
    await delay(350);
    const makerPng = await maker("(() => { const c = document.getElementById('cvs'); c.width = c.width; document.getElementById('finalBtn').click(); return c.toDataURL('image/png'); })()");
    fs.writeFileSync(path.join(fixture, 'maker-final.png'), Buffer.from(makerPng.split(',')[1], 'base64')); report.screenshots.push('maker-final.png (rendered canvas)');
    // Count raw input rebuild work: the engine owns its atlas; a burst must create none.
    report.rapidInput = await maker(`(async () => {
        let made = 0; const original = document.createElement.bind(document);
        document.createElement = (...args) => { if (args[0] === 'canvas') made++; return original(...args); };
        try {
            const input = document.getElementById('count');
            for (let i = 0; i < 200; i++) { input.value = 1 + i % 96; input.dispatchEvent(new Event('input')); }
            await new Promise(r => setTimeout(r, 300));
            for (let i = 0; i < 40; i++) MakerAPI.run();
            return { made, count: MakerAPI.getExportJSON().config.count, hidden: document.hidden };
        } finally { document.createElement = original; }
    })()`);
    assert.equal(report.rapidInput.made, 0, 'rapid inputs and replay reuse surfaces'); assert.equal(report.rapidInput.hidden, false);
    // Offscreen Chromium paints continuously without opening a user-facing window.
    // Hidden native windows may throttle rAF even while document.hidden is false.
    const stressWindow = new BrowserWindow({ show: false, width: 1440, height: 1000,
        webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    let lastPaint = null;
    stressWindow.webContents.on('paint', (_, dirty, image) => { lastPaint = image; });
    await stressWindow.loadURL(await maker('location.href'));
    await until(() => js(stressWindow, '!!window.MakerAPI'), 'offscreen maker');
    await js(stressWindow, `MakerAPI.loadEditConfig(${JSON.stringify({ ...definition.config, preloadedData2: item })}); document.getElementById('finalBtn').click()`);
    await delay(1800);
    if (lastPaint) { fs.writeFileSync(path.join(fixture, 'maker-ui.png'), lastPaint.toPNG()); report.screenshots.push('maker-ui.png'); }
    // Actual rendering, large decoded image, two maximum instances, and repeated replay.
    report.stress = await js(stressWindow, `(async () => {
        const engine = await import(new URL('effects/adding-items-into-area-engine.js', document.baseURI));
        const image = new Image(); image.src = ${JSON.stringify(large)}; await image.decode();
        const preloadedImages = new Map([['large', image]]), canvases = [], controllers = [], created = [];
        const original = document.createElement.bind(document), draws = CanvasRenderingContext2D.prototype.drawImage;
        const clears = CanvasRenderingContext2D.prototype.clearRect;
        const framePaints = new Map(), frameCounts = new Map();
        let fullSourceDraws = 0, paintCalls = 0, maxDrawMs = 0;
        document.createElement = (...args) => { const c = original(...args); if (args[0] === 'canvas') created.push(c); return c; };
        CanvasRenderingContext2D.prototype.drawImage = function(...args) {
            const start = performance.now(); if (args[0] === image) fullSourceDraws++; paintCalls++;
            if (canvases.includes(this.canvas)) framePaints.set(this.canvas, (framePaints.get(this.canvas) || 0) + 1);
            const result = draws.apply(this, args); maxDrawMs = Math.max(maxDrawMs, performance.now() - start); return result;
        };
        CanvasRenderingContext2D.prototype.clearRect = function(...args) {
            if (canvases.includes(this.canvas)) { framePaints.set(this.canvas, 0); frameCounts.set(this.canvas, (frameCounts.get(this.canvas) || 0) + 1); }
            return clears.apply(this, args);
        };
        const heapBefore = performance.memory?.usedJSHeapSize || 0;
        try {
            for (let i = 0; i < 2; i++) {
                const c = document.createElement('canvas'); c.width = 1280; c.height = 720; canvases.push(c);
                controllers.push(engine.mount(c, c.getContext('2d'), { imgSrc: 'large', imgSrc2: 'large', preloadedImages,
                    count: 96, size: 30, arc: 100, speed: 20, duration: 1, startDelay: 0, gap: 0 }));
            }
            const fullSourceAfterLoad = fullSourceDraws;
            let pulses = 0; const heartbeat = setInterval(() => pulses++, 20);
            await new Promise(r => setTimeout(r, 5200));
            for (let i = 0; i < 60; i++) { controllers[i % 2].restart({ count: 96 }); await new Promise(r => setTimeout(r, 10)); }
            const deadline = performance.now() + 9000;
            while (performance.now() < deadline && canvases.some(c => framePaints.get(c) !== 97)) await new Promise(r => setTimeout(r, 50));
            clearInterval(heartbeat);
            const pixels = created.reduce((sum, c) => sum + c.width * c.height, 0);
            const result = { instances: 2, source: [image.naturalWidth, image.naturalHeight], pixels,
                maxOutputPixels: Math.max(...canvases.map(c => c.width * c.height)),
                fullSourceAfterLoad, fullSourceDraws, paintCalls, maxDrawMs, pulses,
                heapBefore, heapAfter: performance.memory?.usedJSHeapSize || 0,
                finalDrawCounts: canvases.map(c => framePaints.get(c)), frameCounts: canvases.map(c => frameCounts.get(c)) };
            controllers.forEach(stop => { stop(); stop(); });
            result.releasedPixels = created.filter(c => !canvases.includes(c)).reduce((sum, c) => sum + c.width * c.height, 0);
            return result;
        } finally {
            controllers.forEach(stop => stop()); document.createElement = original;
            CanvasRenderingContext2D.prototype.drawImage = draws;
            CanvasRenderingContext2D.prototype.clearRect = clears;
        }
    })()`);
    assert.equal(report.stress.fullSourceDraws, report.stress.fullSourceAfterLoad);
    assert.ok(report.stress.maxOutputPixels <= 921600); assert.ok(report.stress.pixels <= 2 * 1941504 + 2);
    assert.ok(report.stress.pulses > 50); assert.ok(report.stress.paintCalls > 100); assert.ok(report.stress.releasedPixels < 10);
    assert.deepEqual(report.stress.finalDrawCounts, [97, 97], 'all 96 items and the cached background reach the final frame');
    assert.ok(report.stress.frameCounts.every(n => n > 120), 'the offscreen renderer must exercise sustained animation, not just static snapshots');
    stressWindow.destroy();
    await maker(`MakerAPI.loadEditConfig(${JSON.stringify(definition.config)})`);
    await js(editor, "document.getElementById('effects-iframe').contentDocument.getElementById('globalApplyBtn').click()");
    await delay(200);
    assert.deepEqual((await js(editor, 'generateFinalJSON()')).slides[0].background.effect.config, definition.config);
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
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'throws')`);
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
    console.log('ADDING_ITEMS_BROWSER_OK ' + fixture + '\n' + JSON.stringify(report.stress)); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
