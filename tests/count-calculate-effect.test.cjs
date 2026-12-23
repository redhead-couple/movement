const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const engine = path.resolve(__dirname, '../effects/adding-items-into-area-engine.js');
const sandbox = {};
vm.runInNewContext(loadEffectEngineSource(engine) +
    '\nglobalThis.api = { lessonPlan, lessonFrame, lessonGeometry, exportConfig, renderLesson, exerciseChoices, numberWord, generateExercises, LESSONS };', sandbox);
const {lessonPlan, lessonFrame, lessonGeometry, exportConfig, renderLesson, exerciseChoices, numberWord, generateExercises, LESSONS} = sandbox.api;

test('Nine lesson modes use matching equations, counters and quantities', () => {
    assert.equal(Object.keys(LESSONS).length,9);
    for(const [mode,a,b,answer,start,end] of [
        ['fraction',3,4,'3 / 4',0,3], ['count',5,1,'5',0,5], ['add',3,2,'3 + 2 = 5',3,5],
        ['subtract',7,3,'7 − 3 = 4',7,4], ['multiply',12,12,'12 × 12 = 144',0,144],
        ['divide',13,3,'13 ÷ 3 = 4  R 1',0,13], ['compare',3,5,'3  <  5',0,8],
        ['compare',3,3,'3  =  3',0,6], ['compare',6,1,'6  >  1',0,7],
        ['back',6,1,'0',6,0], ['skip',3,5,'5, 10, 15',0,15]
    ]){
        const p=lessonPlan({mode,a,b});
        assert.equal(p.answer,answer);
        assert.equal(lessonFrame(p,0).value,start);
        assert.equal(lessonFrame(p,p.last).value,end);
        assert.equal(lessonFrame(p,p.finish).answer,true);
        assert.equal(lessonGeometry(p,1280,720).items.length,p.count);
    }
});

test('Subtraction stops at zero and sharing handles empty groups, zero and remainders', () => {
    assert.equal(lessonPlan({mode:'subtract',a:4,b:9}).result,0);
    assert.equal(lessonPlan({mode:'divide',a:5,b:0}).c.b,1);
    assert.deepEqual([...lessonPlan({mode:'divide',a:2,b:5}).counts],[0,0,0,0,0,2]);
    const p=lessonPlan({mode:'divide',a:14,b:3});
    const {items}=lessonGeometry(p,900,600);
    assert.deepEqual([...items].sort((x,y)=>x.step-y.step).map(p=>p.group),[0,1,2,0,1,2,0,1,2,0,1,2,3,3]);
    for(const mode of ['count','add','subtract','divide','compare']){
        const zero=lessonPlan({mode,a:0,b:0,seconds:.3,wait:5,delay:1});
        assert.equal(zero.count,0);
        assert.ok(zero.last>zero.intro);
        assert.equal(lessonFrame(zero,.3).answer,true);
    }
});

function draw(plan,t){
    const labels=[];
    let items=0;
    const g = new Proxy({
        fillText(text){labels.push(text);},drawImage(){items++;}
    }, {get:(g,k)=>g[k]||(()=>{})});
    renderLesson(g,{},plan,lessonGeometry(plan,900,600),t,900,600);
    return {labels,items};
}

test('Think time masks the answer on the board, counter and number line, including after seeking', () => {
    const p=lessonPlan({mode:'add',a:3,b:2,seconds:7,wait:2,delay:1});
    assert.equal(draw(p,.9).items,3);
    assert.equal(p.finish-p.last,2);
    const hidden=draw(p,p.last+.2);
    assert.equal(hidden.items,5);
    assert.ok(hidden.labels.includes(p.question));
    assert.equal(hidden.labels.filter(l=>l==='?').length,2);
    assert.ok(!hidden.labels.includes('5'));
    assert.ok(draw(p,p.finish).labels.includes(p.answer));
    assert.deepEqual(draw(p,p.last+.2),hidden);
    assert.ok(!draw(lessonPlan({...p.c,reveal:false}),7).labels.includes('5'));
    const take=lessonPlan({mode:'subtract',a:5,b:2});
    assert.equal(draw(take,0).items,5);
    assert.equal(draw(take,8).items,3);
});

test('Layouts are stable and stay within the stage in landscape and portrait', () => {
    for(const layout of ['auto','rows','columns','circle','scatter']){
        for(const [w,h] of [[1280,720],[720,1280]]){
            for(const mode of Object.keys(LESSONS)){
                const p=lessonPlan({mode,layout,a:12,b:12});
                const {items,stage,size}=lessonGeometry(p,w,h);
                assert.ok(size>0);
                assert.equal(new Set(items.map(p=>p.x+','+p.y)).size,p.count);
                for(const item of items){
                    assert.ok(item.x>=stage.x&&item.x<=stage.x+stage.w);
                    assert.ok(item.y>=stage.y&&item.y<=stage.y+stage.h);
                }
            }
        }
    }
});

test('Lessons preserve manual areas, offline image references and switches through JSON', () => {
    const config=exportConfig({lesson:{mode:'multiply',object:'custom',sound:true,numbers:false,
        equation:false,line:false,board:false,reveal:false,regions:[null,{x:.4,y:.25,w:.2,h:.5}]},
        imgSrc2:'img/bear.png'});
    assert.deepEqual(exportConfig(JSON.parse(JSON.stringify(config))),config);
    assert.equal(config.imgSrc2,'img/bear.png');
    const {groups,stage}=lessonGeometry(lessonPlan(config.lesson),800,400);
    assert.equal(groups[1].x,stage.x+.4*stage.w);
    assert.equal(exportConfig({...config,lesson:{mode:'count',object:'apple'}}).imgSrc2,'');
    assert.equal(exportConfig({count:20}).lesson,undefined);
});

test('The slide clock controls animation, seeking stays silent and cues stop on disposal', () => {
    let clock=0, frame, cues=0, closed=false, displayed;
    const param={setValueAtTime(){},exponentialRampToValueAtTime(){}};
    const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})}, {get:(g,k)=>g[k]||(()=>{})});
    const doc={createElement:()=>({getContext:()=>ctx}),addEventListener(){},removeEventListener(){}};
    const runtime={
        performance:{now:()=>0}, Path2D:class {},
        requestAnimationFrame(callback){frame=callback;return 1;},cancelAnimationFrame(){frame=null;},
        AudioContext:class {
            state='running';
            get currentTime(){return clock;}
            createOscillator(){return {frequency:param,connect(){},start(){cues++;},stop(){}};}
            createGain(){return {gain:param,connect(){}};}
            async close(){closed=true;}
        }
    };
    vm.runInNewContext(loadEffectEngineSource(engine)+'\nglobalThis.mountTest = mount;',runtime);
    const dispose=runtime.mountTest({ownerDocument:doc},ctx,{
        lesson:{mode:'count',a:4,sound:true,seconds:8},
        playbackClock:{getTime:()=>clock},onLessonTime:t=>displayed=t
    });
    clock=1.7;frame(5000);
    assert.equal(displayed,1.7);
    assert.equal(cues,1);
    frame(5200);
    assert.equal(cues,1);
    dispose.seek(4);
    assert.equal(cues,1);
    dispose.play(4);
    clock=5;frame(9000);
    assert.equal(displayed,5);
    assert.equal(cues,2);
    dispose();
    assert.equal(closed,true);
    assert.equal(frame,null);
});

const voice={type:'device',name:'Class',lang:'en-US'};
const spoken=p=>Array.from(p.cues,x=>x.key).join(' ');

test('Count aloud, equation, both and question styles match the lesson and reveal timing',()=>{
    for(const [mode,a,b,style,expected] of [
        ['count',3,1,'count','1 2 3'],['back',3,1,'count','3 2 1 0'],
        ['skip',3,4,'count','4 8 12'],['count',0,1,'count','0'],
        ['subtract',5,2,'both','5 4 3 5 minus 2 equals 3'],
        ['add',3,2,'question','what-is 3 plus 2 5'],
        ['multiply',3,4,'equation','3 times 4 equals 12'],
        ['divide',13,3,'equation','13 divided-by 3 equals 4 remainder 1'],
        ['compare',3,3,'equation','3 equals 3'],['compare',5,4,'equation','5 greater-than 4']
    ]){
        const p=lessonPlan({mode,a,b,seconds:6,wait:1,voice:{...voice,style}});
        assert.equal(spoken(p),expected);
        if(style==='question'){
            const last=p.cues.at(-1);
            assert.equal(last.at,p.finish);
            assert.ok(p.last+1<=last.at+.001);
        }
        assert.ok(p.duration>=6);
        assert.ok(p.cues.at(-1).at+p.cues.at(-1).seconds<=p.duration);
    }
    for(const style of ['question','both','equation','count']){
        const hidden=lessonPlan({mode:'add',a:3,b:2,reveal:false,voice:{...voice,style}});
        assert.ok(!spoken(hidden).includes('5'));
    }
});

test('Recordings use measured duration, synchronized landings and pause without truncation',()=>{
    const clips={'1':{src:'speech/one.wav',seconds:1.7},'2':{src:'speech/two.wav',seconds:2.5},'3':{src:'speech/three.wav',seconds:1}};
    const p=lessonPlan({mode:'count',a:3,seconds:3,wait:.5,voice:{clips,pause:.3}});
    assert.ok(p.duration>7);
    p.cues.forEach((cue,i)=>{
        assert.equal(lessonFrame(p,cue.at).value,i+1);
        if(i)assert.ok(cue.at>=p.cues[i-1].at+p.cues[i-1].seconds+.299);
    });
    assert.equal(p.cues[2].at,p.finish);
    const missing=lessonPlan({mode:'add',a:1,b:2,voice:{clips,style:'equation'}});
    assert.deepEqual([...missing.missing],['plus','equals']);
    assert.equal(spoken(missing),'');
    assert.equal(lessonPlan({mode:'add'}).cues,undefined);
});

test('Slide narration can finish before the first voice cue and the animation',()=>{
    const p=lessonPlan({mode:'add',seconds:4,voice:{...voice,narration:4}});
    assert.ok(p.duration>4);
    assert.ok(p.cues[0].at>=4);
    assert.equal(lessonFrame(p,4).landed,0);
    assert.equal(lessonFrame(p,p.duration).answer,true);
});

test('Playback queues a late number, honors pause and drops pending audio on reset',()=>{
    const events=[],media={};
    const env={Audio:class{
        constructor(src){this.src=src;media[src]=this;}
        async play(){events.push('play '+this.src);}
        pause(){events.push('pause '+this.src);}
        removeAttribute(){}
    }};
    vm.runInNewContext(loadEffectEngineSource(engine)+'\nglobalThis.player = createEffectVoice;',env);
    const v={clips:{1:{src:'one'},2:{src:'two'},3:{src:'three'}},volume:.4};
    const player=env.player(v,[{key:'1',at:0},{key:'2',at:.5},{key:'3',at:1}]);
    player.update(.1);player.pause();player.update(.3);player.update(1.01);
    assert.deepEqual(events,['play one','pause one','play one']);
    assert.equal(media.one.volume,.4);
    media.one.onended();
    assert.equal(events.at(-1),'play two');
    player.reset(2);player.update(2);
    assert.equal(events.at(-1),'pause two');
    player.close();
});

test('Device voice requires an exact installed offline match and never falls back to a network voice',()=>{
    const spoken=[];
    const env={SpeechSynthesisUtterance:class{constructor(text){this.text=text;}},
        speechSynthesis:{getVoices:()=>[{name:'Cloud',lang:'en-US',localService:false},{...voice,localService:true}],
            speak:msg=>spoken.push(msg.text),cancel(){}}};
    vm.runInNewContext(loadEffectEngineSource(engine)+'\nglobalThis.player = createEffectVoice;',env);
    for(const name of ['Cloud','Class']){
        const player=env.player({...voice,name},[{at:0,text:name}]);
        player.update(0);player.close();
    }
    assert.deepEqual(spoken,['Class']);
});

test('Practice choices always contain a unique answer including zero, equality and fractions',()=>{
    for(const mode of Object.keys(LESSONS))for(const display of ['digits','words','both']){
        for(const a of [0,1,3,12,96])for(const missing of ['result','first','second','term']){
            const plan=lessonPlan({mode,a,b:4,interactive:true,display,missing,seed:a});
            const options=exerciseChoices(plan);
            assert.equal(new Set(options).size,3);
            assert.ok(options.includes(plan.correct),plan.question+' / '+plan.correct);
        }
    }
    assert.equal(numberWord(0),'Zero');
    assert.equal(numberWord(45),'Forty-five');
    assert.equal(numberWord(144),'One hundred forty-four');
});

test('Missing values stay hidden in lesson labels and speech until the answer',()=>{
    for(const [mode,a,b,missing,question,target] of [
        ['add',3,4,'second','3 + ? = 7',4],['subtract',8,3,'first','? − 3 = 5',8],
        ['multiply',4,3,'second','4 × ? = 12',3],['skip',5,2,'term','2, 4, ?, 8, 10',6]
    ]){
        const p=lessonPlan({mode,a,b,missing,voice:{...voice,style:'both'}});
        assert.equal(p.question,question);assert.equal(p.target,target);
        const frame=draw(p,p.last);
        assert.ok(frame.labels.includes(question));
        assert.ok(!frame.labels.includes(String(target)));
        assert.equal(spoken(p),String(target));
        assert.ok(p.cues[0].at>=p.finish);
    }
    assert.equal(lessonPlan({mode:'divide',a:0,missing:'second'}).c.missing,'result');
    assert.equal(lessonPlan({mode:'divide',a:7,b:3,missing:'first'}).c.missing,'result');
});

test('Ten-frames preserve empty cells and all subtraction styles show the correct remainder',()=>{
    const p=lessonPlan({mode:'add',a:8,b:5,layout:'ten',split:true});
    const {groups,items}=lessonGeometry(p,800,450);
    assert.equal(groups[0].cells.length,20);
    assert.equal(items.filter(p=>p.step>=0).length,5);
    for(const removal of ['fly','disappear','cross','fade','move']){
        const take=lessonPlan({mode:'subtract',a:7,b:3,removal,layout:'ten'});
        const end=draw(take,take.duration);
        assert.ok(end.labels.includes('4'));
        assert.equal(end.items,['fly','disappear'].includes(removal)?4:7);
        assert.equal(lessonGeometry(take,800,450).items.filter(p=>p.target).length,removal==='move'?3:0);
    }
});

test('Fraction pictures and feedback prompts follow the answer and the selected voice',()=>{
    for(const shape of ['bar','circle','objects']){
        const p=lessonPlan({mode:'fraction',shape,a:3,b:4,interactive:true,encourage:true,voice:{...voice,style:'question'}});
        assert.equal(spoken(p),'fraction 3 out-of 4 well-done');
        assert.equal(p.retry[0].key,'try-again');
        assert.ok(p.cues[1].at>=p.finish);
        assert.ok(draw(p,p.duration).labels.includes('3 / 4'));
        assert.equal(draw(p,p.duration).items,shape==='objects'?4:0);
    }
    const p=lessonPlan({mode:'count',a:3,interactive:true,encourage:true,voice});
    assert.equal(spoken(p),'count-together 1 2 find-answer 3 well-done');
    assert.deepEqual(Array.from(p.cues.filter(cue=>cue.step!=null),cue=>cue.step),[0,1,2]);
});

test('Exercise generation respects limits, removes narration offsets and reuses lesson settings',()=>{
    for(const mode of Object.keys(LESSONS)){
        const source={mode,voice:{...voice,narration:5},layout:'ten',object:'duck',interactive:true};
        const set=generateExercises(source,{min:0,max:10,count:10,level:'mixed'},()=>.35);
        assert.equal(set.length,10);
        for(const item of set){
            assert.ok(item.a<=10&&item.b<=10&&item.interactive);
            assert.equal(item.voice.narration,0);
            assert.equal(item.object,'duck');
            if(mode!=='compare')assert.ok(lessonPlan(item).result<=10);
            if(mode==='divide')assert.equal(item.a%item.b,0);
        }
    }
    assert.equal(generateExercises({mode:'multiply'},{min:10,max:12}).length,0);
    const pool=generateExercises({mode:'add'},{min:0,max:10,count:10});
    assert.equal(new Set(pool.map(p=>p.a+'+'+p.b)).size,10);
});

test('Count & Calculate in the desktop Hub, editor and portable player offline', {
    skip: process.env.MOVEMENT_TEST_ADDING_ITEMS_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-count-calculate-' + Date.now());
    const env = { ...process.env, MOVEMENT_ADDING_ITEMS_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/count-calculate-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /COUNT_CALCULATE_BROWSER_OK/); console.log(result.stdout.trim());
});
