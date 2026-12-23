const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');

const applicationRoot = path.resolve(__dirname, '..');
const enginePath = path.join(applicationRoot, 'effects', 'reflections-engine.js');

function createContextRecorder() {
  return {
    createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)};},
    putImageData(){},
    clearCount: 0,
    drawCount: 0,
    drawnSources: [],
    save(){},restore(){},
    scale(){},translate(){},rotate(){},setTransform(){},clip(){},fillRect(){},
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
    + '\n;globalThis.__reflections = {reflectionSize,reflectionSettings,reflectionPose,reflectionMoving,REFLECTION_PRESETS,mount,floorContact,oscillate};';
  const sandbox = {
    Date,
    Float32Array,

    Path2D: class {moveTo(){} lineTo(){} closePath(){}},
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
    api: sandbox.__reflections,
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

test('Presets and unsafe values are normalized without runtime objects',()=>{
    const {api}=loadEngineHarness();
    assert.deepEqual(Object.keys(api.REFLECTION_PRESETS),['water','floor','mirror','wet','kaleidoscope']);
    const config=api.reflectionSettings({preset:'bogus',side:0,x:Infinity,y:6,animate:true,endX:-3,
        segments:10000,waves:400,speed:56,strength:-12,fade:'oops',perspective:5000,duration:0,
        preloadedImages:new Map(),playbackClock:{}});
    assert.equal(config.preset,'water');assert.equal(config.side,'below');
    assert.equal(config.x,.5);assert.equal(config.y,.98);assert.equal(config.endX,.02);
    assert.equal(config.segments,10);assert.equal(config.speed,3);assert.equal(config.waves,100);
    assert.equal(config.strength,0);assert.equal(config.perspective,100);assert.equal(config.duration,.25);
    assert.equal(config.fade,43);assert.equal(config.continuous,true);
    assert.ok(!('preloadedImages' in config)&&!('playbackClock' in config));
    for(const dims of [[8000,6000],[100000,1],[NaN,0],[100,100000]]){
        const {width,height}=api.reflectionSize(...dims);
        assert.ok(width>0&&height>0&&width*height<=655360);
    }
});

test('Transparent cutouts, bounded tilts and safe area settings',()=>{
    const {api}=loadEngineHarness();
    const pixels=new Uint8ClampedArray(1000*10*4);
    pixels.fill(255,0,7000*4);
    pixels[39999]=255;
    assert.equal(api.floorContact(pixels,1000,10),.7);
    pixels.fill(255);assert.equal(api.floorContact(pixels,1000,10),0);
    pixels.fill(0);assert.equal(api.floorContact(pixels,1000,10),0);
    const cfg=api.reflectionSettings({tilt:-9,endTilt:5,y:.2,endY:.95,animate:true,blur:400,
        sparkles:-9,tone:'invalid',color:'url(test)',softness:'bad'});
    assert.ok(cfg.seamless&&cfg.autoFloor);
    assert.ok(Math.abs(cfg.tilt+.36)<1e-8&&Math.abs(cfg.endTilt-.06)<1e-8);
    assert.equal(cfg.tone,'natural');assert.equal(cfg.color,'#71b8ff');
    assert.equal(cfg.blur,100);assert.equal(cfg.sparkles+cfg.softness,0);
    for(const mask of [['000','1'],['-1'],['0'.repeat(193)],Array(193).fill('1'),[null],true]){
        assert.equal(api.reflectionSettings({mask}).mask.length,0);
    }
});

test('Fractional speeds and reverse meet smoothly at the loop boundary',()=>{
    const {api}=loadEngineHarness();
    for(const reverse of [true,false])for(const speed of [0,.15,.7,1,2.95]){
        const cfg=api.reflectionSettings({duration:5,reverse,speed,waves:0,sparkles:75});
        assert.equal(api.reflectionMoving(cfg),speed>0);
        const value=t=>api.oscillate(cfg,api.reflectionPose(cfg,t),.9,-3.2);
        assert.equal(value(0),value(5));
        const step=.00001;
        assert.ok(Math.abs((value(5+step)-2*value(5)+value(5-step))/step)<.002);
        if(!speed)assert.equal(value(1),value(0));
    }
});

test('Changing tilt with a full brush grid, blur and sparkles reuses bounded surfaces',()=>{
    const h=loadEngineHarness(),g=createContextRecorder();
    const cfg={imgSrc:'picture',reflectionPreview:true,preset:'wet',animate:true,tilt:-.4,endTilt:.4,
        mask:Array(192).fill('10'.repeat(96)),softness:100,blur:1,sparkles:100,tone:'custom'};
    const run=h.api.mount({},g,cfg);
    h.loadImage(0,8000,6000);
    const count=h.cachedSurfaces.length;
    for(let i=0;i<30;i++)run.seek(i*.25);
    assert.equal(h.cachedSurfaces.length,count);
    assert.ok(run.getDiagnostics().pixels+192*192<=2073600);
    run();
    assert.ok(h.cachedSurfaces.every(c=>c.width===1&&c.height===1));
});

test('Start and end control both position and strength. Reverse retraces waves and rotation',()=>{
    const {api}=loadEngineHarness();
    const cfg=api.reflectionSettings({x:.1,y:.25,strength:20,animate:true,endX:.8,endY:.75,endStrength:90,duration:4});
    const pose=t=>api.reflectionPose(cfg,t);
    assert.equal(pose(0).alpha,.2);assert.equal(pose(4).alpha,.9);
    assert.equal(pose(2).y,.5);assert.equal(pose(4).y,.75);assert.equal(pose(8).y,.25);
    for(const t of [0,.1,2,3.5,4]){
        const back=api.reflectionPose({...cfg,reverse:true},t);
        for(const k of ['x','y','alpha','phase'])assert.ok(Math.abs(back[k]-pose(4-t)[k])<1e-8);
    }
    assert.equal(api.reflectionPose({...cfg,continuous:false},10).phase,pose(4).phase);
    assert.equal(api.reflectionPose({...cfg,duration:8},2).phase,pose(1).phase);
    assert.ok(pose(8).phase>pose(4).phase);
});

test('Preloaded surfaces stay bounded across presets, axes, rapid scrubbing and repeated previews',()=>{
    const h=loadEngineHarness(),g=createContextRecorder(),canvas={};
    const photo={naturalWidth:8000,naturalHeight:6000};
    const run=h.api.mount(canvas,g,{layerImageSrc:'picture',preloadedImages:new Map([['picture',photo]]),reflectionPreview:true});
    assert.equal(h.images.length,0);assert.ok(Math.abs(canvas.width/canvas.height-4/3)<.01);
    for(const preset of Object.keys(h.api.REFLECTION_PRESETS)){
        for(const side of ['above','below','left','right']){
            run.update({preset,side,x:.49,y:.45,fade:100,waves:100,speed:3,perspective:100,segments:16});
            run.play();run.play();assert.equal(h.animationFrames.size,1);
            h.fireFrame(500);const draws=g.drawCount;
            h.fireFrame(510);assert.equal(draws,g.drawCount);
            assert.ok(run.getDiagnostics().bands<=220);
            assert.ok(run.getDiagnostics().pixels<=2073600);
            run.seek(2);assert.equal(h.animationFrames.size,0);
        }
    }
    assert.equal(h.cachedSurfaces.length,3);
    assert.deepEqual(h.cachedSurfaces[0].context.drawnSources,[photo]);
    run();run();assert.equal(h.listeners.size+h.animationFrames.size+h.timers.size,0);
    assert.ok(h.cachedSurfaces.every(c=>c.width===1&&c.height===1));
});

test('The shared clock handles buffering, continuous playback through slide end and one pass hold',()=>{
    for(const continuous of [true,false]){
        const h=loadEngineHarness(),g=createContextRecorder(),clock={t:0,paused:true,
            getTime(){return this.t;},getDuration(){return 10;},isRunning(){return !this.paused;}};
        const run=h.api.mount({},g,{imgSrc:'img/p.jpg',duration:2,continuous,playbackClock:clock});
        h.loadImage(0,1440,900);
        const initial=g.drawCount;h.fireFrame(10);
        assert.equal(g.drawCount,initial);assert.equal(h.timers.size,1);
        clock.paused=false;clock.t=3;h.fireTimer();h.fireFrame(150);
        assert.equal(run.getDiagnostics().playing,continuous);
        if(continuous){
            h.document.hidden=true;h.listeners.get('visibilitychange')();assert.equal(h.animationFrames.size,0);
            h.document.hidden=false;h.listeners.get('visibilitychange')();
            clock.t=10;h.fireFrame(250);assert.equal(h.animationFrames.size,0);
        }
        assert.equal(h.timers.size,0);run();
    }
});

test('Static reflections, reduced motion, load errors and cancelled work stay idle',()=>{
    for(const preset of ['mirror','floor','water','kaleidoscope']){
        const h=loadEngineHarness({reducedMotion:preset==='water'||preset==='kaleidoscope'});
        const run=h.api.mount({},createContextRecorder(),{preset,imgSrc:'picture'});
        h.loadImage(0,400,300);assert.equal(h.animationFrames.size+h.timers.size,0);run();
    }
    const h=loadEngineHarness(),g=createContextRecorder();
    const delayed=h.api.mount({},g,{imgSrc:'picture',playbackStartDelayMs:300});
    h.loadImage(0,960,480);assert.equal(h.timers.size,1);delayed();assert.equal(h.timers.size,0);
    const late=h.api.mount({},g,{imgSrc:'late'}),done=h.images[1].onload;
    late();done();assert.equal(h.animationFrames.size,0);
    let errors=0;
    const missing=h.api.mount({},g,{imgSrc:'missing',onError:()=>errors++});
    h.images[2].onerror();assert.equal(errors,1);missing();assert.equal(h.listeners.size,0);
});

test('Reflections & Mirrors in the Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_REFLECTIONS_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-reflections-' + Date.now());
    const env = { ...process.env, MOVEMENT_REFLECTIONS_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/reflections-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /REFLECTIONS_BROWSER_OK/); console.log(result.stdout.trim());
});
