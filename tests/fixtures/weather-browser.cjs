// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_WEATHER_BROWSER=1 node --test tests/weather-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_WEATHER_FIXTURE;
if (!fixture || !path.isAbsolute(fixture) || fs.existsSync(fixture)) throw Error('Expected a new absolute fixture directory');
fs.mkdirSync(fixture, { recursive: true });
for (const name of ['userData', 'documents', 'downloads']) { const dir = path.join(fixture, name); fs.mkdirSync(dir); app.setPath(name, dir); }
app.disableHardwareAcceleration();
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
    setTimeout(() => { console.error('WEATHER_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Weather Test')");
    const dir = path.join(storageRoot, 'Weather Test', 'weather'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
    // A genuinely large raster image exercises decode and downsampling in Chromium.
    const large = await js(library, `(() => {
        const c = document.createElement('canvas'); c.width = 8000; c.height = 6000;
        const g = c.getContext('2d'); g.fillStyle = '#172d45'; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#213d56'; for (let i = 0; i < 8; i++) g.fillRect(i * 1000, 0, 450, 6000);
        const result = c.toDataURL('image/png'); c.width = c.height = 1; return result;
    })()`);
    fs.writeFileSync(path.join(dir, 'img/large.png'), Buffer.from(large.split(',')[1], 'base64'));
    const item = await js(library, `(() => {
        const c = document.createElement('canvas'); c.width = c.height = 256;
        const g = c.getContext('2d'); g.fillStyle = '#ffb454'; g.beginPath(); g.arc(128,128,110,0,Math.PI*2); g.fill();
        g.fillStyle = '#fff0d4'; g.fillRect(70,70,30,30); return c.toDataURL();
    })()`);
    fs.writeFileSync(path.join(dir, 'img/item.png'), Buffer.from(item.split(',')[1], 'base64'));
    const clipPath=path.join(fixture,'breeze.wav');
    const wav=Buffer.alloc(44+16000);
    wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
    wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
    wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
    wav.write('data',36);wav.writeUInt32LE(16000,40);
    for(let i=0;i<8000;i++)wav.writeInt16LE(Math.round(120*Math.sin(i*Math.PI/20)),44+i*2);
    fs.writeFileSync(clipPath,wav);
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[clipPath]});
    const flow = { schemaVersion: 2, title: 'Weather', openingImage: 'large.png', defaultBeatSeconds: 8, slides: [
        { id: 'both', seconds: 8, text: 'Two instances', transition: 'none', background: { src: 'large.png' },
            foregroundLayers: [{ name: 'Closing', src: 'item.png', effect: { enabled:true, engine:'rain',
                config:{ count:100, wind:2, speed:15, blendMode:'screen', imgSrc:'img/item.png' } } }], audioLayers: [] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'weather')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Weather & Atmosphere')`;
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
    await until(()=>maker("cvs.width>900 && !!window.name1"),'image ready');
    assert.equal((await config()).imgSrc,'img/large.png');
    assert.equal((await config()).duration,8);
    assert.equal((await config()).sound,'off');
    assert.ok(await maker("keepUntilSlideEnd.checked && duration.disabled && fit.hidden"));
    await set('delay',1.25,'change');
    assert.equal((await config()).duration,6.75);
    assert.ok(await maker("+timeline.max===8"));
    await click('keepUntilSlideEnd');
    assert.ok(await maker("!duration.disabled && !fit.hidden"));
    await set('delay',.1,'change');await set('duration',.4,'change');
    await until(()=>maker("runBtn.textContent.includes('Play') && +timeline.value===.5"),'manual weather stop');
    await click('keepUntilSlideEnd');
    assert.equal((await config()).duration,7.9);
    await click('keepUntilSlideEnd');assert.equal((await config()).duration,.4);
    await click('fit');assert.equal((await config()).duration,7.9);
    await set('delay',0,'change');await click('keepUntilSlideEnd');
    assert.equal((await config()).duration,8);
    const stats=await maker(`(async()=>{
        const cfg=()=>MakerAPI.getExportJSON().config;
        const results=[],seen=new Set();
        const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
        const seek=t=>{timeline.value=t;timeline.dispatchEvent(new Event('input'));};
        const sample=()=>{
            const g=cvs.getContext('2d'), pixels=g.getImageData(0,0,cvs.width,cvs.height).data;
            let sum=0; for(let i=0;i<pixels.length;i+=4)sum+=pixels[i]+pixels[i+1]+pixels[i+2];return sum;
        };
        for (const b of types.children){
            b.click();await frame();
            seek(.25);const a=sample();seek(1.3);const b2=sample();seek(.25);
            results.push([cfg().kind,a!==b2,a===sample()]);seen.add(a);
        }
        for(const opt of [...preset.options].slice(1)){preset.value=opt.value;preset.dispatchEvent(new Event('change'));}
        return {results,images:seen.size,presets:preset.options.length-1,pixels:cvs.width*cvs.height};
    })()`);
    assert.ok(stats.pixels<=921600);assert.equal(stats.images,6);assert.equal(stats.presets,12);
    assert.ok(stats.results.every(r=>r[1]&&r[2]),JSON.stringify(stats));
    report.cases.push('Six animated types, repeatable seeks and twelve presets');
    const checks=await maker(`(()=>{
        const $=id=>document.getElementById(id);
        const cfg=()=>MakerAPI.getExportJSON().config;
        const set=(key,value,event='input')=>{$(key).value=value;$(key).dispatchEvent(new Event(event));};
        const seek=t=>set('timeline',t);
        const pixel=(x,y)=>cvs.getContext('2d').getImageData(Math.floor(x*cvs.width),Math.floor(y*cvs.height),1,1).data[0];
        const draw=(x,y,u,v)=>{
            const r=guide.getBoundingClientRect();
            const at=(i,j)=>({pointerId:1,isPrimary:true,button:0,clientX:r.left+i*r.width,clientY:r.top+j*r.height});
            const old=guide.setPointerCapture;guide.setPointerCapture=()=>{};
            guide.onpointerdown(at(x,y));guide.onpointermove(at(u,v));guide.onpointerup(at(u,v));
            guide.setPointerCapture=old;
        };
        set('preset','bank','change');set('intensity',0);seek(.5);
        const base=[pixel(.1,.5),pixel(.5,.5),pixel(.8,.15)];
        set('intensity',100);$('area').click();set('brush',50);draw(.05,.5,.95,.5);
        $('protect').click();set('brush',20);draw(.5,.2,.5,.8);
        $('undo').click();const one=cfg().strokes.length;$('redo').click();
        $('done').click();seek(.5);
        const mask=[pixel(.1,.5),pixel(.5,.5),pixel(.8,.15)];
        $('area').click();$('clearArea').click();$('done').click();
        set('preset','soft','change');set('pile',20);
        $('drawGround').click();draw(.01,.75,.99,.75);$('done').click();seek(8);
        const snow=pixel(.5,.67),below=pixel(.5,.84);
        set('second','fog','change');set('gusts',70);$('seamless').click();
        seek(0);const a=cvs.toDataURL();seek(6);const same=cvs.toDataURL()===a;
        $('area').click();$('protect').click();set('brush',10);draw(.4,.2,.4,.6);$('done').click();
        return {base,mask,snow,below,one,same,points:cfg().ground.length};
    })()`);
    assert.ok(checks.mask[0]>checks.base[0]&&checks.mask[1]===checks.base[1]&&checks.mask[2]===checks.base[2],JSON.stringify(checks));
    assert.equal(checks.one,1);assert.equal(checks.points,4);assert.ok(checks.snow>180 && checks.below<100);
    assert.equal(checks.same,true);
    report.cases.push('Paint and protect pixels, undo, redo, drawn snow line, two-layer motion loop');
    await set('preset','storm','change');
    await click('lightning');await click('thunder');await set('brightness',70);
    await set('secondIntensity',100);await set('secondSpeed',300);
    await maker(`for(let i=0;i<250;i++){speed.value=10+i;speed.dispatchEvent(new Event('input'))}void 0`);
    await set('speed',300);await set('size',225);await set('depth',100);await set('length',100);
    await set('darknessReact',.3);await set('change','build','change');await click('reverse');
    assert.equal((await config()).endIntensity,0);
    await click('end');await set('intensity',85);
    assert.equal((await config()).keepUntilSlideEnd,true);
    await set('sound','match','change');await set('volume',5);
    await maker(`for(let i=0;i<12;i++)restart.click();void 0`);
    const view=new BrowserWindow({show:false,width:1200,height:820,
        webPreferences:{offscreen:true,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    view.webContents.on('paint',()=>{});
    await view.loadURL(await maker("location.href.split('?')[0]"));
    await until(()=>js(view,"!!window.MakerAPI"),'offscreen maker');
    await js(view,`window.img1Data=${JSON.stringify(large)};MakerAPI.loadEditConfig(${JSON.stringify(await config())});`);
    await until(()=>js(view,'cvs.width>1000 && cvs.height>800'),'offscreen image');
    const stress=await js(view,`(async()=>{
        const g=cvs.getContext('2d'),draw=g.drawImage;
        let paints=0,natural=0;
        g.drawImage=function(img,...args){paints++;if(img.naturalWidth>2000)natural++;return draw.call(this,img,...args);};
        for(let i=0;i<250;i++){speed.value=i+10;speed.dispatchEvent(new Event('input'))}
        for(let i=0;i<8;i++)restart.click();
        await new Promise(resolve=>setTimeout(resolve,450));
        const start=performance.now(),heap=performance.memory?.usedJSHeapSize;
        let frames=0,intervals=[],last=start;
        while(performance.now()-start<1100){await new Promise(resolve=>requestAnimationFrame(resolve));frames++;intervals.push(Math.round(performance.now()-last));last=performance.now();}
        return {frames,paints,natural,hidden:document.hidden,intervals:intervals.slice(0,10),delta:performance.memory?.usedJSHeapSize-heap,warning:warning.textContent,time:+timeline.value};
    })()`);
    view.destroy();
    report.stress=stress;
    assert.equal(stress.natural,0);assert.ok(stress.paints>15,JSON.stringify(stress));
    assert.ok(stress.frames>5 && stress.time>0 && stress.delta<64000000,JSON.stringify(stress));
    assert.equal(stress.warning,'');
    await click('runBtn');
    await set('sound','recording','change');
    await click('importClip');
    await until(()=>maker("MakerAPI.getExportJSON().config.recording==='audio/breeze.wav'"),'desktop audio import');
    assert.ok(fs.existsSync(path.join(dir,'audio','breeze.wav')));
    await click('duck');await set('fadeIn',.4,'change');await set('fadeOut',1,'change');
    const settings=await config();
    assert.equal(settings.duck,true);assert.equal(settings.strokes.length,1);
    assert.equal(settings.second,'fog');assert.equal(settings.thunder,true);
    assert.equal(settings.speed,300);assert.equal(settings.endIntensity,85);
    assert.equal(settings.startIntensity,100);assert.equal(settings.volume,5);
    report.cases.push('Large image, rapid edits, fit, reverse, sound and replay');
    await js(editor, "document.getElementById('effects-iframe').contentDocument.getElementById('globalApplyBtn').click()");
    await delay(200);
    assert.deepEqual((await js(editor, 'generateFinalJSON()')).slides[0].background.effect.config, settings);
    await js(editor, "openEffectInHub('bg')");
    await until(() => js(editor, `!!document.getElementById('effects-iframe').contentDocument?.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'hub maker');
    await until(() => maker("!document.querySelector('#runBtn').disabled"), 'reopened');
    await delay(250);
    assert.deepEqual(await config(),settings);
    assert.ok(await maker("keepUntilSlideEnd.checked && duration.disabled && +duration.value===8"));
    assert.equal(await maker("clip.value"),'audio/breeze.wav');

    await js(editor, "document.getElementById('effects-iframe').contentDocument.getElementById('globalApplyBtn').click()");
    await delay(200);
    await js(editor, "openEffectInHub('fg:0')");
    await until(() => js(editor, `!!${hub}.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'foreground');
    await until(() => maker("!reference.hidden && !runBtn.disabled"), 'reference behind foreground');
    await delay(250);
    await set('sound','recording','change');
    await until(()=>maker("Array.from(clip.options).some(o=>o.value==='audio/breeze.wav')"),'shared audio library');
    await set('sound','off','change');
    assert.equal((await config()).kind,'rain');
    assert.equal((await config()).color,'#a3c1e0');
    assert.equal((await config()).blendMode,'screen');
    const fit = await maker(`(() => {
        const s=stage.getBoundingClientRect(),c=cvs.getBoundingClientRect();
        return Math.abs(c.width-Math.min(s.width*.75,s.height)*.97)<2;
    })()`);
    assert.ok(fit,'foreground matches the 4:3 background');
    await maker(`(() => {
        const r=cvs.getBoundingClientRect();
        const old=cvs.setPointerCapture; cvs.setPointerCapture=()=>{};
        cvs.onpointerdown({isPrimary:true,button:0,pointerId:1,clientX:r.left,clientY:r.top});
        cvs.onpointermove({pointerId:1,clientX:r.right,clientY:r.top});
        cvs.onlostpointercapture();cvs.setPointerCapture=old;
    })()`);
    assert.equal((await config()).angle,90);
    await js(editor, hub+".getElementById('globalApplyBtn').click()");
    await delay(200);
    report.cases.push('Old Rain edit, foreground alignment and wind drag');
    await js(editor, 'saveProject()');
    // Real editor playback preview, both placements, reopen, slide navigation.
    for (let visit = 0; visit < 2; visit++) {
        await js(editor, 'openPlaybackModal({ startSlide: 0, autoPlay: 0 })');
        const player = code => js(editor, `document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
        await until(() => player("document.getElementById('posLabel')?.textContent === '1' && !document.getElementById('startBtn').disabled"), 'preview ready');
        await player("document.getElementById('playPauseBtn').click()"); await delay(1300);
        const dimensions = await player("[...document.querySelectorAll('canvas.layer-bg, canvas.layer-fg')].map(c => ({layer:c.className, pixels:c.width*c.height}))");
        assert.ok(dimensions.some(c => c.layer === 'layer-bg')); assert.ok(dimensions.some(c => c.layer === 'layer-fg'));
        assert.ok(dimensions.every(c => c.pixels <= 921600));
        await player("document.getElementById('nextBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '2'"), 'next');
        await player("document.getElementById('prevBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '1'"), 'previous');
        await js(editor, 'closePlaybackModal()');
    }
    report.cases.push('Editor preview: both placements, repeated reopening and next/previous navigation');
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'weather')`);
    let full;
    await until(() => full = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/player/local-player.html')), 'full player');
    await until(() => js(full, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'full ready');
    await js(full, "document.getElementById('startBtn').click()"); await delay(1400);
    assert.ok(await js(full, "document.querySelector('canvas.layer-bg') && document.querySelector('canvas.layer-fg') !== null"));
    report.cases.push('Full desktop player: background and foreground');
    full.destroy();
    // Portable player is loaded directly from file with all network blocked.
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'flow.json'), 'utf8'));
    // Simulate a slide lengthened after a short Planner preview.
    Object.assign(saved.slides[0].background.effect.config,{duration:.5,plannerDuration:2.1});
    fs.writeFileSync(path.join(dir, 'player.html'), buildPortablePlayerHtml(root, saved));
    const portable = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    await portable.loadFile(path.join(dir, 'player.html'));
    await until(() => js(portable, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'portable ready');
    await js(portable,`window.clipsPlayed=[];const realPlay=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){if(this.src.includes('breeze.wav'))clipsPlayed.push(this);return realPlay.call(this)};void 0`);
    await js(portable, "document.getElementById('startBtn').click()"); await delay(1400);
    assert.ok(await js(portable, "document.querySelector('canvas.layer-bg') && document.querySelector('canvas.layer-fg') !== null"));
    await until(()=>js(portable,"clipsPlayed.some(a=>a.loop&&!a.paused&&a.currentTime>0)"),'offline weather clip playing');
    await delay(1650);
    assert.ok(await js(portable,"clipsPlayed.some(a=>!a.paused)"),'playing beyond cached preview duration');
    await js(portable, "document.getElementById('nextBtn').click()"); await until(() => js(portable, "document.getElementById('posLabel').textContent === '2'"), 'portable next');
    await until(()=>js(portable,"clipsPlayed.every(a=>a.paused)"),'weather audio stopped');
    await js(portable, "document.getElementById('prevBtn').click()"); await delay(1200);
    report.cases.push('Portable file playback: both placements, inherited background, navigation, zero network');
    assert.deepEqual(errors, []); assert.deepEqual(network, []);
    fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify({ ...report, errors, network }, null, 2));
    console.log('WEATHER_BROWSER_OK ' + fixture + '\n' + JSON.stringify(report.stress)); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
