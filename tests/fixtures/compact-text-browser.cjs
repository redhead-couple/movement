const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {app,BrowserWindow,session,shell,dialog}=require('electron');
const root=path.resolve(__dirname,'../..'),fixture=process.env.MOVEMENT_VISUAL_TEXT_FIXTURE;
if(!fixture||!path.isAbsolute(fixture)||fs.existsSync(fixture))throw Error('A new absolute MOVEMENT_TEXT_FIXTURE directory is required');
fs.mkdirSync(fixture,{recursive:true});
for(const p of ['userData','documents','downloads']){const dir=path.join(fixture,p);fs.mkdirSync(dir);app.setPath(p,dir);}
app.disableHardwareAcceleration();app.getAppPath=()=>root;app.getVersion=()=>require(path.join(root,'package.json')).version;
Object.defineProperty(app,'isPackaged',{value:true});
const storage=require(path.join(root,'desktop/services/storage-location-service.cjs')),storageRoot=path.join(fixture,'workspaces');
storage.resolvePortableStorageRoot=storage.resolvePackagedStorageRoot=()=>storageRoot;
const archive=path.join(fixture,'text.zip'),errors=[],network=[],opened=[],report={cases:[]};
shell.openExternal=async url=>opened.push(url);dialog.showSaveDialog=async()=>({canceled:false,filePath:archive});
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[archive]});dialog.showMessageBox=async()=>({response:0});dialog.showErrorBox=(t,m)=>errors.push(t+': '+m);
app.on('web-contents-created',(_,c)=>{c.setBackgroundThrottling(false);c.on('console-message',e=>{if(e.level==='error')errors.push(e.message)});});
// Visual timing needs a rendered native window; profile and storage remain isolated.
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(d,cb)=>{network.push(d.url);cb({cancel:true})}));
const js=(w,s)=>w.webContents.executeJavaScript(s,true).catch(e=>{e.stack+=' CODE: '+s.slice(0,300);throw e}),delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let i=0;i<300;i++){try{if(await fn())return}catch{}await delay(30)}throw Error('Timeout '+label+' '+errors.join('\n'));}
require(path.join(root,'desktop/main.cjs'));
app.whenReady().then(async()=>{
setTimeout(()=>{console.error('TEXT_TIMEOUT');app.exit(2)},180000);
let lib;await until(()=>lib=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/shared/frontend/index.html')),'library');
const ws=await js(lib,"movementDesktop.createWorkspace('Text Test')"),dir=path.join(storageRoot,'Text Test','text');
for(const folder of ['img','speech'])fs.mkdirSync(path.join(dir,folder),{recursive:true});
const images=await js(lib,`['background','square'].map(name=>{const c=document.createElement('canvas');c.width=name==='background'?1000:100;c.height=name==='background'?560:100;const x=c.getContext('2d');x.fillStyle=name==='background'?'#0a2342':'#e09b45';x.fillRect(0,0,c.width,c.height);if(name==='background'){x.fillStyle='#235e80';x.fillRect(0,340,1000,220);x.fillStyle='#dad6c8';x.beginPath();x.moveTo(690,100);x.lineTo(690,360);x.lineTo(870,360);x.fill();x.fillStyle='#e09b45';x.fillRect(610,380,280,20);}return c.toDataURL()})`);
['background','square'].forEach((n,i)=>fs.writeFileSync(path.join(dir,'img',n+'.png'),Buffer.from(images[i].split(',')[1],'base64')));
const pcm=Buffer.alloc(8000*6*2),wav=Buffer.alloc(44+pcm.length);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(pcm.length,40);pcm.copy(wav,44);fs.writeFileSync(path.join(dir,'speech','tone.wav'),wav);
const initial={schemaVersion:2,title:'Native text: sailing',defaultBeatSeconds:8,slides:['Sailing','Destination'].map((text,i)=>({id:'s'+i,text,seconds:8,transition:'none',background:{src:'background.png'},foregroundLayers:[],audioLayers:[]}))};
initial.slides[0].foregroundLayers=[{name:'Image',src:'square.png',effect:{name:'Transform',engine:'transform',config:{imgSrc:'img/square.png',x:80,y:80,width:10,height:10,opacity:1}},link:{type:'slide',slideId:'s1'}}];
initial.slides[0].textLinks=[{label:'Existing below-stage link',link:{type:'slide',slideId:'s1'}}];
// Only this copied fixture is edited; production/example/collaborator workspaces are not used.
fs.writeFileSync(path.join(fixture,'original-test-flow.json'),JSON.stringify(initial));fs.copyFileSync(path.join(fixture,'original-test-flow.json'),path.join(dir,'flow.json'));
let editor;async function open(){await js(lib,`movementDesktop.openProjectEditor(${JSON.stringify(ws.id)},'text')`);await until(()=>editor=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/studio/editor/json-maker.html')),'editor');await until(()=>js(editor,"typeof activeProjectRevision!=='undefined'&&!!activeProjectRevision&&!!window.MovementText"),'ready');editor.setSize(1440,1050);}
await open();
// Real UI interactions; isolated main application bootstrap is shared with the text fixture.
const snapshot = () => js(editor, 'generateFinalJSON()');
const count = () => js(editor, "state.slides[0].foregroundLayers.filter(l=>l.kind==='text').length");
const click = async (selector, rx = .5, ry = .5) => {
  const p = await js(editor, `(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:Math.round(r.x+r.width*${rx}),y:Math.round(r.y+r.height*${ry})}})()`);
  editor.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...p});
  editor.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...p}); await delay(80);
};
const set = (key, value) => js(editor, `(()=>{const c=document.querySelector('[data-vte-field="${key}"]');${typeof false === typeof value ? `c.checked=${JSON.stringify(value)};` : `c.value=${JSON.stringify(value)};`}c.dispatchEvent(new Event(c.tagName==='SELECT'||['color','checkbox'].includes(c.type)?'change':'input',{bubbles:true}));c.dispatchEvent(new Event('blur'));})()`);
const type = async text => { await until(()=>js(editor,"!!document.getElementById('vteTyping')"),'text insertion ready'); return js(editor, `(()=>{const c=document.getElementById('vteTyping');c.textContent=${JSON.stringify(text)};c.dispatchEvent(new Event('input',{bubbles:true}));})()`); };
const apply = async () => { await js(editor,"document.getElementById('vteApply').click()"); await until(()=>js(editor,"!document.getElementById('foregroundTextEditor')"),'closed'); };
const openText = async (index = -1) => { await js(editor, index < 0 ? "document.getElementById('addForegroundLayerBtn').click();openForegroundTextEditor(state.slides[activeSlideIndex].foregroundLayers.length-1)" : `openForegroundTextEditor(${index})`); await until(()=>js(editor,"document.getElementById('vteStage').clientWidth>100"),'stage'); await delay(200); };
const field = key => js(editor, `document.querySelector('[data-vte-field="${key}"]').value`);
const drag = async (selector, dx, dy) => {
  const p=await js(editor,`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  editor.webContents.sendInputEvent({type:'mouseMove',...p});editor.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...p});
  for(let n=1;n<=4;n++){editor.webContents.sendInputEvent({type:'mouseMove',x:p.x+Math.round(dx*n/4),y:p.y+Math.round(dy*n/4),button:'left'});await delay(30)}
  editor.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:p.x+dx,y:p.y+dy});await delay(100);
};
const raw=()=>js(editor,'structuredClone(state.slides[0].foregroundLayers)');
const perLayer=async index=>{await js(editor,`document.querySelector('[data-fg-text="${index}"]').scrollIntoView({block:'center'})`);await delay(120);await click('[data-fg-text="'+index+'"]');await until(()=>js(editor,"document.getElementById('vteStage')?.clientWidth>100"),'per-layer stage');await delay(150);};
const capture=async name=>{await delay(180);fs.writeFileSync(path.join(fixture,name+'.png'),(await editor.webContents.capturePage()).toPNG());};
report.cases.push(await require('./check-legacy-text-links.cjs')(code=>js(editor,code),capture));
const oldSource=execFileSync('git',['show','HEAD:studio/editor/json-maker-logic.js'],{cwd:root,encoding:'utf8'}),oldStart=oldSource.indexOf('function renderForegroundLayers()'),oldEnd=oldSource.indexOf('\nfunction handleForegroundLayerInput',oldStart);
await js(editor,'window.compactRenderer=renderForegroundLayers;window.pretextRenderer=('+oldSource.slice(oldStart,oldEnd)+');true');
report.layout=[];
const metrics=()=>js(editor,"(()=>{const p=document.getElementById('editorContent').parentElement;return {width:innerWidth,height:innerHeight,panelWidth:p.clientWidth,scrollWidth:p.scrollWidth,scrollHeight:p.scrollHeight,sections:[...document.querySelectorAll('#editorContent>.field>label:first-child')].map(e=>e.textContent),buttons:[...document.querySelectorAll('[data-fg-text]')].map(e=>({label:e.textContent,title:e.title,accessibleLabel:e.getAttribute('aria-label')||e.textContent,width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height,adjacent:e.previousElementSibling?.tagName==='BUTTON',sameRow:e.parentElement.classList.contains('interactive-link-header')}))}})()");
const scrollFG=()=>js(editor,"(()=>{const c=document.getElementById('editorContent').parentElement,e=document.getElementById('foregroundLayersList').parentElement;c.scrollTop+=e.getBoundingClientRect().top-c.getBoundingClientRect().top-12})()");
for(const width of [1440,1280,1050]){
 editor.setContentSize(width,720);await delay(150);
 for(const [scenario,layers]of [['none',[]],['empty',[{name:'Foreground 1',src:null,effect:null}]],['image',initial.slides[0].foregroundLayers],['effect-only',[{name:'Effect only',src:null,effect:initial.slides[0].foregroundLayers[0].effect}]],['text',[{kind:'text',text:'A compact existing text layer with a long summary שלום English',link:{type:'slide',slideId:'s1'}}]]]){
  await js(editor,'state.slides[0].foregroundLayers='+JSON.stringify(layers)+';state.slides[0].fgImage=null;state.slides[0].fgEffect=null;renderForegroundLayers=window.compactRenderer;renderEditor()');await scrollFG();
  const current=await metrics();assert.equal(await js(editor,"document.querySelectorAll('#addForegroundTextBtn,[data-edit-text],#editorContent [data-vte-field]').length"),0);
  assert.equal(current.buttons.length,layers.filter(l=>l.kind==='text'||(!l.src&&!l.effect)).length);
  assert.equal(await js(editor,"document.querySelectorAll('#foregroundLayersList [data-fg-action=upload]').length"),scenario==='text'?0:layers.length);current.buttons.forEach(b=>{assert.equal(b.label,scenario==='text'?'Edit Text':'Text');assert.equal(b.accessibleLabel,b.label);assert.equal(b.title,scenario==='text'?'Edit this text layer':'Use this empty layer for text');assert.ok(b.width<100);assert.ok(b.adjacent&&b.sameRow)});
  await capture('compact-'+width+'-'+scenario);
  let before=null;
  if(scenario!=='text'){await js(editor,'renderForegroundLayers=window.pretextRenderer;renderEditor()');await scrollFG();before=await metrics();assert.deepEqual(current.sections,before.sections);assert.equal(current.scrollHeight,before.scrollHeight);assert.ok(current.scrollWidth<=before.scrollWidth);await capture('before-'+width+'-'+scenario);}
  report.layout.push({scenario,current,before});
 }
}
await js(editor,'renderForegroundLayers=window.compactRenderer;true');editor.setSize(1440,1050);
report.cases.push('Main UI: Text on empty cards, Edit Text on text cards with matching accessible names/titles; no global Text/style controls; no-FG/empty/image/effect-only/text at three widths; no extra height or overflow against pre-text baseline');
await js(editor,"state.slides[0].foregroundLayers=[];state.slides[0].fgImage=null;state.slides[0].fgEffect=null;renderEditor();document.getElementById('addForegroundLayerBtn').click();state.slides[0].foregroundLayers[0].link={type:'slide',slideId:'s1'};renderEditor()");
let before=await raw();await perLayer(0);await js(editor,"document.querySelector('[data-fg-text=\"0\"]').click()");assert.equal(await js(editor,"document.querySelectorAll('#foregroundTextEditor').length"),1);assert.deepEqual(await raw(),before);
await click('#vteStage',.15,.2);await type('Cancelled empty draft');assert.deepEqual(await raw(),before);await js(editor,"document.getElementById('vteCancel').click()");assert.deepEqual(await raw(),before);
await perLayer(0);assert.equal(await js(editor,"document.querySelectorAll('#vteAdd').length"),0);await click('#vteStage',.15,.2);await js(editor,"document.getElementById('vteUndo').click()");await click('#vteStage',.18,.25);await type('Empty becomes text');await apply();let layers=await raw();assert.equal(layers.length,1);assert.equal(layers[0].kind,'text');assert.equal(layers[0].text,'Empty becomes text');assert.equal(await js(editor,"document.querySelector('[data-fg-text]').textContent"),'Edit Text');assert.deepEqual(layers[0].link,before[0].link);
report.cases.push('Empty-layer draft converts only on Apply, keeps its link, Cancel is unchanged and repeated clicks create one dialog');
before=await raw();await perLayer(0);await js(editor,"document.getElementById('vteEditContent').click()");await type('Edited same text');await apply();layers=await raw();assert.equal(layers.length,1);assert.equal(layers[0].text,'Edited same text');assert.deepEqual(layers[0].link,before[0].link);
await perLayer(0);await js(editor,"document.getElementById('vteEditContent').click()");await type('Do not keep');await js(editor,"document.getElementById('vteCancel').click()");assert.deepEqual(await raw(),layers);
report.cases.push('Existing Text control edits the same layer; compact Link is retained; Cancel discards changes');
const preservedText=layers[0];
const imageLayer=initial.slides[0].foregroundLayers[0];
const effectOnly={name:'Effect only',src:null,effect:imageLayer.effect,link:{type:'slide',slideId:'s1'}};
for(const mediaLayer of [imageLayer,effectOnly]){
 await js(editor,'state.slides[0].foregroundLayers='+JSON.stringify([mediaLayer])+';renderEditor()');before=await raw();
 assert.equal(await js(editor,"document.querySelectorAll('[data-fg-text]').length"),0);
 await js(editor,'openForegroundTextEditor(0);openForegroundTextEditor();openForegroundTextEditor(-1)');
 assert.equal(await js(editor,"!!document.getElementById('foregroundTextEditor')"),false);assert.deepEqual(await raw(),before);
}
report.cases.push('Image/effect-only cards have no Text action; direct stale entry calls cannot create a layer or convert media');
await js(editor,"state.slides[0].foregroundLayers=[];state.slides[0].fgImage=null;state.slides[0].fgEffect=null;renderEditor();document.getElementById('addForegroundLayerBtn').click()");
await js(editor,"(()=>{const input=document.getElementById('foregroundLayerName-0');input.value='square.png';input.dispatchEvent(new Event('input',{bubbles:true}))})()");
assert.equal(await js(editor,"document.querySelectorAll('[data-fg-text]').length"),0);assert.equal((await raw()).length,1);
await js(editor,"(()=>{const input=document.getElementById('foregroundLayerName-0');input.value='';input.dispatchEvent(new Event('input',{bubbles:true}))})()");assert.equal(await js(editor,"document.querySelectorAll('[data-fg-text]').length"),1);assert.equal(await js(editor,"document.querySelector('[data-fg-text]').textContent"),'Text');
await js(editor,'setForegroundLayerValue(0,{effect:'+JSON.stringify(imageLayer.effect)+'});renderEditor()');assert.equal(await js(editor,"document.querySelectorAll('[data-fg-text]').length"),0);
report.cases.push('Assigning an image filename immediately removes Text without adding a layer; clearing an empty slot restores choice; effect assignment removes Text');
const mixedExisting=[imageLayer,preservedText,effectOnly];
await js(editor,'state.slides[0].foregroundLayers='+JSON.stringify(mixedExisting)+';renderEditor()');before=await raw();
await perLayer(1);assert.equal(await js(editor,"document.querySelectorAll('#vteAdd').length"),0);await click('#vteStage',.9,.9);await js(editor,"document.getElementById('vteStage').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");await apply();assert.deepEqual(await raw(),before);
await js(editor,"document.getElementById('addForegroundLayerBtn').click()");assert.equal((await raw()).length,4);
await perLayer(3);await click('#vteStage',.2,.3);await type('Explicit additional layer');await apply();layers=await raw();assert.equal(layers.length,4);assert.deepEqual(layers.slice(0,3),before);assert.equal(layers[3].kind,'text');
await js(editor,"document.querySelector('[data-fg-action=\"remove\"][data-fg-index=\"3\"]').click()");assert.deepEqual(await raw(),before);
await js(editor,"document.querySelector('[data-fg-action=\"down\"][data-fg-index=\"1\"]').click()");layers=await raw();assert.deepEqual(layers,[before[0],before[2],before[1]]);
await js(editor,"document.querySelector('[data-fg-action=\"up\"][data-fg-index=\"2\"]').click()");assert.deepEqual(await raw(),before);
report.cases.push('Existing separate layers remain intact and ordered; blank-stage/Enter cannot append; only explicit Add grows the list; Remove and ordering work normally');
await js(editor,'saveProject()');const kindSaved=await snapshot();editor.destroy();await open();assert.deepEqual(await snapshot(),kindSaved);assert.equal(await js(editor,"document.querySelectorAll('[data-fg-text]').length"),1);assert.equal(await js(editor,"document.querySelector('[data-fg-text]').textContent"),'Edit Text');
report.cases.push('Save/reopen preserves mixed image/text/effect layers, content and links with type-appropriate controls');
// Continue the established selection-formatting, offline playback and import checks.
await js(editor,'loadFromObject('+JSON.stringify(initial)+')');
const key = async (keyCode, modifiers=[]) => { editor.webContents.sendInputEvent({type:'keyDown',keyCode,modifiers});editor.webContents.sendInputEvent({type:'keyUp',keyCode,modifiers});await delay(35); };
const typed = async text => { await editor.webContents.insertText(text);await delay(80); };
const choose = async (start,end) => { await js(editor,"document.getElementById('vteTyping').focus()");await key('Home',['control']);for(let i=0;i<start;i++)await key('Right');for(let i=start;i<end;i++)await key('Right',['shift']); };
const draft = () => js(editor,"(()=>{const e=document.querySelector('[data-text-index=\"1\"] .movement-foreground-text-content');return {text:e.textContent,runs:[...e.children].map(s=>({text:s.textContent,fontWeight:s.style.fontWeight,italic:s.style.fontStyle,underline:s.style.textDecoration,size:s.style.fontSize}))}})()");
const check = async (start,end,key,value) => { const d=await draft(),chars=d.runs.flatMap(r=>Array.from({length:r.text.length},()=>r));assert.ok(chars.slice(start,end).every(r=>r[key]===value),JSON.stringify({start,end,key,value,d})); };
await openText();await click('#vteStage',.1,.16);await typed('Hello world\nשלום English');
await choose(0,5);assert.equal(await js(editor,'getSelection().toString()'),'Hello');
// Native panel click must retain the selected substring while the select takes focus.
await click('[data-vte-field="style.fontWeight"]');await key('End');await key('Enter');
console.log('Bold selection state',await js(editor,"({weight:document.querySelector('[data-vte-field=\"style.fontWeight\"]').value,scope:document.getElementById('vteFormatScope').textContent,selection:getSelection().toString(),typing:!!document.getElementById('vteTyping'),active:document.activeElement.outerHTML.slice(0,180)})"));
await check(0,5,'fontWeight','bold');await check(5,11,'fontWeight','normal');
await click('[data-vte-field="style.italic"]');await check(0,5,'italic','italic');
await click('[data-vte-field="style.underline"]');await check(0,5,'underline','underline');
await click('[data-vte-field="style.fontSize"]');await key('A',['control']);await typed('64');await key('Tab');
await check(0,5,'size','1.6em');await check(5,11,'size','1em');
report.cases.push('Native keyboard selection and panel mouse controls preserve selection; B/I/U and size affect only Hello');
await choose(3,8);await click('[data-vte-field="style.italic"]');await check(3,8,'italic','italic');
await click('[data-vte-field="style.italic"]');await check(3,8,'italic','normal');await check(0,3,'italic','italic');
await click('[data-vte-field="style.underline"]');await check(3,8,'underline','underline');await click('[data-vte-field="style.underline"]');await check(3,8,'underline','none');
const beforeUndo=await draft();await js(editor,"document.getElementById('vteUndo').click()");await check(3,8,'underline','underline');await js(editor,"document.getElementById('vteRedo').click()");assert.deepEqual(await draft(),beforeUndo);
report.cases.push('Overlapping selections, mixed state, B/I/U off and toolbar undo/redo preserve neighboring marks');
// Select with real mouse positions inside the first three Latin characters.
await choose(0,0);const pts=await js(editor,"(()=>{const n=document.getElementById('vteTyping').firstChild.firstChild,r=document.createRange();r.setStart(n,0);r.setEnd(n,3);const b=r.getBoundingClientRect();return {x:Math.round(b.left),y:Math.round(b.top+b.height/2),right:Math.round(b.right)}})()");
editor.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,x:pts.x,y:pts.y});editor.webContents.sendInputEvent({type:'mouseMove',button:'left',x:pts.right,y:pts.y});editor.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:pts.right,y:pts.y});await delay(100);
assert.equal(await js(editor,'getSelection().toString()'),'Hel');await key('B',['control']);await check(0,3,'fontWeight','normal');await check(3,5,'fontWeight','bold');
report.cases.push('Real mouse substring selection and Ctrl+B toggle only selected characters');
const hebrewPoint=await js(editor,"(()=>{const e=document.getElementById('vteTyping'),w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode()){const i=n.textContent.indexOf('שלום');if(i>=0){const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+4);const b=r.getBoundingClientRect();return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}}}throw Error('Hebrew run missing')})()");
console.log('Hebrew point',hebrewPoint,await js(editor,`({hit:document.elementFromPoint(${hebrewPoint.x},${hebrewPoint.y})?.outerHTML.slice(0,250),rect:document.getElementById('vteTyping').getBoundingClientRect().toJSON()})`));
editor.webContents.sendInputEvent({type:'mouseMove',...hebrewPoint});editor.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...hebrewPoint});editor.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...hebrewPoint});await delay(35);
editor.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:2,...hebrewPoint});editor.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:2,...hebrewPoint});await delay(150);
fs.writeFileSync(path.join(fixture,'selection-hebrew.png'),(await editor.webContents.capturePage()).toPNG());
assert.equal((await js(editor,'getSelection().toString()')).trim(),'שלום');await key('I',['control']);await check(12,16,'italic','italic');await key('I',['control']);await check(12,16,'italic','normal');
report.cases.push('Native mouse Hebrew word selection supports on/off marks within mixed bidi text');
await choose(0,0);await click('[data-vte-field="style.fontSize"]');await key('A',['control']);await typed('28');await key('Tab');
await click('[data-vte-field="style.italic"]');await js(editor,"document.getElementById('vteTyping').focus()");await typed('New ');
await check(0,4,'size','0.7em');assert.ok((await draft()).text.startsWith('New Hello'));
await key('Z',['control']);assert.ok((await draft()).text.startsWith('Hello'));await key('Y',['control']);assert.ok((await draft()).text.startsWith('New Hello'));
report.cases.push('Collapsed caret styles only new characters; keyboard undo/redo restores text and selection');
// Paste both hostile HTML and plain content. Only plain clipboard text is admitted.
await js(editor,"(()=>{const e=document.getElementById('vteTyping'),d=new DataTransfer();d.setData('text/html','<img src=https://evil.invalid onerror=alert(1)><b>unsafe</b>');d.setData('text/plain','<b>literal</b>\\nעברית');e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()");
assert.ok((await draft()).text.includes('<b>literal</b>\nעברית'));assert.equal(await js(editor,"document.querySelectorAll('#vteTyping img,#vteTyping b,#vteTyping script').length"),0);
await click('#vteFinishTyping');await set('style.direction','auto');
const mixed=await draft();await drag('[data-handle=e]',35,0);assert.deepEqual((await draft()).runs,mixed.runs);await js(editor,"document.getElementById('vteUndo').click()");
const baseSizes=await js(editor,"[...document.querySelector('[data-text-index=\"1\"] .movement-foreground-text-content').children].map(s=>parseFloat(getComputedStyle(s).fontSize))");await drag('[data-handle=se]',35,20);
const scaled=await js(editor,"[...document.querySelector('[data-text-index=\"1\"] .movement-foreground-text-content').children].map(s=>parseFloat(getComputedStyle(s).fontSize))");const factor=scaled[0]/baseSizes[0];assert.ok(factor>1);scaled.forEach((size,i)=>assert.ok(Math.abs(size/baseSizes[i]-factor)<.002));
await js(editor,"document.getElementById('vteUndo').click()");editor.setSize(1050,800);await delay(200);await drag('[data-handle=e]',15,0);await js(editor,"document.getElementById('vteUndo').click()");editor.setSize(1440,1050);
report.cases.push('Plain paste strips active HTML; multiline bidi text and corner/side resize retain mixed-size relationships at two window sizes');
await set('style.fontFamily','serif');await apply();let saved=await snapshot();
assert.equal(saved.slides[0].foregroundLayers[1].runs.map(r=>r.text).join(''),saved.slides[0].foregroundLayers[1].text);
await openText(1);await js(editor,"document.getElementById('vteEditContent').click()");await choose(0,4);await click('[data-vte-field="style.underline"]');await js(editor,"document.getElementById('vteCancel').click()");assert.deepEqual(await snapshot(),saved);
await openText(1);await js(editor,"document.getElementById('vteEditContent').click()");await choose(0,4);await click('[data-vte-field="style.italic"]');await js(editor,"document.getElementById('vteClose').click();[...document.querySelectorAll('.vte-discard button')].find(b=>b.textContent==='Discard changes').click()");assert.deepEqual(await snapshot(),saved);
await js(editor,'saveProject()');editor.destroy();await open();assert.deepEqual(await snapshot(),saved);
await openText(1);await delay(200);fs.writeFileSync(path.join(fixture,'selection-editor.png'),(await editor.webContents.capturePage()).toPNG());await js(editor,"document.getElementById('vteCancel').click()");
report.cases.push('Repeated edits and Cancel/Close discard formatting; exact save/close/reopen retains runs, images and legacy links');
await js(editor,'exportDesktopPortableProject()');await until(()=>fs.existsSync(archive),'ZIP');
const extracted=path.join(fixture,'exported');fs.mkdirSync(extracted);execFileSync('tar',['-xf',archive,'-C',extracted],{windowsHide:true});let html;
function find(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())find(p);else if(e.name==='player.html')html=p}}find(extracted);assert.ok(html);
const portable=new BrowserWindow({show:true,width:1200,height:900,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});await portable.loadFile(html);await until(()=>js(portable,'!!window.timelinePlayer?.ready'),'portable');await js(portable,'window.timelinePlayer.ready');await js(portable,"document.getElementById('startBtn').click()");
await until(()=>js(portable,"document.querySelector('.movement-foreground-text-content span')"),'formatted spans');
const spans=await js(portable,"[...document.querySelector('.movement-foreground-text-content').children].map(s=>({text:s.textContent,fontWeight:s.style.fontWeight,italic:s.style.fontStyle,underline:s.style.textDecoration,size:s.style.fontSize}))");
assert.deepEqual(spans,mixed.runs);assert.equal(await js(portable,"document.querySelectorAll('[contenteditable],.vte-handle,.movement-foreground-text-content img').length"),0);
fs.writeFileSync(path.join(fixture,'selection-portable.png'),(await portable.webContents.capturePage()).toPNG());portable.destroy();
const ws2=await js(lib,"movementDesktop.createWorkspace('Selection Import')");await js(lib,`movementDesktop.importPortableProject(${JSON.stringify(ws2.id)})`);
let imported;function findFlow(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())findFlow(p);else if(e.name==='flow.json')imported=JSON.parse(fs.readFileSync(p))}}findFlow(path.join(storageRoot,'Selection Import'));assert.deepEqual(imported.slides,saved.slides);
report.cases.push('Real portable ZIP offline spans preserve exact text/marks/sizes, exclude editor DOM, and reimport unchanged');
assert.deepEqual(errors,[]);assert.deepEqual(network,[]);Object.assign(report,{errors,network,saved,workspaceId:ws.id});fs.writeFileSync(path.join(fixture,'report.json'),JSON.stringify(report,null,2));console.log('COMPACT_TEXT_BROWSER_OK '+fixture);app.exit(0);
}).catch(e=>{console.error(e.stack);fs.writeFileSync(path.join(fixture,'failure.json'),JSON.stringify({error:e.stack,report,errors,network},null,2));app.exit(1)});
