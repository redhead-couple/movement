const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');

const applicationRoot = path.resolve(__dirname, '..');
const enginePath = path.join(applicationRoot, 'effects', 'ghost-engine.js');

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
    matrices:[],
    setTransform(...matrix) { this.matrices.push(matrix); }, scale() {},
    createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)};},
    getImageData(){throw Error('Player must not sample a local image');},
    putImageData(image){this.mask=image.data;},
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
    + '\n;globalThis.__spot = {echoRoute,sampleCutout,clearConnected,echoPhase,echoSize,echoTrack,echoPose,echoSettings,editGhost,ECHO_PRESETS,mount};';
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

test('Old Ghost stays on the original renderer. Editing carries its main settings forward',()=>{
  const h=loadEngineHarness(),canvas={},ctx=createContextRecorder();
  const original={imgSrc:'img/old.png',driftX:15,speed:2,opacity:.6,scalePulse:.04,mirror:true};
  const stop=h.api.mount(canvas,ctx,original);
  h.loadImage(0,720,540);h.fireFrame(16);
  assert.equal(ctx.drawCount,2);assert.equal(canvas.width,720);
  stop();assert.equal(h.animationFrames.size,0);
  const c=h.api.editGhost(original);
  assert.ok(c.mirror&&c.keepOriginal);assert.equal(c.start[3],60);
  assert.equal(c.pulse,4);assert.equal(c.strength,0);assert.deepEqual(h.api.editGhost(c),c);
});
test('Freehand paths use image-space distances. Reverse, size and opacity share the same phase',()=>{
  const {echoSettings,echoPhase,echoTrack,echoPose}=loadEngineHarness().api;
  const c=echoSettings({start:[0,0,20,100],end:[1,1,80,0],path:[0,0,1,0,1,1]});
  const dist=echoTrack(c.path,200,100);
  assert.deepEqual(echoPose(c,dist,echoPhase(c,.5),{}),{x:.75,y:0,scale:.5,alpha:.5});
  c.reverse=true;assert.equal(echoPhase(c,0),1);assert.equal(echoPhase(c,1),0);
  c.mode='continuous';assert.equal(echoPhase(c,1.5),.5);
});
test('Time Freeze retains passed marks and manual afterimage fades at the end',()=>{
  const h=loadEngineHarness(),ctx=createContextRecorder();
  const stop=h.api.mount({},ctx,{echoVersion:1,preset:'freeze',keepOriginal:false,duration:4,echoPreview:true});
  ctx.drawCount=0;stop.seek(2);assert.equal(ctx.drawCount,3);
  ctx.drawCount=0;stop.seek(4);assert.equal(ctx.drawCount,5);
  stop.restart({freeze:false,linger:40});ctx.drawCount=0;stop.seek(4);assert.equal(ctx.drawCount,1);
  stop();
});
test('A disposed engine ignores late images. Delay stays idle until playback starts',()=>{
  const h=loadEngineHarness(),ctx=createContextRecorder();
  const stop=h.api.mount({},ctx,{echoVersion:1,imgSrc:'img/test.png'});
  const late=h.images[0].onload;stop();late();assert.equal(h.animationFrames.size,0);assert.equal(ctx.drawCount,0);
  const cleanup=h.api.mount({},ctx,{echoVersion:1,startDelay:3,duration:1});
  assert.equal(h.timers.size,1);assert.equal(h.animationFrames.size,0);
  h.fireTimer();h.fireFrame(3200);h.fireFrame(4100);assert.equal(h.animationFrames.size,0);cleanup();
});
test('Clicked routes honor speed and timed stops in both directions, including a spring landing',()=>{
  const {echoSettings,echoRoute,echoPhase,echoPose}=loadEngineHarness().api;
  const c=echoSettings({points:[[.1,.5,2,0],[.5,.5,1,1],[.9,.5,1,0]],duration:4,easing:'linear',landing:'spring'});
  const route=echoRoute(c,900,500);
  const at=t=>echoPose(c,route,echoPhase(c,t/4,route),{}).x;
  assert.ok(Math.abs(at(.5)-.3)<1e-6);
  assert.equal(at(1.2),.5);assert.equal(at(1.9),.5);
  assert.ok(Math.abs(at(3)-.7)<1e-6);
  c.reverse=true;
  assert.equal(at(2.4),.5);assert.equal(at(2.9),.5);
  assert.ok(Math.abs(at(4)-.1)<1e-6);
  const curve=echoRoute(echoSettings({preset:'butterfly'}),1000,800);
  assert.equal(curve.legs.length,3);assert.ok(curve.line.length>8);
});
test('Direction follows travel. Older copies can shrink or grow independently',()=>{
  const h=loadEngineHarness(),ctx=createContextRecorder(),draws=[];
  ctx.drawImage=(img,x,y,w)=>draws.push({w,m:ctx.matrices.at(-1)});
  const stop=h.api.mount({},ctx,{echoVersion:1,duration:4,keepOriginal:false,echoPreview:true,
    follow:true,start:[.5,.1,40,100],end:[.5,.9,40,100],copies:2,taper:50});
  draws.length=0;stop.seek(3);
  assert.equal(draws.length,3);assert.equal(draws[0].w,draws[2].w/2);
  assert.ok(draws[2].m[1]>.99);
  stop.restart({reverse:true,taper:150});draws.length=0;stop.seek(3);
  assert.ok(draws[2].m[1]<-.99);assert.equal(draws[0].w,draws[2].w*1.5);
  stop();
});
test('Landing styles settle at the destination and trail endings leave the subject visible',()=>{
  const h=loadEngineHarness(),ctx=createContextRecorder();
  for(const landing of ['soft','spring','over','bounce']){
    const c=h.api.echoSettings({landing,easing:'linear'});
    assert.equal(h.api.echoPhase(c,1),1);
    if(landing==='over')assert.ok(h.api.echoPhase(c,.93)>1);
    if(landing==='soft')assert.ok(h.api.echoPhase(c,.6)>.6);
    if(landing==='bounce')assert.ok(h.api.echoPose(c,[],.62,{}).y<c.end[1]);
  }
  for(const trailEnd of ['keep','fade','remove']){
    const stop=h.api.mount({},ctx,{echoVersion:1,duration:4,echoPreview:true,trailEnd,keepOriginal:false,freeze:true,copies:4});
    ctx.drawCount=0;stop.seek(4);
    assert.equal(ctx.drawCount,trailEnd==='keep'?5:1);
    stop();
  }
});
test('Connected background removal protects separate matching details and existing transparency',()=>{
  const {clearConnected}=loadEngineHarness().api;
  const data=new Uint8ClampedArray(5*5*4).fill(255);
  for(const i of [7,11,13,17])data[4*i]=0;
  data[0]=238;data[3]=0;
  assert.equal(clearConnected(data,5,5,{x:.7,y:.1,tolerance:22}),19);
  assert.equal(data[4*12+3],255);assert.equal(data[3],0);assert.equal(data[4*7+3],255);
});
test('A saved background selection composites in the player without reading local pixels',()=>{
  const h=loadEngineHarness(),{sampleCutout,echoSettings,mount}=h.api;
  const data=new Uint8ClampedArray(4*3*4).fill(255);data[4]=0;
  const cutout=sampleCutout(data,4,3,{x:0,y:0,tolerance:10});
  const c=echoSettings({cutout});
  assert.equal(c.cutout.count,11);
  const stop=mount({},createContextRecorder(),{...c,imgSrc:'img/item.png'});
  h.loadImage(0,4,3);
  const mask=h.cachedSurfaces.find(s=>s.context.mask).context.mask;
  assert.equal(mask[3],0);assert.equal(mask[7],255);stop();
  assert.equal(echoSettings({cutout:{...cutout,bits:['x']}}).cutout,null);
});
test('Return trips and timed loops can remove or fade echoes independently of the subject',()=>{
  for(const mode of ['return','continuous'])for(const trailEnd of ['keep','remove','fade']){
    const h=loadEngineHarness(),ctx=createContextRecorder();
    const stop=h.api.mount({},ctx,{mode,echoVersion:1,duration:5,echoPreview:true,trailEnd,keepUntilSlideEnd:false,keepOriginal:false});
    ctx.drawCount=0;stop.seek(5);
    assert.equal(ctx.drawCount,trailEnd==='keep'?7:1);
    stop();
  }
});
test('All presets stay inside the canvas and copy budgets, including oversized inputs',()=>{
  const h=loadEngineHarness();
  const {echoSettings,mount,ECHO_PRESETS,echoSize}=h.api;
  const {width:w,height:hgt}=echoSize(8000,6000,480000);
  const cutout=h.api.sampleCutout(new Uint8ClampedArray(w*hgt*4).fill(255),w,hgt,{x:0,y:0,tolerance:15});
  const oversized=echoSettings({preset:'constructor',blur:99,copies:100000,tone:'rainbow',sparkles:500,cutout,path:Array(800).fill(.2)});
  assert.equal(oversized.preset,'trail');assert.equal(oversized.blur,20);
  assert.equal(oversized.copies,16);assert.equal(oversized.path.length,256);
  const size=echoSize(8000,6000);assert.ok(size.width*size.height<=700000&&Math.abs(size.width/size.height-4/3)<.01);
  assert.equal(Object.keys(ECHO_PRESETS).length,14);assert.equal(oversized.sparkles,60);
  assert.equal(echoSettings({points:Array(400).fill([.2,.3])}).points.length,24);
  for(const preset of [...Object.keys(ECHO_PRESETS),null]){
    const config=preset?echoSettings({preset}):oversized;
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
  const stop=h.api.mount({},createContextRecorder(),{echoVersion:1});
  assert.equal(h.animationFrames.size+h.timers.size,0);stop();
});
test('Continuous playback waits for slide metadata and only uses manual duration when requested',()=>{
  for(const follow of [true,false]){
    const h=loadEngineHarness();let now=3,length=null;
    const clock={isRunning:()=>true,getTime:()=>now,getDuration:()=>length};
    const stop=h.api.mount({},createContextRecorder(),{echoVersion:1,mode:'continuous',keepUntilSlideEnd:follow,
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

test('Motion Trails & Echoes in the Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_ECHO_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-echo-' + Date.now());
    const env = { ...process.env, MOVEMENT_ECHO_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/echo-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /ECHO_BROWSER_OK/); console.log(result.stdout.trim());
});
