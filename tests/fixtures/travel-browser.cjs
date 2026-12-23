// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_TRAVEL_BROWSER=1 node --test tests/travel-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_TRAVEL_FIXTURE;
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
    setTimeout(() => { console.error('TRAVEL_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Travel Test')");
    const dir = path.join(storageRoot, 'Travel Test', 'travel'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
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
    fs.mkdirSync(path.join(dir,'audio'),{recursive:true});
    const wav=Buffer.alloc(8044);
    wav.write('RIFF');wav.writeUInt32LE(8036,4);wav.write('WAVEfmt ',8);
    wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
    wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);
    wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(8000,40);
    for(let i=0;i<4000;i++)wav.writeInt16LE(Math.round(1200*Math.sin(i*.27)),44+i*2);
    fs.writeFileSync(path.join(dir,'audio','welcome.wav'),wav);
    const flow = { schemaVersion: 2, title: 'Travel', openingImage: 'large.png', defaultBeatSeconds: 8, slides: [
        { id: 'both', seconds: 8, text: 'Two instances', transition: 'none', background: { src: 'large.png' },
            foregroundLayers: [{ name: 'Closing', src: 'item.png', effect: { enabled:true, engine:'travel',
                config:{kind:'walk',duration:4,points:[{x:.2,y:.3},{x:.8,y:.7}],imgSrc:'img/item.png' } } }], audioLayers: [] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'travel')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Travel & Routes')`;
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

    assert.equal((await config()).kind,'plane');
    assert.equal((await config()).duration,8);
    await set('startDelay',.5,'change');await click('fit');
    assert.equal((await config()).duration,7.5);
    await set('startDelay',0,'change');await set('duration',4,'change');
    assert.equal((await config()).fitSlide,false);
    await set('speed',2);assert.equal((await config()).duration,2);
    await click('fit');
    const results=await maker(`(()=>{
        const $=id=>document.getElementById(id),cfg=()=>MakerAPI.getExportJSON().config;
        const pick=name=>document.querySelector('[data-traveler="'+name+'"]').click();
        const set=(id,value,event='change')=>{$(id).value=value;$(id).dispatchEvent(new Event(event));};
        const pt=(x,y)=>{const r=guide.getBoundingClientRect();return {isPrimary:true,button:0,pointerId:2,clientX:r.left+x*r.width,clientY:r.top+y*r.height};};
        const tap=(x,y)=>{guide.onpointerdown(pt(x,y));guide.onpointerup(pt(x,y));};
        const capture=guide.setPointerCapture;guide.setPointerCapture=()=>{};
        tap(.17,.7);tap(.45,.32);set('stopName','Oak Hill','input');set('stopPause',1);tap(.85,.72);
        const original=cfg();
        $('draw').click();
        guide.onpointerdown(pt(.12,.22));
        for(let i=0;i<700;i++)guide.onpointermove(pt(.12+.75*i/700,.45+.3*Math.cos(i*.08)));
        guide.onpointerup(pt(.87,.4));
        const traced=cfg();
        $('undo').click();
        const restored=cfg();
        $('redo').click();if(!cfg().points.some(p=>p.via))throw Error('Redo lost stroke');
        $('undo').click();
        $('insert').click();tap(.3,.45);
        if(cfg().points.length!==4)throw Error('Insert did not split the route');
        $('bend').click();guide.onpointerdown(pt(.32,.45));guide.onpointermove(pt(.32,.26));guide.onpointerup(pt(.32,.26));
        if(!cfg().points.some(p=>p.bend))throw Error('Bend missing');
        $('undo').click();$('undo').click();
        const kinds=[];
        for(const k of ['plane','car','ship','train','walk','rocket','bike']){
            pick(k);set('timeline',3,'input');kinds.push(cfg().kind);
        }
        for(const marker of ['circle','none','pin','flag'])set('marker',marker);
        for(const line of ['solid','none','dotted','glow','footprints','dashed'])set('line',line);
        for(const id of ['world','space','treasure','walking','road'])set('preset',id);
        $('reverse').click();$('arrival').click();$('roundTrip').click();
        set('returnPause',.5);set('zoomIn',.6);set('zoomOut',1.3);
        $('stopList').children[1].click();set('vehicle','train');set('stopEffect','glow');
        set('sound','engine');
        for(let i=0;i<200;i++)set('zoom',1.1+(i%18)/10,'input');
        guide.setPointerCapture=capture;
        return {original,traced,restored,kinds};
    })()`);
    assert.equal(results.original.points.length,3);
    assert.equal(results.original.points[1].label,'Oak Hill');
    assert.equal(results.original.points[1].pause,1);
    assert.equal(results.original.points[1].x,.45);
    assert.ok(results.traced.points.length>50&&results.traced.points.length<=160);
    assert.deepEqual(results.restored,results.original);
    assert.equal(new Set(results.kinds).size,7);
    const stress=await maker(`(()=>{
        const original=MakerAPI.getExportJSON().config;
        const points=Array.from({length:150},(_,i)=>({
            x:.06+.88*(i%10)/9,y:.06+.88*Math.floor(i/10)/14,
            via:i%10!==0&&i!==149,label:'Stop '+i
        }));
        MakerAPI.loadEditConfig({...original,points,curve:'smooth',line:'glow',size:38,zoom:3,thickness:12,follow:true,arrival:false,sound:'off'});
        const timeline=document.getElementById('timeline');
        for(let i=0;i<60;i++){
            if(i%6===0)MakerAPI.replay();
            timeline.value=(i%16)*.5;timeline.dispatchEvent(new Event('input'));
        }
        const size=cvs.width*cvs.height;
        const count=document.getElementById('stopList').children.length;
        MakerAPI.loadEditConfig(original);
        return {size,count};
    })()`);
    assert.equal(stress.count,16);assert.ok(stress.size<=900000);
    report.cases.push('Maximum zoom, traveler and trail width, 150 control points, 16 labels, repeated scrubbing and replay');
    await maker("document.querySelector('[data-traveler=custom]').click();selectMediaFromLib('item.png','img2')");
    await until(()=>maker("!!window.img2Data && !runBtn.disabled"),'project traveler');
    await delay(300);
    await maker("document.getElementById('stopList').children[1].click();document.getElementById('stopSettings').open=true;void 0");
    await until(()=>maker("!!document.querySelector('#recording option[value=\\\"audio/welcome.wav\\\"]')"),'announcement selector');
    await set('recording','audio/welcome.wav','change');
    await until(async()=>(await config()).points[1].clipSeconds===.5,'announcement duration');
    await click('restart');
    await until(()=>maker("+timeline.value>0 && +timeline.value<4"),'replay');
    const settings=await config();
    assert.ok(settings.follow&&settings.reverse&&settings.arrival&&settings.roundTrip);
    assert.equal(settings.points[0].vehicle,'train');assert.equal(settings.points[1].recording,'audio/welcome.wav');
    assert.equal(settings.points[1].effect,'glow');assert.equal(settings.zoomOut,1.3);
    assert.equal(settings.imgSrc2,'img/item.png');
    report.cases.push('Eight travelers, clicks, pauses, freehand stress, undo, reverse, zoom and custom picture');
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

    const walk=await config();
    assert.equal(walk.kind,'walk');assert.equal(walk.line,'footprints');
    await maker("timeline.value=1;timeline.dispatchEvent(new Event('input'));void 0");
    assert.equal(await maker("cvs.getContext('2d').getImageData(1,1,1,1).data[3]"),0);
    await js(editor, hub+".getElementById('globalApplyBtn').click()");
    await delay(200);
    report.cases.push('Foreground transparency and walking preset');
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
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'travel')`);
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
    assert.deepEqual(fg,walk);
    assert.equal(saved.slides[0].background.effect.config.imgSrc2,'img/item.png');
    assert.equal(saved.slides[1].background.src,'large.png');
    assert.equal(saved.slides[0].background.effect.config.kind,'custom');
    fs.writeFileSync(path.join(dir, 'player.html'), buildPortablePlayerHtml(root, saved));
    const portable = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    await portable.loadFile(path.join(dir, 'player.html'));
    await until(() => js(portable, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'portable ready');

    await js(portable,`(()=>{
        window.heard=0;
        const original=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){
            if(this.src.includes('welcome.wav'))this.addEventListener('playing',()=>window.heard++,{once:true});
            return original.call(this);
        };
        document.getElementById('startBtn').click();
    })()`);
    await until(()=>js(portable,"window.heard===1"),'recording plays from portable project');
    await delay(1500);
    assert.ok(await js(portable, "!!document.querySelector('canvas.layer-bg') && !!document.querySelector('canvas.layer-fg')"));
    await js(portable, "document.getElementById('nextBtn').click()"); await until(() => js(portable, "document.getElementById('posLabel').textContent === '2'"), 'portable next');
    await js(portable, "document.getElementById('prevBtn').click()"); await delay(1200);
    report.cases.push('Portable file playback: both placements, inherited background, navigation, zero network');
    assert.deepEqual(errors, []); assert.deepEqual(network, []);
    fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify({ ...report, errors, network }, null, 2));
    console.log('TRAVEL_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
