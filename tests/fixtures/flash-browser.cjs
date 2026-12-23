// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_FLASH_BROWSER=1 node --test tests/flash-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_FLASH_FIXTURE;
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
    setTimeout(() => { console.error('FLASH_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Lights Test')");
    const dir = path.join(storageRoot, 'Lights Test', 'flash'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
    // A genuinely large raster image exercises decode and downsampling in Chromium.
    const large = await js(library, `(() => {
        const c = document.createElement('canvas'); c.width = 8000; c.height = 6000;
        const g = c.getContext('2d'); g.fillStyle = '#1955bc'; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#dc2626'; g.fillRect(0,0,4000,6000);g.fillRect(6800,450,800,700);
        g.fillStyle='#fff';g.fillRect(5520,1020,260,260);g.fillRect(2450,4600,220,180);
        const result = c.toDataURL('image/png'); c.width = c.height = 1; return result;
    })()`);
    fs.writeFileSync(path.join(dir, 'img/large.png'), Buffer.from(large.split(',')[1], 'base64'));
    const item = await js(library, `(() => {
        const c = document.createElement('canvas'); c.width = c.height = 256;
        const g = c.getContext('2d'); g.fillStyle = '#ffb454'; g.beginPath(); g.arc(128,128,110,0,Math.PI*2); g.fill();
        g.fillStyle = '#fff0d4'; g.fillRect(70,70,30,30); return c.toDataURL();
    })()`);
    fs.writeFileSync(path.join(dir, 'img/item.png'), Buffer.from(item.split(',')[1], 'base64'));
    const flow = { schemaVersion: 2, title: 'Lights', openingImage: 'large.png', defaultBeatSeconds: 8, slides: [
        { id: 'both', seconds: 8, text: 'Two instances', transition: 'none', background: { src: 'large.png' },
            foregroundLayers: [{ name: 'Closing', src: 'item.png', effect: { enabled:true, engine:'flash',
                config:{intensity:2.5,speed:8,bloom:15,hold:3,decay:.91,tint:'#ffbb44',triggerAtStart:true,imgSrc:'img/item.png' } } }], audioLayers: [] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'flash')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Light Sweeps & Flares')`;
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
    assert.equal((await config()).duration,8);
    assert.equal((await config()).preset,'sweep');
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
        drag(.2,.68);
        const looks=new Set();
        move('timeline',0);const base=sample();
        for(const name of ['sweep','flare','camera','lightning','gold','sun']){
            pick(name);
            const burst=name==='camera'||name==='lightning';
            if(burst&&(!$('gentle').checked||$('gentleRow').hidden||$('continuous').checked))throw Error('Burst defaults');
            move('timeline',burst? .42:3);
            const first=sample();
            if(first===base)throw Error('Missing light '+name);
            looks.add(first);
            move('timeline',8);
            if(sample()!==base)throw Error('Fade left pixels '+name);
            if(burst){
                $('gentle').click();move('timeline',.19);
                if(first===sample())throw Error('Gentle mode did not change peak');
                $('gentle').click();
            }
        }
        if($('brushBtn').closest('details')||$('compare').closest('details'))throw Error('Quick controls hidden');
        pick('flare');const before=MakerAPI.getExportJSON().config;
        $('findLight').click();const found=MakerAPI.getExportJSON().config;
        if(Math.abs(found.x-.705)>.035||Math.abs(found.y-.19)>.04||found.endX!==found.x)throw Error('Wrong bright area '+found.x+', '+found.y);
        $('findLight').click();
        if(MakerAPI.getExportJSON().config.x===found.x)throw Error('No second suggestion');
        $('undoSpot').click();
        if(JSON.stringify(MakerAPI.getExportJSON().config)!==JSON.stringify(before))throw Error('Placement undo failed');
        pick('sweep');$('center').click();$('stationary').click();
        const full=sample(),g=cvs.getContext('2d'),pixel=y=>[...g.getImageData(Math.floor(cvs.width*.5),Math.floor(cvs.height*y),1,1).data].join();
        const off=()=>{const b=$('compare');b.dispatchEvent(new KeyboardEvent('keydown',{key:' '}));};
        const on=()=>$('compare').dispatchEvent(new KeyboardEvent('keyup',{key:' '}));
        off();const outside=pixel(.61),inside=pixel(.5);
        if(sample()!==base||!guide.hidden)throw Error('Compare did not show original');
        on();if(sample()!==full)throw Error('Compare did not restore light');
        $('brushBtn').click();drag(.5,.5);$('doneBrush').click();
        if(pixel(.61)!==outside||pixel(.5)===inside)throw Error('Paint escaped the selected area');
        $('brushBtn').click();$('erase').click();drag(.5,.5);
        if(sample()!==base)throw Error('Erase did not remove light');
        $('undoBrush').click();if(sample()===base)throw Error('Stroke undo failed');
        $('resetBrush').click();$('doneBrush').click();if(sample()!==full)throw Error('Reset did not restore light');
        const textures=new Set();
        for(const texture of ['soft','dreamy','cinematic','sharp']){
            move('texture',texture,'change');textures.add(sample());
        }
        if(textures.size!==4)throw Error('Textures must be distinct');
        pick('gold');
        $('runBtn').click();drag(.25,.41);
        if(guide.classList.contains('moving'))throw Error('Drag did not pause');
        drag(.77,.62,$('pinEnd'));
        $('separate').click();move('power',46);
        for(let i=0;i<160;i++){
            move('size',i%96+5);move('fade',i%101);move('angle',i-80);
        }
        move('angle',-26);move('size',86);move('warmth',33);move('fade',61);
        move('tint','#ef8042');move('duration',4,'change');
        move('timeline',1);const first=sample();
        $('reverse').click();move('timeline',3);
        if(sample()!==first)throw Error('Reverse did not retrace the shine');
        $('continuous').click();$('continuous').click();
        for(let i=0;i<60;i++){
            if(i%10===0)MakerAPI.replay();
            move('timeline',(i%16)*.25);
        }
        $('start').click();
        $('curved').click();drag(.56,.23,$('pinMid'));
        move('startDelay',1.5,'change');move('texture','cinematic','change');
        move('pattern','return','change');
        move('timeline',1);if(sample()!==base)throw Error('Delay exposed light early');
        move('timeline',2.5);const outward=sample();move('timeline',4.5);
        if(outward!==sample()||outward===base)throw Error('Return did not retrace path');
        $('start').click();$('brushBtn').click();drag(.77,.62);$('doneBrush').click();
        for(let i=1;i<5;i++){
            $('addLight').click();
            if(MakerAPI.getExportJSON().config.extraLights[i-1].mask.length)throw Error('Area copied to new light');
            move('pattern',i===1?'breathe':'sparkles','change');move('startDelay',.25*i,'change');
            move('texture',i===1?'sharp':'dreamy','change');
            $('brushBtn').click();$('erase').click();drag(.1*i,.65);$('doneBrush').click();
        }
        if(!$('addLight').disabled||$('lightSelect').options.length!==5)throw Error('Light limit');
        for(let i=0;i<22;i++)move('timeline',i*.21);
        $('removeLight').click();
        if($('lightSelect').options.length!==4)throw Error('Remove light failed');
        move('lightSelect',0,'change');
        if(!$('curved').checked||$('texture').value!=='cinematic'||$('startDelay').value!=='1.5')throw Error('Lost first light');
        return {count:looks.size,size:cvs.width*cvs.height};
    })()`);
    assert.ok(pixelTests.size<=920000);assert.equal(pixelTests.count,6);
    await click('restart');
    await until(()=>maker("+timeline.value>0 && +timeline.value<4"),'replay');
    const settings=await config();
    assert.equal(settings.preset,'gold');assert.ok(settings.reverse&&settings.continuous&&settings.separate);
    assert.equal(settings.x,.25);assert.equal(settings.y,.41);assert.equal(settings.endX,.77);assert.equal(settings.endY,.62);
    assert.equal(settings.power,89);assert.equal(settings.endPower,46);assert.equal(settings.duration,4);
    assert.equal(settings.angle,-26);assert.equal(settings.size,86);assert.equal(settings.warmth,33);
    assert.equal(settings.extraLights.length,3);
    assert.equal(settings.extraLights[0].pattern,'breathe');assert.equal(settings.extraLights[1].pattern,'sparkles');
    assert.ok(settings.curved&&settings.mask.length&&settings.extraLights.every(l=>l.mask.length));
    assert.equal(settings.midX,.56);assert.equal(settings.midY,.23);assert.equal(settings.startDelay,1.5);
    report.cases.push('Five painted lights, independent timing, curve, textures, pulses, bright spots and before/after');
    assert.equal(settings.fade,61);assert.equal(settings.tint,'#ef8042');
    report.cases.push('48 MP, six distinct looks, fade and reverse pixels, gentle bursts, drag, rapid controls and replay');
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
    assert.equal(old.intensity,2.5);assert.equal(old.speed,8);assert.equal(old.decay,.91);
    assert.ok(!old.lightVersion&&old.triggerAtStart&&old.bloom===15&&old.hold===3);
    assert.ok(await maker("!document.getElementById('legacy').hidden"));
    await maker("document.querySelector('[data-preset=sun]').click()");
    const fgSettings=await config();
    assert.equal(fgSettings.preset,'sun');assert.ok(fgSettings.continuous);
    await maker("timeline.value=1;timeline.dispatchEvent(new Event('input'));void 0");
    assert.equal(await maker("cvs.getContext('2d').getImageData(1,1,1,1).data[3]"),0);
    await js(editor, hub+".getElementById('globalApplyBtn').click()");
    await delay(200);
    report.cases.push('Legacy Flash hydration and foreground transparency');
    await js(editor, 'saveProject()');
    // Real editor playback preview, both placements, reopen, slide navigation.
    for (let visit = 0; visit < 2; visit++) {
        await js(editor, 'openPlaybackModal({ startSlide: 0, autoPlay: 0 })');
        const player = code => js(editor, `document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
        await until(() => player("document.getElementById('posLabel')?.textContent === '1' && !document.getElementById('startBtn').disabled"), 'preview ready');
        await player("document.getElementById('playPauseBtn').click()"); await delay(1300);
        const dimensions = await player("[...document.querySelectorAll('canvas.layer-bg, canvas.layer-fg')].map(c => ({layer:c.className, pixels:c.width*c.height}))");
        assert.ok(dimensions.some(c => c.layer === 'layer-bg')); assert.ok(dimensions.some(c => c.layer === 'layer-fg'));
        assert.ok(dimensions.every(c => c.pixels <= 920000));
        await player("document.getElementById('nextBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '2'"), 'next');
        await player("document.getElementById('prevBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '1'"), 'previous');
        await js(editor, 'closePlaybackModal()');
    }
    report.cases.push('Editor preview: both placements, repeated reopening and next/previous navigation');
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'flash')`);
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
    console.log('FLASH_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
