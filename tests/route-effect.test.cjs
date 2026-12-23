const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');

const applicationRoot = path.resolve(__dirname, '..');
const enginePath = path.join(applicationRoot, 'effects', 'route-engine.js');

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
    setTransform() {}, scale() {},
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

function loadEngineHarness({ hidden = false, reducedMotion = false, AudioContext } = {}) {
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
    + '\n;globalThis.__expressions = {expressionSize,expressionPlan,expressionSettings,expressionPosition,expressionText,editRoute,EXPRESSION_PRESETS,GROUP_STYLES,mount};';
  const sandbox = {
    Date, AudioContext,
    Float32Array,
    Path2D: class Path2D {},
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
    api: sandbox.__expressions,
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

test('Original Route keeps its renderer and editing transfers the old symbol, movement and timing',()=>{
  const h=loadEngineHarness(),ctx=createContextRecorder(),canvas={};
  const old={symbol:'?',count:12,shape:'spiral',duration:3,startDelay:.2,speed:2,color:'#ff7700',size:81,opacity:.7,spread:.6};
  const stop=h.api.mount(canvas,ctx,old);
  h.setNow(1000);h.fireFrame(1000);assert.ok(ctx.textCount>0&&ctx.textCount<=12);
  stop();assert.equal(h.animationFrames.size,0);
  const c=h.api.editRoute(old);assert.equal(c.size,15);
  for(const key of ['symbol','shape','count','duration','startDelay','speed','color','opacity','spread'])assert.equal(c[key],old[key]);
  assert.equal(c.kind,'text');assert.equal(c.outline,false);assert.deepEqual(h.api.editRoute(c),c);
});
test('Text preserves words, numbers, combining marks, flags and joined emoji',()=>{
  const {expressionText,expressionSettings}=loadEngineHarness().api;
  const text='Yes! 42 🎵 שלום';
  assert.equal(expressionText(text),text);
  for(const char of ['🧑‍🚀','🇫🇷','e\u0301','💕']){
    const value='x'.repeat(23)+char;
    assert.equal(expressionSettings({kind:'text',symbol:value+'a'}).symbol,value);
  }
  assert.equal(expressionSettings({preset:'constructor',color:'url(bad)'}).preset,'question');
});
test('All reactions and motion styles use deterministic, bounded poses and capped surfaces',()=>{
  const h=loadEngineHarness(),api=h.api;
  assert.equal(Object.keys(api.EXPRESSION_PRESETS).length,12);
  const size=api.expressionSize(8000,6000);
  assert.ok(size.width*size.height<=860000&&Math.abs(size.width/size.height-4/3)<.01);
  for(const preset of Object.keys(api.EXPRESSION_PRESETS)){
    const canvas={},ctx=createContextRecorder();
    const stop=api.mount(canvas,ctx,{...api.expressionSettings({preset}),imgSrc:'img/test.png'});
    h.loadImage(h.images.length-1,8000,6000);h.fireFrame(1000);
    assert.ok(stop.getDiagnostics().pixels<=2073600);
    assert.equal(h.animationFrames.size,1);
    h.document.hidden=true;h.listeners.get('visibilitychange')();assert.equal(h.animationFrames.size,0);
    h.document.hidden=false;h.listeners.get('visibilitychange')();assert.equal(h.animationFrames.size,1);
    stop();stop();assert.equal(h.animationFrames.size+h.timers.size+h.listeners.size,0);
  }
  for(const shape of ['wiggle','shake','pulse','bounce','pop','float',...api.GROUP_STYLES]){
    const c=api.expressionSettings({count:500,shape,spread:9,opacity:5,x:-1,y:3});
    assert.equal(c.count,96);assert.equal(c.spread,2);assert.equal(c.x,0);assert.equal(c.y,1);
    const pose=t=>api.expressionPosition(c,7,t,800,600,{});
    const a=pose(1.25);pose(2.3);assert.deepEqual(a,pose(1.25));
    assert.notDeepEqual(pose(.17),api.expressionPosition({...c,reverse:true},7,.17,800,600,{}),shape);
    assert.ok(a.alpha>=0&&a.alpha<=1&&Number.isFinite(a.x+a.y+a.angle+a.scale));
  }
});
test('Two decoded images are reused, missing custom art falls back and stale loads stay idle',()=>{
  const h=loadEngineHarness(),ctx=createContextRecorder();
  const cfg=h.api.expressionSettings({kind:'custom',shape:'cloud',count:999});
  const urls=['img/base.png','img/symbol.png'];
  const settings={...cfg,imgSrc:urls[0],imgSrc2:urls[1]};
  const stop=h.api.mount({},ctx,settings),late=h.images[0].onload;
  stop();late();assert.equal(h.animationFrames.size,0);assert.equal(h.images[1].onload,null);
  const decoded=new Map(urls.map(url=>[url,{naturalWidth:8000,naturalHeight:6000}]));
  const live=h.api.mount({},ctx,{...settings,preloadedImages:decoded});
  h.fireFrame(1100);
  assert.ok(live.getDiagnostics().pixels<=2073600);assert.equal(h.images.length,2);
  assert.ok(ctx.drawCount<100);live();
  let error;
  const fallback=h.api.mount({},ctx,{...settings,onError:custom=>{error=custom;}});
  h.loadImage(2,400,300);h.images[3].onerror();assert.equal(error,true);fallback();
});
test('Delay, end hold and fade are independent of the motion speed',()=>{
  for(const keepFinal of [true,false]){
    const h=loadEngineHarness(),ctx=createContextRecorder();
    const stop=h.api.mount({},ctx,{expressionVersion:1,startDelay:2,duration:1,mode:'once',speed:4,keepFinal});
    assert.equal(ctx.drawCount,1);assert.equal(h.timers.size,1);
    h.fireTimer();h.fireFrame(2450);assert.equal(ctx.drawCount,3);
    h.fireFrame(3200);assert.equal(ctx.drawCount,keepFinal?5:4);assert.equal(h.animationFrames.size,0);stop();
  }
});
test('Reduced motion presents a still frame',()=>{
  const h=loadEngineHarness({reducedMotion:true});
  const stop=h.api.mount({},createContextRecorder(),{expressionVersion:1});
  assert.equal(h.animationFrames.size+h.timers.size,0);stop();
});
test('Continuous playback waits for slide metadata and only uses manual duration when requested',()=>{
  for(const follow of [true,false]){
    const h=loadEngineHarness();let now=3,length=null;
    const clock={isRunning:()=>true,getTime:()=>now,getDuration:()=>length};
    const stop=h.api.mount({},createContextRecorder(),{expressionVersion:1,mode:'continuous',keepUntilSlideEnd:follow,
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

test('Sequences fit the slide and still support simultaneous and overlapping reactions',()=>{
  const {expressionPlan,expressionSettings}=loadEngineHarness().api;
  const story={startDelay:1,duration:6,extra:[{preset:'idea'},{preset:'yes'}]};
  const times=c=>Array.from(expressionPlan(c),s=>[s.begin,s.finish,s.hold]);
  assert.deepEqual(times(story),[[0,2,false],[2,4,false],[4,6,true]]);
  assert.deepEqual(times({...story,arrangement:'together'}),Array(3).fill([0,6,true]));
  assert.deepEqual(times({...story,arrangement:'manual',until:2,extra:[{at:1,until:5},{at:4}]}),
    [[0,2,false],[1,5,false],[4,6,true]]);
  const plan=expressionPlan({...story,extra:Array(40).fill({shape:'spiral',count:500}),arrangement:'together'});
  assert.equal(plan.length,8);assert.ok(plan.every(s=>s.count<=12));
  const c=expressionSettings({symbol:'🧑‍🚀'.repeat(28),style:'speech',tipX:9,tipY:-2});
  assert.equal(c.symbol,'🧑‍🚀'.repeat(28));assert.equal(c.tipX,1);assert.equal(c.tipY,0);
});
test('A settled expression waits without repainting and a timed exit clears the last frame',()=>{
  const h=loadEngineHarness(),ctx=createContextRecorder();
  const stop=h.api.mount({},ctx,{expressionVersion:1,mode:'once',duration:4,settle:true,exit:'disappear'});
  h.fireFrame(900);assert.equal(h.animationFrames.size,0);assert.equal(h.timers.size,1);
  const n=ctx.drawCount;
  h.fireTimer();h.fireFrame(4010);assert.equal(ctx.drawCount,n+1);assert.equal(stop.getDiagnostics().playing,false);
  stop();
});
test('All styles reuse bounded tiles even with eight overlapping captions and one shared picture',()=>{
  const h=loadEngineHarness(),ctx=createContextRecorder();
  const extra=Array.from({length:7},(_,i)=>({kind:'text',symbol:'A long expression '.repeat(4),style:['thought','speech','comic'][i%3]}));
  const opts={expressionVersion:1,kind:'custom',imgSrc:'base',imgSrc2:'picture',extra,arrangement:'together',expressionPreview:true};
  const stop=h.api.mount({},ctx,opts);
  h.loadImage(0,4000,3000);h.loadImage(1,3000,3000);
  const count=h.cachedSurfaces.length;
  stop.seek(1);stop.seek(2);stop.edit(opts,3);
  assert.equal(h.cachedSurfaces.length,count);
  assert.ok(stop.getDiagnostics().pixels<=2073600);
  stop();assert.ok(h.cachedSurfaces.every(s=>s.width===1));
});
test('Offline sounds play once per entrance. Editing, seeking and disabled sounds stay silent',()=>{
  const notes=[];let closed=0;
  const param={setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}};
  class FakeAudio {
    constructor(){this.currentTime=0;}
    createOscillator(){return {frequency:param,connect(){},disconnect(){},start(t){notes.push(t);},stop(){}};}
    createGain(){return {gain:param,connect(){},disconnect(){}};}
    async close(){closed++;}
  }
  const h=loadEngineHarness({AudioContext:FakeAudio});
  const opts={expressionVersion:1,expressionPreview:true,duration:4,
      sound:'pop',extra:[{sound:'bell'},{sound:'success'},{sound:'surprise'}]};
  const stop=h.api.mount({},createContextRecorder(),opts);
  stop.restart(opts);stop.seek(1.1);stop.edit(opts,2);assert.deepEqual(notes,[]);
  stop.restart(opts,true);assert.equal(notes.length,1);
  h.fireFrame(1100);h.fireFrame(1500);assert.equal(notes.length,3);
  h.fireFrame(2100);assert.equal(notes.length,6);
  h.fireFrame(3100);assert.equal(notes.length,8);
  stop.seek(.2);stop.seek(2.1);stop.listen({sound:'off'});assert.equal(notes.length,8);
  stop();stop();assert.equal(closed,1);
});

test('Symbols & Expressions in the Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_SYMBOLS_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-symbols-' + Date.now());
    const env = { ...process.env, MOVEMENT_SYMBOLS_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/symbols-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /SYMBOLS_BROWSER_OK/); console.log(result.stdout.trim());
});
