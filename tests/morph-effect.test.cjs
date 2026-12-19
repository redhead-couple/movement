const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');
const root = path.resolve(__dirname,'..');
const source = loadEffectEngineSource(path.join(root,'effects/morph-engine.js'));

function harness(reduced=false) {
    const frames=new Map(), timers=new Map(), listeners=new Set(), images=[], surfaces=[];
    let id=0, paths=0;
    function canvas() {
        const ctx={calls:[],setTransform(...m){this.matrix=m;},save(){},restore(){},clearRect(){this.calls=[];},clip(){},
            drawImage(img,...args){this.calls.push({img,args,matrix:this.matrix,alpha:this.globalAlpha});}};
        return {ctx,width:300,height:150,getContext:()=>ctx};
    }
    const document={hidden:false,createElement(){const c=canvas();surfaces.push(c);return c;},
        addEventListener(_,fn){listeners.add(fn);}, removeEventListener(_,fn){listeners.delete(fn);}};
    const box={document,performance,matchMedia:()=>({matches:reduced}),
        Path2D:class {constructor(){paths++;}moveTo(){}lineTo(){}closePath(){}},
        Image:class {constructor(){images.push(this);this.width=600;this.height=400;}},
        requestAnimationFrame(fn){frames.set(++id,fn);return id;},cancelAnimationFrame(key){frames.delete(key);},
        setTimeout(fn){timers.set(++id,fn);return id;},clearTimeout(key){timers.delete(key);}};
    vm.runInNewContext(source+';this.api={mount,morphMesh,morphSettings};',box);
    function tick(now){const f=[...frames.values()];frames.clear();f.forEach(fn=>fn(now));}
    const large={naturalWidth:8000,naturalHeight:6000};
    const preloadedImages=new Map([['a',large],['b',{width:600,height:400}]]);
    function start(config={}) {
        const c=canvas();
        const stop=box.api.mount(c,c.ctx,{imgSrc:'a',imgSrc2:'b',preloadedImages,...config});
        return {c,stop};
    }
    return {...box.api,tick,start,images,frames,timers,listeners,surfaces,document,paths:()=>paths};
}

const point={x:.25,y:.4,u:.75,v:.55};
test('strength scales geometric motion independently of the blending window',()=>{
    const h=harness(), {c,stop}=h.start({method:'points',pairs:[point],morphStrength:.5,blendStart:.4,blendEnd:.8});
    stop.showState(.5);
    const first=c.ctx.calls.filter(call=>call.img===h.surfaces[0]);
    assert.ok(first.length>1 && first.every(call=>Math.abs(call.alpha-.75)<1e-6));
    assert.ok(first.some(({matrix:[a,b,d,e,f,g]})=>{
        const x=c.width*point.x, y=c.height*point.y;
        return Math.abs(a*x+d*y+f-c.width*.375)<.001 && Math.abs(b*x+e*y+g-c.height*.4375)<.001;
    }));
    stop.showState(.3);
    assert.ok(c.ctx.calls.every(call=>call.img===h.surfaces[0] && call.alpha===1));
    stop.showState(.5,{morphStrength:0});
    assert.equal(c.ctx.calls.length,2);
    assert.ok(Math.abs(c.ctx.calls[1].alpha-.25)<1e-6);
    stop.showState(.9);
    assert.equal(c.ctx.calls.at(-1).alpha,1);
    stop();
});
test('zoom and pan frame each image, interpolate during the morph and reverse with the points',()=>{
    const h=harness(), {c,stop}=h.start({method:'points',pairs:[point],zoomEnd:2,xEnd:.65,yEnd:.6});
    stop.showState(0);
    assert.deepEqual(c.ctx.calls[0].matrix,[1,0,0,1,0,0]);
    stop.showState(1);
    const end=c.ctx.calls;
    assert.deepEqual(end[0].matrix,[2,0,0,2,-.8*c.width,-.7*c.height]);
    stop.showState(.75);
    const middle=c.ctx.calls;
    stop.showState(.25,{reverse:true});
    assert.deepEqual(c.ctx.calls,middle);
    stop.showState(0);
    assert.deepEqual(c.ctx.calls,end);
    stop();
});
test('background protection adds stationary patches around the subject within the existing path budget',()=>{
    const h=harness(), {c,stop}=h.start({method:'points',pairs:[point],protectBackground:true});
    stop.showState(.5);
    const fixed=c.ctx.calls.filter(({matrix:[a,b,d,e,f,g]})=>a===1 && b===0 && d===0 && e===1 && !f && !g);
    assert.ok(fixed.length>=8);
    assert.ok(c.ctx.calls.length<=120 && c.ctx.calls.length>fixed.length);
    const paths=h.paths();
    stop.showState(.75,{blendStart:.2,morphStrength:.3,zoomEnd:2});
    assert.equal(h.paths(),paths);
    stop();
});
test('saved facial detail affects both passes without loading any detector',()=>{
    const h=harness();
    const eye={x:.3,y:.32,u:.32,v:.33,landmark:468};
    const corner={x:.35,y:.32,u:.37,v:.33,landmark:133};
    const {c,stop}=h.start({method:'points',pairs:[eye],faceSupport:[corner]});
    stop.showState(.5);
    assert.equal(c.ctx.calls.length,12);
    stop.showState(.5,{faceSupport:[]});
    assert.equal(c.ctx.calls.length,8);
    stop.showState(.5,{faceSupport:[eye]});
    assert.equal(c.ctx.calls.length,8,'invalid support must not break the visible pins');
    stop();
});
test('paired features meet at their interpolated position and cannot invert the mesh',()=>{
    const h=harness();
    assert.equal(h.morphMesh([point,{x:.75,y:.55,u:.25,v:.4}]),null);
    assert.equal(h.morphMesh([point,point]),null);
    const {c,stop}=h.start({method:'points',pairs:[point]});
    stop.showState(.5);
    for(const [idx,img] of h.surfaces.entries()){
        const x=c.width*(idx ? point.u : point.x),y=c.height*(idx ? point.v : point.y);
        const match=c.ctx.calls.some(call=>{
            const [a,b,d,e,f,g]=call.matrix;
            return call.img===img && Math.abs(a*x+d*y+f-c.width*.5)<.001 && Math.abs(b*x+e*y+g-c.height*.475)<.001;
        });
        assert.ok(match);
    }
    assert.ok(c.ctx.calls.every(call=>call.alpha===.5));
    stop.showState(0,{reverse:true}); assert.equal(c.ctx.calls[0].img,h.surfaces[1]);
    stop.showState(1); assert.equal(c.ctx.calls[0].img,h.surfaces[0]);
    assert.equal(h.frames.size,0);stop();
});
test('malformed inputs and many pairs stay within the render budget',()=>{
    const h=harness();
    const pairs=Array.from({length:200},(_,i)=>({x:(i%5+1)/6,y:(Math.floor(i/5)+1)/5,
        u:(i%5+1)/6+.03*Math.sin(i),v:(Math.floor(i/5)+1)/5+.03*Math.cos(i)}));
    const settings=h.morphSettings({pairs,zoomAmount:8,startDelay:-4,duration:Infinity});
    assert.equal(settings.pairs.length,20);assert.equal(settings.zoomAmount,.5);
    assert.equal(settings.duration,3);assert.equal(settings.startDelay,0);
    const {c,stop}=h.start({method:'points',pairs,duration:1});
    assert.equal(h.images.length,0);
    assert.ok(c.width*c.height<=921600 && Math.abs(c.width/c.height-4/3)<.002);
    assert.equal(h.surfaces.length,2);
    const paths=h.paths();assert.ok(paths>0 && paths<=120);
    h.tick(0);h.tick(10);assert.equal(c.ctx.calls.length,1);
    h.tick(50);assert.equal(c.ctx.calls.length,paths);
    h.tick(1000);assert.equal(h.frames.size,0);
    for(let i=0;i<100;i++)stop.restart();
    assert.equal(h.frames.size,1);assert.equal(h.paths(),paths);
    assert.ok(h.surfaces.every(s=>s.ctx.calls.length===1));
    stop();stop();assert.equal(h.frames.size+h.listeners.size,0);
    assert.ok(h.surfaces.every(s=>s.width===1));
});
test('legacy crossfade keeps its old zoom path and can be reversed',()=>{
    const h=harness(), {c,stop}=h.start({zoomAmount:.2});
    stop.showState(.25);
    const before=c.ctx.calls;
    assert.deepEqual(before.map(m=>m.alpha),[.75,.25]);
    assert.equal(before[0].args[2],c.width*1.05);
    stop.showState(.75,{reverse:true});
    assert.deepEqual(c.ctx.calls,before);
    stop();
});
test('loading races, missing media, visibility, delays and reduced motion stay isolated',()=>{
    const h=harness(), a=h.start({imgSrc:'pending',imgSrc2:'pending'});
    assert.equal(h.images.length,1);
    const late=h.images[0].onload;
    a.stop.restart({imgSrc:'a',imgSrc2:'failed',startDelay:1});
    h.images[1].onerror();late();assert.equal(h.surfaces.length,1);
    assert.equal(h.timers.size,1);
    const b=h.start();assert.equal(h.frames.size,1);
    h.document.hidden=true;h.listeners.forEach(fn=>fn());
    assert.equal(h.timers.size+h.frames.size,0);
    h.document.hidden=false;h.listeners.forEach(fn=>fn());
    assert.equal(h.timers.size+h.frames.size,2);
    a.stop();b.stop();assert.equal(h.timers.size+h.frames.size+h.listeners.size,0);
    const r=harness(true), d=r.start({startDelay:3});
    assert.equal(r.frames.size+r.timers.size,0);assert.equal(d.c.ctx.calls[0].img,r.surfaces[1]);
    d.stop();
});
