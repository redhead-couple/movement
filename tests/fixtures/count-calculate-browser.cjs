// Exercise the real Hub and portable playback in a disposable workspace.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml, createPortableProjectZip } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_ADDING_ITEMS_FIXTURE;
if (!fixture || !path.isAbsolute(fixture) || fs.existsSync(fixture)) throw Error('Expected a new absolute fixture directory');
fs.mkdirSync(fixture, { recursive: true });
for (const name of ['userData', 'documents', 'downloads']) { const dir = path.join(fixture, name); fs.mkdirSync(dir); app.setPath(name, dir); }
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');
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
    setTimeout(() => { console.error('COUNT_CALCULATE_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Numbers Test')");
    const dir = path.join(storageRoot, 'Numbers Test', 'throws'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
    const large = await js(library, `(() => {
        const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
        const g = c.getContext('2d'); g.fillStyle = '#172d45'; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#213d56'; for (let i = 0; i < 8; i++) g.fillRect(i * 1000, 0, 450, 720);
        const result = c.toDataURL('image/png'); c.width = c.height = 1; return result;
    })()`);
    fs.writeFileSync(path.join(dir, 'img/large.png'), Buffer.from(large.split(',')[1], 'base64'));
    const item = await js(library, `(() => {
        const c = document.createElement('canvas'); c.width = c.height = 256;
        const g = c.getContext('2d'); g.fillStyle = '#ffb454'; g.beginPath(); g.arc(128,128,110,0,Math.PI*2); g.fill();
        g.fillStyle = '#fff0d4'; g.fillRect(70,70,30,30); return c.toDataURL();
    })()`);
    fs.writeFileSync(path.join(dir, 'img/item.png'), Buffer.from(item.split(',')[1], 'base64'));
    const flow = {schemaVersion: 2, title: 'Numbers', defaultBeatSeconds: 7, slides: [
        {id:'first', seconds:7, transition:'none', background:{src:'large.png'}, foregroundLayers:[], audioLayers:[]},
        {id:'plain', seconds:7, transition:'none', background:{src:'large.png'}, foregroundLayers:[], audioLayers:[]}
    ]};
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'throws')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Count & Calculate')`;
    await until(() => js(editor, '!!'+button), 'Hub effect');
    await js(editor, button+'.click()');
    const makerPath = "document.getElementById('effects-iframe').contentDocument.getElementById('toolFrame').contentWindow";
    await until(() => js(editor, `!!document.getElementById('effects-iframe').contentDocument?.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'hub maker');
    const maker = code => js(editor, `${makerPath}.eval(${JSON.stringify(code)})`);
    await delay(600);
    const config = () => maker("MakerAPI.getExportJSON().config");
    assert.equal((await config()).lesson.seconds,7);
    assert.equal(await maker("document.getElementById('samples').children.length"),9);
    await maker(`{
        const set = (id,value,event='change')=>{
            const el=document.getElementById(id); el.value=value; el.dispatchEvent(new Event(event));
        };
        set('mode','free');set('mode','divide');set('first',13);set('second',3);
        set('object','custom');set('arrange','rows');
        set('mode','free');set('mode','divide');
        const c=MakerAPI.getExportJSON().config;
        MakerAPI.loadEditConfig({...c,imgSrc2:'img/item.png',preloadedData2:${JSON.stringify(item)}});
    }`);
    await delay(350);
    const expected = await config();
    assert.equal(expected.imgSrc2,'img/item.png');
    assert.equal(expected.lesson.mode,'divide');
    assert.equal(expected.lesson.a,13);
    assert.equal(expected.lesson.b,3);
    assert.equal(expected.lesson.layout,'rows');
    assert.equal(expected.lesson.object,'custom');
    const seek = t=>maker(`(() => {
        const el=document.getElementById('timeline'); el.value=${t}; el.dispatchEvent(new Event('input'));
        return document.getElementById('clock').textContent;
    })()`);
    const midpoint=await seek(3);
    assert.ok(midpoint!==await seek(7));
    assert.ok(midpoint===await seek(3));
    await js(editor, "document.getElementById('effects-iframe').contentDocument.getElementById('globalApplyBtn').click()");
    await delay(200);
    const initial = await js(editor, 'generateFinalJSON()');
    assert.deepEqual(initial.slides[0].background.effect.config,expected);
    await js(editor,"openEffectInHub('bg')");
    await until(() => js(editor, `!!document.getElementById('effects-iframe').contentDocument?.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'hub maker');
    await delay(600);
    assert.deepEqual(await config(),expected);
    report.cases.push('Hub lesson timing, custom image, seek, apply and reopen');
    // Real multi-file input, WAV decoding, IndexedDB, clip selection and Apply.
    const recordings = Array.from({length:14},(_,i)=>{
        const bytes=Buffer.alloc(44+4800*2);
        bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
        bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);
        bytes.writeUInt32LE(24000,24);bytes.writeUInt32LE(48000,28);
        bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);
        bytes.writeUInt32LE(bytes.length-44,40);
        for(let j=0;j<4800;j++)bytes.writeInt16LE(Math.round(10000*Math.sin(j*(.06+i*.01))),44+j*2);
        return bytes.toString('base64');
    });
    await maker("document.getElementById('speakNumbers').click()");
    await delay(100);
    await maker("document.getElementById('newPack').click()");
    await until(()=>maker("document.getElementById('packDialog').open"),'pack dialog');
    const upload=await maker(`(async()=>{
        const input=document.getElementById('clipFiles'), files=new DataTransfer();
        const clips=${JSON.stringify(recordings)};
        clips.forEach((b,i)=>files.items.add(new File([Uint8Array.from(atob(b),c=>c.charCodeAt(0))],(i+1)+'.wav',{type:'audio/wav'})));
        input.files=files.files;await input.onchange();
        const message=document.getElementById('packMessage').textContent;
        document.getElementById('packName').value='Classroom';
        document.querySelector('#clipList button').click();
        await document.getElementById('savePack').onclick();
        return [message,document.getElementById('speechNotice').textContent];
    })()`);
    assert.deepEqual(upload,['14 loaded.','']);
    const inMaker=await config();
    assert.equal(Object.keys(inMaker.lesson.voice.clips).length,13);
    assert.equal(inMaker.lesson.voice.name,'Classroom');
    await js(editor, "document.getElementById('effects-iframe').contentDocument.getElementById('globalApplyBtn').click()");
    await until(()=>js(editor,"!!generateFinalJSON().slides[0].background.effect?.config?.lesson?.voice"),'audio applied');
    const saved=await js(editor,'generateFinalJSON()');
    const lesson=saved.slides[0].background.effect.config.lesson;
    assert.ok(saved.slides[0].seconds>7,'Room for the speech');
    assert.equal(fs.readdirSync(path.join(dir,'speech')).length,13);
    for(const clip of Object.values(lesson.voice.clips)){
        assert.match(clip.src,/^speech\/voice-[0-9a-f]{64}\.wav$/);
        assert.ok(fs.existsSync(path.join(dir,clip.src)));
    }
    await js(editor,"openEffectInHub('bg')");
    await until(() => js(editor, `!!document.getElementById('effects-iframe').contentDocument?.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'voice reopen');
    await delay(500);
    assert.deepEqual((await config()).lesson,lesson);
    const resave=await maker(`(async()=>{
        const el=id=>document.getElementById(id);
        el('editPack').click();
        await new Promise(r=>setTimeout(r,60));
        await el('savePack').onclick();
        return el('packDialog').open?el('packMessage').textContent:'saved';
    })()`);
    assert.equal(resave,'saved');
    await maker("document.getElementById('first').value=14;document.getElementById('first').dispatchEvent(new Event('change'))");
    assert.equal(Object.keys((await config()).lesson.voice.clips).length,14,'Reuse the extra recording from IndexedDB');
    report.cases.push('Saved pack, pruned unused clips, voice timeline and reusable library');
    const archive=createPortableProjectZip({applicationRoot:root, projectRoot:dir, projectId:'throws',
        flow:saved,serializedFlow:JSON.stringify(saved),destinationPath:path.join(fixture,'voice.zip')});
    assert.equal(archive.mediaCount,15,'13 WAV recordings plus the item and background images');
    fs.writeFileSync(path.join(dir, 'flow.json'),JSON.stringify(saved));
    const overview=await js(editor,`movementDesktop.getProjectMediaOverview(${JSON.stringify(workspace.id)},'throws')`);
    assert.equal(overview.media.speech.filter(x=>x.references.length).length,13);
    assert.deepEqual(overview.missing.speech,[]);
    report.cases.push('Voice media protected from cleanup and included in offline ZIP');
    fs.writeFileSync(path.join(dir, 'player.html'), buildPortablePlayerHtml(root, saved));
    const portable = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    await portable.loadFile(path.join(dir, 'player.html'));
    await until(() => js(portable, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'portable ready');
    // Record the displayed counter as well as rendered pixels, independently
    // of the compositor. Keep all original Canvas drawing calls intact.
    await js(portable, `{
        window.sharedCounts=new Set();window.played=[];
        const play=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){
            const result=play.call(this);
            if(this.src.includes('voice-'))result.then(()=>played.push(this.src),err=>played.push(err.name));
            return result;
        };
        const original=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(label,...args){
            if(this.canvas.matches('.layer-bg') && /^\\d+ shared$/.test(label))sharedCounts.add(label);
            return original.call(this,label,...args);
        };
        document.getElementById('startBtn').click();
    }`);
    assert.equal(await js(portable,"document.getElementById('playPauseBtn').textContent"),'Pause',
        'Start must respond to a single click as soon as it is enabled');
    await delay(1400);
    const bounds = await js(portable, `(() => {
        const {x,y,width,height}=document.querySelector('canvas.layer-bg').getBoundingClientRect();
        return {x:Math.round(x),y:Math.round(y),width:Math.round(width),height:Math.round(height)};
    })()`);
    // Hidden windows may return a cached compositor frame on the first capture.
    const snapshot=async name=>{
        portable.webContents.invalidate();
        await delay(120);
        const shot=await portable.webContents.capturePage(bounds);
        fs.writeFileSync(path.join(fixture,name+'.png'),shot.toPNG());
        return shot.toBitmap();
    };
    await portable.webContents.capturePage(bounds);
    const early=await snapshot('early');
    await delay(1650);
    const later=await snapshot('later');
    report.player=await js(portable,"({hidden:document.hidden, counts:[...sharedCounts],played:[...played]})");
    assert.ok(report.player.counts.length>1,'The player counter should advance');
    assert.ok(report.player.played.length>=2,'Portable audio should play in sequence');
    await until(()=>js(portable,"played.length>=13"),'all shared numbers');
    report.player.played=await js(portable,"[...played]");
    assert.equal(report.player.played.length,13);
    report.player.played.forEach((src,i)=>assert.ok(src.endsWith(lesson.voice.clips[i+1].src),'Spoken number '+(i+1)));
    assert.ok(!early.equals(later),'The portable lesson should animate');
    let pixels=0;
    for(let i=0;i<later.length;i+=4){
        if(later[i]===84&&later[i+1]===180&&later[i+2]===255)pixels++;
    }
    assert.ok(pixels>100,'The saved custom item should be visible');
    await js(portable, "document.getElementById('nextBtn').click()"); await until(() => js(portable, "document.getElementById('posLabel').textContent === '2'"), 'portable next');
    await js(portable, "document.getElementById('prevBtn').click()"); await delay(1200);
    report.cases.push('Portable playback and navigation offline');
    const beforeSet=await js(editor,'generateFinalJSON()');
    const questions=await maker(`(async()=>{
        const el=id=>document.getElementById(id);
        function set(id,v){el(id).value=v;el(id).dispatchEvent(new Event('change'));}
        if(el('speakNumbers').checked)el('speakNumbers').click();
        set('mode','add');set('first',3);set('second',4);set('seconds',1);
        set('arrange','ten');el('split').click();el('interactive').click();
        el('tryQuestion').click();
        const choices=[...document.querySelectorAll('#stage .count-question button')];
        choices.find(b=>b.textContent!=='7').click();
        const retry=document.querySelector('#stage [role=status]').textContent;
        choices.find(b=>b.textContent==='7').click();
        set('quantity',3);el('makeExercises').click();
        const n=el('exerciseList').children.length;
        el('nextExercise').click();
        const title=el('exerciseTitle').textContent;
        el('addExercises').click();
        return {n,title,retry};
    })()`);
    assert.equal(questions.n,3);
    assert.match(questions.title,/2 of 3/);
    assert.equal(questions.retry,'Try again');
    await until(()=>js(editor,'generateFinalJSON().slides.length===5'),'inserting a practice set');
    const generated=await js(editor,'generateFinalJSON()');
    assert.deepEqual(generated.slides[0],beforeSet.slides[0]);
    assert.deepEqual(generated.slides[4],beforeSet.slides[1]);
    generated.slides=generated.slides.slice(1,4);
    for(const slide of generated.slides){
        const q=slide.background.effect.config.lesson;
        assert.ok(q.interactive&&q.split&&q.layout==='ten'&&q.a+q.b<=10);
        assert.equal(slide.background.src,'large.png');
    }
    fs.writeFileSync(path.join(dir,'practice.html'),buildPortablePlayerHtml(root,generated));
    await portable.loadFile(path.join(dir,'practice.html'));
    await until(()=>js(portable,"document.getElementById('maxLabel')?.textContent==='3'&&!document.getElementById('startBtn').disabled"),'practice ready');
    await js(portable,"document.getElementById('startBtn').click()");
    await until(()=>js(portable,"document.querySelectorAll('.count-question button').length===3"),'practice choices');
    const q=generated.slides[0].background.effect.config.lesson;
    const pick=correct=>js(portable,`[...document.querySelectorAll('.count-question button')].find(b=>(b.textContent==='${q.a+q.b}')===${correct}).click()`);
    await pick(false);
    await delay(2600);
    assert.equal(await js(portable,"document.getElementById('posLabel').textContent"),'1');
    assert.equal(await js(portable,"document.querySelector('.count-question [role=status]').textContent"),'Try again');
    await pick(true);
    await until(()=>js(portable,"document.getElementById('posLabel').textContent==='2'"),'correct answer advances');
    await until(()=>js(portable,"!!document.querySelector('.count-question')"),'second question');
    await js(portable,"document.getElementById('nextBtn').click()");
    await until(()=>js(portable,"!document.querySelector('.count-question')"),'question cleanup after navigation');
    report.cases.push('Generator insertion, offline practice, retry, wait beyond duration, correct answer and cleanup');
    assert.deepEqual(errors, []); assert.deepEqual(network, []);
    fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify({ ...report, errors, network }, null, 2));
    console.log('COUNT_CALCULATE_BROWSER_OK ' + fixture); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
