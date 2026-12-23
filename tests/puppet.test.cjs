const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const root = path.resolve(__dirname,'..');
const source=loadEffectEngineSource(path.join(root,'effects/puppet-engine.js'));
const {puppetSettings,puppetTarget,puppetProgress,puppetSize,puppetKey,puppetRig,deform,puppetSample,puppetTimeline,puppetLength}=
    vm.runInNewContext(source+';({puppetSettings,puppetTarget,puppetProgress,puppetSize,puppetKey,puppetRig,deform,puppetSample,puppetTimeline,puppetLength})');

test('Puppet bounds imported data, pose count, pin radius and all raster allocations',()=>{
    const pins=Array.from({length:100},()=>({x:9,y:-4,joint:500,radius:200}));
    const s=puppetSettings({pins,poses:Array(90).fill([{a:800,x:9,y:-4}]),strength:500,ease:900,cycle:0,
        duration:-5,startDelay:-2,mask:['invalid'],preset:'bad',syncAudio:true,rhythm:{version:1}});
    assert.equal(s.pins.length,12);assert.equal(s.poses.length,32);
    assert.equal(s.pins[0].joint,-1);assert.equal(s.pins[0].radius,100);
    assert.equal(s.poses[0][0].a,180);assert.equal(s.mask.length,0);assert.equal(s.syncAudio,false);
    assert.equal(s.ease,100);assert.equal(s.preset,'wave');assert.equal(s.cycle,.25);
    const dense=puppetSize(8000,6000,true);assert.ok(dense.width*dense.height<=285000);
    assert.equal(s.strength,150);assert.equal(s.duration,.25);assert.equal(s.startDelay,0);
    for(const [w,h] of [[8000,6000],[2000,9000],[100000,1],[1,1000000],[20,30],[Infinity,0]]){
        const d=puppetSize(w,h);
        assert.ok(d.width>0&&d.height>0&&d.width<=4096&&d.height<=4096);
        assert.ok(d.width*d.height*3+81*81<=2073600);
        if(w>=2&&h>=2)assert.ok(Math.abs(d.width/d.height-w/h)<.005);
    }
});
test('Puppet respects cycle direction, delay, manual duration, poses and joint geometry',()=>{
    const s=puppetSettings({startDelay:1,cycle:2,duration:3,pins:[{x:.5,y:.5,fixed:true},{x:.5,y:.25,joint:0}]});
    assert.equal(puppetProgress(s,.5),0);assert.equal(puppetProgress(s,2),1);assert.equal(puppetProgress(s,2.5),.5);
    assert.equal(puppetProgress(s,102),1);
    assert.equal(puppetProgress({...s,mode:'repeat'},2.5),.75);
    const once=puppetSettings({...s,mode:'once'});assert.equal(once.untilEnd,false);
    assert.equal(puppetProgress(once,9),1);
    assert.equal(puppetKey(s,1,.5).a,13);
    const q=puppetTarget(s,1,{a:90},1000,500);
    assert.equal(q.x,.625);assert.equal(q.y,.5);
});
test('A joint stays still, the hand moves, and the brush protects the excluded region',()=>{
    const s=puppetSettings({pins:[{x:.5,y:.5,fixed:true},{x:.5,y:.25,joint:0}]});
    const a=puppetRig(s,800,600);deform(a,s,1,1,1);
    const elbow=40*81+40,hand=20*81+40;
    assert.equal(a.X[elbow],a.x[elbow]);assert.ok(a.X[hand]>a.x[hand]+60);
    const b=puppetRig({...s,mask:Array(81).fill('1'.repeat(20)+'0'.repeat(61))},800,600);
    deform(b,s,1,1,1);assert.equal(b.X[hand],b.x[hand]);
});

test('Earlier Puppet settings keep optional controls absent, with no timing changes',()=>{
    const old=puppetSettings({preset:'flap',duration:5});
    for(const k of ['protect','timing','seamless'])assert.ok(!(k in old));
    for(const k of ['mirror','bend','delay','rate','flip'])assert.ok(!(k in old.pins[1]));
    assert.equal(puppetTimeline(old),null);
    const malformed=puppetSettings({pins:Array.from({length:18},(_,i)=>({fixed:i===0,joint:0,mirror:i+1,
        bend:{x:0,y:0},rate:-2,delay:9999})),protect:['1'],timing:[{hold:-3,speed:3000}]});
    assert.ok(malformed.pins.every(p=>!p.bend&&p.mirror===undefined));
    assert.equal(malformed.pins[1].rate,.25);assert.equal(malformed.pins[1].delay,3600);
    assert.equal(malformed.timing[0].speed,4);assert.ok(!malformed.protect);
});
test('Smart joints preserve both lengths, clamp unreachable targets and mirror on a wide picture',()=>{
    const w=800,h=400;
    const s=puppetSettings({pins:[{x:.5,y:.5,fixed:true},
        {x:.75,y:.5,joint:0,bend:{x:.625,y:.75}},
        {x:.25,y:.5,joint:0,bend:{x:.375,y:.75},mirror:1}],
        poses:[[],[null,{x:.9,y:.1,a:20}],[null,{x:-.25,y:0}]]});
    const dist=(p,q)=>Math.hypot((p.x-q.x)*w,(p.y-q.y)*h);
    const root=s.pins[0],len=Math.hypot(100,100);
    for(const t of [0,.1,.35,.5,.78,.98,1]){
        const p=puppetSample(s,1,t,w,h),q=puppetSample(s,2,t,w,h);
        assert.ok(Math.abs(dist(root,p.bend)-len)<1e-5);
        assert.ok(Math.abs(dist(p,p.bend)-len)<1e-5);
        assert.ok(Math.abs(p.x+q.x-1)<1e-6);
        assert.ok(Math.abs(p.bend.y-q.bend.y)<1e-6);
    }
    const normal=puppetSample(s,1,0,w,h);
    s.pins[1].flip=true;
    assert.ok(puppetSample(s,1,0,w,h).bend.y<normal.bend.y);
});
test('Pose holds, relative travel speed, independent clocks and the closing leg work together',()=>{
    const s=puppetSettings({mode:'repeat',cycle:4,seamless:true,ease:0,
        pins:[{x:.1,y:.2},{x:.1,y:.5,delay:1,rate:2}],poses:[[],[{x:.2},{x:.2}],[{x:.5},{x:.5}]],
        timing:[{hold:.5,speed:2},{hold:1,speed:1},{speed:1}]});
    const plan=puppetTimeline(s);
    const x=(i,t)=>puppetSample(s,i,puppetProgress(s,t),800,500,{},1,t,plan).x;
    assert.equal(x(0,.4),.1);assert.ok(Math.abs(x(0,1.25)-.3)<1e-6);
    assert.equal(x(1,1.1),.1);assert.ok(Math.abs(x(1,1.7)-.3)<1e-6);
    assert.equal(x(0,3),.6);
    assert.ok(Math.abs(x(0,3.99999)-x(0,4))<1e-6);
    assert.equal(puppetLength(puppetSettings({mode:'once',duration:3,pins:[{delay:2,rate:.5}]})),8);
});

function harness(reduced=false){
    const frames=new Map(),timers=new Map(),requests=[],doc=new EventTarget();
    let id=0,paints=0;
    class Image {constructor(){requests.push(this);this.width=96;this.height=72;}}
    class Path2D {rect(){}ellipse(){}roundRect(){}}
    const g=new Proxy({getImageData(){return {data:new Uint8ClampedArray(96*72*4).fill(255)};},
        createImageData(){return {data:new Uint8ClampedArray(96*72*4)};},putImageData(){paints++;},drawImage(){paints++;},createLinearGradient(){return {addColorStop(){}};}},{get:(o,k)=>o[k]??(()=>{})});
    doc.createElement=()=>({ownerDocument:doc,getContext:()=>g});
    const mount=vm.runInNewContext(source+';mount',{Image,Path2D,performance:{now:()=>0},matchMedia:()=>({matches:reduced}),
        requestAnimationFrame:fn=>{frames.set(++id,fn);return id;},cancelAnimationFrame:i=>frames.delete(i),
        setTimeout:fn=>{timers.set(++id,fn);return id;},clearTimeout:i=>timers.delete(i)});
    const start=opts=>mount(doc.createElement(),g,opts);
    function tick(t){const [i,fn]=frames.entries().next().value;frames.delete(i);fn(t*1000);}
    return {start,tick,doc,frames,timers,requests,get paints(){return paints;}};
}

test('Long pose holds and delayed pins keep their rendered frame until motion begins',()=>{
    const h=harness(),src={width:96,height:72};
    const options={imgSrc:'a',preloadedImages:new Map([['a',src]]),puppetPreview:true,mode:'once',
        duration:8,timing:[{hold:3},{}],pins:[{x:.5,y:.5,delay:1}]};
    const effect=h.start(options);
    effect.seek(.1);const painted=h.paints;effect.seek(2);effect.seek(3.9);
    assert.equal(h.paints,painted);
    effect.seek(4.5);assert.ok(h.paints>painted);effect();
});

test('Puppet shares decoded media, throttles simultaneous instances and cancels all work',()=>{
    const h=harness(),src={width:96,height:72};let time=0,running=true;
    const options={imgSrc:'a',preloadedImages:new Map([['a',src]]),playbackClock:{isRunning:()=>running,getTime:()=>time}};
    const a=h.start(options),b=h.start(options);
    assert.equal(h.requests.length,0);assert.equal(h.frames.size,2);
    a.play();a.play();assert.equal(h.frames.size,2);
    h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(h.frames.size,0);
    h.doc.hidden=false;h.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(h.frames.size,2);
    b();b();assert.equal(h.frames.size,1);
    time=.2;h.tick(.2);const count=h.paints;time=.21;h.tick(.21);assert.equal(h.paints,count);
    running=false;h.tick(.6);assert.equal(h.timers.size,1);a();assert.equal(h.timers.size,0);assert.equal(a.inspect().pixels,0);
    const r=harness(true);r.start(options);assert.equal(r.frames.size,0);
    running=true;time=20;const once=h.start({...options,mode:'once'});h.tick(20);assert.equal(h.frames.size,0);once();
});
test('Puppet cancels stale loads and updates sliders without remounting or decoding',()=>{
    const h=harness(),opts={imgSrc:'one',puppetPreview:true};
    const old=h.start(opts),late=h.requests[0].onload;old();late();assert.equal(h.paints,0);
    const active=h.start(opts);h.requests[1].onload();
    for(let i=0;i<100;i++)active.update({...opts,strength:i});
    assert.equal(h.requests.length,2);assert.equal(active.inspect().pixels,3*96*72);
    active.play();active.play();assert.equal(h.frames.size,1);active();assert.equal(h.frames.size,0);
    let failed=false;const missing=h.start({...opts,onError(){failed=true;}});
    h.requests[2].onerror();assert.ok(failed);missing();
});
test('Picture alpha, original pixels, and local audio response survive repeated seeking',()=>{
    const mount=vm.runInNewContext(source+';mount',{performance:{now:()=>0}});
    const original=new Uint8ClampedArray(160*120*4);
    for(let i=0;i<160*120;i++){
        original[i*4]=i%160;original[i*4+1]=i%23;original[i*4+3]=i%160<95?255:0;
    }
    let result;
    const compare=(a,b)=>Buffer.compare(Buffer.from(a.buffer),Buffer.from(b.buffer));
    const g={drawImage(){},getImageData:()=>({data:original}),createImageData:()=>({data:original.slice()}),
        putImageData:image=>{result=image.data.slice();}};
    const sourceCanvas={width:160,height:120,ownerDocument:new EventTarget()};
    const opts={imgSrc:'a',preloadedImages:new Map([['a',sourceCanvas]]),puppetPreview:true,
        syncAudio:true,mode:'once',duration:1,rhythm:{version:1,duration:1,chunks:['00'.repeat(12)+'7f'.repeat(18)]}};
    const instance=mount(sourceCanvas,g,opts);
    instance.seek(.3);assert.equal(compare(result,original),0);
    instance.seek(.8);assert.notEqual(compare(result,original),0);
    assert.equal(result[3],255);assert.equal(result.at(-1),0);
    const active=result;
    const protect=Array.from({length:81},(_,i)=>i>=10&&i<40?'0'.repeat(30)+'1'.repeat(24)+'0'.repeat(27):'0'.repeat(81));
    instance.update({...opts,protect},-1,.8);
    for(let y=16;y<58;y++)for(let x=60;x<106;x++){
        const j=4*(y*160+x);
        for(let c=0;c<4;c++)assert.equal(result[j+c],original[j+c]);
    }
    instance.update(opts);
    instance.seek(.3);assert.equal(compare(result,original),0);
    instance.seek(.8);assert.equal(compare(result,active),0);instance();
});

test('PHP export loads Puppet & Pose and its shared offline renderers',()=>{
    const php=spawnSync('php',['-r',`require_once 'templates/player/offline-player-template.php';
        echo buildOfflineEngineBootstrap(['puppet'=>file_get_contents('effects/puppet-engine.js')],'window.PLAYER_BOOTSTRAP.inlineEngines');`],{cwd:root,encoding:'utf8'});
    assert.equal(php.status,0,php.stderr);
    const bootstrap={inlineEngines:{}};
    vm.runInNewContext(php.stdout,{window:{PLAYER_BOOTSTRAP:bootstrap}});
    assert.equal(typeof bootstrap.inlineEngines.puppet.mount,'function');
});

test('Puppet & Pose offline Chromium authoring, playback and portable export',{skip:process.env.MOVEMENT_TEST_PUPPET_BROWSER!=='1'},()=>{
    const env={...process.env,MOVEMENT_PUPPET_FIXTURE:path.join(os.tmpdir(),'movement-puppet-'+Date.now())};
    delete env.ELECTRON_RUN_AS_NODE;
    const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/puppet-browser.cjs')],{env,encoding:'utf8',windowsHide:true,timeout:140000});
    assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
    assert.match(result.stdout,/PUPPET_BROWSER_OK/);
});
