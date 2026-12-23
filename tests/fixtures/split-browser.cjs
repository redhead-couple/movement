// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_SPLIT_BROWSER=1 node --test tests/diverge-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_SPLIT_FIXTURE;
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
    setTimeout(() => { console.error('SPLIT_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Split Test')");
    const dir = path.join(storageRoot, 'Split Test', 'split'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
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
    const n=36000,wav=Buffer.alloc(44+n*2);
    wav.write('RIFF');wav.writeUInt32LE(36+n*2,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
    wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(12000,24);wav.writeUInt32LE(24000,28);
    wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(n*2,40);
    for(let i=0;i<n;i++){
        const t=(i/12000)%.8;
        if(t>=.4&&t<.64)wav.writeInt16LE(Math.round(24576*Math.sin(i*.17)),44+i*2);
    }
    fs.mkdirSync(path.join(dir,'speech'));fs.writeFileSync(path.join(dir,'speech','beat.wav'),wav);
    const beams={imgSrc:'img/item.png',axis:'vertical',thickness:65,intensity:.75,
        color1:'#ac2444',color2:'#22c345',duration:4,startDelay:.1};
    const flow = {schemaVersion:2,title:'Split',openingImage:'large.png',defaultBeatSeconds:8,slides:[
        {id:'both',seconds:8,text:'Layers',transition:'none',background:{src:'large.png'},
         foregroundLayers:[{name:'Curtain',src:'item.png',effect:{enabled:true,engine:'diverge',config:beams}}],audioLayers:[{src:'speech/beat.wav'}]},
        {id:'plain',seconds:60,text:'Light Beams',transition:'none',background:{src:'large.png',
         effect:{enabled:true,engine:'diverge',config:{...beams,imgSrc:'img/large.png'}}},foregroundLayers:[],audioLayers:[]}
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'split')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Split & Join')`;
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
    assert.equal((await config()).preset,'split');
    const pick=name=>maker("document.querySelector('[data-preset="+name+"]').click()");
    const sample=()=>maker("cvs.toDataURL()");
    const alpha=()=>maker("cvs.getContext('2d').getImageData(cvs.width/2,cvs.height/2,1,1).data[3]");
    await click('start');assert.equal(await alpha(),255);
    await click('end');assert.equal(await alpha(),0);
    await click('reverse');assert.equal((await config()).preset,'join');
    await click('end');assert.equal(await alpha(),255);
    await click('start');assert.equal(await alpha(),0);
    await pick('open');await click('end');assert.equal(await alpha(),0);
    await click('reverse');assert.equal((await config()).preset,'close');
    await click('start');assert.equal(await alpha(),0);
    await click('end');assert.equal(await alpha(),255);
    await pick('paper');
    assert.equal((await config()).edge,'torn');
    const edges=new Set();
    for(const name of ['straight','curved','wavy','zigzag','torn']){
        await set('edge',name,'change');await set('timeline',1.5);edges.add(await sample());
    }
    assert.equal(edges.size,5);
    await set('shadow',0);await set('timeline',1.5);assert.equal(edges.has(await sample()),false);
    await set('edge','draw','change');
    assert.ok(await maker('MakerAPI.drawingLine'));
    await maker(`(()=>{
        const r=guide.getBoundingClientRect();
        const point=(x,y)=>({button:0,pointerId:2,clientX:r.left+x*r.width,clientY:r.top+y*r.height});
        const capture=guide.setPointerCapture;guide.setPointerCapture=()=>{};
        guide.onpointerdown(point(.4,.07));guide.onpointermove(point(.56,.4));guide.onpointermove(point(.33,.75));
        guide.onpointermove(point(.6,.92));guide.onpointerup(point(.6,.92));guide.setPointerCapture=capture;
    })()`);
    const drawn=await config();assert.equal(drawn.line.length,4);assert.equal(drawn.edge,'draw');
    await click('drawLine');await click('cancelLine');assert.deepEqual((await config()).line,drawn.line);
    await pick('magnet');await click('end');assert.equal(await alpha(),255);
    await click('reverse');await click('start');assert.equal(await alpha(),255);
    await pick('zipper');await set('timeline',1.5);
    assert.ok(await maker(`(()=>{
        const g=cvs.getContext('2d'),x=cvs.width/2;
        return !g.getImageData(x,5,1,1).data[3]&&g.getImageData(x,cvs.height-10,1,1).data[3]===255;
    })()`),'zipper opens progressively');
    await click('end');assert.equal(await alpha(),0);
    await maker(`window.img2Data=${JSON.stringify(item)};window.name2='item.png';void 0`);
    await click('revealImage');await maker('MakerAPI.whenMatched()');await click('end');
    assert.equal(await alpha(),255);
    await click('revealImage');await maker('MakerAPI.whenMatched()');
    assert.ok(!('imgSrc2' in await config()));
    await pick('split');
    await maker(`(()=>{
        const r=guide.getBoundingClientRect();
        const event={button:0,pointerId:1,clientX:r.left+r.width*.37,clientY:r.top+r.height*.61};
        const capture=guide.setPointerCapture;guide.setPointerCapture=()=>{};
        guide.onpointerdown(event);guide.onpointerup(event);guide.setPointerCapture=capture;
    })()`);
    assert.equal((await config()).x,.37);assert.equal((await config()).y,.61);
    const seen=new Set();
    for(const [i,axis] of ['vertical','horizontal','diagonal','radial'].entries()){
        await set('axis',axis,'change');await set('sections',2*(i+1),'change');
        await set('timeline',1.3);
        const pixels=await sample();seen.add(pixels);
        await set('timeline',2);await set('timeline',1.3);assert.equal(pixels===await sample(),true);
    }
    assert.equal(seen.size,4);
    const turns=new Set();
    for(const motion of ['flat','tilt','rotate','fold']){
        await set('motion',motion,'change');await set('timeline',1.4);turns.add(await sample());
    }
    assert.equal(turns.size,4);
    await set('glow',75);await set('timeline',1.4);assert.equal(turns.has(await sample()),false);
    await set('easing','bounce','change');await set('duration',2,'change');
    await set('finish','repeat','change');await set('holdSeconds',.4,'change');
    await set('timeline',.91);const held=await sample();await set('timeline',1.1);
    assert.equal(held===await sample(),true);
    await click('restart');await until(()=>maker('+timeline.value>.1'),'playing');await click('runBtn');
    assert.ok((await maker('MakerAPI.runStressCheck()')).safe);
    await set('timeline',.5);const simultaneous=await sample();
    await set('stagger',40);await set('timeline',.5);const stepped=await sample();
    assert.equal(simultaneous===stepped,false);
    await click('syncAudio');await maker('MakerAPI.whenMatched()');await set('timeline',.5);
    assert.ok((await config()).syncAudio);assert.ok(await maker('meter.value>.2'));
    assert.equal(stepped===await sample(),false);
    await click('revealImage');await maker('MakerAPI.whenMatched()');
    const settings=await config();
    assert.equal(settings.imgSrc2,'img/item.png');
    report.cases.push('Draw and cancel, edges, shadow, zipper, magnetic join, reveal image, stagger and beat response');
    assert.equal(settings.sections,8);assert.equal(settings.glow,75);assert.equal(settings.finish,'repeat');
    report.cases.push('All poses, drag, directions, 2–8 sections, motion, light, hold, repeat and stress');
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
    await until(() => maker("!reference.hidden && !runBtn.disabled"), 'reference behind foreground');

    await delay(250); // Allow the project URL to resolve to its embedded copy.
    await maker('MakerAPI.whenMatched()');
    const old=await config();
    assert.equal(old.preset,'beams');
    for(const [key,value] of Object.entries(beams))assert.equal(old[key],value,key);
    await set('timeline',0);const original=await sample();
    await set('timeline',1.8);assert.equal(original===await sample(),false);
    await set('timeline',4.1);assert.equal(original===await sample(),true);
    await pick('open');await set('duration',.7,'change');
    const fgSettings=await config();
    assert.equal(fgSettings.preset,'open');
    await click('end');assert.equal(await alpha(),0);
    await js(editor, hub+".getElementById('globalApplyBtn').click()");
    await delay(200);
    report.cases.push('Legacy beam hydration, fade and foreground transparency');
    await js(editor, "openEffectInHub('fg:0')");
    await until(()=>js(editor,`!!${hub}.getElementById('toolFrame')?.contentWindow?.MakerAPI`),'reopen curtain');
    await until(()=>maker('!runBtn.disabled'),'curtain ready');
    await maker("MakerAPI.whenMatched()");
    assert.deepEqual(await config(),fgSettings);
    await js(editor,'closeEffectsHub(true);selectSlide(0)');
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
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'split')`);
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
    assert.equal(saved.slides[1].background.effect.engine,'diverge');
    assert.deepEqual(fg,fgSettings);assert.deepEqual(saved.slides[0].background.effect.config,settings);
    fs.writeFileSync(path.join(dir, 'player.html'), buildPortablePlayerHtml(root, saved));
    const portable = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    await portable.loadFile(path.join(dir, 'player.html'));
    await until(() => js(portable, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'portable ready');
    await js(portable,"document.getElementById('startBtn').click()");
    await delay(1500);
    assert.ok(await js(portable, "!!document.querySelector('canvas.layer-bg') && !!document.querySelector('canvas.layer-fg')"));
    assert.equal(await js(portable,`(()=>{const c=document.querySelector('canvas.layer-fg');return c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data[3]})()`),0);
    await js(portable, "document.getElementById('nextBtn').click()"); await until(() => js(portable, "document.getElementById('posLabel').textContent === '2'"), 'portable next');
    await js(portable, "document.getElementById('prevBtn').click()"); await delay(1200);
    report.cases.push('Portable file playback: both placements, inherited background, navigation, zero network');
    assert.deepEqual(errors, []); assert.deepEqual(network, []);
    fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify({ ...report, errors, network }, null, 2));
    console.log('SPLIT_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
