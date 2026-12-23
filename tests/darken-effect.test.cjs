const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');

const applicationRoot = path.resolve(__dirname, '..');
const enginePath = path.join(applicationRoot, 'effects', 'darken-engine.js');

function createContextRecorder() {
  return {
    clearCount: 0,
    drawCount: 0,
    drawnSources: [],
    fillCount: 0,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    filter: 'none',
    fillStyle: '',
    imageSmoothingEnabled: true,
    save() {},
    restore() {},
    setTransform() {},
    clearRect() { this.clearCount += 1; },
    drawImage(source) { this.drawCount += 1; this.drawnSources.push(source); },
    fillRect() { this.fillCount += 1; },
    beginPath() {},
    arc() {}, rotate() {}, translate() {}, transform() {}, rect() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {},
    createRadialGradient() { return { addColorStop() {} }; },
    fill() { this.fillCount += 1; },
    createLinearGradient() { return { addColorStop() {} }; },
  };
}

function loadEngineHarness({ hidden = false, reducedMotion = false } = {}) {
  const images = [];
  const animationFrames = new Map();
  const timers = new Map();
  const listeners = new Map();
  const cachedSurfaces = [];
  let nextFrameId = 1;
  let nextTimerId = 1;
  let currentTime = 0;

  class FakeImage {
    constructor() {
      this.onload = null;
      this.onerror = null;
      this.naturalWidth = 0;
      this.naturalHeight = 0;
      this.width = 0;
      this.height = 0;
      images.push(this);
    }

    set src(value) { this._src = value; }
    get src() { return this._src; }
  }

  const document = {
    hidden,
    addEventListener(type, listener) { listeners.set(type, listener); },
    removeEventListener(type, listener) {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
    createElement(tag) {
      assert.equal(tag, 'canvas');
      const context = createContextRecorder();
      const surface = {
        width: 0,
        height: 0,
        context,
        getContext() { return context; }
      };
      cachedSurfaces.push(surface);
      return surface;
    }
  };

  const source = loadEffectEngineSource(enginePath)
    + '\n;globalThis.__spot = {switchLevel,lightCamera,spotlightPhase,spotlightSize,lightTrack,lightPose,spotlightSettings,spotlightLight,editDarken,LIGHT_PRESETS,mount};';
  const sandbox = {
    Date,
    Float32Array,
    Image: FakeImage,
    Math,
    Number,
    Object,
    Uint8ClampedArray,
    document,
    matchMedia: () => ({ matches: reducedMotion }),
    performance: { now: () => currentTime },
    requestAnimationFrame(callback) {
      const id = nextFrameId++;
      animationFrames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) { animationFrames.delete(id); },
    setTimeout(callback, delay) {
      const id = nextTimerId++;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { filename: enginePath });

  return {
    api: sandbox.__spot,
    images,
    animationFrames,
    timers,
    listeners,
    cachedSurfaces,
    document,
    setNow(value) { currentTime = value; },
    loadImage(index, width, height) {
      const image = images[index];
      image.naturalWidth = width;
      image.naturalHeight = height;
      image.width = width;
      image.height = height;
      assert.equal(typeof image.onload, 'function');
      image.onload.call(image);
    },
    fireTimer() {
      const entry = timers.entries().next().value;
      assert.ok(entry, 'expected one pending timer');
      timers.delete(entry[0]);
      entry[1].callback();
    },
    fireFrame(timestamp) {
      const entry = animationFrames.entries().next().value;
      assert.ok(entry, 'expected one pending animation frame');
      animationFrames.delete(entry[0]);
      entry[1](timestamp);
    }
  };
}

test('Unedited Darken playback retains the original dimensions and millisecond timing', () => {
  const h=loadEngineHarness(),canvas={},ctx=createContextRecorder();
  const stop=h.api.mount(canvas,ctx,{imgSrc:'img/old.png',startTime:400,duration:2000,vignette:0,
    darknessStart:0,darknessEnd:1});
  h.loadImage(0,1600,900);
  assert.deepEqual(canvas,{width:1600,height:900});
  h.fireFrame(100);h.fireFrame(400);assert.equal(ctx.fillCount,0);
  h.fireFrame(1500);assert.equal(ctx.fillStyle,'rgba(0, 0, 0, 0.5)');
  stop();assert.equal(h.animationFrames.size,0);
});
test('Darken keeps camera and timing when explicitly converted in the editor', () => {
  const {editDarken}=loadEngineHarness().api;
  const c=editDarken({darknessStart:.1,darknessEnd:.6,startTime:300,duration:2000,yoyo:true,zoomEnd:1.3,driftY:3,vignette:.4});
  assert.equal(c.startDelay,.3);assert.equal(c.duration,2);assert.equal(c.mode,'return');
  assert.equal(c.darkStart,10);assert.equal(c.darkEnd,60);assert.equal(c.lights.length,0);
  assert.equal(c.zoomEnd,1.3);assert.equal(c.driftY,3);assert.equal(c.vignette,40);
  assert.deepEqual(editDarken(c),c);
});
test('Spotlights use arc length in image pixels and independent radius and brightness', () => {
  const {lightPose,lightTrack,spotlightLight,spotlightPhase,spotlightSettings}=loadEngineHarness().api;
  const light=spotlightLight({start:[0,0,10,20],end:[1,1,30,80],path:[0,0,1,0,1,1]});
  const pose=lightPose(light,lightTrack(light,200,100),.5,0,0,{});
  assert.deepEqual(pose,{x:.75,y:0,radius:.2,alpha:.5});
  const c=spotlightSettings({duration:4,startDelay:2});
  assert.equal(spotlightPhase(c,1),0);assert.equal(spotlightPhase(c,4),.5);
  assert.equal(spotlightPhase(c,9),1);c.keepFinal=false;assert.equal(spotlightPhase(c,9),0);
  c.mode='return';assert.equal(spotlightPhase(c,4),1);
  c.reverse=true;assert.equal(spotlightPhase(c,4),0);assert.equal(spotlightPhase(c,6),1);
  c.mode='continuous';c.period=2;assert.equal(spotlightPhase(c,13),0);
});
test('Guided stops have equal dwell time on uneven segments in both directions',()=>{
  const {spotlightLight,lightPose,lightTrack,spotlightPhase,spotlightSettings}=loadEngineHarness().api;
  const l=spotlightLight({start:[0,0],end:[1,1],guided:true,path:[0,0,.1,.1,1,1],pause:60});
  const dist=lightTrack(l,1600,900);
  const c=spotlightSettings({duration:10});
  const at=t=>lightPose(l,dist,spotlightPhase(c,t,true),t,0,{}).x;
  assert.equal(at(1),0);assert.equal(at(4.1),.1);assert.equal(at(5.9),.1);assert.equal(at(9),1);
  assert.ok(Math.abs(at(3)-.05)<1e-8);
  c.reverse=true;assert.equal(at(1),1);assert.equal(at(5),.1);assert.equal(at(9),0);
  c.mode='continuous';c.period=10;assert.equal(at(2.5),.1);assert.equal(at(7.5),.1);
});
test('Light switches are independent and use elapsed seconds even on repeated motion',()=>{
  const {spotlightLight,switchLevel}=loadEngineHarness().api;
  const l=spotlightLight({onAt:1,offAt:2});
  assert.equal(switchLevel(l,.9),0);assert.equal(switchLevel(l,1.5),1);assert.equal(switchLevel(l,2),0);
  assert.ok(Math.abs(switchLevel(l,1.225)-.5)<1e-6);
  l.switchStyle='flicker';assert.ok(switchLevel(l,1.01)<switchLevel(l,1.09));
  l.switchStyle='instant';assert.equal(switchLevel(l,1),1);assert.equal(switchLevel(l,1.99),1);
  assert.equal(switchLevel(spotlightLight(),999),1);
});
test('Locked positions include zoom and native pixel drift. Older spotlights default to screen space',()=>{
  const {lightCamera,spotlightSettings}=loadEngineHarness().api;
  const c=spotlightSettings({spotlightVersion:1,lights:[{start:[.2,.3,20,100],end:[.4,.5,20,100]}],
    zoomEnd:2,driftX:50,driftY:-20});
  const cam=lightCamera(c,1,1000,400);
  assert.equal(cam.x,-.6);assert.equal(cam.y,-.4);assert.equal(cam.z,2);
  const light=c.lights[0];assert.equal(light.lock,false);assert.equal(light.guided,false);
  assert.equal(light.colorStrength,0);assert.equal(light.onAt+light.offAt,0);
});
test('All presets and oversized input stay within the canvas budget and release resources', () => {
  const h=loadEngineHarness();
  const {spotlightSettings,mount,LIGHT_PRESETS}=h.api;
  const oversized=spotlightSettings({preset:'constructor',blur:99,
    lights:Array(100).fill({path:Array(700).fill(.2)}),strokes:Array(100).fill({points:Array(700).fill(.5)})});
  assert.equal(oversized.preset,'spotlight');assert.equal(oversized.blur,20);
  assert.equal(oversized.lights.length,6);assert.equal(oversized.lights[0].path.length,256);
  assert.equal(oversized.strokes.length,48);assert.equal(oversized.strokes[0].points.length,500);
  assert.equal(Object.keys(LIGHT_PRESETS).length,14);
  for(const preset of [...Object.keys(LIGHT_PRESETS),null]){
    const config=preset?spotlightSettings({preset}):oversized;
    const stop=mount({},createContextRecorder(),{...config,imgSrc:'img/scene.png'});
    h.loadImage(h.images.length-1,8000,6000);
    h.fireFrame(1200);
    assert.ok(stop.getDiagnostics().pixels<=2073600);
    assert.equal(h.animationFrames.size,1);
    h.document.hidden=true;h.listeners.get('visibilitychange')();assert.equal(h.animationFrames.size,0);
    h.document.hidden=false;h.listeners.get('visibilitychange')();assert.equal(h.animationFrames.size,1);
    stop();stop();assert.equal(h.animationFrames.size+h.timers.size+h.listeners.size,0);
    assert.equal(stop.getDiagnostics().pixels,0);
  }
});
test('Reduced motion presents a still frame',()=>{
  const h=loadEngineHarness({reducedMotion:true});
  const stop=h.api.mount({},createContextRecorder(),{spotlightVersion:1});
  assert.equal(h.animationFrames.size+h.timers.size,0);stop();
});
test('Continuous playback waits for slide metadata and only uses manual duration when requested',()=>{
  for(const follow of [true,false]){
    const h=loadEngineHarness();let now=3,length=null;
    const clock={isRunning:()=>true,getTime:()=>now,getDuration:()=>length};
    const stop=h.api.mount({},createContextRecorder(),{spotlightVersion:1,mode:'continuous',keepUntilSlideEnd:follow,
        duration:2,period:4,playbackClock:clock});
    h.fireFrame(3000);assert.equal(h.animationFrames.size,follow?1:0);
    if(follow){
      length=9;now=7;h.fireFrame(7000);assert.equal(h.animationFrames.size,1);
      now=9;h.fireFrame(9000);assert.equal(h.animationFrames.size,0);
    }
    assert.equal(stop.getDiagnostics().playing,false);
    stop();assert.equal(h.listeners.size,0);
  }
});

test('Spotlight & Shadows in the Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_SPOTLIGHT_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-spotlight-' + Date.now());
    const env = { ...process.env, MOVEMENT_SPOTLIGHT_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/spotlight-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /SPOTLIGHT_BROWSER_OK/); console.log(result.stdout.trim());
});
