const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const source = loadEffectEngineSource(path.join(__dirname, '../effects/reveal-engine.js'));
function engine(globals = {}) {
    return vm.runInNewContext(source + '\n({revealSettings, revealSize, revealProgress, revealLength, mount})', globals);
}

test('Reveal & Hide normalizes settings and caps even panoramic sources', () => {
    const {revealSettings, revealSize} = engine();
    const c = revealSettings({shape:'bad', duration:'', x:-20, y:Infinity, softness:90, reverseAfter:'false'});
    assert.deepEqual([c.shape,c.mode,c.duration,c.x,c.y,c.softness,c.reverseAfter],
        ['circle','reveal',2,0,50,45,false]);
    for (const dimensions of [[8000,6000],[1,90000],[16000,6],[900,4000],[1,1]]) {
        const {width,height} = revealSize(...dimensions);
        assert.ok(width*height<=921600 && width>=1 && height>=1 && Math.max(width,height)<=8192);
    }
});

test('Delay, halfway pause, hold, return and reduced motion have exact endpoints', () => {
    const {revealSettings, revealProgress, revealLength} = engine();
    const c = revealSettings({delay:1,duration:2,pause:1,hold:2,reverseAfter:true,easing:'linear'});
    assert.equal(revealLength(c),9);
    const times = [0,1,1.5,2,3,4,5,6,7,8,8.5,9,12];
    const values = [0,0,.25,.5,.5,1,1,1,.5,.5,.25,0,0];
    assert.deepEqual(times.map(t=>revealProgress(c,t)),values);
    assert.deepEqual(times.map(t=>revealProgress({...c,mode:'hide'},t)),values.map(v=>1-v));
    assert.deepEqual(times.map(t=>revealProgress(c,t,true)),times.map(t=>+(t>=2 && t<7)));
    for (const easing of ['linear','in','out','smooth']) {
        const short = revealSettings({duration:.1,delay:.7,hold:.1,pause:.2,easing,reverseAfter:true});
        assert.equal(revealProgress(short,revealLength(short)),0);
    }
});

test('Slide clock throttles rendering, reuses one raster and cancels work on disposal', () => {
    let frame=null, timer=null, time=0, renders=0, copies=0;
    const listeners = new Set();
    const ownerDocument = {
        addEventListener(type,fn){ listeners.add(fn); }, removeEventListener(type,fn){ listeners.delete(fn); },
        createElement(){ return {getContext:()=>({drawImage(){copies++;}})}; }
    };
    const {mount}=engine({
        Path2D:class {arc(){}}, performance:{now:()=>0},
        requestAnimationFrame(fn){assert.equal(frame,null);frame=fn;return 1;},
        cancelAnimationFrame(){frame=null;},
        setTimeout(fn){assert.equal(timer,null);timer=fn;return 1;},clearTimeout(){timer=null;}
    });
    const tick = now=>{ const callback=frame;frame=null;callback(now); };
    const ctx={save(){},restore(){},setTransform(){},clearRect(){renders++;},drawImage(){},
        fillRect(){},translate(){},scale(){},fill(){}};
    const image={naturalWidth:8000,naturalHeight:6000};
    const stop=mount({ownerDocument},ctx,{layerImageSrc:'a',preloadedImages:new Map([['a',image]]),
        playbackClock:{getTime:()=>time},pause:1});
    assert.equal(renders,1);
    tick(0); time=.5;tick(15);assert.equal(renders,1);
    tick(35); assert.equal(renders,2);
    time=1;tick(75);assert.equal(renders,3);assert.equal(frame,null);assert.ok(timer);
    const wake=timer;timer=null;wake();time=3;tick(2080);
    assert.equal(renders,4);assert.equal(frame,null);assert.equal(timer,null);
    stop.play();stop.play();stop.seek(1.5);stop.play();
    assert.equal(copies,1);
    stop();stop();assert.equal(frame,null);assert.equal(timer,null);assert.equal(listeners.size,0);
});

test('Reveal & Hide in the Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_REVEAL_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-reveal-' + Date.now());
    const env = { ...process.env, MOVEMENT_REVEAL_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/reveal-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /REVEAL_BROWSER_OK/); console.log(result.stdout.trim());
});
