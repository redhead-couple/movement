// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_REFLECTIONS_BROWSER=1 node --test tests/reflections-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_REFLECTIONS_FIXTURE;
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
    setTimeout(() => { console.error('REFLECTIONS_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Reflections Test')");
    const dir = path.join(storageRoot, 'Reflections Test', 'reflections'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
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
    const flow = { schemaVersion: 2, title: 'Reflections', openingImage: 'large.png', defaultBeatSeconds: 8, slides: [
        { id: 'both', seconds: 8, text: 'Two instances', transition: 'none', background: { src: 'large.png' },
            foregroundLayers: [{ name: 'Closing', src: 'item.png', effect: { enabled:true, engine:'reflections',
                config:{preset:'floor',fitPicture:true,duration:4,imgSrc:'img/item.png' } } }], audioLayers: [] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'reflections')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Reflections & Mirrors')`;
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
    assert.equal((await config()).preset,'water');
    assert.ok((await config()).continuous);
    const pixelTests=await maker(`(()=>{
        const $=id=>document.getElementById(id),pick=name=>document.querySelector('[data-preset="'+name+'"]').click();
        const move=(id,value,type='input')=>{$(id).value=value;$(id).dispatchEvent(new Event(type));};
        const ctx=cvs.getContext('2d');
        const rgb=(x,y)=>[...ctx.getImageData(Math.floor(x*cvs.width),Math.floor(y*cvs.height),1,1).data];
        const sample=()=>cvs.toDataURL('image/png');
        const cases=[];
        for(const name of ['water','floor','mirror','wet','kaleidoscope']){
            pick(name);$('start').click();
            const first=sample();move('timeline',1);
            cases.push([name,first!==sample()]);
            $('end').click();
            if(first!==sample())throw Error('Seamless loop mismatch on '+name);
        }
        pick('mirror');$('start').click();
        const a=rgb(.2,.45),b=rgb(.8,.45);
        move('side','left','change');
        const c=rgb(.2,.45);
        pick('kaleidoscope');$('start').click();
        move('segments','16','change');
        for(let i=0;i<20;i++)move('timeline',i*.1);
        const drag=(x,y,target=guide)=>{
            const r=guide.getBoundingClientRect(),ev={target,pointerId:1,button:0,clientX:r.left+x*r.width,clientY:r.top+y*r.height};
            const capture=guide.setPointerCapture;guide.setPointerCapture=()=>{};
            guide.onpointerdown(ev);guide.onpointermove(ev);guide.onpointerup(ev);guide.setPointerCapture=capture;
        };
        drag(.2,.68);
        const center=MakerAPI.getExportJSON().config;
        pick('water');
        if(guide.hidden)throw Error('The reflection must be draggable during playback');
        drag(.5,.28);
        if(guide.hidden||guide.classList.contains('moving'))throw Error('Dragging must pause the preview');
        const lower=rgb(.18,.96);
        if(lower[0]>190||lower[2]<60)throw Error('Water did not fill the lower half after moving the line up');
        pick('mirror');$('start').click();
        if($('brushBtn').textContent!=='Reflection brush'||!$('brushBtn').getClientRects().length||$('brushBtn').closest('details'))
            throw Error('Reflection brush must be visible in the main controls');
        $('brushBtn').click();drag(.8,.45);$('doneBrush').click();
        if(rgb(.8,.45)[0]<200||rgb(.8,.8)[0]>40)throw Error('Painted mirror escaped its area');
        $('brushBtn').click();$('erase').click();drag(.8,.45);
        if(rgb(.8,.45)[0]>40)throw Error('Eraser failed');
        $('undoBrush').click();
        if(rgb(.8,.45)[0]<200)throw Error('Brush undo failed');
        $('resetBrush').click();$('doneBrush').click();
        if(rgb(.8,.8)[0]<200||!$('area').hidden)throw Error('Brush reset failed');
        drag(.76,1,guide.querySelector('[data-tip="1"]'));
        const tilted=MakerAPI.getExportJSON().config;
        if(Math.abs(tilted.tilt-.26)>.001||Math.abs(tilted.x-.63)>.001)throw Error('Opposite endpoint moved');
        if(rgb(.65,.92)[0]>40||rgb(.65,.1)[0]<200)throw Error('Mirror does not follow the tilted line');
        pick('water');$('start').click();
        move('sparkles',90);move('speed',.65);move('blur',55);move('softness',20);
        move('tone','custom','change');move('color','#fc8033');move('tilt',15);
        $('start').click();
        const joined=sample();
        move('timeline',1.27);if(joined===sample())throw Error('Water stopped');
        $('end').click();if(joined!==sample())throw Error('Sparkle loop mismatch');
        pick('wet');$('start').click();
        drag(.3,.48);
        $('end').click();drag(.5,.74);move('strength',34);
        for(let i=0;i<160;i++){
            move('waves',i%101);move('perspective',i%101);move('speed',(i%61)/20);
        }
        move('speed',3);move('waves',100);move('perspective',100);move('fade',42);
        move('tone','cool','change');move('blur',43);move('softness',22);move('sparkles',85);
        move('tilt',11);
        $('brushBtn').click();$('erase').click();drag(.77,.77);$('doneBrush').click();
        for(let i=0;i<60;i++){
            if(i%10===0)MakerAPI.replay();
            move('timeline',(i%16)*.5);
        }
        $('start').click();
        const first=sample();$('end').click();
        const last=sample();
        $('reverse').click();
        return {size:cvs.width*cvs.height,cases,a,b,c,center,reversed:sample()===last,different:first!==last};
    })()`);
    assert.ok(pixelTests.size<=655360);
    assert.deepEqual(pixelTests.cases,[['water',true],['floor',false],['mirror',false],['wet',true],['kaleidoscope',true]]);
    assert.deepEqual(pixelTests.a,pixelTests.b);assert.notDeepEqual(pixelTests.c,pixelTests.a);
    assert.ok(pixelTests.reversed&&pixelTests.different);
    assert.equal(pixelTests.center.segments,16);assert.equal(pixelTests.center.x,.2);assert.equal(pixelTests.center.y,.68);
    await set('duration',4,'change');
    await click('restart');
    await until(()=>maker("+timeline.value>0 && +timeline.value<4"),'replay');
    const settings=await config();
    assert.equal(settings.preset,'wet');assert.ok(settings.reverse&&settings.animate);
    assert.equal(settings.y,.48);assert.equal(settings.endY,.74);assert.equal(settings.endStrength,34);
    assert.equal(settings.waves,100);assert.equal(settings.perspective,100);assert.equal(settings.speed,3);
    assert.ok(settings.mask.length&&settings.seamless);
    assert.equal(settings.tone,'cool');assert.equal(settings.endTilt,.11);
    assert.equal(settings.blur,43);assert.equal(settings.softness,22);assert.equal(settings.sparkles,85);
    report.cases.push('Tilted mirror pixels, brush, eraser, undo, reset, water sparkles and exact loop joins');
    report.cases.push('48 MP, all five styles, pixel comparison, drag, endpoints, maximum controls and replay');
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

    await maker("document.querySelector('[data-preset=floor]').click()");
    const fgSettings=await config();
    assert.ok(fgSettings.autoFloor&&Math.abs(fgSettings.floorY-238/256)<.01,'Detected contact '+fgSettings.floorY);
    assert.ok(await maker("cvs.getContext('2d').getImageData(128,167,1,1).data[3]>60"),'No gap beneath the cutout');
    assert.equal(fgSettings.preset,'floor');assert.ok(fgSettings.fitPicture);
    await maker("timeline.value=1;timeline.dispatchEvent(new Event('input'));void 0");
    assert.equal(await maker("cvs.getContext('2d').getImageData(1,1,1,1).data[3]"),0);
    await js(editor, hub+".getElementById('globalApplyBtn').click()");
    await delay(200);
    report.cases.push('Fitted picture and foreground transparency');
    await js(editor, 'saveProject()');
    // Real editor playback preview, both placements, reopen, slide navigation.
    for (let visit = 0; visit < 2; visit++) {
        await js(editor, 'openPlaybackModal({ startSlide: 0, autoPlay: 0 })');
        const player = code => js(editor, `document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
        await until(() => player("document.getElementById('posLabel')?.textContent === '1' && !document.getElementById('startBtn').disabled"), 'preview ready');
        await player("document.getElementById('playPauseBtn').click()"); await delay(1300);
        const dimensions = await player("[...document.querySelectorAll('canvas.layer-bg, canvas.layer-fg')].map(c => ({layer:c.className, pixels:c.width*c.height}))");
        assert.ok(dimensions.some(c => c.layer === 'layer-bg')); assert.ok(dimensions.some(c => c.layer === 'layer-fg'));
        assert.ok(dimensions.every(c => c.pixels <= 655360));
        await player("document.getElementById('nextBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '2'"), 'next');
        await player("document.getElementById('prevBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '1'"), 'previous');
        await js(editor, 'closePlaybackModal()');
    }
    report.cases.push('Editor preview: both placements, repeated reopening and next/previous navigation');
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'reflections')`);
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
    assert.deepEqual(fg,fgSettings);assert.deepEqual(saved.slides[0].background.effect.config,settings);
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
    console.log('REFLECTIONS_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
