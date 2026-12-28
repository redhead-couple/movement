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
    fs.mkdirSync(path.join(dir,'speech'));
    fs.writeFileSync(path.join(dir,'speech','cursor.wav'),require('./cursor-speech.cjs')());
    const flow = { schemaVersion: 2, title: 'Cursor test', defaultBeatSeconds: 60, slides: [
        { id: 'one', seconds: 30, transition: 'none', background: { src: 'background.png' }, foregroundLayers: [
            { name: 'Image', src: 'item.png' },
            { name: 'Placed', src: 'item.png', effect: { engine:'transform', config:{imgSrc:'img/item.png',width:20,height:20,x:25,y:25} } },
            { name: 'Delayed', src: 'item.png', effect: { engine:'appear', config:{imgSrc:'img/item.png',delay:1,duration:.3,size:30} } },
            { kind:'text', text:'Click here', layout:{x:30,y:70,width:35}, timing:{startDelay:1,duration:3} },
            { name: 'Plain', src: 'item.png' }
        ], audioLayers: [] },
        { id: 'two', seconds: 10, transition: 'none', background: { src:'background.png',
            effect:{engine:'cursor-move-and-click',config:{imgSrc:'img/background.png',duration:10,startDelay:4,
                alwaysOnTop:true,actions:[{type:'click',x:.5,y:.25}]}} },
            foregroundLayers:[{src:'item.png'}],audioLayers:[{src:'speech/cursor.wav',volume:.6}] }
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
    const click=id=>maker("document.getElementById('"+id+"').click()");
    const seek=seconds=>maker("(()=>{const el=document.getElementById('scrub');el.value="+seconds+";el.dispatchEvent(new Event('input'));})()");
    const visible=()=>maker("document.querySelector('.movement-foreground-text').style.visibility");
    const placed=()=>maker(`document.querySelector(\'[data-preview-layer="1"] canvas\')?.width`);
    assert.equal((await config()).alwaysOnTop,true);
    assert.ok(await maker("document.getElementById('withSpeech').disabled && document.getElementById('speechWave').hidden"));
    assert.equal(await maker("document.querySelectorAll('[data-preview-layer]').length"),5);
    assert.equal(await maker("document.querySelector('[data-preview-layer=\"0\"]')===null"),true);
    assert.equal(await maker("document.querySelector('.movement-foreground-text').style.left"),'30%');
    await until(()=>maker("document.querySelectorAll('[data-preview-layer] canvas').length===2"),'reference engines');
    assert.equal(await placed(),1920);
    assert.ok(await maker(`['alwaysOnTop','showLayers'].every(id=>{
        const r=document.getElementById(id).getBoundingClientRect();
        return r.width>0 && r.left>=0 && r.right<=innerWidth && r.bottom<=document.getElementById('stage').getBoundingClientRect().top;
    })`));
    await click('showLayers');
    assert.equal(await maker("document.querySelectorAll('[data-preview-layer]:not([hidden])').length"),0);
    await click('showLayers');
    assert.equal(await visible(),'visible');
    assert.equal('showLayers' in await config(),false);
    await click('alwaysOnTop');
    assert.ok(await maker("Number(document.getElementById('cvs').style.zIndex)<Number(document.querySelector('.movement-foreground-text').parentNode.style.zIndex)"));
    await click('undo');
    assert.ok(await maker("Number(document.getElementById('cvs').style.zIndex)>Number(document.querySelector('.movement-foreground-text').parentNode.style.zIndex)"));
    const changeTime=(id,seconds)=>maker(`(()=>{const el=document.getElementById('${id}');el.value=${seconds};el.dispatchEvent(new Event('change'));})()`);
    const max=id=>maker("Number(document.getElementById('"+id+"').max)");
    assert.equal((await config()).duration,30);assert.equal((await config()).startDelay,0);
    assert.equal(await max('startDelay'),30);
    await changeTime('startDelay',20);assert.equal((await config()).duration,10);
    assert.equal(await max('duration'),10);
    await changeTime('startDelay',29.9);assert.equal((await config()).duration,.1);
    await changeTime('startDelay',55);assert.equal((await config()).duration,0);
    assert.equal((await config()).startDelay,30);
    await changeTime('startDelay',10);assert.equal((await config()).duration,20);
    await changeTime('duration',50);assert.equal((await config()).duration,20);
    await maker("document.getElementById('undo').click()");
    assert.equal((await config()).startDelay,30);
    await maker("document.getElementById('redo').click()");
    assert.equal((await config()).duration,20);
    await maker("MakerAPI.loadEditConfig({startDelay:2,duration:35,actions:[{type:'click',x:.2,y:.4}]})");
    assert.equal((await config()).duration,35);
    assert.ok(!('cursorFit' in await config()));
    assert.equal('alwaysOnTop' in await config(),false);
    await seek(.4);assert.equal(await visible(),'hidden');
    await seek(2);assert.equal(await visible(),'visible');
    await seek(.85);assert.equal(await visible(),'hidden');
    await click('runBtn');await until(async()=>await visible()==='visible','live text timing');
    await click('runBtn');
    const paused=await maker("document.getElementById('scrub').value");
    await delay(120);assert.equal(await maker("document.getElementById('scrub').value"),paused);
    await click('alwaysOnTop');
    await changeTime('startDelay',20);assert.equal((await config()).duration,10);
    await maker(`MakerAPI.loadEditConfig({...MakerAPI.getExportJSON().config,cursor:'laser',pauseBefore:2,pauseAfter:.8,
        entrance:'pop',exit:'instant',actions:[
        {x:.3,y:.25,type:'hover',curve:{x:.4,y:.4}},{type:'right',x:.7,y:.5,travel:.8,hold:.3}]})`);
    await changeTime('clickAt',23);
    await click('end');
    await changeTime('clickAt',27.5);
    assert.equal(await maker("document.getElementById('travel').value"),'3.5');
    const saved=await config();
    assert.deepEqual(saved.actions.map(a=>a.clickAt),[23,27.5]);
    const currentView=()=>maker("document.querySelector('[data-view-zoom][aria-pressed=true]').dataset.viewZoom");
    assert.equal(await currentView(),'1');
    await maker(`document.querySelector('[data-view-zoom="8"]').click()`);
    assert.equal(await currentView(),'8');
    assert.ok(await maker(`(()=>{
        const r=document.getElementById('surface').getBoundingClientRect();
        const img=document.querySelector('[data-preview-layer="1"] canvas').getBoundingClientRect();
        const stage=document.getElementById('stage').getBoundingClientRect();
        return r.width>stage.width*4 && img.width===r.width && img.x===r.x && img.y===r.y;
    })()`));
    assert.deepEqual(await config(),saved);
    assert.equal(saved.imgSrc,'img/item.png');
    assert.equal(saved.pauseBefore,2);assert.equal(saved.entrance,'pop');
    await js(editor,`${hub}.getElementById('globalApplyBtn').click()`);
    await until(()=>js(editor,"generateFinalJSON().slides[0].foregroundLayers[0].effect?.engine==='cursor-move-and-click'"),'applied');
    assert.deepEqual(await js(editor,"generateFinalJSON().slides[0].foregroundLayers[0].effect.config"),saved);
    await js(editor,"openEffectInHub('fg:0')");
    await loaded();
    assert.deepEqual(await config(),saved);
    assert.equal(await currentView(),'1');
    assert.equal(await max('startDelay'),30);assert.equal(saved.startDelay,20);assert.equal(saved.duration,10);
    await changeTime('startDelay',12.5);
    assert.equal((await config()).duration,17.5);
    assert.deepEqual((await config()).actions.map(a=>a.clickAt),[23,27.5]);
    assert.equal(await maker("document.getElementById('cursor').value"),'laser');
    await js(editor,'closeEffectsHub(true)');
    await js(editor,"selectSlide(1);openEffectInHub('bg')");
    await until(async()=>await js(editor,`!!${hub}?.getElementById('toolFrame')?.contentWindow?.MakerAPI`)
        &&await maker("window.imgName==='background.png'&&MakerAPI.getExportJSON().config.startDelay===4"),'background cursor');
    assert.equal(await maker("document.querySelectorAll('[data-preview-layer]').length"),2);
    await until(()=>maker("document.getElementById('speech').duration===6 && !document.getElementById('speechWave').hidden"),'project speech');
    assert.ok(await maker("document.getElementById('withSpeech').checked && document.getElementById('speech').volume===.6"));
    const beforeSpeech=await config();
    await seek(4.5);await click('runBtn');
    await until(()=>maker("document.getElementById('speech').currentTime>4.6"),'local playback');
    await click('markTime');
    const markedAt=(await config()).actions[0].clickAt;
    assert.ok(markedAt>4.6&&markedAt<6);
    assert.ok(await maker("document.getElementById('speech').paused"));
    await click('undo');assert.deepEqual(await config(),beforeSpeech);
    assert.equal((await config()).alwaysOnTop,true);
    await click('alwaysOnTop');
    assert.equal('alwaysOnTop' in await config(),false);
    assert.ok(await maker(`+document.getElementById('cvs').style.zIndex<+document.querySelector('[data-preview-layer="0"]').style.zIndex`));
    await js(editor,"closeEffectsHub(true);selectSlide(0)");
    await js(editor,"openPlaybackModal({startSlide:0,autoPlay:0})");
    const player=code=>js(editor,`document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
    await until(()=>player("document.getElementById('posLabel')?.textContent==='1' && !document.getElementById('startBtn').disabled"),'player');
    await player("document.getElementById('playPauseBtn').click()");
    await until(()=>player("[...document.querySelectorAll('canvas.layer-fg')].some(c=>c.style.zIndex==='3'&&c.style.pointerEvents==='none')"),'raised foreground');
    await player("document.getElementById('nextBtn').click()");
    await until(()=>player(`[...document.querySelectorAll('canvas.layer-bg')].some(c=>c.style.zIndex==='3'
        && c.style.pointerEvents==='none' && c.parentNode.querySelector('img.layer-bg')?.naturalWidth===1600
        && c.parentNode.querySelector('img.layer-fg')?.naturalWidth===500)`),'background under the image and pointer above');
    assert.deepEqual(errors, []);
    console.log('CURSOR_HUB_OK ' + fixture); app.exit(0);
}).catch(async error => {
    console.error(error.stack, errors);
    for (const win of BrowserWindow.getAllWindows()) {
        console.error(await js(win, `JSON.stringify({url:location.href,frames:[...document.querySelectorAll('iframe')].map(f=>({src:f.src}))})`).catch(() => 'Unavailable'));
    }
    app.exit(1);
});
