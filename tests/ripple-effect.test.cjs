const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { buildPortablePlayerHtml } = require('../desktop/services/portable-project-service.cjs');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');

const applicationRoot = path.resolve(__dirname, '..');
const enginePath = path.join(applicationRoot, 'effects', 'ripple-engine.js');

function registeredEffects() {
  const registry = JSON.parse(fs.readFileSync(path.join(applicationRoot, 'effects', 'registry.json'), 'utf8'));
  return registry.flatMap(group => String(group.engines || '').split(','))
    .map(engine => engine.trim())
    .filter(Boolean);
}

function loadRippleHarness() {
  const images = [];
  const frames = new Map();
  const timeouts = new Map();
  const intervals = new Map();
  let nextId = 1;

  class FakeImage {
    constructor() {
      this.onload = null;
      this.onerror = null;
      this.naturalWidth = 0;
      this.naturalHeight = 0;
      images.push(this);
    }
    set src(value) {
      assert.equal(typeof this.onload, 'function', 'load handlers must be installed before the local image starts loading');
      this._src = value;
    }
    get src() { return this._src; }
  }

  const source = loadEffectEngineSource(enginePath)
    + '\n;globalThis.__ripple = { MAX_ANIMATED_PIXELS, TARGET_FRAME_MS, calculateCanvasSize, rippleWaves, rippleConfig, makeField, displace, mount };';
  const sandbox = {
    Image: FakeImage,
    location: { protocol: 'file:' },
    requestAnimationFrame(callback) {
      const id = nextId++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout(callback, delay) {
      const id = nextId++;
      timeouts.set(id, { callback, delay });
      return id;
    },
    clearTimeout(id) { timeouts.delete(id); },
    setInterval(callback, delay) {
      const id = nextId++;
      intervals.set(id, { callback, delay });
      return id;
    },
    clearInterval(id) { intervals.delete(id); }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { filename: enginePath });
  return { api: sandbox.__ripple, images, frames, timeouts, intervals };
}

function createContextRecorder() {
  return {
    drawCalls: 0,
    arcCalls: 0,
    clearRect() {},
    drawImage() { this.drawCalls += 1; },
    save() {},
    restore() {},
    beginPath() {},
    arc() { this.arcCalls += 1; },
    clip() {},
    translate() {},
    scale() {}
  };
}

test('Ripple is file-safe, capped, throttled, and becomes idle after a finite run', () => {
  const source = fs.readFileSync(enginePath, 'utf8');
  assert.doesNotMatch(source, /getImageData|createImageData|putImageData/);

  const harness = loadRippleHarness();
  const canvas = { width: 300, height: 150 };
  const context = createContextRecorder();
  const cleanup = harness.api.mount(canvas, context, {
    imgSrc: 'img/example.webp',
    count: 1,
    startTime: 0,
    playbackStartDelayMs: 600,
    speed: 15,
    decay: 0.5
  });
  assert.equal(harness.images[0].crossOrigin, undefined, 'file playback must not request CORS mode');
  assert.equal(harness.frames.size, 0, 'the effect must stay idle while media loads');

  harness.images[0].naturalWidth = 5000;
  harness.images[0].naturalHeight = 3000;
  harness.images[0].onload();
  assert.ok(canvas.width * canvas.height <= harness.api.MAX_ANIMATED_PIXELS);
  assert.equal(harness.timeouts.size, 1);
  const timeout = harness.timeouts.values().next().value;
  assert.equal(timeout.delay, 600, 'the ripple must begin after the incoming slide transition');
  harness.timeouts.clear();
  timeout.callback();
  assert.equal(harness.frames.size, 1);

  let timestamp = 40;
  for (let guard = 0; guard < 10 && harness.frames.size; guard += 1) {
    const [id, callback] = harness.frames.entries().next().value;
    harness.frames.delete(id);
    callback(timestamp);
    timestamp += 40;
  }
  assert.equal(harness.frames.size, 0, 'a completed finite ripple must stop scheduling frames');
  assert.ok(context.arcCalls > 0, 'the portable-safe annular distortion must render');
  assert.equal(typeof cleanup, 'function');
  cleanup();
  assert.equal(harness.intervals.size, 0);
});

test('both portable exporters inline Ripple and every registered effect exactly once', () => {
  const engines = registeredEffects();
  const html = buildPortablePlayerHtml(applicationRoot, {
    schemaVersion: 2,
    title: 'Portable effects audit',
    slides: engines.map(engine => ({
      background: {
        src: 'example.webp',
        effect: { engine, config: { imgSrc: 'img/example.webp' } }
      },
      foregroundLayers: []
    }))
  });

  for (const engine of engines) {
    const marker = `inlineEngines[${JSON.stringify(engine)}]`;
    assert.equal(html.split(marker).length - 1, 1, `${engine} was not inlined exactly once`);
  }
  assert.doesNotMatch(html, /^\s*export\s+(?:const|function|\{)/m);

  const php = spawnSync('php', [path.join('tests', 'php', 'ripple-offline-player.test.php')], {
    cwd: applicationRoot,
    encoding: 'utf8'
  });
  assert.equal(php.status, 0, `PHP portable Ripple test failed.\nSTDOUT:\n${php.stdout}\nSTDERR:\n${php.stderr}`);
  assert.match(php.stdout, /RIPPLE_PHP_PORTABLE_OK/);
});

test('Rain gracefully skips its optional luminance read when file-origin policy blocks it', () => {
  const source = fs.readFileSync(path.join(applicationRoot, 'effects', 'rain-engine.js'), 'utf8');
  assert.match(source, /try\s*\{[\s\S]*getImageData[\s\S]*catch\s*\(error\)/);
  assert.match(source, /catch\s*\(error\)\s*\{[\s\S]*luminanceMap\s*=\s*null/);
});

test('the player passes the incoming transition duration to effect engines', () => {
  const runtime = fs.readFileSync(path.join(applicationRoot, 'studio', 'player', 'player-runtime.js'), 'utf8');
  assert.match(runtime, /function effectStartDelayMs\(advancedTransition, transitionName\)/);
  assert.match(runtime, /playbackStartDelayMs:\s*effectStartDelayMs\(advancedTransition, transitionName\)/);
  assert.match(runtime, /transitionName === 'dissolve' \? 1100 : 600/);
});

test('timed points, overlapping fronts, reverse and deterministic rain are bounded',()=>{
  const {rippleConfig,rippleWaves,makeField,displace}=loadRippleHarness().api;
  const point={x:.4,y:.55,size:1,at:1};
  const cfg=rippleConfig({points:[point],duration:6});
  assert.equal(rippleWaves(cfg,.99).count,0);
  const front=rippleWaves(cfg,1.45);
  const opposite=rippleWaves({...cfg,direction:'in'},1.45);
  assert.equal(front.items[0].phase+opposite.items[0].phase,1);
  assert.equal(rippleWaves({...cfg,direction:'alternate',repeat:true,interval:1},2.45).items[0].phase,
    rippleWaves({...cfg,direction:'in'},1.4500000000000002).items[0].phase);
  const field=makeField(960,540);
  displace(field,cfg,front,1.45);
  const before=field.vertices.slice();
  displace(field,cfg,rippleWaves({...cfg,points:[point,point]},1.45),1.45);
  assert.ok(before.some((n,i)=>i%5===2&&Math.abs(n)>.2&&Math.abs(field.vertices[i]-2*n)<1e-5));
  const rain=rippleConfig({rain:true,points:[],repeat:true,density:10,speed:20,duration:12});
  assert.deepEqual(rippleWaves(rain,4),rippleWaves(rain,4));
  assert.notDeepEqual(rippleWaves({...rain,seed:123},4),rippleWaves(rain,4));
  assert.equal(rippleWaves(rain,12).count,0);
  const max=rippleConfig({...rain,points:Array(300).fill(point),interval:0,
      strokes:Array(90).fill({points:Array(400).fill([-1,2])})});
  assert.equal(max.points.length,12);
  assert.equal(max.strokes.length,72);assert.equal(max.strokes[0].points.length,256);
  assert.ok(rippleWaves(max,4).count<=24);
  assert.equal(rippleConfig({...cfg,plannerDuration:12}).points[0].at,2);
});

test('wake timing, depth, natural variation and periodic motion are reproducible',()=>{
  const {rippleConfig,rippleWaves}=loadRippleHarness().api;
  const cfg=rippleConfig({shape:'perspective',horizon:.4,points:[{x:.2,y:.45},{x:.6,y:.9}]});
  const {items}=rippleWaves(cfg,.25);
  assert.ok(items[0].radius<items[1].radius);
  const wake=rippleConfig({points:[],path:[[0,.4],[.1,.4],[1,.4]],duration:8});
  assert.ok(rippleWaves(wake,1).items[0].x<.2);
  assert.ok(rippleWaves(wake,7).items[0].x>.8);
  assert.equal(rippleWaves(wake,8).count,0);
  const generated=rippleConfig({...wake,variation:75,rain:true,seamless:true,seed:6});
  assert.deepEqual(rippleWaves(generated,0),rippleWaves(generated,8));
  assert.deepEqual(rippleWaves(generated,1.5),rippleWaves(generated,9.5));
  assert.notDeepEqual(rippleWaves(generated,1.5),rippleWaves({...generated,variation:0},1.5));
  const limited=rippleConfig({floating:Array(100).fill({points:[[2,-1]]}),path:Array(300).fill([1,2]),
    horizon:2,variation:150,softness:-1,sound:'external.mp3',volume:12345});
  assert.equal(limited.path.length,256);assert.equal(limited.floating.length,72);
  assert.equal(limited.sound,'off');assert.equal(limited.volume,100);
  assert.equal(limited.softness,0);assert.equal(limited.variation,100);assert.equal(limited.horizon,.95);
});

test('Ripple gestures, large images and portable playback without network access', {
    skip: process.env.MOVEMENT_TEST_RIPPLE_BROWSER !== '1'
}, () => {
    const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/ripple-browser.cjs')],
        {env, encoding:'utf8', windowsHide:true, timeout:45000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/RIPPLE_OFFLINE_OK/);
});

test('Ripple opens in the desktop hub, uses slide length plus two seconds and reopens after Apply', {
    skip:process.env.MOVEMENT_TEST_RIPPLE_BROWSER!=='1'
},()=>{
    const fixture=path.join(require('node:os').tmpdir(),'movement-ripple-'+Date.now());
    const env={...process.env,MOVEMENT_RIPPLE_FIXTURE:fixture};delete env.ELECTRON_RUN_AS_NODE;
    const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/ripple-hub.cjs')],
        {env,encoding:'utf8',windowsHide:true,timeout:60000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/RIPPLE_HUB_OK/);
});
