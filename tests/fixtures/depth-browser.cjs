// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_DEPTH_BROWSER=1 node --test tests/depth-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_DEPTH_FIXTURE;
if (!fixture || !path.isAbsolute(fixture) || fs.existsSync(fixture)) throw Error('Expected a new absolute fixture directory');
fs.mkdirSync(fixture, { recursive: true });
for (const name of ['userData', 'documents', 'downloads']) { const dir = path.join(fixture, name); fs.mkdirSync(dir); app.setPath(name, dir); }
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('mute-audio');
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
    contents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); if(/Depth/.test(event.message))console.log(event.message); });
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
    setTimeout(() => { console.error('DEPTH_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Depth Test')");
    const dir = path.join(storageRoot, 'Depth Test', 'depth'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
    // A genuinely large raster image exercises decode and downsampling in Chromium.
    const large = await js(library, `(() => {
        const c = document.createElement('canvas'); c.width = 8000; c.height = 6000;
        const g = c.getContext('2d'); g.fillStyle = '#1955bc'; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#dc2626'; g.fillRect(0,0,4000,6000);g.fillRect(6800,450,800,700);
        const result = c.toDataURL('image/png'); c.width = c.height = 1; return result;
    })()`);
    fs.writeFileSync(path.join(dir, 'img/large.png'), Buffer.from(large.split(',')[1], 'base64'));
    const item = await js(library, `(() => {
        const c = document.createElement('canvas'); c.width = c.height = 256;
        const g = c.getContext('2d'); g.fillStyle = '#ffb454'; g.beginPath(); g.arc(128,128,110,0,Math.PI*2); g.fill();
        g.fillStyle = '#fff0d4'; g.fillRect(70,70,30,30); return c.toDataURL();
    })()`);
    fs.writeFileSync(path.join(dir, 'img/item.png'), Buffer.from(item.split(',')[1], 'base64'));
    const flow = { schemaVersion: 2, title: 'Depth', openingImage: 'large.png', defaultBeatSeconds: 8, slides: [
        { id: 'both', seconds: 8, text: 'Two instances', transition: 'none', background: { src: 'large.png' },
            foregroundLayers: [{ name: 'Closing', src: 'item.png', effect: { enabled:true, engine:'depth',
                config:{layer:'near',duration:4,imgSrc:'img/item.png' } } },
                { name:'Plain',src:'item.png' },{ name:'Linked',src:'item.png',link:{type:'slide',slideId:'plain'} }], audioLayers: [] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'depth')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Depth & Parallax')`;
    await until(() => js(editor, '!!'+button), 'Hub effect');
    await js(editor, button+'.click()');
    const makerPath = "document.getElementById('effects-iframe').contentDocument.getElementById('toolFrame').contentWindow";
    await until(() => js(editor, `!!document.getElementById('effects-iframe').contentDocument?.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'hub maker');
    const maker = code => js(editor, `${makerPath}.eval(${JSON.stringify(code)})`);
    await delay(600);
    const config = () => maker("MakerAPI.getExportJSON().config");
    const click = id => maker("document.getElementById('"+id+"').click()");
    const set = (id,v,event='input')=>maker(`(() => {
        const el=document.getElementById('${id}');el.value=${JSON.stringify(v)};el.dispatchEvent(new Event('${event}'));
    })()`);
    await until(()=>maker("cvs.width>660 && !!window.name1 && !runBtn.disabled"),'image ready');
    assert.equal((await config()).imgSrc,'img/large.png');
    await maker("MakerAPI.whenMatched()");
    assert.equal((await config()).duration,8);
    assert.equal((await config()).estimate,'local',JSON.stringify(errors));
    assert.ok((await config()).depthMap.length>40);
    assert.ok(await maker("cvs.width*cvs.height<=384000"));
    for(const key of ['drift','push','pull','float','fly']){
        await maker("document.querySelector('[data-preset="+key+"]').click()");
        assert.equal((await config()).preset,key);
    }
    assert.equal((await config()).syncLayers,true);
    await until(()=>maker('fronts.children.length===1&&fronts.firstChild.naturalWidth>0'),'plain foreground in preview');
    await click('cinematic');
    for(const key of ['portrait','landscape','dreamy','dramatic','discovery']){
        await maker("document.querySelector('[data-preset="+key+"]').click()");
        assert.equal((await config()).preset,key);
    }
    await set('path','orbit','change');await click('horizonLock');
    await click('end');
    assert.match(await maker("fronts.firstChild.style.transform"),/translate/);
    await click('syncLayers');assert.equal(await maker("fronts.firstChild.style.transform"),'');
    await click('syncLayers');
    const before=await config();
    await maker("document.getElementById('compare').dispatchEvent(new KeyboardEvent('keydown',{key:' '}))");
    assert.ok(await maker("stage.classList.contains('comparing')&&getComputedStyle(cvs).visibility==='hidden'"));
    await maker("document.getElementById('compare').dispatchEvent(new KeyboardEvent('keyup',{key:' '}))");
    assert.ok(await maker("!stage.classList.contains('comparing')&&getComputedStyle(cvs).visibility==='visible'"));
    assert.deepEqual(await config(),before);
    await set('duration',4,'change');
    await maker(`(()=>{
        const $=id=>document.getElementById(id);
        const pt=(x,y)=>{const r=guide.getBoundingClientRect();return {pointerId:1,button:0,clientX:r.x+x*r.width,clientY:r.y+y*r.height};};
        const capture=guide.setPointerCapture;guide.setPointerCapture=()=>{};
        $('pick').click();guide.onpointerdown(pt(.3,.42));
        guide.onpointerdown(pt(.2,.7));guide.onpointermove(pt(.7,.2));guide.onpointerup(pt(.7,.2));
        $('brush').click();
        for(const b of $('colors').children){
            b.click();guide.onpointerdown(pt(.1,.4));guide.onpointermove(pt(.8,.4));guide.onpointerup(pt(.8,.4));
        }
        if(MakerAPI.getExportJSON().config.protection.length)throw Error('Restore did not clear protection');
        $('undo').click();
        if(!MakerAPI.getExportJSON().config.protection.length)throw Error('Undo lost protection');
        $('clear').click();
        if(MakerAPI.getExportJSON().config.protection.length)throw Error('Reset did not clear protection');
        $('undo').click();$('done').click();
        guide.setPointerCapture=capture;
        for(let i=0;i<180;i++){
            $('strength').value=i%101;$('strength').dispatchEvent(new Event('input'));
            $('softness').value=i%11;$('softness').dispatchEvent(new Event('input'));
        }
        $('strength').value=100;$('strength').dispatchEvent(new Event('input'));
        $('softness').value=10;$('softness').dispatchEvent(new Event('input'));
        for(let i=0;i<60;i++){
            if(i%6===0)MakerAPI.replay();
            $('timeline').value=(i%16)*.5;$('timeline').dispatchEvent(new Event('input'));
        }
    })()`);
    await click('start');
    const first=await maker('cvs.toDataURL()');
    await click('end');
    assert.ok(first!==await maker('cvs.toDataURL()'));
    await click('reverse');await click('end');
    assert.ok(first===await maker('cvs.toDataURL()'));
    await click('restart');
    await until(()=>maker("+timeline.value>0 && +timeline.value<4"),'replay');
    const settings=await config();
    assert.ok(settings.reverse&&settings.focused&&settings.edits.length);
    assert.equal(settings.direction,'custom');
    assert.equal(settings.softness,10);
    assert.ok(settings.protection.length&&settings.syncLayers&&settings.horizonLock&&settings.smartDepth);
    assert.equal(settings.travelFocus,'near-far');assert.equal(settings.path,'orbit');
    report.cases.push('Cinematic presets, comparison, lock horizon, orbit, focus, protection and sync');
    report.cases.push('Depth inference, 48 MP, presets, drag, focus, brush, undo, strength, blur, replay, reverse');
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

    const fgSettings=await config();
    assert.equal(fgSettings.layer,'near');
    await maker("timeline.value=1;timeline.dispatchEvent(new Event('input'));void 0");
    assert.equal(await maker("cvs.getContext('2d').getImageData(1,1,1,1).data[3]"),0);
    await js(editor, hub+".getElementById('globalApplyBtn').click()");
    await delay(200);
    report.cases.push('Foreground transparency and single layer');
    await js(editor, 'saveProject()');
    // Real editor playback preview, both placements, reopen, slide navigation.
    for (let visit = 0; visit < 2; visit++) {
        await js(editor, 'openPlaybackModal({ startSlide: 0, autoPlay: 0 })');
        const player = code => js(editor, `document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
        await until(() => player("document.getElementById('posLabel')?.textContent === '1' && !document.getElementById('startBtn').disabled"), 'preview ready');
        await player("document.getElementById('playPauseBtn').click()"); await delay(1300);
        const dimensions = await player("[...document.querySelectorAll('canvas.layer-bg, canvas.layer-fg')].map(c => ({layer:c.className, pixels:c.width*c.height}))");
        assert.ok(dimensions.some(c => c.layer === 'layer-bg')); assert.ok(dimensions.some(c => c.layer === 'layer-fg'));
        assert.ok(dimensions.every(c => c.pixels <= 900000));
        await player("document.getElementById('nextBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '2'"), 'next');
        await player("document.getElementById('prevBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '1'"), 'previous');
        await js(editor, 'closePlaybackModal()');
    }
    report.cases.push('Editor preview: both placements, repeated reopening and next/previous navigation');
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'depth')`);
    let full;
    await until(() => full = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/player/local-player.html')), 'full player');
    await until(() => js(full, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'full ready');
    await js(full, "document.getElementById('startBtn').click()"); await delay(1400);
    assert.ok(await js(full, "document.querySelector('canvas.layer-bg') && document.querySelector('canvas.layer-fg') !== null"));
    const synced=`(()=>{
        const layers=[...document.querySelectorAll('.slideLayer')];
        const current=layers.find(el=>el.getClientRects().length&&el.querySelector('canvas.layer-bg'));
        const pictures=current?.querySelectorAll('img.layer-fg');
        if(!pictures||pictures.length!==2||!pictures[0].style.transform.includes('translate')||
            pictures[1].style.transform||current.querySelector('canvas.layer-fg').style.transform){
            throw Error(JSON.stringify(layers.map(l=>[l.id,l.style.display,...[...l.querySelectorAll('.layer-fg')].map(el=>[el.tagName,el.style.transform])])));
        }
        return true;
    })()`;
    assert.ok(await js(full,synced),'full player only synchronizes plain pictures');
    report.cases.push('Full desktop player: background and foreground');
    full.destroy();
    // Portable player is loaded directly from file with all network blocked.
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'flow.json'), 'utf8'));
    const fg=saved.slides[0].foregroundLayers[0].effect.config;
    assert.deepEqual(fg,fgSettings);assert.deepEqual(saved.slides[0].background.effect.config,settings);
    fs.writeFileSync(path.join(dir, 'player.html'), buildPortablePlayerHtml(root, saved));
    const portable = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    await portable.loadFile(path.join(dir, 'player.html'));
    await until(() => js(portable, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'portable ready');
    await js(portable,"document.getElementById('startBtn').click()");
    await delay(1500);
    assert.ok(await js(portable, "!!document.querySelector('canvas.layer-bg') && !!document.querySelector('canvas.layer-fg')"));
    assert.ok(await js(portable,synced),'portable player only synchronizes plain pictures');
    await js(portable, "document.getElementById('nextBtn').click()"); await until(() => js(portable, "document.getElementById('posLabel').textContent === '2'"), 'portable next');
    await js(portable, "document.getElementById('prevBtn').click()"); await delay(1200);
    report.cases.push('Portable file playback: both placements, inherited background, navigation, zero network');
    assert.deepEqual(errors, []); assert.deepEqual(network, []);
    fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify({ ...report, errors, network }, null, 2));
    console.log('DEPTH_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
