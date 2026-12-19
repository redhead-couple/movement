const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');

const applicationRoot = path.resolve(__dirname, '..');
const enginePath = path.join(applicationRoot, 'effects', 'soft-glow-engine.js');


function engine(){
  return vm.runInNewContext(loadEffectEngineSource(enginePath)+
    ';({light,glowConfig,lightPresets,lightState,timedState})');
}

test('Glow & Light validates lights, brushes, media-free masks and shared timing',()=>{
    const {glowConfig,light,lightPresets}=engine();
    assert.equal(Object.keys(lightPresets).length,12);
    const cfg=glowConfig({duration:100000,plannerDuration:32,darkness:400,fade:-1,
        lights:Array(100).fill({preset:'__proto__',color:'invalid',start:[9,-2],size:1000,power:450,animation:'bad',
            strokes:Array(61).fill({points:[[.5,.3]],mask:{w:1,h:1,runs:'not a mask'}})})});
    assert.equal(cfg.duration,32);assert.equal(cfg.fade,0);assert.equal(cfg.darkness,100);
    assert.equal(cfg.lights.length,8);
    const a=cfg.lights[0];
    assert.equal(a.color,light().color);assert.equal(a.preset,'sunshine');
    assert.equal(a.size,110);assert.equal(a.power,100);assert.equal(a.animation,'steady');
    assert.equal(a.strokes.length,60);assert.equal(a.strokes[0].mask,null);
    assert.equal(a.start[0],1);assert.equal(a.start[1],0);
    assert.equal(light({preset:'halo'}).kind,'halo');
});

test('per-light fades follow their own windows and do not change the slide clock',()=>{
    const {light,timedState}=engine();
    const a=light({start:[0,.5],end:[1,.5],power:100,delay:2,length:4,fadeIn:1,fadeOut:1});
    const state=t=>timedState(a,0,t/8,8,true,false,false);
    assert.equal(state(1),null);
    assert.equal(state(2).energy,0);
    assert.equal(state(2.5).energy,.5);
    assert.equal(state(4).energy,1);assert.equal(state(4).x,.5);
    assert.equal(state(5.5).energy,.5);
    assert.equal(state(6),null);assert.equal(state(7),null);
    assert.equal(timedState(a,0,0,8,true,true,false).energy,1);
    assert.equal(timedState(a,0,0,8,true,false,true),null);
    const b=light({delay:4,length:0});
    assert.ok(timedState(b,0,1,8,false,false,false));
    const c=light({shape:'invalid',angle:720,spread:0,softness:140,waterline:-1,reach:1e6,shimmer:-100,
        name:'x'.repeat(100),spill:101,flare:101,reflection:150,length:-3});
    assert.equal(c.name.length,36);assert.equal(c.shape,'round');
    assert.equal(c.angle,180);assert.equal(c.spread,8);assert.equal(c.softness,100);
    assert.equal(c.waterline,0);assert.equal(c.reach,100);assert.equal(c.shimmer,0);
    assert.equal(c.spill,100);assert.equal(c.flare,100);assert.equal(c.reflection,100);assert.equal(c.length,0);
});

test('light paths, animation rhythms, reduced motion and seamless boundaries are deterministic',()=>{
    const {light,lightState}=engine();
    const signals=new Set();
    for(const animation of ['steady','breathe','flicker','shimmer','twinkle','flash','rise']){
        const a=light({start:[.25,.75],end:[.75,.25],animation,speed:24,power:100});
        const state=(t,loop=true,fixed=false)=>lightState(a,0,t,8,loop,fixed);
        assert.equal(state(0).x,.25);assert.equal(state(.5).x,.75);
        assert.ok(Math.abs(state(0).energy-state(1).energy)<1e-7);
        assert.equal(state(1,false).x,.75);
        assert.deepEqual(state(.38,true,true),state(.82,true,true));
        signals.add(Array.from({length:100},(_,i)=>state(i/100).energy.toFixed(4)).join());
        assert.deepEqual(state(.46),state(.46));
    }
    assert.equal(signals.size,7);
    const a=light({animation:'rise',power:100,reverse:true});
    assert.equal(lightState(a,0,0,4,false).energy,1);
    assert.equal(lightState(a,0,1,4,false).energy,0);
});

test('Glow & Light brushes, presets, protected pixels and portable playback without network access', {
    skip: process.env.MOVEMENT_TEST_GLOW_BROWSER !== '1'
}, () => {
    const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/glow-browser.cjs')],
        {env, encoding:'utf8', windowsHide:true, timeout:90000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/GLOW_OFFLINE_OK/);
});

test('Glow & Light opens in the desktop hub, uses slide length plus two seconds and reopens after Apply', {
    skip:process.env.MOVEMENT_TEST_GLOW_BROWSER!=='1'
},()=>{
    const fixture=path.join(require('node:os').tmpdir(),'movement-glow-'+Date.now());
    const env={...process.env,MOVEMENT_GLOW_FIXTURE:fixture};delete env.ELECTRON_RUN_AS_NODE;
    const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/glow-hub.cjs')],
        {env,encoding:'utf8',windowsHide:true,timeout:60000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/GLOW_HUB_OK/);
});
