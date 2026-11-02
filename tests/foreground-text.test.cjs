
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const root=path.resolve(__dirname,'..'),text=require('../studio/player/foreground-text.js');
const editor=fs.readFileSync(path.join(root,'studio/editor/json-maker-logic.js'),'utf8');
const controls=fs.readFileSync(path.join(root,'studio/editor/interactive-links-editor.js'),'utf8');
function extract(source,name,indent=''){const start=source.indexOf(indent+'function '+name+'(');assert.ok(start>=0);return source.slice(start,source.indexOf('\n'+indent+'}',start)+indent.length+2);}
function model(){const h={MovementText:text,URL,crypto:require('node:crypto'),structuredClone,state:{title:'Text',description:'',defaultDuration:5,globalAudioLayers:[],slides:[]},activeSlideIndex:0,createDefaultTransitionDraft:()=>({enabled:false}),markUnsaved(){},clearUnsaved(){},renderAll(){},normalizeGlobalAudioLayers:()=>[],normalizeAudioLayersForSlide:()=>[],normalizeTransitionDraft:()=>({enabled:false}),getFileName:s=>s,getRuntimeMediaRef:s=>s,normalizeRuntimeEffect:s=>s,alert:s=>{throw Error(s)}};vm.createContext(h);vm.runInContext(controls,h);for(const name of ['createEmptySlide','normalizeForegroundLayersForSlide','cloneSlide','duplicateCurrentSlide','generateFinalJSON','loadFromObject','generateRuntimePreviewJSON'])vm.runInContext(extract(editor,name),h);return h;}
const plain=v=>JSON.parse(JSON.stringify(v));
test('text controls normalize invalid input, preserve plain Unicode and constrain style',()=>{
const n=text.normalize({text:'שלום <img onerror=alert(1)>\nEnglish',layout:{x:Infinity,y:-999,width:0},style:{fontSize:NaN,color:'url(x)',direction:'evil',align:'left',backgroundColor:'red'},timing:{startDelay:-1,duration:'bad',fadeIn:999}});
assert.equal(n.text,'שלום <img onerror=alert(1)>\nEnglish');assert.deepEqual(n.layout,{x:10,y:-100,width:1});assert.equal(n.style.fontSize,40);assert.equal(n.style.color,'#ffffff');assert.equal(n.style.backgroundColor,null);assert.equal(n.style.direction,'auto');assert.deepEqual(n.timing,{startDelay:0,duration:null,fadeIn:60,fadeOut:0});assert.equal(text.normalize({text:'a'.repeat(5000)}).text.length,4000);
});
test('timing honors delay, zero duration, fades and narration-defined slide end',()=>{
const n=text.normalize({timing:{startDelay:2,duration:4,fadeIn:1,fadeOut:1}});
for(const [t,a] of [[0,0],[2,0],[2.5,.5],[3,1],[5.5,.5],[6,0]])assert.equal(text.opacityAt(n,t),a);
assert.equal(text.opacityAt(text.normalize({timing:{duration:0}}),0),0);
const end=text.normalize({timing:{fadeOut:1}});assert.equal(text.opacityAt(end,9.5,10),.5);assert.equal(text.opacityAt(end,10,10),0);assert.equal(text.opacityAt(end,99,null),1);
});
test('mixed text/image layers survive editing normalization, save/reopen and duplication with optional links',()=>{
const h=model();h.state.slides=[h.createEmptySlide()];const image={name:'Image',src:'a.png',effect:null};
const t={...text.normalize({text:'שלום\nSail',style:{direction:'rtl',backgroundColor:'#123456',fontFamily:'serif',fontWeight:'bold',italic:true,underline:true},timing:{startDelay:1,duration:3,fadeIn:.2}}),link:{type:'url',url:'https://example.com/'}};
h.state.slides[0].foregroundLayers=[t,image,text.normalize({text:'Other'})];h.state.slides[0].textLinks=[{label:'Old bar',link:{type:'slide',slideId:'target'}}];
const first=plain(h.generateFinalJSON());h.loadFromObject(first);assert.deepEqual(plain(h.generateFinalJSON()),first);h.duplicateCurrentSlide();assert.deepEqual(plain(h.state.slides[0].foregroundLayers),plain(h.state.slides[1].foregroundLayers));
for(let i=0;i<6;i++){h.state.slides[0].foregroundLayers[0].text='Edit '+i;h.normalizeForegroundLayersForSlide(h.state.slides[0]);}assert.equal(h.generateFinalJSON().slides[0].foregroundLayers[0].text,'Edit 5');
});
test('empty media slots do not shift mixed-layer preview sources',()=>{
const h=model();h.state.slides=[h.createEmptySlide()];h.state.slides[0].foregroundLayers=[{src:null,effect:null},text.normalize({text:'Hello'}),{name:'Image',src:'b.png',effect:null}];
const layers=h.generateRuntimePreviewJSON().slides[0].foregroundLayers;assert.equal(layers.length,2);assert.equal(layers[0].kind,'text');assert.equal(layers[0].src,null);assert.equal(layers[1].src,'b.png');
});
test('portable text stays inert data and uses the same renderer offline',()=>{
const {buildPortablePlayerHtml}=require('../desktop/services/portable-project-service.cjs');const flow={schemaVersion:2,slides:[{foregroundLayers:[text.normalize({text:'</script><script>window.injected=1</script>'})]}]};const html=buildPortablePlayerHtml(root,flow);const scripts=[...html.matchAll(/<script>\s*([\s\S]*?)<\/script\s*>/gi)];assert.equal(scripts.length,2);const box={window:{}};vm.runInNewContext(scripts[0][1],box);assert.equal(box.window.injected,undefined);assert.deepEqual(plain(box.window.PLAYER_BOOTSTRAP.flowData),flow);assert.match(scripts[1][1],/root.MovementText = api/);assert.match(scripts[1][1],/content.textContent = layer.text/);
});

test('text entries cannot smuggle image or effect behavior into save/load',()=>{
const h=model();h.loadFromObject({schemaVersion:2,slides:[{foregroundLayers:[{kind:'text',text:'Plain',src:'remote.png',effect:{engine:'zoom',config:{imgSrc:'remote.png'}}}]}]});const layer=h.generateFinalJSON().slides[0].foregroundLayers[0];assert.equal(layer.src,'');assert.equal(layer.effect,null);assert.equal(layer.text,'Plain');
});

test('rapid preview reopen cannot deliver an older snapshot into the new player',()=>{
const sent=[],timers=[],frame={contentWindow:{postMessage:value=>sent.push(value)}},modal={style:{}},h={window:{},document:{getElementById:id=>id==='playback-iframe'?frame:modal},DESKTOP_MODE:true,pendingLocalPlayerPayload:null,createLocalPlayerPayload:()=>h.current,buildPlayerPreviewUrl:()=>'/preview',setTimeout:fn=>timers.push(fn)};
vm.createContext(h);vm.runInContext(extract(editor,'openPlaybackModal'),h);
const start=editor.indexOf('window.closePlaybackModal = function () {'),end=editor.indexOf('\n};',start);vm.runInContext(editor.slice(start,end+3),h);
h.current={text:'Old linked text'};h.openPlaybackModal();h.window.closePlaybackModal();h.current={text:'New plain text'};h.openPlaybackModal();timers.forEach(fn=>fn());assert.deepEqual(sent,[h.current]);h.window.closePlaybackModal();frame.onload?.();timers.forEach(fn=>fn());assert.equal(sent.length,1);
});


test('curated fonts and whole-layer emphasis reject arbitrary CSS and survive normalization',()=>{
  const n=text.normalize({style:{fontFamily:'url(https://example.invalid/font)',fontWeight:'900;display:none',italic:'true',underline:1}});
  assert.equal(n.style.fontFamily,'sans');assert.equal(n.style.fontWeight,'normal');assert.equal(n.style.italic,false);assert.equal(n.style.underline,false);
  for(const fontFamily of ['sans','serif','mono','system']) {
    const styled=text.normalize({text:'Plain <b>text</b>',style:{fontFamily,fontWeight:'bold',italic:true,underline:true}});
    assert.deepEqual(text.normalize(styled),styled);assert.equal(styled.style.fontFamily,fontFamily);
  }
});
test('composition stages fit landscape and portrait windows without changing their aspect ratio',()=>{
  for(const ratio of [16/9,4/3,2/3,1]) for(const [width,height] of [[1000,600],[500,900],[300,220]]) {
    const size=text.fitStageSize(width,height,ratio);assert.ok(size.width<=width);assert.ok(size.height<=height);assert.ok(Math.abs(size.width/size.height-ratio)<1e-10);
  }
});

test('run normalization preserves exact text, rejects mismatched coverage and strips executable properties',()=>{
 const n=text.normalize({text:'שלום\nA <script>x</script>',runs:[{text:'שלום\n',fontSize:64,fontWeight:'bold',italic:true,underline:false,html:'<img onerror=x>',style:'url(x)'},{text:'A <script>x</script>',fontSize:Infinity,fontWeight:'evil',italic:'yes',url:'https://evil.invalid'}]});
 assert.equal(n.runs.map(r=>r.text).join(''),n.text);assert.equal(n.runs[0].fontSize,64);assert.equal(n.runs[1].fontSize,40);assert.equal(n.runs[1].fontWeight,'normal');assert.equal(n.runs[1].italic,false);
 assert.deepEqual(Object.keys(n.runs[0]).sort(),['text','fontSize','fontWeight','italic','underline'].sort());assert.deepEqual(text.normalize(n),n);
 for(const runs of [[{text:'different'}],[null],Array(4001).fill({text:''}),[{text:'x'.repeat(4001)}]])assert.equal(text.normalize({text:'x',runs}).runs,undefined);
 assert.equal(text.normalize({text:'ab',runs:[{text:'a',fontSize:-1},{text:'b',fontSize:999}]}).runs[1].fontSize,300);
});
test('overlapping character formats toggle independently and retain exact Unicode',()=>{
 const n=text.normalize({text:'Hello שלום\nWorld'});text.formatRange(n,0,5,{fontWeight:'bold'});text.formatRange(n,3,9,{italic:true});text.formatRange(n,4,7,{underline:true,fontSize:60});
 assert.equal(n.text,'Hello שלום\nWorld');assert.equal(text.rangeStyle(n,0,5).fontWeight,'bold');assert.equal(text.rangeStyle(n,0,6).fontWeight,null);assert.equal(text.rangeStyle(n,3,9).italic,true);assert.equal(text.rangeStyle(n,4,7).fontSize,60);
 text.formatRange(n,4,6,{fontWeight:'normal',italic:false,underline:false});assert.equal(text.rangeStyle(n,4,6).italic,false);assert.equal(text.rangeStyle(n,3,4).italic,true);
 assert.deepEqual(text.normalize(n),n);
});
test('insertion and replacement retain unaffected runs and use bounded caret marks',()=>{
 const n=text.normalize({text:'abc DEF'});text.formatRange(n,4,7,{fontSize:72,fontWeight:'bold'});const caret=text.replaceRange(n,3,4,'\nשלום ',{fontSize:32,fontWeight:'normal',italic:true,underline:true});
 assert.equal(caret,9);assert.equal(n.text,'abc\nשלום DEF');assert.equal(text.rangeStyle(n,9,12).fontSize,72);assert.equal(text.rangeStyle(n,3,9).italic,true);
 text.replaceRange(n,0,n.text.length,'x'.repeat(5000));assert.equal(n.text.length,4000);assert.equal(n.runs.map(r=>r.text).join(''),n.text);
});
test('mixed-size corner scaling preserves ratios and respects every run limit',()=>{
 const n=text.normalize({text:'ab',runs:[{text:'a',fontSize:20},{text:'b',fontSize:100}]});assert.equal(text.scaleText(n,2),2);assert.equal(n.runs[0].fontSize,40);assert.equal(n.runs[1].fontSize,200);
 assert.equal(text.scaleText(n,10),1.5);assert.equal(n.runs[0].fontSize,60);assert.equal(n.runs[1].fontSize,300);text.scaleText(n,.001);assert.equal(n.runs[0].fontSize,8);assert.equal(n.runs[1].fontSize,40);
});
test('structured runs survive real editor save, load, duplication, preview and portable serialization',()=>{
 const h=model(),n=text.normalize({text:'שלום\nHello <b>literal</b>'});text.formatRange(n,0,4,{fontSize:66,fontWeight:'bold'});text.formatRange(n,5,n.text.length,{italic:true,underline:true});n.link={type:'url',url:'https://example.com/'};
 h.state.slides=[h.createEmptySlide()];h.state.slides[0].foregroundLayers=[n,{name:'Image',src:'a.png',effect:null}];const saved=plain(h.generateFinalJSON());h.loadFromObject(saved);assert.deepEqual(plain(h.generateFinalJSON()),saved);h.duplicateCurrentSlide();assert.deepEqual(plain(h.state.slides[0].foregroundLayers[0].runs),n.runs);assert.deepEqual(plain(h.generateRuntimePreviewJSON().slides[0].foregroundLayers[0].runs),n.runs);
 const {buildPortablePlayerHtml}=require('../desktop/services/portable-project-service.cjs');const html=buildPortablePlayerHtml(root,saved),script=[...html.matchAll(/<script>\s*([\s\S]*?)<\/script\s*>/gi)][0][1],box={window:{}};vm.runInNewContext(script,box);assert.deepEqual(plain(box.window.PLAYER_BOOTSTRAP.flowData),saved);assert.doesNotMatch(html,/contenteditable|vte-handle/);
});
