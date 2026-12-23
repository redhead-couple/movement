const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const os = require('node:os');
const {spawnSync}=require('node:child_process');
const { buildPortablePlayerHtml } = require('../desktop/services/portable-project-service.cjs');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');

const applicationRoot = path.resolve(__dirname, '..');
const enginePath = path.join(applicationRoot, 'effects', 'scattered-idea-engine.js');
const makerPath = path.join(applicationRoot, 'effects', 'scattered-idea-maker.html');

function createContextRecorder() {
  return {
    clearCount: 0,
    drawCount: 0,
    save() {},
    restore() {},
    setTransform() {},
    clearRect() { this.clearCount += 1; },
    drawImage() { this.drawCount += 1; },
    translate() {},
    rotate() {}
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
  let now = 0;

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
      const surfaceContext = createContextRecorder();
      const surface = {
        width: 0,
        height: 0,
        getContext() { return surfaceContext; },
        context: surfaceContext
      };
      cachedSurfaces.push(surface);
      return surface;
    }
  };

  const source = loadEffectEngineSource(enginePath)
    + '\n;globalThis.__scatteredIdea = {'
    + 'MAX_ANIMATED_PIXELS, TARGET_FPS, MAX_FRAGMENT_COUNT, DEFAULTS, schema,'
    + 'normalizeConfig, calculateCappedSize, buildFragmentPlan, assemblyCells, assemblySettings, assemblyRank, assemblyPhase, assemblyPose, assemblySamples, fitAssembly, assemblyTail, mount};';

  const sandbox = {
    Image: FakeImage,
    Math,
    Number,
    Object,
    document,
    matchMedia: () => ({ matches: reducedMotion }),
    performance: { now: () => now },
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
    api: sandbox.__scatteredIdea,
    images,
    animationFrames,
    timers,
    listeners,
    cachedSurfaces,
    document,
    setNow(value) { now = value; },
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

function loadImage(image, width, height) {
  image.naturalWidth = width;
  image.naturalHeight = height;
  image.width = width;
  image.height = height;
  assert.equal(typeof image.onload, 'function');
  image.onload();
}

test('Scattered Idea is registered exactly once under Particles & Dispersion', () => {
  const registry = JSON.parse(fs.readFileSync(path.join(applicationRoot, 'effects', 'registry.json'), 'utf8'));
  const registrations = registry.flatMap(group => String(group.engines || '').split(',')
    .map(engine => ({ category: group.Category, engine: engine.trim() })))
    .filter(entry => entry.engine === 'scattered-idea');

  assert.deepEqual(registrations, [{ category: 'Particles & Dispersion', engine: 'scattered-idea' }]);
});

test('engine normalization, fragment count, and capped aspect-ratio surface stay within limits', () => {
  const { api } = loadEngineHarness();
  const normalized = api.normalizeConfig({
    count: 999,
    spread: -2,
    duration: Infinity,
    randomness: null,
    startDelay: 'bad'
  });

  assert.equal(api.MAX_ANIMATED_PIXELS, 2073600);
  assert.equal(api.TARGET_FPS, 30);
  assert.equal(api.MAX_FRAGMENT_COUNT, 120);
  assert.equal(normalized.count, 120);
  assert.equal(normalized.spread, 40);
  assert.equal(normalized.duration, api.DEFAULTS.duration);
  assert.equal(normalized.randomness, api.DEFAULTS.randomness);
  assert.equal(normalized.startDelay, api.DEFAULTS.startDelay);

  const size = api.calculateCappedSize(8000, 6000);
  assert.ok(size.width * size.height <= api.MAX_ANIMATED_PIXELS);
  assert.ok(Math.abs((size.width / size.height) - (4 / 3)) < 0.002);

  const fragments = api.buildFragmentPlan(size.width, size.height, { count: 120, randomness: 0 }, 7);
  assert.equal(fragments.length, 120);
  assert.equal(
    fragments.reduce((area, fragment) => area + fragment.width * fragment.height, 0),
    size.width * size.height,
    'rectangles must cover the cached image without missing cells'
  );
  assert.ok(fragments.every(fragment => fragment.rotation === 0 && fragment.stagger === 0));
});

test('engine stays idle while loading and holding, keeps one frame scheduled, then stops', () => {
  const harness = loadEngineHarness();
  const canvas = { width: 300, height: 150 };
  const ctx = createContextRecorder();
  const cleanup = harness.api.mount(canvas, ctx, {
    imgSrc: 'img/large-source.jpg',
    count: 120,
    startDelay: 1,
    duration: 1
  });

  assert.equal(harness.animationFrames.size, 0);
  assert.equal(harness.timers.size, 0);
  loadImage(harness.images[0], 8000, 6000);
  assert.ok(canvas.width * canvas.height <= harness.api.MAX_ANIMATED_PIXELS);
  assert.equal(harness.cachedSurfaces.length, 1);
  assert.equal(harness.cachedSurfaces[0].width, canvas.width);
  assert.equal(harness.cachedSurfaces[0].height, canvas.height);
  assert.equal(harness.animationFrames.size, 0, 'the intact hold must not repaint');
  assert.equal(harness.timers.size, 1);

  harness.fireTimer();
  assert.equal(harness.animationFrames.size, 1);
  harness.fireFrame(1000);
  assert.equal(harness.animationFrames.size, 1);
  harness.fireFrame(1010);
  assert.equal(harness.animationFrames.size, 1, 'throttled frames must not create a second loop');
  harness.fireFrame(2040);
  assert.equal(harness.animationFrames.size, 0, 'completed effects must remain idle');
  harness.document.hidden = true;
  harness.listeners.get('visibilitychange')();
  harness.document.hidden = false;
  harness.listeners.get('visibilitychange')();
  assert.equal(harness.animationFrames.size, 0, 'visibility changes must not restart a completed effect');

  cleanup();
  cleanup();
  assert.equal(harness.animationFrames.size, 0);
  assert.equal(harness.timers.size, 0);
  assert.equal(harness.listeners.has('visibilitychange'), false);
});

test('cleanup invalidates stale media callbacks and instances do not share frame state', () => {
  const staleHarness = loadEngineHarness();
  const staleCleanup = staleHarness.api.mount(
    { width: 300, height: 150 },
    createContextRecorder(),
    { imgSrc: 'img/stale.jpg', startDelay: 0 }
  );
  const staleCallback = staleHarness.images[0].onload;
  staleHarness.images[0].naturalWidth = 4000;
  staleHarness.images[0].naturalHeight = 3000;
  staleCleanup();
  staleCallback();
  assert.equal(staleHarness.cachedSurfaces.length, 0);
  assert.equal(staleHarness.animationFrames.size, 0);
  assert.equal(staleHarness.timers.size, 0);

  const pendingHarness = loadEngineHarness();
  const pendingCanvas = { width: 300, height: 150 };
  const pendingCleanup = pendingHarness.api.mount(
    pendingCanvas,
    createContextRecorder(),
    { imgSrc: 'img/pending.jpg', count: 20 }
  );
  pendingCleanup.restart({ imgSrc: 'img/pending.jpg', count: 90 });
  pendingCleanup.restart({ imgSrc: 'img/pending.jpg', count: 120 });
  assert.equal(pendingHarness.images.length, 1, 'rapid updates must reuse an in-flight image load');
  loadImage(pendingHarness.images[0], 1920, 1080);
  pendingCleanup();

  const harness = loadEngineHarness();
  const firstCleanup = harness.api.mount(
    { width: 300, height: 150 },
    createContextRecorder(),
    { imgSrc: 'img/one.jpg', startDelay: 0 }
  );
  const secondCleanup = harness.api.mount(
    { width: 300, height: 150 },
    createContextRecorder(),
    { imgSrc: 'img/two.jpg', startDelay: 0 }
  );
  loadImage(harness.images[0], 1920, 1080);
  loadImage(harness.images[1], 1920, 1080);
  assert.equal(harness.animationFrames.size, 2);
  firstCleanup();
  assert.equal(harness.animationFrames.size, 1);
  secondCleanup();
  assert.equal(harness.animationFrames.size, 0);
});

test('reduced-motion and hidden states draw once without running an idle loop', () => {
  const reducedHarness = loadEngineHarness({ reducedMotion: true });
  const reducedContext = createContextRecorder();
  const reducedCleanup = reducedHarness.api.mount(
    { width: 300, height: 150 },
    reducedContext,
    { imgSrc: 'img/reduced.jpg', startDelay: 1 }
  );
  loadImage(reducedHarness.images[0], 1920, 1080);
  assert.ok(reducedContext.drawCount >= 1, 'reduced motion should retain the intact image');
  assert.equal(reducedHarness.timers.size, 0);
  assert.equal(reducedHarness.animationFrames.size, 0);
  reducedCleanup();

  const hiddenHarness = loadEngineHarness({ hidden: true });
  const hiddenCleanup = hiddenHarness.api.mount(
    { width: 300, height: 150 },
    createContextRecorder(),
    { imgSrc: 'img/hidden.jpg', startDelay: 1 }
  );
  loadImage(hiddenHarness.images[0], 1920, 1080);
  assert.equal(hiddenHarness.timers.size, 0);
  assert.equal(hiddenHarness.animationFrames.size, 0);
  hiddenHarness.document.hidden = false;
  hiddenHarness.listeners.get('visibilitychange')();
  assert.equal(hiddenHarness.timers.size, 1, 'the preserved hold should resume when visible');
  hiddenCleanup();
});

test('maker defaults, safe ranges, edit restoration, and debounced single-instance preview match the engine', () => {
  const maker = fs.readFileSync(makerPath, 'utf8');
  const { api } = loadEngineHarness();
  const expectedControls = {
    count: { min: '4', max: '120', step: '1', value: '24' },
    spread: { min: '40', max: '180', step: '5', value: String(api.DEFAULTS.spread) },
    duration: { min: '.1', max: '86400', step: 'any', value: String(api.DEFAULTS.duration) },
    randomness: { min: '0', max: '100', step: '5', value: String(api.DEFAULTS.randomness) },
    startDelay: { min: '0', max: '86400', step: 'any', value: '0' }
  };

  for (const [key, attributes] of Object.entries(expectedControls)) {
    const input = maker.match(new RegExp(`<input[^>]+id=["']${key}["'][^>]*>`));
    assert.ok(input, `missing maker control: ${key}`);
    for (const [attribute, value] of Object.entries(attributes)) {
      assert.match(input[0], new RegExp(`${attribute}=["']${value.replace('.', '\\.')}["']`));
    }
    assert.match(maker, new RegExp(`setControlValue\\(key, normalized\\[key\\]\\)`));
  }

  assert.match(maker, /<details class="group" id="advancedControls">/);
  assert.match(maker, /const PREVIEW_DEBOUNCE_MS = 140/);
  assert.match(maker, /if \(!controller\)\s*\{\s*controller = mount/);
  assert.match(maker, /controller\.restart\(previewConfig\(\)\)/);
  assert.match(maker, /input', \(event\) => \{[\s\S]*?schedulePreview\(\)/);
  assert.match(maker, /loadEditConfig/);
  assert.match(maker, /imgSrc: imageNameRef \|\| savedImageRef/);
  assert.match(maker, /engine: ENGINE/);
});

test('portable player inlines Scattered Idea once for background and foreground placements', () => {
  const definition = {
    enabled: true,
    name: 'Scattered Idea',
    engine: 'scattered-idea',
    config: { imgSrc: 'img/example.jpg', count: 63 }
  };
  const html = buildPortablePlayerHtml(applicationRoot, {
    schemaVersion: 2,
    title: 'Scattered Idea placement test',
    slides: [{
      background: { src: '', effect: definition },
      foregroundLayers: [{ name: 'Foreground', src: 'img/example.jpg', effect: definition }],
      audioLayers: []
    }]
  });

  assert.equal((html.match(/inlineEngines\["scattered-idea"\]/g) || []).length, 1);
  assert.match(html, /function mount\(canvas, ctx, config\)/);
  assert.match(html, /background[^]*scattered-idea/);
  assert.match(html, /foregroundLayers[^]*scattered-idea/);
  assert.doesNotMatch(html, /import\(['"]effects\/scattered-idea-engine\.js/);
});


test('Piece layouts cover the image, stay bounded and share puzzle sockets',()=>{
  const {assemblyCells,assemblySettings}=loadEngineHarness().api;
  for(const shape of ['puzzle','squares','triangles','hexagons','shards']){
    for(const [w,h] of [[1920,817],[800,1200],[4096,10],[200,200]]){
      for(const count of [4,24,47,120]){
        const cells=assemblyCells(w,h,{shape,count});
        assert.ok(cells.length>=1&&cells.length<=120,shape);
        let area=0;
        for(const {vertices:v} of cells){
          assert.ok(v.length>=3);
          for(let i=0;i<v.length;i++){
            const [x,y]=v[i],[u,z]=v[(i+1)%v.length];
            area+=(x*z-y*u)*.5;
          }
        }
        assert.ok(Math.abs(area-w*h)<.001,shape+' '+area);
      }
    }
  }
  const puzzle=assemblyCells(400,400,{shape:'puzzle',count:16});
  assert.equal(puzzle[0].edges[1],-puzzle[1].edges[3]);
  assert.equal(puzzle[0].edges[2],-puzzle[4].edges[0]);
  const c=assemblySettings({count:900,duration:-2,strokes:Array(100).fill({size:432,points:[-1,4]})});
  assert.deepEqual([c.count,c.duration,c.strokes.length,c.strokes[0].size],[120,.1,48,60]);
});
test('Reverse retraces each path and one-at-a-time movement has one active piece',()=>{
  const {assemblySettings,assemblyPose}=loadEngineHarness().api;
  const p={x:120,y:180,dx:-50,dy:-320,spin:.4};
  for(const motion of ['smooth','gravity','magnetic','float','flip','spin','explosion']){
    const c=assemblySettings({progressive:true,motion});
    let active=0;
    for(let i=0;i<8;i++){
      const a={},b={};
      const t=assemblyPose(c,p,i,8,.4375,600,a);
      assemblyPose({...c,mode:'scatter'},p,i,8,.5625,600,b);
      assert.deepEqual(a,b);if(t>0&&t<1)active++;
    }
    assert.equal(active,1);
  }
});
test('Fit to slide reserves time for the optional fade, including on short slides',()=>{
  const {assemblySettings,fitAssembly,assemblyTail}=loadEngineHarness().api;
  for(const mode of ['assemble','scatter']){
    for(const keepCompleted of [true,false]){
      const c=assemblySettings({mode,fitSlide:true,startDelay:.7,keepCompleted});
      for(const slide of [1,2.73,8,99]){
        c.duration=fitAssembly(c,slide);
        const tail=assemblyTail(c);
        assert.ok(Math.abs(c.startDelay+c.duration+tail-slide)<.000001);
        assert.equal(tail>0,mode==='assemble'&&!keepCompleted);
        assert.ok(tail<=1);
      }
    }
  }
});
test('Assembly order is spatial, deterministic and independent of the movement direction',()=>{
  const {assemblyRank,assemblySettings}=loadEngineHarness().api;
  const rank=(order,x,y)=>assemblyRank(order,x,y,100,100,25,.37);
  assert.equal(rank('random',50,50),.37);
  assert.ok(rank('left',15,75)<rank('left',95,25));
  assert.ok(rank('top',75,15)<rank('top',25,95));
  for(const order of ['center','spiral'])assert.ok(rank(order,50,50)<rank(order,85,85));
  assert.ok(rank('outside',50,50)>rank('outside',95,95));
  const c=assemblySettings({lastStrokes:[{points:[-3,9],size:300}],finish:'unknown',order:'unknown',finalDelay:12});
  assert.deepEqual([c.finalDelay,c.finish,c.order,c.lastStrokes[0].size],[5,'none','random',60]);
  assert.deepEqual([...c.lastStrokes[0].points],[0,1]);
  const old=assemblySettings({assemblyVersion:1});
  assert.deepEqual([old.board,old.depth,old.lastStrokes.length,old.finalDelay,old.finish],[false,false,0,0,'none']);
});
test('Pause separates the last group, mirrors on reverse and fits with the finishing accent',()=>{
  const {assemblySettings,assemblyPhase}=loadEngineHarness().api;
  for(const progressive of [true,false]){
    const c=assemblySettings({duration:6,finalDelay:2,progressive});
    const a=assemblyPhase(c,.55,12,4),b=assemblyPhase(c,.69,12,4);
    assert.deepEqual(a,b);
    assert.deepEqual([a.split,a.early,a.last,a.pause,a.settled],[8,1,0,2,8]);
    assert.equal(assemblyPhase(c,.75,12,0).split,11);
    for(const finish of ['sparkle','glow','click','none']){
      c.finish=finish;
      for(const t of [0,.125,.5,.625,.875,1]){
        const p=assemblyPhase(c,t,12,4);
        const reverse=assemblyPhase({...c,mode:'scatter'},1-t,12,4);
        assert.ok(Math.abs(p.pauseStart+reverse.pauseStart+p.pause-c.duration)<1e-8);
        assert.deepEqual({...p},{...reverse,pauseStart:p.pauseStart});
      }
      assert.equal(assemblyPhase(c,1,12,4).done,true);
      if(finish!=='none')assert.equal(assemblyPhase(c,.999,12,4).done,true);
      assert.ok(assemblyPhase({...c,duration:.25},.5,3,0).pause<.2);
    }
  }
});
test('Four new motions have distinct intermediate poses and settle on the same face',()=>{
  const {assemblyPose,assemblySettings}=loadEngineHarness().api;
  const tile={x:15,y:10,dx:50,dy:70,spin:-.32};
  const poses=new Set();
  for(const motion of ['smooth','spin','float','flip','explosion']){
    const c=assemblySettings({motion}),out={};
    assemblyPose(c,tile,0,1,.25,200,out);
    poses.add(JSON.stringify(out));
    if(motion==='flip')assert.ok(out.back&&out.sx<1);
    assemblyPose(c,tile,0,1,1,200,out);
    assert.ok(Math.abs(out.x-15)<1e-8&&Math.abs(out.y-10)<1e-8&&Math.abs(out.angle)<1e-8);
    assert.ok(!out.back&&out.sx===1&&out.sy===1);
  }
  assert.equal(poses.size,5);
});
test('Four offline sounds are distinct and bounded',()=>{
  const {assemblySamples}=loadEngineHarness().api;
  const lengths=new Set();
  for(const name of ['click','fall','glass','magic']){
    const samples=assemblySamples(name);
    assert.ok(samples.some(x=>x>.05)&&samples.every(x=>Number.isFinite(x)&&Math.abs(x)<=1));
    lengths.add(samples.length);
  }
  assert.equal(lengths.size,4);
});
test('Assemble & Scatter in the Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_ASSEMBLY_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-assembly-' + Date.now());
    const env = { ...process.env, MOVEMENT_ASSEMBLY_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/assembly-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /ASSEMBLY_BROWSER_OK/); console.log(result.stdout.trim());
});
