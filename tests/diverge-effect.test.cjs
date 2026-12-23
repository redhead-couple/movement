const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const {spawnSync} = require('node:child_process');
const {loadEffectEngineSource} = require('./helpers/effect-engine-source.cjs');
const engine = loadEffectEngineSource(path.resolve(__dirname,'../effects/diverge-engine.js'));
const {splitSettings,splitPhase,splitPanels,splitStroke} = vm.runInNewContext(engine+';({splitSettings,splitPhase,splitPanels,splitStroke})');

test('unversioned Diverge uses the original beam controls and clear start and end',()=>{
    const s=splitSettings({axis:'vertical',color1:'#ac24aa',color2:'#FFFFFF',thickness:208,intensity:.7,duration:4,startDelay:.1});
    assert.equal(s.preset,'beams');
    assert.equal(s.axis,'vertical');
    assert.equal(s.color1,'#ac24aa');
    assert.equal(s.thickness,208);
    assert.equal(s.intensity,.7);
    assert.equal(splitPhase(s,.1),0);
    assert.equal(splitPhase(s,2.1),.5);
    assert.equal(splitPhase(s,4.1),1);
    assert.equal(splitSettings({splitVersion:1}).preset,'split');
});

test('every cut covers the source exactly, with no empty sections at off-center anchors',()=>{
    const w=1600,h=920;
    for(const axis of ['horizontal','vertical','diagonal','radial']){
        for(const sections of [2,4,6,8])for(const x of [.05,.51,.95]){
            const panels=splitPanels(splitSettings({preset:'open',axis,sections,x,y:.83}),w,h);
            assert.equal(panels.length,sections);
            let area=0;
            for(const {points,near,far} of panels){
                assert.ok(far>near);
                const sum=points.reduce((a,[x,y],i)=>{
                    const [u,v]=points[(i+1)%points.length];
                    return a+x*v-y*u;
                },0);
                assert.ok(sum>0);area+=sum/2;
            }
            assert.ok(Math.abs(area-w*h)<.0001);
        }
    }
});

test('join and close reverse the pose, hold and return fit inside a cycle, and repeat has no jump',()=>{
    for(const [preset,reverse] of [['split','join'],['open','close']]){
        for(const easing of ['bounce','smooth','linear']){
            const s=splitSettings({preset,easing,finish:'return',startDelay:1,duration:5,holdSeconds:1});
            for(let i=0;i<=60;i++){
                const t=i/10,p=splitPhase(s,t);
                assert.ok(p>=0&&p<=1);
                assert.equal(p+splitPhase({...s,preset:reverse},t),1);
                if(t>=3&&t<=4)assert.equal(p,1);
            }
            assert.equal(splitPhase(s,7),0);
            assert.equal(splitPhase({...s,finish:'hold'},13),1);
            const loop={...s,finish:'repeat'};
            assert.ok(Math.abs(splitPhase(loop,1.9)-splitPhase(loop,11.9))<1e-10);
        }
    }
});

test('bounded inputs prevent invalid geometry and impossible hold times',()=>{
    const s=splitSettings({preset:'split',axis:'other',x:-2,y:Infinity,sections:99,
        duration:1,holdSeconds:4,glow:999,startDelay:-1,edgeColor:'invalid'});
    assert.equal(s.x,.05);assert.equal(s.y,.5);assert.equal(s.sections,2);
    assert.equal(s.startDelay,0);assert.equal(s.holdSeconds,.8);
    assert.equal(s.glow,100);assert.equal(s.axis,'horizontal');assert.equal(s.edgeColor,'#ffda8e');
});

test('decorative edges share one boundary between pieces in every direction',()=>{
    const area=points=>Math.abs(points.reduce((sum,[x,y],i)=>{
        const [a,b]=points[(i+1)%points.length];
        return sum+x*b-y*a;
    },0))*.5;
    for(const axis of ['horizontal','vertical','diagonal','radial']){
        for(const edge of ['curved','zigzag','torn','wavy']){
            const s=splitSettings({preset:'paper',edge,axis,sections:6,x:.37,y:.54});
            const pieces=splitPanels(s,1200,800);
            const total=pieces.reduce((n,p)=>n+area(p.points),0);
            assert.ok(Math.abs(total-1200*800)<.001,axis+' '+edge+' '+total);
            assert.deepEqual(pieces,splitPanels(s,1200,800));
        }
    }
});

test('drawn cuts stay compact, follow the stroke direction and survive reload',()=>{
    const path=Array.from({length:1001},(_,i)=>[i/1000,.4+.1*Math.sin(i/100)]);
    const s=splitSettings({preset:'split',edge:'draw',sections:8,line:path});
    assert.equal(s.line.length,128);assert.equal(s.axis,'vertical');assert.equal(s.sections,2);
    assert.deepEqual(s,splitSettings(JSON.parse(JSON.stringify(s))));
    assert.deepEqual(s.line,splitStroke(path.reverse()).line);
    assert.equal(splitStroke([[.5,.9],[.5,.1]]).axis,'horizontal');
    for(const line of [[],[[.1,.1]],[[.5,.5],[.51,.51]],[[0,1],[NaN,0]],Array(2050).fill([.3,.2])]){
        assert.equal(splitStroke(line),null);
        assert.equal(splitSettings({preset:'join',edge:'draw',line}).edge,'straight');
    }
});

test('magnetic catch and audio accents preserve the exact ends and turnarounds',()=>{
    for(const preset of ['paper','zipper','magnet']){
        const s=splitSettings({preset,duration:2});
        const start=preset==='magnet'?1:0;
        assert.equal(splitPhase(s,0,1),start);
        assert.equal(splitPhase(s,2,1),1-start);
        assert.notEqual(splitPhase(s,.54),splitPhase(s,.54,.95));
        const reversed=splitSettings({...s,backwards:true});
        assert.equal(splitPhase(reversed,0),1-start);
        assert.equal(splitPhase(reversed,2),start);
        const repeat=splitSettings({...s,finish:'repeat'});
        assert.equal(splitPhase(repeat,1,1),1-start);assert.equal(splitPhase(repeat,2,1),start);
    }
    const beams=splitSettings({axis:'vertical',duration:2});
    assert.equal(beams.preset,'beams');assert.equal(beams.shadow,0);
    assert.equal(beams.stagger,0);assert.equal(beams.syncAudio,false);
    assert.equal(splitSettings({preset:'beams',revealImage:true}).revealImage,false);
});

test('offline Chromium editor, legacy beams, foreground, navigation and portable playback',{
    skip:process.env.MOVEMENT_TEST_SPLIT_BROWSER!=='1'
},()=>{
    const fixture=path.join(os.tmpdir(),'movement-split-'+Date.now());
    const env={...process.env,MOVEMENT_SPLIT_FIXTURE:fixture};
    delete env.ELECTRON_RUN_AS_NODE;
    const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/split-browser.cjs')],
        {env,encoding:'utf8',windowsHide:true,timeout:140000});
    assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
    assert.match(result.stdout,/SPLIT_BROWSER_OK/);
});
