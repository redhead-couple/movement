const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
test('Draw & Annotate gestures, large images and portable playback without network access', {
    skip: process.env.MOVEMENT_TEST_DRAW_BROWSER !== '1'
}, () => {
    const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/draw-annotate-browser.cjs')],
        {env, encoding:'utf8', windowsHide:true, timeout:45000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/DRAW_OFFLINE_OK/);
});


test('Draw & Annotate appears in the desktop hub, defaults to slide time + 2 and reopens after Apply', {
    skip:process.env.MOVEMENT_TEST_DRAW_BROWSER!=='1'
},()=>{
    const fixture=path.join(require('node:os').tmpdir(),'movement-drawing-'+Date.now());
    const env={...process.env,MOVEMENT_DRAW_FIXTURE:fixture};delete env.ELECTRON_RUN_AS_NODE;
    const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/draw-annotate-hub.cjs')],
        {env,encoding:'utf8',windowsHide:true,timeout:60000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/DRAW_HUB_OK/);
});

const vm=require('node:vm');
const fs=require('node:fs');
const {loadEffectEngineSource}=require('./helpers/effect-engine-source.cjs');
const source=loadEffectEngineSource(path.join(__dirname,'../effects/highlight-engine.js'));
const api=vm.runInNewContext(source+';({drawingSize,drawingStrokes})');
test('drawing surfaces preserve source proportions and cap animated pixels',()=>{
    for (const [w,h] of [[1600,900],[3600,6000],[10000,4000],[1e7,2],[2,1e7]]) {
        const {width,height}=api.drawingSize(w,h);
        assert.ok(width*height<=2073600 && width<=8192 && height<=8192);
        assert.ok(Math.abs(width*h-height*w)<=Math.max(w,h));
    }
});
test('import bounds strokes, samples and thickness, and rejects invalid tools and colors',()=>{
    const sample={tool:'pen',color:'url(bad)',width:1e9,points:Array(999).fill([-1,2])};
    const result=api.drawingStrokes(Array(240).fill(sample));
    assert.equal(result.length,120);assert.equal(result[0].points.length,480);
    assert.equal(result[0].width,100);assert.equal(result[0].color,'#ed394f');
    assert.deepEqual(Array.from(result[0].points[0]),[0,1]);
    assert.equal(api.drawingStrokes([null,{}, {...sample,tool:'unknown'}]).length,0);
    const maker=fs.readFileSync(path.join(__dirname,'../effects/highlight-maker.html'),'utf8');
    assert.equal((maker.match(/=mount\(/g)||[]).length,1);
    assert.match(maker,/if \(frame===null\) frame=requestAnimationFrame/);
});
function drawingHarness(){
    let frame=0,image,paints=0;
    const pending=new Map(),events=new Map();
    const ctx={save(){},restore(){},clearRect(){},stroke(){},fillRect(){},moveTo(){},lineTo(){},beginPath(){},drawImage(){paints++;}};
    const canvas={getContext:()=>ctx};
    const document={hidden:false,createElement:()=>({...canvas}),
        addEventListener:(k,v)=>events.set(k,v),removeEventListener:k=>events.delete(k)};
    const sandbox={document,Image:class{constructor(){image=this;}},Path2D:class{moveTo(){}lineTo(){}},
        requestAnimationFrame(fn){pending.set(++frame,fn);return frame;},cancelAnimationFrame(id){pending.delete(id);},performance:{now:()=>0}};
    const mount=vm.runInNewContext(source+';mount',sandbox);
    return {
        start:cfg=>mount(canvas,ctx,{duration:2,startDelay:1,strokes:[{tool:'pen',points:[[0,0],[1,1]]}],...cfg}),
        step(time){assert.equal(pending.size,1);const [id,fn]=pending.entries().next().value;pending.delete(id);fn(time);},
        get paints(){return paints;},get image(){return image;},events,pending,document
    };
}
test('one frame loop, no delay or hidden repaints, final hold and idempotent disposal',()=>{
    const h=drawingHarness(),stop=h.start({});
    const original=h.paints;
    h.step(0);h.step(900);assert.equal(h.paints,original);
    h.step(1600);assert.ok(h.paints>original);
    h.document.hidden=true;h.events.get('visibilitychange')();assert.equal(h.pending.size,0);
    h.document.hidden=false;h.events.get('visibilitychange')();h.step(3000);
    assert.equal(h.pending.size,0);stop();stop();assert.equal(h.events.size,0);
    const late=h.start({imgSrc:'late.png'}),cb=h.image.onload;
    late();cb();assert.equal(h.pending.size,0);assert.equal(h.image.onload,null);
});
