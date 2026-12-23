// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_PULSES_BROWSER=1 node --test tests/pulses-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_PULSES_FIXTURE;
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
    setTimeout(() => { console.error('PULSES_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Rhythm Test')");
    const dir = path.join(storageRoot, 'Rhythm Test', 'pulses'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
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
            foregroundLayers: [{ name: 'Closing', src: 'item.png', effect: { enabled:true, engine:'pulses',
                config:{intensity:9,pulseCount:7,spacing:38,imgSrc:'img/item.png' } } }], audioLayers: [{src:'speech/beat.wav'},{src:'audio/quiet.wav'}] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'pulses')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Pulse & Rhythm')`;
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
    assert.equal((await config()).preset,'heartbeat');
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

        const original=MakerAPI.getExportJSON().config;
        const now=performance.now.bind(performance);
        let tick=100;
        performance.now=()=>tick;
        try{for(const t of [100,700,1300,1900]){tick=t;$('tap').click();}}
        finally{delete performance.now;}
        if(+interval.value!==.6)throw Error('Tap interval '+interval.value);
        move('brushSize',35);
        $('brushBtn').click();drag(.46,.5);
        const firstMask=JSON.stringify(MakerAPI.getExportJSON().config.mask);
        $('erase').click();drag(.46,.5);$('undoBrush').click();
        if(JSON.stringify(MakerAPI.getExportJSON().config.mask)!==firstMask)throw Error('Brush undo');
        $('doneBrush').click();
        const pixels=()=>cvs.getContext('2d').getImageData(0,0,cvs.width,cvs.height).data;
        move('timeline',0);const before=pixels();
        move('timeline',.072);const after=pixels();
        let changed=0;
        for(let i=0;i<before.length;i+=4){
            if(before[i]===after[i]&&before[i+2]===after[i+2]&&before[i+3]===after[i+3])continue;
            if(Math.abs(Math.floor(i/4/cvs.width)/cvs.height-.5)>.2)throw Error('Pixel changed outside brush');
            changed++;
        }
        if(!changed)throw Error('No local deformation');
        $('brushBtn').click();$('resetBrush').click();$('doneBrush').click();
        MakerAPI.loadEditConfig(original);
        drag(.2,.68);
        const looks=new Set();
        for(const name of ['heartbeat','breathing','bounce','elastic','energy','waves']){
            pick(name);
            move('timeline',0);const base=sample();
            move('timeline',Number($('interval').value)*.13);
            const peak=sample();if(base===peak)throw Error('Static '+name);looks.add(peak);
        }
        $('start').click();drag(.25,.41);$('separate').click();move('power',89);
        $('end').click();drag(.77,.62);move('power',46);$('reverse').click();
        move('duration',4,'change');move('startDelay',.08,'change');
        for(let i=0;i<60;i++){move('size',27+i);move('timeline',i/20);}
        move('tint','#ef8042');
        for(let i=0;i<4;i++)$('addPulse').click();
        if(!$('addPulse').disabled||MakerAPI.getExportJSON().config.extraPulses.length!==4)throw Error('Pulse cap');
        for(let i=0;i<3;i++)$('removePulse').click();
        pick('breathing');move('power',83);
        $('brushBtn').click();drag(.48,.5);$('doneBrush').click();
        move('stagger','alternate','change');move('stagger','sequence','change');
        move('pulseSelect',0,'change');

        return {count:looks.size,stress:MakerAPI.runStressCheck().reports};
    })() `);
    assert.equal(pixelTests.count,6);
    assert.ok(pixelTests.stress.length===2&&pixelTests.stress.every(s=>s.surfacePixels>0&&s.surfacePixels<=2073600&&!s.frameScheduled));
    await click('syncAudio');await maker('MakerAPI.whenMatched()');
    assert.ok((await config()).syncAudio,await maker("audioStatus.textContent+' '+JSON.stringify(top.getMakerAudioTracks())"));
    assert.deepEqual(await maker("Array.from(audioTrack.options,o=>o.value)"),['0','1','-1']);
    await set('audioTrack',1,'change');await maker('MakerAPI.whenMatched()');
    assert.ok(!(await config()).syncAudio&&await maker("!audioTrack.hidden&&!intervalRow.hidden"));
    await set('audioTrack',-1,'change');await maker('MakerAPI.whenMatched()');
    assert.equal((await config()).audioTrack,-1);assert.ok((await config()).syncAudio);
    await set('timeline',3.5);assert.ok(await maker("meter.value")>.6);
    await maker("audioTrack.value=0;audioTrack.dispatchEvent(new Event('change'));syncAudio.click();MakerAPI.whenMatched()");
    assert.equal((await config()).syncAudio,false);
    await click('syncAudio');await maker('MakerAPI.whenMatched()');
    assert.equal((await config()).audioTrack,0);
    await set('timeline',.18);assert.equal(await maker("meter.value"),0);
    await set('timeline',.5);assert.ok(await maker("meter.value")>.6);
    await set('sensitivity',125);
    await set('responseMode','speech','change');
    await set('audioOffset',140);await click('continueQuiet');
    await click('restart');
    await until(()=>maker("+timeline.value>.21 && +timeline.value<4"),'synced audio replay');
    const settings=await config();
    assert.equal(settings.preset,'waves');assert.ok(settings.reverse&&settings.continuous&&settings.separate);
    assert.equal(settings.x,.25);assert.equal(settings.y,.41);assert.equal(settings.endX,.77);assert.equal(settings.endY,.62);
    assert.equal(settings.power,89);assert.equal(settings.endPower,46);assert.equal(settings.duration,4);
    assert.equal(settings.sensitivity,125);assert.equal(settings.size,86);assert.equal(settings.tint,'#ef8042');
    assert.equal(settings.rhythm.duration,3);
    assert.equal(settings.stagger,'sequence');assert.equal(settings.extraPulses.length,1);
    assert.equal(settings.extraPulses[0].preset,'breathing');assert.equal(settings.extraPulses[0].power,83);
    assert.ok(settings.extraPulses[0].mask.length>20);
    assert.equal(settings.responseMode,'speech');assert.equal(settings.audioOffset,140);
    assert.ok(settings.continueQuiet);
    report.cases.push('48 MP image, six styles, reverse, drag, two layers, offline wav analysis, seek and replay');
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
    assert.equal(old.intensity,9);assert.equal(old.pulseCount,7);assert.equal(old.spacing,38);
    assert.ok(!old.pulseVersion);
    assert.ok(await maker("!document.getElementById('legacy').hidden"));
    await maker("document.querySelector('[data-preset=elastic]').click()");
    await maker('MakerAPI.whenMatched()');
    const fgSettings=await config();
    assert.equal(fgSettings.preset,'elastic');assert.ok(fgSettings.continuous);
    await maker("timeline.value=1;timeline.dispatchEvent(new Event('input'));void 0");
    assert.equal(await maker("cvs.getContext('2d').getImageData(1,1,1,1).data[3]"),0);
    await js(editor, hub+".getElementById('globalApplyBtn').click()");
    await delay(200);
    report.cases.push('Legacy Pulses hydration and foreground transparency');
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
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'pulses')`);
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
    console.log('PULSES_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
