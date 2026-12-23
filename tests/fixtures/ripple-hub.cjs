const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, dialog } = require('electron');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_RIPPLE_FIXTURE;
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
    const workspace = await js(library, "movementDesktop.createWorkspace('Ripple Test')");
    const dir = path.join(storageRoot, 'Ripple Test', 'ripple'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
    for (const [name, w, h, color] of [['background', 1600, 1000, '#395e49'], ['item', 500, 800, '#fbbf24']]) {
        const data = await js(library, `(() => { const c = document.createElement('canvas'); c.width=${w}; c.height=${h}; const g=c.getContext('2d'); g.fillStyle='${color}'; g.fillRect(0,0,c.width,c.height); g.fillStyle='#fff'; g.fillRect(50,50,100,100); return c.toDataURL(); })()`);
        fs.writeFileSync(path.join(dir, 'img', name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
    }
    const flow = { schemaVersion: 2, title: 'Ripple test', defaultBeatSeconds: 60, slides: [
        { id: 'one', seconds: 7, transition: 'none', background: { src: 'background.png' }, foregroundLayers: [
            { name: 'Image', src: 'item.png' }
        ], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'ripple')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded');
    editor.setSize(1600, 1000);
    const makerPath = "document.getElementById('effects-iframe').contentDocument.getElementById('toolFrame').contentWindow";
    const maker = code => js(editor, `${makerPath}.eval(${JSON.stringify(code)})`);
    const hub="document.getElementById('effects-iframe').contentDocument";
    await js(editor,"selectSlide(0);openEffectsHub('fg:0')");
    await until(()=>js(editor,`[...${hub}.querySelectorAll('.effect-btn')].some(b=>b.textContent.toLowerCase()==='ripple')`),'Ripple menu');
    await js(editor,`[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent.toLowerCase()==='ripple').click()`);
    const loaded=()=>until(async()=>await js(editor,`!!${hub}?.getElementById('toolFrame')?.contentWindow?.MakerAPI`)
        && await maker("!document.getElementById('surface').hidden && window.imgName==='item.png'"),'project image');
    await loaded();
    const config=()=>maker('MakerAPI.getExportJSON().config');
    assert.equal((await config()).duration,9);
    await maker(`MakerAPI.loadEditConfig({...MakerAPI.getExportJSON().config,preset:'pond',shape:'perspective',
        horizon:.36,seamless:true,softness:20,variation:65,bob:75,sound:'water',volume:34,
        path:[[.18,.7],[.46,.8],[.91,.72]],floating:[{erase:false,width:.08,points:[[.2,.6],[.3,.53]]}],
        points:[{x:.3,y:.25,size:.8,at:1},{x:.7,y:.5,size:1,at:2.5}],
        strokes:[{width:.1,erase:false,points:[[.1,.5],[.9,.7]]}]})`);
    const saved=await config();
    assert.equal(saved.imgSrc,'img/item.png');
    assert.equal(saved.path.length,3);assert.equal(saved.floating.length,1);assert.equal(saved.sound,'water');
    assert.equal(saved.points.length,2);assert.equal(saved.strokes.length,1);
    await js(editor,`${hub}.getElementById('globalApplyBtn').click()`);
    await until(()=>js(editor,"generateFinalJSON().slides[0].foregroundLayers[0].effect?.engine==='ripple'"),'applied');
    assert.deepEqual(await js(editor,"generateFinalJSON().slides[0].foregroundLayers[0].effect.config"),saved);
    await js(editor,"openEffectInHub('fg:0')");
    await loaded();
    assert.deepEqual(await config(),saved);
    assert.equal(await maker("document.getElementById('preset').value"),'pond');
    await js(editor,'closeEffectsHub(true)');
    assert.deepEqual(errors, []);
    console.log('RIPPLE_HUB_OK ' + fixture); app.exit(0);
}).catch(async error => {
    console.error(error.stack, errors);
    for (const win of BrowserWindow.getAllWindows()) {
        console.error(await js(win, `JSON.stringify({url:location.href,frames:[...document.querySelectorAll('iframe')].map(f=>({src:f.src}))})`).catch(() => 'Unavailable'));
    }
    app.exit(1);
});
