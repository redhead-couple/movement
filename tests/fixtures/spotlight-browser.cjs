// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_SPOTLIGHT_BROWSER=1 node --test tests/darken-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_SPOTLIGHT_FIXTURE;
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
    setTimeout(() => { console.error('SPOTLIGHT_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Spotlight Test')");
    const dir = path.join(storageRoot, 'Spotlight Test', 'spotlight'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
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
    const flow = { schemaVersion: 2, title: 'Spotlight', openingImage: 'large.png', defaultBeatSeconds: 8, slides: [
        { id: 'both', seconds: 8, text: 'Two instances', transition: 'none', background: { src: 'large.png' },
            foregroundLayers: [{ name: 'Closing', src: 'item.png', effect: { enabled:true, engine:'darken',
                config:{ darknessStart:.2,darknessEnd:.6,zoomStart:1,zoomEnd:1.3,driftX:20,driftY:10,duration:2500,startTime:400,vignette:.37, imgSrc:'img/item.png' } } }], audioLayers: [] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'spotlight')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Spotlight & Shadows')`;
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
    await until(()=>maker("cvs.width>750 && !!window.name1 && !runBtn.disabled"),'image ready');
    assert.equal((await config()).imgSrc,'img/large.png');

    assert.equal((await config()).preset,'spotlight');
    await set('startDelay',.5,'change');await click('fit');
    assert.equal((await config()).duration,7.5);
    await set('startDelay',0,'change');await set('duration',4,'change');
    assert.equal((await config()).fitSlide,false);
    const checks=await maker(`(()=>{
        const $=id=>document.getElementById(id),g=cvs.getContext('2d');
        const pixel=(x,y=.5)=>[...g.getImageData(cvs.width*x,cvs.height*y,1,1).data];
        const seek=t=>{timeline.value=t;timeline.dispatchEvent(new Event('input'));};
        const preset=id=>document.querySelector('[data-preset="'+id+'"]').click();
        const set=(id,value)=>{$(id).value=value;$(id).dispatchEvent(new Event('change'));};
        const pt=(x,y)=>{const r=guide.getBoundingClientRect();return {isPrimary:true,button:0,pointerId:1,clientX:r.left+x*r.width,clientY:r.top+y*r.height};};
        const tap=(x,y)=>{const e=pt(x,y);guide.onpointerdown(e);guide.onpointerup(e);};
        const capture=guide.setPointerCapture;guide.setPointerCapture=()=>{};
        const dragPath=()=>{
            $('path').click();
            guide.onpointerdown(pt(.1,.7));guide.onpointermove(pt(.4,.1));guide.onpointerup(pt(.8,.6));
            $('pathDone').click();
        };
        const looks=[];
        for(const b of document.querySelectorAll('[data-preset]')){
            b.click();seek(1.5);const mid=pixel(.64);seek(.1);seek(1.5);
            looks.push({id:b.dataset.preset,mid,repeated:pixel(.64)});
        }
        preset('guided');$('setStops').click();tap(.16,.4);tap(.3,.5);tap(.74,.6);
        $('undoStop').click();tap(.8,.6);$('stopsDone').click();
        const stops=MakerAPI.getExportJSON().config.lights[0].path;
        seek(2);const middle=pixel(.3);
        preset('sunrise');seek(1);const dawn=pixel(.2);
        $('reverse').click();seek(3);const dusk=pixel(.2);
        preset('spotlight');$('fitObject').click();
        guide.onpointerdown(pt(.22,.4));guide.onpointermove(pt(.36,.55));guide.onpointerup(pt(.42,.6));
        const box=MakerAPI.getExportJSON().config.lights[0];
        set('zoomEnd',2);seek(4);const locked=pixel(.14);
        $('lock').click();seek(4);const unlocked=pixel(.14);
        $('lock').click();set('color','#00ff00');set('onAt',.5);set('offAt',2);
        seek(.25);const off=pixel(.32);seek(1.25);const on=pixel(.28);
        seek(3);const later=pixel(.17);
        preset('spotlight');$('start').click();
        const lit=pixel(.28),dark=pixel(.8);
        seek(1);const before=pixel(.29);
        $('reverse').click();seek(3);const after=pixel(.29);
        preset('focus');$('start').click();tap(.15,.5);
        const soft=pixel(.499);
        preset('out');$('end').click();const black=pixel(.2);
        $('area').click();tap(.2,.5);$('undo').click();const undone=MakerAPI.getExportJSON().config.strokes.length;
        $('redo').click();$('done').click();$('end').click();
        const kept=pixel(.2),outside=pixel(.8);
        preset('flashlight');$('addLight').click();dragPath();
        $('addLight').click();set('kind','rays');$('dust').click();set('color','#ff7722');
        set('onAt',.25);set('offAt',6);set('switchStyle','flicker');$('lock').click();
        $('path').click();$('clickStops').click();tap(.32,.2);tap(.5,.22);tap(.68,.14);$('stopsDone').click();
        guide.setPointerCapture=capture;
        return {stops,middle,dawn,dusk,box,locked,unlocked,on,off,later,looks,lit,dark,before,after,soft,black,undone,kept,outside};
    })() `);
    assert.equal(checks.looks.length,14);
    assert.deepEqual(checks.stops,[.16,.4,.3,.5,.8,.6]);assert.ok(checks.middle[0]>210);
    assert.deepEqual(checks.dawn,checks.dusk);
    assert.ok(checks.box.lock&&checks.box.aspect===133);
    assert.deepEqual(checks.box.start,checks.box.end);
    assert.ok(checks.locked[0]>210&&checks.unlocked[0]<70);
    assert.ok(checks.on[1]>115&&checks.off[1]<30&&checks.later[1]<30);
    report.cases.push('Guided tour, smart fit, locked zoom, local color and switches, reversed sunset');
    for(const look of checks.looks)assert.deepEqual(look.mid,look.repeated,look.id);
    assert.ok(checks.lit[0]>210&&checks.dark[2]<65);
    assert.deepEqual(checks.before,checks.after);
    assert.ok(checks.soft[2]>22&&checks.soft[0]>22,JSON.stringify(checks.soft));
    assert.deepEqual(checks.black,[0,0,0,255]);
    assert.equal(checks.undone,0);
    assert.deepEqual(checks.kept,[220,38,38,255]);assert.deepEqual(checks.outside,checks.black);
    report.cases.push('Fourteen presets, deterministic scrubbing, reverse, focus blur and keep-lit brush');
    await maker(`(()=>{for(let i=0;i<200;i++){brightness.value=(i%100)+1;brightness.dispatchEvent(new Event('input'));}})()`);
    await click('restart');
    await until(()=>maker("+timeline.value>0 && +timeline.value<4"),'replay');
    await set('mode','continuous','change');
    assert.equal((await config()).duration,8);
    await click('keepUntilSlideEnd');assert.equal((await config()).duration,4);
    await click('keepUntilSlideEnd');
    const settings=await config();
    assert.equal(settings.mode,'continuous');assert.equal(settings.duration,8);
    assert.equal(settings.preset,'flashlight');assert.equal(settings.lights.length,3);
    const rays=settings.lights[2];
    assert.ok(rays.guided&&rays.dust&&rays.lock);assert.equal(rays.color,'#ff7722');
    assert.equal(rays.kind,'rays');assert.equal(rays.switchStyle,'flicker');assert.equal(rays.offAt,6);
    assert.equal(settings.strokes.length,1);assert.ok(settings.lights[1].path.length>=6);
    report.cases.push('Large image, rapid edits, replay, multiple lights and freehand path');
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

    const migrated=await config();
    assert.equal(migrated.preset,'out');assert.equal(migrated.startDelay,.4);
    assert.equal(migrated.duration,2.5);assert.equal(migrated.zoomEnd,1.3);
    assert.equal(migrated.darkEnd,60);assert.equal(migrated.driftX,20);
    await maker("document.querySelector('[data-preset=focus]').click()");
    await click('end');
    assert.equal(await maker("cvs.getContext('2d').getImageData(1,1,1,1).data[3]"),0);
    await js(editor, hub+".getElementById('globalApplyBtn').click()");
    await delay(200);
    report.cases.push('Legacy foreground migration and transparent corners');
    await js(editor, 'saveProject()');
    // Real editor playback preview, both placements, reopen, slide navigation.
    for (let visit = 0; visit < 2; visit++) {
        await js(editor, 'openPlaybackModal({ startSlide: 0, autoPlay: 0 })');
        const player = code => js(editor, `document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
        await until(() => player("document.getElementById('posLabel')?.textContent === '1' && !document.getElementById('startBtn').disabled"), 'preview ready');
        await player("document.getElementById('playPauseBtn').click()"); await delay(1300);
        const dimensions = await player("[...document.querySelectorAll('canvas.layer-bg, canvas.layer-fg')].map(c => ({layer:c.className, pixels:c.width*c.height}))");
        assert.ok(dimensions.some(c => c.layer === 'layer-bg')); assert.ok(dimensions.some(c => c.layer === 'layer-fg'));
        assert.ok(dimensions.every(c => c.pixels <= 445000));
        await player("document.getElementById('nextBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '2'"), 'next');
        await player("document.getElementById('prevBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '1'"), 'previous');
        await js(editor, 'closePlaybackModal()');
    }
    report.cases.push('Editor preview: both placements, repeated reopening and next/previous navigation');
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'spotlight')`);
    let full;
    await until(() => full = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/player/local-player.html')), 'full player');
    await until(() => js(full, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'full ready');
    await js(full, "document.getElementById('startBtn').click()"); await delay(1400);
    assert.ok(await js(full, "document.querySelector('canvas.layer-bg') && document.querySelector('canvas.layer-fg') !== null"));
    report.cases.push('Full desktop player: background and foreground');
    full.destroy();
    // Portable player is loaded directly from file with all network blocked.
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'flow.json'), 'utf8'));
    const fg=saved.slides[0].foregroundLayers[0].effect.config;
    assert.equal(fg.preset,'focus');
    assert.deepEqual(saved.slides[0].background.effect.config.lights,settings.lights);
    assert.equal(saved.slides[0].background.effect.config.mode,'continuous');
    fs.writeFileSync(path.join(dir, 'player.html'), buildPortablePlayerHtml(root, saved));
    const portable = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    await portable.loadFile(path.join(dir, 'player.html'));
    await until(() => js(portable, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'portable ready');

    await js(portable,"document.getElementById('startBtn').click()");
    await delay(1500);
    assert.ok(await js(portable, "!!document.querySelector('canvas.layer-bg') && !!document.querySelector('canvas.layer-fg')"));
    await js(portable, "document.getElementById('nextBtn').click()"); await until(() => js(portable, "document.getElementById('posLabel').textContent === '2'"), 'portable next');
    await js(portable, "document.getElementById('prevBtn').click()"); await delay(1200);
    report.cases.push('Portable file playback: both placements, inherited background, navigation, zero network');
    assert.deepEqual(errors, []); assert.deepEqual(network, []);
    fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify({ ...report, errors, network }, null, 2));
    console.log('SPOTLIGHT_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
