const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, dialog } = require('electron');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_ZOOM_STATES_FIXTURE;
const engine = process.env.MOVEMENT_STATES_ENGINE === 'blur' ? 'blur' : 'zoom';
if (!fixture || !path.isAbsolute(fixture) || fs.existsSync(fixture)) throw Error('Expected a new fixture directory');
fs.mkdirSync(fixture, { recursive: true });
for (const name of ['userData', 'documents', 'downloads']) { const dir = path.join(fixture, name); fs.mkdirSync(dir); app.setPath(name, dir); }
app.disableHardwareAcceleration();
app.getAppPath = () => root;
app.getVersion = () => require('../../package.json').version;
Object.defineProperty(app, 'isPackaged', { value: true });
const storage = require('../../desktop/services/storage-location-service.cjs');
const storageRoot = path.join(fixture, 'workspaces');
storage.resolvePortableStorageRoot = storage.resolvePackagedStorageRoot = () => storageRoot;
const errors = [];
const progress = label => { fs.appendFileSync(path.join(fixture, 'progress.txt'), label + '\n'); console.log(label); };
dialog.showErrorBox = (title, message) => errors.push(title + ': ' + message);
app.on('browser-window-created', (_, win) => { win.on('show', () => win.hide()); });
app.on('web-contents-created', (_, contents) => {
    contents.setBackgroundThrottling(false);
    contents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
});
const js = (win, code) => win.webContents.executeJavaScript(code, true);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
    for (let i = 0; i < 300; i++) { if (await check()) return; await delay(30); }
    throw Error('Timeout: ' + label + '\n' + errors.join('\n'));
}
require('../../desktop/main.cjs');
app.whenReady().then(async () => {
    setTimeout(() => app.exit(2), 110000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const workspace = await js(library, "movementDesktop.createWorkspace('Zoom States Test')");
    const dir = path.join(storageRoot, 'Zoom States Test', 'zoom-states'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
    for (const [name, w, h, color] of [['background', 1600, 1000, '#395e49'], ['item', 500, 800, '#fbbf24']]) {
        const data = await js(library, `(() => { const c = document.createElement('canvas'); c.width=${w}; c.height=${h}; const g=c.getContext('2d'); g.fillStyle='${color}'; g.fillRect(0,0,c.width,c.height); g.fillStyle='#fff'; g.fillRect(50,50,100,100); return c.toDataURL(); })()`);
        fs.writeFileSync(path.join(dir, 'img', name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
    }
    const config = engine === 'blur' ? {
        imgSrc:'img/item.png', zoomStart:.8, xStart:.5, yStart:.5, zoomEnd:1.4, xEnd:.4, yEnd:.6,
        blurStart:20, blurEnd:0, mode:'in', blurIntensity:20, duration:.3, startDelay:.1, easing:'linear'
    } : { imgSrc: 'img/item.png', zoomStart: .8, xStart: .5, yStart: .5, brightStart: 1, startOpacity: 1,
        zoomEnd: 1.4, xEnd: .4, yEnd: .6, brightEnd: .8, endOpacity: .7, duration: .3, startDelay: .1, easing: 'linear' };
    const flow = { schemaVersion: 2, title: 'Zoom states', defaultBeatSeconds: 60, slides: [
        { id: 'one', seconds: 60, transition: 'none', background: { src: 'background.png' }, foregroundLayers: [
            { name: 'Image', src: 'item.png', effect: { engine, config } }
        ], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'zoom-states')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded');
    editor.setSize(1600, 1000);
    const makerPath = "document.getElementById('effects-iframe').contentDocument.getElementById('toolFrame').contentWindow";
    const maker = code => js(editor, `${makerPath}.eval(${JSON.stringify(code)})`);
    async function open(target = 'fg:0') {
        await js(editor, `selectSlide(0); openEffectInHub(${JSON.stringify(target)})`);
        await until(() => js(editor, `!!document.getElementById('effects-iframe').contentDocument?.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'maker');
        // Wait for the media bridge to finish replacing the provisional blob URL.
        await until(() => maker("window.imgData.startsWith('data:') && !document.querySelector('.resize-handle').hidden"), 'image');
    }
    const pixels = () => maker("document.getElementById('cvs').toDataURL()");
    const values = () => maker('MakerAPI.getExportJSON().config');
    const click = id => maker(`document.getElementById('${id}').click()`);
    // Hidden Electron windows do not deliver compositor frames reliably. Drive
    // the real engine's animation callbacks with explicit timestamps instead.
    const clockScript = `window.testFrames=new Map();window.testFrameId=0;
        window.requestAnimationFrame=fn=>{const id=++window.testFrameId;testFrames.set(id,fn);return id};
        window.cancelAnimationFrame=id=>testFrames.delete(id);
        window.testTick=time=>{const callbacks=[...testFrames.values()];testFrames.clear();callbacks.forEach(fn=>fn(time))};void 0;`;
    async function drag(selector, dx, dy) {
        const coords = await js(editor, `(() => { const hub=document.getElementById('effects-iframe'); const frame=hub.contentDocument.getElementById('toolFrame'); const target=frame.contentDocument.querySelector(${JSON.stringify(selector)}); const r=target.getBoundingClientRect(), a=hub.getBoundingClientRect(), b=frame.getBoundingClientRect(); return {x:Math.round(a.x+b.x+r.x+r.width/2),y:Math.round(a.y+b.y+r.y+r.height/2)}; })()`);
        editor.webContents.sendInputEvent({ type:'mouseDown',...coords,button:'left',clickCount:1 });
        editor.webContents.sendInputEvent({ type:'mouseMove',x:coords.x+dx,y:coords.y+dy,button:'left' });
        editor.webContents.sendInputEvent({ type:'mouseUp',x:coords.x+dx,y:coords.y+dy,button:'left',clickCount:1 });
        await delay(80);
    }
    await open();
    await until(() => maker("!!document.querySelector('#background-layer img')"), 'foreground background');
    if (engine === 'blur') {
        assert.equal(await maker("document.getElementById('blurIntensity').checkVisibility()"),true);
        await maker(`{const n=document.getElementById('blurIntensity');for(let i=0;i<200;i++){n.value=i%51;n.dispatchEvent(new Event('input'));}}`);
        assert.equal((await values()).blurStart,46);
        await click('endBtn');
        await maker("document.getElementById('n-blurIntensity').value=7;document.getElementById('n-blurIntensity').dispatchEvent(new Event('input'));");
        await click('swapStartEnd');
        assert.deepEqual(await values(),{...config,zoomStart:1.4,xStart:.4,yStart:.6,zoomEnd:.8,xEnd:.5,yEnd:.5,
            blurStart:7,blurEnd:46,mode:'out',blurIntensity:46});
        await maker("MakerAPI.loadEditConfig("+JSON.stringify(config)+")");
    }
    assert.equal(await maker("document.querySelector('#preciseAdjustments summary').checkVisibility()"), true);
    assert.equal(await maker("document.getElementById('zoomStart').checkVisibility()"), false, 'sliders are initially collapsed');
    await maker("document.querySelector('#preciseAdjustments summary').click()");
    await until(() => maker("document.getElementById('zoomStart').checkVisibility()"), 'expanded Start sliders');
    await click('endBtn');
    assert.equal(await maker("document.getElementById('zoomEnd').checkVisibility()"), true);
    await click('runBtn');
    assert.equal(await maker("document.getElementById('preciseAdjustments').open"), false, 'playback collapses controls instead of leaving an empty panel');
    await maker("document.querySelector('#preciseAdjustments summary').click()");
    await until(() => maker("document.getElementById('endBtn').getAttribute('aria-pressed')==='true' && document.getElementById('zoomEnd').checkVisibility()"), 'opening adjustments restores End from playback');
    await maker("document.querySelector('#preciseAdjustments summary').click()");
    await click('startBtn');
    assert.deepEqual(await values(), config);
    assert.deepEqual(await maker("[document.getElementById('startControls').hidden,document.getElementById('endControls').hidden]"), [false,true]);
    const initial = await pixels(); await delay(600); assert.equal(await pixels(), initial, 'Start stays still');
    await drag('[data-corner="2"]',-20,-30);
    const resized = await values(); assert.ok(resized.zoomStart < .8); assert.equal(resized.zoomEnd, 1.4);
    await drag('#image-outline', 12, 8);
    const moved = await values(); assert.ok(moved.xStart < resized.xStart); assert.ok(moved.yStart < resized.yStart);
    const startPixels = await pixels();
    await click('endBtn');
    assert.deepEqual(await maker("[document.getElementById('startControls').hidden,document.getElementById('endControls').hidden]"), [true,false]);
    await drag('[data-corner="0"]',15,20);
    const endChanged = await values(); assert.ok(endChanged.zoomEnd < 1.4); assert.equal(endChanged.zoomStart,moved.zoomStart);
    assert.equal(endChanged.xStart,moved.xStart);
    assert.equal(await maker("[...document.querySelectorAll('.resize-handle')].every(h=>{const r=h.getBoundingClientRect(),a=document.getElementById('preview-area').getBoundingClientRect();return r.left>=a.left&&r.right<=a.right&&r.top>=a.top&&r.bottom<=a.bottom})"),true);
    const endPixels = await pixels(); await delay(600); assert.equal(await pixels(),endPixels,'End stays still');
    const frameRect = () => maker("JSON.stringify(document.getElementById('image-stage').getBoundingClientRect().toJSON())");
    const editingFrame = await frameRect();
    await click('startBtn'); assert.equal(await frameRect(),editingFrame,'Start and End use the same frame size');
    await click('endBtn');
    await maker(clockScript);
    await click('runBtn');
    assert.equal(await frameRect(),editingFrame,'animation keeps the same preview frame');
    assert.equal(await maker("[...document.querySelectorAll('.resize-handle')].every(h=>h.hidden)"),true);
    assert.equal(await pixels(),startPixels,'animation begins at Start');
    await delay(150); await maker('testTick(1000);testTick(1400)');
    assert.ok(await pixels()===endPixels,'animation ends at End');
    await click('runBtn'); await delay(150); await maker('testTick(2000);testTick(2150)');
    assert.ok(await pixels()!==startPixels && await pixels()!==endPixels,'animation draws an intermediate frame');
    await click('startBtn'); await delay(500);
    assert.equal(await pixels(),startPixels,'Start cancels an animation');
    assert.deepEqual(await values(),endChanged,'switching modes does not modify saved states');
    progress('Independent states, real corner and image drags, crop bounds, and animation verified');
    await js(editor, "document.getElementById('effects-iframe').contentDocument.getElementById('globalApplyBtn').click()");
    await delay(150); await js(editor,'saveProject()');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'flow.json'),'utf8')).slides[0].foregroundLayers[0].effect.config,endChanged);
    await open(); assert.deepEqual(await values(),endChanged); assert.equal(await pixels(),startPixels);
    await click('endBtn'); assert.equal(await pixels(),endPixels);
    await js(editor,'closeEffectsHub(true)');
    // Use identical image bytes as a data URL so player pixels are readable.
    const data = 'data:image/png;base64,' + fs.readFileSync(path.join(dir,'img/item.png')).toString('base64');
    await js(editor, `state.slides[0].foregroundLayers[0].effect.json.config.imgSrc=${JSON.stringify(data)};openPlaybackModal({startSlide:0,autoPlay:0})`);
    const player = code => js(editor, `document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
    await until(() => player("document.getElementById('posLabel')?.textContent==='1'&&!document.getElementById('startBtn').disabled"),'player');
    await player(clockScript);
    await player("document.getElementById('playPauseBtn').click()"); await delay(300);
    await player('testTick(1000);testTick(1500)');
    assert.equal(await player("document.querySelector('canvas.layer-fg').toDataURL()"),endPixels,'slideshow finishes at the exact saved End pixels');
    await js(editor,'closePlaybackModal()');
    await js(editor, `state.slides[0].bgEffect={json:{engine:'${engine}',config:${JSON.stringify({...endChanged,imgSrc:'img/background.png'})}}}`);
    await open('bg');
    assert.equal(await maker("document.getElementById('background-layer').childElementCount"),0,'background Zoom does not duplicate the background');
    await click('copyStartToEnd');
    const copied=await values(); assert.equal(copied.zoomStart,copied.zoomEnd); assert.equal(copied.startOpacity,copied.endOpacity);
    if (engine === 'blur') assert.equal(copied.blurStart,copied.blurEnd);
    if (engine === 'blur') {
        const win = new BrowserWindow({show:false,width:1200,height:780,
            webPreferences:{offscreen:true,sandbox:true,backgroundThrottling:false}});
        let lastPaint;
        win.webContents.on('paint', (_, rect, image) => { lastPaint = image; });
        await win.loadURL(await maker("location.href.split('?')[0]"));
        const scene = 'data:image/webp;base64,' + fs.readFileSync(path.join(root,'img/bg_wanaka.webp')).toString('base64');
        await js(win, `window.imgData=${JSON.stringify(scene)};MakerAPI.loadEditConfig({blurStart:5,blurEnd:0,zoomEnd:1.2});`);
        await until(() => js(win, "!document.querySelector('.resize-handle').hidden"),'Blur example');
        await delay(350);
        if (lastPaint) fs.writeFileSync(path.join(fixture,'blur.png'),lastPaint.toPNG());
        win.setContentSize(620,460);
        await js(win, "document.getElementById('endBtn').click()");
        await delay(300);
        assert.ok(await js(win, `['startBtn','endBtn','swapStartEnd','runBtn','blurIntensity','n-blurIntensity','cvs'].every(id=>{
            const r=document.getElementById(id).getBoundingClientRect();
            return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight && r.height>0;
        })`));
        if (lastPaint) fs.writeFileSync(path.join(fixture,'blur-small.png'),lastPaint.toPNG());
        const stress = await js(win, `(async () => {
            const {mount} = await import('/effects/blur-engine.js');
            const big = document.createElement('canvas');big.width=6000;big.height=4000;
            big.getContext('2d').drawImage(document.getElementById('cvs'),0,0,6000,4000);
            const image = new Image();image.src=big.toDataURL('image/jpeg');await image.decode();
            big.width=big.height=1;
            const preloadedImages = new Map([['large',image]]);
            let ticks=0, paints=0;
            const stops = ['background','foreground'].map(layerPlacement=>{
                const c=document.createElement('canvas'),ctx=c.getContext('2d'),draw=ctx.drawImage;
                ctx.drawImage=function(...args){paints++;return draw.apply(this,args);};
                const stop=mount(c,ctx,{layerPlacement,imgSrc:'large',preloadedImages,zoomEnd:5,blurStart:50,duration:1.5});
                if (c.width*c.height>2073600) throw Error('Exceeded surface budget');
                return stop;
            });
            for(let i=0;i<20;i++)stops[i%2].restart();
            paints=0;
            const heartbeat=setInterval(()=>ticks++,25);
            await new Promise(resolve=>setTimeout(resolve,2100));
            clearInterval(heartbeat);
            stops.forEach(stop=>stop());
            return {ticks,paints};
        })()`);
        assert.ok(stress.ticks>30 && stress.paints>20,JSON.stringify(stress));
        progress('Blur stress '+JSON.stringify(stress));
        win.destroy();

        // Open the real creation path. Editing the existing .3 s effect above
        // must not have inherited this slide's 60 s override.
        await js(editor,'closeEffectsHub(true)');
        const hub = "document.getElementById('effects-iframe').contentDocument";
        async function checkNewDuration(expected) {
            await js(editor,"openEffectsHub('bg')");
            await until(() => js(editor,`!!${hub}?.querySelector('.effect-btn')`),'effect choices');
            await js(editor,`[...${hub}.querySelectorAll('.effect-btn')].find(b=>b.textContent==='blur').click()`);
            await until(() => js(editor,`!!${hub}?.getElementById('toolFrame')?.contentWindow?.MakerAPI`),'new Blur');
            assert.equal(await maker("document.getElementById('duration').valueAsNumber"),expected);
            assert.equal((await values()).duration,expected);
            await maker("const d=document.getElementById('duration');d.value=4.5;d.dispatchEvent(new Event('input'));");
            assert.equal((await values()).duration,4.5);
            await js(editor,'closeEffectsHub(true)');
            await until(() => js(editor,`!${hub}?.querySelector('.effect-btn')`),'closed hub');
        }
        await checkNewDuration(62);
        await js(editor,'state.slides[0].duration=null');
        await checkNewDuration(7);
        const pcm = 7392 * 16, wav = Buffer.alloc(44 + pcm);
        wav.write('RIFF'); wav.writeUInt32LE(pcm+36,4); wav.write('WAVEfmt ',8);
        wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
        wav.writeUInt32LE(8000,24); wav.writeUInt32LE(16000,28); wav.writeUInt16LE(2,32);
        wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(pcm,40);
        await js(editor,`state.slides[0].audioLayers=[{src:new File([Uint8Array.from(atob('${wav.toString('base64')}'),c=>c.charCodeAt(0))],'voice.wav',{type:'audio/wav'})}];normalizeAudioLayersForSlide(state.slides[0]);void 0`);
        await checkNewDuration(9.4);
        await js(editor,'state.slides[0].duration=12');
        await checkNewDuration(14);
    }
    assert.deepEqual(errors,[]);
    console.log('ZOOM_STATES_BROWSER_OK '+fixture); app.exit(0);
}).catch(error=>{console.error(error.stack,errors);app.exit(1);});
