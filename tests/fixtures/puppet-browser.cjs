// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_PUPPET_BROWSER=1 node --test tests/puppet.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_PUPPET_FIXTURE;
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
    setTimeout(() => { console.error('PUPPET_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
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
    const fgSettings={imgSrc:'img/item.png',preset:'wag',duration:4,flex:90};
    const flow={schemaVersion:2,title:'Puppet',openingImage:'large.png',defaultBeatSeconds:8,slides:[
        {id:'first',seconds:5,text:'Slide',transition:'none',background:{src:'large.png'},
         foregroundLayers:[{name:'Classic',src:'item.png',effect:{enabled:true,engine:'puppet',config:fgSettings}}],audioLayers:[{src:"voice.wav",volume:1}]},
        {id:'second',seconds:30,text:'After',transition:'none',background:{src:'item.png'},foregroundLayers:[],audioLayers:[]}
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'slide')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Puppet & Pose')`;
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
    await until(()=>maker("cvs.width>660 && !!window.name1 && !runBtn.disabled && !syncAudio.disabled"),'linked picture and narration');
    const preset=p=>maker("document.querySelector('[data-preset="+p+"]').click()");
    assert.equal((await config()).duration,4);
    const sample=()=>maker(`(()=>{const c=document.createElement('canvas');c.width=120;c.height=90;
        c.getContext('2d').drawImage(cvs,0,0,120,90);return c.toDataURL();})()`);
    const drag=(x,y,u,v)=>maker(`(()=>{
        const r=guide.getBoundingClientRect(),capture=guide.setPointerCapture;
        const e=(x,y)=>({button:0,pointerId:7,clientX:r.left+r.width*x,clientY:r.top+r.height*y,type:'pointerup'});
        guide.setPointerCapture=()=>{};guide.onpointerdown(e(${x},${y}));
        for(let i=1;i<=18;i++)guide.onpointermove(e(${x}+(${u}-${x})*i/18,${y}+(${v}-${y})*i/18));
        guide.onpointerup(e(${u},${v}));guide.setPointerCapture=capture;
        return MakerAPI.whenMatched();
    })()`);
    for(const key of ['nod','bounce','wag','flap','breathe','wave']){
        await preset(key);assert.equal((await config()).preset,key);
    }
    await click('setup');await drag(.59,.32,.49,.32);
    await click('start');const before=await sample();await click('end');assert.notEqual((await sample())===before,true);
    await click('addPose');assert.equal((await config()).poses.length,3);
    await set('angle',19);await set('radius',80);
    const poses=(await config()).poses;
    await click('reverse');assert.deepEqual((await config()).poses,poses.slice().reverse());
    await click('reverse');await click('removePose');await click('undo');
    assert.deepEqual((await config()).poses,poses);
    await click('addFixed');await drag(.2,.85,.2,.8);
    await click('addMove');await drag(.26,.58,.26,.51);
    assert.equal((await config()).pins[3].joint,2);
    await click('deletePin');await click('undo');
    await click('paint');await drag(.46,.28,.47,.6);
    const mask=(await config()).mask;assert.equal(mask.length,81);
    assert.ok(mask[25].includes('1')&&!mask[25].slice(41).includes('1'));
    await click('erase');await drag(.46,.28,.46,.35);await click('clearMask');await click('doneMask');
    assert.equal((await config()).mask.length,0);
    await click('record');await drag(.26,.51,.33,.39);
    assert.ok((await config()).poses.length>=10);
    await set('joint',0,'change');await set('mode','once','change');await set('mode','repeat','change');await click('untilEnd');
    await set('startDelay',.15,'change');await set('cycle',1.4,'change');
    await maker(`(()=>{
        const w=cvs.width;
        for(let i=0;i<90;i++)for(const id of ['strength','ease','flex','follow','radius']){
            const input=document.getElementById(id);input.value=i===89?input.max:i;input.dispatchEvent(new Event('input'));
        }
        if(cvs.width!==w)throw Error('Rebuilt canvas');
        return MakerAPI.whenMatched();
    })()`);
    await click('syncAudio');await until(()=>maker('!MakerAPI.analyzingAudio'),'rhythm map');
    assert.ok((await config()).rhythm,await maker('audioHint.textContent'));
    await click('restart');await click('restart');await until(()=>maker("+timeline.value>.3"),'playing');
    await click('runBtn');await set('timeline',.66);const mid=await sample();
    await set('timeline',1.1);await set('timeline',.66);assert.equal(mid===await sample(),true);
    await click('setup');await set('pinSelect',1,'change');
    await click('jointAdd');await drag(.55,.44,.57,.42);
    assert.ok(Math.abs((await config()).pins[1].bend.x-.57)<.001);
    await click('jointFlip');assert.ok((await config()).pins[1].flip);await click('jointFlip');
    await click('end');await click('ghost');assert.ok(await maker('!ghostView.hidden&&ghostView.width===cvs.width'));
    await click('start');assert.ok(await maker('ghostView.hidden'));
    await set('poseHold',.12,'change');await set('poseSpeed','2','change');
    await set('pinRate','1.5','change');await set('pinDelay',.2,'change');await click('seamless');
    const timed=await config();
    assert.deepEqual(timed.timing[0],{hold:.12,speed:2});assert.equal(timed.pins[1].rate,1.5);assert.equal(timed.pins[1].delay,.2);
    assert.ok(timed.seamless);
    await click('reverse');await click('reverse');assert.deepEqual((await config()).timing,timed.timing);
    await click('mirror');const mirrored=await config();assert.equal(mirrored.pins.at(-1).mirror,1);
    assert.ok(Math.abs(mirrored.pins.at(-1).bend.x-.43)<.001);
    await click('mirror');assert.equal((await config()).pins.at(-1).mirror,undefined);await click('undo');
    await click('protect');await drag(.15,.21,.19,.38);await click('doneMask');
    assert.ok((await config()).protect.some(row=>row.includes('1')));
    await set('templateName','Offline wave');await click('saveTemplate');
    assert.equal(await maker("document.getElementById('templateList').value"),'Offline wave');
    await click('reset');await click('useTemplate');
    assert.deepEqual((await config()).pins,mirrored.pins);assert.ok(!(await config()).rhythm);
    await click('undo');await click('undo');assert.ok((await config()).rhythm);
    await click('restart');assert.ok(await maker('ghostView.hidden'));await click('start');
    report.cases.push('IK, ghost, protection, timing, linked pins, smooth loop and reusable motion templates');
    const stress=await maker(`(async()=>{
        const {mount}=await import(new URL('effects/puppet-engine.js',document.baseURI).href);
        const image=document.createElement('canvas');image.width=4000;image.height=3000;
        image.getContext('2d').drawImage(cvs,0,0,4000,3000);
        const pins=Array.from({length:12},(_,i)=>({x:.15+.23*(i%4),y:.18+.30*Math.floor(i/4),radius:100,fixed:i===0,joint:0}));
        const poses=Array.from({length:32},(_,i)=>pins.map((p,k)=>k?{a:Math.sin(i/5)*32,x:.03,y:0}:null));
        const opts={imgSrc:'cached',preloadedImages:new Map([['cached',image]]),pins,poses,puppetPreview:true,
            strength:150,ease:100,flex:100,follow:100,cycle:5,mask:Array(81).fill('1'.repeat(81))};
        const controllers=Array.from({length:2},()=>{
            const c=document.createElement('canvas');return mount(c,c.getContext('2d',{willReadFrequently:true}),opts);
        });
        const pixels=controllers.map(c=>c.inspect().pixels);
        const t=performance.now();
        for(let i=0;i<25;i++)for(const c of controllers)c.seek(i/30);
        const ms=(performance.now()-t)/25;
        controllers.forEach(c=>{c();c();});
        image.width=image.height=1;
        return {pixels,ms,released:controllers.every(c=>!c.inspect().pixels)};
    })()`);
    assert.ok(stress.released&&stress.pixels.every(n=>n>0&&n<=2073600));
    console.log('PUPPET_STRESS',stress);report.cases.push(stress);
    const settings=await config();
    report.cases.push('Pins, poses, smart brush, recording, joint rotation, rapid changes and offline audio sync');
    await js(editor, "document.getElementById('effects-iframe').contentDocument.getElementById('globalApplyBtn').click()");
    await delay(200);
    assert.deepEqual((await js(editor, 'generateFinalJSON()')).slides[0].background.effect.config, settings);
    await js(editor, "openEffectInHub('bg')");
    await until(() => js(editor, `!!document.getElementById('effects-iframe').contentDocument?.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'hub maker');
    await until(() => maker("!document.querySelector('#runBtn').disabled"), 'reopened');
    await delay(250);await maker('MakerAPI.whenMatched()');
    assert.deepEqual(await config(),settings);
    assert.equal(await maker("document.getElementById('templateList').value"),'Offline wave');
    await click('deleteTemplate');await click('deleteTemplate');
    assert.equal(await maker("document.getElementById('templateList').value"),'');

    await js(editor, "document.getElementById('effects-iframe').contentDocument.getElementById('globalApplyBtn').click()");
    await delay(200);
    await js(editor, "openEffectInHub('fg:0')");
    await until(() => js(editor, `!!${hub}.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'foreground');
    await until(() => maker("!reference.hidden && !runBtn.disabled"), 'foreground preview');

    await delay(250); // Allow the project URL to resolve to its embedded copy.
    assert.equal((await config()).preset,'wag');assert.equal((await config()).flex,90);
    await js(editor,'closeEffectsHub(true);selectSlide(0)');
    report.cases.push('Puppet background and foreground round trip');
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
    console.log('PUPPET_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack,report,errors); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
