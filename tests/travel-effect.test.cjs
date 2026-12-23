const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');

const applicationRoot = path.resolve(__dirname, '..');
const enginePath = path.join(applicationRoot, 'effects', 'travel-engine.js');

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
    setTransform() {}, scale() {}, setLineDash(){}, roundRect(){},
    clearRect() { this.clearCount += 1; },
    drawImage(source) { this.drawCount += 1; this.drawnSources.push(source); },
    measureText(text){return {width:text.length*80};},
    fillText(){this.textCount=(this.textCount||0)+1;},strokeText(){},
    fillRect() { this.fillCount += 1; },
    beginPath() {},
    arc() {}, rotate() {}, translate() {}, transform() {}, rect() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {},
    createRadialGradient() { return { addColorStop() {} }; },
    fill() { this.fillCount += 1; },
    createLinearGradient() { return { addColorStop() {} }; },
  };
}

function loadEngineHarness({ hidden = false, reducedMotion = false, AudioContext, Audio } = {}) {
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
    + '\n;globalThis.__travel = {travelSize,travelPlan,travelSettings,traceTravelPath,travelPose,travelSamples,TRAVELERS,JOURNEYS,nearestTravelEdge,mount};';
  const sandbox = {
    Date, AudioContext, Audio,
    Float32Array,
    Path2D: class Path2D { moveTo(){} lineTo(){} },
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
    api: sandbox.__travel,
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

test('Travel is registered once in guided motion with an offline maker',()=>{
  const fs=require('node:fs');
  const registry=JSON.parse(fs.readFileSync(path.join(applicationRoot,'effects/registry.json')));
  assert.deepEqual(registry.filter(g=>g.engines.split(',').some(id=>id.trim()==='travel')).map(g=>g.Category),['Paths & Guided Motion']);
  const maker=fs.readFileSync(path.join(applicationRoot,'effects/travel-maker.html'),'utf8');
  assert.match(maker,/PREVIEW_DEBOUNCE_MS/);assert.match(maker,/speechSeconds\+2/);
  assert.doesNotMatch(maker,/https?:|new Image\(|\beval\(/);
});
test('Presets, proportional travel time, intermediate pauses and exact reverse',()=>{
  const api=loadEngineHarness().api;
  assert.equal(Object.keys(api.TRAVELERS).length,8);
  assert.equal(api.travelSettings({kind:'plane'}).curve,'arc');
  assert.equal(api.travelSettings({kind:'walk'}).line,'footprints');
  const cfg={kind:'car',duration:10,points:[{x:0,y:.5},{x:.25,y:.5,pause:2},{x:1,y:.5}]};
  const p=api.travelPlan(cfg,1000,500);
  assert.equal(p.stops[1].arrive,2);assert.equal(p.stops[1].depart,4);
  for(const [t,x] of [[0,0],[1,125],[3,250],[4,250],[6,500],[10,1000]])assert.equal(api.travelPose(p,t).x,x);
  for(const curve of ['arc','smooth','straight']){
    const f=api.travelPlan({...cfg,curve},1000,500);
    const b=api.travelPlan({...cfg,curve,reverse:true},1000,500);
    for(const t of [.1,1,2.5,5,7,8.6,10]){
      const a=api.travelPose(f,t),z=api.travelPose(b,10-t);
      assert.ok(Math.hypot(a.x-z.x,a.y-z.y)<.0001);
    }
  }
});
test('Bounded freehand resampling keeps both endpoints and stops fit the available time',()=>{
  const api=loadEngineHarness().api;
  const raw=Array.from({length:5000},(_,i)=>({x:i/4999,y:.5+.4*Math.sin(i/20)}));
  const points=api.traceTravelPath(raw,1024,768);
  assert.equal(points[0].x,0);assert.equal(points.at(-1).x,1);assert.ok(points.length<=160);
  const p=api.travelPlan({points,curve:'smooth'},1024,768);
  assert.equal(p.stops.length,2);assert.ok(p.path.length<=1280);
  const bad=api.travelPlan({points:Array.from({length:300},(_,i)=>({x:i%2,y:4,pause:999})),duration:1},1000,500);
  assert.equal(bad.stops.length,16);assert.ok(bad.moving>0&&bad.stops.at(-1).depart<=1.00001);
  assert.equal(api.travelPlan({points:[null,{},false]},100,100).length,0);
});
test('Both layers reuse decoded images and release bounded caches, listeners and timers',()=>{
  const h=loadEngineHarness(),ctx=createContextRecorder(),other=loadEngineHarness();
  const big={naturalWidth:8000,naturalHeight:6000};
  const cfg={imgSrc:'bg',kind:'custom',imgSrc2:'item',preloadedImages:new Map([['bg',big],['item',big]]),
    follow:true,zoom:3,points:Array.from({length:16},(_,i)=>({x:i/16,y:i%2,label:'Stop '+i}))};
  const canvas={},a=h.api.mount(canvas,ctx,cfg),b=other.api.mount({},createContextRecorder(),cfg);
  assert.equal(h.images.length,0);assert.ok(a.getDiagnostics().pixels<=2073600);
  assert.ok(Math.abs(canvas.width/canvas.height-4/3)<.01);
  assert.equal(h.animationFrames.size,1);
  h.fireFrame(1000);const n=ctx.clearCount;h.fireFrame(1010);assert.equal(ctx.clearCount,n);
  h.document.hidden=true;h.listeners.get('visibilitychange')();assert.equal(h.animationFrames.size,0);
  h.document.hidden=false;h.listeners.get('visibilitychange')();assert.equal(h.animationFrames.size,1);
  a();a();assert.equal(h.animationFrames.size+h.timers.size+h.listeners.size,0);
  assert.equal(other.animationFrames.size,1);b();assert.ok(h.cachedSurfaces.every(s=>s.width===1));
});
test('Late media stays disposed, missing optional pictures fall back, no remount on slider edits',()=>{
  const h=loadEngineHarness(),settings={imgSrc:'bg',imgSrc2:'file',kind:'custom',travelPreview:true};
  const cleanup=h.api.mount({},createContextRecorder(),settings),late=h.images[0].onload;
  cleanup();late();assert.equal(h.images[1].onload,null);assert.equal(h.animationFrames.size,0);
  let warned=false;
  const stop=h.api.mount({},createContextRecorder(),{...settings,onError:custom=>warned=custom});
  h.loadImage(2,1400,800);h.images[3].onerror();
  assert.ok(warned);
  for(const line of ['glow','dotted','solid','dashed','none','footprints']){
    stop.update({...settings,line});stop.seek(3);stop.play(0);assert.equal(h.animationFrames.size,1);
  }
  assert.equal(h.images.length,4);stop();
});
test('Delayed movement follows slide time, holds the route or clears it and respects reduced motion',()=>{
  for(const keepFinal of [true,false]){
    const h=loadEngineHarness(),ctx=createContextRecorder();let now=0;
    const clean=h.api.mount({},ctx,{fitSlide:true,startDelay:1,duration:16,keepFinal,playbackClock:{
      isRunning:()=>true,getDuration:()=>5,getTime:()=>now}});
    assert.equal(ctx.drawCount,1);now=2;h.fireFrame(2000);assert.equal(ctx.drawCount,3);
    now=5;h.fireFrame(5000);assert.equal(ctx.drawCount,keepFinal?5:4);
    assert.equal(h.animationFrames.size+h.timers.size,0);clean();
  }
  const h=loadEngineHarness({reducedMotion:true});
  const stop=h.api.mount({},createContextRecorder(),{follow:true});
  assert.equal(h.animationFrames.size+h.timers.size,0);stop();
});
test('Engine, airplane, footsteps and arrival chime produce bounded local audio samples',()=>{
  const {travelSamples}=loadEngineHarness().api;
  for(const name of ['engine','airplane','steps','arrival']){
    const samples=travelSamples(name);
    assert.ok(samples.length<=22050&&samples.some(x=>Math.abs(x)>.1)&&samples.every(x=>Math.abs(x)<=1));
  }
});
test('A round trip retraces its exact path, pauses at the turn and uses the same vehicle on each section',()=>{
  const {travelPlan,travelPose}=loadEngineHarness().api;
  for(const reverse of [false,true]){
    const plan=travelPlan({kind:'car',duration:10,reverse,roundTrip:true,returnPause:2,
      points:[{x:0,y:.5},{x:.5,y:.5,vehicle:'plane'},{x:1,y:.5}]},800,450);
    assert.equal(plan.visits.length,5);
    assert.equal(plan.visits[2].arrive,4);assert.equal(plan.visits[2].depart,6);
    const trip=t=>travelPose(plan,t);
    assert.equal(trip(5).waiting,true);
    assert.equal(trip(10).x,trip(0).x);
    assert.equal(trip(1).kind,reverse?'plane':'car');
    assert.equal(trip(3).kind,reverse?'car':'plane');
    for(const t of [1,3]){
      assert.equal(trip(t).kind,trip(10-t).kind);
      assert.equal(trip(t).x,trip(10-t).x);
      assert.ok(Math.abs(Math.cos(trip(t).angle)+Math.cos(trip(10-t).angle))<.001);
    }
  }
});
test('Bend handles persist and stay on the same geometric segment in reverse',()=>{
  const {travelPlan,nearestTravelEdge,travelSettings,JOURNEYS}=loadEngineHarness().api;
  assert.equal(Object.keys(JOURNEYS).length,5);
  for(const reverse of [false,true]){
    const cfg=travelSettings({reverse,points:[{x:.1,y:.5},{x:.5,y:.5,bend:{x:.3,y:.24}},{x:.9,y:.5}]});
    const hit=nearestTravelEdge(travelPlan(cfg,1000,500),300,120);
    assert.equal(hit.index,1);assert.equal(hit.fraction,.5);assert.ok(hit.distance<.001);
    assert.deepEqual(cfg,travelSettings(cfg));
  }
});
test('Visit animations, pauses and camera timing share the trip window',()=>{
  const {travelPlan,travelSettings}=loadEngineHarness().api;
  const plan=travelPlan({duration:10,follow:true,zoomIn:2,zoomOut:3,effect:'bounce',points:[
    {x:0,y:0},{x:.5,y:.5,effect:'pulse',recording:'audio/arrive.wav',clipSeconds:2},{x:1,y:1}
  ]},720,480);
  assert.equal(plan.visits[1].effect,'pulse');assert.equal(plan.visits[1].hold,2);
  assert.equal(plan.visits[2].effect,'bounce');assert.equal(plan.visits[2].depart,10);
  assert.equal(plan.c.zoomIn,2);assert.equal(plan.c.zoomOut,3);
  assert.equal(travelSettings({points:[{x:0,y:1,recording:'audio/../out.wav'}]}).points[0].recording,'');
});
test('A short recording crossed between two slow frames plays once, including after a return',()=>{
  const starts=[];let paused=0;
  class Audio {
    play(){starts.push([this.src,this.currentTime||0]);return Promise.resolve();}
    pause(){paused++;}
    removeAttribute(){}
  }
  const h=loadEngineHarness({Audio}),ctx=createContextRecorder();
  const cfg={kind:'car',duration:8,roundTrip:true,returnPause:1,points:[
    {x:0,y:.5},{x:.5,y:.5,recording:'audio/welcome.wav',clipSeconds:.5},{x:1,y:.5}]};
  const stop=h.api.mount({},ctx,cfg);
  h.fireFrame(1200);h.fireFrame(2250);h.fireFrame(2400);
  assert.deepEqual(starts,[['audio/welcome.wav',0]]);
  h.fireFrame(4700);h.fireFrame(5500);h.fireFrame(6150);
  assert.equal(starts.length,2);stop.seek(2);stop.seek(6);stop();
  assert.equal(starts.length,2);assert.ok(paused>=2);
});
test('Mixed travelers, animated arrivals, custom media and all labels remain within the surface budget',()=>{
  const h=loadEngineHarness(),ctx=createContextRecorder(),keys=Object.keys(h.api.TRAVELERS);
  const cfg={kind:'custom',imgSrc:'map',imgSrc2:'custom',follow:true,roundTrip:true,duration:24,
    points:Array.from({length:16},(_,i)=>({x:i/16,y:i%2,label:'Stop '+i,vehicle:keys[i%8],effect:['glow','pulse','bounce'][i%3]}))};
  const stop=h.api.mount({},ctx,cfg);h.loadImage(0,8000,6000);h.loadImage(1,4000,4000);
  for(let i=0;i<200;i++)stop.seek(i*.12);
  assert.ok(stop.getDiagnostics().pixels<=2073600);stop();
  assert.ok(h.cachedSurfaces.every(s=>s.width===1));
});

test('Travel & Routes in the Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_TRAVEL_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-travel-' + Date.now());
    const env = { ...process.env, MOVEMENT_TRAVEL_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/travel-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /TRAVEL_BROWSER_OK/); console.log(result.stdout.trim());
});
