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
const mask = source('effects/wipe-mask.js');
const {wipeStroke,wipeSettings,wipeProgress,wipeSize} = vm.runInNewContext(mask+';({wipeStroke,wipeSettings,wipeProgress,wipeSize})');

test('Wipe sanitizes the path and bounds the rendering budget even for very large files',()=>{
    const path=wipeStroke(Array.from({length:2048},(_,i)=>[i/2047,.5]));
    assert.equal(path.length,128);
    assert.equal(path[0][0],0);assert.equal(path.at(-1)[0],1);
    for(const bad of [null,[[0,0],[NaN,1]],[[0,0],[1,2]],[[.5,.5],[.501,.501]],Array(2049).fill([0,0])]){
        assert.equal(wipeSettings({direction:'draw',path:bad}).direction,'left');
    }
    assert.equal(wipeSettings({style:'constructor'}).style,'classic');
    for(const [w,h] of [[8000,6000],[1,99999],[95000,3],[0,0]]){
        const size=wipeSize(w,h,580000);
        assert.ok(size.width*size.height<=580000);
        assert.ok(Math.max(size.width,size.height)<=4096&&Math.min(size.width,size.height)>=1);
    }
});

test('Wipe includes pause and return in duration and always completes a transition',()=>{
    const at=(opts,seconds,transition=false)=>wipeProgress(wipeSettings({duration:4,startDelay:1,hold:2,...opts},transition),seconds);
    assert.equal(at({},.5),0);
    for(const t of [2,3,4])assert.equal(at({pauseHalf:true},t),.5);
    assert.equal(at({pauseHalf:true},5),1);
    assert.equal(at({finish:'half'},50),.5);
    assert.equal(at({finish:'return'},3),1);
    assert.equal(at({finish:'return'},5),0);
    assert.equal(at({finish:'return',reverse:true},5),1);
    assert.equal(at({finish:'half'},4,true),1);
    assert.equal(at({finish:'return',reverse:true},4,true),0);
});

test('Existing version-one Wipes retain their config, halfway timing and reversed return',()=>{
    const old={wipeVersion:1,style:'compare',direction:'up',duration:4,path:[],reverse:true,softness:48,
        lineColor:'#ffffff',startDelay:1,finish:'stay',pauseHalf:true,hold:2,zoom:1,offsetX:0,offsetY:0};
    assert.deepEqual(JSON.parse(JSON.stringify(wipeSettings(old))),old);
    for(const [t,value] of [[0,1],[1.5,.75],[2,.5],[4,.5],[4.5,.25],[5,0]]){
        assert.equal(wipeProgress(wipeSettings(old),t),value);
    }
    assert.equal(wipeProgress(wipeSettings({...old,finish:'return'}),4.5),.5);
});

test('Custom stops, easing and speech cues use the slide clock and stay on the same divider when reversed',()=>{
    const base={duration:8,startDelay:1,hold:2,pauseTime:2,stopAt:.25,finish:'stay',pauseHalf:true,ease:'smooth'};
    for(const reverse of [true,false]){
        const s=wipeSettings({...base,reverse});
        for(const t of [3,4,5])assert.equal(wipeProgress(s,t),.25);
        assert.equal(wipeProgress(s,9),reverse?0:1);
        assert.equal(wipeProgress(wipeSettings({...base,reverse,finish:'half'}),15),.25);
    }
    for(const [ease,p] of [['in',.0625],['linear',.25],['out',.4375],['smooth',.15625]]){
        assert.equal(wipeProgress(wipeSettings({ease,duration:4}),1),p);
    }
    assert.ok(!('pauseTime' in wipeSettings(base,true)));
});

test('Area masks follow stroke order, fill the remainder, and support moving the center',()=>{
    const {wipeMatte}=vm.runInNewContext(mask+';({wipeMatte})');
    const doc={createElement:()=>({getContext(){return {
        createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
        putImageData:img=>{this.data=img.data;}
    };}})};
    const a=[[.1,.2],[.3,.2]],b=[[.7,.8],[.9,.8]];
    const opts={direction:'areas',areas:[a,b]};
    const m=wipeMatte(doc,wipeSettings(opts),101,101);
    const pixel=(x,y)=>m.mask.data[(y*101+x)*4+3];
    m.paint(.25);assert.equal(pixel(20,20),255);assert.equal(pixel(80,80),0);
    m.paint(.7);assert.equal(pixel(80,80),255);assert.equal(pixel(50,50),0);
    m.paint(1);assert.equal(pixel(50,50),255);
    m.update(wipeSettings({...opts,areas:[b,a]}));m.paint(.25);
    assert.equal(pixel(80,80),255);assert.equal(pixel(20,20),0);
    m.update(wipeSettings({direction:'circle',centerX:.9,centerY:.9}));m.paint(.08);
    assert.equal(pixel(90,90),255);assert.equal(pixel(50,50),0);m.dispose();
    assert.equal(wipeSettings({...opts,areas:Array(80).fill(a)}).areas.length,12);
    assert.equal(wipeSettings({...opts,areas:[null,[[0,0]]]}).direction,'left');
});

test('Labels follow the picture on each side of the divider',()=>{
    const {wipeLabels}=vm.runInNewContext(mask+';({wipeLabels})');
    const labels=['Then','Now'],text=[];
    const ctx={save(){},restore(){},measureText:()=>({width:55}),fillRect(){},fillText:(v,x,y)=>text.push([v,x,y])};
    for(const direction of ['left','right','up','down']){
        text.length=0;
        wipeLabels(ctx,wipeSettings({labels,style:'compare',direction}),.5,640,360);
        assert.deepEqual(text.map(a=>a[0]),labels);
        const axis=['left','right'].includes(direction)?1:2;
        assert.equal(text[0][axis]>text[1][axis],['left','down'].includes(direction));
    }
});

test('Disposing a loading Wipe drops stale image callbacks',()=>{
    let image;
    const doc=new EventTarget();
    const mount=vm.runInNewContext(loadEffectEngineSource(path.join(root,'effects/wipe-engine.js'))+';mount',{
        Image:class {constructor(){image=this;}}
    });
    const stop=mount({ownerDocument:doc},{},{wipeVersion:1,imgSrc:'first',imgSrc2:'second',onReady:()=>assert.fail('stale preview')});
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
        const run=vm.runInNewContext(mask+'\n'+source('transitions/wipe-compare-engine.js')+';runTransition',{
            performance:{now:()=>0},matchMedia:()=>({matches:mode==='reduced'}),
            requestAnimationFrame:f=>{frames.set(++id,f);return id;},cancelAnimationFrame:i=>frames.delete(i),
            setTimeout:f=>{timers.set(++id,f);return id;},clearTimeout:i=>timers.delete(i)
        });
        const root={ownerDocument:doc,getBoundingClientRect:()=>({width:320,height:200})};
        const base={transition:'all 1s',zIndex:'0',opacity:'0.8'};
        const outgoing={ownerDocument:doc,style:{...base},querySelectorAll:()=>[]},incoming={style:{...base}};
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

test('PHP offline export embeds both Wipe engines with their shared mask',()=>{
    const php=spawnSync('php',['-r',`require_once 'templates/player/offline-player-template.php';
        foreach (['effects/wipe-engine.js'=>'inlineEngines','transitions/wipe-compare-engine.js'=>'inlineTransitions'] as $file=>$registry)
            echo buildOfflineEngineBootstrap(['test'=>file_get_contents($file)],'window.PLAYER_BOOTSTRAP.'.$registry);`],{cwd:root,encoding:'utf8'});
    assert.equal(php.status,0,php.stderr);
    const bootstrap={inlineEngines:{},inlineTransitions:{}};
    vm.runInNewContext(php.stdout,{window:{PLAYER_BOOTSTRAP:bootstrap}});
    assert.equal(typeof bootstrap.inlineEngines.test.mount,'function');
    assert.equal(typeof bootstrap.inlineTransitions.test.runTransition,'function');
});

test('Wipe & Compare offline Chromium authoring, playback and portable export',{skip:process.env.MOVEMENT_TEST_WIPE_BROWSER!=='1'},()=>{
    const env={...process.env,MOVEMENT_WIPE_FIXTURE:path.join(os.tmpdir(),'movement-wipe-'+Date.now())};
    delete env.ELECTRON_RUN_AS_NODE;
    const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/wipe-browser.cjs')],{env,encoding:'utf8',windowsHide:true,timeout:140000});
    assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
    assert.match(result.stdout,/WIPE_BROWSER_OK/);
});
