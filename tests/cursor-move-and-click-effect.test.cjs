const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { buildPortablePlayerHtml } = require('../desktop/services/portable-project-service.cjs');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');

const applicationRoot = path.resolve(__dirname, '..');
const enginePath = path.join(applicationRoot, 'effects', 'cursor-move-and-click-engine.js');
const makerPath = path.join(applicationRoot, 'effects', 'cursor-move-and-click-maker.html');

function createContextRecorder() {
  return {
    drawCalls: [],
    arcs: [],
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    save() {}, restore() {}, setTransform() {}, clearRect() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    bezierCurveTo() {}, fill() {}, stroke() {}, translate() {},
    arc(...args) { this.arcs.push(args); },
    drawImage(...args) { this.drawCalls.push(args); }
  };
}

function loadEngineHarness({ hidden = false, reducedMotion = false } = {}) {
  const images = [];
  const animationFrames = new Map();
  const timers = new Map();
  const listeners = new Map();
  const surfaces = [];
  let nextFrameId = 1;
  let nextTimerId = 1;
  let now = 0;

  class FakeImage {
    constructor() {
      this.onload = null;
      this.onerror = null;
      this.naturalWidth = 0;
      this.naturalHeight = 0;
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
      const surface = { width: 0, height: 0, context, getContext() { return context; } };
      surfaces.push(surface);
      return surface;
    }
  };

  const source = loadEffectEngineSource(enginePath)
    + '\n;globalThis.__cursorEffect = {'
    + 'MAX_TOTAL_SURFACE_PIXELS, CURSOR_ATLAS_PIXELS, MAX_ANIMATED_PIXELS, TARGET_FPS, '
    + 'MAX_REPEATED_OBJECTS, DEFAULTS, normalizeConfig, cursorPlan, cursorAt, calculateCappedSize, mount};';
  const sandbox = {
    Image: FakeImage,
    Math, Number, Object,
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
    api: sandbox.__cursorEffect,
    images, animationFrames, timers, listeners, surfaces,
    setNow(value) { now = value; },
    loadImage(index, width, height) {
      const image = images[index];
      image.naturalWidth = width;
      image.naturalHeight = height;
      assert.equal(typeof image.onload, 'function');
      image.onload.call(image);
    },
    failImage(index) {
      const image = images[index];
      assert.equal(typeof image.onerror, 'function');
      image.onerror.call(image);
    },
    fireTimer() {
      const entry = timers.entries().next().value;
      assert.ok(entry, 'expected a timer');
      timers.delete(entry[0]);
      entry[1].callback();
    },
    fireFrame(timestamp) {
      const entry = animationFrames.entries().next().value;
      assert.ok(entry, 'expected a frame');
      animationFrames.delete(entry[0]);
      entry[1](timestamp);
    }
  };
}

test('Cursor Move and Click is registered once under Paths & Guided Motion', () => {
  const registry = JSON.parse(fs.readFileSync(path.join(applicationRoot, 'effects', 'registry.json'), 'utf8'));
  const registrations = registry.flatMap(group => String(group.engines || '').split(',')
    .map(engine => ({ category: group.Category, engine: engine.trim() })))
    .filter(entry => entry.engine === 'cursor-move-and-click');
  assert.deepEqual(registrations, [{ category: 'Paths & Guided Motion', engine: 'cursor-move-and-click' }]);
});

test('configuration and all render surfaces remain inside deterministic limits', () => {
  const { api } = loadEngineHarness();
  const normalized = api.normalizeConfig({
    startDelay: -4,
    movementDuration: 99,
    highlightColor: 'url(bad)',
    highlightSize: 900,
    highlightDuration: 99,
    disappearAfterClick: 'false',
    startPosition: { x: -2, y: 8 },
    clickPosition: { x: Infinity, y: NaN }
  });
  assert.equal(api.MAX_TOTAL_SURFACE_PIXELS, 2073600);
  assert.equal(api.MAX_ANIMATED_PIXELS, 1011200);
  assert.equal(api.TARGET_FPS, 30);
  assert.equal(api.MAX_REPEATED_OBJECTS, 1);
  assert.equal(normalized.startDelay, 0);
  assert.equal(normalized.movementDuration, 4);
  assert.equal(normalized.highlightColor, api.DEFAULTS.highlightColor);
  assert.equal(normalized.highlightSize, 240);
  assert.equal(normalized.highlightDuration, 3);
  assert.equal(normalized.disappearAfterClick, true);
  assert.equal(normalized.startPosition.x, 0.01);
  assert.equal(normalized.startPosition.y, 0.99);
  assert.equal(normalized.clickPosition.x, api.DEFAULTS.clickPosition.x);

  const size = api.calculateCappedSize(8000, 6000);
  assert.ok(size.width * size.height <= api.MAX_ANIMATED_PIXELS);
  assert.ok(size.width * size.height * 2 + api.CURSOR_ATLAS_PIXELS <= api.MAX_TOTAL_SURFACE_PIXELS);
  assert.ok(Math.abs(size.width / size.height - 4 / 3) < 0.002);
});

test('highlight duration controls the ring lifetime while legacy configs retain the old timing', () => {
  const { api } = loadEngineHarness();
  assert.equal(api.DEFAULTS.highlightDuration, 0.7);
  assert.equal(api.normalizeConfig({}).highlightDuration, 0.7);
  assert.equal(api.normalizeConfig({ highlightDuration: -4 }).highlightDuration, 0.2);

  const harness = loadEngineHarness();
  const context = createContextRecorder();
  const cleanup = harness.api.mount({ width: 320, height: 180 }, context, {
    startDelay: 0,
    movementDuration: 0.4,
    highlightDuration: 3
  });
  harness.fireFrame(1000);
  harness.fireFrame(2500);
  assert.ok(context.arcs.length > 0, 'the target highlight should still be active at 1.5 seconds');
  assert.equal(harness.animationFrames.size, 1, 'the extended highlight keeps one frame scheduled');
  harness.fireFrame(4500);
  assert.equal(harness.animationFrames.size, 0, 'the effect idles after the configured highlight ends');
  cleanup();
});

test('foreground placement remains transparent while background placement retains its source image', () => {
  const foregroundHarness = loadEngineHarness();
  const foregroundContext = createContextRecorder();
  const foreground = foregroundHarness.api.mount(
    { width: 1920, height: 1080 },
    foregroundContext,
    { imgSrc: 'img/foreground.jpg', layerPlacement: 'foreground', startDelay: 0 }
  );
  assert.equal(foregroundHarness.images.length, 0, 'overlay-only foregrounds must not decode the layer image');
  assert.equal(foregroundHarness.surfaces.length, 1, 'foregrounds only allocate the cursor atlas');
  foregroundHarness.fireFrame(1000);
  assert.ok(foregroundContext.drawCalls.length > 0, 'the cursor still renders on the transparent overlay');
  foreground();

  const backgroundHarness = loadEngineHarness();
  const backgroundContext = createContextRecorder();
  const background = backgroundHarness.api.mount(
    { width: 1920, height: 1080 },
    backgroundContext,
    { imgSrc: 'img/background.jpg', layerPlacement: 'background', startDelay: 0 }
  );
  assert.equal(backgroundHarness.images.length, 1);
  backgroundHarness.loadImage(0, 1920, 1080);
  const cachedSurface = backgroundHarness.surfaces[1];
  assert.ok(
    backgroundContext.drawCalls.some(args => args[0] === cachedSurface),
    'background placement must retain the established source-image rendering'
  );
  background();
});

test('the engine idles during delay, owns one frame, renders the click ring, and cleans up twice safely', () => {
  const harness = loadEngineHarness();
  const context = createContextRecorder();
  const canvas = { width: 320, height: 180 };
  const cleanup = harness.api.mount(canvas, context, {
    startDelay: 0.4,
    movementDuration: 0.4,
    highlightSize: 240
  });

  assert.equal(harness.animationFrames.size, 0);
  assert.equal(harness.timers.size, 1, 'the delay must be idle');
  harness.fireTimer();
  assert.equal(harness.animationFrames.size, 1);
  harness.fireFrame(1000);
  assert.equal(harness.animationFrames.size, 1);
  harness.fireFrame(1450);
  assert.ok(context.arcs.length > 0, 'arrival must draw the expanding highlight ring');
  assert.equal(harness.animationFrames.size, 1, 'only one follow-up frame is scheduled');
  harness.fireFrame(2400);
  assert.equal(harness.animationFrames.size, 0, 'completed choreography must become idle');

  cleanup();
  cleanup();
  assert.equal(harness.animationFrames.size, 0);
  assert.equal(harness.timers.size, 0);
  assert.equal(harness.listeners.size, 0);
});

test('large and missing media, stale loads, replay, reduced motion, and two instances remain safe', () => {
  const harness = loadEngineHarness();
  const firstCanvas = { width: 320, height: 180 };
  const first = harness.api.mount(firstCanvas, createContextRecorder(), { imgSrc: 'img/one.jpg', startDelay: 0 });
  const staleImage = harness.images[0];
  const staleOnload = staleImage.onload;
  const second = harness.api.mount({ width: 320, height: 180 }, createContextRecorder(), { imgSrc: 'img/two.jpg', startDelay: 0 });
  harness.loadImage(0, 8000, 6000);
  harness.loadImage(1, 7680, 4320);
  assert.ok(firstCanvas.width * firstCanvas.height <= harness.api.MAX_ANIMATED_PIXELS);
  assert.equal(harness.animationFrames.size, 2, 'each instance owns exactly one frame');
  first.restart({ highlightSize: 240 });
  assert.equal(harness.images.length, 2, 'same-source replay reuses the decoded image');
  assert.equal(harness.animationFrames.size, 2, 'replay replaces the first loop');
  first();
  staleOnload.call(staleImage);
  assert.equal(harness.animationFrames.size, 1, 'late media cannot reactivate cleanup');
  second();
  assert.equal(harness.animationFrames.size, 0);

  const missingHarness = loadEngineHarness();
  const missing = missingHarness.api.mount({ width: 320, height: 180 }, createContextRecorder(), { imgSrc: 'missing.jpg' });
  missingHarness.failImage(0);
  assert.equal(missingHarness.animationFrames.size, 0);
  assert.equal(missingHarness.timers.size, 1);
  missing();

  const reducedHarness = loadEngineHarness({ reducedMotion: true });
  const reducedContext = createContextRecorder();
  const reduced = reducedHarness.api.mount({ width: 320, height: 180 }, reducedContext, {});
  assert.equal(reducedHarness.animationFrames.size, 0);
  assert.equal(reducedHarness.timers.size, 0);
  assert.ok(reducedContext.arcs.length > 0, 'reduced motion preserves a static click cue');
  reduced();
});

test('new actions use eased curves, proportional timing and recorded paths',()=>{
  const {api:{cursorPlan,cursorAt}}=loadEngineHarness();
  const manual=cursorPlan({duration:8,startPosition:{x:.1,y:.4},
    actions:[{x:.9,y:.4,type:'hover'},{x:.85,y:.6,type:'right'}]});
  const mid=cursorAt(manual,manual.steps[0].at/2);
  assert.equal(mid.x,.5);
  assert.ok(mid.y>.4,'natural movement curves');
  assert.equal(cursorAt(manual,manual.steps[0].at+.05).down,false);
  assert.equal(cursorAt(manual,manual.steps[1].at+.05).down,true);
  assert.ok(Math.abs(manual.steps[1].end-8)<1e-9);
  assert.equal(cursorAt(manual,8).alpha,0);

  const saved={duration:4,startPosition:{x:.1,y:.2},disappearAfterClick:false,
    actions:[{x:.6,y:.7,travel:1,hold:1,type:'double',gap:.2,path:[[.5,.4,.3]]},
      {type:'drag',travel:.5,hold:1.5,x:.7,y:.75,to:{x:.9,y:.1},dragPath:[[.5,.5,.5]]}]};
  const plan=cursorPlan(saved);
  assert.equal(cursorAt(plan,.5).x,.4);
  assert.equal(plan.steps[0].second,1.2);
  assert.equal(cursorAt(plan,1.25).down,true);
  assert.equal(cursorAt(plan,3.25).x,.5);
  assert.equal(cursorAt(plan,3.25).down,true);
  assert.equal(cursorAt(plan,4).alpha,1);
  assert.equal(cursorAt(plan,4).x,.9);
  const fit=cursorPlan({...saved,plannerDuration:10});
  assert.equal(fit.steps[1].end,10);
  assert.equal(cursorAt(fit,3.25*2.5).x,.5);
});

test('visible pauses, transitions, hand switches and movement bends use one clock',()=>{
  const {api:{cursorPlan,cursorAt}}=loadEngineHarness();
  const cfg={duration:8,startDelay:1,pauseBefore:2,pauseAfter:1,autoPointer:true,
    startPosition:{x:.1,y:.3},actions:[{type:'click',x:.9,y:.3,curve:{x:.5,y:.7}}]};
  const plan=cursorPlan(cfg),s=plan.steps[0];
  assert.equal(s.begin,2);
  assert.equal(s.end,6.75);
  assert.equal(cursorAt(plan,0).alpha,1);
  assert.equal(cursorAt(plan,1.9).x,.1);
  assert.equal(cursorAt(plan,1.9).hand,false);
  assert.ok(Math.abs(cursorAt(plan,(s.at+s.begin)/2).y-.7)<1e-6);
  assert.equal(cursorAt(plan,s.at-.1).hand,true);
  assert.equal(cursorAt(plan,s.at+.1).hand,true);
  assert.equal(cursorAt(plan,7.5).hand,false);
  assert.equal(cursorAt(plan,7.5).x,.9);
  assert.equal(cursorAt(plan,7.5).alpha,1);
  assert.equal(cursorAt(plan,7.875).alpha,.5);
  assert.equal(cursorAt(plan,8).alpha,0);
  const pop=cursorPlan({...cfg,entrance:'pop',exit:'pop'});
  assert.equal(cursorAt(pop,0).size,0);
  assert.ok(cursorAt(pop,.15).size>1);
  assert.ok(cursorAt(pop,7.985).size<1);
  const instant=cursorPlan({...cfg,entrance:'fade',exit:'instant'});
  assert.equal(cursorAt(instant,.125).alpha,.5);
  assert.equal(cursorAt(instant,7.99).alpha,1);
  assert.equal(cursorAt(instant,8).alpha,0);
  const keep=cursorPlan({...cfg,disappearAfterClick:false});
  assert.equal(cursorAt(keep,8).alpha,1);
  const constrained=cursorPlan({...cfg,plannerDuration:3,pauseBefore:20,pauseAfter:20});
  assert.ok(constrained.steps[0].at>constrained.pauseBefore && constrained.steps[0].end<3);
  const drag=cursorPlan({...cfg,actions:[{type:'drag',x:.5,y:.2,to:{x:.9,y:.2},dragCurve:{x:.7,y:.75}}]});
  const d=drag.steps[0];
  assert.equal(cursorAt(drag,(d.at+d.end)/2).y,.75);
});

test('absolute click times pin action starts and derive travel from prior holds and visible pauses',()=>{
  const {api:{cursorPlan,cursorAt}}=loadEngineHarness();
  const actions=['click','double','right','hover','hold','drag'].map((type,i)=>({
    type,x:.1*(i+1),y:.4,clickAt:3+2.25*i,travel:10,hold:.5,gap:.2,to:{x:.9,y:.2}
  }));
  const cfg={startDelay:1.25,pauseBefore:.75,duration:16,pauseAfter:.8,actions};
  const plan=cursorPlan(cfg);
  assert.equal(plan.timingConflict,false);
  for(const [i,s] of plan.steps.entries()){
    assert.equal(plan.startDelay+s.at,actions[i].clickAt);
    assert.equal(s.at-s.begin,i?1.75:1);
    assert.equal(s.end-s.at,.5);
    const pose=cursorAt(plan,s.at);
    assert.equal(pose.x,actions[i].x);
    assert.equal(pose.down,s.type!=='hover');
  }
  assert.equal(plan.steps[1].second,plan.steps[1].at+.2);
  assert.equal(cursorAt(plan,plan.steps.at(-1).end).x,.9);
  actions[1].clickAt=6;
  const moved=cursorPlan({...cfg,duration:20,startDelay:2});
  for(const [i,s] of moved.steps.entries())assert.equal(s.at+2,actions[i].clickAt);
  assert.equal(moved.steps[2].at-moved.steps[2].begin,1);
  assert.equal(cursorPlan({startDelay:0,duration:5,actions:[{clickAt:0}]}).steps[0].at,0);
});

test('mixed automatic and pinned actions stay ordered when a slide is shortened or has conflicting times',()=>{
  const {api:{cursorPlan,cursorAt}}=loadEngineHarness();
  const actions=[{type:'hover'},{clickAt:3,hold:.5},{type:'drag',hold:1,travel:1},
      {type:'double',clickAt:7.5,gap:.2},{clickAt:12}];
  const cfg={actions,cursorFit:true,startDelay:1,duration:14,pauseBefore:.25,pauseAfter:.75};
  const plan=cursorPlan(cfg);
  assert.equal(plan.timingConflict,false);
  assert.equal(plan.steps[1].at,2);
  assert.equal(plan.steps[2].at,3.5);
  assert.equal(plan.steps[3].at,6.5);
  assert.equal(plan.steps[4].at,11);
  assert.ok(plan.steps[4].minAt>=7.7);
  assert.equal(plan.steps[4].maxAt,13.96);
  for(const duration of [8,.1,0]){
    const short=cursorPlan({...cfg,duration});
    assert.equal(short.timingConflict,true);
    let end=short.pauseBefore;
    for(const s of short.steps){
      assert.ok(s.begin>=end-1e-9&&s.at>=s.begin-1e-9&&s.end>=s.at-1e-9&&s.end<=duration+1e-9);
      assert.ok(Number.isFinite(cursorAt(short,s.at).x));
      end=s.end;
    }
  }
  assert.equal(actions[4].clickAt,12);
  const overlap=cursorPlan({...cfg,actions:[{type:'double',clickAt:5,gap:.2},{clickAt:5.1}]});
  assert.equal(overlap.timingConflict,true);
  assert.ok(overlap.steps[0].second<overlap.steps[1].at);
});

test('long start delays leave room for recorded actions, pauses and the final exit',()=>{
  const h=loadEngineHarness();
  const cfg={cursorFit:true,startDelay:20,duration:10,plannerDuration:32,layerPlacement:'foreground',
    actions:[{x:.6,y:.4,type:'click',travel:4,hold:2},{x:.3,y:.6,type:'hover',travel:2,hold:4}],
    pauseBefore:1,pauseAfter:1,entrance:'fade',exit:'fade'};
  const plan=h.api.cursorPlan(cfg);
  assert.equal(plan.startDelay,20);assert.equal(plan.total,10);
  assert.equal(h.api.cursorPlan({...cfg,cursorFit:undefined}).total,32);
  assert.equal(h.api.cursorPlan({...cfg,cursorFit:undefined,plannerDuration:undefined,startDelay:2}).total,10);
  assert.ok(Math.abs(plan.steps.at(-1).end+plan.pauseAfter+plan.exitReserve-10)<1e-9);
  assert.equal(plan.steps[0].begin,1);
  const ctx=createContextRecorder(),dispose=h.api.mount({},ctx,cfg);
  h.fireFrame(19900);assert.equal(ctx.drawCalls.length,0);
  h.fireFrame(21500);assert.ok(ctx.drawCalls.length>0);
  h.fireFrame(30000);assert.equal(h.animationFrames.size,0);dispose();
  for(const remaining of [.1,0]){
    const short={...cfg,startDelay:30-remaining,duration:remaining};
    const p=h.api.cursorPlan(short);
    assert.equal(p.total,remaining);
    assert.ok(Number.isFinite(h.api.cursorAt(p,0).alpha));
    assert.ok(p.steps.at(-1).end<=remaining+1e-10);
    if(!remaining){
      const still=createContextRecorder(),end=h.api.mount({},still,short);
      assert.equal(still.drawCalls.length,0);assert.equal(h.animationFrames.size,0);end();
    }
  }
});

test('early arrival consumes travel time but preserves the click, double click and next lock',()=>{
  const {api:{cursorPlan,cursorAt}}=loadEngineHarness();
  const first={type:'double',x:.8,y:.4,clickAt:3,hold:.5,gap:.2,path:[[.25,.1,.2]]};
  const input={startDelay:1,duration:6,pauseBefore:.5,actions:[first,{type:'drag',x:.7,y:.5,clickAt:5,to:{x:.3,y:.1}}]};
  const original=cursorPlan(input);
  first.arriveEarly=.3;
  const plan=cursorPlan(input);
  for(const [i,s] of plan.steps.entries()){
    for(const key of ['at','begin','end','second'])assert.equal(s[key],original.steps[i][key]);
  }
  assert.equal(plan.steps[0].arriveAt,1.7);
  assert.equal(cursorAt(plan,1.75).x,.8);
  assert.equal(cursorAt(plan,1.75).down,false);
  assert.equal(cursorAt(plan,2).down,true);
  assert.equal(cursorAt(plan,2.2).down,true);
  first.arriveEarly=20;
  const short=cursorPlan(input).steps[0];
  assert.ok(short.arriveAt>short.begin&&short.arriveAt<=short.at);
  assert.equal(original.steps[0].arriveAt,original.steps[0].at);
});

test('action overrides affect only their own click feedback',()=>{
  const h=loadEngineHarness(),ctx=createContextRecorder();
  const cfg={startDelay:0,duration:5,layerPlacement:'foreground',slideBackgroundImage:{width:1920,height:1080},
    clickEffect:'press',highlightColor:'#ffeedd',actions:[
      {type:'click',x:.2,y:.3,clickAt:1,highlightColor:'#aabbcc',highlightSize:180,clickEffect:'flash'},
      {type:'click',x:.6,y:.5,clickAt:3}]};
  const seen=[];
  ctx.fill=()=>seen.push([ctx.fillStyle,ctx.arcs.at(-1)[2]]);
  const dispose=h.api.mount({},ctx,cfg);
  h.fireFrame(1050);
  assert.equal(seen[0][0],'#aabbcc');
  assert.ok(seen[0][1]>0);
  h.fireFrame(3050);
  assert.equal(seen.length,1,'second action inherits press only');
  assert.equal(ctx.strokeStyle,'#ffeedd');
  dispose();
});

test('sequences bound imported actions and keep foreground frames transparent outside the pointer',()=>{
  const h=loadEngineHarness();
  const cfg={actions:Array(150).fill({type:'hold',x:.8,y:.4,path:Array.from({length:300},(_,i)=>[(i+1)/301,1,-1])}),
    duration:6,layerPlacement:'foreground',startDelay:0,slideBackgroundImage:{width:1920,height:1080}};
  const plan=h.api.cursorPlan(cfg);
  assert.equal(plan.steps.length,120);
  assert.equal(plan.steps[0].path.length,240);
  assert.equal(plan.steps[0].path[0][2],0);
  assert.equal(h.api.cursorAt(plan,plan.steps[0].at+.001).down,true);
  const ctx=createContextRecorder(),canvas={};
  const dispose=h.api.mount(canvas,ctx,cfg);
  h.fireFrame(40);
  assert.ok(ctx.drawCalls.length);
  assert.ok(ctx.drawCalls.every(call=>call.length===9),'foreground must not repaint the slide background');
  h.fireFrame(6100);
  assert.equal(h.animationFrames.size,0);
  dispose();dispose();
  assert.equal(h.listeners.size,0);
});

test('maker controls, debounced preview, and behavioral edit restoration match engine defaults', () => {
  const maker = fs.readFileSync(makerPath, 'utf8');
  const { api } = loadEngineHarness();
  const controls = {
    startDelay: ['0', '86400', '0.1', '0'],
    movementDuration: ['0.4', '4', '0.1', String(api.DEFAULTS.movementDuration)],
    highlightSize: ['40', '240', '4', String(api.DEFAULTS.highlightSize)],
    highlightDuration: ['0.2', '3', '0.1', String(api.DEFAULTS.highlightDuration)]
  };
  for (const [key, values] of Object.entries(controls)) {
    const input = maker.match(new RegExp(`<input[^>]+id=["']${key}["'][^>]*>`));
    assert.ok(input, `missing control ${key}`);
    for (const [index, attribute] of ['min', 'max', 'step', 'value'].entries()) {
      assert.match(input[0], new RegExp(`${attribute}=["']${values[index].replace('.', '\\.')}["']`));
    }
  }
  for (const id of ['highlightColor', 'disappearAfterClick', 'pins', 'order', 'actionType', 'record', 'runBtn']) {
    assert.match(maker, new RegExp(`id=["']${id}["']`));
  }
  assert.match(maker, /btn.id='startMarker'/);
  assert.match(maker, /btn.id='clickMarker'/);
  assert.match(maker, /PREVIEW_DEBOUNCE_MS=140/);
  assert.match(maker, /if \(!controller\) controller = mount/);
  assert.match(maker, /controller\.restart\(previewConfig\(\)\)/);
  assert.match(maker, /if \(request !== previewRequest\) return/);

  const elements = new Map();
  function element(id) {
    const target = {
      id, value: '', checked: false, textContent: '', style: {},
      children: [], dataset: {}, clientWidth: 800, clientHeight: 450,
      firstElementChild: {setAttribute(){}}, setAttribute() {},
      appendChild(child) { this.children.push(child); },
      replaceChildren(...children) { this.children=children; },
      classList: { toggle() {} },
      addEventListener() {}, setPointerCapture() {}, releasePointerCapture() {},
      getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 450 }; }
    };
    elements.set(id, target);
    return target;
  }
  for (const id of [
    'cvs', 'stage', 'startMarker', 'clickMarker', 'val-clickPosition', 'val-startPosition',
    'selectClickBtn', 'selectStartBtn', 'startDelay', 'movementDuration', 'highlightSize', 'highlightDuration',
    'val-startDelay', 'val-movementDuration', 'val-highlightSize', 'val-highlightDuration', 'highlightColor',
    'disappearAfterClick', 'runBtn'
  ]) element(id);
  elements.get('cvs').getContext = () => createContextRecorder();
  const previewCalls = [];
  function mountStub(_canvas, _ctx, config) {
    const controller = () => {};
    controller.paint = () => {};
    controller.restart = next => previewCalls.push(next);
    previewCalls.push(config);
    return controller;
  }
  const makerWindow = { img1Data: '', imgData: '', name1: '', addEventListener() {}, removeEventListener() {} };
  const moduleSource = maker.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
    .replace(/\s*import\s*\{[\s\S]*?\}\s*from\s*['"][^'"]+['"];\s*/g, '');
  const makerSandbox = {
    createTimelineZoom:()=>({reveal(){}}),bindPreviewKeys:()=>()=>{},
    createSpeechPreview:()=>({available:()=>false,hasCues:()=>false,refresh(){},setDuration(){},pause(){return 0;}}),
    CURSOR_ATLAS_PIXELS: api.CURSOR_ATLAS_PIXELS,
    DEFAULTS: api.DEFAULTS,
    MAX_ANIMATED_PIXELS: api.MAX_ANIMATED_PIXELS,
    MAX_TOTAL_SURFACE_PIXELS: api.MAX_TOTAL_SURFACE_PIXELS,
    mount: mountStub,
    normalizeConfig: api.normalizeConfig,
    cursorPlan: api.cursorPlan, location: {search:''}, URLSearchParams,
    ResizeObserver: class { observe(){} disconnect(){} }, cancelAnimationFrame(){},
    document: { getElementById: id => elements.get(id) || element(id), createElement:element,
      addEventListener(){},querySelectorAll(){return []} },
    window: makerWindow,
    setTimeout: () => 1,
    clearTimeout() {},
    requestAnimationFrame() {}
  };
  vm.runInNewContext(moduleSource, makerSandbox, { filename: makerPath });
  const legacySaved = {
    startDelay: 0.8,
    movementDuration: 1.6,
    highlightColor: '#22c55e',
    highlightSize: 120,
    disappearAfterClick: true,
    startPosition: { x: 0.14, y: 0.82 },
    clickPosition: { x: 0.68, y: 0.48 },
    imgSrc: 'img/legacy.png'
  };
  makerWindow.MakerAPI.loadEditConfig(legacySaved);
  assert.equal(elements.get('oldTime').hidden,false);
  assert.equal(elements.get('moveTime').hidden,true);
  assert.equal(elements.get('eventTime').textContent,'Click at 2.4 s');
  elements.get('editPath').onclick();
  const legacyExport = makerWindow.MakerAPI.getExportJSON();
  assert.equal(legacyExport.config.highlightDuration, api.DEFAULTS.highlightDuration);
  for (const [key, value] of Object.entries(legacySaved)) {
    assert.deepEqual(JSON.parse(JSON.stringify(legacyExport.config[key])), value);
  }

  const saved = {
    startDelay: 1.1,
    movementDuration: 2.7,
    highlightColor: '#ef4444',
    highlightSize: 188,
    highlightDuration: 2.3,
    disappearAfterClick: false,
    startPosition: { x: 0.23, y: 0.77 },
    clickPosition: { x: 0.81, y: 0.31 },
    imgSrc: 'img/saved.png'
  };
  makerWindow.MakerAPI.loadEditConfig(saved);
  const exported = makerWindow.MakerAPI.getExportJSON();
  assert.equal(exported.engine, 'cursor-move-and-click');
  assert.equal(exported.maker, 'effects/cursor-move-and-click-maker.html');
  assert.deepEqual(JSON.parse(JSON.stringify(exported.config)), saved);
  assert.equal(Object.hasOwn(exported.config, 'layerPlacement'), false);
  assert.ok(previewCalls.length >= 2);
});

test('hot loop uses cached assets and portable output includes both placements offline', () => {
  const engine = fs.readFileSync(enginePath, 'utf8');
  const renderFrame = engine.match(/function renderFrame\(elapsedSeconds, reducedStatic = false\) \{([\s\S]*?)\n    \}\n\n    function cycleDuration/);
  assert.ok(renderFrame);
  assert.match(renderFrame[1], /ctx\.drawImage\(cachedSurface/);
  assert.match(renderFrame[1], /drawCursor\(0/);
  assert.doesNotMatch(renderFrame[1], /new Image|document\.createElement|createLinearGradient|createRadialGradient|shadowBlur|getImageData/);

  const definition = {
    enabled: true,
    name: 'Cursor Move and Click',
    engine: 'cursor-move-and-click',
    config: { clickPosition: { x: 0.7, y: 0.4 } }
  };
  const html = buildPortablePlayerHtml(applicationRoot, {
    schemaVersion: 2,
    title: 'Cursor placement test',
    slides: [{
      background: { src: '', effect: definition },
      foregroundLayers: [{ name: 'Foreground', src: '', effect: definition }],
      audioLayers: []
    }]
  });
  assert.equal((html.match(/inlineEngines\["cursor-move-and-click"\]/g) || []).length, 1);
  assert.match(html, /function mount\(canvas, ctx, config\)/);
  assert.match(html, /background[^]*cursor-move-and-click/);
  assert.match(html, /foregroundLayers[^]*cursor-move-and-click/);
  assert.match(html, /layerPlacement: 'background'/);
  assert.match(html, /layerPlacement: 'foreground'/);
  assert.doesNotMatch(html, /import\(['"]effects\/cursor-move-and-click-engine\.js/);
});

test('PHP portable exporter inlines Cursor Move and Click without module syntax', () => {
  const result = spawnSync('php', [path.join('tests', 'php', 'cursor-move-and-click-offline-player.test.php')], {
    cwd: applicationRoot,
    encoding: 'utf8',
    timeout: 30000
  });
  assert.equal(result.status, 0, `PHP portable test failed.\n${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /CURSOR_MOVE_AND_CLICK_PHP_PORTABLE_OK/);
});

test('Cursor & Actions gestures, large images and portable playback without network access', {
    skip: process.env.MOVEMENT_TEST_CURSOR_BROWSER !== '1'
}, () => {
    const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/cursor-actions-browser.cjs')],
        {env, encoding:'utf8', windowsHide:true, timeout:45000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/CURSOR_OFFLINE_OK/);
});

test('Cursor & Actions opens in the desktop hub, fits the remaining slide time and reopens after Apply', {
    skip:process.env.MOVEMENT_TEST_CURSOR_BROWSER!=='1'
},()=>{
    const fixture=path.join(require('node:os').tmpdir(),'movement-cursor-'+Date.now());
    const env={...process.env,MOVEMENT_CURSOR_FIXTURE:fixture};delete env.ELECTRON_RUN_AS_NODE;
    const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/cursor-actions-hub.cjs')],
        {env,encoding:'utf8',windowsHide:true,timeout:60000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/CURSOR_HUB_OK/);
});
