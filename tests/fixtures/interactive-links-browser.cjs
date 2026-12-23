const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { app, BrowserWindow, session, shell, dialog } = require('electron');
const root = path.resolve(__dirname, '../..'), fixture = path.join(root, 'tmp/interactive-links', 'session-' + Date.now());
fs.mkdirSync(fixture, { recursive: true }); fs.writeFileSync(path.join(root, 'tmp/interactive-links/current.txt'), fixture);
for (const p of ['userData', 'documents', 'downloads']) { const dir = path.join(fixture, p); fs.mkdirSync(dir); app.setPath(p, dir); }
app.disableHardwareAcceleration(); app.getAppPath = () => root; app.getVersion = () => require(path.join(root, 'package.json')).version;
Object.defineProperty(app, 'isPackaged', { value: true });
const storage = require(path.join(root, 'desktop/services/storage-location-service.cjs'));
const storageRoot = path.join(fixture, 'workspaces'); storage.resolvePortableStorageRoot = storage.resolvePackagedStorageRoot = () => storageRoot;
const opened = [], network = [], errors = [], report = { version: app.getVersion(), scenarios: [] };
shell.openExternal = async url => { opened.push(url); };
dialog.showErrorBox = (title, message) => errors.push(title + ': ' + message);
app.on('web-contents-created', (_, c) => { c.setBackgroundThrottling(false); c.on('console-message', e => { if (e.level === 'error') errors.push(e.message); }); });
app.whenReady().then(() => session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => { network.push(d.url); cb({ cancel: true }); }));
const js = (w, s) => w.webContents.executeJavaScript(s, true), delay = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, label) { for (let n = 0; n < 300; n++) { try { if (await fn()) return; } catch {} await delay(30); } throw Error('Timeout ' + label + ': ' + errors.join('\n')); }
const capture = `(()=>{window.__frames=new Map();const raf=requestAnimationFrame.bind(window),cancel=cancelAnimationFrame.bind(window);window.requestAnimationFrame=fn=>{let id=raf(t=>{__frames.delete(id);fn(t)});__frames.set(id,fn.name);return id};window.cancelAnimationFrame=id=>{__frames.delete(id);cancel(id)};window.__opened=[];const open=window.open.bind(window);window.open=(...args)=>{__opened.push(args);return open(...args)};})()`;
require(path.join(root, 'desktop/main.cjs'));
app.whenReady().then(async () => {
  setTimeout(() => { console.error('Interactive link browser test timed out'); app.exit(2); }, 120000);
  let lib; await until(() => (lib = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html'))), 'library');
  const ws = await js(lib, "movementDesktop.createWorkspace('Interactive Links Test')");
  const dir = path.join(storageRoot, 'Interactive Links Test', 'links');
  for (const folder of ['img', 'speech']) fs.mkdirSync(path.join(dir, folder), { recursive: true });
  const images = await js(lib, `['background','square','padded','hollow','red'].map(name=>{const c=document.createElement('canvas');c.width=name==='background'?640:100;c.height=name==='background'?360:100;const x=c.getContext('2d');x.fillStyle=name==='background'?'black':name==='red'?'red':'#00ff00';if(name==='padded')x.fillRect(20,20,60,60);else{x.fillRect(0,0,c.width,c.height);if(name==='hollow')x.clearRect(25,25,50,50)}return c.toDataURL();})`);
  ['background', 'square', 'padded', 'hollow', 'red'].forEach((name, i) => fs.writeFileSync(path.join(dir, 'img', name + '.png'), Buffer.from(images[i].split(',')[1], 'base64')));
  const pcm = Buffer.alloc(8000 * 6 * 2), wav = Buffer.alloc(44 + pcm.length); wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(pcm.length, 40); pcm.copy(wav, 44); fs.writeFileSync(path.join(dir, 'speech', 'tone.wav'), wav);
  const initial = { schemaVersion: 2, title: 'Links Test', defaultBeatSeconds: 3, slides: ['Home', 'Target', 'Other'].map(text => ({ text, seconds: 3, background: { src: 'background.png' }, foregroundLayers: [{ name: 'Image', src: 'padded.png', effect: { name: 'Transform', engine: 'transform', config: { imgSrc: 'img/padded.png', x: 35, y: 50, width: 30, height: 50, rotation: 15, opacity: 1 } } }], audioLayers: [] })) };
  initial.slides[0].textLinks = [{ label: 'Existing link', link: null }];
  fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(initial));
  let editor;
  async function openEditor() { await js(lib, `movementDesktop.openProjectEditor(${JSON.stringify(ws.id)},'links')`); await until(() => (editor = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/studio/editor/json-maker.html'))), 'editor'); await until(() => js(editor, "typeof activeProjectRevision!=='undefined'&&!!activeProjectRevision"), 'editor loaded'); editor.setSize(1400, 950); lib.hide(); }
  await openEditor();
  assert.equal(await js(editor, "document.getElementById('addTextLinkBtn')"), null);
  assert.equal(await js(editor, "document.querySelector('#foregroundLayersList .interactive-link-fields').hidden"), true);
  await js(editor, "document.querySelector('#foregroundLayersList .interactive-link-header button').click()");
  // Exercise real settings controls, then reorder, duplicate, save, close and reopen.
  const configured = await js(editor, `(()=>{document.getElementById('legacyTextLinksDetails').open=true;let row=document.querySelector('#textLinksList>div');let label=row.querySelector('input');label.value='<b>Go to Other</b>';label.dispatchEvent(new Event('input',{bubbles:true}));let type=row.querySelector('select');type.value='slide';type.dispatchEvent(new Event('change',{bubbles:true}));let target=row.querySelectorAll('select')[1];target.value=state.slides[2].id;target.dispatchEvent(new Event('change',{bubbles:true}));const imagePanel=document.querySelector('#foregroundLayersList .interactive-link-settings');type=imagePanel.querySelector('select');type.value='url';type.dispatchEvent(new Event('change',{bubbles:true}));const url=imagePanel.querySelector('input');url.value='http://example.invalid/image';url.dispatchEvent(new Event('input',{bubbles:true}));const destination=state.slides[2].id;state.slides.splice(1,0,state.slides.pop());activeSlideIndex=1;duplicateCurrentSlide();activeSlideIndex=0;renderAll();return {destination,flow:generateFinalJSON()};})()`);
  assert.equal(configured.flow.slides[1].id, configured.destination); assert.notEqual(configured.flow.slides[2].id, configured.destination);
  await js(editor, 'saveProject()'); editor.destroy(); await openEditor();
  assert.deepEqual(await js(editor, 'generateFinalJSON()'), configured.flow); assert.equal(opened.length, 0);
  assert.equal(await js(editor, "document.querySelector('#textLinksList .interactive-link-fields').hidden"), true);
  await js(editor, "document.querySelector('#textLinksList .interactive-link-header button').click()");
  assert.equal(await js(editor, "document.querySelector('#textLinksList .interactive-link-fields').hidden"), false);
  await js(editor, "document.querySelector('#textLinksList .interactive-link-header button').click()");
  assert.deepEqual(await js(editor, 'generateFinalJSON()'), configured.flow, 'opening and closing settings preserves data');
  await js(editor, "document.getElementById('textLinksList').scrollIntoView({block:'center'})");
  fs.writeFileSync(path.join(fixture, 'editor-links.png'), (await editor.webContents.capturePage()).toPNG());
  const openingCount = opened.length;
  await js(editor, "['javascript:window.linkInjection=1','data:text/html,bad','file:///C:/bad','ftp://example.invalid'].forEach(url=>window.open(url,'_blank','noopener,noreferrer'))");
  await delay(100); assert.equal(opened.length, openingCount, 'main process rejects forbidden protocols');
  await js(editor, "state.slides.splice(1,1);renderAll()");
  assert.match(await js(editor, "document.getElementById('presentationLinkWarnings').textContent"), /Check links/);
  assert.equal(await js(editor, "document.querySelector('#textLinksList .interactive-link-fields').hidden&&!document.querySelector('#textLinksList [role=status]').hidden"), true);
  report.editor = { persisted: true, stableReorder: true, duplicateUnique: true, deletedWarning: true };
  const link = { type: 'slide', slideId: 'target' }, url = { type: 'url', url: 'https://example.invalid/visit' };
  const image = (src = 'padded.png', action = link, effect = null, name = 'Image') => ({ name, src, effect, link: action });
  const transform = { engine: 'transform', config: { imgSrc: 'img/padded.png', x: 35, y: 50, width: 30, height: 50, rotation: 15, opacity: 1 } };
  const animation = { engine: 'frame-animation', config: { imgSrc: 'img/background.png', frames: ['img/red.png', 'img/square.png'], travelDuration: 1, loops: 0 } };
  const base = () => ({ schemaVersion: 2, title: 'Link Runtime', slides: [
    { id: 'home', text: 'Home plain text', seconds: .2, background: { src: 'background.png' }, foregroundLayers: [], audioLayers: [] },
    { id: 'target', text: 'Destination', seconds: 3, background: { src: 'background.png' }, foregroundLayers: [], audioLayers: [] },
    { id: 'other', text: 'Other destination', seconds: 3, background: { src: 'background.png' }, foregroundLayers: [], audioLayers: [] }
  ] });
  let win, context, portableWindow;
  const evalPlayer = code => js(win, `${context}.eval(${JSON.stringify(code)})`);
  async function closePlayer(mode) { if (mode === 'desktop') await js(editor, 'closePlaybackModal()'); else portableWindow.destroy(); }
  async function openPlayer(flow, mode, auto = false) {
    if (mode === 'desktop') {
      win = editor; context = "document.getElementById('playback-iframe').contentWindow";
      await js(editor, `loadFromObject(${JSON.stringify(flow)})`);
      await js(editor, `new Promise(resolve=>{const frame=document.getElementById('playback-iframe');frame.addEventListener('load',()=>frame.contentWindow.eval(${JSON.stringify(capture)}),{once:true});function ready(e){if(e.source===frame.contentWindow&&e.data?.type==='movement-editor-preview-ready'){window.removeEventListener('message',ready);resolve()}}window.addEventListener('message',ready);openPlaybackModal({startSlide:0,autoPlay:0});})`);
    } else {
      const { buildPortablePlayerHtml } = require(path.join(root, 'desktop/services/portable-project-service.cjs'));
      const html = buildPortablePlayerHtml(root, flow).replace('<script>', '<script>' + capture + '</script><script>')
        .replace('wireControls();', 'wireControls();window.__linksTestReady=true;');
      const file = path.join(dir, 'player-test.html'); fs.writeFileSync(file, html);
      portableWindow = new BrowserWindow({ show: false, width: 1400, height: 950, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false } });
      portableWindow.webContents.setWindowOpenHandler(({ url }) => { opened.push(url); return { action: 'deny' }; });
      win = portableWindow; context = 'window'; await win.loadFile(file);
      await until(() => evalPlayer("window.__linksTestReady===true"), 'portable ready');
    }
    if (auto) { await evalPlayer("document.getElementById('playPauseBtn').click()"); await until(() => evalPlayer("document.getElementById('playPauseBtn').textContent==='Pause'&&([...document.querySelectorAll('.movement-text-links button')].some(b=>!b.disabled)||[...document.querySelectorAll('.movement-image-link')].some(b=>!b.disabled)||document.querySelector('audio').currentTime>0)"), 'autoplay'); }
    await delay(350);
  }
  async function textClick() { await evalPlayer("document.querySelector('.movement-text-links button').click();document.querySelector('.movement-text-links button')?.click()"); }
  async function expectSlide(n) { await until(() => evalPlayer(`document.getElementById('posLabel').textContent==='${n}'`), 'slide ' + n); }
  async function imageClick(name) {
    await evalPlayer(`(()=>{const b=[...document.querySelectorAll('.movement-image-link')].find(b=>b.getAttribute('aria-label')===${JSON.stringify(name)}&&!b.hidden);if(!b)throw Error('No active image button');const r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;document.elementFromPoint(x,y).dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:x,clientY:y}));})()`);
  }
  await openPlayer(configured.flow, 'desktop'); await textClick(); await expectSlide(2); await closePlayer('desktop');
  report.scenarios.push('desktop: saved/reopened reordered target resolves by ID');
  for (const mode of ['desktop', 'portable']) {
    let flow = base(); flow.slides[0].background.effect = animation; flow.slides[0].audioLayers = [{ src: 'speech/tone.wav' }];
    flow.slides[0].textLinks = [{ label: '<img src=x onerror=alert(1)> Go', link }];
    await openPlayer(flow, mode, true); assert.equal(await evalPlayer("document.querySelectorAll('.movement-text-links img').length"), 0);
    await textClick(); await expectSlide(2); await delay(400);
    assert.equal(await evalPlayer("document.getElementById('speech').hasAttribute('src')"), false);
    assert.equal(await evalPlayer("[...__frames.values()].filter(n=>n==='loop').length"), 0, 'outgoing effect cleaned');
    report.scenarios.push(mode + ': text internal, repeated clicks, audio/effect cleanup'); await closePlayer(mode);
    flow = base(); flow.slides[0].foregroundLayers = [image('padded.png', link, transform)];
    await openPlayer(flow, mode);
    await evalPlayer(`(()=>{const visual=document.getElementById('visual'),r=visual.getBoundingClientRect();document.elementFromPoint(r.left+5,r.top+5).dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+5,clientY:r.top+5}));})()`);
    await expectSlide(1); await evalPlayer('window.scrollTo(0,70)'); await imageClick('Image'); await expectSlide(2);
    report.scenarios.push(mode + ': Transform image internal'); await closePlayer(mode);
    flow = base(); flow.slides[0].foregroundLayers = [image('square.png', url)]; flow.slides[0].background.effect = animation; flow.slides[0].audioLayers = [{ src: 'speech/tone.wav' }];
    const before = opened.length; await openPlayer(flow, mode, true); await imageClick('Image');
    await until(() => opened.length > before, 'external opened'); assert.equal(opened.at(-1), url.url);
    assert.deepEqual(await evalPlayer('__opened.at(-1)'), [url.url, '_blank', 'noopener,noreferrer']);
    await evalPlayer("window.dispatchEvent(new Event('focus'))"); await delay(400);
    assert.equal(await evalPlayer("document.getElementById('playPauseBtn').textContent"), 'Resume');
    assert.equal(await evalPlayer("[...__frames.values()].filter(n=>n==='loop').length"), 0);
    assert.equal(await evalPlayer("document.getElementById('speech').paused"), true);
    await evalPlayer("document.getElementById('playPauseBtn').click()"); await until(() => evalPlayer("document.getElementById('speech').currentTime>0"), 'resume audio');
    report.scenarios.push(mode + ': plain image external, pause, focus return, resume'); await closePlayer(mode);
    flow = base(); flow.slides[0].seconds = 1; flow.slides[0].textLinks = [{ label: 'Website', link: { type: 'url', url: 'http://example.invalid/test' } }];
    await openPlayer(flow, mode, true); await textClick(); await delay(1100); await expectSlide(1);
    assert.equal(await evalPlayer("document.getElementById('playPauseBtn').textContent"), 'Resume');
    report.scenarios.push(mode + ': text HTTP external stops slide timer'); await closePlayer(mode);
    flow = base(); flow.slides[0].foregroundLayers = [image('square.png', link, null, 'Bottom'), image('hollow.png', { type: 'slide', slideId: 'other' }, null, 'Top')];
    await openPlayer(flow, mode); await imageClick('Top'); await expectSlide(2); // transparent center passes through to Bottom
    report.scenarios.push(mode + ': transparent overlap passes to lower link'); await closePlayer(mode);
    flow.slides[0].foregroundLayers[1].src = 'square.png';
    await openPlayer(flow, mode); assert.equal(await evalPlayer("[...document.querySelectorAll('.movement-image-link')].find(b=>b.getAttribute('aria-label')==='Bottom').hidden"), true);
    await imageClick('Top'); await expectSlide(3); report.scenarios.push(mode + ': opaque overlap blocks lower link'); await closePlayer(mode);
    flow = base(); flow.slides[0].foregroundLayers = [image('padded.png', link, { ...transform, config: { ...transform.config, opacity: 0 } })];
    await openPlayer(flow, mode); assert.equal(await evalPlayer("document.querySelector('.movement-image-link').hidden"), true); report.scenarios.push(mode + ': invisible image not focusable'); await closePlayer(mode);
    flow = base(); flow.slides[0].textLinks = ['javascript:alert(1)', 'data:text/html,bad', 'file:///C:/bad', 'ftp://example.invalid'].map(value => ({ label: value, link: { type: 'url', url: value } }));
    await openPlayer(flow, mode); assert.equal(await evalPlayer("document.querySelectorAll('.movement-text-links button').length"), 0); report.scenarios.push(mode + ': unsafe URLs inactive'); await closePlayer(mode);
    flow = base(); flow.slides[0].textLinks = [{ label: 'Missing', link: { type: 'slide', slideId: 'deleted' } }];
    await openPlayer(flow, mode); assert.equal(await evalPlayer("document.querySelector('.movement-text-links button').disabled"), true); report.scenarios.push(mode + ': deleted target inert'); await closePlayer(mode);
    flow = base(); flow.slides[0].foregroundLayers = [image('square.png', link), image('square.png', link, { engine: 'zoom', config: { imgSrc: 'img/square.png', startDelay: 1 } })];
    await openPlayer(flow, mode); assert.equal(await evalPlayer("[...document.querySelectorAll('.movement-image-link')].filter(b=>!b.hidden&&!b.disabled).length"), 0); report.scenarios.push(mode + ': unsupported delayed effect and obscured lower link disabled'); await closePlayer(mode);
    for (const kind of ['text', 'image']) {
      flow = base();
      if (kind === 'text') flow.slides[0].textLinks = [{ label: 'Keyboard link', link }];
      else flow.slides[0].foregroundLayers = [image('square.png', link)];
      await openPlayer(flow, mode);
      await evalPlayer(`document.querySelector(${JSON.stringify(kind === 'text' ? '.movement-text-links button' : '.movement-image-link')}).focus()`);
      if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3');
      await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await evalPlayer(`document.querySelector(${JSON.stringify(kind === 'text' ? '.movement-text-links button' : '.movement-image-link')}).focus()`);
      assert.ok(parseFloat(await evalPlayer("getComputedStyle(document.activeElement).outlineWidth")) >= 2.5, 'visible keyboard focus ring');
      await evalPlayer("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
      fs.writeFileSync(path.join(fixture, mode + '-' + kind + '-focus.json'), JSON.stringify(await evalPlayer("(()=>{const b=document.activeElement,s=getComputedStyle(b);return {tag:b.tagName,cls:b.className,rect:b.getBoundingClientRect().toJSON(),outline:s.outline,offset:s.outlineOffset,visible:b.matches(':focus-visible'),parent:b.parentElement.getBoundingClientRect().toJSON()}})()"), null, 2));
      fs.writeFileSync(path.join(fixture, mode + '-' + kind + '-focus.png'), (await win.webContents.capturePage()).toPNG());
      const key = kind === 'text' ? 'Enter' : ' ', code = kind === 'text' ? 'Enter' : 'Space', virtual = kind === 'text' ? 13 : 32;
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: virtual, text: kind === 'text' ? '\r' : ' ' });
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: virtual });
      await expectSlide(2); report.scenarios.push(mode + ': ' + kind + ' keyboard activation'); await closePlayer(mode);
    }
    flow = base(); await openPlayer(flow, mode); assert.equal(await evalPlayer("document.querySelectorAll('.movement-text-links,.movement-image-link').length"), 0); await evalPlayer("document.getElementById('playPauseBtn').click()"); await expectSlide(2); report.scenarios.push(mode + ': legacy playback without links'); await closePlayer(mode);
    console.log('LINKS_MODE_OK ' + mode);
  }
  const expectedSecurityMessages = errors.filter(message => message === 'Not allowed to load local resource: file:///C:/bad');
  const unexpectedErrors = errors.filter(message => !expectedSecurityMessages.includes(message));
  assert.deepEqual(network, []); assert.deepEqual(unexpectedErrors, []);
  report.errors = unexpectedErrors; report.expectedSecurityMessages = expectedSecurityMessages; report.network = network; report.opened = opened;
  fs.writeFileSync(path.join(fixture, 'report.json'), JSON.stringify(report, null, 2)); console.log('INTERACTIVE_LINKS_OK ' + fixture); app.exit(0);
}).catch(error => { console.error(error.stack); fs.writeFileSync(path.join(fixture, 'failure.json'), JSON.stringify({ error: error.stack, report, errors, opened, network }, null, 2)); app.exit(1); });
