// Invoked by offline-player-security.test.cjs with MOVEMENT_TEST_OFFLINE_BROWSER=1.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const [player, fixture] = process.argv.slice(2);
app.setPath('userData', path.join(fixture, 'browser-profile'));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1000, height: 700,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true,
      backgroundThrottling: false } });
  const errors = [];
  const failedRequests = [];
  win.webContents.on('console-message', event => {
    if (event.level === 'error') errors.push(event.message);
  });
  win.webContents.session.webRequest.onErrorOccurred(details => failedRequests.push(details.url));
  const js = source => win.webContents.executeJavaScript(source, true);
  async function until(source) {
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      if (await js(source)) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error(`Timed out: ${source}\n${errors.join('\n')}`);
  }
  await win.loadFile(player);
  await until("document.querySelector('#maxLabel').textContent === '2' && document.querySelector('#captionText b') !== null");
  const flow = JSON.parse(fs.readFileSync(path.join(path.dirname(player), 'flow.json'), 'utf8'));
  assert.deepEqual(await js('window.PLAYER_BOOTSTRAP.flowData'), flow);
  assert.equal(await js('globalThis.exportInjection'), undefined);
  assert.equal(await js('document.scripts.length'), 2);
  assert.equal(await js("document.querySelector('#title').textContent"), flow.title);
  assert.equal(await js("document.querySelector('#opener').naturalWidth"), 1);
  // Inspect the exported frame engine on transparent poses. Overlapping
  // solid colors must mix evenly without leaking the green background.
  const pixels = await js(`(async()=>{
    const c=document.createElement('canvas'); c.width=c.height=32;
    const g=c.getContext('2d'), preloadedImages=new Map();
    for(const [name,color,x,width] of [['bg','#00ff00',0,32],['a','#ff0000',0,22],['b','#0000ff',10,22]]){
      g.clearRect(0,0,32,32); g.fillStyle=color;g.fillRect(x,0,width,32);
      const img=new Image();img.src=c.toDataURL();await img.decode();preloadedImages.set(name,img);
    }
    let time=.875;
    const stop=window.PLAYER_BOOTSTRAP.inlineEngines['frame-animation'].mount(c,g,{
      imgSrc:'bg',frames:['a','b'],preloadedImages,travelDuration:4,sequenceDuration:2,
      frameTransition:'auto',startSize:1,endSize:1,playbackClock:{getTime:()=>time}
    });
    const capture=async t=>{
      time=t;await new Promise(requestAnimationFrame);
      return [4,16,28].map(x=>Array.from(g.getImageData(x,16,1,1).data));
    };
    try { return [await capture(.875),await capture(1),await capture(.875)]; }
    finally { stop(); }
  })()`);
  const expected=[[128,128,0,255],[128,0,128,255],[0,128,128,255]];
  assert.ok(pixels[0].every((rgba,i)=>rgba.every((n,j)=>Math.abs(n-expected[i][j])<=1)),JSON.stringify(pixels));
  assert.deepEqual(pixels[1][1],[0,0,255,255]);
  assert.deepEqual(pixels[2],pixels[0]);
  await until("[...document.querySelectorAll('canvas.layer-bg')].some(c => c.width > 0 && c.getContext('2d').getImageData(0, 0, 1, 1).data[3] > 0)");
  await js("document.querySelector('#startBtn').click()");
  await until("document.querySelector('#speech').currentTime > 0 && !document.querySelector('#speech').paused");
  assert.equal(await js("document.querySelector('#playPauseBtn').textContent"), 'Pause');
  await js("document.querySelector('#playPauseBtn').click()");
  assert.equal(await js("document.querySelector('#speech').paused"), true);
  assert.equal(await js("document.querySelector('#playPauseBtn').textContent"), 'Resume');
  await js("document.querySelector('#playPauseBtn').click()");
  await until("!document.querySelector('#speech').paused");
  // Finishing the audio exercises automatic advance and the inline transition.
  await js("document.querySelector('#speech').currentTime = 29.9");
  await until("document.querySelector('#posLabel').textContent === '2' && document.querySelector('#captionText i')?.textContent === 'שקופית שנייה'");
  await until("document.querySelector('#speech').src.endsWith('/audio/music.wav') && document.querySelector('#speech').currentTime > 0");
  assert.ok(await js("[...document.querySelectorAll('img.layer-bg')].some(img => img.complete && img.naturalWidth === 1)"));
  await js("document.querySelector('#prevBtn').click()");
  await until("document.querySelector('#posLabel').textContent === '1' && document.querySelector('#captionText b') !== null");
  await js("document.querySelector('#nextBtn').click()");
  await until("document.querySelector('#posLabel').textContent === '2' && document.querySelector('#captionText i') !== null");
  assert.equal(await js('globalThis.exportInjection'), undefined);
  assert.deepEqual(errors, []);
  assert.deepEqual(failedRequests, []);
  console.log('OFFLINE_BROWSER_OK: data, script isolation, image, effect paint, audio, pause/resume, next/previous');
  win.destroy();
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
