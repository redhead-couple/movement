const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { lesson } = require('./fixtures/website-lesson.cjs');
const root = path.resolve(__dirname, '..');

// Read only stored entries in archives just created by the exporter.
function exportedFiles(file) {
  const data = fs.readFileSync(file);
  const files = new Map();
  for (let pos = 0; data.readUInt32LE(pos) === 0x04034b50;) {
    assert.equal(data.readUInt16LE(pos + 8), 0);
    const end = pos + 30 + data.readUInt16LE(pos + 26);
    const start = end + data.readUInt16LE(pos + 28);
    const key = data.toString('utf8', pos + 30, end);
    pos = start + data.readUInt32LE(pos + 18);
    files.set(key, data.subarray(start, pos));
  }
  return files;
}

if (!process.versions.electron) {
  const test = require('node:test');
  const { prepareWebsite, exportLanguagePreview } = require('../desktop/services/website-export.cjs');
  function temp(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'movement-website-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6 }));
    return dir;
  }
  test('ZIP preview reports changed slides, ignoring niqqud on captions and objects', t => {
    const flow = lesson(), dir = temp(t);
    const slide = flow.slides[1];
    slide.languageVersions.source = 'שלום';
    slide.text = 'שָׁלוֹם';
    slide.foregroundLayers[0].text = 'כַּמָּה';
    for (const track of slide.languageVersions.tracks) track.foreground[0].source = ['כמה'];
    const check = () => exportLanguagePreview(flow, dir);
    assert.equal(check().warning, false);
    assert.deepEqual(prepareWebsite(flow,'lesson').omitted, []);
    assert.match(check().detail, /English .*Hebrew .*Spanish/);
    slide.foregroundLayers[0].text = 'מספר';
    assert.ok(check().warning);
    assert.match(check().detail, /Check foreground text on slide 2/);
    slide.text += '?';
    assert.match(check().detail, /Original caption changed on slide 2/);
    assert.deepEqual(prepareWebsite(flow,'lesson').omitted, ['he','es']);
  });
  test('website only offers complete player tracks and safely quotes titles', () => {
    const flow = lesson();
    flow.title = '</script><script>bad()</script>$&';
    flow.slides[1].languageVersions.tracks.pop();
    const site = prepareWebsite(flow, 'שיעור');
    assert.deepEqual(site.omitted, ['es']);
    assert.deepEqual(Object.keys(site.links.languages), ['en', 'he']);
    assert.equal(site.flow.slides[0].languageVersions.tracks.length, 1);
    assert.ok(!site.guide.includes(flow.title));
    assert.match(site.folder, /^lesson-[a-f0-9]+$/);
    const edited = lesson();
    edited.slides[0].foregroundLayers[0].text = 'New heading';
    assert.deepEqual(prepareWebsite(edited, 'addition').omitted, ['he', 'es']);
    flow.slides[1].text = 'changed';
    assert.deepEqual(prepareWebsite(flow, 'שיעור').omitted, ['he', 'es']);
    assert.throws(() => prepareWebsite({ slides: [] }, 'empty'), /at least one slide/);
  });
  test('website archive keeps referenced media, skips editor files and reports missing assets', t => {
    const dir = temp(t);
    const flow = lesson();
    flow.description = 'private-editor-note';
    const project = path.join(dir, 'storage', 'tester', 'addition');
    for (const folder of ['img', 'speech']) fs.mkdirSync(path.join(project, folder), {recursive:true});
    flow.slides[0].background.src = 'sample.png';
    const src = 'speech/' + 'a'.repeat(64) + '.mp3';
    flow.slides[0].languageVersions.tracks[0].src = src;
    fs.writeFileSync(path.join(project, src), Buffer.from('ID3' + '0'.repeat(40)));
    fs.writeFileSync(path.join(project, 'speech', 'unused.mp3'), 'unused');
    const save = () => fs.writeFileSync(path.join(project, 'flow.json'), JSON.stringify(flow));
    save();
    const service = require('../desktop/services/workspace-service.cjs').createWorkspaceService({
      storageRoot:path.join(dir, 'storage'), examplesRoot:path.join(dir, 'examples')
    });
    const file = path.join(dir, 'lesson.zip');
    const write = () => service.exportPortableProject(service.getCurrentWorkspace().id, 'addition', file, {website:true});
    assert.throws(write, /sample.png/);
    assert.ok(!fs.existsSync(file));
    fs.writeFileSync(path.join(project, 'img', 'sample.png'), Buffer.from('89504e470d0a1a0a0000000d494844520000000100000001', 'hex'));
    assert.deepEqual(write().languages, ['en', 'he', 'es']);
    const files = exportedFiles(file);
    assert.deepEqual([...files.keys()].sort(), ['embed.html', 'index.html', 'links.json', 'img/sample.png', src].map(f=>'addition/'+f).sort());
    assert.ok(!files.get('addition/index.html').includes('private-editor-note'));
    assert.equal(JSON.parse(files.get('addition/links.json')).languages.he, 'index.html?lang=he');
    flow.slides[0].background.src = 'https://example.invalid/media.png';
    save();
    assert.throws(write, /external media/);
  });
  test('library button exports a working local preview and language-specific web embed', t => {
    const env = {...process.env, MOVEMENT_WEBSITE_TEST:temp(t)};
    delete env.ELECTRON_RUN_AS_NODE;
    const result = require('node:child_process').spawnSync(require('electron'),[__filename],{
      env, windowsHide:true, encoding:'utf8', timeout:50000
    });
    assert.equal(result.status, 0, result.stdout + result.stderr + (result.error || ''));
    assert.match(result.stdout, /WEBSITE_OK/);
  });
} else {
  const {app, BrowserWindow, session, dialog} = require('electron');
  const dir = process.env.MOVEMENT_WEBSITE_TEST;
  assert.ok(path.isAbsolute(dir) && !fs.readdirSync(dir).length);
  for (const name of ['userData','documents','downloads']) {
    fs.mkdirSync(path.join(dir,name));
    app.setPath(name,path.join(dir,name));
  }
  app.disableHardwareAcceleration();
  app.getAppPath = () => root;
  Object.defineProperty(app,'isPackaged',{value:true});
  const storage = require('../desktop/services/storage-location-service.cjs');
  storage.resolvePortableStorageRoot = storage.resolvePackagedStorageRoot = () => path.join(dir,'storage');
  const project = path.join(dir,'storage','tester','addition');
  fs.mkdirSync(project,{recursive:true});
  fs.writeFileSync(path.join(project,'flow.json'), JSON.stringify(lesson()));
  function saveExample(id, flow) {
    const folder = path.join(path.dirname(project), id);
    fs.mkdirSync(folder,{recursive:true});
    fs.writeFileSync(path.join(folder,'flow.json'), JSON.stringify(flow));
  }
  const single = lesson(), bilingual = lesson(), incomplete = lesson(), changed = lesson();
  for (const slide of single.slides) delete slide.languageVersions;
  for (const slide of bilingual.slides) slide.languageVersions.tracks.pop();
  incomplete.slides[1].languageVersions.tracks = [];
  changed.slides[0].text += '!';
  saveExample('single', single);
  saveExample('bilingual', bilingual);
  saveExample('incomplete', incomplete);
  saveExample('changed', changed);
  saveExample('empty', {schemaVersion:2,slides:[]});
  const archive = path.join(dir,'demo.zip');
  let reviews = 0;
  dialog.showMessageBox = async (_,opts) => {
    assert.match(opts.detail, /English .*Hebrew .*Spanish/);
    return {response: ++reviews === 1 ? 1 : 0};
  };
  dialog.showSaveDialog = async (_,opts) => {
    assert.equal(reviews, 2);
    assert.equal(path.basename(opts.defaultPath),'addition-website.zip');
    return {canceled:false,filePath:archive};
  };
  dialog.showErrorBox = (title,message) => {console.error(title,message);app.exit(1);};
  app.on('browser-window-created', (_,w) => {w.show = () => {}; w.webContents.setBackgroundThrottling(false);});
  const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
  async function until(fn, label) {
    for (let i=0;i<150;i++) { if (await fn()) return; await delay(50); }
    throw Error('Timeout waiting for ' + label);
  }
  require('../desktop/main.cjs');
  app.whenReady().then(async () => {
    const external = [];
    session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(d,cb)=>{
      const cancel = new URL(d.url).hostname !== '127.0.0.1';
      if (cancel) external.push(d.url);
      cb({cancel});
    });
    let lib;
    await until(()=>lib=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const ui = s => lib.webContents.executeJavaScript(s, true);
    const button = "document.querySelector('[data-project-id=addition] [data-project-action=website]')";
    await until(()=>ui('!!'+button),'export button');
    const hasAction = (id, action) => ui("!!document.querySelector('[data-project-id="+id+"] [data-project-action="+action+"]')");
    for (const id of ['single','empty','incomplete','changed']) {
      assert.ok(await hasAction(id,'export'),id);
      assert.equal(await hasAction(id,'website'),false,id);
    }
    assert.ok(await hasAction('bilingual','website'));
    saveExample('single',bilingual);
    saveExample('bilingual',single);
    lib.webContents.send('library:refresh');
    await until(()=>hasAction('single','website'),'second language published');
    assert.equal(await hasAction('bilingual','website'),false);
    await ui(button+'.click()');
    await until(()=>reviews === 1 && ui('!'+button+'.disabled'),'cancel preview');
    assert.ok(!fs.existsSync(archive));
    await ui(button+'.click()');
    await until(()=>ui("document.querySelector('#website-export-dialog').open"),'success dialog');
    assert.match(await ui("document.querySelector('#website-export-summary').textContent"),/en, he, es/);
    const files = exportedFiles(archive);
    for (const name of ['embed.html','index.html']) fs.writeFileSync(path.join(dir,name),files.get('addition/'+name));
    const win = new BrowserWindow({show:false,width:1270,height:990,webPreferences:{backgroundThrottling:false,sandbox:true}});
    const js = s => win.webContents.executeJavaScript(s,true);
    const choose = code => js("document.querySelector('#language').value='"+code+"';document.querySelector('#language').dispatchEvent(new Event('change'))");
    await win.loadFile(path.join(dir,'embed.html'));
    await choose('he');
    assert.equal(await js("document.querySelector('#link').value"),'/lessons/addition/index.html?lang=he');
    await win.loadFile(path.join(dir,'index.html'),{query:{lang:'es'}});
    await js('window.timelinePlayer.ready.then(()=>true)');
    assert.equal(await js("document.querySelectorAll('#intro-language,#player-language').length"),0);
    assert.equal(await js("document.querySelector('#captionText').textContent"),'Cuenta los dos grupos juntos.');
    const server = require('node:http').createServer((req,res)=>{
      const file = files.get(req.url.split('?')[0].replace(/^\/lessons\//,''));
      res.writeHead(file ? 200 : 404, {'Content-Type':'text/html; charset=utf-8'});
      res.end(file);
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const base = 'http://127.0.0.1:'+server.address().port+'/lessons/addition/';
    await win.loadURL(base+'embed.html');
    await choose('he');
    const frame = "document.querySelector('#preview').contentDocument";
    await until(()=>js(frame+"?.querySelector('#captionText')?.lang==='he'"),'iframe language');
    await js("document.querySelector('#preview').contentWindow.timelinePlayer.ready.then(()=>true)");
    assert.equal(await js(frame+".querySelectorAll('#intro-language,#player-language').length"),0);
    assert.equal(await js("Array.from("+frame+".querySelectorAll('button')).some(b=>b.textContent==='Copy language link')"),false);
    assert.equal(await js(frame+".querySelector('#captionText').textContent"),'ספרו את שתי הקבוצות יחד.');
    assert.ok(await js(frame+".body.innerText.includes('כמה נקודות יש כאן?')"));
    assert.equal(await js("document.querySelector('#link').value"),base+'index.html?lang=he');
    await js("Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>window.copied=v}});document.querySelector('#copy-embed').click()");
    assert.ok((await js('window.copied')).includes('src="'+base+'index.html?lang=he"'));
    await js("const baseInput=document.querySelector('#base');baseInput.value='/lessons/addition/';baseInput.dispatchEvent(new Event('input'))");
    await js("document.querySelector('#copy-link').click()");
    assert.equal(await js('window.copied'),'/lessons/addition/index.html?lang=he');
    for (const width of [1270,375]) {
      win.setContentSize(width,990);
      await delay(300);
      assert.ok(await js("document.body.scrollWidth<=innerWidth && "+frame+".body.scrollWidth<=document.querySelector('#preview').clientWidth"));
      if (process.env.MOVEMENT_WEBSITE_SHOTS) {
        const shot = await win.webContents.capturePage();
        fs.writeFileSync(path.join(process.env.MOVEMENT_WEBSITE_SHOTS,'website-'+width+'.png'),shot.resize({width:Math.min(width,1020)}).toPNG());
      }
    }
    await js(frame+".querySelector('#nextBtn').click()");
    await until(()=>js(frame+".body.innerText.includes('חמש נקודות בסך הכול!')"),'next translated slide');
    await js("baseInput.value='javascript:bad()';baseInput.dispatchEvent(new Event('input'))");
    assert.ok(await js("document.querySelector('#copy-embed').disabled"));
    assert.deepEqual(external,[]);
    server.close();
    console.log('WEBSITE_OK');
    app.exit(0);
  }).catch(e=>{console.error(e.stack);app.exit(1);});
}
