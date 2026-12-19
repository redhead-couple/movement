const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, dialog } = require('electron');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_CURSOR_FIXTURE;
if (!fixture || !path.isAbsolute(fixture) || fs.existsSync(fixture)) throw Error('Expected a new fixture directory');
fs.mkdirSync(fixture, { recursive: true });
for (const name of ['userData', 'documents', 'downloads']) { const dir = path.join(fixture, name); fs.mkdirSync(dir); app.setPath(name, dir); }
app.disableHardwareAcceleration();
app.getAppPath = () => root;
app.getVersion = () => require('../../package.json').version;
Object.defineProperty(app, 'isPackaged', { value: true });
const storage = require('../../desktop/services/storage-location-service.cjs');
const storageRoot = path.join(fixture, 'workspaces');
storage.resolvePortableStorageRoot = storage.resolvePackagedStorageRoot = () => storageRoot;
const errors = [];
dialog.showErrorBox = (title, message) => errors.push(title + ': ' + message);
app.on('browser-window-created', (_, win) => { win.on('show', () => win.hide()); });
app.on('web-contents-created', (_, contents) => {
    contents.setBackgroundThrottling(false);
    contents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
});
const js = (win, code) => win.webContents.executeJavaScript(code, true);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
    for (let i = 0; i < 300; i++) { if (await check()) return; await delay(30); }
    throw Error('Timeout: ' + label + '\n' + errors.join('\n'));
}
require('../../desktop/main.cjs');
app.whenReady().then(async () => {
    setTimeout(() => app.exit(2), 110000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Cursor Test')");
    const dir = path.join(storageRoot, 'Cursor Test', 'cursor'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
    for (const [name, w, h, color] of [['background', 1600, 1000, '#395e49'], ['item', 500, 800, '#fbbf24']]) {
        const data = await js(library, `(() => { const c = document.createElement('canvas'); c.width=${w}; c.height=${h}; const g=c.getContext('2d'); g.fillStyle='${color}'; g.fillRect(0,0,c.width,c.height); g.fillStyle='#fff'; g.fillRect(50,50,100,100); return c.toDataURL(); })()`);
        fs.writeFileSync(path.join(dir, 'img', name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
    }
    const flow = { schemaVersion: 2, title: 'Cursor test', defaultBeatSeconds: 60, slides: [
        { id: 'one', seconds: 7, transition: 'none', background: { src: 'background.png' }, foregroundLayers: [
            { name: 'Image', src: 'item.png' }
        ], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'cursor')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded');
    editor.setSize(1600, 1000);
    const makerPath = "document.getElementById('effects-iframe').contentDocument.getElementById('toolFrame').contentWindow";
    const maker = code => js(editor, `${makerPath}.eval(${JSON.stringify(code)})`);
    const hub="document.getElementById('effects-iframe').contentDocument";
    await js(editor,"selectSlide(0);openEffectsHub('fg:0')");
    await until(()=>js(editor,`[...${hub}.querySelectorAll('.effect-btn')].some(b=>b.textContent==='Cursor & Actions')`),'Cursor & Actions menu');
    await js(editor,`[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Cursor & Actions').click()`);
    const loaded=()=>until(async()=>await js(editor,`!!${hub}?.getElementById('toolFrame')?.contentWindow?.MakerAPI`)
        && await maker("!document.getElementById('surface').hidden && window.imgName==='item.png'"),'project image');
    await loaded();
    const config=()=>maker('MakerAPI.getExportJSON().config');
    assert.equal((await config()).duration,9);
    await maker(`MakerAPI.loadEditConfig({...MakerAPI.getExportJSON().config,cursor:'laser',pauseBefore:2,pauseAfter:.8,
        entrance:'pop',exit:'instant',actions:[
        {x:.3,y:.25,type:'hover',curve:{x:.4,y:.4}},{type:'right',x:.7,y:.5,travel:.8,hold:.3}]})`);
    const saved=await config();
    assert.equal(saved.imgSrc,'img/item.png');
    assert.equal(saved.pauseBefore,2);assert.equal(saved.entrance,'pop');
    await js(editor,`${hub}.getElementById('globalApplyBtn').click()`);
    await until(()=>js(editor,"generateFinalJSON().slides[0].foregroundLayers[0].effect?.engine==='cursor-move-and-click'"),'applied');
    assert.deepEqual(await js(editor,"generateFinalJSON().slides[0].foregroundLayers[0].effect.config"),saved);
    await js(editor,"openEffectInHub('fg:0')");
    await loaded();
    assert.deepEqual(await config(),saved);
    assert.equal(await maker("document.getElementById('cursor').value"),'laser');
    await js(editor,'closeEffectsHub(true)');
    assert.deepEqual(errors, []);
    console.log('CURSOR_HUB_OK ' + fixture); app.exit(0);
}).catch(async error => {
    console.error(error.stack, errors);
    for (const win of BrowserWindow.getAllWindows()) {
        console.error(await js(win, `JSON.stringify({url:location.href,frames:[...document.querySelectorAll('iframe')].map(f=>({src:f.src}))})`).catch(() => 'Unavailable'));
    }
    app.exit(1);
});
