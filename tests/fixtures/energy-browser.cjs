// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_ENERGY_BROWSER=1 node --test tests/focus-formation-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_ENERGY_FIXTURE;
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
    setTimeout(() => { console.error('ENERGY_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Energy Test')");
    const dir = path.join(storageRoot, 'Energy Test', 'energy'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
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
    fs.mkdirSync(path.join(dir,'audio'));
    fs.writeFileSync(path.join(dir,'audio','beat.wav'),wav);
    wav.fill(0,44);fs.writeFileSync(path.join(dir,'audio','quiet.wav'),wav);
    const flow = { schemaVersion: 2, title: 'Rhythm',
        globalAudioLayers:[{name:'Music',src:'audio/beat.wav',loop:true,allSlides:true}], openingImage: 'large.png', defaultBeatSeconds: 8, slides: [
        { id: 'both', seconds: 8, text: 'Two instances', transition: 'none', background: { src: 'large.png' },
            foregroundLayers: [{ name: 'Closing', src: 'item.png', effect: { enabled:true, engine:'focus-formation',
                config:{destination:{x:.31,y:.46},randomness:71,count:48,imgSrc:'img/item.png' } } }], audioLayers: [{src:'speech/beat.wav'},{src:'audio/quiet.wav'}] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [{name:'Classic orbs',src:'item.png',effect:{enabled:true,engine:'scattered-orbs',config:{origin:{x:.4,y:.6},count:44,duration:3}}}], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'energy')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Particles & Energy')`;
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
    assert.equal((await config()).duration,5);
    assert.equal((await config()).preset,'gather');
    assert.ok((await config()).continuous);
    const pixelTests=await maker(`(()=>{
        const $=id=>document.getElementById(id),pick=name=>document.querySelector('[data-preset="'+name+'"]').click();
        const move=(id,value,type='input')=>{$(id).value=value;$(id).dispatchEvent(new Event(type));};
        const sample=()=>cvs.toDataURL('image/png');
        const drag=(x,y,target=guide)=>{
            const r=guide.getBoundingClientRect(),ev={target,pointerId:1,button:0,clientX:r.left+x*r.width,clientY:r.top+y*r.height};
            const capture=guide.setPointerCapture;guide.setPointerCapture=()=>{};
            guide.onpointerdown(ev);guide.onpointermove(ev);guide.onpointerup(ev);guide.setPointerCapture=capture;
        };

        const looks=new Set(),shapes=new Set(),sprites=new Set();
        move('power',0);move('timeline',2.6);const base=sample();
        move('power',85);
        for(const name of ['gather','scatter','vortex','floating','orbit','shape']){
            pick(name);move('timeline',2.6);
            const pixels=sample();if(pixels===base)throw Error('No particles for '+name);looks.add(pixels);
        }
        for(const shape of ['circle','infinity','star','butterfly','heart']){
            move('shape',shape,'change');move('timeline',2.6);shapes.add(sample());
        }
        for(const kind of ['orb','spark','bubble','diamond','star']){
            move('kind',kind,'change');move('timeline',2.6);sprites.add(sample());
        }
        $('brushBtn').click();move('brushSize',45);drag(.5,.5);$('doneBrush').click();
        move('timeline',2.6);const area=sample();
        $('brushBtn').click();$('erase').click();drag(.5,.5);$('doneBrush').click();
        move('timeline',2.6);if(sample()!==base||area===base)throw Error('Mask clipping failed');
        $('brushBtn').click();$('undoBrush').click();$('doneBrush').click();
        move('timeline',2.6);if(sample()!==area)throw Error('Mask undo failed');
        $('addSource').click();move('shape','draw','change');
        const line=(x,y,v,w)=>{
            const r=guide.getBoundingClientRect(),pos=(u,v)=>({target:guide,pointerId:1,button:0,clientX:r.left+u*r.width,clientY:r.top+v*r.height});
            const capture=guide.setPointerCapture;guide.setPointerCapture=()=>{};
            guide.onpointerdown(pos(x,y));guide.onpointermove(pos(v,w));guide.onpointerup(pos(v,w));guide.setPointerCapture=capture;
        };
        line(.18,.3,.18,.6);line(.35,.3,.35,.6);line(.18,.3,.35,.6);
        $('undoSketch').click();$('doneSketch').click();
        const sketch=MakerAPI.getExportJSON().config.extraSources[0].outline;
        if(sketch.length!==240||sketch.some(p=>Math.abs(p[0])<.5))throw Error('Joined separate strokes');
        move('holdSeconds',1.1,'change');$('holdToEnd').click();
        $('addSource').click();move('shape','image','change');
        if(!MakerAPI.needsOutline)throw Error('Missing outline accepted');
        $('holdToEnd').click();
        const c=document.createElement('canvas');c.width=c.height=120;
        const g=c.getContext('2d');g.beginPath();g.arc(60,60,50,0,7);g.fill();
        g.globalCompositeOperation='destination-out';g.beginPath();g.arc(60,60,22,0,7);g.fill();
        window.testRing=c;
        return [looks.size,shapes.size,sprites.size,MakerAPI.runStressCheck().safe];
    })()`);
    assert.deepEqual(pixelTests,[6,5,5,true]);
    await maker(`(async()=>{
        const blob=await new Promise(r=>window.testRing.toBlob(r));
        const dt=new DataTransfer();dt.items.add(new File([blob],'ring.png',{type:'image/png'}));
        outlineInput.files=dt.files;outlineInput.dispatchEvent(new Event('change'));await MakerAPI.whenMatched();
    })()`);
    const ring=(await config()).extraSources[1].outline.map(([x,y])=>Math.hypot(x,y));
    assert.equal(ring.length,240);
    assert.ok(Math.min(...ring)<.5&&Math.max(...ring)>.95&&ring.every(r=>r<.5||r>.95));
    assert.equal(await maker('MakerAPI.needsOutline'),false);
    await maker(`(()=>{
        const $=id=>document.getElementById(id);
        const move=(id,value,type='input')=>{$(id).value=value;$(id).dispatchEvent(new Event(type));};
        const sample=()=>cvs.toDataURL();
        const drag=(x,y)=>{line(x,y,x,y)};
        const line=(x,y,v,w)=>{
            const r=guide.getBoundingClientRect(),pos=(u,v)=>({target:guide,pointerId:1,button:0,clientX:r.left+u*r.width,clientY:r.top+v*r.height});
            const capture=guide.setPointerCapture;guide.setPointerCapture=()=>{};
            guide.onpointerdown(pos(x,y));guide.onpointermove(pos(v,w));guide.onpointerup(pos(v,w));guide.setPointerCapture=capture;
        };
        $('addSource').click();document.querySelector('[data-preset=orbit]').click();
        move('timeline',1.5);const plain=sample();
        move('trail',90);move('timeline',1.5);const lit=sample();
        if(plain===lit)throw Error('Trails missing');
        for(const id of ['wind','gravity','acceleration','turbulence','twinkle'])move(id,80);
        move('timeline',1.5);const moved=sample();
        if(lit===moved)throw Error('Motion missing');
        move('timeline',2.2);move('timeline',1.5);if(sample()!==moved)throw Error('Trails change on seek');
        $('addSource').click();if(!$('addSource').disabled)throw Error('Source limit');
        $('removeSource').click();move('sourceSelect',0,'change');
        $('start').click();drag(.46,.52);$('end').click();drag(.54,.48);$('reverse').click();
        move('duration',3,'change');move('startDelay',.1,'change');$('continuous').click();
        move('repeats',2,'change');move('palette','rainbow','change');
        for(let i=0;i<50;i++){move('size',10+i);move('timeline',i/20);}
    })()`);
    assert.ok(await js(editor,`[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent.includes('Scattered Orbs')).offsetWidth===0`));
    await click('syncAudio');await maker('MakerAPI.whenMatched()');
    await set('timeline',.5);assert.ok(await maker('meter.value')>.5);
    await maker('window.noBurst=cvs.toDataURL();void 0');
    await click('bursts');await set('timeline',.5);
    assert.ok(await maker('cvs.toDataURL()!==window.noBurst'));
    await click('restart');await until(()=>maker('+timeline.value>.18'),'synced replay');
    const settings=await config();
    assert.ok(settings.bursts);
    assert.equal(settings.extraSources.length,3);
    assert.ok(settings.extraSources[0].holdToEnd&&!settings.extraSources[1].holdToEnd);
    assert.equal(settings.extraSources[0].holdSeconds,1.1);
    assert.equal(settings.extraSources[2].wind,80);
    assert.equal(settings.extraSources[2].trail,90);
    report.cases.push('Freehand strokes, traced ring, sources, trails, forces, twinkle, hold and musical bursts');
    assert.equal(settings.preset,'shape');assert.equal(settings.shape,'heart');
    assert.equal(settings.x,.46);assert.equal(settings.endX,.54);assert.equal(settings.repeats,2);
    assert.ok(settings.syncAudio&&settings.reverse&&settings.mask.length&&!settings.continuous);
    report.cases.push('Six presets, shapes and particles, local brush, timing, audio, stress');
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

    const old=await config();
    assert.equal(old.count,48);assert.equal(old.destination.x,.31);assert.equal(old.randomness,71);
    assert.ok(!old.energyVersion);
    await maker("document.querySelector('[data-preset=orbit]').click()");
    await maker("MakerAPI.whenMatched()");
    await maker(`window.img2Data=${JSON.stringify(item)};window.name2='item.png';void 0`);
    await click('addSource');
    await set('kind','custom','change');await maker("MakerAPI.whenMatched()");
    const fgSettings=await config();
    assert.equal(fgSettings.extraSources[0].kind,'custom');assert.equal(fgSettings.imgSrc2,'img/item.png');
    await maker("timeline.value=1;timeline.dispatchEvent(new Event('input'));void 0");
    assert.equal(await maker("cvs.getContext('2d').getImageData(1,1,1,1).data[3]"),0);
    await js(editor, hub+".getElementById('globalApplyBtn').click()");
    await delay(200);
    report.cases.push('Legacy Focus Formation hydration and foreground transparency');
    await js(editor, "openEffectInHub('fg:0')");
    await until(()=>js(editor,`!!${hub}.getElementById('toolFrame')?.contentWindow?.MakerAPI`),'reopen custom particle');
    await until(()=>maker("!!window.img2Data && !runBtn.disabled"),'sprite ready');
    await maker("MakerAPI.whenMatched()");
    assert.deepEqual(await config(),fgSettings);
    await js(editor,'closeEffectsHub(true);selectSlide(1)');
    await delay(180);
    await js(editor, "openEffectInHub('fg:0')");
    await until(()=>js(editor,`!!${hub}.getElementById('toolFrame')?.contentWindow?.MakerAPI`),'classic scattered orbs');
    await delay(250);
    assert.equal(await maker("MakerAPI.getExportJSON().engine"),'scattered-orbs');
    assert.equal((await config()).origin.x,.4);
    await js(editor,'closeEffectsHub(true);selectSlide(0)');
    report.cases.push('Custom image and original Scattered Orbs reopen');
    // Overwrite the same source with a different beat at the same length.
    const replacement=fs.readFileSync(path.join(dir,'speech','beat.wav'));
    replacement.copyWithin(44,44+7200);replacement.fill(0,replacement.length-7200);
    fs.writeFileSync(path.join(dir,'speech','beat.wav'),replacement);
    await js(editor, 'saveProject()');
    const refreshed=JSON.parse(fs.readFileSync(path.join(dir,'flow.json'),'utf8')).slides[0].background.effect.config;
    assert.notDeepEqual(refreshed.rhythm,settings.rhythm);
    assert.equal(refreshed.rhythm.duration,3);
    settings.rhythm=refreshed.rhythm;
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
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'energy')`);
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
    assert.equal(saved.slides[1].foregroundLayers[0].effect.engine,'scattered-orbs');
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
    console.log('ENERGY_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
