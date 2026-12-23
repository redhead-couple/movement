const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {facePairs,landmarkLabel}=require('../studio/maker/morph-faces.js');
const {morphMesh,morphFaceSupport,morphSettings}=require('../effects/morph-engine.js');

function mockFace(x,y,scale) {
    const face=Array.from({length:478},()=>({x,y}));
    const points=[
        [468,-.15,-.12],[473,.15,-.12],[1,0,.01],[61,-.10,.14],[291,.10,.14],[152,0,.32],
        [105,-.15,-.19],[334,.15,-.19],[234,-.30,0],[454,.30,0],[0,0,.12],[17,0,.19],[10,0,-.32],
        [33,-.20,-.12],[133,-.10,-.12],[362,.10,-.12],[263,.20,-.12],[98,-.06,.02],[327,.06,.02],
        [168,0,-.10],[172,-.20,.22],[397,.20,.22],[127,-.26,-.17],[356,.26,-.17],
        [13,0,.14],[14,0,.16],[67,-.11,-.30],[297,.11,-.30]
    ];
    for(const [id,u,v] of points)face[id]={x:x+u*scale,y:y+v*scale};
    return face;
}
const match=(a,b)=>facePairs(a,b,morphMesh,morphFaceSupport);

test('the largest face in each group wins independently of detection order',()=>{
    const a=mockFace(.45,.49,.9), b=mockFace(.54,.51,.82), small=mockFace(.12,.12,.25);
    const result=match([small,a],[b,small]);
    assert.ok(result.multiple);
    assert.equal(result.pairs.length,13);
    assert.equal(landmarkLabel(result.pairs[0]),'Left eye');
    for (const p of result.pairs) {
        assert.equal(p.x,a[p.landmark].x);
        assert.equal(p.v,b[p.landmark].y);
    }
    assert.ok(result.faceSupport.length>0 && result.faceSupport.length+result.pairs.length<=28);
    const cfg=morphSettings(result);
    assert.deepEqual(cfg.pairs,result.pairs);
    assert.deepEqual(cfg.faceSupport,result.faceSupport);
    assert.deepEqual(morphFaceSupport(cfg.pairs,[cfg.pairs[0],...cfg.faceSupport]),cfg.faceSupport);
    assert.deepEqual(morphSettings({...cfg,pairs:[]}).faceSupport,[]);
});

test('missing eyes, one-sided detections or clipped portraits fall back safely',()=>{
    const a=mockFace(.42,.5,.8), b=mockFace(.5,.5,.8);
    assert.equal(match([a],[]),null);
    assert.equal(match([],[b]),null);
    assert.equal(match([a],[mockFace(.02,.52,.7)]),null);
    b[468].x=NaN;
    assert.equal(match([a],[b]),null);
});

test('the offline web bundle includes the pinned model and runtime',()=>{
    const files=require('../tools/web-files.cjs').websiteFiles(require('node:path').resolve(__dirname,'..'));
    const folder='studio/maker/mediapipe/';
    for(const file of ['vision_bundle.js','vision_wasm_nosimd_internal.js','vision_wasm_nosimd_internal.wasm','face_landmarker.task','NOTICE.txt','LICENSE.txt']){
        assert.ok(files.includes(folder+file));
    }
    const checksum=file=>createHash('sha256').update(fs.readFileSync(require('node:path').resolve(__dirname,'..',folder,file))).digest('hex');
    assert.equal(checksum('face_landmarker.task'),'64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff');
    assert.equal(checksum('vision_wasm_nosimd_internal.wasm'),'3821ea9b1f7fb8c549ef2a064ef5c85750bf375c545a49fd6eea0df44a95f1f4');
});
