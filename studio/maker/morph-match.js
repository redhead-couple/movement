// Editor-only feature matching. Work in the normalized coordinates used by
// the mesh, so different aspect ratios follow the same crop as playback.
const N = 192;
const SIZE = N * N;
const LIMIT = 12; // Leave room for hand-placed pairs.
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);

function thumbnail(image) {
    const c = image.ownerDocument.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d', {willReadFrequently:true});
    g.imageSmoothingQuality = 'high';
    g.drawImage(image,0,0,N,N);
    return g.getImageData(0,0,N,N).data;
}

function channel(rgba) {
    const gray = new Float32Array(SIZE);
    let min = 255, max = 0;
    for (let i=0; i<SIZE; i++) {
        const k = i*4;
        const light = .299*rgba[k] + .587*rgba[k+1] + .114*rgba[k+2];
        // Composite transparent pixels onto neutral gray to ignore hidden RGB.
        const value = 128 + (light-128)*rgba[k+3]/255;
        gray[i] = value;
        min = Math.min(min,value);
        max = Math.max(max,value);
    }
    return {gray,min,max};
}

// Zero-mean, unit-length patches at two scales tolerate changes of exposure.
// The wider patch helps distinguish otherwise similar corners.
function descriptor(gray, x, y) {
    const patch = new Float32Array(162);
    let k = 0;
    for (const stride of [2,4]) {
        let sum=0, sq=0;
        const begin=k;
        for (let j=-4; j<=4; j++) {
            const row=N*Math.max(0,Math.min(N-1,y+j*stride));
            for (let i=-4; i<=4; i++) {
                const v=gray[row+Math.max(0,Math.min(N-1,x+i*stride))];
                patch[k++]=v;
                sum+=v; sq+=v*v;
            }
        }
        const norm=Math.sqrt(Math.max(1,sq-sum*sum/81));
        for (let i=begin;i<k;i++) patch[i]=(patch[i]-sum/81)/norm;
    }
    return patch;
}

// Shi-Tomasi corner response from the smaller eigenvalue of the local
// gradient tensor. Retain spatially separated peaks, not every edge pixel.
function corners({gray}) {
    const xx=new Float32Array(SIZE), xy=new Float32Array(SIZE), yy=new Float32Array(SIZE);
    for (let i=N+1;i<SIZE-N-1;i++) {
        const dx=gray[i+1]-gray[i-1], dy=gray[i+N]-gray[i-N];
        xx[i]=dx*dx; xy[i]=dx*dy; yy[i]=dy*dy;
    }
    const peaks=[];
    for (let y=6;y<N-6;y+=3) for (let x=6;x<N-6;x+=3) {
        let best=3000, px, py;
        for (let v=y;v<y+3;v++) for (let u=x;u<x+3;u++) {
            let a=0,b=0,c=0;
            for (let j=-2;j<=2;j++) {
                const start=(v+j)*N+u-2;
                for (let i=start;i<start+5;i++) { a+=xx[i]; b+=xy[i]; c+=yy[i]; }
            }
            const score=a+c-Math.sqrt((a-c)*(a-c)+4*b*b);
            if (score>best) { best=score; px=u; py=v; }
        }
        if (px!==undefined) peaks.push({x:px,y:py,score:best});
    }
    peaks.sort((a,b)=>b.score-a.score);
    const features=[];
    const blocked=new Uint8Array(SIZE);
    for (const p of peaks) {
        if (blocked[p.y*N+p.x]) continue;
        features.push({x:(p.x+.5)/N,y:(p.y+.5)/N,patch:descriptor(gray,p.x,p.y)});
        for (let j=Math.max(0,p.y-5);j<=Math.min(N-1,p.y+5);j++) {
            blocked.fill(1,j*N+p.x-5,j*N+Math.min(N,p.x+6));
        }
        if (features.length===128) break;
    }
    return features;
}

// Require a distinctive best match in both directions. Repeated textures
// with several equally plausible partners are deliberately left unmatched.
function mutual(left,right,cost,limit,ratio) {
    const init=()=>({index:-1,best:Infinity,second:Infinity});
    const a=left.map(init), b=right.map(init);
    function consider(r,index,d) {
        if (d<r.best) { r.second=r.best; r.best=d; r.index=index; }
        else if (d<r.second) r.second=d;
    }
    for (let i=0;i<a.length;i++) for (let j=0;j<b.length;j++) {
        const d=cost(left[i],right[j]);
        consider(a[i],j,d);
        consider(b[j],i,d);
    }
    const matches=[];
    a.forEach(({index:j,best,second},i)=>{
        if (best<limit && b[j].index===i && best<ratio*Math.min(second,b[j].second)) {
            matches.push({a:left[i],b:right[j],cost:best});
        }
    });
    return matches.sort((p,q)=>p.cost-q.cost);
}

function detailMatches(first,second) {
    const matches=mutual(corners(first),corners(second),(a,b)=>{
        let dot=0;
        for (let i=0;i<a.patch.length;i++) dot+=a.patch[i]*b.patch[i];
        return Math.max(0,1-dot*.5);
    },.22,.76);
    // Require coherent motion from at least two more features. Nearby
    // features may move a little differently as expressions or scale change.
    return matches.filter(p=>{
        let votes=0;
        for (const q of matches) {
            if (p===q) continue;
            const dx=p.a.x-q.a.x, dy=p.a.y-q.a.y;
            const d=Math.hypot(dx,dy);
            const error=Math.hypot(p.b.x-q.b.x-dx,p.b.y-q.b.y-dy);
            if (error < .021+Math.min(.075,d*.32) && ++votes===2) return true;
        }
        return false;
    });
}

// A bright or dark island can move and change size without providing any
// strong corners. Compare its silhouette in a size-independent 5x5 grid.
function islands({gray,min,max},light) {
    const marked=new Uint8Array(SIZE), queue=new Int32Array(SIZE);
    const cutoff=light ? min+.82*(max-min) : min+.18*(max-min);
    for (let i=0;i<SIZE;i++) marked[i]=light ? gray[i]>=cutoff : gray[i]<=cutoff;
    const found=[];
    for (let i=0;i<SIZE;i++) {
        if (!marked[i]) continue;
        let left=N,top=N,right=0,bottom=0,n=1;
        queue[0]=i;
        marked[i]=0;
        for (let k=0;k<n;k++) {
            const p=queue[k], x=p%N, y=Math.floor(p/N);
            left=Math.min(left,x); right=Math.max(right,x);
            top=Math.min(top,y); bottom=Math.max(bottom,y);
            for (const q of [p-1,p+1,p-N,p+N]) {
                // Islands touching any edge will be discarded.
                if (marked[q]) { marked[q]=0; queue[n++]=q; }
            }
        }
        const w=right-left+1, h=bottom-top+1;
        if (left<2 || top<2 || right>=N-2 || bottom>=N-2 ||
            w<7 || h<7 || n<90 || n>SIZE*.35 || n<w*h*.48) continue;
        const shape=new Float32Array(25);
        for (let k=0;k<n;k++) {
            const x=queue[k]%N-left, y=Math.floor(queue[k]/N)-top;
            shape[Math.floor((y+.5)*5/h)*5+Math.floor((x+.5)*5/w)]+=1/n;
        }
        found.push({x:(left+w/2)/N,y:(top+h/2)/N,w:w/N,h:h/N,shape,n});
    }
    return found;
}

function outlineMatches(first,second) {
    const matches=[];
    for (const light of [true,false]) {
        matches.push(...mutual(islands(first,light),islands(second,light),(a,b)=>{
            const aspect=Math.abs(Math.log(a.w*b.h/(a.h*b.w)));
            const scale=Math.abs(Math.log(a.n/b.n));
            let shape=0;
            for (let k=0;k<25;k++) shape+=Math.abs(a.shape[k]-b.shape[k]);
            return .04+shape+.55*aspect+.06*scale;
        },.36,.8));
    }
    return matches.sort((p,q)=>Math.min(q.a.n,q.b.n)-Math.min(p.a.n,p.b.n));
}

export function matchMorphPixels(left,right,mesh) {
    const first=channel(left), second=channel(right);
    if (first.max-first.min<24 || second.max-second.min<24) return [];
    const pairs=[];
    function add(a,b) {
        if (pairs.length>=LIMIT || pairs.some(p=>distance(p,a)<.048 ||
            Math.hypot(p.u-b.x,p.v-b.y)<.048)) return false;
        const pair={x:a.x,y:a.y,u:b.x,v:b.y};
        if (!mesh([...pairs,pair])) return false;
        pairs.push(pair);
        return true;
    }
    const outlines=outlineMatches(first,second).filter(({a,b})=>add(a,b));
    // Support the dominant shape around its edges so it can grow or shrink.
    const largest=outlines[0];
    if (largest && Math.min(largest.a.n,largest.b.n)>200) {
        for (const dx of [-.5,.5]) for (const dy of [-.5,.5]) {
            const corner=p=>({x:p.x+dx*p.w,y:p.y+dy*p.h});
            add(corner(largest.a),corner(largest.b));
        }
    }
    for (const {a,b} of detailMatches(first,second)) {
        if (pairs.length>=LIMIT) break;
        if (outlines.some(({a:p})=>Math.abs(a.x-p.x)<p.w*.58 && Math.abs(a.y-p.y)<p.h*.58)) continue;
        add(a,b);
    }
    return pairs;
}

export function matchMorphImages(a,b,mesh) {
    return matchMorphPixels(thumbnail(a),thumbnail(b),mesh);
}

// Measure every movement from the original grip. A round trip restores all
// neighbours exactly, regardless of how many pointer events were delivered.
export function createMorphDrag({pairs,faceSupport=[]},index,[x,y],{width,height},follow,mesh) {
    const origin=pairs[index];
    const short=Math.min(width,height);
    const clamp=n=>Math.max(.005,Math.min(.995,n));
    const length=(dx,dy)=>Math.hypot(dx*width,dy*height);
    const weight=p=>{
        if (!follow) return 0;
        const r=length(p[x]-origin[x],p[y]-origin[y])/(short*.2);
        return Math.max(0,1-r*r)**2;
    };
    const weights=pairs.map(weight), detail=faceSupport.map(weight);
    // Leave enough of each 24px handle exposed to grab it again. Existing
    // tighter clusters remain editable even on a small preview.
    const gap=(a,b)=>length(a[x]-b[x],a[y]-b[y]);
    const spacing=pairs.map(p=>Math.min(14,gap(p,origin)));
    const valid=points=>points.every((p,i)=>gap(p,points[index])+1e-6>=spacing[i]) && mesh(points);
    function shift(p,dx,dy,factor) {
        if (!factor || (!dx && !dy)) return p;
        return {...p,[x]:clamp(p[x]+dx*factor),[y]:clamp(p[y]+dy*factor)};
    }
    function candidate(dx,dy) {
        const distance=length(dx,dy);
        // Keep visible neighbours within 2% of the short edge. Hidden facial
        // detail follows more closely to keep the shape of an eye or lip.
        const amount=distance ? Math.min(.22,short*.02/distance) : 0;
        const next=pairs.map((p,i)=>shift(p,dx,dy,i===index ? 1 : weights[i]*amount));
        if (!valid(next)) {
            // Moving a neighbour must not veto a valid individual correction.
            if (!follow || next.every((p,i)=>i===index || p===pairs[i])) return null;
            const alone=pairs.slice();
            alone[index]=next[index];
            if (!valid(alone)) return null;
            return {pairs:alone,faceSupport};
        }
        const extra=distance ? Math.min(.55,short*.045/distance) : 0;
        return {pairs:next,faceSupport:faceSupport.map((p,i)=>shift(p,dx,dy,detail[i]*extra))};
    }
    let last={pairs,faceSupport};
    return (dx,dy)=>{
        const tx=clamp(origin[x]+dx), ty=clamp(origin[y]+dy);
        const target=candidate(tx-origin[x],ty-origin[y]);
        if (target) last=target;
        else {
            // Search the blocked segment from the last valid position to the
            // cursor. Each accepted position passes the full animation check.
            const start=last.pairs[index];
            const ax=start[x]-origin[x], ay=start[y]-origin[y];
            const vx=tx-start[x], vy=ty-start[y], span=length(vx,vy);
            let lo=0, hi=1;
            for (let i=0;i<14 && span*(hi-lo)>.12;i++) {
                const mid=(hi+lo)/2;
                const trial=candidate(ax+mid*vx,ay+mid*vy);
                if (trial) { last=trial; lo=mid; }
                else hi=mid;
            }
        }
        return {...last,limited:!target || tx!==origin[x]+dx || ty!==origin[y]+dy};
    };
}
