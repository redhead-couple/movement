// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_SLIDE_BROWSER=1 node --test tests/slide-push.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_SLIDE_FIXTURE;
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
    setTimeout(() => { console.error('SLIDE_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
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
    for(let i=0;i<16000;i++)audio.writeInt16LE(Math.round(1600*Math.sin(i*.21)),44+2*i);
    fs.writeFileSync(path.join(dir,'speech/voice.wav'),audio);
    const fgSettings={imgSrc:'img/item.png',imgSrc2:'img/item.png',direction:'up',startDelay:.2,duration:1.5};
    const flow={schemaVersion:2,title:'Push',openingImage:'large.png',defaultBeatSeconds:8,slides:[
        {id:'first',seconds:3,text:'Slide',transition:'none',background:{src:'large.png'},
         foregroundLayers:[{name:'Classic',src:'item.png',effect:{enabled:true,engine:'slide',config:fgSettings}}],audioLayers:[{src:"voice.wav",volume:1}]},
        {id:'second',seconds:30,text:'After',transition:'none',background:{src:'item.png'},foregroundLayers:[],audioLayers:[]}
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'slide')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Slide & Push')`;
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
    await until(()=>maker("cvs.width>660 && !!window.name1"),'first picture ready');
    await maker(`window.img2Data=${JSON.stringify(item)};window.name2='item.png';window.run();MakerAPI.whenMatched()`);
    await until(()=>maker('!runBtn.disabled'),'both pictures');
    const pick=p=>maker("document.querySelector('[data-preset="+p+"]').click()");
    const sample=()=>maker('cvs.toDataURL()');
    const looks=new Set();
    for(const style of ['push','over','away','carousel','cube','cards','page','book','panorama']){
        await pick(style);await set('timeline',.91);looks.add(await sample());
    }
    assert.equal(looks.size,9);
    const assignClip=async run=>{
        await run(`(()=>{
            const bytes=Uint8Array.from(atob('${audio.toString("base64")}'),c=>c.charCodeAt(0));
            const dt=new DataTransfer();
            dt.items.add(new File([bytes],'tone.wav',{type:'audio/wav'}));
            const file=document.getElementById('soundFile');file.files=dt.files;file.dispatchEvent(new Event('change'));
        })()`);
        await until(()=>run("MakerAPI.getExportJSON().config.sound?.kind==='custom'"),'offline custom sound');
    };
    const watchSound=run=>run(`(()=>{
        window.starts=[];
        const start=AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start=function(...args){
            window.starts.push([this.buffer.duration,this.buffer.getChannelData(0).some(x=>x!==0)]);
            return start.apply(this,args);
        };
    })()`);
    const drawPath=run=>run(`(()=>{
        const $=id=>document.getElementById(id);
        $('drawPath').click();
        const pen=$('pathSurface'),r=pen.getBoundingClientRect();
        if(!r.width)throw Error('Entrance path is hidden');
        const point=(x,y)=>({button:0,pointerId:1,clientX:r.left+x*r.width,clientY:r.top+y*r.height});
        const capture=pen.setPointerCapture;pen.setPointerCapture=()=>{};
        pen.onpointerdown(point(.99,.51));pen.onpointermove(point(.72,.23));pen.onpointermove(point(.54,.32));
        pen.onpointerup(point(.5,.5));pen.setPointerCapture=capture;
        return pen.hidden;
    })()`);
    await set('join',31);await delay(80);assert.equal((await config()).join,31);
    await set('timeline',.9);const withJoin=await sample();
    await set('join',0);await delay(80);await set('timeline',.9);assert.ok(await sample()!==withJoin);
    assert.ok(await drawPath(maker));assert.equal((await config()).path.length,4);
    await click('end');const fullFrame=await sample();
    await set('distance',55);await click('end');assert.ok(await sample()!==fullFrame);
    assert.equal((await config()).distance,55);
    await set('distance',100);await click('clearPath');assert.ok(!(await config()).path);
    await set('timeline',.91);const sharp=await sample();
    await set('blur',70);await delay(90);await set('timeline',.91);assert.ok(await sample()!==sharp);
    await set('blur',0);await delay(90);
    await pick('page');await set('timeline',.8);const curled=await sample();
    await click('paper');await delay(90);await set('timeline',.8);assert.ok(await sample()!==curled);
    await click('paper');await delay(90);
    assert.equal((await config()).paper,1);
    report.cases.push('Nine presets, page curl, path, partial movement, motion blur and panorama seam');
    await watchSound(maker);
    for(const kind of ['page','swoosh','card']){
        await set('soundKind',kind,'change');await click('audition');
    }
    assert.ok(await maker("starts.length===3&&starts.every(x=>x[1])"));
    await set('soundKind','','change');
    const directions=new Set();
    await pick('push');
    for(const d of ['left','right','up','down','up-left','down-right','up-right','down-left']){
        await set('direction',d,'change');await set('timeline',.88);directions.add(await sample());
    }
    assert.equal(directions.size,8);
    await pick('page');await set('direction','left','change');await click('start');const start=await sample();
    await click('end');const end=await sample();assert.ok(start!==end);
    await click('reverse');assert.ok(end===await sample());await click('reverse');
    await click('pauseHalf');await set('timeline',.9);const hold=await sample();
    await set('timeline',1.12);assert.ok(hold===await sample());
    await set('finish','return','change');await click('end');assert.ok(start===await sample());
    await set('finish','half','change');await click('end');assert.ok(hold===await sample());
    await set('finish','stay','change');await click('align');await set('zoomPercent',165);
    await delay(120);
    const drag=()=>maker(`(()=>{
       const r=guide.getBoundingClientRect(),point=(x,y)=>({button:0,pointerId:1,clientX:r.left+r.width*x,clientY:r.top+r.height*y});
       const capture=guide.setPointerCapture;guide.setPointerCapture=()=>{};
       guide.onpointerdown(point(.25,.4));guide.onpointermove(point(.35,.65));guide.onpointermove(point(.45,.48));
       guide.onpointerup(point(.45,.48));guide.setPointerCapture=capture;
    })()`);
    await drag();await click('fit2');await set('zoomPercent',185);await delay(100);
    await drag();await click('align');
    const fit=await config();
    assert.equal(fit.zoom1,1.65);assert.equal(fit.zoom2,1.85);
    assert.ok(fit.offsetX1>.15&&fit.offsetX2>.15);
    await set('finish','half','change');await drag();await delay(140);
    assert.equal((await config()).stopAt,.3);
    await set('finish','stay','change');
    assert.ok(await maker("!!document.querySelector('#timing #startDelay')"));
    await until(()=>maker('speech.duration===2'),'local narration loaded');
    for(const [id,at] of [['markStart',.2],['markPause',.8],['markResume',1.4]]){
        await maker('speech.currentTime='+at);await click(id);
    }
    const timed=await config();assert.equal(timed.startDelay,.2);assert.ok(Math.abs(timed.pauseTime-.6)<.001);
    assert.ok(Math.abs(timed.hold-.6)<.001);assert.equal(timed.ease,'smooth');
    await click('listen');await until(()=>maker('speech.currentTime>.12&&!speech.paused&&+timeline.value>.06'),'speech preview');
    await click('listen');assert.ok(await maker('speech.paused'));
    await set('timeline',.43);const earlier=await sample();await set('timeline',1.52);await set('timeline',.43);
    assert.ok(earlier===await sample());
    await click('restart');await until(()=>maker('+timeline.value>.1'),'playing');await click('runBtn');
    assert.ok((await maker('MakerAPI.runStressCheck()')).safe);
    await set('camera','in','change');await set('zoomAmount',17);await set('blur',35);await delay(100);
    await assignClip(maker);await set('soundVolume',28);
    await click('audition');assert.ok(await maker("starts.at(-1)[0]===2&&starts.at(-1)[1]"));
    const settings=await config();assert.equal(settings.style,'page');
    assert.equal(settings.camera,'in');assert.equal(settings.zoomAmount,17);assert.equal(settings.blur,35);
    assert.equal(settings.sound.volume,28);assert.equal(settings.sound.kind,'custom');
    assert.equal(settings.slideVersion,1);assert.ok(settings.pauseTime>0);
    report.cases.push('All directions, alignment, sound, camera, half hold, return, reverse and stress');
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
    assert.deepEqual(await config(),fgSettings);
    await js(editor,'closeEffectsHub(true);selectSlide(1);openTransitionsHub()');
    const hubT="document.getElementById('transitions-iframe').contentDocument";
    const buttonT=hubT+".querySelector('[data-engine=slide-push]')";
    await until(()=>js(editor,"!!"+buttonT),'transition button');await js(editor,buttonT+'.click()');
    const transitionWindow=hubT+".getElementById('toolFrame').contentWindow";
    const ready=()=>js(editor,"!!"+transitionWindow+"?.MakerAPI");
    await until(ready,'transition maker');
    const transition=code=>js(editor,transitionWindow+".eval("+JSON.stringify(code)+")");
    await until(()=>transition("document.getElementById('hint').textContent.includes('Your slide pictures')"),'project transition pictures');
    assert.ok(await drawPath(transition));
    assert.equal((await transition("MakerAPI.getExportJSON().config.path.length")),4);
    await assignClip(transition);
    await transition(`(()=>{
        const ease=document.getElementById('ease');ease.value='out';ease.dispatchEvent(new Event('change'));
        document.getElementById('pauseHalf').click();
        const pos=document.getElementById('stopAt');pos.value='38';pos.dispatchEvent(new Event('input'));
        const el=document.getElementById('style');
        for(const style of ['push','over','away','cards','carousel','page','book','panorama','cube']){
            el.value=style;el.dispatchEvent(new Event('change'));MakerAPI.replay();
        }
        for(let i=0;i<8;i++)MakerAPI.replay();
    })()`);
    assert.equal(await transition("document.querySelectorAll('.slide-push-overlay').length"),1);
    const definition=await transition('MakerAPI.getExportJSON()');
    assert.equal(definition.config.sound.kind,'custom');
    assert.equal(definition.config.ease,'out');assert.equal(definition.config.stopAt,.38);
    assert.equal(definition.config.style,'cube');
    await js(editor,hubT+".getElementById('globalApplyBtn').click()");
    await delay(300);
    assert.deepEqual((await js(editor,'generateFinalJSON()')).slides[1].transitionDraft.config,definition.config);
    await js(editor,'openTransitionInHub()');await delay(450);await until(ready,'transition edit');
    assert.deepEqual(await transition('MakerAPI.getExportJSON()'),definition);
    await js(editor,'closeTransitionsHub();selectSlide(0)');
    report.cases.push('Legacy Slide and transition apply, rapid replay and edit');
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
    assert.equal(saved.slides[1].transitionDraft.engine,'slide-push');
    assert.deepEqual(fg,fgSettings);assert.deepEqual(saved.slides[0].background.effect.config,settings);
    fs.writeFileSync(path.join(dir, 'player.html'), buildPortablePlayerHtml(root, saved));
    const portable = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    await portable.loadFile(path.join(dir, 'player.html'));
    await until(() => js(portable, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'portable ready');
    await watchSound(code=>js(portable,code));
    await js(portable,"document.getElementById('startBtn').click()");
    await delay(1500);
    assert.ok(await js(portable, "!!document.querySelector('canvas.layer-bg') && !!document.querySelector('canvas.layer-fg')"));
    // Manual next is an instant jump. Only timed playback runs a transition.
    await until(() => js(portable, "document.getElementById('posLabel').textContent === '2'"), 'portable autoplay');
    await until(()=>js(portable,"!!document.querySelector('.slide-push-overlay')"),'portable transition painting');
    await until(()=>js(portable,"!document.querySelector('.slide-push-overlay')"),'portable transition cleaned up');
    assert.ok(await js(portable,"starts.filter(x=>x[0]===2&&x[1]).length>=2"),'custom audio in effect and transition');
    await js(portable, "document.getElementById('prevBtn').click()"); await delay(1200);
    report.cases.push('Portable file playback: both placements, inherited background, navigation, zero network');
    assert.deepEqual(errors, []); assert.deepEqual(network, []);
    fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify({ ...report, errors, network }, null, 2));
    console.log('SLIDE_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
