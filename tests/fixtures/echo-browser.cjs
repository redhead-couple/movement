// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_ECHO_BROWSER=1 node --test tests/ghost-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_ECHO_FIXTURE;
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
    setTimeout(() => { console.error('ECHO_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Echo Test')");
    const dir = path.join(storageRoot, 'Echo Test', 'echo'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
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
    const flow = { schemaVersion: 2, title: 'Echo', openingImage: 'large.png', defaultBeatSeconds: 8, slides: [
        { id: 'both', seconds: 8, text: 'Two instances', transition: 'none', background: { src: 'large.png' },
            foregroundLayers: [{ name: 'Closing', src: 'item.png', effect: { enabled:true, engine:'ghost',
                config:{ opacity:.6,driftX:20,driftY:12,scalePulse:.04,speed:2,mirror:true,blendMode:'screen', imgSrc:'img/item.png' } } }], audioLayers: [] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'echo')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Motion Trails & Echoes')`;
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

    assert.equal((await config()).preset,'trail');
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
        preset('trail');$('start').click();tap(.25,.5);
        $('end').click();tap(.75,.5);
        const moved=MakerAPI.getExportJSON().config;
        $('reverse').click();$('start').click();tap(.6,.7);
        const reversed=MakerAPI.getExportJSON().config;
        $('reverse').click();dragPath();preset('rainbow');
        const drawn=MakerAPI.getExportJSON().config.path;
        $('pickBackground').click();tap(.2,.4);
        const erased=pixel(.2),kept=pixel(.9,.13);
        $('resetCut').click();const restored=pixel(.2);
        tap(.2,.4);$('cutDone').click();
        $('points').click();tap(.12,.6);tap(.35,.25);tap(.8,.7);
        guide.onpointerdown(pt(.35,.25));guide.onpointermove(pt(.42,.3));guide.onpointerup(pt(.42,.3));
        set('pauseAt',.75);set('speedAt',2);$('pointsDone').click();
        $('follow').click();set('landing','spring');set('trailEnd','fade');
        $('sparkles').value=36;$('sparkles').dispatchEvent(new Event('input'));
        seek(2.45);const sample=pixel(.6);seek(.6);seek(2.45);const repeated=pixel(.6);
        guide.setPointerCapture=capture;
        return {looks,moved,reversed,drawn,erased,kept,restored,sample,repeated};
    })() `);
    assert.equal(checks.looks.length,14);
    assert.deepEqual(checks.drawn,[.1,.7,.4,.1,.8,.6]);
    assert.deepEqual(checks.sample,checks.repeated);
    assert.equal(checks.erased[3],0);assert.equal(checks.kept[3],255);assert.equal(checks.restored[3],255);
    report.cases.push('Connected background removal, restore, clicked waypoints, speed, pause, sparkles and direction');
    for(const look of checks.looks)assert.deepEqual(look.mid,look.repeated,look.id);
    assert.ok(checks.moved.keepOriginal);
    assert.equal(checks.moved.start[0],.25);assert.equal(checks.moved.end[0],.75);
    assert.ok(checks.reversed.reverse);assert.equal(checks.reversed.end[0],.6);
    report.cases.push('All presets scrub deterministically. Start and End can be dragged in reverse.');
    await maker(`(()=>{for(let i=0;i<200;i++){strength.value=(i%100)+1;strength.dispatchEvent(new Event('input'));}})()`);
    await click('restart');
    await until(()=>maker("+timeline.value>0 && +timeline.value<4"),'replay');
    await set('mode','continuous','change');
    assert.equal((await config()).duration,8);
    await click('keepUntilSlideEnd');assert.equal((await config()).duration,4);
    await click('keepUntilSlideEnd');
    const settings=await config();
    assert.equal(settings.mode,'continuous');assert.equal(settings.duration,8);
    assert.equal(settings.preset,'rainbow');assert.equal(settings.strength,100);
    assert.deepEqual(settings.points,[[.12,.6,1,0],[.42,.3,2,.75],[.8,.7,1,0]]);
    assert.ok(settings.follow&&settings.cutout);
    assert.equal(settings.sparkles,36);assert.equal(settings.landing,'spring');assert.equal(settings.trailEnd,'fade');
    report.cases.push('Large image, rapid edits, replay and freehand path preserved across preset changes');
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
    assert.equal(migrated.preset,'ghost');assert.equal(migrated.start[3],60);
    assert.ok(migrated.mirror&&migrated.keepOriginal);
    assert.equal(migrated.start[0],.5-20/256);
    await click('keepOriginal');
    await maker("document.querySelector('[data-preset=freeze]').click()");
    assert.equal((await config()).keepOriginal,false);
    const poses=await maker(`(()=>{
        const seek=v=>{timeline.value=v;timeline.dispatchEvent(new Event('input'));};
        const alpha=(x,y)=>cvs.getContext('2d').getImageData(x*cvs.width,y*cvs.height,1,1).data[3];
        seek(0);const empty=alpha(.8,.44);seek(+timeline.max);
        return {empty,first:alpha(.2,.56),last:alpha(.8,.44),middle:alpha(.5,.5)};
    })()`);
    assert.equal(poses.empty,0);
    assert.ok(poses.first>155&&poses.middle>155&&poses.last>240,JSON.stringify(poses));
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
        assert.ok(dimensions.every(c => c.pixels <= 700000));
        await player("document.getElementById('nextBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '2'"), 'next');
        await player("document.getElementById('prevBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '1'"), 'previous');
        await js(editor, 'closePlaybackModal()');
    }
    report.cases.push('Editor preview: both placements, repeated reopening and next/previous navigation');
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'echo')`);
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
    assert.equal(fg.preset,'freeze');
    assert.deepEqual(saved.slides[0].background.effect.config.points,settings.points);
    assert.deepEqual(saved.slides[0].background.effect.config.cutout,settings.cutout);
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
    console.log('ECHO_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
