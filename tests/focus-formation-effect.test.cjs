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
const enginePath = path.join(applicationRoot, 'effects', 'focus-formation-engine.js');
const makerPath = path.join(applicationRoot, 'effects', 'focus-formation-maker.html');

function createContextRecorder() {
  return {
    clearCount: 0,
    drawCount: 0,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    save() {},
    restore() {},
    scale() {}, translate() {}, fillRect() {}, setTransform() {},
    clearRect() { this.clearCount += 1; },
    drawImage() { this.drawCount += 1; },
    beginPath() {},
    arc() {},
    fill() {},
    createRadialGradient() {
      return { addColorStop() {} };
    }
  };
}

function loadEngineHarness({ hidden = false, reducedMotion = false } = {}) {
  const animationFrames = new Map();
  const timers = new Map();
  const listeners = new Map();
  const cachedSurfaces = [];
  let nextFrameId = 1;
  let nextTimerId = 1;
  let now = 0;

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
        getContext() { return context; },
        context
      };
      cachedSurfaces.push(surface);
      return surface;
    }
  };

  const source = loadEffectEngineSource(enginePath)
    + '\n;globalThis.__focusFormation = {'
    + 'MAX_TOTAL_SURFACE_PIXELS, SPRITE_CELL_SIZE, SPRITE_VARIANT_COUNT, '
    + 'SPRITE_ATLAS_PIXELS, MAX_ANIMATED_PIXELS, TARGET_FPS, MAX_ORB_COUNT, '
    + 'DEFAULTS, schema, normalizeConfig, calculateCappedSize, buildOrbPlan, energySettings, energySources, formationAmount, energySeeds, energyCenter, energyLength, mount};';

  const sandbox = {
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
    api: sandbox.__focusFormation,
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

test('Focus Formation is registered exactly once under Particles & Dispersion', () => {
  const registry = JSON.parse(fs.readFileSync(path.join(applicationRoot, 'effects', 'registry.json'), 'utf8'));
  const registrations = registry.flatMap(group => String(group.engines || '').split(',')
    .map(engine => ({ category: group.Category, engine: engine.trim() })))
    .filter(entry => entry.engine === 'focus-formation');

  assert.deepEqual(registrations, [{ category: 'Particles & Dispersion', engine: 'focus-formation' }]);
});

test('normalization, orb count, and all canvas surfaces remain inside deterministic limits', () => {
  const { api } = loadEngineHarness();
  const normalized = api.normalizeConfig({
    startDelay: -3,
    duration: Infinity,
    randomness: 900,
    size: 1000,
    count: 500,
    destination: { x: -1, y: 4 }
  });

  assert.equal(api.MAX_TOTAL_SURFACE_PIXELS, 2073600);
  assert.equal(api.TARGET_FPS, 30);
  assert.equal(api.MAX_ORB_COUNT, 96);
  assert.equal(normalized.startDelay, 0);
  assert.equal(normalized.duration, api.DEFAULTS.duration);
  assert.equal(normalized.randomness, 100);
  assert.equal(normalized.size, 72);
  assert.equal(normalized.count, 96);
  assert.equal(normalized.destination.x, 0.02);
  assert.equal(normalized.destination.y, 0.98);

  const size = api.calculateCappedSize(8000, 6000);
  assert.ok(size.width * size.height <= api.MAX_ANIMATED_PIXELS);
  assert.ok(size.width * size.height + api.SPRITE_ATLAS_PIXELS <= api.MAX_TOTAL_SURFACE_PIXELS);
  assert.ok(Math.abs((size.width / size.height) - (4 / 3)) < 0.002);

  const plan = api.buildOrbPlan(size.width, size.height, { count: 96, randomness: 0, destination: { x: 0.5, y: 0.5 } }, 7);
  assert.equal(plan.length, 96);
  assert.ok(plan.every(orb => orb.radiusScale === 1 && orb.speed === 1));
  assert.equal(
    Array.from(plan, orb => orb.spriteIndex).slice(0, 7).join(','),
    '0,1,2,3,4,5,0'
  );
});

test('the engine holds without repainting, schedules one frame, then becomes idle', () => {
  const harness = loadEngineHarness();
  const canvas = { width: 300, height: 150 };
  const context = createContextRecorder();
  const cleanup = harness.api.mount(canvas, context, {
    count: 96,
    startDelay: 1,
    duration: 1
  });

  assert.equal(harness.cachedSurfaces.length, 1);
  assert.equal(
    harness.cachedSurfaces[0].width * harness.cachedSurfaces[0].height,
    harness.api.SPRITE_ATLAS_PIXELS
  );
  assert.ok(canvas.width * canvas.height <= harness.api.MAX_ANIMATED_PIXELS);
  assert.equal(harness.animationFrames.size, 0, 'the start hold must remain idle');
  assert.equal(harness.timers.size, 1);

  harness.fireTimer();
  assert.equal(harness.animationFrames.size, 1);
  harness.fireFrame(1000);
  assert.equal(harness.animationFrames.size, 1);
  harness.fireFrame(1010);
  assert.equal(harness.animationFrames.size, 1, 'throttling must keep exactly one frame scheduled');
  harness.fireFrame(2040);
  assert.equal(harness.animationFrames.size, 0, 'a completed burst must stay idle');

  cleanup();
  cleanup();
  assert.equal(harness.animationFrames.size, 0);
  assert.equal(harness.timers.size, 0);
  assert.equal(harness.listeners.has('visibilitychange'), false);
});

test('reduced motion, hidden state, restart, and simultaneous instances stay bounded', () => {
  const reducedHarness = loadEngineHarness({ reducedMotion: true });
  const reducedContext = createContextRecorder();
  const reducedCleanup = reducedHarness.api.mount(
    { width: 1920, height: 1080 },
    reducedContext,
    { count: 96, startDelay: 1 }
  );
  assert.ok(reducedContext.drawCount > 0, 'reduced motion should draw one calm static arrangement');
  assert.equal(reducedHarness.timers.size, 0);
  assert.equal(reducedHarness.animationFrames.size, 0);
  reducedCleanup();

  const hiddenHarness = loadEngineHarness({ hidden: true });
  const hiddenCleanup = hiddenHarness.api.mount(
    { width: 1920, height: 1080 },
    createContextRecorder(),
    { startDelay: 1 }
  );
  assert.equal(hiddenHarness.timers.size, 0);
  assert.equal(hiddenHarness.animationFrames.size, 0);
  hiddenHarness.document.hidden = false;
  hiddenHarness.listeners.get('visibilitychange')();
  assert.equal(hiddenHarness.timers.size, 1, 'the preserved delay should resume when visible');
  hiddenCleanup();

  const harness = loadEngineHarness();
  const firstCleanup = harness.api.mount(
    { width: 1920, height: 1080 },
    createContextRecorder(),
    { startDelay: 0 }
  );
  const secondCleanup = harness.api.mount(
    { width: 1920, height: 1080 },
    createContextRecorder(),
    { startDelay: 0 }
  );
  assert.equal(harness.animationFrames.size, 2, 'two instances must own one frame each');
  firstCleanup.restart({ count: 96, destination: { x: 0.2, y: 0.8 } });
  assert.equal(harness.animationFrames.size, 2, 'restart must replace, not overlap, its frame');
  firstCleanup();
  assert.equal(harness.animationFrames.size, 1);
  secondCleanup();
  assert.equal(harness.animationFrames.size, 0);
});

test('Particles & Energy has one editor for all styles and classic controls',()=>{
  const maker=fs.readFileSync(makerPath,'utf8');
  for(const id of ['presets','classicFields','kind','shape','power','start','end','reverse','continuous','repeats',
      'startDelay','duration','syncAudio','audioTrack','sensitivity','size','brushBtn','undoBrush','img2Input','palette','glow'])
    assert.ok(maker.includes('id="'+id+'"'),id);
  assert.match(maker,/normalizeConfig\(input\)/);
  assert.match(maker,/runStressCheck/);
  assert.doesNotMatch(maker,/https?:\/\//);
});

test('six presets and five shapes use bounded deterministic paths and reversible centers',()=>{
  const {api}=loadEngineHarness();
  const shapes=new Set();
  for(const preset of ['gather','scatter','orbit','vortex','floating','shape']){
    for(const shape of ['heart','circle','infinity','butterfly','star']){
      const s=api.energySettings({preset,shape,count:100000,mask:['01','1'],reverse:true,x:.2,endX:.8,
        startDelay:2,duration:3,continuous:false,repeats:4});
      assert.equal(s.preset,preset);
      assert.equal(s.mask.length,0);assert.equal(s.count,96);
      assert.equal(api.energyLength(s),14);
      assert.ok(Math.abs(api.energyCenter(s,0).x-.8)<.001);
      assert.ok(Math.abs(api.energyCenter(s,1).x-.2)<.001);
      const seeds=api.energySeeds(s);assert.deepEqual(seeds,api.energySeeds(s));
      assert.ok(seeds.every(p=>Number.isFinite(p.tx+p.ty)&&p.cell>=0&&p.cell<8));
      if(preset==='shape')shapes.add(JSON.stringify(seeds.map(p=>p.tx)));
    }
  }
  assert.equal(shapes.size,5);
  assert.equal(api.energySettings({preset:'__proto__',kind:'bad'}).preset,'gather');
});

test('up to five independent fields share one bounded particle budget and audio response',()=>{
  const {api}=loadEngineHarness();
  const many=api.energySettings({count:96,bursts:true,responseMode:'speech',duration:2,gravity:-200,
    extraSources:Array.from({length:9},(_,i)=>({count:i?96:8,wind:999,trail:101,twinkle:-3,
      holdSeconds:30,extraSources:[{}],duration:800,acceleration:-101,turbulence:200}))});
  const group=api.energySources(many);
  assert.equal(group.length,5);
  assert.equal(group.reduce((n,s)=>n+s.count,0),96);
  assert.ok(group.every(s=>s.count>=8&&s.duration===2&&s.responseMode==='speech'));
  assert.ok(group.reduce((n,s)=>n+s.burstCount,0)<=24);
  assert.equal(group[0].gravity,-100);
  assert.equal(group[1].wind,100);
  assert.equal(group[1].trail,100);
  assert.equal(group[1].twinkle,0);
  assert.equal(group[1].acceleration,-100);
  assert.equal(group[1].turbulence,100);
  assert.equal(group[1].holdSeconds,1.8);
  assert.ok(!Object.hasOwn(group[1],'extraSources'));
  assert.deepEqual(api.energySeeds(group[2]),api.energySeeds(group[2]));
  assert.notEqual(api.energySeeds(group[2])[0].spin,api.energySeeds(group[3])[0].spin);
});

test('drawn and traced shapes use only supplied points, reject malformed outlines and hold for the requested time',()=>{
  const {api}=loadEngineHarness();
  for(const shape of ['image','draw']){
    const s=api.energySettings({shape,preset:'shape',outline:[[-1,0],[1,0]],duration:4,holdSeconds:2});
    const seeds=api.energySeeds(s);
    assert.ok(seeds.every(p=>Math.abs(p.tx)===1&&p.ty===0));
    assert.equal(api.formationAmount(s,.25,0),1);
    assert.equal(api.formationAmount(s,.75,1),1);
    assert.equal(api.formationAmount(s,.875,1),.5);
    assert.equal(api.formationAmount(s,1,0),0);
    assert.equal(api.formationAmount({...s,holdToEnd:true},1,1),1);
    for(const outline of [null,[[0,0]],[[0,0],[1,NaN]],[[0,0],[2,0]],Array(241).fill([0,0])])
      assert.equal(api.energySettings({...s,outline}).outline.length,0);
  }
});

test('a held shape survives the other sources and stops scheduling at slide end',()=>{
  const h=loadEngineHarness(),ctx=createContextRecorder();
  const s=h.api.energySettings({preset:'gather',duration:2,continuous:false,count:8,
    extraSources:[{kind:'orb',preset:'shape',holdToEnd:true,count:10}]});
  const layer=h.api.mount({width:960,height:540},ctx,{...s,playbackClock:{getDuration:()=>8,getTime:t=>t/1000}});
  const before=ctx.drawCount;
  h.fireFrame(5000);
  assert.equal(ctx.drawCount-before,11);
  assert.ok(layer.inspect().playing);
  h.fireFrame(8000);
  assert.equal(h.animationFrames.size,0);
  assert.equal(layer.inspect().playing,false);
  layer();
});

test('cached energy atlas, frame scheduling and disposal stay bounded',()=>{
  const h=loadEngineHarness(),g=createContextRecorder(),canvas={width:1920,height:1080};
  const s=h.api.energySettings({count:96,preset:'gather'});
  const layer=h.api.mount(canvas,g,{...s,energyPreview:true});
  for(let i=0;i<30;i++){layer.update({...s,size:i+10});layer.play();layer.seek(.1*i);}
  assert.ok(layer.inspect().surfacePixels<=2073600);
  assert.equal(layer.inspect().count,96);
  assert.equal(h.cachedSurfaces.length,2);
  layer.play();layer.play();assert.equal(h.animationFrames.size,1);
  layer();layer();assert.equal(h.animationFrames.size+h.listeners.size+h.timers.size,0);
  assert.equal(layer.inspect().surfacePixels,0);
});

test('the hot loop draws cached sprites and portable output includes both layer placements', () => {
  const engine = fs.readFileSync(enginePath, 'utf8');
  const renderFrame = engine.match(/function renderFrame\(progress\) \{([\s\S]*?)\n    \}\n\n    function scheduleFrame/);
  assert.ok(renderFrame, 'could not inspect renderFrame');
  assert.match(renderFrame[1], /ctx\.drawImage\(\s*atlas/);
  assert.doesNotMatch(renderFrame[1], /createRadialGradient|shadowBlur|new Array|\.map\(|\.filter\(/);

  const definition = {
    enabled: true,
    name: 'Focus Formation',
    engine: 'focus-formation',
    config: { count: 48, destination: { x: 0.5, y: 0.5 } }
  };
  const html = buildPortablePlayerHtml(applicationRoot, {
    schemaVersion: 2,
    title: 'Focus Formation placement test',
    slides: [{
      background: { src: '', effect: definition },
      foregroundLayers: [{ name: 'Foreground', src: '', effect: definition }],
      audioLayers: []
    }]
  });

  assert.equal((html.match(/inlineEngines\["focus-formation"\]/g) || []).length, 1);
  assert.match(html, /function mount\(canvas, ctx, config\)/);
  assert.match(html, /background[^]*focus-formation/);
  assert.match(html, /foregroundLayers[^]*focus-formation/);
  assert.doesNotMatch(html, /import\(["']effects\/focus-formation-engine\.js/);
});

test('the online PHP exporter inlines Focus Formation without module syntax', () => {
  const result = spawnSync(
    'php',
    [path.join('tests', 'php', 'focus-formation-offline-player.test.php')],
    { cwd: applicationRoot, encoding: 'utf8', timeout: 30000 }
  );

  assert.equal(
    result.status,
    0,
    `PHP portable-player test failed.\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`
  );
  assert.match(result.stdout, /FOCUS_FORMATION_PHP_PORTABLE_OK/);
});

test('Particles & Energy in the Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_ENERGY_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-energy-' + Date.now());
    const env = { ...process.env, MOVEMENT_ENERGY_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/energy-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /ENERGY_BROWSER_OK/); console.log(result.stdout.trim());
});
