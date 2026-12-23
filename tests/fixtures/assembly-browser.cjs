// Real desktop integration and Chromium stress test. All projects are disposable.
// Run through MOVEMENT_TEST_ASSEMBLY_BROWSER=1 node --test tests/scattered-idea-effect.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, session, dialog } = require('electron');
const { buildPortablePlayerHtml } = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_ASSEMBLY_FIXTURE;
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
    setTimeout(() => { console.error('ASSEMBLY_BROWSER_TIMEOUT'); app.exit(2); }, 120000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Assembly Test')");
    const dir = path.join(storageRoot, 'Assembly Test', 'assembly'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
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
    const flow = { schemaVersion: 2, title: 'Assembly', openingImage: 'large.png', defaultBeatSeconds: 8, slides: [
        { id: 'both', seconds: 8, text: 'Two instances', transition: 'none', background: { src: 'large.png' },
            foregroundLayers: [{ name: 'Closing', src: 'item.png', effect: { enabled:true, engine:'scattered-idea',
                config:{ count:16, spread:80, duration:2.5, startDelay:.4, imgSrc:'img/item.png' } } }], audioLayers: [] },
        { id: 'plain', seconds: 60, text: 'Navigation cleanup', transition: 'none', background: { src: 'large.png' }, foregroundLayers: [], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'assembly')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded editor');
    editor.setSize(1440, 1000);
    await js(editor, "selectSlide(0); openEffectsHub('bg')");
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const button = `[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='Assemble & Scatter')`;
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

    assert.equal((await config()).mode,'assemble');
    assert.equal((await config()).shape,'puzzle');
    await set('startDelay',.5,'change');await click('fit');
    assert.equal((await config()).duration,7.5);
    await click('keepCompleted');
    assert.equal((await config()).duration,6.5);
    assert.equal(await maker("Number(timeline.max)"),8);
    await click('keepCompleted');
    assert.equal((await config()).duration,7.5);
    await set('startDelay',0,'change');await set('duration',4,'change');
    assert.equal((await config()).fitSlide,false);
    const styles=await maker(`(()=>{
        const $=id=>document.getElementById(id),g=cvs.getContext('2d');
        const original=MakerAPI.getExportJSON().config;
        const set=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new Event(id==='timeline'?'input':'change'));};
        const sample=t=>{
            set('timeline',t);
            const data=g.getImageData(0,0,cvs.width,cvs.height).data;
            let alpha=0,red=0;
            for(let i=0;i<data.length;i+=28){alpha+=data[i+3];red+=data[i];}
            return {alpha,red};
        };
        const list=[];
        for(const option of $('preset').options){
            if(!option.value)continue;
            set('preset',option.value);
            const c=MakerAPI.getExportJSON().config;
            const mid=sample(c.duration*.48),start=sample(0),end=sample(c.duration);
            const accent=sample(c.duration-.31);
            list.push({name:option.value,mid,start,end,accent,c});
        }
        set('preset','final');const hold=[sample(2.8),sample(3.4)];
        set('motion','flip');const flip=sample(1.4);
        MakerAPI.loadEditConfig(original);
        return {list,hold,flip};
    })()`);
    assert.equal(styles.list.length,7);
    for(const {name,mid,start,end,accent,c} of styles.list){
        assert.ok(mid.alpha>0,name);
        if(c.board)assert.ok(start.alpha>0&&start.alpha<end.alpha,'empty sockets');
        if(c.finish==='sparkle'||c.finish==='glow')assert.ok(accent.red>end.red,name);
        if(c.mode==='scatter')assert.equal(end.alpha,0);
    }
    assert.deepEqual(styles.hold[0],styles.hold[1]);assert.ok(styles.flip.alpha>0);
    report.cases.push('Seven presets, puzzle sockets, shadows, pause, flip, glow and sparkles');
    const checks=await maker(`(()=>{
        const $=id=>document.getElementById(id),g=cvs.getContext('2d');
        const pixel=(x,y)=>g.getImageData(cvs.width*x,cvs.height*y,1,1).data[3];
        const seek=t=>{timeline.value=t;timeline.dispatchEvent(new Event('input'));};
        const sample=()=>{
            const data=g.getImageData(0,0,cvs.width,cvs.height).data;
            let sum=0;for(let i=3;i<data.length;i+=32)sum+=data[i];return sum;
        };
        $('start').click();const blank=sample();
        $('end').click();const whole=sample();
        const stats=[];
        for(const b of shapes.children){
            b.click();seek(2);const mid=sample();
            seek(3);seek(2);const repeated=sample();
            $('reverse').click();seek(2);const reversed=sample();
            $('end').click();const gone=sample();
            stats.push([b.dataset.shape,mid,repeated,reversed,gone]);
            $('reverse').click();
        }
        shapes.firstElementChild.click();
        $('progressive').click();seek(1);const first=sample();seek(3);const later=sample();
        $('area').click();
        const r=guide.getBoundingClientRect(),capture=guide.setPointerCapture;
        const pt=x=>({isPrimary:true,button:0,pointerId:1,clientX:r.left+x*r.width,clientY:r.top+.5*r.height});
        guide.setPointerCapture=()=>{};brush.value=30;
        guide.onpointerdown(pt(.3));guide.onpointermove(pt(.65));guide.onpointerup(pt(.7));guide.setPointerCapture=capture;
        $('undo').click();const undone=MakerAPI.getExportJSON().config.strokes.length;
        $('redo').click();$('done').click();$('start').click();const masked=[pixel(.5,.5),pixel(.15,.12)];
        $('end').click();const intact=sample();
        $('keepCompleted').click();seek(5);const after=pixel(.5,.5);$('keepCompleted').click();
        return {blank,whole,stats,first,later,masked,intact,after,undone,pixels:cvs.width*cvs.height};
    })()`);
    assert.ok(checks.pixels<=2073600);assert.equal(checks.blank,0);
    for(const [shape,mid,repeat,reversed,gone] of checks.stats){
        assert.ok(mid>0&&mid<checks.whole,shape);assert.equal(mid,repeat);assert.equal(mid,reversed);assert.equal(gone,0);
    }
    assert.ok(checks.first>0&&checks.first<checks.later&&checks.later<checks.whole);
    assert.deepEqual(checks.masked,[0,255]);assert.equal(checks.whole,checks.intact);
    assert.equal(checks.after,0);assert.equal(checks.undone,0);
    report.cases.push('All five cuts, exact reverse, progressive reveal, paint, undo and hold');
    const late=await maker(`(()=>{
        const $=id=>document.getElementById(id);
        $('revealLast').click();
        const r=guide.getBoundingClientRect(),capture=guide.setPointerCapture;
        const pt={isPrimary:true,button:0,pointerId:5,clientX:r.left+.37*r.width,clientY:r.top+.49*r.height};
        guide.setPointerCapture=()=>{};brush.value=6;guide.onpointerdown(pt);guide.onpointerup(pt);guide.setPointerCapture=capture;
        $('undo').click();
        const undo=MakerAPI.getExportJSON().config;
        $('redo').click();$('done').click();
        const selected=$('help').textContent;
        $('finalDelay').value=2;$('finalDelay').dispatchEvent(new Event('input'));
        function sample(t){
            timeline.value=t;timeline.dispatchEvent(new Event('input'));
            const g=cvs.getContext('2d');
            return [.37,.65,.15].map(x=>g.getImageData(x*cvs.width,.49*cvs.height,1,1).data[3]);
        }
        const pause=sample(2.1);
        $('reverse').click();const reverse=sample(1.9);$('reverse').click();
        return {undo,selected,pause,reverse};
    })()`);
    assert.equal(late.undo.lastStrokes.length,0);assert.equal(late.undo.strokes.length,1);
    assert.match(late.selected,/will arrive last/);
    assert.deepEqual(late.pause,[0,255,255]);assert.deepEqual(late.reverse,late.pause);
    report.cases.push('Independent moving area and final-piece brush, undo and reverse');
    await set('order','spiral','change');await click('board');await click('depth');
    await set('finish','click','change');
    await set('motion','gravity','change');await set('direction','top','change');
    await maker(`(()=>{for(let i=0;i<200;i++){count.value=4+i%117;count.dispatchEvent(new Event('input'));}
        count.value=120;count.dispatchEvent(new Event('input'));})()`);
    await delay(350);
    await click('restart');
    await until(()=>maker("+timeline.value>0 && +timeline.value<4"),'animation advancing on replay');
    assert.equal(await maker("warning.textContent"),'');
    await set('motion','flip','change');await click('restart');
    const settings=await config();
    assert.equal(settings.count,120);assert.equal(settings.motion,'flip');
    assert.equal(settings.lastStrokes.length,1);assert.equal(settings.finalDelay,2);
    assert.equal(settings.order,'spiral');assert.ok(settings.board&&settings.depth);
    assert.equal(settings.finish,'click');assert.equal(settings.sound,'off');
    assert.equal(settings.strokes.length,1);assert.equal(settings.progressive,true);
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

    assert.equal((await config()).mode,'scatter');
    assert.equal((await config()).count,16);
    assert.equal((await config()).duration,2.5);
    await set('motion','gravity','change');
    await js(editor, hub+".getElementById('globalApplyBtn').click()");
    await delay(200);
    report.cases.push('Legacy foreground opened as Scatter');
    await js(editor, 'saveProject()');
    // Real editor playback preview, both placements, reopen, slide navigation.
    for (let visit = 0; visit < 2; visit++) {
        await js(editor, 'openPlaybackModal({ startSlide: 0, autoPlay: 0 })');
        const player = code => js(editor, `document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
        await until(() => player("document.getElementById('posLabel')?.textContent === '1' && !document.getElementById('startBtn').disabled"), 'preview ready');
        await player("document.getElementById('playPauseBtn').click()"); await delay(1300);
        const dimensions = await player("[...document.querySelectorAll('canvas.layer-bg, canvas.layer-fg')].map(c => ({layer:c.className, pixels:c.width*c.height}))");
        assert.ok(dimensions.some(c => c.layer === 'layer-bg')); assert.ok(dimensions.some(c => c.layer === 'layer-fg'));
        assert.ok(dimensions.every(c => c.pixels <= 2073600));
        await player("document.getElementById('nextBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '2'"), 'next');
        await player("document.getElementById('prevBtn').click()"); await until(() => player("document.getElementById('posLabel').textContent === '1'"), 'previous');
        await js(editor, 'closePlaybackModal()');
    }
    report.cases.push('Editor preview: both placements, repeated reopening and next/previous navigation');
    await js(library, `movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)}, 'assembly')`);
    let full;
    await until(() => full = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/player/local-player.html')), 'full player');
    await until(() => js(full, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'full ready');
    await js(full, "document.getElementById('startBtn').click()"); await delay(1400);
    assert.ok(await js(full, "document.querySelector('canvas.layer-bg') && document.querySelector('canvas.layer-fg') !== null"));
    report.cases.push('Full desktop player: background and foreground');
    full.destroy();
    // Portable player is loaded directly from file with all network blocked.
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'flow.json'), 'utf8'));
    fs.writeFileSync(path.join(dir, 'player.html'), buildPortablePlayerHtml(root, saved));
    const portable = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    await portable.loadFile(path.join(dir, 'player.html'));
    await until(() => js(portable, "document.getElementById('maxLabel')?.textContent === '2' && !document.getElementById('startBtn').disabled"), 'portable ready');

    await js(portable,`window.cues=0;const startNode=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(...args){window.cues++;return startNode.apply(this,args)};
      document.getElementById('startBtn').click();void 0`);
    await until(()=>js(portable,'window.cues>0'),'offline final click');
    assert.ok(await js(portable, "!!document.querySelector('canvas.layer-bg') && !!document.querySelector('canvas.layer-fg')"));
    await js(portable, "document.getElementById('nextBtn').click()"); await until(() => js(portable, "document.getElementById('posLabel').textContent === '2'"), 'portable next');
    await js(portable, "document.getElementById('prevBtn').click()"); await delay(1200);
    report.cases.push('Portable file playback: both placements, inherited background, navigation, zero network');
    assert.deepEqual(errors, []); assert.deepEqual(network, []);
    fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify({ ...report, errors, network }, null, 2));
    console.log('ASSEMBLY_BROWSER_OK ' + fixture ); app.exit(0);
}).catch(error => {
    console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, network }, null, 2)); app.exit(1);
});
