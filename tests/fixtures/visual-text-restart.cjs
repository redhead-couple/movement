// Second-process verification of the isolated presentation saved by visual-text-browser.cjs.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {app,BrowserWindow,session}=require('electron');
const root=path.resolve(__dirname,'../..'),fixture=process.env.MOVEMENT_VISUAL_TEXT_FIXTURE;
if(!fixture||!path.isAbsolute(fixture))throw Error('Existing isolated visual fixture required');
const report=JSON.parse(fs.readFileSync(path.join(fixture,'report.json'),'utf8'));
for(const name of ['userData','documents','downloads'])app.setPath(name,path.join(fixture,name));
app.disableHardwareAcceleration();app.getAppPath=()=>root;app.getVersion=()=>require(path.join(root,'package.json')).version;
Object.defineProperty(app,'isPackaged',{value:true});
const storage=require(path.join(root,'desktop/services/storage-location-service.cjs'));
storage.resolvePortableStorageRoot=storage.resolvePackagedStorageRoot=()=>path.join(fixture,'workspaces');
const errors=[],network=[];
app.on('web-contents-created',(_,contents)=>{contents.setBackgroundThrottling(false);contents.on('console-message',e=>{if(e.level==='error')errors.push(e.message)})});
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(d,cb)=>{network.push(d.url);cb({cancel:true})}));
const js=(w,s)=>w.webContents.executeJavaScript(s,true),delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let n=0;n<300;n++){if(await fn())return;await delay(30)}throw Error('Timeout '+label)}
require(path.join(root,'desktop/main.cjs'));
app.whenReady().then(async()=>{
  setTimeout(()=>app.exit(2),60000);
  let lib,editor;await until(()=>lib=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/shared/frontend/index.html')),'library');
  await js(lib,`movementDesktop.openProjectEditor(${JSON.stringify(report.workspaceId)},'text')`);
  await until(()=>editor=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/studio/editor/json-maker.html')),'editor');
  await until(()=>js(editor,"typeof activeProjectRevision!=='undefined'&&!!activeProjectRevision"),'loaded');
  assert.deepEqual(await js(editor,'generateFinalJSON()'),report.saved);
  editor.setSize(1440,1050);lib.hide();await js(editor,'openForegroundTextEditor(1)');
  await until(()=>js(editor,"document.querySelector('[data-vte-field=\"style.fontFamily\"]')?.value==='serif'"),'font');
  assert.equal(await js(editor,"document.querySelector('[data-vte-field=\"style.fontWeight\"]').value"),'bold');
  assert.equal(await js(editor,"document.querySelector('[data-vte-field=\"style.italic\"]').checked"),true);
  assert.equal(await js(editor,"document.querySelector('[data-vte-field=\"style.underline\"]').checked"),true);
  editor.show();editor.focus();await js(editor,'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await delay(500);
  let screenshot;for(let attempt=0;attempt<3;attempt++){try{screenshot=await editor.webContents.capturePage();break}catch(error){if(attempt===2)throw error;await delay(500)}}
  fs.writeFileSync(path.join(fixture,'visual-restarted.png'),screenshot.toPNG());
  await js(editor,"document.getElementById('vteCancel').click()");assert.deepEqual(await js(editor,'generateFinalJSON()'),report.saved);
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
  fs.writeFileSync(path.join(fixture,'restart-report.json'),JSON.stringify({passed:true,verified:'Exact flow and visual style controls survive full Electron process restart; Cancel preserves data',errors,network},null,2));
  console.log('VISUAL_TEXT_RESTART_OK');app.exit(0);
}).catch(error=>{fs.writeFileSync(path.join(fixture,'restart-failure.json'),JSON.stringify({error:error.stack,errors,network},null,2));console.error(error.stack);app.exit(1)});
