const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const root = path.resolve(__dirname,'..');
const source=loadEffectEngineSource(path.join(root,'effects/slideshow-engine.js'));
const {storyPlan,STORY_PRESETS,STORY_CHANGES}=vm.runInNewContext(source+';({storyPlan,STORY_PRESETS,STORY_CHANGES})');
test('Photo Story presets and timing keep each transition inside its picture',()=>{
    assert.equal(Object.keys(STORY_PRESETS).length,5);
    for(const p of Object.values(STORY_PRESETS))assert.ok(STORY_CHANGES[p.transition]);
    const config={storyVersion:1,startDelay:1,duration:8,...STORY_PRESETS.storybook,
        shots:[{weight:2},{transition:'ink',sound:'off'},{transition:'carousel'}]};
    const plan=storyPlan(config,3);
    assert.equal(plan.end,9);
    assert.deepEqual(Array.from(plan.pictures,p=>p.seconds),[4,2,2]);
    assert.equal(plan.pictures[0].cue.kind,'page');
    assert.equal(plan.pictures[1].transition,'ink');
    assert.equal(plan.pictures[1].cue,null);
    assert.equal(plan.pictures[2].next,-1);
    assert.equal(plan.pictures[2].span,0);
    assert.ok(plan.hold);
    const loop=storyPlan({...config,loop:true,transDuration:12},3);
    assert.equal(loop.pictures[2].next,0);
    for(const p of loop.pictures)assert.ok(p.changeAt>p.start);
    assert.equal(storyPlan({...config,loop:true},1).pictures[0].next,-1);
    const original=storyPlan({interval:2,transDuration:.7,transition:'wipe-left'},2);
    assert.equal(original.end,5.4);
    assert.equal(original.pictures[0].changeAt,2);
    assert.equal(original.pictures[1].next,0);
});
test('Story framing, caption and smart options are opt-in and reproducible',()=>{
    const {storyCamera}=vm.runInNewContext(source+';({storyCamera})');
    const base={storyVersion:1,duration:12,preset:'storybook',motion:'gentle',transition:'page'};
    const plain=storyPlan(base,3);
    assert.deepEqual(Array.from(plain.pictures,p=>p.transition),['page','page','page']);
    assert.equal(plain.pictures[0].fit,'cover');
    assert.equal(plain.pictures[0].opening,null);
    assert.equal(plain.pictures[2].closing,null);
    assert.equal(storyCamera(plain.pictures[1],4).zoom,1.09);
    assert.equal(storyCamera(plain.pictures[0],2).zoom,1.045);
    for(const preset of Object.keys(STORY_PRESETS)){
        const choices=()=>Array.from(storyPlan({...base,preset,transition:'smart'},9).pictures,p=>p.transition);
        const styles=choices();
        assert.deepEqual(styles,choices());
        assert.ok(styles.every((s,i)=>STORY_CHANGES[s]&&s!==styles[i-1]));
    }
    const config={...base,transition:'smart',opening:'dark',closing:'zoom',shots:[
        {zoom:1,x:0,cameraEnd:{zoom:3,x:.25,y:0},transition:'ink',caption:'Photo'},
        {frameFit:'blur',zoom:2},{}]};
    const [a,b,c]=storyPlan(config,3).pictures;
    assert.equal(a.transition,'ink');
    assert.equal(a.opening,'dark');assert.equal(c.closing,'zoom');
    assert.equal(storyPlan({...config,loop:true},3).pictures[2].closing,null);
    assert.equal(storyCamera(a,0).zoom,1);assert.equal(storyCamera(a,1.5).x,.125);
    assert.equal(storyCamera(a,3).zoom,3);assert.equal(storyCamera(a,3.9).zoom,3);
    assert.equal(storyCamera(a,3,true).zoom,1);
    assert.equal(storyCamera(b,5).zoom,1);
});
test('Story samples the playback clock, freezes, ends, loops and releases frames',()=>{
    let now=0,id=0;
    const raf=new Map(),doc=new EventTarget(),g={clearRect(){this.current=null;},drawImage(image){this.current=image.g?.current||image;}};
    doc.createElement=()=>({g:{...g},getContext(){return this.g;}});
    const {mount}=vm.runInNewContext(source+';({mount})',{performance:{now:()=>0},
        requestAnimationFrame:fn=>{raf.set(++id,fn);return id;},cancelAnimationFrame:i=>raf.delete(i)});
    const a={width:8000,height:6000},b={width:1024,height:800},canvas={ownerDocument:doc};
    const options={storyVersion:1,images:['a','b'],preloadedImages:new Map([['a',a],['b',b]]),
        playbackClock:{getTime:()=>now},motion:'still',duration:4,startDelay:1,transition:'cut'};
    function tick(t){
        now=t;const [key,fn]=raf.entries().next().value;raf.delete(key);fn(t*1000);
    }
    const ctrl=mount(canvas,g,options);
    assert.equal(g.current,a);assert.ok(ctrl.inspect().pixels<=2073600);
    tick(3.1);assert.equal(g.current,b);
    tick(5);assert.equal(g.current,b);assert.equal(raf.size,0);
    ctrl.update({...options,loop:true});ctrl.play();tick(5.25);assert.equal(g.current,a);
    ctrl.pause();assert.equal(raf.size,0);
    ctrl.update({...options,holdLast:false},5);assert.equal(g.current,null);
    ctrl();ctrl();assert.equal(ctrl.inspect().pixels,0);
});
test('PHP export loads Photo Story and its shared offline renderers',()=>{
    const php=spawnSync('php',['-r',`require_once 'templates/player/offline-player-template.php';
        echo buildOfflineEngineBootstrap(['slideshow'=>file_get_contents('effects/slideshow-engine.js')],'window.PLAYER_BOOTSTRAP.inlineEngines');`],{cwd:root,encoding:'utf8'});
    assert.equal(php.status,0,php.stderr);
    const bootstrap={inlineEngines:{}};
    vm.runInNewContext(php.stdout,{window:{PLAYER_BOOTSTRAP:bootstrap}});
    assert.equal(typeof bootstrap.inlineEngines.slideshow.mount,'function');
});

test('Photo Story offline Chromium authoring, playback and portable export',{skip:process.env.MOVEMENT_TEST_STORY_BROWSER!=='1'},()=>{
    const env={...process.env,MOVEMENT_STORY_FIXTURE:path.join(os.tmpdir(),'movement-story-'+Date.now())};
    delete env.ELECTRON_RUN_AS_NODE;
    const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/story-browser.cjs')],{env,encoding:'utf8',windowsHide:true,timeout:140000});
    assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
    assert.match(result.stdout,/STORY_BROWSER_OK/);
});
