// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_MOOD_BROWSER=1 node --test tests/color-spread-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_MOOD_FIXTURE;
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
    setTimeout(() => { console.error('MOOD_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Mood Test')");
    const dir = path.join(storageRoot, 'Mood Test', 'mood'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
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
    const flow = { schemaVersion: 2, title: 'Mood', openingImage: 'large.png', defaultBeatSeconds: 8, slides: [
        { id: 'both', seconds: 8, text: 'Two instances', transition: 'none', background: { src: 'large.png' },
            foregroundLayers: [{ name: 'Closing', src: 'item.png', effect: { enabled:true, engine:'color-spread',
                config:{ targetColor:'#aa7755', origin:{mode:'left',x:.2,y:.4}, duration:2.5, startDelay:.4, imgSrc:'img/item.png' } } }], audioLayers: [] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'mood')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Color & Mood')`;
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

    assert.equal((await config()).preset,'restore');
    await set('startDelay',.5,'change');await click('fit');
    assert.equal((await config()).duration,7.5);
    await click('keepFinal');
    assert.equal((await config()).duration,6.5);
    assert.equal(await maker("Number(timeline.max)"),8);
    await click('keepFinal');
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
        $('start').click();const gray=pixel(.2);
        $('end').click();const original=pixel(.2),blue=pixel(.8);
        const looks=[];
        for(const b of $('looks').children){
            b.click();seek(1.5);const mid=pixel(.64);
            seek(3.8);seek(1.5);const again=pixel(.64);
            $('reverse').click();seek(2.5);const reverse=pixel(.64);
            $('reverse').click();$('end').click();looks.push([b.dataset.preset,mid,again,reverse,pixel(.2)]);
        }
        preset('replace');$('pick').click();tap(.2,.5);
        const picked=$('sourceColor').value;
        $('targetColor').value='#11ff33';$('targetColor').dispatchEvent(new Event('input'));
        $('end').click();const replaced=pixel(.2),unchanged=pixel(.8);
        preset('restore');$('origins').click();tap(.18,.5);tap(.82,.5);$('pointsDone').click();
        seek(1.3);const pair=[pixel(.18),pixel(.82),pixel(.48)];
        set('originMode','left');set('light','warm');seek(2);const lit=pixel(.5);
        set('light','off');seek(2);const dark=pixel(.5);
        set('originMode','custom');$('pointsDone').click();
        preset('selective');brush.value=22;tap(.25,.5);
        $('undo').click();const undone=MakerAPI.getExportJSON().config.strokes.length;
        $('redo').click();$('done').click();$('end').click();
        const inside=pixel(.25),outside=pixel(.75);
        preset('moon');$('end').click();const local=[pixel(.25),pixel(.75)];
        guide.setPointerCapture=capture;
        return {gray,original,blue,looks,picked,replaced,unchanged,pair,lit,dark,undone,inside,outside,local};
    })()`);
    report.checks=checks;
    const mono=p=>p[0]===p[1]&&p[0]===p[2];
    assert.ok(mono(checks.gray));assert.deepEqual(checks.original,[220,38,38,255]);
    assert.equal(checks.looks.length,8);
    for(const [name,mid,again,rev] of checks.looks){assert.deepEqual(again,mid,name);assert.deepEqual(rev,mid,name);}
    assert.equal(checks.picked,'#dc2626');
    assert.ok(checks.replaced[1]>checks.replaced[0]);assert.deepEqual(checks.unchanged,checks.blue);
    assert.deepEqual(checks.pair[0],checks.original);assert.deepEqual(checks.pair[1],checks.blue);assert.ok(mono(checks.pair[2]));
    assert.notDeepEqual(checks.lit,checks.dark);assert.equal(checks.undone,0);
    assert.deepEqual(checks.inside,checks.original);assert.ok(mono(checks.outside));
    assert.notDeepEqual(checks.local[0],checks.original);assert.deepEqual(checks.local[1],checks.blue);
    report.cases.push('Eight presets, exact reverse, color picker, replacement, two origins, moving light and both brush modes');
    const extra=await maker(`(()=>{
        const $=id=>document.getElementById(id),g=cvs.getContext('2d');
        const click=id=>$(id).click(),seek=t=>set('timeline',t,'input');
        const set=(id,value,event='change')=>{$(id).value=value;$(id).dispatchEvent(new Event(event));};
        const pg=()=>MakerAPI.getExportJSON().config;
        const initial=pg();
        const pixel=(x,y=.5)=>[...g.getImageData(cvs.width*x,cvs.height*y,1,1).data];
        const preset=id=>document.querySelector('[data-preset="'+id+'"]').click();
        const pt=(x,y)=>{const r=guide.getBoundingClientRect();return {isPrimary:true,button:0,pointerId:1,clientX:r.left+x*r.width,clientY:r.top+y*r.height};};
        const tap=(x,y)=>{const p=pt(x,y);guide.onpointerdown(p);guide.onpointerup(p);};
        const capture=guide.setPointerCapture;guide.setPointerCapture=()=>{};
        click('area');click('clearArea');click('done');
        preset('night');click('end');const night=pixel(.2),nightRight=pixel(.8);
        click('reverse');click('end');const sunrise=pixel(.2);click('reverse');
        click('compare');tap(.7,.5);const compare=[pixel(.2),pixel(.8)];
        tap(.1,.5);const compareMoved=pixel(.2);click('toolDone');
        set('originMode','path');
        guide.onpointerdown(pt(.1,.3));guide.onpointermove(pt(.65,.3));guide.onpointermove(pt(.65,.75));guide.onpointerup(pt(.2,.75));
        click('toolDone');const path=pg().path;
        seek(1.35);const pathPixels=[pixel(.1,.3),pixel(.2,.75)];
        set('vignette',-85,'input');click('end');const vignette=pixel(.04,.04);
        click('vignetteCenter');tap(.04,.04);click('toolDone');click('end');const refocused=pixel(.04,.04);
        set('vignette',0,'input');click('end');
        preset('replace');click('autoObject');tap(.22,.5);click('autoApply');
        const auto=pg().region;
        click('erase');brush.value=16;tap(.22,.5);click('done');click('end');
        const replacement=[pixel(.22),pixel(.36),pixel(.9,.13)];
        click('area');click('undo');click('done');click('end');const undoErase=pixel(.22);
        click('journey');seek(0);const first=pixel(.25);
        seek(2);const middle=pixel(.25);
        seek(4);const last=pixel(.25);
        click('reverse');seek(0);const backwards=pixel(.25);click('reverse');
        click('addMood');const stops=pg().journey.length;
        click('continuous');const duration=pg().duration,follow=pg().keepUntilSlideEnd;
        set('cycle','alternate');set('cycleFrom','original');set('cycleTo','night');
        set('period',4,'input');seek(0);const loopStart=pixel(.25);
        seek(2);const loopHalf=pixel(.25);seek(4);const loopEnd=pixel(.25);
        click('keepUntilSlideEnd');const manual=!$('duration').disabled;
        click('keepUntilSlideEnd');
        $('lookName').value='Evening';click('saveLook');
        const stored=JSON.parse(localStorage.getItem('movement.color-mood.looks.v1'))[0];
        click('single');set('savedLooks','Evening');
        const loaded=pg();
        const loadedLook=[loaded.mode,loaded.cycleTo,loaded.period,loaded.region?.width,loaded.path.length];
        MakerAPI.loadEditConfig(initial);guide.setPointerCapture=capture;
        return {night,nightRight,sunrise,compare,compareMoved,path,pathPixels,vignette,refocused,
            region:auto?.width,replacement,undoErase,first,middle,last,backwards,stops,duration,follow,
            loopStart,loopHalf,loopEnd,manual,stored,loadedLook};
    })()`);
    report.extra=extra;
    assert.notDeepEqual(extra.night,checks.original);assert.deepEqual(extra.sunrise,checks.original);
    assert.deepEqual(extra.compare,[checks.original,extra.nightRight]);assert.deepEqual(extra.compareMoved,extra.night);
    assert.equal(extra.path.length,8);assert.notDeepEqual(extra.pathPixels[0],extra.pathPixels[1]);
    assert.ok(extra.vignette[0]<extra.refocused[0]);assert.ok(extra.region>0);
    assert.deepEqual(extra.replacement[0],checks.original);
    assert.notDeepEqual(extra.replacement[1],checks.original);
    assert.deepEqual(extra.replacement[2],checks.original,'a disconnected red patch is left untouched');
    assert.deepEqual(extra.undoErase,extra.replacement[1]);
    assert.notDeepEqual(extra.first,extra.middle);assert.notDeepEqual(extra.middle,extra.last);
    assert.deepEqual(extra.backwards,extra.last);assert.equal(extra.stops,4);
    assert.equal(extra.duration,8);assert.ok(extra.follow&&extra.manual);
    assert.notDeepEqual(extra.loopStart,extra.loopHalf);assert.deepEqual(extra.loopStart,extra.loopEnd);
    for(const key of ['imgSrc','points','path','strokes','region','duration'])assert.ok(!(key in extra.stored.look));
    assert.deepEqual(extra.loadedLook,['continuous','night',4,extra.region,8]);
    report.cases.push('Day to Night, comparison, path, vignette, connected selection, journey, continuous animation and personal presets');
    await set('flow','smoke','change');await set('light','cool','change');
    await maker(`(()=>{for(let i=0;i<200;i++){intensity.value=(i%100)+1;intensity.dispatchEvent(new Event('input'));}})()`);
    await click('restart');
    await until(()=>maker("+timeline.value>0 && +timeline.value<4"),'replay');
    const stress=await maker('MakerAPI.runStressCheck()');
    assert.ok(stress.safe&&stress.instances===2);
    await click('continuous');await set('cycle','alternate','change');
    await set('cycleTo','night','change');
    const settings=await config();
    assert.equal(settings.mode,'continuous');assert.equal(settings.duration,8);
    assert.equal(settings.preset,'moon');assert.equal(settings.points.length,2);
    assert.equal(settings.strokes.length,1);assert.equal(settings.light,'cool');assert.equal(settings.flow,'smoke');
    report.cases.push('Large image, rapid edits and replay');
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

    assert.equal((await config()).preset,'tint');assert.equal((await config()).originMode,'left');
    assert.equal((await config()).duration,2.5);assert.equal((await config()).targetColor,'#aa7755');
    await maker("document.querySelector('[data-preset=replace]').click()");
    await maker(`(()=>{
      document.getElementById('autoObject').click();
      const r=guide.getBoundingClientRect();
      const p={isPrimary:true,button:0,pointerId:5,clientX:r.left+r.width*.6,clientY:r.top+r.height*.6};
      guide.onpointerdown(p);guide.onpointerup(p);
      document.getElementById('autoApply').click();
      document.getElementById('done').click();
      const current=MakerAPI.getExportJSON().config;
      MakerAPI.loadEditConfig({...current,originMode:'path',path:[0,0,.6,.6,.8,.2],vignette:-40});
    })()`);
    assert.equal((await config()).region.width,256);
    await click('end');
    assert.equal(await maker("cvs.getContext('2d').getImageData(1,1,1,1).data[3]"),0);
    await js(editor, hub+".getElementById('globalApplyBtn').click()");
    await delay(200);
    report.cases.push('Legacy foreground opened as Custom Tint, replacement preserved transparency');
    await js(editor, 'saveProject()');
    // Real editor playback preview, both placements, reopen, slide navigation.
    for (let visit = 0; visit < 2; visit++) {
        await js(editor, 'openPlaybackModal({ startSlide: 0, autoPlay: 0 })');
        const player = code => js(editor, `document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
        await until(() => player("document.getElementById('posLabel')?.textContent === '1' && !document.getElementById('startBtn').disabled"), 'preview ready');
        await player("document.getElementById('playPauseBtn').click()"); await delay(1300);
        const dimensions = await player("[...document.querySelectorAll('canvas.layer-bg, canvas.layer-fg')].map(c => ({layer:c.className, pixels:c.width*c.height}))");
        assert.ok(dimensions.some(c => c.layer === 'layer-bg')); assert.ok(dimensions.some(c => c.layer === 'layer-fg'));
        assert.ok(dimensions.every(c => c.pixels <= 510208));
        await player("document.getElementById('nextBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '2'"), 'next');
        await player("document.getElementById('prevBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '1'"), 'previous');
        await js(editor, 'closePlaybackModal()');
    }
    report.cases.push('Editor preview: both placements, repeated reopening and next/previous navigation');
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'mood')`);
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
    assert.ok(fg.region.rows.length&&fg.path.length===6&&fg.focusX===.5);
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
    console.log('MOOD_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
