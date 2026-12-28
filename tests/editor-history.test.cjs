const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const read = name => fs.readFileSync(path.join(__dirname, '..', 'studio/editor', name), 'utf8');
const logic = read('json-maker-logic.js');

function editor() {
    const events = {};
    const element = () => ({
        style: {}, addEventListener(name, listener) { this[name] = listener; }
    });
    const undo = element(), redo = element();
    const env = {
        Blob, window: {}, document: {
            getElementById: id => ({undoBtn:undo, redoBtn:redo})[id],
            querySelector: () => null, querySelectorAll: () => [],
            addEventListener(name, callback, capture) { events[name + (capture ? 'Start' : '')] = callback; }
        },
        state: {slides:[{text:'A'}, {text:'B'}]}, activeSlideIndex:0,
        els: {saveStatus:{},timeline:{children:[]}}, stopCurrentAudioPreview(){}, renderAll(){}, setTimeout(){}
    };
    vm.createContext(env);
    vm.runInContext(logic.slice(logic.indexOf('let unsavedChanges'), logic.indexOf('// --- Utils ---'))
        + read('editor-history.js') + '\nwindow.editorHistory = createEditorHistory();', env);
    const history = env.window.editorHistory;
    const edit = text => { env.state.slides[env.activeSlideIndex].text = text; env.markUnsaved(); };
    return { env, history, edit, undo, redo, events, dirty:()=>vm.runInContext('unsavedChanges',env) };
}

test('retains 50 actions, discards the redo branch, and resets on project load',()=>{
    const {env,edit,undo,redo} = editor();
    assert.ok(undo.disabled && redo.disabled);
    for (let i=1; i<=60; i++) edit(String(i));
    for (let i=0; i<50; i++) undo.click();
    assert.equal(env.state.slides[0].text,'10');
    assert.ok(undo.disabled);
    redo.click(); assert.equal(env.state.slides[0].text,'11');
    edit('new'); assert.ok(redo.disabled);
    env.clearUnsaved(true); assert.ok(undo.disabled && redo.disabled);
});

test('files, links and nested effects survive restoration without sharing mutable model objects',()=>{
    const {env,history,undo,redo} = editor();
    const file = new File(['photo'], 'photo.png');
    const config = {frames:['a','b'],pathPoints:[{x:.5}]};
    env.state.slides[1].foregroundLayers = [{src:file,effect:{json:{config}},link:{type:'slide',slideId:'a'}}];
    env.state.slides[0].id='a';
    env.clearUnsaved(true);
    env.activeSlideIndex=1;history.select(1);
    env.state.slides.pop();env.activeSlideIndex=0;env.markUnsaved();
    config.frames.pop();
    undo.click();
    assert.equal(env.activeSlideIndex,1);
    const layer = env.state.slides[1].foregroundLayers[0];
    assert.equal(layer.src,file);
    assert.equal(layer.link.slideId,'a');
    assert.equal(layer.effect.json.config.frames.length,2);
    layer.effect.json.config.pathPoints[0].x=.9;
    redo.click();assert.equal(env.state.slides.length,1);
    undo.click();assert.equal(env.state.slides[1].foregroundLayers[0].effect.json.config.pathPoints[0].x,.5);
});

test('continuous typing and slider input coalesce, and saving ends the group',()=>{
    const {env,edit,history,events,undo,redo,dirty} = editor();
    const target = {matches:()=>true};
    const input = text => { events.inputStart({target});edit(text);events.input(); };
    input('one');input('two');input('three');
    const saved = history.checkpoint();
    input('four');input('five');
    env.completeProjectSave(3,'Saved',saved);assert.ok(dirty());
    undo.click();assert.equal(env.state.slides[0].text,'three');assert.ok(!dirty());
    undo.click();assert.equal(env.state.slides[0].text,'A');assert.ok(dirty());
    assert.ok(undo.disabled);
    redo.click();assert.ok(!dirty());
    redo.click();assert.ok(dirty());
});

test('undo while a save is pending tracks the version that actually reaches disk',()=>{
    const {env,edit,history,undo,redo,dirty} = editor();
    edit('Sent');
    const sent = history.checkpoint();
    undo.click();assert.ok(!dirty());
    env.completeProjectSave(1,'Saved',sent);assert.ok(dirty());
    redo.click();assert.ok(!dirty());
    edit('more');undo.click();assert.ok(!dirty());
});

test('real desktop editing, clipboard, shortcuts, slide order and save checkpoints', {
    skip:process.env.MOVEMENT_TEST_EDITOR_HISTORY !== '1'
},()=>{
    const env = {...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/editor-history-browser.cjs')],
        {env,encoding:'utf8',windowsHide:true,timeout:45000});
    assert.equal(result.status,0,result.stdout+result.stderr+(result.error || ''));
    assert.match(result.stdout,/EDITOR_HISTORY_OK/);
    console.log(result.stdout.trim());
});
