// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_SYMBOLS_BROWSER=1 node --test tests/route-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_SYMBOLS_FIXTURE;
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
    setTimeout(() => { console.error('SYMBOLS_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Symbols Test')");
    const dir = path.join(storageRoot, 'Symbols Test', 'symbols'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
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
    const flow = { schemaVersion: 2, title: 'Symbols', openingImage: 'large.png', defaultBeatSeconds: 8, slides: [
        { id: 'both', seconds: 8, text: 'Two instances', transition: 'none', background: { src: 'large.png' },
            foregroundLayers: [{ name: 'Closing', src: 'item.png', effect: { enabled:true, engine:'route',
                config:{ symbol:'?',shape:'spiral',opacity:.6,count:72,color:'#ffe255',size:54,spread:1.1,speed:2,startDelay:.3,duration:4, imgSrc:'img/item.png' } } }], audioLayers: [] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'symbols')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Symbols & Expressions')`;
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

    assert.equal((await config()).preset,'question');
    await set('mode','once','change');
    await set('startDelay',.5,'change');await click('fit');
    assert.equal((await config()).duration,7.5);
    await set('startDelay',0,'change');await set('duration',4,'change');
    assert.equal((await config()).fitSlide,false);
    const checks=await maker(`(()=>{
        const $=id=>document.getElementById(id),g=cvs.getContext('2d');
        const pixel=(x,y=.5)=>[...g.getImageData(cvs.width*x,cvs.height*y,1,1).data];
        const seek=t=>{timeline.value=t;timeline.dispatchEvent(new Event('input'));};
        const preset=id=>document.querySelector('[data-preset="'+id+'"]').click();
        const set=(id,value)=>{$(id).value=value;$(id).dispatchEvent(new Event('change'));};
        const pt=(x,y)=>{const r=guide.getBoundingClientRect();return {isPrimary:true,button:0,pointerId:1,clientX:r.left+x*r.width,clientY:r.top+y*r.height};};
        const tap=(x,y)=>{const e=pt(x,y);guide.onpointerdown(e);guide.onpointerup(e);};
        const capture=guide.setPointerCapture;guide.setPointerCapture=()=>{};
        const looks=[];
        for(const b of document.querySelectorAll('[data-preset]')){
            b.click();seek(.75);const mid=pixel(.5,.33);seek(.1);seek(.75);
            looks.push({id:b.dataset.preset,mid,repeated:pixel(.5,.33)});
        }
        preset('yes');tap(.42,.6);seek(.5);
        const mark=pixel(.42,.6);
        set('shape','ring');preset('love');
        const ring=MakerAPI.getExportJSON().config;
        $('reverse').click();
        document.querySelector('[data-kind=text]').click();
        $('symbol').value='Wow! 42 🧑‍🚀 שלום';$('symbol').dispatchEvent(new Event('input'));seek(.7);
        const word=MakerAPI.getExportJSON().config;
        guide.setPointerCapture=capture;
        return {looks,mark,ring,word};
    })() `);
    assert.equal(checks.looks.length,12);
    for(const look of checks.looks)assert.deepEqual(look.mid,look.repeated,look.id);
    assert.ok(checks.mark[1]>100,JSON.stringify(checks.mark));
    assert.equal(checks.ring.shape,'ring');assert.equal(checks.ring.preset,'love');
    assert.equal(checks.ring.x,.42);assert.equal(checks.ring.y,.6);
    assert.equal(checks.word.symbol,'Wow! 42 🧑‍🚀 שלום');assert.ok(checks.word.reverse);
    report.cases.push('Twelve presets, placement, repeated seeking, group styles and multilingual text');
    await maker("document.querySelector('[data-kind=custom]').click();selectMediaFromLib('item.png','img2')");
    await until(()=>maker("!!window.img2Data && !runBtn.disabled"),'symbol picture');
    await delay(300);
    assert.equal((await config()).imgSrc2,'img/item.png');
    await set('shape','pulse','change');
    await maker("timeline.value=.6;timeline.dispatchEvent(new Event('input'));void 0");
    const picked=await maker("[...cvs.getContext('2d').getImageData(.42*cvs.width,.6*cvs.height,1,1).data]");
    assert.ok(picked[0]>245&&picked[1]>150,JSON.stringify(picked));
    await set('shape','spiral','change');
    await maker(`(()=>{for(let i=0;i<200;i++){count.value=(i%96)+1;count.dispatchEvent(new Event('input'));}})()`);
    await click('restart');
    await until(()=>maker("+timeline.value>0 && +timeline.value<4"),'replay');
    await set('mode','continuous','change');
    assert.equal((await config()).duration,8);
    await click('keepUntilSlideEnd');assert.equal((await config()).duration,4);
    await click('keepUntilSlideEnd');
    const settings=await config();
    assert.equal(settings.mode,'continuous');assert.equal(settings.duration,8);
    assert.equal(settings.kind,'custom');assert.equal(settings.count,8);assert.equal(settings.shape,'spiral');
    report.cases.push('Large image, rapid edits, replay and project image as a symbol');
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

    const migrated=await config();
    assert.equal(migrated.kind,'text');assert.equal(migrated.symbol,'?');assert.equal(migrated.shape,'spiral');
    assert.equal(migrated.count,72);assert.equal(migrated.size,10);
    assert.equal(migrated.startDelay,.3);assert.equal(migrated.color,'#ffe255');
    await set('shape','bounce','change');
    await maker("symbol.value='Great! ⭐';symbol.dispatchEvent(new Event('input'));timeline.value=1;timeline.dispatchEvent(new Event('input'));void 0");
    assert.equal(await maker("cvs.getContext('2d').getImageData(1,1,1,1).data[3]"),0);
    const story=await maker(`(()=>{
        const $=id=>document.getElementById(id);
        const set=(id,value)=>{$(id).value=value;$(id).dispatchEvent(new Event('change'));};
        const exportConfig=()=>MakerAPI.getExportJSON().config;
        const guide=$('guide'),r=guide.getBoundingClientRect(),capture=guide.setPointerCapture;
        guide.setPointerCapture=()=>{};
        const tap=(x,y)=>{
            const e={isPrimary:true,button:0,pointerId:2,clientX:r.left+x*r.width,clientY:r.top+y*r.height};
            guide.onpointerdown(e);guide.onpointerup(e);
        };
        set('style','speech');tap(.28,.32);$('tip').click();tap(.45,.77);
        set('entrance','grow');set('exit','shrink');set('sound','success');$('listen').click();
        $('addStep').click();set('style','thought');tap(.7,.35);
        $('addStep').click();set('style','comic');$('comics').children[2].click();
        const sequence=exportConfig();
        set('arrangement','together');tap(.55,.74);
        const together=exportConfig();
        set('arrangement','manual');set('at',1.8);set('until',3.4);
        $('steps').firstChild.click();
        const timed=exportConfig();
        $('addStep').click();$('removeStep').click();
        const after=exportConfig();
        $('restart').click();guide.setPointerCapture=capture;
        return {sequence,together,timed,after};
    })()`);
    const c=story.sequence;
    assert.equal(c.style,'speech');assert.equal(c.entrance,'grow');assert.equal(c.exit,'shrink');
    assert.equal(c.tipX,.45);assert.equal(c.tipY,.77);assert.equal(c.x,.28);assert.equal(c.sound,'success');assert.equal(c.settle,true);
    assert.equal(c.extra[0].style,'thought');assert.equal(c.extra[0].x,.7);
    assert.equal(c.extra[1].style,'comic');assert.equal(c.extra[1].symbol,'BOOM!');
    assert.equal(story.together.arrangement,'together');assert.equal(story.together.extra[1].y,.74);
    assert.equal(story.timed.extra[1].at,1.8);assert.equal(story.timed.extra[1].until,3.4);
    assert.deepEqual(story.timed,story.after);
    report.cases.push('Speech and thought pointers, comic presets, cue times, adding and removing steps');
    await js(editor, hub+".getElementById('globalApplyBtn').click()");
    await delay(200);
    report.cases.push('Legacy foreground migration and transparent corners');
    await js(editor, 'saveProject()');
    // Real editor playback preview, both placements, reopen, slide navigation.
    for (let visit = 0; visit < 2; visit++) {
        await js(editor, 'openPlaybackModal({ startSlide: 0, autoPlay: 0 })');
        const player = code => js(editor, `document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
        await until(() => player("document.getElementById('posLabel')?.textContent === '1' && !document.getElementById('startBtn').disabled"), 'preview ready');
        await player("document.getElementById('playPauseBtn').click()"); await delay(1300);
        const dimensions = await player("[...document.querySelectorAll('canvas.layer-bg, canvas.layer-fg')].map(c => ({layer:c.className, pixels:c.width*c.height}))");
        assert.ok(dimensions.some(c => c.layer === 'layer-bg')); assert.ok(dimensions.some(c => c.layer === 'layer-fg'));
        assert.ok(dimensions.every(c => c.pixels <= 860000));
        await player("document.getElementById('nextBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '2'"), 'next');
        await player("document.getElementById('prevBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '1'"), 'previous');
        await js(editor, 'closePlaybackModal()');
    }
    report.cases.push('Editor preview: both placements, repeated reopening and next/previous navigation');
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'symbols')`);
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
    assert.equal(fg.symbol,'Great! ⭐');assert.deepEqual(fg,story.timed);
    assert.equal(saved.slides[0].background.effect.config.imgSrc2,'img/item.png');
    assert.equal(saved.slides[1].background.src,'large.png');
    assert.equal(saved.slides[0].background.effect.config.mode,'continuous');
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
    console.log('SYMBOLS_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
