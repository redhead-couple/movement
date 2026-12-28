const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {loadEffectEngineSource} = require('./helpers/effect-engine-source.cjs');
const {buildPortablePlayerHtml} = require('../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname,'..');
const source = loadEffectEngineSource(path.join(root,'effects/frame-animation-engine.js'));
const api = {};
vm.runInNewContext(source, api);
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-7, a+' should equal '+b);

test('frame defaults use the speech track even when slide timing and music differ',async()=>{
    const logic=fs.readFileSync(path.join(root,'studio/editor/json-maker-logic.js'),'utf8');
    const slide={audio:'speech.wav',audioLayers:[{src:'speech.wav'},{src:'song.wav'}],duration:20,afterSpeechSeconds:3};
    const env={state:{slides:[slide]},activeSlideIndex:0,File:class {},
        resolveAudioPreviewUrl:(src,i)=>src+'-'+i,
        getClipDuration:async(src,key)=>key==='speech.wav-0'?5.625:50};
    vm.runInNewContext(logic.slice(logic.indexOf('function getFrameSpeechDuration()'),logic.indexOf('function buildEffectsHubImageUrl')),env);
    assert.equal(await env.getFrameSpeechDuration(),5.625);
    slide.audio=null;slide.audioLayers[0]={};
    assert.equal(await env.getFrameSpeechDuration(),20);
    delete slide.duration;
    assert.equal(await env.getFrameSpeechDuration(),3);
});

test('relative speed, easing and holds keep the point pose and stride distance stable',()=>{
    const opts={startX:0,endX:1,startSize:.25,endSize:.25,syncSteps:true,stride:1,travelDuration:6,
        easing:'both',pathPoints:[{x:.5,y:.5,speed:2,rotation:45,opacity:.3,size:.4,pause:1}]};
    const path=api.framePath(opts,1280,720),p=path.progressAt(0);
    for (const time of [p,p+.1]) {
        const pose=path.at(time);
        close(pose.x,.5);close(pose.size,.4);close(pose.angle,Math.PI/4);close(pose.opacity,.3);
        close(pose.steps,path.cycles/2);
    }
    close(path.at(1).steps,path.cycles);
    close(path.at(1).x,1);
    const constant=api.framePath({...opts,pathPoints:[],stride:2},1280,720);
    close(constant.cycles,2);
    close(constant.at(.5).steps,1);
    const fast=api.framePath({...opts,easing:'linear',pathPoints:[{x:.5,y:.5,speed:3}]},1280,720);
    assert.ok(fast.at(.25).x<.25 && fast.at(.75).x>.75);
});

test('portable playback uses distance for steps and leaves the shadow on the ground',()=>{
    const config={frames:['img/a.png','img/b.png'],startX:0,endX:1,startY:.5,endY:.5,
        syncSteps:true,stride:2,travelDuration:5,sequenceDuration:1,groundShadow:true,groundY:.8,
        pathPoints:[{x:.5,y:.5,pause:1}]};
    const html=buildPortablePlayerHtml(root,{schemaVersion:2,slides:[{foregroundLayers:[{effect:{engine:'frame-animation',config}}]}]});
    let tick,frame,ground;
    const env={window:{},requestAnimationFrame(cb){tick=cb;return 1;},cancelAnimationFrame(){}};
    vm.runInNewContext([...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1],env);
    const ctx={clearRect(){},save(){},restore(){},scale(){},translate(x,y){ground=y;},fillRect(){},
        createRadialGradient(){return {addColorStop(){}};},drawImage(img){frame=img.name;}};
    const preloadedImages=new Map(config.frames.map(name=>[name,{name,complete:true,naturalWidth:50,naturalHeight:50}]));
    const stop=env.window.PLAYER_BOOTSTRAP.inlineEngines['frame-animation'].mount({width:1000,height:500},ctx,{...config,preloadedImages});
    for(const [ms,i] of [[0,0],[750,0],[1100,1],[2100,0],[2750,0],[4150,1],[2250,0]]) {
        tick(ms);assert.equal(frame,config.frames[i]);close(ground,400);
    }
    stop();
});

test('holds and dissolves follow the actual outgoing pose in both directions',()=>{
    const cfg = {sequenceDuration:2, frameTransition:'auto', frameEdits:[{duration:.5},{duration:1},{duration:.5}]};
    for (const mode of ['loop','reverse','once','pingpong']) {
        const frame = api.frameSequence({...cfg,sequencePlayback:mode},3);
        assert.equal(frame(.499).index,mode==='reverse'?2:0);
        assert.equal(frame(.499).next,undefined);
        assert.equal(frame(1.375).index,1);
        assert.equal(frame(1.375).next,mode==='reverse'?0:2);
        close(frame(1.375).amount,.5);
        assert.equal(frame(1.375,1.5).next,undefined);
        assert.equal(frame(2.25).index,{once:2,reverse:2,loop:0,pingpong:1}[mode]);
        if (mode==='pingpong') assert.equal(frame(3).index,0);
    }
    const frame = api.frameSequence({...cfg,sequencePlayback:'random'},3);
    const indices = Array.from({length:40},(_,i)=>frame(i*.25).index);
    assert.equal(new Set(indices).size,3);
    for (let i=39;i>=0;i--) assert.equal(frame(i*.25).index,indices[i]);
});

test('exact frame cues suppress only the incoming fade and use the actual first pass',()=>{
    const cfg={sequenceDuration:3,frameTransition:'auto',frameEdits:[{},{cutIn:true},{}]};
    const sample=api.frameSequence(cfg,3);
    assert.equal(sample(.999).next,undefined);
    assert.equal(sample(1).index,1);
    assert.equal(sample(1.99).next,2);
    assert.equal(api.frameSequence({...cfg,frameEdits:[]},3)(.999).next,1);
    for (const mode of ['reverse','random','pingpong','loop','once']){
        const play=api.frameSequence({...cfg,sequencePlayback:mode},3);
        play(15);
        const order=Array.from(play.firstPass());
        assert.equal(new Set(order).size,3);
        order.forEach((id,i)=>assert.equal(play(i).index,id));
    }
});

test('selection loops only the chosen images and speech time controls full preview',()=>{
    let tick,frame,at=0;
    const env={requestAnimationFrame(cb){tick=cb;return 1;},cancelAnimationFrame(){}};
    vm.runInNewContext(source,env);
    const frames=['one','two','three','four'];
    const ctx={clearRect(){frame=null;},save(){},restore(){},drawImage(img){frame=img.name;}};
    const preloadedImages=new Map(frames.map(name=>[name,{name,complete:true,naturalWidth:50,naturalHeight:50}]));
    const stop=env.mount({width:1000,height:500},ctx,{frames,preloadedImages,editorPreview:true,
        startDelay:.5,travelDuration:5,sequencePlayback:'once',sequenceDuration:1,
        frameEdits:[.1,.2,.3,.4].map(duration=>({duration})),
        previewState:{mode:'frames',progress:0,indices:[1,3]}});
    for(const [ms,expected] of [[0,'two'],[199,'two'],[200,'four'],[600,'two'],[1500,'four']]){
        tick(ms);assert.equal(frame,expected);
    }
    stop.preview({},{mode:'cue',seconds:.85});assert.equal(frame,'three');
    stop.preview({},{mode:'play',clock:()=>at});
    at=.2;tick(1600);assert.equal(frame,null);
    at=1.35;tick(1700);assert.equal(frame,'four');
    at=.5;tick(1900);assert.equal(frame,'one');
    stop();
});

test('pauses consume real travel seconds and easing preserves endpoints',()=>{
    const options = {startX:0,endX:1,startY:.5,endY:.5,travelDuration:4,pathPoints:[{x:.5,y:.5,pause:1}]};
    const path = api.framePath(options,800,400);
    close(path.at(.25).x,1/3);
    close(path.at(.38).x,.5);
    close(path.at(.62).x,.5);
    close(path.at(.75).x,2/3);
    const curve = api.framePath({...options,pathPoints:[{x:.5,y:.1}],easing:'both',followPath:true},800,400);
    close(curve.at(0).x,0);close(curve.at(1).x,1);
    close(curve.at(.5).y,.1);
    assert.ok(curve.at(.1).angle<0 && curve.at(.9).angle>0);
    const speed = easing => api.framePath({...options,easing,pathPoints:[]},800,400).at(.25).x;
    assert.ok(speed('in')<speed('linear') && speed('out')>speed('linear'));
});

test('portable player combines a moving camera, alternate trips, anchor offsets and rotation',()=>{
    const config = {frames:['img/pose.png'],imgSrc:'img/sky.png',travelDuration:2,loops:2,
        alternate:true,flipReturn:true,flipY:true,startX:.25,endX:.75,startY:.5,endY:.5,
        endZoom:2,endPanX:1,endRotation:90,anchor:'feet',frameEdits:[{offsetX:.1,offsetY:.1,scale:2}]};
    const html = buildPortablePlayerHtml(root,{schemaVersion:2,slides:[{foregroundLayers:[{effect:{engine:'frame-animation',config}}]}]});
    let tick;
    const env = {window:{},requestAnimationFrame(cb){tick=cb;return 1;},cancelAnimationFrame(){}};
    vm.runInNewContext([...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1],env);
    const canvas = {};
    const image = (naturalWidth,naturalHeight) => ({naturalWidth,naturalHeight,complete:true});
    const preloadedImages = new Map([['img/pose.png',image(100,50)],['img/sky.png',image(800,400)]]);
    const ops = [];
    const ctx = {clearRect(){ops.length=0;},save(){},restore(){},drawImage(img,...args){ops.push(args);},
        translate(x,y){ops.push([x,y]);},rotate(angle){ops.push(angle);},scale(x,y){ops.push([x,y]);}};
    const stop = env.window.PLAYER_BOOTSTRAP.inlineEngines['frame-animation'].mount(canvas,ctx,{...config,preloadedImages});
    tick(0);tick(1000);
    assert.deepEqual(ops,[[-300,-100,1200,600],[400,200],Math.PI/4,[1,-1],[-180,-180,400,200]]);
    tick(3000);
    assert.deepEqual(ops,[[-300,-100,1200,600],[400,200],Math.PI/4,[-1,-1],[-180,-180,400,200]]);
    tick(3500);close(ops[1][0],300);
    stop();
});

test('duplicate frames load each distinct image once and retain frame order',()=>{
    const requests=[];
    let media;
    const env={requestAnimationFrame(){return 1;},cancelAnimationFrame(){}};
    vm.runInNewContext(source,env);
    const frames=['first',...Array(39).fill('repeated'),'last','first'];
    const stop=env.mount({width:100,height:100},{},{frames,editorPreview:true,
        preloadedImages:{get(src){requests.push(src);return {src,naturalWidth:50,naturalHeight:50};}},
        onMedia:images=>media=images});
    assert.deepEqual(requests,['first','repeated','last']);
    assert.deepEqual(Array.from(media,image=>image.src),frames);
    assert.equal(media[1],media[39]);
    stop();
});

test('large backgrounds are scaled once and static holds skip repeated paints',()=>{
    let tick, scales=0, paints=0;
    const env = {requestAnimationFrame(cb){tick=cb;return 1;},cancelAnimationFrame(){}};
    vm.runInNewContext(source,env);
    const cache = {getContext(){return {drawImage(){scales++;}};}};
    const canvas = {ownerDocument:{createElement(){return cache;}}};
    const ctx = {clearRect(){paints++;},drawImage(){},save(){},restore(){}};
    const image = {complete:true,naturalWidth:3840,naturalHeight:2160};
    const stop = env.mount(canvas,ctx,{imgSrc:'sky',frames:['pose'],preloadedImages:new Map([['sky',image],['pose',image]]),
        travelDuration:1,startDelay:.5});
    assert.equal(canvas.width,1920);assert.equal(canvas.height,1080);
    tick(0);tick(100);tick(200);assert.equal(paints,1);
    tick(500);tick(516);assert.equal(paints,2);
    tick(534);assert.equal(paints,3);
    tick(1600);tick(1700);assert.equal(paints,4);
    assert.equal(scales,1);
    stop();assert.equal(cache.width,1);
});

test('foreground references only size the stage, including during delays and after the last frame',()=>{
    const images = new Map(['reference','pose'].map(name=>[name,{name,complete:true,naturalWidth:100,naturalHeight:50}]));
    const drawn = [], canvas = {width:1920,height:1080};
    let tick, ready = false;
    const env = {requestAnimationFrame(cb){ tick=cb; return 1; },cancelAnimationFrame(){}};
    vm.runInNewContext(source,env);
    const ctx = {clearRect(){drawn.length=0;},save(){},restore(){},drawImage(img){drawn.push(img.name);}};
    const config = {imgSrc:'reference',frames:['pose'],preloadedImages:images,startDelay:1,travelDuration:2,
        layerPlacement:'foreground',onTransparentFrame(){ready=true;}};
    const stop = env.mount(canvas,ctx,config);
    tick(0);assert.equal(ready,true);assert.deepEqual(drawn,[]);
    assert.deepEqual([canvas.width,canvas.height],[100,50]);
    tick(1500);assert.deepEqual(drawn,['pose']);
    tick(3100);assert.deepEqual(drawn,[]);stop();
    const stop2 = env.mount(canvas,ctx,{...config,slideBackgroundImage:{naturalWidth:600,naturalHeight:800}});
    tick(0);tick(1500);
    assert.deepEqual([canvas.width,canvas.height],[600,800]);
    assert.deepEqual(drawn,['pose']);stop2();
});

test('two frame animations share the slide background in the editor, player and portable file',
    {skip:process.env.MOVEMENT_TEST_OFFLINE_BROWSER!=='1'},()=>{
        const env = {...process.env};delete env.ELECTRON_RUN_AS_NODE;
        const result = require('node:child_process').spawnSync(require('electron'),
            [path.join(__dirname,'fixtures/frame-layers-browser.cjs')],{env,encoding:'utf8',windowsHide:true,timeout:45000});
        assert.equal(result.status,0,result.stdout+result.stderr);
        assert.match(result.stdout,/Frame layers passed/);
    });

test('editor handles presets, alignment, path drawing, scrubbing and a saved round trip',
    {skip:process.env.MOVEMENT_TEST_OFFLINE_BROWSER!=='1'},()=>{
        const env = {...process.env};delete env.ELECTRON_RUN_AS_NODE;
        const result = require('node:child_process').spawnSync(require('electron'),
            [path.join(__dirname,'fixtures/frame-editor-browser.cjs')],{env,encoding:'utf8',windowsHide:true,timeout:45000});
        assert.equal(result.status,0,result.stdout+result.stderr);
        assert.match(result.stdout,/Frame editor browser checks passed/);
    });
