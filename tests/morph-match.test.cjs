const test=require('node:test');
const assert=require('node:assert/strict');
const {matchMorphPixels,createMorphDrag}=require('../studio/maker/morph-match.js');
const {morphMesh}=require('../effects/morph-engine.js');

const n=192;
function image(sample) {
    const data=new Uint8ClampedArray(n*n*4);
    for(let y=0;y<n;y++) for(let x=0;x<n;x++){
        const i=4*(y*n+x), value=sample(x,y);
        data[i]=data[i+1]=data[i+2]=value;
        data[i+3]=255;
    }
    return data;
}
function texture(seed){
    let state=seed;
    return image(()=>{state=(Math.imul(1664525,state)+1013904223)>>>0; return state>>>24;});
}
const match=(a,b)=>matchMorphPixels(a,b,morphMesh);

const box={width:800,height:600};
const pin=(x,y)=>({x,y,u:x,v:y});
test('blocked movement stops at the last safe position and recovers when dragged back',()=>{
    const pairs=[pin(.25,.25),pin(.75,.25),pin(.75,.75),pin(.25,.75),pin(.5,.5)];
    const move=createMorphDrag({pairs},4,['x','y'],box,true,morphMesh);
    assert.equal(move(.2,0).limited,false);
    const stop=move(.45,0);
    assert.ok(stop.limited && stop.pairs[4].x>.749 && stop.pairs[4].x<.75);
    assert.ok(morphMesh(stop.pairs));
    assert.equal(stop.pairs[4].u,.5);
    assert.equal(move(.1,0).limited,false);
    assert.deepEqual(move(0,0).pairs,pairs);
    assert.equal(pairs[4].x,.5);
});

test('followers are local, bounded and reversible on just the edited image',()=>{
    const pairs=[{...pin(.4,.4),landmark:468},pin(.45,.42),pin(.8,.7)];
    const faceSupport=[{...pin(.42,.41),landmark:33}];
    const move=createMorphDrag({pairs,faceSupport},0,['u','v'],box,true,morphMesh);
    const a=move(-.06,0);
    assert.equal(a.pairs[0].landmark,468);
    assert.ok(a.pairs[1].u<.45 && a.pairs[1].u>=.435);
    assert.equal(a.pairs[1].x,.45);
    assert.deepEqual(a.pairs[2],pairs[2]);
    assert.ok(a.faceSupport[0].u<.42 && a.faceSupport[0].u>=.386);
    assert.equal(a.faceSupport[0].x,.42);
    assert.deepEqual(move(-.06,0),a);
    assert.deepEqual(move(0,0),{pairs,faceSupport,limited:false});
    const solo=createMorphDrag({pairs,faceSupport},0,['u','v'],box,false,morphMesh)(-.06,0);
    assert.deepEqual(solo.pairs[1],pairs[1]);
    assert.deepEqual(solo.faceSupport,faceSupport);
});

test('pins remain grabbable at the limit and the image edge is signalled',()=>{
    const pairs=[pin(.45,.5),pin(.51,.5)];
    const move=createMorphDrag({pairs},0,['x','y'],box,true,morphMesh);
    const blocked=move(.2,0);
    const gap=(blocked.pairs[1].x-blocked.pairs[0].x)*box.width;
    assert.ok(blocked.limited && gap>=14 && gap<14.2);
    assert.ok(blocked.pairs[1].x>.51);
    const edge=move(-1,0);
    assert.ok(edge.limited && edge.pairs[0].x>=.005 && edge.pairs[0].x<.006);
});

test('isolated shapes can move, resize and change brightness',()=>{
    const a=image((x,y)=>Math.hypot(x-54,y-75)<15?240:40);
    const b=image((x,y)=>Math.hypot(x-130,y-90)<22?180:25);
    const pairs=match(a,b);
    assert.ok(pairs.length>=5 && pairs.length<=12);
    assert.ok(morphMesh(pairs));
    assert.ok(pairs.some(p=>Math.abs(p.x*n-54)<1 && Math.abs(p.u*n-130)<1 && Math.abs(p.v*n-90)<1));
    assert.deepEqual(pairs,match(a,b));
});

test('distinctive details find a consistent translation with no isolated shapes',()=>{
    const a=texture(1781);
    const b=image((x,y)=>x>=9 && y>=6 ? a[((y-6)*n+x-9)*4]*.85+20 : 110);
    const pairs=match(a,b);
    assert.ok(pairs.length>=5 && pairs.length<=12);
    assert.ok(morphMesh(pairs));
    for (const p of pairs) {
        assert.ok(Math.abs((p.u-p.x)*n-9)<1);
        assert.ok(Math.abs((p.v-p.y)*n-6)<1);
    }
});

test('blank, transparent, ambiguous and unrelated images do not force pairs',()=>{
    const repeated=image((x,y)=>Math.hypot(x%48-24,y%48-24)<9?255:0);
    const hidden=texture(10);
    for(let i=3;i<hidden.length;i+=4)hidden[i]=0;
    assert.deepEqual(match(hidden,hidden),[]);
    assert.deepEqual(match(image(()=>120),repeated),[]);
    assert.deepEqual(match(repeated,repeated),[]);
    assert.deepEqual(match(texture(44),texture(580)),[]);
});
