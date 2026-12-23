const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const source = loadEffectEngineSource(path.join(__dirname, '../effects/affection-engine.js'));
function engine(globals = {}) {
    return vm.runInNewContext(source + '\n({celebrationBeat,celebrationSettings,celebrationRoute,celebrationSize,celebrationAmount,celebrationSamples,PRESETS,KINDS,particleLimit,mount})',globals);
}

test('All styles have bounded defaults and a hard render budget',()=>{
    const {celebrationSettings,celebrationSize,PRESETS,KINDS,particleLimit}=engine();
    assert.equal(Object.keys(PRESETS).length,13);
    assert.equal(Object.keys(KINDS).length,8);
    for(const kind of Object.keys(KINDS)){
        const c=celebrationSettings({kind});
        assert.ok(particleLimit(kind)<=120);
        assert.ok(Math.ceil(c.startIntensity*particleLimit(kind)/100)<=72,kind);
    }
    const c=celebrationSettings({kind:'__proto__',startIntensity:120,delay:-1,speed:800,opacity:2,
        path:Array(800).fill(4),centers:Array(20).fill(-1)});
    assert.deepEqual([c.kind,c.startIntensity,c.delay,c.speed,c.opacity,c.path.length,c.centers.length],
        ['hearts',100,0,300,1,500,12]);
    assert.equal(c.path[0],1);assert.equal(c.centers[0],0);
    for(const [w,h] of [[8000,6000],[9000,17000],[1,999999],[100000,1],[960,540]]){
        const s=celebrationSize(w,h);
        assert.ok(s.width*s.height<=921600 && s.width<=8192 && s.height<=8192);
        assert.ok(s.width>=1&&s.height>=1);
        if(Math.min(w,h)>1)assert.ok(Math.abs(s.width/s.height-w/h)<.005);
    }
});

test('Old Affection anchors, curve, shape, speed, size, color and spread are preserved',()=>{
    const {celebrationSettings,celebrationRoute}=engine();
    const a=celebrationSettings({startX:.2,endX:.8,startY:.6,endY:.6,shape:'heart',speed:1.5,
        flowRate:6,curveHeight:-100,spread:18,color:'#ff00aa',size:17});
    assert.deepEqual([a.kind,a.motion,a.speed,a.startIntensity,a.size,a.spread,a.color,a.sound],
        ['hearts','path',150,60,17,18,'#ff00aa','off']);
    const r=celebrationRoute(a,1000,500);
    assert.deepEqual([r[0],r[1],r[256],r[257],r[512],r[513]],[200,300,500,250,800,300]);
    assert.equal(celebrationSettings({shape:'orb'}).kind,'orb');
    const p=celebrationRoute({...a,path:[0,0,.01,0,.02,0,1,0]},400,250);
    assert.equal(p[256],200,'speed follows distance along a hand-drawn route');
});

test('Duration bounds both modes and leaves old continuous effects unchanged',()=>{
    const {celebrationSettings,celebrationAmount}=engine();
    const c=celebrationSettings({mode:'burst',startIntensity:80,endIntensity:30,delay:1,duration:4});
    assert.deepEqual([0,1,3,5,20].map(t=>celebrationAmount(c,t)),[0,.8,.55,0,0]);
    const continuous={...c,mode:'continuous'};
    assert.equal(celebrationAmount(continuous,3),.55);
    assert.equal(celebrationAmount(continuous,5),0);
    assert.equal(celebrationAmount({...continuous,magicVersion:1},10),.3);
    assert.ok(celebrationAmount(celebrationSettings({shape:'heart',flowRate:6}),45)>0);
});

test('Bursts use a bounded slide clock, with speech taking precedence over regular repeats',()=>{
    const {celebrationBeat:beat,celebrationSettings:settings}=engine();
    const c=settings({mode:'burst',delay:1,duration:9,repeats:3,interval:4});
    assert.equal(beat(c,0),null);
    assert.equal(beat(c,1).local,0);assert.equal(beat(c,4),null);
    assert.equal(beat(c,5).index,1);assert.equal(beat(c,9.25).duration,1);
    assert.equal(beat(c,10),null);
    const marked=settings({...c,cues:[6,2,NaN,-.5,6,2.25]});
    assert.deepEqual(Array.from(marked.cues),[2,2.25,6]);
    assert.equal(beat(marked,1.25),null);
    assert.equal(beat(marked,2.1).duration,.25);
    assert.equal(beat(marked,2.5).local,.25);
    assert.equal(beat(marked,5),null);
    assert.equal(beat(marked,6).index,2);
    assert.equal(beat(marked,2.5).index,1);
});
test('Shape routes stay proportional, hand drawings keep their endpoints and brush input is bounded',()=>{
    const {celebrationRoute:route,celebrationSettings:settings}=engine();
    for(const outline of ['circle','heart','star']){
        const path=route(settings({motion:'shape',outline}),1000,500);
        assert.deepEqual(Array.from(path.slice(0,2)),Array.from(path.slice(-2)));
        assert.ok(path.every((v,i)=>i%2?v>=0&&v<=500:v>=300&&v<=700));
    }
    const c=settings({motion:'shape',outline:'drawn',path:[.1,.2,.9,.8],
        strokes:Array(100).fill({points:[1.5,-1,NaN,2],width:5}),targetX:2,repeats:999,interval:0});
    const path=route(c,1000,500);
    assert.deepEqual([path[0],path[1],path[512],path[513]],[100,100,900,400]);
    assert.deepEqual([c.strokes.length,c.strokes[0].width,c.targetX,c.repeats,c.interval],[40,.6,1,32,.1]);
    assert.deepEqual(Array.from(c.strokes[0].points),[1,0]);
});

test('Local applause, cheering, chimes and pops generate distinct bounded samples',()=>{
    const {celebrationSamples}=engine();
    const signatures=new Set();
    for(const kind of ['applause','cheer','chime','pop']){
        const a=celebrationSamples(kind);
        assert.ok(a.every(v=>Number.isFinite(v)&&Math.abs(v)<=1));
        assert.ok(a.some(v=>Math.abs(v)>.1));
        signatures.add(a.slice(0,18000).reduce((sum,n)=>sum+n*n,0));
    }
    assert.equal(signatures.size,4);
});

function harness(extra={}){
    let frame=null,timer=null;
    const state={images:0,copies:0,draws:0,sources:0,closed:0,opened:0,events:new Set()};
    const doc={hidden:false,addEventListener(type,f){state.events.add(f);},removeEventListener(type,f){state.events.delete(f);},
        createElement(){return {getContext(){return {drawImage(){state.copies++;}};}};}};
    class AudioContext{
        constructor(){state.opened++;}
        createGain(){return {gain:{setTargetAtTime(v){state.volume=v;}},connect(){}};}
        createBuffer(n,len,rate){return {duration:len/rate,getChannelData:()=>new Float32Array(len)};}
        createBufferSource(){return {start(){state.sources++;},stop(){state.sources--;},connect(){},disconnect(){}};}
        close(){state.closed++;return Promise.resolve();}
    }
    const ctx={translate(){},rotate(){},scale(){},save(){},restore(){},setTransform(){},clearRect(){state.draws++;state.alphas=[];},drawImage(){state.images++;state.alphas.push(this.globalAlpha);},fillRect(){},
        beginPath(){},moveTo(){},lineTo(){},arc(){},fill(){},stroke(){}};
    const api=engine({AudioContext,performance:{now:()=>0},
        requestAnimationFrame(fn){assert.equal(frame,null);frame=fn;return 1;},cancelAnimationFrame(){frame=null;},
        setTimeout(fn){assert.equal(timer,null);timer=fn;return 1;},clearTimeout(){timer=null;},...extra});
    const attach=(config={})=>api.mount({ownerDocument:doc},ctx,{kind:'custom',imgSrc2:'two',imgSrc:'one',
        preloadedImages:new Map([['one',{width:8000,height:6000}],['two',{width:650,height:720}]]),...config});
    const tick=now=>{const cb=frame;frame=null;cb(now);};
    const wake=()=>{const cb=timer;timer=null;cb();};
    return {doc,state,tick,attach,wake,pending:()=>Number(!!timer)+Number(!!frame)};
}


test('Continuous preview and playback stop particles and audio after delay plus duration',()=>{
    for(const preview of [true,false]){
        const h=harness();
        let elapsed,playing;
        const stop=h.attach({mode:'continuous',delay:1,duration:2,startIntensity:60,endIntensity:60,
            celebrationPreview:preview, sound:'pop', onCelebrationTime:(t,running)=>{elapsed=t;playing=running;}});
        if(preview)stop.play();
        h.tick(500);assert.equal(h.state.sources,0);
        if(!preview)h.wake();
        h.tick(1100);assert.equal(h.state.sources,1);
        h.tick(2940);assert.equal(playing,true);
        const images=h.state.images;
        h.tick(3050);assert.equal(elapsed,3);assert.equal(playing,false);
        assert.equal(h.state.images,images+1,'only the slide picture remains');
        assert.equal(h.state.sources,0);assert.equal(h.pending(),0);
        stop();
    }
});
test('Continuous slide timing follows the running clock including delay and late metadata',()=>{
    let end=null,elapsed,playing;
    const h=harness();
    const stop=h.attach({mode:'continuous',keepUntilSlideEnd:true,duration:1,delay:.5,plannerDuration:3,sound:'pop',
        playbackClock:{getTime:t=>t/1000,getDuration:()=>end},onCelebrationTime:(t,r)=>{elapsed=t;playing=r;}});
    h.tick(250);assert.equal(h.state.sources,0);h.wake();
    h.tick(2100);assert.equal(h.state.sources,1);assert.ok(playing);
    end=6;
    h.tick(5800);assert.ok(playing);assert.ok(h.state.alphas.length>1);
    h.tick(6050);assert.equal(elapsed,6);assert.equal(playing,false);
    assert.equal(h.state.sources,0);assert.equal(h.pending(),0);stop();
});
test('Shortening a slide adjusts the fade while manual timing, old effects and bursts remain independent',()=>{
    const clock={getTime:t=>t/1000,getDuration:()=>3};
    const h=harness();
    const stop=h.attach({mode:'continuous',keepUntilSlideEnd:true,duration:10,delay:1,ending:'fade',playbackClock:clock});
    h.tick(2900);assert.ok(Math.max(...h.state.alphas.slice(1))<.16);
    h.tick(3050);assert.equal(h.pending(),0);stop();
    for(const config of [{mode:'continuous',magicVersion:2},{mode:'continuous',keepUntilSlideEnd:false},
        {mode:'burst',keepUntilSlideEnd:true},{mode:'burst',cues:[.2,.6],keepUntilSlideEnd:true}]){
        const m=harness();
        const dispose=m.attach({...config,duration:1,playbackClock:clock});
        m.tick(1200);assert.equal(m.pending(),0);dispose();
    }
});
test('A reduced motion still clears at the continuous stop time',()=>{
    const h=harness({matchMedia:()=>({matches:true})});
    const stop=h.attach({mode:'continuous',duration:.5});
    h.tick(0);const images=h.state.images;h.wake();h.tick(510);
    assert.equal(h.state.images,images+1);assert.equal(h.pending(),0);stop();
});

test('Live edits reuse both pictures, throttle frames and cancel completed bursts',()=>{
    const {attach,state,tick,pending,doc}=harness();
    const settings={kind:'custom',startIntensity:100,mode:'burst',duration:2};
    const stop=attach(settings);
    assert.equal(state.copies,2);
    tick(0);const paints=state.draws;tick(16);assert.equal(state.draws,paints);
    tick(40);assert.equal(state.draws,paints+1);
    for(let i=0;i<180;i++)stop.update({...settings,size:30+i%80});
    assert.equal(state.copies,2);assert.equal(state.opened,0);assert.equal(pending(),1);
    doc.hidden=true;for(const f of state.events)f();assert.equal(pending(),0);
    doc.hidden=false;for(const f of state.events)f();assert.equal(pending(),1);
    tick(2100);assert.equal(pending(),0);
    stop.play();stop.play();stop.seek(.7);assert.equal(pending(),0);
    stop();stop();stop.play();assert.equal(state.events.size,0);assert.equal(pending(),0);
});
test('A disposed instance ignores late custom media and reduced motion holds a still frame',()=>{
    let image;
    const h=harness({Image:class{constructor(){image=this;}},matchMedia:()=>({matches:true})});
    const old=h.attach({imgSrc2:'other'});
    const late=image.onload;old();late();
    assert.equal(h.state.draws,0);assert.equal(h.pending(),0);
    const current=h.attach({magicVersion:1});h.tick(0);assert.equal(h.state.draws,1);
    assert.equal(h.pending(),0);current();
});
test('Gentle endings fade all ordinary particles or let each finish without another cycle',()=>{
    for(const ending of ['stop','fade','finish']){
        const h=harness();
        const stop=h.attach({ending,duration:5,speed:100,mode:'continuous',motion:'up',startIntensity:100});
        h.tick(500);assert.ok(h.state.alphas.length>30);
        h.tick(4800);
        const opacity=h.state.alphas.slice(1);
        if(ending==='fade'){
            assert.ok(opacity.length>30);
            assert.ok(Math.abs(Math.max(...opacity)-.2)<1e-6);
        }else if(ending==='finish')assert.ok(opacity.length<10);
        else assert.equal(Math.max(...opacity),1);
        h.tick(5000);assert.deepEqual(h.state.alphas,[1]);stop();
    }
});
test('Marked bursts stop sound in gaps, restart and stop on time',()=>{
    const h=harness();
    const stop=h.attach({mode:'burst',duration:8,cues:[1,5],sound:'pop'});
    for(const [t,count] of [[100,0],[1100,1],[3600,0],[5200,1],[8050,0]]){
        h.tick(t);assert.equal(h.state.sources,count);
    }
    assert.equal(h.pending(),0);stop();
});
test('Mixing pictures prepares each tile once and preserves the particle budget',()=>{
    const h=harness();
    const stop=h.attach({images:Array(20).fill('two'),startIntensity:100,mode:'continuous',motion:'shape'});
    assert.equal(h.state.copies,9);
    h.tick(200);h.tick(400);
    assert.equal(h.state.copies,9);assert.ok(h.state.images<=3*61);stop();
});

test('Audio respects speech, delay, pause and cleanup',()=>{
    const {attach,state,tick}=harness();
    const c={kind:'custom',volume:50,sound:'chime',playbackClock:{getTime:t=>t/1000,isNarrating:()=>true}};
    const stop=attach(c);tick(200);assert.equal(state.sources,1);assert.equal(state.volume,.14);
    stop.pause();assert.equal(state.sources,0);stop.play();tick(300);assert.equal(state.sources,1);
    stop.update({...c,sound:'off'});assert.equal(state.sources,0);assert.equal(state.closed,1);
    stop.update({...c,delay:2});tick(400);assert.equal(state.sources,0);
    stop.play();tick(2400);assert.equal(state.sources,1);
    stop();stop();assert.equal(state.sources,0);assert.equal(state.closed,2);
});

test('Magic & Celebration in the Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_CELEBRATION_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-celebration-' + Date.now());
    const env = { ...process.env, MOVEMENT_CELEBRATION_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/celebration-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /CELEBRATION_BROWSER_OK/); console.log(result.stdout.trim());
});
