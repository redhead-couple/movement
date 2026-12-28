// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_STORY_BROWSER=1 node --test tests/photo-story.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_STORY_FIXTURE;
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
    setTimeout(() => { console.error('STORY_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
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
    const fgSettings={images:['img/item.png','img/item.png'],interval:2,transDuration:.7,transition:'wipe-left',fit:'cover'};
    const flow={schemaVersion:2,title:'Story',openingImage:'large.png',defaultBeatSeconds:8,slides:[
        {id:'first',seconds:5,text:'Slide',transition:'none',background:{src:'large.png'},
         foregroundLayers:[{name:'Classic',src:'item.png',effect:{enabled:true,engine:'slideshow',config:fgSettings}}],audioLayers:[{src:"voice.wav",volume:1}]},
        {id:'second',seconds:30,text:'After',transition:'none',background:{src:'item.png'},foregroundLayers:[],audioLayers:[]}
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'slide')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Photo Story')`;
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
    const watchSound=run=>run(`(()=>{
        window.starts=[];
        const start=AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start=function(...args){
            window.starts.push([this.buffer.duration,this.buffer.getChannelData(0).some(x=>x!==0)]);
            return start.apply(this,args);
        };
    })()`);

    await watchSound(maker);
    await maker(`window.fileNames=['large.png','item.png','item.png'];
        window.localImages=[${JSON.stringify(large)},${JSON.stringify(item)},${JSON.stringify(item)}];
        window.buildList();MakerAPI.whenMatched()`);
    await until(()=>maker('!runBtn.disabled && speech.duration===2'),'pictures and narration');
    const initial=await config();
    assert.equal(initial.duration,4);assert.equal(initial.preset,'storybook');assert.equal(initial.holdLast,true);
    assert.equal(initial.sound.kind,'page');
    for(const key of ['classic','cinematic','album','memories','storybook']){
        await set('preset',key,'change');assert.equal((await config()).preset,key);
    }
    // The same renderer must handle every pair choice, including consecutive
    // changes between different matte fields, with no external resources.
    const transitions=await maker(`(()=>{
        const change=document.getElementById('change'),timeline=document.getElementById('timeline');
        const frames=new Set();
        for(const opt of change.options){
            change.value=opt.value;change.dispatchEvent(new Event('change'));
            timeline.value=.88;timeline.dispatchEvent(new Event('input'));
            const mini=document.createElement('canvas');mini.width=40;mini.height=30;
            mini.getContext('2d').drawImage(cvs,0,0,40,30);frames.add(mini.toDataURL());
        }
        return frames.size;
    })()`);
    assert.ok(transitions>=17);
    await set('zoom',138);
    await maker(`(()=>{
        const r=cvs.getBoundingClientRect(),capture=cvs.setPointerCapture;
        cvs.setPointerCapture=()=>{};
        const point=x=>({button:0,pointerId:2,clientX:r.left+r.width*x,clientY:r.top+r.height*.5});
        cvs.onpointerdown(point(.5));cvs.onpointermove(point(.6));cvs.onpointerup();
        cvs.setPointerCapture=capture;
    })()`);
    assert.ok(Math.abs((await config()).shots[0].x-.1)<.001);
    await click('right');assert.equal((await config()).shots[1].zoom,1.38);
    await click('left');await maker('MakerAPI.whenMatched()');
    await set('change','ink','change');
    await click('reverse');await maker('MakerAPI.whenMatched()');
    assert.equal((await config()).shots[1].transition,'ink');
    await click('reverse');await maker('MakerAPI.whenMatched()');
    assert.equal((await config()).shots[0].transition,'ink');
    await set('seconds',2,'change');assert.ok((await config()).duration>4);
    await click('autoTime');await click('listen');
    await until(()=>maker('speech.currentTime>.35&&+timeline.value>.25'),'listen');
    await click('mark');await click('listen');
    assert.ok((await config()).shots[0].weight<1);
    await click('autoTime');
    await click('changePreview');await until(()=>maker('starts.length>0'),'page sound');
    await click('start');
    const sample=()=>maker('cvs.toDataURL()');
    const first=await sample();
    await set('timeline',.92);const ink=await sample();assert.ok(ink!==first);
    await set('timeline',2);await set('timeline',.92);assert.ok(ink===await sample());
    await click('end');assert.ok(await sample()!==first);
    await click('start');
    // Exercise the optional controls on a previously saved v1 story, then
    // verify the exported project uses the same renderer as the preview.
    const plain=await config();
    await maker('MakerAPI.loadEditConfig('+JSON.stringify(plain)+');MakerAPI.whenMatched()');
    assert.deepEqual(await config(),plain);
    await until(()=>maker("waveHint.textContent.includes('narration')&&!waveHint.textContent.includes('Reading')"),'offline waveform');
    await maker(`(()=>{
        const handle=document.querySelector('.boundary'),r=wave.getBoundingClientRect();
        const capture=handle.setPointerCapture;handle.setPointerCapture=()=>{};
        handle.onpointerdown({button:0,pointerId:2});handle.onpointermove({clientX:r.left+.25*r.width});
        handle.onpointerup();handle.setPointerCapture=capture;
    })()`);
    const adjusted=await config();
    assert.equal(adjusted.duration,4);
    assert.ok(Math.abs(adjusted.shots[0].weight-.75)<.001);
    assert.ok(Math.abs(adjusted.shots[2].weight-1)<.001);
    await set('startDelay',.25,'change');await click('fitSlide');
    assert.equal((await config()).duration,4.75);
    assert.deepEqual((await config()).shots,adjusted.shots);
    await set('transition','smart','change');
    await maker("document.querySelector('.thumb').click()");
    await click('camStart');const poseA=await sample();
    await click('camEnd');await set('zoom',215);
    assert.notEqual((await sample())===poseA,true);
    await click('camReverse');assert.equal((await config()).shots[0].zoom,2.15);
    await click('camReverse');assert.equal((await config()).shots[0].cameraEnd.zoom,2.15);
    await click('camStart');
    await set('caption','<Photo> & a quiet morning');
    assert.ok((await sample())!==poseA);
    await set('captionStyle','paper','change');await set('captionPosition','top','change');await click('captionFade');
    await click('duplicate');await maker('MakerAPI.whenMatched()');
    assert.deepEqual((await config()).shots[0],(await config()).shots[1]);
    await click('replacePicture');
    await maker("replaceStoryPicture('item.png',localImages.at(-1));MakerAPI.whenMatched()");
    assert.equal((await config()).images[1],'img/item.png');
    assert.deepEqual((await config()).shots[0],(await config()).shots[1]);
    await set('caption','A new picture');
    await set('pictureFit','contain','change');const bars=await sample();
    await set('pictureFit','blur','change');assert.ok((await sample())!==bars);
    await maker("(()=>{const ask=window.confirm;window.confirm=()=>true;applyAll.click();window.confirm=ask;})()");
    const copied=await config();
    assert.equal(copied.shots[0].caption,'<Photo> & a quiet morning');
    assert.equal(copied.shots[2].frameFit,'blur');
    assert.equal(copied.shots[2].weight,adjusted.shots[1].weight);
    // Repeated filenames still represent distinct shots with independent settings.
    const removeAt = i=>maker(`document.querySelectorAll('.removeThumb')[${i}].click();MakerAPI.whenMatched()`);
    const restore = ()=>maker("document.getElementById('undoRemove').click();MakerAPI.whenMatched()");
    assert.equal(await maker("document.querySelectorAll('.removeThumb').length"),copied.images.length);
    const corners=await maker(`Array.from(document.querySelectorAll('.removeThumb'),b=>{
        const r=b.getBoundingClientRect(),thumb=b.previousElementSibling.getBoundingClientRect();
        return {label:b.getAttribute('aria-label'),text:b.textContent,width:r.width,top:r.top-thumb.top,right:thumb.right-r.right};
    })`);
    corners.forEach((b,i)=>{
        assert.ok(b.label.includes('picture '+(i+1)+' ')&&b.text==='×',JSON.stringify(b));
        assert.ok(Math.round(b.width)>=24&&b.right>=0&&b.right<10&&b.top>=0&&b.top<10,JSON.stringify(b));
    });
    const revealed=await maker(`(()=>{
        const bar=document.querySelector('.sidebar'),panel=document.getElementById('picturePanel');
        bar.scrollTop=0;
        document.querySelectorAll('.thumb')[3].click();
        const bounds=bar.getBoundingClientRect(),box=panel.getBoundingClientRect();
        return {offset:box.top-bounds.top,scroll:bar.scrollTop,max:bar.scrollHeight-bar.clientHeight,
            fits:document.getElementById('remove').getBoundingClientRect().bottom<=bounds.bottom,
            heading:document.getElementById('selected').textContent};
    })()`);
    assert.equal(revealed.heading,'Picture 4');
    assert.ok(revealed.fits&&revealed.scroll>0&&revealed.offset>=0&&(revealed.offset<=12||revealed.scroll>=revealed.max-1),JSON.stringify(revealed));
    // In a short pane the section can be taller than the visible sidebar.
    const offset=await maker(`(()=>{
        const bar=document.querySelector('.sidebar'),panel=document.getElementById('picturePanel');
        bar.style.height='320px';bar.scrollTop=bar.scrollHeight;
        document.querySelectorAll('.thumb')[3].click();
        const top=panel.getBoundingClientRect().top-bar.getBoundingClientRect().top;
        bar.style.height='';
        return top;
    })()`);
    assert.ok(Math.abs(offset-10)<1,'Picture settings should align near the top, got '+offset);
    await removeAt(1);
    assert.ok(await maker("!document.getElementById('undoRemove').hidden"));
    assert.equal(await maker("document.getElementById('selected').textContent"),'Picture 3');
    const fewer=await config();
    assert.deepEqual(fewer.shots,copied.shots.filter((_,i)=>i!==1));
    assert.deepEqual(fewer.images,copied.images.filter((_,i)=>i!==1));
    await click('remove');await maker('MakerAPI.whenMatched()');
    assert.equal((await config()).shots.length,2);
    await restore();assert.deepEqual(await config(),fewer);
    await restore();assert.deepEqual(await config(),copied);
    assert.ok(await maker("document.getElementById('undoRemove').hidden"));
    assert.equal(await maker("document.getElementById('caption').value"),'A new picture');
    report.cases.push('Corner and sidebar removal, repeated pictures, undo, and picture controls in view');
    await maker("document.querySelector('.thumb').click()");
    await set('pictureFit','cover','change');await set('change','','change');
    await set('opening','dark','change');await click('start');
    assert.deepEqual(await maker("Array.from(cvs.getContext('2d').getImageData(4,4,1,1).data)"),[0,0,0,255]);
    await set('closing','fade','change');await click('end');
    assert.equal(await maker("cvs.getContext('2d').getImageData(4,4,1,1).data[3]"),0);
    report.cases.push('v1 compatibility, waveform drag, fit, camera, captions, copy, replace, smart transitions and fades');
    const settings=await config();
    report.cases.push('Presets, duration, reverse, reorder, speech marks, sound, scrub and preview');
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
    await until(() => maker("!legacy.hidden && !runBtn.disabled"), 'original slideshow editor');

    await delay(250); // Allow the project URL to resolve to its embedded copy.
    assert.deepEqual(await config(),fgSettings);
    assert.ok(await maker("document.getElementById('undoRemove').hidden"));
    await removeAt(0);await removeAt(0);
    assert.equal((await config()).images.length,0);
    assert.ok(await maker("!document.getElementById('undoRemove').hidden"));
    await restore();await restore();
    assert.deepEqual(await config(),fgSettings);
    await js(editor,'closeEffectsHub(true);selectSlide(0)');
    report.cases.push('Legacy slideshow and new story round trip');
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
    await watchSound(code=>js(portable,code));
    await js(portable,"document.getElementById('startBtn').click()");
    await delay(1500);
    assert.ok(await js(portable, "!!document.querySelector('canvas.layer-bg') && !!document.querySelector('canvas.layer-fg')"));
    // Manual next is an instant jump. Only timed playback runs a transition.
    await until(() => js(portable, "document.getElementById('posLabel').textContent === '2'"), 'portable autoplay');
    assert.ok(await js(portable,"starts.some(x=>x[0]<1&&x[1])"),'offline page sound');
    await js(portable, "document.getElementById('prevBtn').click()"); await delay(1200);
    report.cases.push('Portable file playback: both placements, navigation, zero network');
    assert.deepEqual(errors, []); assert.deepEqual(network, []);
    fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify({ ...report, errors, network }, null, 2));
    console.log('STORY_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack,report,errors); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
