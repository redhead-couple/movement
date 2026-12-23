const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const os = require('node:os');
const test = require('node:test');
const vm = require('node:vm');
const { buildPortablePlayerHtml } = require('../desktop/services/portable-project-service.cjs');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');

const applicationRoot = path.resolve(__dirname, '..');
const enginePath = path.join(applicationRoot, 'effects', 'pulses-engine.js');
const makerPath = path.join(applicationRoot, 'effects', 'pulses-maker.html');

function createContextRecorder() {
  return {
    drawCalls: [],
    clearCount: 0,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    filter: 'none',
    save() {},
    restore() {},
    scale() {}, setTransform() {},
    clearRect() { this.clearCount += 1; },
    drawImage(...args) {
      this.drawCalls.push({
        args,
        filter: this.filter,
        alpha: this.globalAlpha,
        composite: this.globalCompositeOperation
      });
    }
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
    + '\n;globalThis.__pulses = {'
    + 'MAX_ANIMATED_PIXELS, MAX_ANIMATED_DIMENSION, TARGET_FPS, MAX_REPEATED_OBJECTS, '
    + 'DEFAULTS, schema, normalizeConfig, calculateCappedSize, calculatePulseEnvelope, mount, rhythmSettings, rhythmPose, pulseDelay, analyzeAudioRhythm, createAudioRhythm};';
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
    api: sandbox.__pulses,
    images,
    animationFrames,
    timers,
    listeners,
    cachedSurfaces,
    document,
    setNow(value) { now = value; },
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

test('Pulses is registered exactly once under Focus & Emphasis', () => {
  const registry = JSON.parse(fs.readFileSync(path.join(applicationRoot, 'effects', 'registry.json'), 'utf8'));
  const registrations = registry.flatMap(group => String(group.engines || '').split(',')
    .map(engine => ({ category: group.Category, engine: engine.trim() })))
    .filter(entry => entry.engine === 'pulses');
  assert.deepEqual(registrations, [{ category: 'Focus & Emphasis', engine: 'pulses' }]);
});

test('normalization, pulse shape, and raster dimensions stay inside deterministic limits', () => {
  const { api } = loadEngineHarness();
  const normalized = api.normalizeConfig({
    startDelay: -5,
    duration: Infinity,
    pulseCount: 99,
    pulseSpeed: 900,
    spacing: -10,
    intensity: 500,
    brightnessBoost: 500,
    opacityBoost: 500
  });

  assert.equal(api.MAX_ANIMATED_PIXELS, 2073600);
  assert.equal(api.MAX_ANIMATED_DIMENSION, 4096);
  assert.equal(api.TARGET_FPS, 30);
  assert.equal(api.MAX_REPEATED_OBJECTS, 0);
  assert.equal(normalized.startDelay, 0);
  assert.equal(normalized.duration, api.DEFAULTS.duration);
  assert.equal(normalized.pulseCount, 12);
  assert.equal(normalized.pulseSpeed, 100);
  assert.equal(normalized.spacing, 0);
  assert.equal(normalized.intensity, 25);
  assert.equal(normalized.brightnessBoost, 40);
  assert.equal(normalized.opacityBoost, 30);

  const size = api.calculateCappedSize(8000, 6000);
  assert.ok(size.width * size.height <= api.MAX_ANIMATED_PIXELS);
  assert.ok(size.width <= api.MAX_ANIMATED_DIMENSION);
  assert.ok(size.height <= api.MAX_ANIMATED_DIMENSION);
  assert.ok(Math.abs((size.width / size.height) - (4 / 3)) < 0.002);

  assert.equal(api.calculatePulseEnvelope(0, api.DEFAULTS), 0);
  assert.equal(api.calculatePulseEnvelope(1, api.DEFAULTS), 0);
  assert.ok(api.calculatePulseEnvelope(0.03, api.DEFAULTS) > 0);
  assert.equal(api.calculatePulseEnvelope(0.24, { ...api.DEFAULTS, spacing: 70 }), 0);
});

test('the engine idles during delay and rests, owns one frame, and returns exactly to base state', () => {
  const harness = loadEngineHarness();
  const canvas = { width: 320, height: 180 };
  const context = createContextRecorder();
  const cleanup = harness.api.mount(canvas, context, {
    imgSrc: 'img/large.jpg',
    startDelay: 1,
    duration: 1,
    pulseCount: 2,
    intensity: 25,
    brightnessBoost: 40,
    opacityBoost: 30
  });

  assert.equal(harness.animationFrames.size, 0, 'image loading must remain idle');
  assert.equal(harness.timers.size, 0);
  harness.loadImage(0, 8000, 6000);
  assert.equal(harness.cachedSurfaces.length, 1, 'the source should be rasterized once');
  assert.ok(canvas.width * canvas.height <= harness.api.MAX_ANIMATED_PIXELS);
  assert.equal(harness.animationFrames.size, 0, 'start delay must not repaint');
  assert.equal(harness.timers.size, 1);

  harness.fireTimer();
  assert.equal(harness.animationFrames.size, 1);
  harness.fireFrame(1000);
  assert.equal(harness.animationFrames.size, 1);
  harness.fireFrame(1010);
  assert.equal(harness.animationFrames.size, 1, 'throttling must retain exactly one scheduled frame');
  harness.fireFrame(1100);
  const energeticDraw = context.drawCalls.at(-1);
  assert.ok(energeticDraw.args[3] > canvas.width, 'pulse must expand around the image center');
  assert.equal(energeticDraw.composite, 'screen');
  assert.ok(energeticDraw.alpha > 0);

  harness.fireFrame(1400);
  assert.equal(harness.animationFrames.size, 0, 'the quiet interval between pulses must not repaint');
  assert.equal(harness.timers.size, 1, 'the next pulse should be armed by one idle timer');
  harness.fireTimer();
  assert.equal(harness.animationFrames.size, 1);
  harness.fireFrame(2000);
  assert.equal(harness.animationFrames.size, 0, 'completed effects must become idle');
  const finalDraw = context.drawCalls.at(-1);
  assert.equal(finalDraw.args[1], 0);
  assert.equal(finalDraw.args[2], 0);
  assert.equal(finalDraw.args[3], canvas.width);
  assert.equal(finalDraw.args[4], canvas.height);
  assert.equal(finalDraw.filter, 'none');
  assert.equal(finalDraw.alpha, 1);
  assert.equal(finalDraw.composite, 'source-over');

  cleanup();
  cleanup();
  assert.equal(harness.listeners.size, 0);
});

test('replay reuses media while simultaneous instances, stale loads, missing media, and reduced motion stay safe', () => {
  const harness = loadEngineHarness();
  const first = harness.api.mount(
    { width: 320, height: 180 },
    createContextRecorder(),
    { imgSrc: 'img/one.jpg', startDelay: 0 }
  );
  const staleImage = harness.images[0];
  const staleOnload = staleImage.onload;
  const second = harness.api.mount(
    { width: 320, height: 180 },
    createContextRecorder(),
    { imgSrc: 'img/two.jpg', startDelay: 0 }
  );
  harness.loadImage(0, 1920, 1080);
  harness.loadImage(1, 1920, 1080);
  assert.equal(harness.animationFrames.size, 2, 'two instances must schedule one frame each');

  first.restart({ intensity: 20, pulseCount: 12 });
  assert.equal(harness.images.length, 2, 'same-source replay must reuse decoded media');
  assert.equal(harness.animationFrames.size, 2, 'restart must replace rather than overlap its loop');
  first();
  first();
  assert.equal(harness.animationFrames.size, 1);
  staleOnload.call(staleImage);
  assert.equal(harness.animationFrames.size, 1, 'late image work must not reactivate disposed instances');
  second();
  assert.equal(harness.animationFrames.size, 0);
  assert.equal(harness.listeners.size, 0);

  const missingHarness = loadEngineHarness();
  const missing = missingHarness.api.mount(
    { width: 320, height: 180 },
    createContextRecorder(),
    { imgSrc: '' }
  );
  assert.equal(missingHarness.animationFrames.size, 0);
  assert.equal(missingHarness.timers.size, 0);
  missing();

  const reducedHarness = loadEngineHarness({ reducedMotion: true });
  const reducedContext = createContextRecorder();
  const reduced = reducedHarness.api.mount(
    { width: 320, height: 180 },
    reducedContext,
    { imgSrc: 'img/reduced.jpg', intensity: 25 }
  );
  reducedHarness.loadImage(0, 1920, 1080);
  assert.equal(reducedHarness.animationFrames.size, 0);
  assert.equal(reducedHarness.timers.size, 0);
  const staticDraw = reducedContext.drawCalls.at(-1);
  assert.equal(staticDraw.args[3], 1920);
  assert.equal(staticDraw.args[4], 1080);
  reduced();
});

test('Pulse & Rhythm exposes manual and synced controls and preserves classic slides',()=>{
  const maker=fs.readFileSync(makerPath,'utf8');
  for(const id of ['presets','start','end','reverse','interval','continuous','startDelay','syncAudio','audioTrack','sensitivity','power','size','advanced','meter',
    'tap','responseMode','audioOffset','continueQuiet','stagger','brushBtn','undoBrush','addPulse','removePulse','pulseSelect'])
    assert.ok(maker.includes('id="'+id+'"'),id);
  assert.match(maker,/runStressCheck/);
  assert.match(maker,/normalizeConfig\(input\)/);
  assert.doesNotMatch(maker,/https?:\/\//);
});

test('local rhythm analysis is compact, seekable and silent outside the audible region',()=>{
  const {api}=loadEngineHarness();
  const samples=new Float32Array(12000*31);
  const clip={numberOfChannels:1,length:samples.length,sampleRate:12000,getChannelData:()=>samples};
  assert.equal(api.analyzeAudioRhythm(clip),null);
  samples.fill(.9,6000,7800);
  const map=api.analyzeAudioRhythm(clip);
  assert.equal(map.chunks.length,2);
  const rhythm=api.createAudioRhythm(JSON.parse(JSON.stringify(map)));
  assert.ok(rhythm.sample(.53).beat>.9);
  assert.equal(rhythm.sample(.1).level,0);
  assert.ok(rhythm.sample(.53).level>.9);
  assert.equal(rhythm.sample(31).level,0);
  assert.equal(api.createAudioRhythm({...map,chunks:['invalid']}),null);
  assert.equal(api.rhythmSettings({syncAudio:true,rhythm:{}}).syncAudio,false);
});

test('shared response modes, offset, looping and silence are deterministic on seek',()=>{
  const {api}=loadEngineHarness(),samples=new Float32Array(24000);
  samples.fill(.2,3600,4400);samples.fill(1,12000,13200);
  const map=api.analyzeAudioRhythm({length:samples.length,sampleRate:12000,numberOfChannels:1,getChannelData:()=>samples});
  const rhythm=api.createAudioRhythm(map);
  const at=(t,responseMode,settings={})=>rhythm.sample(t,{},{responseMode,...settings});
  assert.ok(at(.33,'speech').level>at(.33,'music').level);
  assert.equal(at(.33,'strong').beat,0);
  assert.ok(at(1.04,'strong').beat>.85);
  assert.ok(at(.84,'music',{audioOffset:-200}).level>.9);
  assert.ok(at(1.24,'music',{audioOffset:200}).level>.9);
  assert.equal(at(.05,'music',{audioOffset:200}).level,0);
  assert.ok(rhythm.sample(3.24,{}, {},.2,true).beat>.9);
  assert.equal(at(.33,'strong',{continueQuiet:true}).quiet,0);
  const silent=at(2.1,'music',{continueQuiet:true});
  const s=api.rhythmSettings({interval:1});
  assert.equal(api.rhythmPose(s,2.25,at(2.1,'music')).amount,0);
  assert.ok(api.rhythmPose(s,2.25,silent).amount>0);
  assert.equal(at(-1,'music',{continueQuiet:true}).quiet,1);
});

test('grouped pulses cap layers, validate masks and distribute one cycle',()=>{
  const {api}=loadEngineHarness();
  const s=api.rhythmSettings({interval:2,stagger:'sequence',mask:['111','1'],
    extraPulses:Array(12).fill({preset:'energy',mask:['01'],extraPulses:[{}]}),
    audioOffset:50000,responseMode:'bad'});
  assert.equal(s.extraPulses.length,4);
  assert.equal(s.mask.length,0);
  assert.equal(s.extraPulses[0].mask[0],'01');
  assert.equal(s.extraPulses[0].extraPulses,undefined);
  assert.equal(s.audioOffset,500);
  assert.equal(s.responseMode,'music');
  assert.equal(api.pulseDelay(s,3),1.2);
  s.stagger='alternate';
  assert.equal(api.pulseDelay(s,3),1);
  assert.equal(api.pulseDelay(s,4),0);
  assert.equal(api.rhythmPose(s,.24,null,{},false,1).amount,0);
  assert.ok(api.rhythmPose(s,1.24,null,{},false,1).amount>0);
  s.stagger='together';
  assert.equal(api.pulseDelay(s,3),0);
});

test('heartbeat has a second peak, reverses position and respects the delay and duration',()=>{
  const {api}=loadEngineHarness();
  const s=api.rhythmSettings({x:.2,endX:.9,interval:1,reverse:true,duration:2,startDelay:.2,continuous:false});
  const pose=t=>api.rhythmPose(s,t);
  assert.equal(pose(.15).amount,0);
  assert.ok(Math.abs(pose(.2).x-.9)<.001);
  assert.ok(pose(.32).amount>pose(.56).amount&&pose(.56).amount>.25);
  assert.equal(pose(.44).amount,0);
  assert.equal(pose(2.2).amount,0);
  assert.equal(pose(2.2).x,.2);
});

test('a synced layer follows the selected audio clock and cleans up after a slide',()=>{
  const h=loadEngineHarness(),g=createContextRecorder();
  const samples=new Float32Array(12000);samples.fill(.7,4800,7000);
  const rhythm=h.api.analyzeAudioRhythm({length:12000,sampleRate:12000,numberOfChannels:1,getChannelData:()=>samples});
  let pos=.1;
  const layer=h.api.mount({},g,{pulseVersion:1,preset:'breathing',imgSrc:'image',syncAudio:true,rhythm,audioTrack:-2,
    playbackClock:{getTime:()=>1.9,getAudioTime:(key,duration)=>{assert.equal(key,-2);assert.equal(duration,1);return pos;}}});
  h.loadImage(0,8000,6000);
  const base=g.drawCalls.at(-1).args[3];
  pos=.5;h.fireFrame(200);
  assert.ok(g.drawCalls.at(-1).args[3]>base);
  pos=-1;h.fireFrame(250);assert.equal(g.drawCalls.at(-1).args[3],base);
  assert.ok(layer.inspect().surfacePixels<=2073600);
  layer();layer();assert.equal(h.animationFrames.size+h.listeners.size,0);
});

test('the hot loop uses cached media and portable output includes both layer placements once', () => {
  const engine = fs.readFileSync(enginePath, 'utf8');
  const renderFrame = engine.match(/function renderFrame\(progress\) \{([\s\S]*?)\n    \}\n\n    function scheduleFrame/);
  assert.ok(renderFrame, 'could not inspect renderFrame');
  assert.match(renderFrame[1], /ctx\.drawImage\(cachedSurface/);
  assert.doesNotMatch(renderFrame[1], /new Image|document\.createElement|createRadialGradient|shadowBlur|getImageData/);

  const definition = {
    enabled: true,
    name: 'Pulses',
    engine: 'pulses',
    config: { imgSrc: 'img/example.jpg', pulseCount: 4, intensity: 8 }
  };
  const html = buildPortablePlayerHtml(applicationRoot, {
    schemaVersion: 2,
    title: 'Pulses placement test',
    slides: [{
      background: { src: '', effect: definition },
      foregroundLayers: [{ name: 'Foreground', src: 'img/example.jpg', effect: definition }],
      audioLayers: []
    }]
  });

  assert.equal((html.match(/inlineEngines\["pulses"\]/g) || []).length, 1);
  assert.match(html, /function mount\(canvas, ctx, config\)/);
  assert.match(html, /background[^]*"pulses"/);
  assert.match(html, /foregroundLayers[^]*"pulses"/);
  assert.doesNotMatch(html, /import\(['"]effects\/pulses-engine\.js/);
});

test('the PHP portable exporter inlines Pulses without module syntax', () => {
  const result = spawnSync(
    'php',
    [path.join('tests', 'php', 'pulses-offline-player.test.php')],
    { cwd: applicationRoot, encoding: 'utf8', timeout: 30000 }
  );
  assert.equal(
    result.status,
    0,
    `PHP portable-player test failed.\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`
  );
  assert.match(result.stdout, /PULSES_PHP_PORTABLE_OK/);
});

test('Pulse & Rhythm in the Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_PULSES_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-pulses-' + Date.now());
    const env = { ...process.env, MOVEMENT_PULSES_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/pulses-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /PULSES_BROWSER_OK/); console.log(result.stdout.trim());
});
