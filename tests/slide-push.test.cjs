const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const root = path.resolve(__dirname,'..');
const source = file => fs.readFileSync(path.join(root,file),'utf8').replace(/^import .*$/gm,'').replaceAll('export ','');
const motion=source('effects/movement-sound.js')+'\n'+source('effects/slide-motion.js');
const {slideSettings,slideProgress,slideSize}=vm.runInNewContext(motion+';({slideSettings,slideProgress,slideSize})');

test('Slide bounds large images, framing and invalid input',()=>{
    for(const [w,h] of [[8000,6000],[1,9000],[75000,2],[0,0]]){
        const size=slideSize(w,h);
        assert.ok(size.width*size.height*3<=2073600);
        assert.ok(Math.max(size.width,size.height)<=4096&&Math.min(size.width,size.height)>=1);
    }
    const s=slideSettings({style:'__proto__',direction:'constructor',zoom1:Infinity,zoom2:17,depth:999,stopAt:-1});
    assert.equal(s.style,'push');assert.equal(s.direction,'left');assert.equal(s.zoom1,1);
    assert.equal(s.zoom2,4);assert.equal(s.depth,100);assert.equal(s.stopAt,.05);
});

test('Movement curves, delay, reverse, pause cues and hold or return finish on time',()=>{
    const curves=['linear','smooth','in','out','bounce','settle'];
    const samples=new Set();
    for(const ease of curves){
        const opts={ease,duration:4,startDelay:1,hold:1};
        samples.add(slideProgress(slideSettings(opts),2));
        for(const reverse of [true,false]){
            const s=slideSettings({...opts,reverse});
            assert.equal(slideProgress(s,.9),reverse?1:0);
            assert.equal(slideProgress(s,5),reverse?0:1);
            for(let i=0;i<=100;i++){
                const p=slideProgress(s,1+i*.04);assert.ok(p>=0&&p<=1);
            }
            const pause=slideSettings({...s,pauseHalf:true,pauseTime:1,stopAt:.25});
            for(const t of [2,2.6,3])assert.equal(slideProgress(pause,t),.25);
            assert.equal(slideProgress(slideSettings({...pause,finish:'half'}),5),.25);
            const back=slideSettings({...s,finish:'return'});
            assert.equal(slideProgress(back,3),reverse?0:1);
            assert.equal(slideProgress(back,5),reverse?1:0);
            const t=slideSettings({...s,finish:'return',imgSrc:'unused'},true);
            assert.equal(slideProgress(t,0),0);assert.equal(slideProgress(t,4),1);
            assert.ok(!('imgSrc' in t)&&!('finish' in t)&&!('startDelay' in t));
        }
    }
    assert.equal(samples.size,curves.length);
});

test('Old Page Turn settings stay opt-in for the new curl and sound',()=>{
    const old={style:'page',direction:'right',ease:'smooth',reverse:true,duration:3,hold:.5,pauseHalf:false,
        stopAt:.5,depth:55,slideVersion:1,startDelay:.4,finish:'stay',zoom1:1.3,zoom2:1,offsetX1:0,offsetX2:0,offsetY1:0,offsetY2:0};
    assert.deepEqual(JSON.parse(JSON.stringify(slideSettings(old))),old);
    const transition=slideSettings(old,true);
    assert.ok(!transition.paper&&!transition.sound&&!transition.camera&&!transition.blur);
    assert.equal(slideSettings({style:'page',paper:1}).paper,1);
    assert.equal(slideSettings({style:'panorama',direction:'up-left',join:99}).join,40);
    assert.equal(slideSettings({distance:0}).distance,5);
    assert.ok(!('distance' in slideSettings({distance:55},true)));
});

test('Bounded entrance strokes are safe, reversible and only affect Slide Over',()=>{
    const path=Array.from({length:900},(_,i)=>[i/900,.5+.3*Math.sin(i/90)]);
    const s=slideSettings({style:'over',path});
    assert.equal(s.path.length,64);
    assert.deepEqual(JSON.parse(JSON.stringify(slideSettings(s).path)),JSON.parse(JSON.stringify(s.path)));
    for(const bad of [null,[[0,0],[0,0]],[[0,0],[-1,1]],[[0,0],[.4,NaN]],Array(1025).fill([0,0])]){
        assert.ok(!slideSettings({style:'over',path:bad}).path);
    }
    assert.ok(!slideSettings({style:'push',path}).path);
});

test('Shared audio generates distinct local sounds and packs at most four seconds of custom audio',()=>{
    const {movementSound,packMovementSound,movementBuffer}=vm.runInNewContext(
        source('effects/movement-sound.js')+';({movementSound,packMovementSound,movementBuffer})',{atob,btoa});
    const ctx={createBuffer:(_,length,rate)=>{
        const samples=new Float32Array(length);
        return {duration:length/rate,getChannelData:()=>samples};
    }};
    const builtIns=new Set();
    for(const kind of ['page','card','swoosh']){
        const buffer=movementBuffer(ctx,movementSound({kind}));
        assert.ok(buffer.getChannelData(0).some(x=>Math.abs(x)>.01));
        builtIns.add(buffer.duration);
    }
    assert.equal(builtIns.size,3);
    const cue=packMovementSound({duration:6,sampleRate:16000,numberOfChannels:1,
        getChannelData:()=>new Float32Array(96000).fill(-.375)},24);
    assert.ok(cue.samples.every(s=>s.length<=1536&&!s.includes('/')));
    const decoded=movementBuffer(ctx,movementSound(cue));
    assert.equal(decoded.duration,4);
    assert.ok(Math.abs(decoded.getChannelData(0)[12]+.375)<.001);
    assert.equal(movementSound({kind:'custom',samples:['https://example.org']}),null);
    assert.equal(movementSound({kind:'unknown'}),null);
    assert.equal(movementSound({kind:'card',volume:200}).volume,100);
});

test('Sound players stop overlapping playback and release audio on teardown',()=>{
    const calls=[];
    class AudioContext{
        currentTime=0;
        createBuffer(){return {duration:.5,getChannelData:()=>new Float32Array(8)};}
        createGain(){return {connect(){},disconnect(){},gain:{setValueAtTime(){},linearRampToValueAtTime(){}}};}
        createBufferSource(){return {connect(){},disconnect(){},start(){calls.push('start');},stop(){calls.push('stop');}};}
        close(){calls.push('close');return Promise.resolve();}
    }
    const sound=vm.runInNewContext(source('effects/movement-sound.js')+';createMovementSound()',{AudioContext});
    const cue={kind:'page'};
    sound.play(null);sound.play({...cue,volume:0});sound.play(cue);sound.play(cue);
    sound.dispose();sound.dispose();sound.play(cue);
    assert.deepEqual(calls,['start','stop','start','stop','close']);
});

test('Unversioned slides preserve their native size, stretch the second picture and move linearly',()=>{
    let tick;
    const mount=vm.runInNewContext(loadEffectEngineSource(path.join(root,'effects/slide-engine.js'))+';mount',{
        requestAnimationFrame:fn=>{tick=fn;return 1;},cancelAnimationFrame(){}
    });
    const a={width:960,height:540},b={width:245,height:310},draws=[];
    const canvas={},g={clearRect(){draws.length=0;},drawImage(...args){draws.push(args);},beginPath(){},moveTo(){},lineTo(){},stroke(){}};
    const stop=mount(canvas,g,{imgSrc:'a',imgSrc2:'b',startDelay:.5,duration:2,direction:'left',
        preloadedImages:new Map([['a',a],['b',b]])});
    tick(100);tick(1100);
    assert.equal(canvas.width,960);assert.equal(canvas.height,540);
    assert.deepEqual(draws,[[a,-240,0,960,540],[b,720,0,960,540]]);
    stop();
});

test('Disposing a loading Slide drops stale image callbacks',()=>{
    let image;
    const doc=new EventTarget();
    const mount=vm.runInNewContext(loadEffectEngineSource(path.join(root,'effects/slide-engine.js'))+';mount',{
        Image:class {constructor(){image=this;}}
    });
    const stop=mount({ownerDocument:doc},{},{slideVersion:1,imgSrc:'first',imgSrc2:'second',onReady:()=>assert.fail('stale preview')});
    const old=image,late=old.onload;
    stop();stop();late();
    assert.equal(old.onload,null);assert.equal(old.onerror,null);
    assert.equal(image,old);assert.equal(stop.inspect().scheduled,false);
});

test('Transition completes once and restores both panes on cancellation, timeout, backgrounding and reduced motion',()=>{
    for(const mode of ['cancel','timeout','hidden','reduced','normal']){
        const doc=new EventTarget(),frames=new Map(),timers=new Map();
        let count=0,id=0;
        doc.createElement=()=>({getContext:()=>({scale(){},fillRect(){}})});
        const run=vm.runInNewContext(motion+'\n'+source('transitions/slide-push-engine.js')+';runTransition',{
            performance:{now:()=>0},matchMedia:()=>({matches:mode==='reduced'}),
            requestAnimationFrame:f=>{frames.set(++id,f);return id;},cancelAnimationFrame:i=>frames.delete(i),
            setTimeout:f=>{timers.set(++id,f);return id;},clearTimeout:i=>timers.delete(i)
        });
        const root={ownerDocument:doc,getBoundingClientRect:()=>({width:320,height:200})};
        const base={transform:'',transition:'all 1s',zIndex:'0',opacity:'0.8'};
        const outgoing={ownerDocument:doc,style:{...base},querySelectorAll:()=>[]},incoming={ownerDocument:doc,style:{...base},querySelectorAll:()=>[]};
        const stop=run({root,outgoing,incoming,duration:1,onComplete:()=>count++});
        if(mode!=='reduced'){
            const tick=ms=>{assert.equal(frames.size,1);const [key,f]=frames.entries().next().value;frames.delete(key);f(ms);};
            tick(500);
            assert.equal(outgoing.style.opacity,'0.5');
            const timer=timers.values().next().value,late=frames.values().next().value;
            if(mode==='cancel')stop();
            if(mode==='timeout')timer();
            if(mode==='normal')tick(1000);
            if(mode==='hidden'){doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));}
            assert.equal(count,1);late(1500);timer();
        }
        assert.equal(count,1);stop();assert.equal(count,1);
        assert.equal(frames.size+timers.size,0);
        assert.deepEqual(outgoing.style,base);assert.deepEqual(incoming.style,base);
    }
});

test('PHP offline export embeds both Slide engines with their shared motion',()=>{
    const php=spawnSync('php',['-r',`require_once 'templates/player/offline-player-template.php';
        foreach (['effects/slide-engine.js'=>'inlineEngines','transitions/slide-push-engine.js'=>'inlineTransitions'] as $file=>$registry)
            echo buildOfflineEngineBootstrap(['test'=>file_get_contents($file)],'window.PLAYER_BOOTSTRAP.'.$registry);`],{cwd:root,encoding:'utf8'});
    assert.equal(php.status,0,php.stderr);
    const bootstrap={inlineEngines:{},inlineTransitions:{}};
    vm.runInNewContext(php.stdout,{window:{PLAYER_BOOTSTRAP:bootstrap}});
    assert.equal(typeof bootstrap.inlineEngines.test.mount,'function');
    assert.equal(typeof bootstrap.inlineTransitions.test.runTransition,'function');
});

test('Slide & Push offline Chromium authoring, playback and portable export',{skip:process.env.MOVEMENT_TEST_SLIDE_BROWSER!=='1'},()=>{
    const env={...process.env,MOVEMENT_SLIDE_FIXTURE:path.join(os.tmpdir(),'movement-slide-'+Date.now())};
    delete env.ELECTRON_RUN_AS_NODE;
    const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/slide-browser.cjs')],{env,encoding:'utf8',windowsHide:true,timeout:140000});
    assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
    assert.match(result.stdout,/SLIDE_BROWSER_OK/);
});
