const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');

const applicationRoot = path.resolve(__dirname, '..');
const enginePath = path.join(applicationRoot, 'effects', 'depth-engine.js');

function createContextRecorder() {
  return {
    clearCount: 0,
    drawCount: 0,
    drawnSources: [],
    save(){},restore(){},
    createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)};},putImageData(){},
    clearRect() { this.clearCount += 1; },
    drawImage(source) { this.drawCount += 1; this.drawnSources.push(source); },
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
    + '\n;globalThis.__depth = {depthSize,depthSettings,depthProgress,depthRows,refinedDepth,protectRegions,depthCamera,DEPTH_PRESETS,mount};';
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
    api: sandbox.__depth,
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

test('Depth map corrections are reversible and invalid grids cannot expand the work budget',()=>{
  const {api}=loadEngineHarness(),base=['00WW__','__WW00'];
  const cfg=api.depthSettings({depthMap:base,edits:['_.0...','..._..'],strength:10000,duration:-5});
  assert.deepEqual(Array.from(api.depthRows(cfg)),['_00W__','__W_00']);
  assert.equal(base[0],'00WW__');
  assert.equal(cfg.strength,100);assert.equal(cfg.duration,.25);
  for(const depthMap of [['a','bb'],['a/b'],Array(161).fill('1'),['1'.repeat(161)],null]){
    assert.equal(api.depthSettings({depthMap}).depthMap.length,0);
  }
  for(const dims of [[8000,6000],[1,90000],[null,Infinity],[1,1]]){
    const {width,height}=api.depthSize(...dims);
    assert.ok(width*height<=384000&&width>0&&height>0);
  }
});

test('One pass holds the end and continuous playback follows the real slide clock',()=>{
  const h=loadEngineHarness(),{api}=h;
  const cfg=api.depthSettings({duration:3,continuous:false});
  assert.equal(api.depthProgress(cfg,6),1);
  assert.equal(api.depthProgress({...cfg,reverse:true},0),1);
  cfg.continuous=true;
  for(const [time,expected] of [[0,0],[3,1],[6,0],[9,1]])assert.equal(api.depthProgress(cfg,time),expected);
  let current=0;
  const c=api.mount({},createContextRecorder(),{...cfg,imgSrc:'x',playbackClock:{
    getTime:()=>current,isRunning:()=>true,getDuration:()=>10
  }});
  h.loadImage(0,320,180);
  current=7;h.fireFrame(100);assert.ok(c.getDiagnostics().playing);
  current=10;h.fireFrame(200);assert.equal(h.animationFrames.size,0);c();
});

test('Both layers reuse decoded images and release bounded caches, listeners and timers',()=>{
  const h=loadEngineHarness(),ctx=createContextRecorder(),other=loadEngineHarness();
  const big={naturalWidth:8000,naturalHeight:6000};
  const cfg={imgSrc:'bg',preloadedImages:new Map([['bg',big]]),depthMap:['000WW__'],softness:10,strength:100};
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
test('Reduced motion, late loads, delays, preview and cleanup remain idle',()=>{
  const h=loadEngineHarness({reducedMotion:true}),g=createContextRecorder();
  const stop=h.api.mount({},g,{imgSrc:'still'});h.loadImage(0,1920,1080);
  assert.equal(h.animationFrames.size,0);stop();
  const early=h.api.mount({},g,{imgSrc:'late'}),callback=h.images[1].onload;
  early();callback();assert.equal(h.listeners.size,0);
  const a=loadEngineHarness(),cfg={imgSrc:'photo',playbackStartDelayMs:400};
  const run=a.api.mount({},g,cfg);a.loadImage(0,960,540);
  assert.equal(a.timers.size,1);run();assert.equal(a.timers.size,0);
  const preview=a.api.mount({},g,{...cfg,depthPreview:true,layer:'near'});
  a.loadImage(1,800,800);preview.seek(2);preview.play();
  assert.equal(a.animationFrames.size,1);preview.pause();assert.equal(a.animationFrames.size,0);preview();
});

test('Smooth depth rendering preserves edges, reuses pixels and returns exactly to its starting pose',()=>{
  const h=loadEngineHarness(),context=createContextRecorder();
  const src=new Uint8ClampedArray(48*24*4);
  for(let i=0;i<src.length;i++)src[i]=i%4===3?255:i%253;
  let reads=0,frame;
  context.getImageData=()=>{reads++;return {data:src};};
  context.putImageData=image=>{frame=image.data.slice();};
  const config={depthPreview:true,imgSrc:'img/pic',preloadedImages:new Map([['img/pic',{width:48,height:24}]]),
    depthMap:['00VW__','00VW__'],strength:100,preset:'fly',duration:2};
  const run=h.api.mount({},context,config);
  assert.deepEqual(frame,src);
  run.seek(2);assert.notDeepEqual(frame,src);
  for(const direction of ['left','right','up','down','forward','backward','custom']){
    run.update({...config,direction,angle:98});run.seek(1.99);
    assert.ok(frame.every((v,i)=>i%4!==3||v===255));
  }
  run.update(config);run.seek(4);assert.deepEqual(frame,src);assert.equal(reads,1);
  run();
});

test('Camera paths, traveling focus and the horizon lock share the reversible clock',()=>{
  const {api}=loadEngineHarness();
  assert.equal(Object.keys(api.DEPTH_PRESETS).length,10);
  assert.equal(api.depthSettings({preset:'landscape'}).horizonLock,true);
  assert.equal(api.depthSettings({preset:'dramatic'}).travelFocus,'far-near');
  assert.equal(api.depthSettings({path:'invalid',travelFocus:'other'}).path,'straight');
  assert.equal(api.depthSettings({}).syncLayers,false,'older settings leave pictures alone');
  const s=api.depthSettings({path:'orbit',direction:'right',travelFocus:'near-far',horizonLock:true});
  const start=api.depthCamera(s,0),middle=api.depthCamera(s,.5),end=api.depthCamera(s,1);
  assert.equal(start.focus,1);assert.equal(end.focus,0);
  assert.equal(start.farX,end.farX);assert.equal(start.farY,middle.farY);
  assert.notEqual(start.nearX,end.nearX);assert.notEqual(start.nearY,middle.nearY);
  assert.notEqual(api.depthCamera({...s,path:'arc'},.5).nearY,middle.nearY);
  for(const direction of ['forward','backward','down','left','right','up-right','down-left','custom']){
    for(const path of ['straight','arc','orbit']){
      const cfg={...s,path,direction,strength:100,angle:57,focusX:1,focusY:0};
      for(let i=0;i<=20;i++){
        const pose=api.depthCamera(cfg,i/20);
        for(const layer of ['far','near']){
          assert.ok(pose[layer+'X']<=0&&pose[layer+'X']>=-pose[layer]);
          assert.ok(pose[layer+'Y']<=0&&pose[layer+'Y']>=-pose[layer]);
        }
      }
    }
  }
});

test('Smart correction retains strokes and fine lines. Each protected subject moves at one depth',()=>{
  const {api}=loadEngineHarness();
  const grid=['00000','0_000','00000'],line=['0_000','0_000','0_000'];
  const cfg=api.depthSettings({depthMap:grid});
  assert.equal(api.refinedDepth(cfg,grid)[6],0);
  assert.equal(api.refinedDepth(cfg,line)[6],63);
  assert.equal(api.refinedDepth({...cfg,smartDepth:false},grid)[6],63);
  assert.equal(api.refinedDepth({...cfg,edits:['.....','._...','.....']},grid)[6],63);
  const depth=Float32Array.from([0,.25,.5,.8,.9,1]);
  api.protectRegions(depth,['11.111'],6,1,true);
  assert.equal(depth[0],depth[1]);assert.equal(depth[3],depth[5]);assert.notEqual(depth[1],depth[3]);
  assert.equal(api.depthSettings({depthMap:grid,protection:['bad']}).protection.length,0);
});

test('Synchronization can be disabled and cleanup resets the camera with no extra frame loop',()=>{
  const h=loadEngineHarness(),g=createContextRecorder(),calls=[];
  const cfg={depthPreview:true,syncLayers:true,imgSrc:'pic',duration:1,
    strength:100,travelFocus:'near-far',softness:10,depthMap:['00WW__'],onDepthMotion:t=>calls.push(t)};
  const run=h.api.mount({},g,cfg);h.loadImage(0,8000,6000);run.seek(0);
  const first=calls.at(-1);run.seek(1);
  assert.notEqual(calls.at(-1),first);
  assert.ok(run.getDiagnostics().pixels<=2073600);
  run.update({...cfg,syncLayers:false});assert.equal(calls.at(-1),'');
  run.update(cfg);run.play();assert.equal(h.animationFrames.size,1);
  run();assert.equal(calls.at(-1),'');assert.equal(h.animationFrames.size,0);
  assert.ok(h.cachedSurfaces.every(c=>c.width===1));
});

test('Offline inference assets are part of both editor builds and absent from the playback engine',()=>{
  const fs=require('node:fs'),crypto=require('node:crypto');
  const files=require('../tools/web-files.cjs').websiteFiles(applicationRoot);
  const main=fs.readFileSync(path.join(applicationRoot,'desktop/main.cjs'),'utf8');
  const prefix='studio/maker/depth/';
  for(const file of fs.readdirSync(path.join(applicationRoot,prefix))){
    assert.ok(files.includes(prefix+file),file);
    if(file==='.htaccess'){
      const types=fs.readFileSync(path.join(applicationRoot,prefix,file),'utf8');
      assert.match(types,/^AddType application\/javascript \.mjs$/m);
      assert.match(types,/^AddType application\/wasm \.wasm$/m);
      assert.match(types,/^AddType application\/octet-stream \.onnx$/m);
    }else if(!file.endsWith('.txt'))assert.ok(main.includes(prefix+file),file);
  }
  const model=fs.readFileSync(path.join(applicationRoot,prefix+'depth-small.onnx'));
  assert.equal(crypto.createHash('sha256').update(model).digest('hex'),
    'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d');
  assert.doesNotMatch(fs.readFileSync(enginePath,'utf8'),/fetch\(|new Worker|\.onnx|new Image\(/);
});

test('Depth & Parallax in the Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_DEPTH_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-depth-' + Date.now());
    const env = { ...process.env, MOVEMENT_DEPTH_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/depth-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /DEPTH_BROWSER_OK/); console.log(result.stdout.trim());
});
