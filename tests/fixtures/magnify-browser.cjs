// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_LENS_BROWSER=1 node --test tests/magnify.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_LENS_FIXTURE;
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
const js = (win, code) => win.webContents.executeJavaScript(code, true).catch(e=>{console.error(code.slice(0,350),errors);throw e;});
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
    for (let i = 0; i < 300; i++) { if (await check()) return; await delay(30); }
    throw Error('Timeout: ' + label + '\n' + errors.join('\n'));
}
require('../../desktop/main.cjs');
app.whenReady().then(async () => {
    setTimeout(() => { console.error('LENS_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Slide Test')");
    const dir = path.join(storageRoot, 'Slide Test', 'slide'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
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
    fs.mkdirSync(path.join(dir,'speech'));
    const audio=Buffer.alloc(44+32000);
    audio.write('RIFF');audio.writeUInt32LE(audio.length-8,4);audio.write('WAVEfmt ',8);
    audio.writeUInt32LE(16,16);audio.writeUInt16LE(1,20);audio.writeUInt16LE(1,22);
    audio.writeUInt32LE(8000,24);audio.writeUInt32LE(16000,28);audio.writeUInt16LE(2,32);audio.writeUInt16LE(16,34);
    audio.write('data',36);audio.writeUInt32LE(32000,40);
    for(let i=0;i<16000;i++)audio.writeInt16LE(i>=5600&&i<10400?0:Math.round(1600*Math.sin(i*.21)),44+2*i);
    fs.writeFileSync(path.join(dir,'speech/voice.wav'),audio);
    const fgSettings={imgSrc:'img/item.png',preset:'microscope',duration:4,zoom:8,size:85,blur:18,dim:85};
    const flow={schemaVersion:2,title:'Lens',openingImage:'large.png',defaultBeatSeconds:8,slides:[
        {id:'first',seconds:5,text:'Slide',transition:'none',background:{src:'large.png'},
         foregroundLayers:[{name:'Classic',src:'item.png',effect:{enabled:true,engine:'magnify',config:fgSettings}}],audioLayers:[{src:"voice.wav",volume:1}]},
        {id:'second',seconds:30,text:'After',transition:'none',background:{src:'item.png'},foregroundLayers:[],audioLayers:[]}
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'slide')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Magnify & Explore')`;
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
    await until(()=>maker("cvs.width>660 && !!window.name1 && !runBtn.disabled && speech.duration===2"),'linked picture and narration');
    const preset=p=>maker("document.querySelector('[data-preset="+p+"]').click()");
    assert.equal((await config()).duration,4);
    const sample=()=>maker(`(()=>{const c=document.createElement('canvas');c.width=120;c.height=90;
        c.getContext('2d').drawImage(cvs,0,0,120,90);return c.toDataURL();})()`);
    const looks=new Set();
    for(const p of ['detective','explorer','microscope','clean','magic']){
        await preset(p);assert.equal((await config()).preset,p);looks.add(await sample());
    }
    assert.equal(looks.size,5);
    assert.ok(await maker("(()=>{try{MakerAPI.prepareExport();return false;}catch{return true;}})()"));
    await maker(`window.img2Data=${JSON.stringify(item)};window.name2='item.png';window.run();MakerAPI.whenMatched()`);
    assert.equal((await config()).imgSrc2,'img/item.png');
    assert.equal((await config()).zoom,1);
    await set('timeline',1.25);
    assert.equal(await maker('+timeline.value'),1.25);
    await click('start');
    const magic=await sample();await click('reveal');
    assert.ok(magic!==await sample());assert.ok(!('imgSrc2' in await config()));
    await click('reveal');
    const shapes=new Set();
    for(const shape of ['circle','oval','rectangle','rounded']){
        await set('shape',shape,'change');shapes.add(await sample());
    }
    assert.equal(shapes.size,4);
    await click('start');await click('add');
    assert.equal((await config()).points.length,3);
    await click('remove');await click('add');await click('start');
    await click('draw');
    assert.equal(await maker('MakerAPI.drawingLine'),true);
    await maker(`(()=>{
        const r=guide.getBoundingClientRect(),capture=guide.setPointerCapture;
        const e=(x,y)=>({button:0,pointerId:7,clientX:r.left+r.width*x,clientY:r.top+r.height*y,type:'pointerup'});
        guide.setPointerCapture=()=>{};guide.onpointerdown(e(.2,.3));
        for(let i=1;i<60;i++)guide.onpointermove(e(.2+i/200,.3+.3*Math.sin(i/60*Math.PI)));
        guide.onpointerup(e(.5,.3));guide.setPointerCapture=capture;
    })()`);
    const route=(await config()).points;
    assert.ok(route[1].via.length>40);
    await click('reverse');assert.deepEqual((await config()).points[2].via,route[1].via.slice().reverse());
    await click('reverse');assert.deepEqual((await config()).points,route);
    await click('end');await maker("guide.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp'}))");
    assert.equal((await config()).points.at(-1).y,.495);
    await click('stationary');assert.ok((await config()).stationary);await click('stationary');
    await click('listen');await until(()=>maker("speech.currentTime>.3 && +timeline.value>.2"),'listening');
    await click('mark');await click('listen');
    assert.ok((await config()).points[1].at>0);
    await click('clearCues');assert.ok(!(await config()).points[1].at);
    await click('suggest');await until(()=>maker('!MakerAPI.analyzingAudio'),'local speech scan');
    const suggested=(await config()).points[1].at;
    assert.ok(suggested>.7&&suggested<1.3,await maker("document.getElementById('markHint').textContent"));
    await click('undoSuggest');assert.ok(!(await config()).points[1].at);
    await set('startDelay',.2,'change');await set('cueStop',1,'change');await set('arrival',1.5,'change');
    assert.equal((await config()).points[1].at,1.3);
    await set('entrance','fade','change');await set('exit','shrink','change');
    await set('pause',.3,'change');
    await maker(`(()=>{
        const w=cvs.width;
        for(let i=0;i<100;i++){
            for(const id of ['size','dim','zoom','blur']){
                const input=document.getElementById(id);input.value=i===99?input.max:i%20;input.dispatchEvent(new Event('input'));
            }
        }
        if(cvs.width!==w)throw Error('Rebuilt canvas');
        return MakerAPI.whenMatched();
    })()`);
    await click('restart');await until(()=>maker("+timeline.value>.3"),'moving lens');
    await click('runBtn');await set('timeline',1.35);const middle=await sample();
    await set('timeline',4.2);assert.ok(middle!==await sample());
    await set('timeline',1.35);assert.ok(middle===await sample());
    await click('restart');await click('restart');await click('start');
    assert.equal((await config()).zoom,8);
    await set('stopZoom',1.8);await set('stopSize',35);
    await click('customView');assert.ok(await maker("document.getElementById('stopPanel').open"));
    await click('resetStop');assert.ok(!('zoom' in (await config()).points[0]));
    await set('stopZoom',1.8);await set('stopSize',35);
    await set('stopPause',.2,'change');await set('stopSpeed','2','change');
    await click('match');await set('matchZoom',120);
    await maker("guide.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}))");
    await click('matchDone');await click('floating');
    await click('pinAdd');await click('pinAdd');await click('pinRemove');await click('pinAdd');
    await set('pinZoom',2.2);await set('pinSize',25);
    await click('optics');await set('feather',24);await maker('MakerAPI.whenMatched()');
    await maker(`(()=>{
        const r=guide.getBoundingClientRect(),capture=guide.setPointerCapture;
        const e=(x,y)=>({button:0,pointerId:7,clientX:r.left+r.width*x,clientY:r.top+r.height*y,type:'pointerup'});
        guide.setPointerCapture=()=>{};
        const drag=(p,x,y)=>{guide.onpointerdown(e(p.x,p.y));guide.onpointermove(e(x,y));guide.onpointerup(e(x,y));};
        const state=MakerAPI.getExportJSON().config;
        drag(state.floatAt,.64,.88);drag(state.pins[1],.84,.13);
        guide.setPointerCapture=capture;
    })()`);
    const settings=await config();
    assert.ok(Math.abs(settings.floatAt.x-.64)<.001&&Math.abs(settings.pins[1].y-.13)<.001);
    assert.deepEqual(settings.points[0],{...route[0],zoom:1.8,size:35,pause:.2,speed:2});
    assert.deepEqual(settings.align,{zoom:1.2,x:.005,y:0});
    assert.equal(settings.pins.length,2);assert.ok(settings.floatAt);
    assert.equal(settings.pins[1].zoom,2.2);assert.equal(settings.pins[1].size,25);
    assert.ok(settings.optics);assert.equal(settings.feather,24);
    assert.equal(settings.points[1].at,1.3);
    report.cases.push('Speech suggestions, stop overrides, alignment, floating and pinned lenses, soft glass');
    report.cases.push('Route, stops, lens styles, reveal, speech cues and rapid changes');
    await js(editor, "document.getElementById('effects-iframe').contentDocument.getElementById('globalApplyBtn').click()");
    await delay(200);
    assert.deepEqual((await js(editor, 'generateFinalJSON()')).slides[0].background.effect.config, settings);
    await js(editor, "openEffectInHub('bg')");
    await until(() => js(editor, `!!document.getElementById('effects-iframe').contentDocument?.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'hub maker');
    await until(() => maker("!document.querySelector('#runBtn').disabled"), 'reopened');
    await delay(250);await maker('MakerAPI.whenMatched()');
    assert.deepEqual(await config(),settings);

    await js(editor, "document.getElementById('effects-iframe').contentDocument.getElementById('globalApplyBtn').click()");
    await delay(200);
    await js(editor, "openEffectInHub('fg:0')");
    await until(() => js(editor, `!!${hub}.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'foreground');
    await until(() => maker("!reference.hidden && !runBtn.disabled"), 'foreground preview');

    await delay(250); // Allow the project URL to resolve to its embedded copy.
    assert.equal((await config()).preset,'microscope');assert.equal((await config()).zoom,8);
    await js(editor,'closeEffectsHub(true);selectSlide(0)');
    report.cases.push('Magnify background and foreground round trip');
    await js(editor,'saveProject()');
    // Real editor playback preview, both placements, reopen, slide navigation.
    for (let visit = 0; visit < 2; visit++) {
        await js(editor, 'openPlaybackModal({ startSlide: 0, autoPlay: 0 })');
        const player = code => js(editor, `document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
        await until(() => player("document.getElementById('posLabel')?.textContent === '1' && !document.getElementById('startBtn').disabled"), 'preview ready');
        await player("document.getElementById('playPauseBtn').click()"); await delay(1300);
        const dimensions = await player("[...document.querySelectorAll('canvas.layer-bg, canvas.layer-fg')].map(c => ({layer:c.className, pixels:c.width*c.height}))");
        assert.ok(dimensions.some(c => c.layer === 'layer-bg')); assert.ok(dimensions.some(c => c.layer === 'layer-fg'));
        assert.ok(dimensions.every(c => c.pixels <= 1000000));
        await player("document.getElementById('nextBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '2'"), 'next');
        await player("document.getElementById('prevBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '1'"), 'previous');
        await js(editor, 'closePlaybackModal()');
    }
    report.cases.push('Editor preview: both placements, repeated reopening and next/previous navigation');
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'slide')`);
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
    // Manual next is an instant jump. Only timed playback runs a transition.
    await until(() => js(portable, "document.getElementById('posLabel').textContent === '2'"), 'portable autoplay');
    await js(portable, "document.getElementById('prevBtn').click()"); await delay(1200);
    report.cases.push('Portable file playback: both placements, navigation, zero network');
    assert.deepEqual(errors, []); assert.deepEqual(network, []);
    fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify({ ...report, errors, network }, null, 2));
    console.log('LENS_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack,report,errors); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
