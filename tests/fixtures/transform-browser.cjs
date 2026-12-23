const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, dialog } = require('electron');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_TRANSFORM_FIXTURE;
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
    const workspace = await js(library, "movementDesktop.createWorkspace('Transform Test')");
    const dir = path.join(storageRoot, 'Transform Test', 'transform'); fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
    for (const [name, w, h, color] of [['background', 1600, 1000, '#395e49'], ['item', 500, 800, '#fbbf24']]) {
        const data = await js(library, `(() => { const c = document.createElement('canvas'); c.width=${w}; c.height=${h}; const g=c.getContext('2d'); g.fillStyle='${color}'; g.fillRect(0,0,c.width,c.height); g.fillStyle='#fff'; g.fillRect(50,50,100,100); return c.toDataURL(); })()`);
        fs.writeFileSync(path.join(dir, 'img', name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
    }
    const config = { imgSrc: 'img/item.png', x: 50, y: 50, width: 60, height: 60, scale: 1, opacity: 1, rotation: 0, anchor: 'center', fit: 'contain', flipX: false, flipY: false, brightness: 1, contrast: 1, saturation: 1, blur: 0 };
    const flow = { schemaVersion: 2, title: 'Transform test', defaultBeatSeconds: 60, slides: [
        { id: 'one', seconds: 60, transition: 'none', background: { src: 'background.png' }, foregroundLayers: [
            { name: 'Image', src: 'item.png', effect: { engine: 'transform', config } }
        ], audioLayers: [] }
    ] };
    fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(flow));
    await js(library, `movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)}, 'transform')`);
    await until(() => editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html')), 'editor');
    await until(() => js(editor, "typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"), 'loaded');
    editor.setSize(1600, 1000);
    const makerPath = "document.getElementById('effects-iframe').contentDocument.getElementById('toolFrame').contentWindow";
    const maker = code => js(editor, `${makerPath}.eval(${JSON.stringify(code)})`);
    async function open() {
        await js(editor, "selectSlide(0); openEffectInHub('fg:0')");
        await until(() => js(editor, `!!document.getElementById('effects-iframe').contentDocument?.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'maker');
        await until(() => maker("!document.querySelector('.resize-handle').hidden && !!document.querySelector('#background-layer img')"), 'image and background');
    }
    await open();
    progress('Maker ready');
    const configNow=()=>maker('MakerAPI.getExportJSON().config');
    const input=async (id,value)=>maker(`(()=>{const el=document.getElementById(${JSON.stringify(id)}); el.value=${JSON.stringify(value)};
        el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    const click=selector=>maker('document.querySelector('+JSON.stringify(selector)+').click()');
    const centerOf=selector=>js(editor,`(()=>{
        const hub=document.getElementById('effects-iframe'), frame=hub.contentDocument.getElementById('toolFrame');
        const r=frame.contentDocument.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
        const a=hub.getBoundingClientRect(),b=frame.getBoundingClientRect();
        return {x:Math.round(a.x+b.x+r.left+r.width/2),y:Math.round(a.y+b.y+r.top+r.height/2)};
    })()`);
    const mouse=async (type,point,modifiers=[])=>{
        editor.webContents.sendInputEvent({type,...point,button:'left',clickCount:1,modifiers:type==='mouseMove'?[...modifiers,'leftButtonDown']:modifiers});
        await delay(85);
    };
    const key=(id,k,extra={})=>maker(`document.getElementById('${id}').dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true,...${JSON.stringify(extra)}}))`);
    await delay(450);
    const main=await centerOf('#image-outline'), grip=await centerOf('#rotate-handle');
    const finish={x:main.x+main.y-grip.y,y:main.y-4};
    await maker("document.addEventListener('pointerdown', e=>window.lastDown=e,true)");
    await mouse('mouseDown',grip);
    await mouse('mouseMove',finish,['shift']);
    assert.equal(await maker("document.getElementById('angle').hidden"),false);
    await mouse('mouseUp',finish,['shift']);
    assert.equal((await configNow()).rotation,90);
    await key('preview-area','z',{ctrlKey:true});
    assert.equal((await configNow()).rotation,0);
    await key('preview-area','y',{ctrlKey:true});
    assert.equal((await configNow()).rotation,90);
    await maker("document.getElementById('rotate-handle').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    assert.equal((await configNow()).rotation,0);
    await mouse('mouseDown',main);
    const near={x:main.x+4,y:main.y+3};
    await mouse('mouseMove',near);
    // Hidden Chromium windows may coalesce OS moves until mouseup. Inspect
    // the guide mid-gesture using the captured pointer and stage coordinates.
    await maker("lastDown.target.dispatchEvent(new PointerEvent('pointermove',{pointerId:lastDown.pointerId,clientX:lastDown.clientX+4,clientY:lastDown.clientY+3}))");
    assert.equal(await maker("document.getElementById('guide-x').hidden"),false);
    await mouse('mouseUp',near);
    assert.equal((await configNow()).x,50);
    await mouse('mouseDown',main);
    await mouse('mouseMove',near,['alt']);
    await mouse('mouseUp',near,['alt']);
    assert.ok((await configNow()).x>50);
    await click('#undo');
    await key('preview-area','ArrowRight',{shiftKey:true});
    assert.ok(Math.abs((await configNow()).x-50-1000/1920)<1e-7);
    await click('[data-align="center"]');
    await key('preview-area','ArrowDown');
    assert.ok(Math.abs((await configNow()).y-50-100/1080)<1e-7);
    // At 60% height the contained 500x800 image occupies 405x648 stage pixels.
    for (const [action,axis,target] of [
        ['left','x',202.5], ['right','x',1717.5], ['middleX','x',960],
        ['top','y',324], ['bottom','y',756], ['middleY','y',540]
    ]) {
        await click('[data-align="'+action+'"]');
        const position=(await configNow())[axis]*(axis==='x'?1920:1080)/100;
        assert.ok(Math.abs(position-target)<1e-6,action+' alignment at '+position);
    }
    await input('width',40);
    assert.equal((await configNow()).height,40);
    await click('#lock');
    await input('width',60);
    assert.equal((await configNow()).height,40);
    await click('#lock');
    await click('[data-align="fit"]');
    assert.equal((await configNow()).height,100);
    await click('[data-align="fill"]');
    assert.equal((await configNow()).fit,'cover');
    await click('[data-reset="everything"]');
    await click('#undo');assert.equal((await configNow()).fit,'cover');
    await maker('MakerAPI.loadEditConfig('+JSON.stringify(config)+')');
    progress('Rotation, snapping, history, keyboard, lock and stage alignment completed');
    assert.deepEqual(await maker('MakerAPI.getExportJSON().config'), config);
    assert.equal(await maker("document.querySelector('#background-layer img').naturalWidth"), 1600);
    // Real Chromium mouse input, with coordinates across the nested Hub frames.
    const coords = await js(editor, `(() => { const hub=document.getElementById('effects-iframe'); const frame=hub.contentDocument.getElementById('toolFrame'); const win=frame.contentWindow; const handle=win.document.querySelector('[data-corner="2"]'); const r=handle.getBoundingClientRect(), a=hub.getBoundingClientRect(), b=frame.getBoundingClientRect(); return {x:Math.round(a.x+b.x+r.x+r.width/2),y:Math.round(a.y+b.y+r.y+r.height/2)}; })()`);
    editor.webContents.sendInputEvent({ type: 'mouseDown', ...coords, button: 'left', clickCount: 1 });
    editor.webContents.sendInputEvent({ type: 'mouseMove', x: coords.x - 45, y: coords.y - 60, button: 'left' });
    editor.webContents.sendInputEvent({ type: 'mouseUp', x: coords.x - 45, y: coords.y - 60, button: 'left', clickCount: 1 });
    await delay(150);
    const changed = await maker('MakerAPI.getExportJSON().config');
    progress('Mouse drag completed');
    assert.ok(changed.width < config.width, JSON.stringify({coords, changed}));
    assert.equal(changed.width, changed.height);
    assert.ok(changed.x < 50 && changed.y < 50);
    await maker("document.querySelector('[data-corner=\"2\"]').dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowRight',bubbles:true}))");
    assert.ok((await maker('MakerAPI.getExportJSON().config')).width > changed.width);
    progress('Keyboard resize completed');
    assert.equal(await maker("document.getElementById('advanced').open"), false);
    assert.equal(await maker("document.getElementById('anchor-handle').hidden"), true);
    await maker(`document.getElementById('advanced').open=true;
        document.getElementById('show-anchor').click();
        document.getElementById('flipX').click();
        window.turn = degrees => { const el=document.getElementById('rotation'); el.value=degrees; el.dispatchEvent(new Event('input')); };
        turn(30);`);
    const before = await maker('MakerAPI.getExportJSON().config');
    const outline = () => maker("Array.from(document.getElementById('image-outline').points, p=>[p.x,p.y]).flat()");
    const corners = await outline();
    async function dragAnchor() {
        const start = await js(editor, `(() => {
            const hub=document.getElementById('effects-iframe'), frame=hub.contentDocument.getElementById('toolFrame');
            const r=frame.contentDocument.getElementById('anchor-handle').getBoundingClientRect();
            const a=hub.getBoundingClientRect(), b=frame.getBoundingClientRect();
            return {x:Math.round(a.x+b.x+r.x+r.width/2),y:Math.round(a.y+b.y+r.y+r.height/2)};
        })()`);
        const end = {x:start.x+20,y:start.y-22};
        for(const [type,point] of [['mouseDown',start],['mouseMove',end],['mouseUp',end]]) {
            editor.webContents.sendInputEvent({type,...point,button:'left',clickCount:1});
        }
        await until(()=>maker("typeof MakerAPI.getExportJSON().config.anchor === 'object'"),'drag anchor');
        const after = await outline();
        after.forEach((value,i)=>assert.ok(Math.abs(value-corners[i])<.001,'anchor changed the image position'));
    }
    await dragAnchor();
    const pivot = await maker('MakerAPI.getExportJSON().config');
    assert.ok(pivot.x>before.x && pivot.y<before.y);
    await maker("document.getElementById('anchor-handle').dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowRight',bubbles:true}))");
    const nudged = await maker('MakerAPI.getExportJSON().config');
    assert.ok(Math.abs(nudged.x-pivot.x-100/1920)<1e-8 && Math.abs(nudged.y-pivot.y)<1e-8);
    await maker("document.getElementById('reset-anchor').click()");
    const centered = await maker('MakerAPI.getExportJSON().config');
    assert.equal(centered.anchor, 'center');
    assert.ok(Math.abs(centered.x-before.x)<1e-8 && Math.abs(centered.y-before.y)<1e-8);
    await dragAnchor();
    const secondPivot = await maker('MakerAPI.getExportJSON().config');
    assert.ok(Math.abs(secondPivot.anchor.x-pivot.anchor.x)<1e-10 && Math.abs(secondPivot.anchor.y-pivot.anchor.y)<1e-10);
    await maker("turn(75); document.getElementById('show-anchor').click()");
    assert.equal(await maker("document.getElementById('anchor-handle').hidden"),true);
    for (const preset of ['Black and White','Sepia','Warm','Cool','High Contrast','Silhouette','Original']) {
        await input('look',preset);
        assert.equal(await maker("document.getElementById('look').value"),preset);
    }
    await input('look','Warm');
    await click('#shadow'); await click('#outline');
    await input('outlineColor','#c74080');
    await input('outlineWidth',9);
    await input('shadowDistance',38);
    const edited=await configNow(), appearance=await maker("document.getElementById('cvs').toDataURL()");
    assert.equal(edited.outline,true); assert.equal(edited.shadow,true);
    const compare=await centerOf('#compare');
    await mouse('mouseDown',compare);
    assert.notEqual(await maker("document.getElementById('cvs').toDataURL()"),appearance);
    assert.deepEqual(await configNow(),edited);
    await mouse('mouseUp',compare);
    assert.equal(await maker("document.getElementById('cvs').toDataURL()"),appearance);
    await click('#removeBackground');
    assert.equal((await configNow()).keyColor,'#fbbf24');
    await click('#undo');
    assert.deepEqual(await configNow(),edited);
    const saved = await maker('MakerAPI.getExportJSON().config');
    assert.deepEqual(saved.anchor, secondPivot.anchor);
    assert.equal(saved.x,secondPivot.x); assert.equal(saved.y,secondPivot.y);
    assert.notDeepEqual(await outline(),corners);
    progress('Anchor drag, reset, rotation and hide completed');
    const pixels = await maker("document.getElementById('cvs').toDataURL()");
    fs.writeFileSync(path.join(fixture, 'maker-canvas.png'), Buffer.from(pixels.split(',')[1], 'base64'));
    await js(editor, "document.getElementById('effects-iframe').contentDocument.getElementById('globalApplyBtn').click()");
    await delay(150);
    assert.deepEqual((await js(editor, 'generateFinalJSON()')).slides[0].foregroundLayers[0].effect.config, saved);
    await open();
    progress('Applied and reopened');
    assert.deepEqual(await maker('MakerAPI.getExportJSON().config'), saved);
    // Wait for the reopened preview to paint the image and its appearance filters.
    await until(async () => await maker("document.getElementById('cvs').toDataURL()") === pixels,
        'reopened canvas matches saved pixels');
    progress('Reopened pixels match');
    await js(editor, 'closeEffectsHub(true)');
    // Decoded movement-project images taint a canvas; use identical image bytes as
    // a data URL for a pixel comparison through the actual player runtime.
    const itemData = 'data:image/png;base64,' + fs.readFileSync(path.join(dir, 'img/item.png')).toString('base64');
    await js(editor, `state.slides[0].foregroundLayers[0].effect.json.config.imgSrc = ${JSON.stringify(itemData)}; openPlaybackModal({ startSlide: 0, autoPlay: 0 })`);
    const player = code => js(editor, `document.getElementById('playback-iframe').contentWindow.eval(${JSON.stringify(code)})`);
    await until(() => player("document.getElementById('posLabel')?.textContent === '1' && !document.getElementById('startBtn').disabled"), 'player');
    await player("document.getElementById('playPauseBtn').click()");
    // The player attaches its canvas before the foreground image finishes decoding.
    await until(() => player(`(() => {
        const canvas=document.querySelector('canvas.layer-fg');
        return !!canvas && canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.some(value=>value);
    })()`), 'foreground paint');
    assert.ok(await player("document.querySelector('canvas.layer-fg').toDataURL()") === pixels, 'maker and slideshow canvas pixels are identical');
    assert.equal(await player("document.querySelector('img.layer-bg').naturalWidth"), 1600);
    progress('Slideshow pixels match');
    await js(editor, 'closePlaybackModal()');
    // The maker also renders a background effect, using its own engine.
    await js(editor, "state.slides[0].bgEffect = {json:{engine:'transform',config:{imgSrc:'img/background.png',width:100,height:100,scale:1,x:50,y:50}}}; openEffectInHub('fg:0')");
    await until(() => js(editor, `!!document.getElementById('effects-iframe').contentDocument?.getElementById('toolFrame')?.contentWindow?.MakerAPI`), 'background effect maker');
    await until(() => maker("!!document.querySelector('#background-layer canvas')"), 'background effect');
    assert.equal(await maker("document.querySelector('#background-layer canvas').width"), 1920);
    assert.deepEqual(errors, []);
    console.log('TRANSFORM_BROWSER_OK ' + fixture); app.exit(0);
}).catch(async error => {
    console.error(error.stack, errors);
    for (const win of BrowserWindow.getAllWindows()) {
        console.error(await js(win, `JSON.stringify({url:location.href,frames:[...document.querySelectorAll('iframe')].map(f=>({src:f.src}))})`).catch(() => 'Unavailable'));
    }
    app.exit(1);
});
