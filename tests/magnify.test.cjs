const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const root = path.resolve(__dirname,'..');
const source=loadEffectEngineSource(path.join(root,'effects/magnify-engine.js'));
const {lensSettings,lensPlan,lensSample,lensDimensions,lensPauseMarks}=vm.runInNewContext(source+';({lensSettings,lensPlan,lensSample,lensDimensions,lensPauseMarks})');

test('Magnify bounds every cache, point, path and control',()=>{
    const waypoints=Array.from({length:400},()=>({x:9,y:-1}));
    const s=lensSettings({points:waypoints.map(p=>({...p,via:waypoints})),size:110,zoom:999,blur:300,dim:Infinity,
        shape:'invalid',style:'wat',duration:0,startDelay:-1,pause:100});
    assert.equal(s.points.length,24);assert.equal(s.points[1].via.length,96);
    assert.equal(s.points[2].x,1);assert.equal(s.points[2].y,0);
    assert.equal(s.zoom,8);assert.equal(s.size,85);assert.equal(s.blur,18);assert.equal(s.dim,22);
    assert.equal(s.shape,'circle');assert.equal(s.style,'classic');
    assert.equal(s.duration,.25);assert.equal(s.startDelay,0);assert.equal(s.pause,10);
    assert.equal(lensSettings({preset:'magic'}).zoom,1);
    for(const two of [false,true])for(const [w,h] of [[8000,6000],[12000,40000],[1,1000000],[20000,1],[0,Infinity]]){
        const {output:o,detail:d}=lensDimensions(w,h,two);
        assert.ok(o.width*o.height*(two?2:1)+d.width*d.height+Math.max(1,Math.round(o.width/5))*Math.max(1,Math.round(o.height/5))<=2073600);
        for(const b of [o,d]){
            assert.ok(b.width>0&&b.width<=4096&&b.height>0&&b.height<=4096);
            if(w>=2&&h>=2)assert.ok(Math.abs(b.width/b.height-w/h)<.004);
        }
    }
});

test('Lens follows a traced leg at constant distance before easing, waits at marks and respects fades',()=>{
    const s=lensSettings({duration:8,startDelay:1,entrance:'none',exit:'shrink',pause:1,points:[
        {x:0,y:0},{x:1,y:1,at:2,via:[{x:.1,y:0},{x:1,y:0}]},{x:0,y:1,at:6}
    ]});
    const plan=lensPlan(s);
    assert.equal(lensSample(plan,0).focus,0);
    const corner=lensSample(plan,2);
    assert.equal(corner.x,1);assert.equal(corner.y,0);
    assert.equal(lensSample(plan,3).y,1);
    assert.equal(lensSample(plan,3.9).x,1);
    assert.equal(lensSample(plan,5.5).x,.5);
    assert.equal(lensSample(plan,7).x,0);
    assert.equal(lensSample(plan,9).scale,0);
    assert.equal(lensSample(lensPlan({...s,stationary:true}),7).y,0);
    const fade=lensPlan(lensSettings({entrance:'fade',exit:'fade'}));
    assert.ok(lensSample(fade,.2).opacity>0&&lensSample(fade,.2).opacity<1);
    assert.equal(lensSample(fade,6).opacity,0);
    const automatic=lensPlan(lensSettings());
    assert.ok(automatic.arrivals.at(-1)<automatic.s.duration);
    assert.equal(lensSample(automatic,100).focus,1);
});

test('New lens controls are optional and bounded, leaving older routes unchanged',()=>{
    const legacy=lensSettings({preset:'magic',points:[{x:0,y:0},{x:1,y:1,at:3}]});
    for(const k of ['pins','floatAt','optics','feather','align'])assert.ok(!(k in legacy));
    assert.deepEqual(Object.keys(legacy.points[1]),['x','y','at']);
    const custom=lensSettings({feather:100,pins:[{zoom:99,size:-4},{},{}],align:{x:4,y:-8,zoom:8},
        points:[{x:0,y:0,zoom:0,size:120,speed:-2,pause:20},{x:1,y:1}]});
    assert.equal(custom.pins.length,2);assert.equal(custom.pins[0].zoom,8);assert.equal(custom.pins[0].size,12);
    assert.equal(custom.feather,60);assert.deepEqual({...custom.align},{x:2,y:-2,zoom:4});
    assert.deepEqual({...custom.points[0]},{x:0,y:0,zoom:1,size:85,speed:.5,pause:10});
});

test('Stop zoom and size animate even in place, with pauses and speed respecting fixed arrivals',()=>{
    const plan=lensPlan(lensSettings({entrance:'none',duration:8,startDelay:1,points:[
        {x:.3,y:.2,zoom:1,size:20,speed:2,pause:.5},
        {x:.3,y:.2,zoom:5,size:60,pause:1},{x:.6,y:.3,at:6}
    ]}));
    assert.deepEqual([...plan.arrivals],[0,2,6]);
    assert.equal(lensSample(plan,1.5).zoom,1);
    const mid=lensSample(plan,2.25);
    assert.equal(mid.zoom,3);assert.equal(mid.size,40);
    assert.equal(lensSample(plan,4).zoom,5);
    assert.equal(lensSample(plan,7).zoom,plan.s.zoom);
    assert.equal(lensSample(plan,7).size,plan.s.size);
});

test('Speech pauses skip leading and trailing silence and preserve manual marks and delay',()=>{
    const s=lensSettings({startDelay:.5,duration:5,points:[{},{},{at:2},{}]});
    const audio={duration:5,chunks:['00'.repeat(15),'70'.repeat(24),'00'.repeat(12),
        '70'.repeat(48),'00'.repeat(12),'70'.repeat(24),'00'.repeat(15)]};
    assert.deepEqual(Array.from(lensPauseMarks(s,audio),m=>({...m})),[{index:1,at:1},{index:3,at:3}]);
    assert.equal(s.points[2].at,2);assert.ok(!s.points[1].at);
    assert.equal(lensPauseMarks({...s,stationary:true},audio).length,0);
    assert.equal(lensPauseMarks(s,{duration:5,chunks:['00'.repeat(150)]}).length,0);
});

function harness(reduced=false){
    const frames=new Map(),timers=new Map(),requests=[],doc=new EventTarget();
    let id=0,paints=0;
    class Image {constructor(){requests.push(this);this.width=8000;this.height=6000;}}
    class Path2D {rect(){}ellipse(){}roundRect(){}}
    const g=new Proxy({drawImage(){paints++;},createLinearGradient(){return {addColorStop(){}};}},{get:(o,k)=>o[k]??(()=>{})});
    doc.createElement=()=>({ownerDocument:doc,getContext:()=>g});
    const mount=vm.runInNewContext(source+';mount',{Image,Path2D,performance:{now:()=>0},matchMedia:()=>({matches:reduced}),
        requestAnimationFrame:fn=>{frames.set(++id,fn);return id;},cancelAnimationFrame:i=>frames.delete(i),
        setTimeout:fn=>{timers.set(++id,fn);return id;},clearTimeout:i=>timers.delete(i)});
    const start=opts=>mount(doc.createElement(),g,opts);
    function tick(t){const [i,fn]=frames.entries().next().value;frames.delete(i);fn(t*1000);}
    return {start,tick,doc,frames,timers,requests,get paints(){return paints;}};
}

test('Preloaded lens follows clock, pauses and disposes two independent instances',()=>{
    const h=harness(),src={width:8000,height:6000};
    let time=0,running=true;
    const options={imgSrc:'a',imgSrc2:'b',reveal:true,blur:18,zoom:8,size:85,duration:5,
        preloadedImages:new Map([['a',src],['b',src]]),playbackClock:{isRunning:()=>running,getTime:()=>time}};
    const a=h.start(options),b=h.start({...options,style:'glass'});
    assert.equal(h.requests.length,0);assert.equal(h.frames.size,2);
    for(const c of [a,b]){
        assert.ok(c.inspect().pixels>0&&c.inspect().pixels<=2073600);
        c.play();c.play();assert.equal(h.frames.size,2);
    }
    h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(h.frames.size,0);
    h.doc.hidden=false;h.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(h.frames.size,2);
    b();b();assert.equal(h.frames.size,1);
    time=2;h.tick(.5);const painted=h.paints;
    time=3;h.tick(.51);assert.equal(h.paints,painted);
    running=false;h.tick(.6);assert.equal(h.timers.size,1);assert.equal(h.frames.size,0);
    a();a();assert.equal(h.timers.size,0);assert.equal(a.inspect().pixels,0);
    const r=harness(true);r.start(options);assert.equal(r.frames.size,0);
    const idle=h.start({...options,stationary:true,entrance:'none'});
    running=true;h.tick(1);assert.equal(h.frames.size,0);idle();
});
test('Preview updates keep decoded pictures, reject stale work and tolerate a missing reveal',()=>{
    const h=harness();
    const opts={lensPreview:true,imgSrc:'a',imgSrc2:'b',reveal:true};
    const stale=h.start(opts),late=h.requests[0].onload;
    stale();late();assert.equal(h.requests.length,1);assert.equal(h.frames.size,0);
    let failed;
    const current=h.start({...opts,onError:i=>failed=i});
    h.requests[1].onload();h.requests[2].onerror();assert.equal(failed,2);
    for(let i=0;i<200;i++)current.update({...opts,zoom:i/20,blur:i%19});
    assert.equal(h.requests.length,3);assert.ok(current.inspect().pixels<=2073600);
    current.play();h.tick(10);assert.equal(h.frames.size,0);current();
});
test('Three lenses share a bounded tile during alignment and repeated preview changes',()=>{
    for(const reveal of [true,false]){
        const h=harness(),src={width:8000,height:6000},wide={width:12000,height:2250};
        const options={lensPreview:true,imgSrc:'a',imgSrc2:reveal?'b':'',reveal,zoom:8,size:85,
            preloadedImages:new Map([['a',src],['b',wide]]),optics:true,feather:60,
            pins:[{x:.3,y:.6},{x:.9,y:.7}],floatAt:{x:.4,y:.85}};
        const effect=h.start(options);
        for(const shape of ['circle','oval','rounded','rectangle']){
            for(const align of [{x:-.2,y:.1,zoom:2},undefined]){
                effect.update({...options,shape,align,blur:18},1);
                assert.ok(effect.inspect().pixels>0&&effect.inspect().pixels<=2073600);
            }
        }
        assert.equal(h.requests.length,0);effect();assert.equal(effect.inspect().pixels,0);
    }
});

test('PHP export loads Magnify & Explore and its shared offline renderers',()=>{
    const php=spawnSync('php',['-r',`require_once 'templates/player/offline-player-template.php';
        echo buildOfflineEngineBootstrap(['magnify'=>file_get_contents('effects/magnify-engine.js')],'window.PLAYER_BOOTSTRAP.inlineEngines');`],{cwd:root,encoding:'utf8'});
    assert.equal(php.status,0,php.stderr);
    const bootstrap={inlineEngines:{}};
    vm.runInNewContext(php.stdout,{window:{PLAYER_BOOTSTRAP:bootstrap}});
    assert.equal(typeof bootstrap.inlineEngines.magnify.mount,'function');
});

test('Magnify & Explore offline Chromium authoring, playback and portable export',{skip:process.env.MOVEMENT_TEST_LENS_BROWSER!=='1'},()=>{
    const env={...process.env,MOVEMENT_LENS_FIXTURE:path.join(os.tmpdir(),'movement-lens-'+Date.now())};
    delete env.ELECTRON_RUN_AS_NODE;
    const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/magnify-browser.cjs')],{env,encoding:'utf8',windowsHide:true,timeout:140000});
    assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
    assert.match(result.stdout,/LENS_BROWSER_OK/);
});
