// Detection runs once per image selection in the editor. The portable player
// only needs normalized pairs, never the detector or full landmark arrays.
let model;
async function createDetector() {
    const {FaceLandmarker} = await import('./mediapipe/vision_bundle.js');
    const local = name => new URL('./mediapipe/'+name,import.meta.url).href;
    return FaceLandmarker.createFromOptions({
        wasmLoaderPath:local('vision_wasm_nosimd_internal.js'),
        wasmBinaryPath:local('vision_wasm_nosimd_internal.wasm')
    },{
        baseOptions:{modelAssetPath:local('face_landmarker.task'),delegate:'CPU'},
        runningMode:'IMAGE',numFaces:4,
        minFaceDetectionConfidence:.55,minFacePresenceConfidence:.6,
        outputFaceBlendshapes:false,outputFacialTransformationMatrixes:false
    });
}

export function closeMorphDetector() {
    model?.then(detector=>detector.close(),()=>{});
    model = null;
}

// Labels use the viewer's left and right. Put the most important landmarks
// first, so closely spaced or partially clipped features can be skipped.
const controls = [
    [468,'Left eye'],[473,'Right eye'],[1,'Nose tip'],
    [61,'Left mouth corner'],[291,'Right mouth corner'],[152,'Chin'],
    [105,'Left eyebrow'],[334,'Right eyebrow'],[234,'Left cheek'],[454,'Right cheek'],
    [0,'Upper lip'],[17,'Lower lip'],[10,'Forehead']
];
const labels = new Map(controls);
export const landmarkLabel = point => labels.get(point?.landmark);

// Eye corners, nose, jaw, temples, lips and the top of the head.
const extra = [33,133,362,263,98,327,168,172,397,127,356,13,14,67,297,58,288];
function bounds(points) {
    let left=1,right=0,top=1,bottom=0;
    for (const p of points) {
        left=Math.min(left,p.x); right=Math.max(right,p.x);
        top=Math.min(top,p.y); bottom=Math.max(bottom,p.y);
    }
    return {left,right,top,bottom,area:(right-left)*(bottom-top)};
}

export function facePairs(first,second,mesh,support,choice=[]) {
    if (!first.length || !second.length) return null;
    const largest = faces => faces.reduce((a,b)=>bounds(a).area>=bounds(b).area?a:b);
    const a=first[choice[0]] || largest(first), b=second[choice[1]] || largest(second);
    function pair(landmark) {
        const p=a[landmark], q=b[landmark];
        if (!p || !q || ![p.x,p.y,q.x,q.y].every(v=>v>=.005 && v<=.995)) return null;
        return {x:p.x,y:p.y,u:q.x,v:q.y,landmark};
    }
    const pairs=[], detail=[];
    for (const [id] of controls) {
        const p = pair(id);
        if (!p) continue;
        if (pairs.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<.027 || Math.hypot(q.u-p.u,q.v-p.v)<.027)) {
            detail.push(p);
        } else if (mesh([...pairs,p])) pairs.push(p);
    }
    // Require usable eyes, nose and mouth before replacing the general matcher.
    const has = id => pairs.some(p=>p.landmark===id);
    if (!has(468) || !has(473) || !has(1) || !(has(61) || has(291))) return null;
    detail.push(...extra.map(pair).filter(Boolean));
    return {pairs,faceSupport:support(pairs,detail),multiple:first.length>1 || second.length>1};
}

function detect(detector,image,aspect) {
    // The engine fits B into A's frame. Restore each portrait's natural
    // proportions for inference. Normalized points still map to the frame.
    const c = image.ownerDocument.createElement('canvas');
    const longest = Math.min(768,Math.max(image.width,image.height));
    c.width = Math.max(1,Math.round(longest*Math.min(1,aspect)));
    c.height = Math.max(1,Math.round(longest*Math.min(1,1/aspect)));
    const g=c.getContext('2d');
    g.fillStyle='#808080'; g.fillRect(0,0,c.width,c.height);
    g.drawImage(image,0,0,c.width,c.height);
    try { return detector.detect(c).faceLandmarks; }
    finally { c.width=c.height=1; }
}

export function faceThumbnail(image,landmarks) {
    const {left,right,top,bottom}=bounds(landmarks);
    const c=image.ownerDocument.createElement('canvas');
    c.width=c.height=96;
    const w=image.width,h=image.height;
    const size=1.24*Math.max((right-left)*w,(bottom-top)*h);
    c.getContext('2d').drawImage(image,((left+right)*w-size)/2,((top+bottom)*h-size)/2,size,size,0,0,96,96);
    return c;
}

export async function detectFaces(images,aspects,active) {
    model ??= createDetector().catch(error=>{ model=null; throw error; });
    const detector=await model;
    if (!active()) return null;
    const first=detect(detector,images[0],aspects[0]);
    if (!first.length) return null;
    const second=images[0]===images[1] ? first : detect(detector,images[1],aspects[1]);
    if (!second.length) return null;
    return [first,second].map(group=>group.slice().sort((a,b)=>bounds(b).area-bounds(a).area));
}
