const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
test('Sequencer editing, large images and portable spotlight playback without network access', {
    skip: process.env.MOVEMENT_TEST_SEQUENCER_BROWSER !== '1'
}, () => {
    const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/sequencer-browser.cjs')],
        {env, encoding:'utf8', windowsHide:true, timeout:45000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/SEQUENCER_OFFLINE_OK/);
});

const vm=require('node:vm');
const fs=require('node:fs');
const {loadEffectEngineSource}=require('./helpers/effect-engine-source.cjs');
const source=loadEffectEngineSource(path.join(__dirname,'../effects/sequencer-engine.js'));
const points=[{x:.1,y:.3},{x:.4,y:.2},{x:.5,y:.5},{x:.75,y:.25}];
const {sequencePlan,sequenceSurface}=vm.runInNewContext(source+';({sequencePlan,sequenceSurface})');
const times=plan=>Array.from(plan.nodes,p=>p.time);

test('automatic spacing, travel, custom cues and separate start delay',()=>{
    const plan=sequencePlan({duration:8,startDelay:2,points});
    assert.deepEqual(times(plan),[0,2,4,6]);
    assert.equal(plan.delay,2);assert.equal(plan.duration,8);
    assert.deepEqual(times(sequencePlan({duration:8,mode:'travel',points})),[0,2.5,5,7.5]);
    const cues=points.map(p=>({...p}));cues[2].time=3;
    assert.deepEqual(times(sequencePlan({duration:8,points:cues})),[0,1.5,3,5.5]);
    cues[1].time=5;
    assert.deepEqual(times(sequencePlan({duration:8,points:cues})),[0,5,5,6.5]);
    assert.equal(sequencePlan({duration:2,plannerDuration:8,loop:true,points}).loop,false);
});
test('legacy interval, fades and timing overrides stay in sync',()=>{
    const c={points,interval:.75,fadeSpeed:.25};
    const plan=sequencePlan(c);
    assert.deepEqual(times(plan),[0,.75,1.5,2.25]);assert.equal(plan.duration,2.5);
    assert.equal(plan.nodes[1].fade,.25);assert.equal(plan.mode,'accumulate');
    const planned=sequencePlan({...c,plannerDuration:10});
    assert.deepEqual(times(planned),[0,3,6,9]);assert.equal(planned.nodes[1].fade,1);
});
test('large and invalid inputs stay within the canvas, point and light budgets',()=>{
    for(const [w,h] of [[5120,2880],[3000,6600],[1920,1080],[1e7,1],[1,1e7]]) {
        const s=sequenceSurface(w,h);
        assert.ok(s.width*s.height<=2073600 && Math.max(s.width,s.height)<=8192);
        assert.ok(Math.abs(s.width-s.scale*w)<=1 && Math.abs(s.height-s.scale*h)<=1);
    }
    const plan=sequencePlan({points:Array(200).fill({x:3,y:-1,size:9999,intensity:3}),lineWidth:500});
    assert.equal(plan.nodes.length,120);assert.equal(plan.nodes[0].size,400);
    assert.equal(plan.nodes[0].intensity,1);assert.equal(plan.lineWidth,16);
    assert.equal(plan.nodes[0].x,1);assert.equal(plan.nodes[0].y,0);
    const html=fs.readFileSync(path.join(__dirname,'../effects/sequencer-maker.html'),'utf8');
    assert.equal((html.match(/=mount\(/g)||[]).length,1);
    assert.match(html,/if \(defer\) frame=requestAnimationFrame\(syncPreview\)/);
});

function harness(){
    let id=0, image, paints=0;
    const frames=new Map(),events=new Map(),lights=[];
    const ctx={save(){},restore(){},clearRect(){paints++;lights.length=0;},fillRect(){},
        drawImage(stamp,x,y,w){if(w)lights.push({x:x+w/2,r:w/2,alpha:this.globalAlpha});},
        translate(){},beginPath(){},arc(){},fill(){},stroke(){},lineTo(){},moveTo(){},quadraticCurveTo(){},rotate(){},
        createRadialGradient(){return {addColorStop(){}};}};
    const canvas={width:1000,height:500};
    const document={hidden:false,createElement:()=>({getContext:()=>ctx}),
        addEventListener:(key,fn)=>events.set(key,fn),removeEventListener:key=>events.delete(key)};
    const sandbox={document,performance:{now:()=>0},Image:class {constructor(){image=this;}},
        requestAnimationFrame:f=>{frames.set(++id,f);return id;},cancelAnimationFrame:id=>frames.delete(id)};
    const mount=vm.runInNewContext(source+';mount',sandbox);
    return {mount:c=>mount(canvas,ctx,{duration:8,points,...c}),get image(){return image;},get paints(){return paints;},
        tick(ms){assert.equal(frames.size,1);const [id,fn]=frames.entries().next().value;frames.delete(id);fn(ms);},
        frames,events,lights,document};
}
test('all light styles and movement modes render deterministic, seekable frames',()=>{
    const h=harness();
    const stop=h.mount({sequencePreview:true});
    for (const style of ['glow','spotlight','ring','dot','sparkle','ripple']) {
        stop.update({points,duration:8,style});stop.paint(1);
        assert.ok(h.lights.length>0 && h.lights[0].alpha>0);
    }
    stop.update({points,duration:8,mode:'accumulate'});stop.paint(5);assert.equal(h.lights.length,3);
    stop.update({points,duration:8,mode:'single'});stop.paint(5);assert.equal(h.lights.length,1);assert.equal(h.lights[0].x,500);
    stop.update({points,duration:8,mode:'trail'});stop.paint(5);assert.ok(h.lights[0].alpha<h.lights[1].alpha);
    stop.update({points,duration:8,mode:'pulse'});stop.paint(.5);assert.ok(h.lights[0].r>30);
    stop.update({points,duration:8,mode:'travel',connect:true});stop.paint(1.25);assert.equal(h.lights[0].x,250);
    stop.paint(0);assert.equal(h.lights.length,0);
    stop();assert.equal(h.frames.size,0);
});
test('one frame loop, no redraw on holds or hidden tabs, safe cleanup and late image',()=>{
    const h=harness(),stop=h.mount({startDelay:1});
    h.tick(0);h.tick(900);assert.equal(h.paints,1);
    h.tick(1600);const afterFade=h.paints;h.tick(2200);assert.equal(h.paints,afterFade);
    h.document.hidden=true;h.events.get('visibilitychange')();assert.equal(h.frames.size,0);
    h.document.hidden=false;h.events.get('visibilitychange')();h.tick(9000);assert.equal(h.frames.size,0);
    stop();stop();assert.equal(h.events.size,0);
    const cancel=h.mount({imgSrc:'late.png'}),load=h.image.onload;
    cancel();load();assert.equal(h.frames.size,0);assert.equal(h.image.onload,null);
    const repeat=h.mount({loop:true});
    h.tick(0);h.tick(7500);assert.equal(h.lights.length,4);
    h.tick(8500);assert.equal(h.lights.length,1);
    repeat();assert.equal(h.frames.size,0);
});
