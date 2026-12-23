const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const source = loadEffectEngineSource(path.join(__dirname, '../effects/rain-engine.js'));
function engine(globals = {}) {
    return vm.runInNewContext(source + '\n({WEATHER,PRESETS,weatherSettings,weatherSize,weatherIntensity,weatherPreset,weatherSamples,weatherGain,stormPhase,MAX_STROKES,MAX_POINTS,mount})',globals);
}

test('Bounded defaults, presets, legacy wind and old Rain styles',()=>{
    const {weatherSettings,WEATHER,PRESETS,weatherPreset,weatherSize}=engine();
    const c=weatherSettings();
    assert.equal(c.sound,'off');
    assert.equal(Object.keys(WEATHER).length,6);
    assert.equal(Object.keys(PRESETS).length,12);
    for(const [name,type] of Object.entries(WEATHER)){
        const def=weatherSettings({kind:name});
        assert.ok(type.limit<=120 && Math.ceil(type.limit*def.startIntensity/100)<=72);
    }
    for(const key of Object.keys(PRESETS)){
        const p=weatherPreset(key);
        assert.equal(weatherSettings(p).kind,p.kind);
    }
    const old=weatherSettings({speed:15,count:100,wind:-6,color:'#ffaaaa',length:34,blendMode:'screen',opacity:.45});
    assert.equal(old.kind,'rain');assert.ok(old.angle>180);
    assert.deepEqual([old.length,old.color,old.opacity,old.blendMode],[34,'#ffaaaa',.45,'screen']);
    assert.equal(weatherSettings({count:1e90}).startIntensity,100);
    assert.equal(weatherSettings({kind:'__proto__',startIntensity:1234}).kind,'rain');
    const invalid=weatherSettings({kind:'leaves',startIntensity:-1,endIntensity:110,size:1e6,speed:1e6,angle:-1});
    assert.deepEqual([invalid.startIntensity,invalid.endIntensity,invalid.size,invalid.speed,invalid.angle],[0,100,225,300,0]);
    for(const [w,h] of [[8000,6000],[9000,15000],[1,20000],[999999,1],[1024,600]]){
        const s=weatherSize(w,h);
        assert.ok(s.width*s.height<=921600 && s.width<=8192 && s.height<=8192);
        assert.ok(s.width>=1 && s.height>=1);
        if(Math.min(w,h)>1)assert.ok(Math.abs(s.width/s.height-w/h)<.005);
    }
});

test('Build, fade, delay and continuing at the final intensity use slide seconds',()=>{
    const {weatherSettings,weatherIntensity}=engine();
    const c=weatherSettings({startIntensity:0,endIntensity:80,delay:1,duration:4});
    const times=[0,1,3,5,12];
    assert.deepEqual(times.map(t=>weatherIntensity(c,t)),[0,0,.4,.8,.8]);
    assert.deepEqual(times.map(t=>weatherIntensity({...c,startIntensity:80,endIntensity:0},t)),[0,.8,.4,0,0]);
});

test('Each local ambience loop is audible, finite, repeatable and distinct',()=>{
    const {weatherSamples}=engine();
    const patterns=new Set();
    for(const kind of ['wind','rain','leaves','night','thunder']){
        const samples=weatherSamples(kind);
        assert.equal(samples.length,22050*6);
        assert.ok(samples.every(v=>Number.isFinite(v)&&Math.abs(v)<1));
        assert.ok(samples.some(v=>Math.abs(v)>.07));
        patterns.add(samples[200]);
        assert.equal(weatherSamples(kind)[200],samples[200]);
    }
    assert.equal(patterns.size,5);
});

test('Optional weather features are bounded and remain off in earlier slides',()=>{
    const {weatherSettings,MAX_STROKES,MAX_POINTS,stormPhase}=engine();
    const old=weatherSettings({weatherVersion:2,kind:'rain',sound:'match'});
    assert.deepEqual([old.lightning,old.thunder,old.gusts,old.second,old.duck,old.seamless,old.pile],
        [false,false,0,'',false,false,0]);
    const input={strokes:Array(180).fill({points:Array(200).fill(2),size:90}),ground:Array(1200).fill(-4),
        lightning:true,interval:.5,brightness:300,loopSeconds:.2,gusts:200,second:'rain',pile:999};
    const c=weatherSettings(input);
    assert.ok(c.strokes.length<=MAX_STROKES);
    assert.equal(c.strokes.reduce((n,s)=>n+s.points.length/2,0),MAX_POINTS);
    assert.equal(c.strokes[0].size,60);assert.equal(c.strokes[0].points[2],1);
    assert.equal(c.ground.length,512);assert.equal(c.ground[0],0);
    assert.deepEqual([c.interval,c.brightness,c.loopSeconds,c.gusts,c.second,c.pile],[6,100,2,100,'',25]);
    assert.equal(stormPhase(c,1),0);assert.equal(stormPhase(c,7),0);
    assert.equal(stormPhase({...c,kind:'snow'},1),-1);
    assert.equal(stormPhase({...c,kind:'snow',second:'rain'},1),0);
});
test('Sound envelope follows delay, audible speech and the actual slide ending',()=>{
    const {weatherSettings,weatherGain}=engine();
    const c=weatherSettings({delay:1,fadeIn:2,fadeOut:4,duck:true});
    assert.equal(weatherGain(c,0,20,false),0);
    assert.equal(weatherGain(c,2,20,false),.5);
    assert.equal(weatherGain(c,6,20,true),.28);
    assert.equal(weatherGain(c,12,20,false),1);
    assert.equal(weatherGain(c,18,20,false),.5);
    assert.equal(weatherGain(c,20,20,false),0);
});

function harness(extra={}){
    let frame=null,timer=null;
    const state={copies:0,draws:0,sources:0,closed:0,opened:0,events:new Set()};
    const doc={hidden:false,addEventListener(type,f){state.events.add(f);},removeEventListener(type,f){state.events.delete(f);},
        createElement(){return {getContext(){return {drawImage(){state.copies++;}};}};}};
    class AudioContext{
        constructor(){state.opened++;}
        createGain(){return {gain:{setTargetAtTime(v){state.volume=v;}},connect(){}};}
        createBuffer(n,len){return {getChannelData:()=>new Float32Array(len)};}
        createBufferSource(){return {start(){state.sources++;},stop(){state.sources--;},connect(){},disconnect(){}};}
        close(){state.closed++;return Promise.resolve();}
    }
    const ctx={save(){},restore(){},setTransform(){},clearRect(){state.draws++;},drawImage(){},fillRect(){},
        beginPath(){},moveTo(){},lineTo(){},arc(){},fill(){},stroke(){}};
    const api=engine({AudioContext,performance:{now:()=>0},
        requestAnimationFrame(fn){assert.equal(frame,null);frame=fn;return 1;},cancelAnimationFrame(){frame=null;},
        setTimeout(fn){assert.equal(timer,null);timer=fn;return 1;},clearTimeout(){timer=null;},...extra});
    const attach=(config={})=>api.mount({ownerDocument:doc},ctx,{imgSrc:'one',
        preloadedImages:new Map([['one',{width:8000,height:6000}]]),...config});
    const tick=now=>{const cb=frame;frame=null;cb(now);};
    const wake=()=>{const cb=timer;timer=null;cb();};
    return {doc,state,tick,attach,wake,pending:()=>Number(!!timer)+Number(!!frame)};
}

test('Steady weather follows a lengthened slide even after the cached Planner time',()=>{
    const h=harness();
    let end=null,elapsed;
    const stop=h.attach({duration:.4,plannerDuration:2.1,sound:'match',startIntensity:100,endIntensity:100,
        playbackClock:{getTime:(t,padded)=>{assert.equal(padded,true);return t/1000;},
            getDuration:padded=>{assert.equal(padded,true);return end;}},
        onWeatherTime:t=>{elapsed=t;}});
    h.tick(900);assert.equal(h.state.sources,1);
    end=8;h.tick(3500);const previous=h.state.draws;h.tick(7500);
    assert.ok(h.state.draws>previous);assert.equal(h.state.sources,1);
    h.tick(8050);assert.equal(elapsed,8);assert.equal(h.state.sources,0);
    assert.equal(h.pending(),0);stop();
});
test('Automatic fade spans the slide after delay and respects earlier saved ramps',()=>{
    const h=harness();
    const settings={duration:1,delay:1,sound:'rain',volume:100,startIntensity:100,endIntensity:0,
        playbackClock:{getTime:t=>t/1000,getDuration:()=>7}};
    const auto=h.attach({...settings,keepUntilSlideEnd:true});
    h.tick(500);h.wake();h.tick(4000);
    assert.ok(Math.abs(h.state.volume-Math.sqrt(.5))<.00001);
    h.tick(7000);assert.equal(h.state.sources,0);assert.equal(h.pending(),0);auto();
    const legacy=h.attach({...settings,weatherVersion:3});
    h.tick(2100);assert.equal(h.state.sources,0);assert.equal(h.pending(),0);legacy();
});
test('Manual Duration clears steady weather and sound in both preview and playback',()=>{
    for(const preview of [false,true]){
        const h=harness();let playing;
        const stop=h.attach({weatherPreview:preview,keepUntilSlideEnd:false,sound:'match',delay:1,duration:2,
            playbackClock:{getTime:t=>t/1000,getDuration:()=>10},onWeatherTime:(t,r)=>{playing=r;}});
        if(preview)stop.play();
        h.tick(1950);assert.equal(h.state.sources,1);const frames=h.state.draws;
        h.tick(3050);assert.equal(h.state.draws,frames+1);
        assert.equal(playing,false);assert.equal(h.state.sources,0);assert.equal(h.pending(),0);stop();
    }
});
test('Reduced motion clears a manual still at the stop time',()=>{
    const h=harness({matchMedia:()=>({matches:true})});
    const stop=h.attach({keepUntilSlideEnd:false,duration:1});
    h.tick(0);const frames=h.state.draws;h.wake();h.tick(1100);
    assert.equal(h.state.draws,frames+1);assert.equal(h.pending(),0);stop();
});

test('One throttled loop reuses the raster and stops on hide, fade and cleanup',()=>{
    const {doc,state,tick,attach,pending}=harness();
    const stop=attach();
    tick(0);const paints=state.draws;
    tick(10);tick(18);assert.equal(state.draws,paints);
    tick(35);assert.equal(state.draws,paints+1);
    assert.equal(state.opened,0);
    for(let i=0;i<120;i++)stop.update({kind:'rain',angle:i});
    assert.equal(state.copies,1);assert.equal(pending(),1);
    doc.hidden=true;for(const f of state.events)f();assert.equal(pending(),0);
    doc.hidden=false;for(const f of state.events)f();assert.equal(pending(),1);
    stop.update({startIntensity:50,endIntensity:0,duration:1});
    tick(1001);assert.equal(pending(),0);
    stop.play();stop.play();stop.pause();assert.equal(pending(),0);
    stop();stop();stop.play();assert.equal(state.events.size,0);assert.equal(pending(),0);
});

test('No late media callbacks or active work for reduced motion',()=>{
    let image;
    const h=harness({Image:class{constructor(){image=this;}},matchMedia:()=>({matches:true})});
    const old=h.attach({imgSrc:'two'});
    const late=image.onload;old();late();
    assert.equal(h.state.draws,0);assert.equal(h.pending(),0);
    const current=h.attach();h.tick(0);
    assert.equal(h.state.draws,1);assert.equal(h.pending(),0);current();
});

test('Audio follows the clock and stops on pause, delay, mute and disposal',()=>{
    const {state,tick,attach,pending}=harness();
    let time=0;
    const c={sound:'match',volume:20,startIntensity:100,endIntensity:100};
    const stop=attach({...c,playbackClock:{getTime:()=>time}});
    time=.3;tick(300);
    assert.equal(state.sources,1);assert.equal(state.volume,.2);
    stop.pause();assert.equal(state.sources,0);
    stop.play();time=.4;tick(400);assert.equal(state.sources,1);
    stop.update({...c,sound:'off'});assert.equal(state.sources,0);assert.equal(state.closed,1);
    stop.update({...c,delay:1});time=.6;tick(600);
    assert.equal(state.sources,0);assert.equal(pending(),1);
    stop.play();time=2;tick(2000);assert.equal(state.sources,1);
    stop();stop();assert.equal(state.sources,0);assert.equal(state.closed,2);assert.equal(pending(),0);
});

test('Weather & Atmosphere in the Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_WEATHER_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-weather-' + Date.now());
    const env = { ...process.env, MOVEMENT_WEATHER_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/weather-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /WEATHER_BROWSER_OK/); console.log(result.stdout.trim());
});
