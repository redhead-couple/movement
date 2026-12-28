// Launch the real editor with a disposable workspace and no user files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {app, BrowserWindow, dialog} = require('electron');
const root = path.resolve(__dirname, '../..');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'movement-history-'));
for (const key of ['userData','downloads','documents']) {
    const dir = path.join(temp,key);
    fs.mkdirSync(dir);
    app.setPath(key,dir);
}
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.getAppPath = () => root;
app.getVersion = () => require('../../package.json').version;
Object.defineProperty(app,'isPackaged',{value:true});
const storage = require('../../desktop/services/storage-location-service.cjs');
const workspaces = path.join(temp,'workspaces');
storage.resolvePortableStorageRoot = storage.resolvePackagedStorageRoot = () => workspaces;
const errors = [];
dialog.showErrorBox = (title,message) => errors.push(title+' '+message);
dialog.showMessageBoxSync = (_win,options) => { errors.push(options?.message || 'Unexpected dialog');return 0; };
app.on('browser-window-created',(_,win)=>win.on('show',()=>win.hide()));
app.on('web-contents-created',(_,contents)=>{
    contents.setBackgroundThrottling(false);
    contents.on('console-message',e=>{if(e.level==='error') errors.push(e.message);});
});
const js = (win,code) => win.webContents.executeJavaScript(code,true);
const wait = ms => new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=8000) {
    const end = Date.now()+timeout;
    do {
        const result = await fn();
        if (result) return result;
        await wait(40);
    } while(Date.now()<end);
    throw Error(label+' '+errors.join('\n'));
}
const find = url => until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes(url)),url);

require('../../desktop/main.cjs');
app.whenReady().then(async () => {
    const library = await find('/shared/frontend/index.html');
    const workspace = await js(library,"movementDesktop.createWorkspace('History')");
    const dir = path.join(workspaces,'History','editing');
    fs.mkdirSync(path.join(dir,'img'),{recursive:true});
    const img = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
    for (const name of ['cover.png','other.png']) fs.writeFileSync(path.join(dir,'img',name),img);
    const flow = {schemaVersion:2,title:'Undo test',openingImage:'cover.png',slides:[
        {id:'a',text:'First',background:{src:'cover.png'},foregroundLayers:[
            {src:'cover.png',name:'Frame',effect:{name:'Animated',engine:'frame-animation',
                config:{frames:['img/cover.png'],imgSrc:'img/cover.png',startX:.1,endX:.9}}},
            {src:'other.png',name:'Link',link:{type:'slide',slideId:'b'}}
        ]},
        {id:'b',text:'Second',background:{src:'other.png'},seconds:7}
    ]};
    const file = path.join(dir,'flow.json');
    fs.writeFileSync(file,JSON.stringify(flow));
    await js(library,`movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)},'editing')`);
    const win = await find('/studio/editor/json-maker.html');
    let last;
    const run = code => { last = code; return js(win,code); };
    setTimeout(()=>{ console.error('Timed out after',last,errors);app.exit(2); },15000);
    await until(()=>run("typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"),'editor');
    await run(`window.confirm = () => true;
        window.alert = message => { throw Error(message); };
        window.clickById = id => document.getElementById(id).click();
        window.enter = (id,value,type='input') => {
            const field = document.getElementById(id);
            field.value=value;field.dispatchEvent(new Event(type,{bubbles:true}));
        };
        window.keys = (key,shiftKey=false) => document.activeElement.dispatchEvent(
            new KeyboardEvent('keydown',{key,ctrlKey:true,shiftKey,bubbles:true,cancelable:true}));
        void 0`);
    const initial = await run("generateFinalJSON()");
    assert.ok(await run("undoBtn.disabled && redoBtn.disabled && !unsavedChanges"));
    await run("enter('editSlideText','F');enter('editSlideText','First edited');selectSlide(1);keys('z')");
    assert.deepEqual(await run("[activeSlideIndex,els.slideText.value,unsavedChanges,undoBtn.disabled]"),[0,'First',false,true]);
    await run("keys('y');selectSlide(1);enter('editDurationMode','after','change');enter('editDuration',2.5)");
    assert.equal(await run("generateFinalJSON().slides[1].afterSpeechSeconds"),2.5);
    await run("clickById('undoBtn');clickById('undoBtn')");
    assert.equal(await run("els.duration.value"),'7');
    await run("keys('z',true);clickById('redoBtn');selectSlide(0)");
    const edited = await run("generateFinalJSON()");
    await run("clickById('deleteSlideBtn')");
    assert.equal(await run("state.slides.length"),1);
    await run("clickById('undoBtn')");
    assert.deepEqual(await run("generateFinalJSON()"),edited);
    await run("clickById('duplicateSlideBtn')");
    assert.ok(await run("redoBtn.disabled && state.slides.length===3"));
    await run("keys('z');clickById('addSlideBtn');keys('z')");
    assert.deepEqual(await run("generateFinalJSON()"),edited);
    await run("selectSlide(1);handleDrop({preventDefault(){},dataTransfer:{getData:()=> '0'},target:els.timeline})");
    assert.deepEqual(await run("[activeSlideIndex,...state.slides.map(s=>s.id)]"),[0,'b','a']);
    await run("keys('z')");
    assert.deepEqual(await run("[activeSlideIndex,...state.slides.map(s=>s.id)]"),[1,'a','b']);
    await run("selectSlide(0);clearEffect('fg:0');keys('z')");
    assert.deepEqual(await run("generateFinalJSON()"),edited);
    await run("activeMediaLibTarget='editBgName';selectMediaFromLib('other.png');keys('z')");
    assert.deepEqual(await run("generateFinalJSON()"),edited);
    await run("clickById('addForegroundLayerBtn');clickById('addAudioLayerBtn');clickById('addGlobalAudioLayerBtn')");
    assert.deepEqual(await run("[state.slides[0].foregroundLayers.length,state.slides[0].audioLayers.length,state.globalAudioLayers.length]"),[3,2,1]);
    await run("keys('z');keys('z');keys('z')");
    assert.deepEqual(await run("generateFinalJSON()"),edited);
    await run("enter('editTransition','push-left','change');openEffectEditor('fg:0');keys('z')");
    assert.equal(await run("els.transition.value"),'push-left');
    await run("closeEffectEditor();els.slideText.focus();keys('z');els.slideText.blur()");
    assert.equal(await run("els.transition.value"),'push-left');
    await run('saveProject()');
    assert.ok(await run('!unsavedChanges && !undoBtn.disabled'));
    const saved = JSON.parse(fs.readFileSync(file,'utf8'));
    assert.equal(saved.slides[0].transition,'push-left');
    await run("keys('z')");
    assert.ok(await run("unsavedChanges && els.transition.value==='fade' && !redoBtn.disabled"));
    assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),saved);
    await run("keys('z',true)");
    assert.ok(await run("!unsavedChanges && els.transition.value==='push-left'"));
    await run("keys('z');keys('z');keys('z');keys('z')");
    assert.deepEqual(await run("generateFinalJSON()"),initial);
    await run("clickById('addSlideBtn');clickById('addForegroundLayerBtn');keys('z')");
    assert.ok(await run(`[undoBtn,redoBtn].every(button => {
        const rect = button.getBoundingClientRect();
        return !button.disabled && rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth;
    })`));
    await run('loadFromObject('+JSON.stringify(saved)+')');
    assert.ok(await run('undoBtn.disabled && redoBtn.disabled && !unsavedChanges'));
    await require('./check-layer-clipboard.cjs')(run, flow);
    await require('./check-media-library.cjs')(run, dir);
    assert.deepEqual(errors,[]);
    console.log('EDITOR_HISTORY_OK '+temp);
    app.exit(0);
}).catch(error=>{console.error(error,errors);app.exit(1);});
