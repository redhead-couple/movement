// Run with Electron and --fixture=<isolated folder>, optionally --restart. Never uses original workspaces.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {app,BrowserWindow,session,dialog}=require('electron');
const root=path.resolve(process.env.MOVEMENT_IMAGE_BATCH_APP_ROOT||path.join(__dirname,'../..'));
const fixture=path.resolve(process.argv.find(a=>a.startsWith('--fixture='))?.slice(10)||path.join(root,'tmp/image-batch-browser-'+Date.now()));
const restart=process.argv.includes('--restart');fs.mkdirSync(fixture,{recursive:true});
for(const name of ['userData','documents','downloads']){const p=path.join(fixture,name);fs.mkdirSync(p,{recursive:true});app.setPath(name,p);}
app.disableHardwareAcceleration();app.getAppPath=()=>root;app.getVersion=()=>JSON.parse(fs.readFileSync(path.join(root,'package.json'))).version;
Object.defineProperty(app,'isPackaged',{value:true});
const storage=require(path.join(root,'desktop/services/storage-location-service.cjs'));
const storageRoot=path.join(fixture,'workspaces');storage.resolvePortableStorageRoot=storage.resolvePackagedStorageRoot=()=>storageRoot;
let selection=[];const pickerOptions=[],errors=[],network=[];
dialog.showOpenDialog=async(...args)=>{fs.appendFileSync(path.join(fixture,'progress.txt'),'native picker\n');pickerOptions.push(args.at(-1));return{canceled:false,filePaths:selection}};
const archive=path.join(fixture,'sequence-'+Date.now()+'.zip');dialog.showSaveDialog=async()=>({canceled:false,filePath:archive});dialog.showErrorBox=(t,m)=>errors.push(t+': '+m);
dialog.showMessageBox=async(...args)=>{errors.push('DIALOG: '+JSON.stringify(args.at(-1)));return {response:0}};
dialog.showMessageBoxSync=(...args)=>{const o=args.at(-1);errors.push('DIALOG: '+JSON.stringify(o));return 0};
app.on('web-contents-created',(_,c)=>{c.setBackgroundThrottling(false);c.on('console-message',e=>{fs.appendFileSync(path.join(fixture,'console.txt'),e.message+'\n');if(e.level==='error')errors.push(e.message)});});
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(d,cb)=>{network.push(d.url);cb({cancel:true})}));
const js=(w,s)=>Promise.race([w.webContents.executeJavaScript(s,true),new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('JS timeout: '+s)),15000);t.unref();})]),delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let i=0;i<400;i++){try{const r=await fn();if(r)return r;}catch{}await delay(50);}throw Error('Timeout '+label+' '+errors.join('\n'));}
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const mark=s=>{fs.appendFileSync(path.join(fixture,'progress.txt'),s+'\n');console.log(s)};
setTimeout(()=>{mark('HARNESS_TIMEOUT');app.exit(2)},90000);
const report={phase:restart?'restart':'prepare',cases:[],fixture};
const hub="document.getElementById('effects-iframe').contentWindow",maker=hub+".document.getElementById('toolFrame').contentWindow";
const base={imgSrc:'img/background.png',frames:[],startDelay:.1,travelDuration:2,sequenceDuration:1,loops:3,startX:.5,startY:.5,endX:.5,endY:.5,startSize:.4,endSize:.4,startOpacity:1,endOpacity:1};
const expectedSequence={...base,sequencePlayback:'loop',frameTransition:'auto',frames:['img/spin1.webp','img/spin2.webp','img/spin10.webp']};
const workspaceModule=require(path.join(root,'desktop/services/workspace-service.cjs')),createService=workspaceModule.createWorkspaceService;
workspaceModule.createWorkspaceService=options=>{const s=createService(options);return {...s,prepareImageImport(...args){mark('prepare service');const decode=args.pop();args.push((bytes,filename)=>{mark('decode '+bytes.length);const r=decode(bytes,filename);mark('decoded');return r});const r=s.prepareImageImport(...args);mark('prepared '+r.items.length);return r}}};
require(path.join(root,'desktop/main.cjs'));
app.whenReady().then(async()=>{
 mark('library'); const lib=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/shared/frontend/index.html')),'library');
 let ws;
 const project=path.join(storageRoot,'Batch Test','sequence'),sources=path.join(fixture,'selected');
 if(!restart){
  ws=await js(lib,"movementDesktop.createWorkspace('Batch Test')");fs.mkdirSync(path.join(project,'img'),{recursive:true});fs.mkdirSync(sources);
  const images=await js(lib,`['#091325','#ef4444','#facc15','#38bdf8'].map((color,index)=>{const c=document.createElement('canvas');c.width=320;c.height=180;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,320,180);x.fillStyle='black';x.font='bold 70px sans-serif';x.fillText(['BG','1','2','10'][index],110,115);return c.toDataURL('image/png')})`);
  fs.writeFileSync(path.join(project,'img/background.png'),Buffer.from(images[0].split(',')[1],'base64'));
  const webpImages=await js(lib,`Promise.all(${JSON.stringify(images)}.map(src=>new Promise(resolve=>{const im=new Image();im.onload=()=>{const c=document.createElement('canvas');c.width=im.width;c.height=im.height;c.getContext('2d').drawImage(im,0,0);resolve(c.toDataURL('image/webp'));};im.src=src;})))`);
  for(const [name,i]of [['walk1.png',1],['walk2.png',2],['walk10.png',3],['spin1.webp',1],['spin2.webp',2],['spin10.webp',3]])fs.writeFileSync(path.join(sources,name),Buffer.from((name.endsWith('.webp')?webpImages:images)[i].split(',')[1],'base64'));
  fs.copyFileSync(path.join(sources,'spin1.webp'),path.join(sources,'native.webp'));
  fs.writeFileSync(path.join(sources,'broken.webp'),Buffer.from('RIFF0000WEBPnot-a-valid-image'));
  fs.writeFileSync(path.join(project,'img/walk1.png'),Buffer.from(images[0].split(',')[1],'base64'));fs.writeFileSync(path.join(sources,'broken.png'),'not an image');
  const flow={schemaVersion:2,title:'Batch sequence test',openingImage:'background.png',defaultBeatSeconds:15,slides:[{text:'Sequence 1, 2, 10',seconds:15,transition:'none',background:{src:'background.png'},foregroundLayers:[{name:'Frames',src:'background.png',effect:{name:'Frame Animation',engine:'frame-animation',enabled:true,config:base}}],audioLayers:[]}]};
  fs.writeFileSync(path.join(project,'flow.json'),JSON.stringify(flow));
 }else ws=await js(lib,"movementDesktop.listWorkspaces().then(items=>items.find(w=>w.name==='Batch Test'))");
 mark('open editor'); await js(lib,`movementDesktop.openProjectEditor(${JSON.stringify(ws.id)},'sequence')`);
 const win=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/studio/editor/json-maker.html')),'editor');
 await until(()=>js(win,"typeof activeProjectRevision!=='undefined'&&!!activeProjectRevision"),'editor ready');win.setSize(1450,1000);
 async function waitReview(context='window'){return until(()=>js(win,`!!${context}.document.querySelector('dialog.movement-image-review[open]')`),'review');}
 async function accept(context='window',replace=false){
  return js(win,`(()=>{const w=${context},d=w.document.querySelector('dialog.movement-image-review');if(${replace}){d.querySelector('select').value='replace';d.querySelector('select').dispatchEvent(new w.Event('change'));}for(const c of d.querySelectorAll('input[type=checkbox]')){if(!c.disabled&&!c.checked)c.click();}const a=[...d.querySelectorAll('label')].find(l=>l.textContent.includes('I reviewed'))?.querySelector('input');if(a&&!a.checked)a.click();const b=[...d.querySelectorAll('button')].find(b=>b.textContent.startsWith('Use this')||b.textContent.startsWith('Import checked'));if(b.disabled)throw Error('Review cannot be accepted');const order=[...d.querySelectorAll('ol li')].map(i=>i.textContent);b.click();return order;})()`);
 }
 mark('editor loaded'); const oldFlow=sha(path.join(project,'flow.json')),oldImage=sha(path.join(project,'img/walk1.png'));
 if(!restart){
  selection=['walk10.png','walk2.png','walk1.png','broken.png'].map(n=>path.join(sources,n));
  mark('media open'); await js(win,'openProjectMediaManager()'); mark('media click'); await js(win,"void document.querySelector('[data-media-manager-import=img]').click()"); mark('media await review'); await waitReview(); mark('media reviewed');
  const initial=await js(win,"document.querySelector('dialog.movement-image-review').textContent");assert.match(initial,/walk1-copy-2.png/);assert.match(initial,/Excluded/);
  assert.equal(await js(win,"document.querySelector('dialog.movement-image-review button:last-child').disabled"),false);
  const cancelPoint=await js(win,"(()=>{const r=document.querySelector('dialog.movement-image-review button').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()");
  win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...cancelPoint});win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...cancelPoint});
  await until(()=>js(win,"!document.querySelector('dialog.movement-image-review')"),'mouse cancellation');
  assert.equal(fs.existsSync(path.join(project,'img/walk10.png')),false);
  await until(()=>js(win,"!document.querySelector('[data-media-manager-import=img]').disabled"),'media ready again');
  await js(win,"document.querySelector('[data-media-manager-import=img]').click()");await waitReview();
  await delay(250);fs.writeFileSync(path.join(fixture,'media-review.png'),(await win.webContents.capturePage()).toPNG());
  await accept();await until(()=>fs.existsSync(path.join(project,'img/walk10.png')),'media commit');
  assert.equal(sha(path.join(project,'flow.json')),oldFlow);assert.equal(sha(path.join(project,'img/walk1.png')),oldImage);assert.ok(fs.existsSync(path.join(project,'img/walk1-copy-2.png')));assert.equal(fs.existsSync(path.join(project,'img/broken.png')),false);
  assert.ok(pickerOptions[0].properties.includes('multiSelections'));report.cases.push('Media multi-import, reviewed keep-both, invalid exclusion, no assignments or overwrite');
  assert.equal(pickerOptions[0].buttonLabel,'Import');
  fs.copyFileSync(path.join(sources,'walk1.png'),path.join(sources,'direct1.png'));selection=['direct1.png','broken.png','native.webp','broken.webp'].map(n=>path.join(sources,n));
  await until(()=>js(win,"!document.querySelector('[data-media-manager-import=img]').disabled"),'direct media ready');
  await js(win,"document.querySelector('[data-media-manager-import=img]').click()");
  await until(()=>js(win,"!document.querySelector('[data-media-manager-import=img]').disabled&&document.getElementById('projectMediaManagerStatus').textContent.includes('Skipped broken.webp')"),'nonblocking skipped report');
  assert.equal(await js(win,"!!document.querySelector('dialog.movement-image-review')"),false);assert.ok(fs.existsSync(path.join(project,'img/direct1.png')));
  assert.ok(fs.existsSync(path.join(project,'img/native.webp')));assert.equal(fs.existsSync(path.join(project,'img/broken.webp')),false);
  assert.equal(sha(path.join(project,'img/native.webp')),sha(path.join(sources,'native.webp')));
  assert.match(await js(win,"document.getElementById('projectMediaManagerStatus').textContent"),/Skipped broken.webp/);
  await until(()=>js(win,"[...document.querySelectorAll('#projectMediaManagerContent .media-file-name')].some(n=>n.textContent==='native.webp')"),'WebP listed in Media');
  report.cases.push('WebP bytes preserved and listed in Images; invalid WebP with a valid signature is excluded by browser decoding; picker says Import');
  report.cases.push('Media imports ordinary selection without a dialog; corrupt file is skipped and reported; collision dialog has enabled acceptance and mouse cancellation');
  await js(win,'closeProjectMediaManager()');
 }
 mark('maker open'); await js(win,"new Promise(resolve=>{document.getElementById('effects-iframe').addEventListener('load',resolve,{once:true});openEffectInHub('fg:0');})");
 await until(()=>js(win,`!!${maker}?.MakerAPI?.getExportJSON().config.imgSrc&&!!${maker}.MovementImageImport`),'maker ready');
 mark('maker ready'); if(!restart){
  const webImage=fs.readFileSync(path.join(sources,'spin1.webp')).toString('base64');
  await js(win,`(()=>{const w=${maker};PROJECT_CONTEXT.desktopMode=false;const bytes=Uint8Array.from(atob(${JSON.stringify(webImage)}),c=>c.charCodeAt(0));const transfer=new w.DataTransfer();for(const name of ['web10.png','web2.png','web1.png','web01.png','other.png'])transfer.items.add(new w.File([bytes],name,{type:'image/png'}));const input=w.document.getElementById('framesInput');input.files=transfer.files;input.dispatchEvent(new w.Event('change'));})()`);
  await waitReview(maker);const webReview=await js(win,`${maker}.document.querySelector('dialog').textContent`);assert.match(webReview,/Duplicate frame number/);assert.match(webReview,/Different naming groups/);
  assert.equal(await js(win,`${maker}.document.querySelector('dialog').contains(${maker}.document.activeElement)`),true);
  await js(win,`(()=>{const w=${maker};w.document.querySelector('dialog').dispatchEvent(new w.Event('cancel',{cancelable:true}));})()`);
  await until(()=>js(win,`!${maker}.document.getElementById('framesInput').disabled`),'web cancel');
  await js(win,'PROJECT_CONTEXT.desktopMode=true');assert.deepEqual(await js(win,`${maker}.frameFileNames`),[]);report.cases.push('Browser FileList multi-select reaches shared review, flags mixed names/duplicates, cancellation preserves config');

  selection=['spin10.webp','spin2.webp','spin1.webp','walk1.png'].map(n=>path.join(sources,n));
  await js(win,`${maker}.document.getElementById('framesInput').click()`);await waitReview(maker);
  await js(win,`${maker}.document.querySelector('dialog button').click()`);await delay(100);
  assert.equal(fs.existsSync(path.join(project,'img/spin1.webp')),false);assert.deepEqual(await js(win,`${maker}.frameFileNames`),[]);report.cases.push('Frame cancel imports nothing and retains list');
  selection=['spin10.webp','spin2.webp','spin1.webp'].map(n=>path.join(sources,n));
  await js(win,`${maker}.document.getElementById('framesInput').click()`);await until(()=>js(win,`${maker}.frameFileNames.length===3`),'automatic frame import');
  assert.equal(await js(win,`!!${maker}.document.querySelector('dialog.movement-image-review')`),false);
  assert.match(await js(win,`${maker}.document.getElementById('framesList-import-status').textContent`),/Missing numbers/);
  report.cases.push('Numbered frames including gaps import directly in numeric order and report gaps inline');
  let cfg=await js(win,`${maker}.MakerAPI.getExportJSON().config`);assert.deepEqual(cfg,expectedSequence);report.cases.push('Frame multi-import natural order, full config retained');
  await js(win,`(()=>{const w=${maker};w.__selectionDone=false;w.handleFrameLibrarySelection('spin2.webp').then(()=>w.__selectionDone=true);})()`); // Do not await a modal promise through executeJavaScript.
 }
 mark('library sequence'); const savedPath=path.join(project,'flow.json');
 if(!restart){
  await waitReview(maker);const text=await js(win,`${maker}.document.querySelector('dialog').textContent`);assert.match(text,/Include matching/);
  await delay(250);fs.writeFileSync(path.join(fixture,'frame-review.png'),(await win.webContents.capturePage()).toPNG());
  const order=await accept(maker,true);assert.deepEqual(order,['spin1.webp','spin2.webp','spin10.webp']);await until(()=>js(win,`${maker}.frameFileNames.join(',')==='spin1.webp,spin2.webp,spin10.webp'`),'library sequence');
  await until(()=>js(win,`${maker}.__selectionDone`),'library loading complete');
  report.cases.push('Single project seed suggests only matching images; explicit include and replace confirmed');
  await js(win,`${maker}.run()`);const seen=[];for(let sample=0;sample<25;sample++){await delay(100);const color=await js(win,`(()=>{const w=${maker},c=w.document.getElementById('cvs'),d=c.getContext('2d').getImageData(c.width*.35,c.height*.35,1,1).data;return d[0]>200&&d[1]<100?'1':d[0]>200&&d[1]>150?'2':d[2]>150&&d[0]<100?'10':null;})()`);if(color&&seen.at(-1)!==color)seen.push(color);if(seen.join(',').includes('1,2,10'))break;}assert.ok(seen.join(',').includes('1,2,10'),JSON.stringify(seen));report.makerPreview=seen;
  await js(win,`${hub}.document.getElementById('globalApplyBtn').click()`);await until(()=>js(win,"!document.getElementById('effects-modal').classList.contains('open')"),'apply');await js(win,'saveProject()');
  const saved=JSON.parse(fs.readFileSync(savedPath));assert.deepEqual(saved.slides[0].foregroundLayers[0].effect.config,expectedSequence);report.saved=saved.slides[0].foregroundLayers[0].effect.config;
 }else{
  const prior=JSON.parse(fs.readFileSync(path.join(fixture,'prepare-report.json')));assert.deepEqual(await js(win,`${maker}.MakerAPI.getExportJSON().config`),prior.saved);report.cases.push('Full Electron process restart retains filenames, order and all parameters');
  await js(win,"document.getElementById('effects-modal').classList.remove('open')");
 }
 const capture=`(()=>{window.__sequenceDraws=[];window.__sequenceCanvases=[];const canvases=new WeakMap();const draw=CanvasRenderingContext2D.prototype.drawImage;CanvasRenderingContext2D.prototype.drawImage=function(im,...args){if(this.canvas.classList.contains('layer-fg')){const s=im.src||'';if(s.includes('spin')){const n=s.split('/').pop().split('?')[0];if(__sequenceDraws.at(-1)!==n)__sequenceDraws.push(n);if(!canvases.has(this.canvas)){canvases.set(this.canvas,[]);__sequenceCanvases.push(canvases.get(this.canvas));}const sequence=canvases.get(this.canvas);if(sequence.at(-1)!==n)sequence.push(n);}}return draw.call(this,im,...args)}})()`;
 await js(win,`(()=>{const f=document.getElementById('playback-iframe');f.addEventListener('load',()=>f.contentWindow.eval(${JSON.stringify(capture)}),{once:true});openPlaybackModal({startSlide:0,autoPlay:1});})()`);
 const player="document.getElementById('playback-iframe').contentWindow";await until(()=>js(win,`${player}.__sequenceCanvases?.some(s=>s.join(',').includes('spin1.webp,spin2.webp,spin10.webp'))`),'player frames');report.player=await js(win,`${player}.__sequenceCanvases.find(s=>s.join(',').includes('spin1.webp,spin2.webp,spin10.webp'))`);assert.ok(report.player.join(',').includes('spin1.webp,spin2.webp,spin10.webp'));await js(win,'closePlaybackModal()');
 if(restart){
  await js(lib,`movementDesktop.exportPortableProject(${JSON.stringify(ws.id)},'sequence')`);assert.ok(fs.existsSync(archive));
  const extracted=path.join(fixture,'export-'+Date.now());fs.mkdirSync(extracted);execFileSync('tar',['-xf',archive,'-C',extracted],{windowsHide:true});
  let html;function find(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())find(p);else if(e.name==='player.html')html=p;}}find(extracted);assert.ok(html);
  const source=fs.readFileSync(html,'utf8');fs.writeFileSync(html,source.replace('<script>','<script>'+capture+'</script><script>'));
  const portable=new BrowserWindow({show:true,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});await portable.loadFile(html);
  await until(()=>js(portable,"document.querySelector('#startBtn')&&!document.querySelector('#startBtn').disabled"),'portable ready');await js(portable,"document.querySelector('#startBtn').click()");await until(()=>js(portable,"__sequenceCanvases.some(s=>s.join(',').includes('spin1.webp,spin2.webp,spin10.webp'))"),'portable sequence');report.portable=await js(portable,"__sequenceCanvases.find(s=>s.join(',').includes('spin1.webp,spin2.webp,spin10.webp'))");assert.ok(report.portable.join(',').includes('spin1.webp,spin2.webp,spin10.webp'));report.cases.push('Actual portable ZIP contains frames and plays ordered sequence offline');
 }
 report.errors=errors;report.network=network;assert.deepEqual(network,[]);assert.deepEqual(errors,[]);fs.writeFileSync(path.join(fixture,restart?'restart-report.json':'prepare-report.json'),JSON.stringify(report,null,2));console.log('IMAGE_BATCH_BROWSER_OK '+report.phase);app.exit(0);
}).catch(error=>{console.error(error.stack);fs.writeFileSync(path.join(fixture,'failure-'+(restart?'restart':'prepare')+'.json'),JSON.stringify({error:error.stack,report,errors},null,2));app.exit(1)});
