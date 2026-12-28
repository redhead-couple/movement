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
const api=vm.runInNewContext(source+';({drawingSize,drawingStrokes,drawingSchedule,moveDrawing,drawingInkOrder})');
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
test('legacy strokes retain their data and path-weighted timing, including start delay',()=>{
    const line={tool:'pen',color:'#ff8800',width:6,points:[[0,0],[1,1]]};
    const input=[line,{...line,tool:'eraser'}];
    const old=api.drawingStrokes(input);
    assert.deepEqual(JSON.parse(JSON.stringify(old)),input);
    const {steps,conflict}=api.drawingSchedule(old,[3,1],2,8);
    assert.equal(conflict,false);
    assert.equal(steps[0].at,2);assert.equal(steps[0].end,8);
    assert.equal(steps[1].at,8);assert.equal(steps[1].end,10);
});
test('drawing anchors, holds, exit and automatic timing work together',()=>{
    const strokes=[{drawAt:2,drawDuration:1},{},{drawAt:6,finish:'fade',linger:1}];
    const {steps,conflict}=api.drawingSchedule(strokes,[3,2,5],1,9);
    assert.equal(conflict,false);assert.equal(steps[0].at,2);
    assert.equal(steps[1].at,3);assert.equal(steps[1].end,6);
    assert.equal(steps[2].at,6);assert.equal(steps[2].end,8.5);
    assert.equal(steps[2].exitStart,9.5);assert.equal(steps[2].exitEnd,10);
    assert.equal(api.drawingSchedule([{drawDuration:2},{drawAt:1}],[1,1],0,3).conflict,true);
    const short=api.drawingSchedule(strokes,[1,1,1],0,.1);
    assert.equal(short.conflict,true);
    assert.ok(short.steps.every(t=>t.at>=0&&t.at<t.end&&t.end<=.1+1e-8));
});
test('new marks use their tool speeds, leave gaps and shorten only inside a crowded interval',()=>{
    const strokes=[{autoDuration:.5},{autoDuration:.3},{autoDuration:.8,drawAt:2}];
    const schedule=()=>api.drawingSchedule(strokes,[1,10,1],0,8);
    const normal=schedule();
    assert.equal(normal.steps[0].end,.5);assert.equal(normal.steps[1].end,.8);
    assert.equal(normal.steps[2].at,2);assert.equal(normal.steps[2].end,2.8);
    strokes[2].drawAt=.4;
    const fitted=schedule();assert.equal(fitted.conflict,false);
    assert.equal(fitted.steps[0].end,.25);assert.equal(fitted.steps[1].end,.4);
    assert.equal(fitted.steps[2].at,.4);
    strokes[2].drawAt=2;
    assert.deepEqual(schedule(),normal);
});
test('manual durations take priority over new defaults and very close starts still fit',()=>{
    const strokes=[{autoDuration:.8,drawDuration:1.2},{autoDuration:.6},{drawAt:1.3,autoDuration:.8}];
    const result=api.drawingSchedule(strokes,[1,1,1],0,1.32);
    assert.equal(result.conflict,false);
    assert.equal(result.steps[0].end,1.2);assert.equal(result.steps[1].end,1.3);
    assert.equal(result.steps[2].at,1.3);assert.equal(result.steps[2].end,1.32);
    const mixed=api.drawingSchedule([{}, {}, {autoDuration:.5}],[1,3,999],0,4.5);
    assert.equal(mixed.steps[0].end,1);assert.equal(mixed.steps[1].end,4);
    assert.equal(mixed.steps[2].end,4.5);
});
test('a short exit fits inside the effect and a longer slide restores the preferred time',()=>{
    const strokes=[{autoDuration:.8,finish:'erase',linger:.5}];
    const short=api.drawingSchedule(strokes,[1],0,.6);
    assert.equal(short.conflict,false);assert.equal(short.steps[0].end,.3);
    assert.equal(short.steps[0].exitEnd,.6);
    const full=api.drawingSchedule(strokes,[1],0,8);
    assert.equal(full.steps[0].end,.8);assert.equal(full.steps[0].exitEnd,1.8);
});
test('reordering keeps neighboring times and fits manual drawing lengths reversibly',()=>{
    const original=[{tool:'arrow',drawAt:1,drawDuration:1.5},{tool:'check',drawAt:3,autoDuration:.3},
        {tool:'pen',drawAt:4,autoDuration:.8}];
    const schedule=items=>api.drawingSchedule(items,[1,1,1],0,8);
    const move=(items,i,at)=>api.moveDrawing(items,schedule(items).steps,i,at);
    const a=move(original,2,1.2);
    assert.equal(a.selected,1);
    assert.deepEqual(Array.from(a.items,s=>s.drawAt),[1,1.2,3]);
    assert.equal(schedule(a.items).conflict,false);
    assert.equal(schedule(a.items).steps[0].end,1.2);
    assert.equal(a.items[0].drawDuration,1.5);
    const b=move(a.items,1,5);
    assert.equal(b.selected,2);
    assert.equal(schedule(b.items).steps[0].end,2.5);
    const c=move(b.items,2,1);
    assert.deepEqual(Array.from(c.items,s=>s.tool),['pen','arrow','check']);
    assert.deepEqual(Array.from(c.items,s=>s.drawAt),[1,3,5]);
    assert.equal(schedule(c.items).conflict,false);
    assert.equal(original[0].slotDuration,undefined);
});
test('moving drawings over multiple erasers preserves ink order across save and reload',()=>{
    const old=['pen','eraser','marker','eraser','arrow'].map((tool,i)=>({tool,drawAt:i,points:[[.1,.1],[.5,.5]]}));
    let items=old;
    for(const [from,at] of [[4,0],[2,4.8],[0,3],[1,.1]]){
        const steps=api.drawingSchedule(items,[1,1,1,1,1],0,6).steps;
        items=api.drawingStrokes(api.moveDrawing(items,steps,from,at).items);
        assert.deepEqual(Array.from(api.drawingInkOrder(items),i=>items[i].tool),old.map(s=>s.tool));
    }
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
