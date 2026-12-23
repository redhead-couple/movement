// Wind & Flow uses the existing wave identifier and millisecond duration contract.
import { createEffectImage, plannerEffectDuration } from './effect-media.js';

const MAX_PIXELS=1200000,FRAME_MS=1000/30,TAU=Math.PI*2;
const bound=(n,a,b)=>Math.max(a,Math.min(b,n));
const num=(n,d,a,b)=>Number.isFinite(+n)?bound(+n,a,b):d;
const coord=n=>num(n,.5,0,1);
const xy=p=>[coord(p?.[0]),coord(p?.[1])];
export const windPresets={
    breeze:{label:'Gentle Breeze',strength:34,speed:85,angle:0,gust:30,flow:false},
    wind:{label:'Strong Wind',strength:74,speed:135,angle:0,gust:68,flow:false},
    flag:{label:'Waving Flag',strength:58,speed:118,angle:0,gust:35,flow:false},
    hair:{label:'Flowing Hair',strength:32,speed:105,angle:0,gust:35,flow:false},
    fabric:{label:'Moving Fabric',strength:47,speed:82,angle:0,gust:26,flow:false},
    trees:{label:'Swaying Trees',strength:36,speed:68,angle:0,gust:41,flow:false},
    grass:{label:'Grass Field',strength:48,speed:114,angle:0,gust:47,flow:false},
    clouds:{label:'Drifting Clouds',strength:46,speed:60,angle:0,gust:12,flow:true},
    smoke:{label:'Rising Smoke',strength:54,speed:92,angle:-90,gust:29,flow:true},
    fire:{label:'Flickering Fire',strength:56,speed:168,angle:-90,gust:52,flow:true},
    waterfall:{label:'Waterfall',strength:70,speed:153,angle:90,gust:16,flow:true},
    dream:{label:'Dream Movement',strength:31,speed:57,angle:-30,gust:15,flow:false}
};

function strokes(list) {
    const result=[];
    if(Array.isArray(list))for(const s of list.slice(0,60)){
        if(!Array.isArray(s?.points)||!s.points.length)continue;
        const stroke={erase:s.erase===true,width:num(s.width,.12,.005,1),points:s.points.slice(0,200).map(xy)};
        const m=s.mask;
        if(m&&Number.isInteger(m.w)&&Number.isInteger(m.h)&&m.w>0&&m.h>0&&m.w<=768&&m.h<=768
            &&typeof m.runs==='string'&&m.runs.length<=65536&&m.runs.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(m.runs)){
            stroke.mask={w:m.w,h:m.h,runs:m.runs};
        }
        result.push(stroke);
    }
    return result;
}

function guide(input){
    const a=input?.arrow;
    if(!Array.isArray(a)||a.length!==2)return null;
    return {arrow:a.map(xy),bend:Array.isArray(input.bend)?xy(input.bend):null};
}

export function windArea(a={}) {
    const preset=Object.hasOwn(windPresets,a.preset)?a.preset:'breeze',p=windPresets[preset];
    const primary=guide(a);
    const paths=primary&&Array.isArray(a.paths)?a.paths.slice(0,7).map(guide).filter(Boolean):[];
    const name=typeof a.name==='string'?a.name.trim().slice(0,36):'';
    return {preset,seed:Math.floor(num(a.seed,41,1,99999)),strength:num(a.strength,p.strength,0,100),speed:num(a.speed,p.speed,10,250),
        gust:num(a.gust,p.gust,0,100),softness:num(a.softness,40,0,100),
        flow:typeof a.flow==='boolean'?a.flow:p.flow,reverse:a.reverse===true,
        name,arrow:primary?.arrow??null,bend:primary?.bend??null,paths,ramp:a.ramp===true,whole:a.whole===true,strokes:strokes(a.strokes)};
}

export function windConfig(input={}) {
    const areas=Array.isArray(input.areas)?input.areas.slice(0,6).map(a=>windArea(a||{})):[];
    if(!areas.length)areas.push(windArea());
    const anchors=Array.isArray(input.anchors)?input.anchors.slice(0,32).map(xy):[];
    return {version:2,areas,anchors,freeze:strokes(input.freeze),
        pinRadius:num(input.pinRadius,14,3,50),seamless:input.seamless!==false,
        duration:plannerEffectDuration(input)*1000||num(input.duration,5000,300,86400000)};
}

export function paintWindMask(canvas,list,whole=false,color='#fff') {
    const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    ctx.clearRect(0,0,w,h);ctx.save();
    ctx.lineJoin=ctx.lineCap='round';ctx.strokeStyle=ctx.fillStyle=color;
    if(whole)ctx.fillRect(0,0,w,h);
    for(const stroke of list){
        const points=stroke.points;
        if(!points.length)continue;
        ctx.globalCompositeOperation=stroke.erase?'destination-out':'source-over';
        if(stroke.mask){
            // The editor saves the selection itself. A file-origin player never needs to read the photo.
            const {w:mw,h:mh,runs}=stroke.mask,bytes=atob(runs);
            ctx.save();ctx.scale(w/mw,h/mh);ctx.beginPath();
            for(let i=0;i+3<bytes.length;i+=4){
                const code=(bytes.charCodeAt(i)<<24)|(bytes.charCodeAt(i+1)<<16)|(bytes.charCodeAt(i+2)<<8)|bytes.charCodeAt(i+3);
                const x=code&1023,y=(code>>>10)&1023,length=(code>>>20)&1023;
                if(x<mw&&y<mh)ctx.rect(x,y,Math.min(length,mw-x),1);
            }
            ctx.fill();ctx.restore();continue;
        }
        ctx.lineWidth=stroke.width*Math.min(w,h);ctx.beginPath();
        if(points.length===1) {
            ctx.arc(points[0][0]*w,points[0][1]*h,ctx.lineWidth/2,0,TAU);ctx.fill();
        } else {
            for(const p of points)ctx.lineTo(p[0]*w,p[1]*h);
            ctx.stroke();
        }
    }
    ctx.restore();
}

function surface(width,height){
    const c=document.createElement('canvas');c.width=width;c.height=height;return c;
}

// Build geometry once. Each vertex stores the original UV, two sample offsets
// in pixels and a blend weight, used for continuous directional advection.
function makeField(width,height,cells=16500){
    const step=Math.max(3,Math.sqrt(width*height/cells),width/228,height/180);
    const cols=Math.ceil(width/step),rows=Math.ceil(height/step);
    const vertices=new Float32Array((cols+1)*(rows+1)*7);
    const indices=new Uint16Array(cols*rows*6);
    let n=0;
    for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++){
        const i=y*(cols+1)+x;
        vertices[i*7]=x/cols;vertices[i*7+1]=y/rows;
        if(x===cols||y===rows)continue;
        const j=i+cols+1;
        indices[n++]=i;indices[n++]=j;indices[n++]=i+1;
        indices[n++]=j;indices[n++]=j+1;indices[n++]=i+1;
    }
    return {width,height,cols,rows,vertices,indices};
}

function prepareMasks(field,cfg,base){
    const {width:w,height:h,cols,rows}=field,short=Math.min(w,h);
    const mask=surface(w,h),combined=mask.getContext('2d');
    const local=surface(w,h),g=local.getContext('2d');
    const grid=surface(cols+1,rows+1),read=grid.getContext('2d',{willReadFrequently:true});
    const layers=[];
    for(const area of cfg.areas){
        if(!area.whole&&!area.strokes.length){layers.push(null);continue;}
        paintWindMask(local,area.strokes,area.whole);
        if(area.softness&&(!area.whole||area.strokes.length)){
            // Inward feathering keeps the unpainted side pixel-identical.
            g.save();g.globalCompositeOperation='destination-in';
            g.filter='blur('+Math.max(.6,area.softness*short*.00048)+'px)';
            g.drawImage(local,0,0);g.restore();
        }
        combined.drawImage(local,0,0);
        // Only the small locally drawn brush grid is read. No photo readback.
        read.clearRect(0,0,cols+1,rows+1);read.drawImage(local,0,0,cols+1,rows+1);
        const alpha=read.getImageData(0,0,cols+1,rows+1).data;
        let left=1,right=0,top=1,bottom=0;
        const ids=[],weights=[];
        for(let i=0;i<alpha.length/4;i++){
            if(!alpha[4*i+3])continue;
            ids.push(i*7);weights.push(alpha[4*i+3]/255);
            const x=(i%(cols+1))/cols,y=Math.floor(i/(cols+1))/rows;
            left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
        layers.push(ids.length?{ids:new Uint32Array(ids),weights:new Float32Array(weights),left,right,top,bottom}:null);
    }
    paintWindMask(local,cfg.freeze);
    for(const [x,y] of cfg.anchors){
        const radius=cfg.pinRadius*short/100;
        const gradient=g.createRadialGradient(w*x,h*y,0,w*x,h*y,radius);
        gradient.addColorStop(0,'white');gradient.addColorStop(.2,'white');gradient.addColorStop(1,'transparent');
        g.fillStyle=gradient;g.fillRect(x*w-radius,y*h-radius,2*radius,2*radius);
    }
    combined.globalCompositeOperation='destination-out';combined.drawImage(local,0,0);
    // Distance to protected pixels on the motion grid, in source pixels.
    read.clearRect(0,0,cols+1,rows+1);read.drawImage(mask,0,0,cols+1,rows+1);
    const coverage=read.getImageData(0,0,cols+1,rows+1).data;
    const clearance=field.clearance=new Float32Array(coverage.length/4),stride=cols+1;
    for(let i=0;i<clearance.length;i++){
        const alpha=coverage[4*i+3];
        clearance[i]=alpha<250?alpha/255*short*.035:Infinity;
        if(i%stride)clearance[i]=Math.min(clearance[i],clearance[i-1]+w/cols);
        if(i>=stride)clearance[i]=Math.min(clearance[i],clearance[i-stride]+h/rows);
    }
    for(let i=clearance.length-1;i>=0;i--){
        if(i%stride<cols)clearance[i]=Math.min(clearance[i],clearance[i+1]+w/cols);
        if(i+stride<clearance.length)clearance[i]=Math.min(clearance[i],clearance[i+stride]+h/rows);
    }
    // Bake the untouched complement so translucent foreground images retain alpha.
    g.clearRect(0,0,w,h);g.drawImage(base,0,0);
    g.globalCompositeOperation='destination-out';g.drawImage(mask,0,0);
    grid.width=grid.height=1;
    return {mask,outside:local,layers};
}

export function windDirection(area,width,height){
    const angle=windPresets[area.preset].angle*Math.PI/180;
    let x=Math.cos(angle),y=Math.sin(angle);
    if(area.arrow){
        const [a,b]=area.arrow,dx=(b[0]-a[0])*width,dy=(b[1]-a[1])*height;
        const len=Math.hypot(dx,dy);
        if(len>.001){x=dx/len;y=dy/len;}
    }
    return area.reverse?[-x,-y]:[x,y];
}

// Sample each quadratic once, then project vertices onto the nearest point of
// each guide. The bend handle is on the curve itself at t=.5.
function sampleGuide(path,w,h){
    const [a,b]=path.arrow,ax=a[0]*w,ay=a[1]*h,dx=b[0]*w-ax,dy=b[1]*h-ay;
    const bx=path.bend?4*(path.bend[0]*w-ax-dx/2):0;
    const by=path.bend?4*(path.bend[1]*h-ay-dy/2):0;
    const n=path.bend?16:1,segments=[];
    let x=ax,y=ay;
    for(let i=1;i<=n;i++){
        const t=i/n,u=ax+dx*t+bx*t*(1-t),v=ay+dy*t+by*t*(1-t);
        const sx=u-x,sy=v-y;
        segments.push({x,y,sx,sy,den:Math.max(1e-8,sx*sx+sy*sy)});
        x=u;y=v;
    }
    return {segments,dx,dy,bx,by};
}

function localDirection(guides,x,y,radius,reverse){
    let vx=0,vy=0,ramp=0,total=0;
    for(const {segments,dx,dy,bx,by} of guides){
        let best=Infinity,t=0;
        for(let i=0;i<segments.length;i++){
            const s=segments[i],px=x-s.x,py=y-s.y;
            const u=bound((px*s.sx+py*s.sy)/s.den,0,1);
            const d=(px-u*s.sx)**2+(py-u*s.sy)**2;
            if(d<best){best=d;t=(i+u)/segments.length;}
        }
        const tx=dx+bx*(1-2*t),ty=dy+by*(1-2*t);
        const weight=1/(radius*radius+best),len=Math.max(1e-6,Math.sqrt(tx*tx+ty*ty));
        vx+=tx/len*weight;vy+=ty/len*weight;
        ramp+=t*weight;total+=weight;
    }
    // Opposing arrows gently cancel instead of flipping direction at the seam.
    const sign=reverse?-1:1;
    return [sign*vx/total,sign*vy/total,reverse?1-ramp/total:ramp/total];
}

// Span and tip are measured in the painted region, not the entire picture.
// Pin a flag's leading edge and progressively bend grass and tree crowns.
function configure(field,layers,cfg){
    const {width:w,height:h,vertices:v}=field,short=Math.min(w,h);
    for(let i=0;i<layers.length;i++){
        const l=layers[i];if(!l)continue;
        const a=cfg.areas[i],dir=windDirection(a,w,h);
        l.x=dir[0];l.y=dir[1];
        const guides=a.arrow?[a,...a.paths].map(path=>sampleGuide(path,w,h)):[];
        const custom=a.bend||a.paths.length||a.ramp;
        l.directions??=new Float32Array(l.ids.length*2);
        const span=Math.max(1,Math.abs(l.x)*(l.right-l.left)*w+Math.abs(l.y)*(l.bottom-l.top)*h);
        const start=(l.x<0?l.right:l.left)*l.x*w+(l.y<0?l.bottom:l.top)*l.y*h;
        const period=a.preset==='fire' ? .88:a.flow?2.1:a.preset==='trees'?4.2:2.7;
        const cycles=cfg.duration*.001*a.speed/(100*period);
        l.cycles=cfg.seamless?Math.max(1,Math.round(cycles)):cycles;
        // Change pace smoothly within a loop while keeping whole cycles at its ends.
        l.rateOffset=cycles-l.cycles;
        l.gusts=Math.max(3,Math.round(cfg.duration/1400));
        l.amplitude=short*a.strength*.00058;
        l.seed=a.seed*1237+(i+1)*439;
        // Sliders and view changes do not invalidate the cached spatial field.
        const key=JSON.stringify([a.preset,a.arrow,a.bend,a.paths,a.ramp,a.reverse]);
        if(l.guideKey===key)continue;
        l.guideKey=key;
        l.coords??=new Float32Array(l.ids.length*3);
        for(let k=0;k<l.ids.length;k++){
            const j=l.ids[k],x=v[j]*w,y=v[j+1]*h;
            const s=(x*l.x+y*l.y-start)/span;
            const [dx,dy,progress]=custom&&guides.length?
                localDirection(guides,x,y,short*.07,a.reverse):[l.x,l.y,s];
            l.directions[2*k]=dx;l.directions[2*k+1]=dy;
            const cross=(y*l.x-x*l.y)/short;
            const up=(l.bottom-v[j+1])/Math.max(.001,l.bottom-l.top);
            let gain=1,lag=(x*l.x+y*l.y)/short*5+cross*1.25,side=.16;
            switch(a.preset) {
                case 'wind':lag*=1.6;side=.37;break;
                case 'flag':gain=s*s*(3-2*s);lag=TAU*1.55*s+cross*1.2;side=1.25;break;
                case 'fabric':lag=TAU*s+cross*5;side=.85;break;
                case 'hair':gain=1-.9*up;lag=up*-3+cross*9+s*3;side=.46;break;
                case 'trees':gain=up*up;lag=s*1.5-up;side=.09;break;
                case 'grass':gain=up;lag=TAU*2.6*s+cross*3;side=.21;break;
                case 'clouds':lag=cross*2+s;side=.035;break;
                case 'smoke':lag=cross*9+s*6;side=.36;break;
                case 'fire':lag=cross*41+s*12;side=.45;break;
                case 'waterfall':lag=cross*26+s*3;side=.048;break;
                case 'dream':lag=s*3+cross*4;side=.92;break;
            }
            if(a.ramp)gain*=.06+.94*progress*progress*(3-2*progress);
            l.coords[3*k]=gain;l.coords[3*k+1]=lag;l.coords[3*k+2]=side;
        }
    }
}

function gustSample(slot){
    const n=Math.sin(slot*63.6627)*31337.7;
    return n-Math.floor(n);
}
function gustEnvelope(layer,u) {
    const x=u*layer.gusts,slot=Math.floor(x),p=x-slot;
    const a=gustSample(layer.seed+slot%layer.gusts);
    const b=gustSample(layer.seed+(slot+1)%layer.gusts);
    return a+(b-a)*p*p*(3-2*p);
}

function displace(field,layers,cfg,t){
    const v=field.vertices,u=bound(t*1000/cfg.duration,0,1);
    const envelope=cfg.seamless?1:Math.min(1,u*10,(1-u)*10);
    for(let i=2;i<v.length;i+=7)v[i]=v[i+1]=v[i+2]=v[i+3]=v[i+4]=0;
    for(let i=0;i<layers.length;i++){
        const l=layers[i];if(!l)continue;
        const a=cfg.areas[i],phase=u*l.cycles+l.rateOffset*Math.sin(TAU*u)/TAU,theta=phase*TAU;
        const bursts=gustEnvelope(l,u);
        const wind=envelope*l.amplitude*(1+a.gust*.01*(2.4*bursts*bursts-.65));
        for(let k=0;k<l.ids.length;k++){
            const j=l.ids[k],lag=l.coords[k*3+1],side=l.coords[k*3+2];
            const wave=theta-lag;
            const amp=wind*l.coords[k*3];
            const ripple=Math.sin(wave)+.22*Math.sin(2*wave-lag*.3);
            let along,across,along2,blend=0;
            if(a.flow){
                // Two offset ramps hide each other's reset. Both advance in the
                // direction of the arrow, even for clouds and falling water.
                const p=phase-Math.floor(phase);
                const travel=amp*(a.preset==='waterfall'?5:3.2);
                along=(.5-p)*travel;along2=(p<.5?-p:1-p)*travel;
                blend=Math.abs(2*p-1);
                across=amp*side*ripple;
            }else{
                across=amp*side*(.8*Math.cos(wave)+.2*Math.sin(wave*3));
                along=along2=-amp*ripple*(a.preset==='flag' ? .28:a.preset==='fabric' ? .56:1);
            }
            const q=l.weights[k],r=1-q,dx=l.directions[k*2],dy=l.directions[k*2+1];
            v[j+2]=r*v[j+2]+q*(dx*along-dy*across);
            v[j+3]=r*v[j+3]+q*(dy*along+dx*across);
            v[j+4]=r*v[j+4]+q*(dx*along2-dy*across);
            v[j+5]=r*v[j+5]+q*(dy*along2+dx*across);
            v[j+6]=r*v[j+6]+q*blend;
        }
    }
    if(field.clearance)protectEdges(field);
}

// Limit both flow samples before either renderer reads the field. Soften sharp
// displacement changes near anchors, frozen pixels and competing directions.
function protectEdges(field){
    const {vertices:v,clearance,width,height,cols,rows}=field;
    const stride=(cols+1)*7;
    const scratch=field.scratch??=new Float32Array(v.length);
    const threshold=Math.min(width/cols,height/rows)*.55;
    for(let j=0;j<v.length;j+=7){
        const x=v[j]*width,y=v[j+1]*height,limit=clearance[j/7]*.62;
        for(let i=j+2;i<=j+4;i+=2){
            const dx=v[i],dy=v[i+1],len2=dx*dx+dy*dy;
            const gain=len2>limit*limit?limit/Math.sqrt(len2):1;
            scratch[i]=bound(dx*gain,-x*.85,(width-x)*.85);
            scratch[i+1]=bound(dy*gain,-y*.85,(height-y)*.85);
        }
    }
    for(let j=0;j<v.length;j+=7){
        if(!clearance[j/7]){v[j+2]=v[j+3]=v[j+4]=v[j+5]=0;continue;}
        const left=v[j]?j-7:j,right=v[j]<1?j+7:j;
        const top=v[j+1]?j-stride:j,bottom=v[j+1]<1?j+stride:j;
        for(let i=2;i<6;i++){
            const d=scratch[j+i];
            const avg=(scratch[left+i]+scratch[right+i]+scratch[top+i]+scratch[bottom+i])*.25;
            // Never introduce motion into a still part of the mesh.
            const correction=bound(avg,Math.min(0,d),Math.max(0,d))-d;
            v[j+i]=d+Math.sign(correction)*Math.max(0,Math.abs(correction)-threshold);
        }
    }
}

function gpuRenderer(base,field) {
    const surface=document.createElement('canvas');
    surface.width=base.width;surface.height=base.height;
    let gl;
    function release() {
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
        surface.width=surface.height=1;
    }
    try {
        gl=surface.getContext('webgl',{antialias:false,depth:false,stencil:false,preserveDrawingBuffer:true});
        if(!gl)return null;
        const program=gl.createProgram();
        function attach(type,source) {
            const shader=gl.createShader(type);
            gl.shaderSource(shader,source);gl.compileShader(shader);
            if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error('Shader unavailable');
            gl.attachShader(program,shader);gl.deleteShader(shader);
        }
        attach(gl.VERTEX_SHADER,`
            attribute vec2 pos;
            attribute vec4 shift;
            attribute float amount;
            uniform vec2 pixel;
            varying vec4 uv;
            varying float blend;
            void main(){
                gl_Position=vec4(pos.x*2.-1.,1.-pos.y*2.,0.,1.);
                uv=pos.xyxy+shift*pixel.xyxy;
                blend=amount;
            }`);
        attach(gl.FRAGMENT_SHADER,`
            precision highp float;
            varying vec4 uv;
            varying float blend;
            uniform sampler2D photo;
            void main(){
                gl_FragColor=mix(texture2D(photo,uv.xy),texture2D(photo,uv.zw),blend);
            }`);
        gl.linkProgram(program);
        if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Program unavailable');
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER,field.vertices.byteLength,gl.DYNAMIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,field.indices,gl.STATIC_DRAW);
        for(const [name,size,offset] of [['pos',2,0],['shift',4,8],['amount',1,24]]) {
            const loc=gl.getAttribLocation(program,name);
            gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,28,offset);
        }
        gl.uniform2f(gl.getUniformLocation(program,'pixel'),1/base.width,1/base.height);
        gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,base);
        if(gl.getError()!==gl.NO_ERROR)throw Error('Texture unavailable');
        return {release,draw(ctx){
            if(gl.isContextLost())return false;
            gl.bufferSubData(gl.ARRAY_BUFFER,0,field.vertices);
            gl.drawElements(gl.TRIANGLES,field.indices.length,gl.UNSIGNED_SHORT,0);
            ctx.drawImage(surface,0,0);return true;
        }};
    } catch {release();return null;}
}

// The fallback samples the same field on small rectangular cells. It works
// even when file-origin restrictions prevent texture uploads.
function drawTiles(ctx,base,field){
    const {vertices:v,width:w,height:h,cols,rows}=field;
    ctx.drawImage(base,0,0);
    const stride=7*(cols+1);
    // Group the secondary samples into one additive pass. Avoid changing
    // compositing modes per cell when running on a software canvas.
    let secondary=false;
    for(let pass=0;pass<2;pass++){
        if(pass&&!secondary)break;
        if(pass)ctx.globalCompositeOperation='lighter';
        for(let row=0;row<rows;row++){
            const y=Math.round(row*h/rows),bh=Math.round((row+1)*h/rows)-y;
            for(let col=0;col<cols;col++){
                const i=row*stride+col*7+2,j=i+stride;
                const blend=(v[i+4]+v[i+11]+v[j+4]+v[j+11])*.25;
                if(pass&&!blend)continue;
                if(blend)secondary=true;
                const offset=pass*2;
                const dx=(v[i+offset]+v[i+7+offset]+v[j+offset]+v[j+7+offset])*.25;
                const dy=(v[i+1+offset]+v[i+8+offset]+v[j+1+offset]+v[j+8+offset])*.25;
                if(!blend&&Math.abs(dx)+Math.abs(dy)<.025)continue;
                const x=Math.round(col*w/cols),bw=Math.round((col+1)*w/cols)-x;
                if(!pass)ctx.clearRect(x,y,bw,bh);
                ctx.globalAlpha=pass?blend:1-blend;
                ctx.drawImage(base,bound(x+dx,0,w-bw),bound(y+dy,0,h-bh),bw,bh,x,y,bw,bh);
            }
        }
    }
    ctx.globalCompositeOperation='source-over';
    ctx.globalAlpha=1;
}

export function mount(canvas,ctx,config) {
    const preview=config.windPreview===true;
    const reduced=!preview&&globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const resource=createEffectImage(config,config.imgSrc),img=resource.image;
    let cfg=windConfig(config),field,gpu,base,masks,maskKey='';
    let active=true,frame=null,epoch=0,hiddenAt=null,last=-Infinity,time=0,previous=-Infinity,compare=false;
    const continuous=cfg.seamless&&!plannerEffectDuration(config);
    function prepare(){
        if(!base||reduced)return;
        const key=JSON.stringify([cfg.anchors,cfg.pinRadius,cfg.freeze,cfg.areas.map(a=>[a.strokes,a.whole,a.softness])]);
        if(maskKey!==key){
            maskKey=key;
            if(masks)masks.mask.width=masks.outside.width=1;
            masks=prepareMasks(field,cfg,base);
        }
        configure(field,masks.layers,cfg);
    }
    function paint(seconds){
        time=seconds;
        if(!active||!base||previous===time||compare)return;
        previous=time;
        const duration=cfg.duration/1000;
        const local=cfg.seamless&&time>=0?time%duration:time;
        ctx.clearRect(0,0,base.width,base.height);
        if(reduced||local<0||local>=duration||!masks.layers.some(Boolean)||(!cfg.seamless&&local===0)){
            ctx.drawImage(base,0,0);return;
        }
        displace(field,masks.layers,cfg,local);
        if(!gpu?.draw(ctx))drawTiles(ctx,base,field);
        ctx.save();ctx.globalCompositeOperation='destination-in';
        ctx.drawImage(masks.mask,0,0);ctx.globalCompositeOperation='lighter';
        ctx.drawImage(masks.outside,0,0);ctx.restore();
    }
    function schedule(){
        if(active&&!document.hidden&&frame===null)frame=requestAnimationFrame(tick);
    }
    function tick(now){
        frame=null;
        if(!active||document.hidden)return;
        if(now-last<FRAME_MS-.5){schedule();return;}
        last=now;
        const t=config.playbackClock?.getTime?config.playbackClock.getTime(now):(now-epoch)/1000;
        if(t>=0||previous>=0)paint(t);
        if(continuous||t<cfg.duration/1000)schedule();
    }
    function visibility(){
        if(document.hidden){
            hiddenAt=performance.now();
            if(frame!==null)cancelAnimationFrame(frame);frame=null;
        }else if(hiddenAt!==null){
            epoch+=performance.now()-hiddenAt;hiddenAt=null;
            if(continuous||time<cfg.duration/1000)schedule();
        }
    }
    function ready(){
        if(!active||base)return;
        const w=img?.naturalWidth||img?.width||1280,h=img?.naturalHeight||img?.height||720;
        const scale=Math.min(1,Math.sqrt(MAX_PIXELS/(w*h)),4096/w,4096/h);
        canvas.width=Math.max(1,Math.floor(w*scale));canvas.height=Math.max(1,Math.floor(h*scale));
        base=surface(canvas.width,canvas.height);
        if(img&&(img.naturalWidth||img.width))base.getContext('2d').drawImage(img,0,0,base.width,base.height);
        field=makeField(base.width,base.height);
        if(!reduced&&config.imgSrc&&!config.windThumbnail)gpu=gpuRenderer(base,field);
        if(!gpu)field=makeField(base.width,base.height,6100);
        prepare();config.onResize?.(canvas);
        if(preview){paint(time);return;}
        epoch=performance.now()+num(config.playbackStartDelayMs,0,0,86400000);
        paint(-1);config.onTransparentFrame?.();
        if(!reduced&&masks.layers.some((layer,i)=>layer&&cfg.areas[i].strength)){
            document.addEventListener('visibilitychange',visibility);schedule();
        }
    }
    function stop(){
        if(!active)return;
        active=false;
        if(frame!==null)cancelAnimationFrame(frame);
        document.removeEventListener('visibilitychange',visibility);
        if(img&&!resource.isPreloaded)img.onload=img.onerror=null;
        gpu?.release();
        if(base)base.width=base.height=1;
        if(masks)masks.mask.width=masks.outside.width=1;
        base=field=masks=gpu=null;
    }
    if(preview){
        stop.brushSource=()=>{
            if(!base||!img||!config.imgSrc)return null;
            const scale=Math.min(1,768/Math.max(base.width,base.height));
            const w=Math.max(1,Math.round(base.width*scale)),h=Math.max(1,Math.round(base.height*scale));
            const small=surface(w,h),g=small.getContext('2d',{willReadFrequently:true});
            g.drawImage(base,0,0,w,h);
            try{return g.getImageData(0,0,w,h);}catch{return null;}
        };
        stop.update=next=>{cfg=windConfig(next);previous=-Infinity;prepare();};
        stop.paint=paint;stop.renderer=()=>gpu?'WebGL':'Canvas';
        stop.compare=value=>{
            compare=value;
            if(!base)return;
            if(value){ctx.clearRect(0,0,base.width,base.height);ctx.drawImage(base,0,0);}
            else {previous=-Infinity;paint(time);}
        };
    }
    if(resource.isPreloaded||!img||!config.imgSrc)ready();
    else {
        img.onload=ready;img.onerror=ready;
        if(!String(config.imgSrc).startsWith('data:')&&location.protocol!=='file:')img.crossOrigin='anonymous';
        img.src=config.imgSrc;
    }
    return stop;
}

export function runWave(canvas,ctx,config){return mount(canvas,ctx,config);}
