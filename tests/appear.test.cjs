const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
test('Appear & Disappear gestures, large images and portable playback without network access', {
    skip: process.env.MOVEMENT_TEST_APPEAR_BROWSER !== '1'
}, () => {
    const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/appear-browser.cjs')],
        {env, encoding:'utf8', windowsHide:true, timeout:45000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/APPEAR_OFFLINE_OK/);
});


test('Appear & Disappear opens in the desktop hub, uses the slide length and reopens after Apply', {
    skip:process.env.MOVEMENT_TEST_APPEAR_BROWSER!=='1'
},()=>{
    const fixture=path.join(require('node:os').tmpdir(),'movement-drawing-'+Date.now());
    const env={...process.env,MOVEMENT_APPEAR_FIXTURE:fixture};delete env.ELECTRON_RUN_AS_NODE;
    const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/appear-hub.cjs')],
        {env,encoding:'utf8',windowsHide:true,timeout:60000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/APPEAR_HUB_OK/);
});


const vm=require('node:vm');
const {loadEffectEngineSource}=require('./helpers/effect-engine-source.cjs');
const source=loadEffectEngineSource(path.join(__dirname,'../effects/appear-engine.js'));
const api=vm.runInNewContext(source+';({normalizeConfig,appearTiming,appearPose,calculateCanvasSize,STYLES})');
function sample(input) {
    const cfg=api.normalizeConfig(input);
    const timing=api.appearTiming(cfg);
    return t=>api.appearPose(cfg,timing,t,.5);
}
test('all entrance and exit styles reach their endpoints without a final flash',()=>{
    for(const style of api.STYLES) {
        const pose=sample({style,delay:1,duration:.75,until:4,exitStyle:style,exitDuration:1,opacity:80});
        assert.equal(pose(.5).alpha,0);
        assert.equal(pose(1.75).alpha,.8);
        assert.equal(pose(1.75).width,1);
        assert.equal(pose(5).alpha,style==='none'?.8:0);
        assert.ok(Number.isFinite(pose(4.75).rotate));
    }
});
test('old Appear keeps its delay, reversed exit and percentage placement',()=>{
    const pose=sample({x:32,y:56,size:60,delay:1,duration:1,style:'rise',until:4});
    assert.equal(pose(.2).alpha,0);
    assert.equal(pose(1.5).y,pose(4.5).y);
    assert.equal(pose(3).x,.32);assert.equal(pose(3).width,.6);
    assert.equal(pose(5).alpha,0);
    assert.equal(sample({until:0})(100).alpha,1);
});
test('travel reaches End, independent motion settles, and no exit holds indefinitely',()=>{
    for(const motion of ['none','float','breathe','sway']){
        const cfg={style:'fly',direction:'left',delay:0,duration:1,windowSeconds:5,motion,
            x:20,endX:80,y:50,endY:60,size:40,endSize:60,rotation:-45,endRotation:45};
        const pose=sample(cfg);
        assert.ok(pose(.1).x<0);assert.equal(pose(1).x,.2);assert.equal(pose(3).x,.5);
        assert.equal(pose(5).x,.8);assert.equal(pose(5).y,.6);
        assert.equal(pose(5).width,.6);assert.equal(pose(5).rotate,Math.PI/4);
        assert.deepEqual(pose(5),pose(99));
        const withExit=sample({...cfg,exitStyle:'slide',until:5,exitDirection:'right',exitDuration:2});
        assert.ok(withExit(6.95).x>1);assert.equal(withExit(7).alpha,0);
    }
});
test('bounds large surfaces and malformed animation settings',()=>{
    for (const [w,h] of [[7200,3600],[3000,7500],[1e7,1],[1920,1080]]) {
        const s=api.calculateCanvasSize(w,h);
        assert.ok(s.width*s.height<=2073600 && Math.max(s.width,s.height)<=2048);
        assert.ok(Math.abs(s.width*h-s.height*w)<=Math.max(w,h));
    }
    const cfg=api.normalizeConfig({style:'bad',rotation:5000,size:1e9,opacity:-5,shadowStrength:101,exitDuration:-5});
    assert.equal(cfg.style,'fade');assert.equal(cfg.rotation,360);assert.equal(cfg.size,200);
    assert.equal(cfg.opacity,0);assert.equal(cfg.shadowStrength,100);assert.equal(cfg.exitDuration,.05);
});
test('delay and static stay idle, cleanup cancels pending work and blocks stale media',()=>{
    let id=0,time=0,image;
    const frames=new Map(),timers=new Map();
    const env={Image:class{constructor(){image=this;}},performance:{now:()=>time},
        requestAnimationFrame:f=>{frames.set(++id,f);return id;},cancelAnimationFrame:i=>frames.delete(i),
        setTimeout:(fn,ms)=>{timers.set(++id,fn);return id;},clearTimeout:i=>timers.delete(i)};
    const mount=vm.runInNewContext(source+';mount',env);
    const ctx={save(){},restore(){},fillRect(){},clearRect(){},translate(){},rotate(){},drawImage(){}};
    const cfg={imgSrc:'a',delay:1,until:5,preloadedImages:new Map([['a',{width:100,height:150}]])};
    const run=(queue,t)=>{assert.equal(queue.size,1);const [i,fn]=queue.entries().next().value;queue.delete(i);time=t;fn(t);};
    const stop=mount({},ctx,cfg);
    run(frames,0);assert.equal(frames.size,0);
    run(timers,1000);run(frames,1000);run(frames,2000);
    assert.equal(frames.size,0);assert.equal(timers.size,1);
    stop();stop();assert.equal(timers.size,0);
    const late=mount({},ctx,{imgSrc:'slow'}),load=image.onload;
    late();load();assert.equal(frames.size,0);assert.equal(image.onload,null);
});
