const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');

const applicationRoot = path.resolve(__dirname, '..');
const enginePath = path.join(applicationRoot, 'effects', 'flash-engine.js');

function createContextRecorder() {
  return {
    createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)};},putImageData(){},
    createLinearGradient(){return {addColorStop(){}};},
    createRadialGradient(){return {addColorStop(){}};},
    moveTo(){},lineTo(){},beginPath(){},closePath(){},fill(){},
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
    + '\n;globalThis.__flash = {lightSize,lightSettings,lightPose,LIGHT_PRESETS,mount,classicFlash,lightList,lightPoint,findBrightSpots};';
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
    api: sandbox.__flash,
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

test('Six preset defaults, bounded settings and input validation',()=>{
    const {api}=loadEngineHarness();
    assert.deepEqual(Object.keys(api.LIGHT_PRESETS),['sweep','flare','camera','lightning','gold','sun']);
    const s=api.lightSettings({preset:'__proto__',power:200,angle:-300,tint:'url(a)',duration:-9,size:NaN,
        reverse:'true',x:-9,endY:4,preloadedImages:new Map(),playbackClock:{}});
    assert.equal(s.preset,'sweep');assert.equal(s.duration,.6);assert.equal(s.power,100);
    assert.equal(s.angle,-180);assert.equal(s.tint,'#bceaff');assert.equal(s.size,38);
    assert.equal(s.x,0);assert.equal(s.endY,1);assert.ok(!s.reverse&&s.continuous);
    assert.ok(!('preloadedImages' in s)&&!('playbackClock' in s));
    for(const dims of [[8000,6000],[100000,1],[NaN,0],[100,100000]]){
        const {width,height}=api.lightSize(...dims);
        assert.ok(width>0&&height>0&&width*height<=920000);
    }
});

test('Start, End, Reverse, fade and repeat follow elapsed time',()=>{
    const {api}=loadEngineHarness();
    for(const preset of Object.keys(api.LIGHT_PRESETS)){
        const s=api.lightSettings({preset,duration:4,power:20,endPower:80,x:.1,y:.2,endX:.9,endY:.8});
        const pose=(t,reverse=false)=>api.lightPose({...s,reverse},t);
        assert.equal(pose(0).x,.1);assert.equal(pose(4).x,.9);
        assert.equal(pose(0).alpha,0);assert.equal(pose(4).alpha,0);
        assert.equal(api.lightPose({...s,continuous:false},8.4).alpha,0);
        assert.ok(Math.abs(api.lightPose({...s,continuous:true},4.5).alpha-pose(.5).alpha)<1e-8);
        for(const t of [0,.2,1,3.5,4])for(const key of ['x','y','progress']){
            assert.ok(Math.abs(pose(t,true)[key]-pose(4-t)[key])<1e-8);
        }
    }
});
test('Gentle flashes reduce peak exposure and limit repeat rates',()=>{
    const {api}=loadEngineHarness();
    for(const preset of ['camera','lightning']){
        const gentle=api.lightSettings({preset,duration:.01,fade:100,power:100});
        const full=api.lightSettings({...gentle,gentle:false});
        assert.ok(gentle.gentle&&!gentle.continuous);assert.equal(gentle.duration,1.6);
        assert.ok(api.lightPose(gentle,.42).alpha<api.lightPose(full,.19).alpha);
        assert.equal(api.lightPose(gentle,gentle.duration).alpha,0);
        assert.ok(api.lightPose({...full,duration:6},1).alpha>api.lightPose(full,1).alpha);
        if(preset==='lightning'){
            const storm={...gentle,duration:6};
            assert.ok(api.lightPose(storm,3.36).alpha>api.lightPose(storm,2.4).alpha);
        }
    }
});

test('Old Flash settings remain separate and bloom is cached',()=>{
    const h=loadEngineHarness(),g=createContextRecorder();
    const cfg={imgSrc:'old.png',speed:10,intensity:2,decay:.95,hold:3,bloom:8,tint:'#88ddff',plannerDuration:7};
    assert.equal(h.api.lightSettings(cfg).duration,7);
    assert.equal(h.api.classicFlash({...cfg,lightVersion:1}),null);
    const run=h.api.mount({},g,cfg);
    h.loadImage(0,8000,6000);run.seek(.12);run.seek(.23);
    assert.equal(h.cachedSurfaces.length,2);assert.equal(h.cachedSurfaces[1].context.drawCount,1);
    assert.ok(run.getDiagnostics().pixels<=2073600);
    const count=g.drawCount;run.seek(7);assert.equal(g.drawCount,count+1);
    run();assert.ok(h.cachedSurfaces.every(c=>c.width===1));
});

test('A single cached photo and frame loop serve every preset, scrub and replay',()=>{
    const h=loadEngineHarness(),g=createContextRecorder();
    const photo={naturalWidth:8000,naturalHeight:6000};
    const run=h.api.mount({},g,{layerImageSrc:'photo',preloadedImages:new Map([['photo',photo]]),lightPreview:true});
    assert.equal(h.images.length,0);
    for(const preset of Object.keys(h.api.LIGHT_PRESETS)){
        run.update({preset,duration:3,power:100,size:100});
        run.play();run.play();assert.equal(h.animationFrames.size,1);
        h.fireFrame(500);const count=g.drawCount;h.fireFrame(510);assert.equal(g.drawCount,count);
        for(let i=0;i<60;i++)run.seek(i*.05);
        assert.equal(h.animationFrames.size,0);
        assert.ok(run.getDiagnostics().pixels<=2073600);
    }
    assert.equal(h.cachedSurfaces.length,2,'photo and cached golden sparkle');assert.deepEqual(h.cachedSurfaces[0].context.drawnSources,[photo]);
    run();run();assert.equal(h.listeners.size+h.animationFrames.size+h.timers.size,0);
    assert.equal(h.cachedSurfaces[0].width,1);
});

test('Curved paths visit the handle, return and wait just once before looping',()=>{
    const {api}=loadEngineHarness();
    const s=api.lightSettings({pattern:'return',startDelay:2,duration:4,curved:true,midX:.2,midY:.9});
    const at=t=>api.lightPose(s,t);
    assert.equal(at(1).alpha,0);
    assert.equal(at(2).x,s.x);assert.equal(at(4).x,s.endX);
    assert.equal(at(3).x,.2);assert.equal(at(3).y,.9);
    assert.equal(at(3).x,at(5).x);assert.equal(at(7).x,at(3).x);
    for(const x of [0,1])for(let i=0;i<=50;i++){
        const point=api.lightPoint({...s,midX:x,midY:1-x},i/50);
        assert.ok(point.x>=0&&point.x<=1&&point.y>=0&&point.y<=1);
    }
    const breathe={...s,pattern:'breathe'};
    assert.ok(api.lightPose(breathe,4).alpha>api.lightPose(breathe,2).alpha);
    assert.equal(api.lightPose({...breathe,continuous:false},6).alpha,0);
    assert.equal(api.lightPose({...s,reverse:true},4).x,s.x);
    assert.equal(api.lightPose(s,0,{},true).alpha,s.power/100);
});

test('Bright spot suggestions reject flat or transparent areas and separate local peaks',()=>{
    const {api}=loadEngineHarness();
    const pixels=new Uint8ClampedArray(64*32*4);
    pixels.fill(255);assert.equal(api.findBrightSpots(pixels,64,32).length,0);
    for(let i=0;i<64*32;i++)pixels[4*i+3]=0;
    assert.equal(api.findBrightSpots(pixels,64,32).length,0);
    for(let i=0;i<64*32;i++){
        if(i%64<4)continue;
        const bright=i===12*64+10||i===20*64+53;
        pixels.set(bright?[245,250,255,255]:[18,21,34,255],i*4);
    }
    const spots=api.findBrightSpots(pixels,64,32);
    assert.equal(spots.length,2);assert.equal(spots[0].x,10.5/64);assert.equal(spots[1].y,20.5/32);
});

test('Five independent masked lights share one scratch layer and stop at the last delayed fade',()=>{
    const h=loadEngineHarness(),g=createContextRecorder();
    const mask=Array(160).fill('10'.repeat(80));
    const config={preset:'gold',imgSrc:'picture',mask,duration:2,continuous:false,
        extraLights:Array.from({length:6},(_,i)=>({preset:'flare',pattern:'sparkles',texture:'dreamy',
            startDelay:i+1,duration:3,mask,continuous:false}))};
    assert.equal(h.api.lightList(config).length,5);
    for(const invalid of [['1','00'],['x'],[null],['1'.repeat(161)],true]){
        assert.equal(h.api.lightSettings({mask:invalid}).mask.length,0);
    }
    const run=h.api.mount({},g,config);h.loadImage(0,8000,6000);
    h.fireFrame(500);const count=h.cachedSurfaces.length;
    assert.equal(count,12);
    assert.ok(run.getDiagnostics().pixels+160*160+6*156*64<=2073600);
    h.fireFrame(6200);assert.equal(h.animationFrames.size,1);
    h.fireFrame(7000);assert.equal(h.animationFrames.size,0);
    assert.equal(h.cachedSurfaces.length,count);
    run();assert.ok(h.cachedSurfaces.every(c=>c.width===1&&c.height===1));
});

test('A start delay and gaps between lights sleep without repainting the image',()=>{
    const h=loadEngineHarness(),g=createContextRecorder();
    const clock={t:0,getTime(){return this.t;},getDuration(){return 14;},isRunning(){return true;}};
    const run=h.api.mount({},g,{imgSrc:'picture',startDelay:3,duration:2,continuous:false,playbackClock:clock,
        extraLights:[{preset:'sun',startDelay:7,duration:2,continuous:false}]});
    h.loadImage(0,8000,6000);
    assert.equal(h.animationFrames.size,0);assert.equal(h.timers.size,1);
    const before=g.drawCount;
    clock.t=1;h.fireTimer();h.fireFrame(1000);assert.equal(g.drawCount,before);
    clock.t=4;h.fireTimer();h.fireFrame(4000);assert.ok(g.drawCount>before);
    clock.t=6;h.fireFrame(6000);const gap=g.drawCount;
    clock.t=6.5;h.fireTimer();h.fireFrame(6500);assert.equal(g.drawCount,gap);
    clock.t=7.5;h.fireTimer();h.fireFrame(7500);assert.ok(g.drawCount>gap);
    clock.t=9;h.fireFrame(9000);assert.equal(h.animationFrames.size+h.timers.size,0);
    run();
});

test('Before and After freezes and restores a running preview at the same time',()=>{
    const h=loadEngineHarness(),g=createContextRecorder();
    let time;
    const run=h.api.mount({},g,{imgSrc:'photo',lightPreview:true,preset:'sun',onLightTime:t=>{time=t;}});
    h.loadImage(0,1000,600);run.play();h.fireFrame(1000);
    run.compare(true);assert.equal(h.animationFrames.size,0);assert.equal(time,1);
    run.compare(false);assert.equal(h.animationFrames.size,1);assert.equal(time,1);
    run();assert.equal(h.animationFrames.size,0);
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

test('Reduced motion, load errors and cancelled work stay idle',()=>{
    for(const preset of ['camera','lightning','flare','gold']){
        const h=loadEngineHarness({reducedMotion:true});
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

test('Light Sweeps & Flares in the Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_FLASH_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-flash-' + Date.now());
    const env = { ...process.env, MOVEMENT_FLASH_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/flash-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /FLASH_BROWSER_OK/); console.log(result.stdout.trim());
});
