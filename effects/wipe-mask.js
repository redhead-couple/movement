// Each pixel has an arrival time. Precompute the field at edit time and use
// the same clock and matte for photos and for a pair of live slideshow panes.
export const WIPE_STYLES=Object.freeze({
    classic:'Classic Wipe',compare:'Before & After',soft:'Soft Wipe',
    brush:'Paint Brush',ink:'Ink Spread',watercolor:'Watercolor',light:'Light Sweep'
});
const bound=(v,a,b,d)=>Number.isFinite(v)?Math.max(a,Math.min(b,v)):d;
const unit=v=>Math.max(0,Math.min(1,v));

export function wipeStroke(path){
    if(!Array.isArray(path)||path.length<2||path.length>2048)return [];
    const length=[0];
    for(let i=0;i<path.length;i++){
        const p=path[i];
        if(!Array.isArray(p)||p.length!==2||p.some(x=>!Number.isFinite(x)||x<0||x>1))return [];
        if(i)length.push(length[i-1]+Math.hypot(p[0]-path[i-1][0],p[1]-path[i-1][1]));
    }
    if(length.at(-1)<.025)return [];
    if(path.length<=128)return path;
    const result=[];
    for(let i=0,j=1;i<128;i++){
        const at=i/127*length.at(-1);
        while(j<path.length-1&&length[j]<at)j++;
        const t=(at-length[j-1])/(length[j]-length[j-1]||1);
        result.push(path[j].map((x,k)=>Math.round(10000*(path[j-1][k]*(1-t)+x*t))/10000));
    }
    return result;
}

export function wipeSettings(input={},transition=false){
    const style=typeof input.style==='string'&&Object.hasOwn(WIPE_STYLES,input.style)?input.style:'classic';
    const path=wipeStroke(input.path);
    const areas=input.direction==='areas'&&Array.isArray(input.areas)?
        input.areas.slice(0,12).map(wipeStroke).filter(a=>a.length):[];
    const direction=['left','right','up','down','diagonal','circle','radial'].includes(input.direction)||
        (input.direction==='draw'&&path.length)||areas.length?input.direction:'left';
    const duration=bound(input.duration,.1,transition?10:86400,transition?1.5:2);
    // Omit unused controls so opening and applying an older wipe keeps its shape.
    const extra={};
    if(areas.length){
        extra.areas=areas;
        extra.radius=bound(input.radius,.02,.24,.08);
    }
    if(input.allowEdges===true&&!transition)extra.allowEdges=true;
    if(['smooth','in','out'].includes(input.ease))extra.ease=input.ease;
    if(input.stopAt!==undefined)extra.stopAt=bound(input.stopAt,.01,.99,.5);
    const hold=bound(input.hold,0,duration*.8,Math.min(.6,duration*.25));
    if(!transition&&input.pauseHalf===true&&input.finish==='stay'&&Number.isFinite(input.pauseTime)&&
        input.pauseTime>0&&input.pauseTime+hold<duration)extra.pauseTime=input.pauseTime;
    if(input.centerX!==undefined||input.centerY!==undefined){
        extra.centerX=bound(input.centerX,0,1,.5);extra.centerY=bound(input.centerY,0,1,.5);
    }
    if(!transition&&Array.isArray(input.labels)&&input.labels.length===2)
        extra.labels=input.labels.map(v=>typeof v==='string'?Array.from(v).slice(0,36).join(''):'');
    return {wipeVersion:1,style,direction,duration,...extra,
        path:direction==='draw'?path:[],reverse:input.reverse===true,
        softness:bound(input.softness,0,100,48),
        lineColor:typeof input.lineColor==='string'&&/^#[a-f\d]{6}$/i.test(input.lineColor)?input.lineColor:'#ffffff',
        startDelay:transition?0:bound(input.startDelay,0,86400,0),
        finish:!transition&&['half','return'].includes(input.finish)?input.finish:'stay',
        pauseHalf:input.pauseHalf===true,
        hold,
        zoom:transition?1:bound(input.zoom,extra.allowEdges ? .5 : 1,4,1),
        offsetX:transition?0:bound(input.offsetX,-2,2,0),offsetY:transition?0:bound(input.offsetY,-2,2,0)};
}

export function wipeProgress(s,seconds){
    const t=unit((seconds-s.startDelay)/s.duration);
    const hold=s.hold/s.duration;
    const ease=u=>s.ease==='smooth'?u*u*(3-2*u):s.ease==='in'?u*u:s.ease==='out'?u*(2-u):u;
    const stop=s.reverse?1-(s.stopAt??.5):(s.stopAt??.5);
    let p=ease(t);
    if(s.finish==='return')p=ease(unit(2*Math.min(t,1-t)/(1-hold)));
    else if(s.finish==='half')p=ease(t)*stop;
    else if(s.pauseHalf){
        const pause=s.pauseTime?s.pauseTime/s.duration:stop*(1-hold);
        const resume=pause+hold;
        p=t<pause?stop*ease(t/pause):t<=resume?stop:stop+(1-stop)*ease(unit((t-resume)/(1-resume)));
    }
    return s.reverse?1-p:p;
}

// Keep each caption on its own side of a straight comparison divider.
export function wipeLabels(ctx,s,p,w,h){
    if(!s.labels||s.style!=='compare'||!['left','right','up','down'].includes(s.direction))return;
    const vertical=s.direction==='up'||s.direction==='down';
    const backwards=s.direction==='right'||s.direction==='up';
    const size=Math.min(w*.042,h*.059),pad=size*.55;
    ctx.save();
    ctx.font='600 '+size+'px "Segoe UI",sans-serif';
    ctx.textAlign='center';ctx.textBaseline='middle';
    for(let i=0;i<2;i++){
        const text=s.labels[i],share=i?p:1-p;
        const right=Boolean(i)===backwards;
        const space=(vertical?w:w*share)-4*pad;
        if(!text||space<size*2||vertical&&h*share<size+3*pad)continue;
        const width=Math.min(ctx.measureText(text).width,space)+2*pad;
        const x=right?w-pad-width:pad,y=vertical&&right?h-size-2*pad:pad;
        ctx.fillStyle='rgba(7,16,34,.82)';ctx.fillRect(x,y,width,size+pad);
        ctx.fillStyle='white';ctx.fillText(text,x+width/2,y+(size+pad)/2,space);
    }
    ctx.restore();
}

export function wipeSize(width,height,limit){
    const w=Math.max(1,width||1),h=Math.max(1,height||1);
    const scale=Math.min(1,Math.sqrt(limit/(w*h)),4096/Math.max(w,h));
    return {width:Math.max(1,Math.floor(w*scale)),height:Math.max(1,Math.floor(h*scale))};
}

// Follow the stroke at constant speed. Propagate its nearest sample outward
// in two passes so the unpainted areas fill in after the pen reaches the end.
function strokeField(paths,w,h,radiusRatio=.075){
    const d=new Float32Array(w*h).fill(Infinity),when=new Float32Array(w*h);
    for(let area=0;area<paths.length;area++){
        const path=paths[area];
        const lengths=path.map(([x,y],i)=>i?Math.max(1,Math.ceil(Math.hypot((x-path[i-1][0])*(w-1),(y-path[i-1][1])*(h-1)))):0);
        const length=lengths.reduce((a,b)=>a+b,0);
        let total=0;
        for(let i=1;i<path.length;i++){
            const x=path[i-1][0]*(w-1),y=path[i-1][1]*(h-1);
            const dx=path[i][0]*(w-1)-x,dy=path[i][1]*(h-1)-y;
            const steps=lengths[i];
            for(let j=0;j<=steps;j++){
                const at=Math.round(y+dy*j/steps)*w+Math.round(x+dx*j/steps);
                if(d[at]!==0){d[at]=0;when[at]=(area+(total+j)/length)/paths.length;}
            }
            total+=steps;
        }
    }
    function visit(i,j,cost){
        if(d[i]>d[j]+cost){d[i]=d[j]+cost;when[i]=when[j];}
    }
    for(const sign of [1,-1]){
        for(let j=0;j<d.length;j++){
            const i=sign>0?j:d.length-1-j;
            const left=sign>0?i%w!==0:(i+1)%w!==0;
            if(left)visit(i,i-sign,1);
            if(j>=w){
                visit(i,i-sign*w,1);
                if(left)visit(i,i-sign*(w+1),Math.SQRT2);
                if(sign>0?(i+1)%w!==0:i%w!==0)visit(i,i-sign*(w-1),Math.SQRT2);
            }
        }
    }
    const radius=Math.min(w,h)*radiusRatio;
    let max=radius+1;
    for(const v of d)max=Math.max(max,v);
    for(let i=0;i<d.length;i++){
        const t=when[i]*.72;
        when[i]=d[i]<radius?t+.07*d[i]/radius:.79+.21*(d[i]-radius)/(max-radius);
    }
    return when;
}

function noise(x,y){
    const a=Math.floor(x),b=Math.floor(y);
    let u=x-a,v=y-b;u=u*u*(3-2*u);v=v*v*(3-2*v);
    const i=a+157*b;
    return (hash(i)*(1-u)+hash(i+1)*u)*(1-v)+(hash(i+157)*(1-u)+hash(i+158)*u)*v;
}
function hash(i){
    let x=Math.imul(i^0x9251,0x45d9f3b);
    x=Math.imul(x^(x>>>16),0x45d9f3b);
    return (x>>>0)/4294967296-.5;
}
function arrival(s,w,h){
    const field=new Uint16Array(w*h),path=s.direction==='draw'?strokeField([s.path],w,h):
        s.direction==='areas'?strokeField(s.areas,w,h,s.radius):null;
    const cx=s.centerX??.5,cy=s.centerY??.5;
    const far=Math.hypot(Math.max(cx,1-cx)*w,Math.max(cy,1-cy)*h);
    const vertical=['up','down'].includes(s.direction);
    for(let i=0;i<field.length;i++){
        const x=(i%w+.5)/w,y=(Math.floor(i/w)+.5)/h;
        let t=x;
        switch(s.direction){
            case 'right':t=1-x;break;
            case 'down':t=y;break;
            case 'up':t=1-y;break;
            case 'diagonal':t=(x+y)*.5;break;
            case 'circle':t=Math.hypot((x-cx)*w,(y-cy)*h)/far;break;
            case 'radial':t=(Math.atan2(x-cx,cy-y)/(2*Math.PI)+1)%1;break;
            case 'areas':case 'draw':t=path[i];break;
        }
        if(s.style==='brush'){
            const across=vertical?x:y;
            if(!path){
                const sweep=unit(t+.014*Math.sin(across*11+t*3)+.024*noise(across*5,t*8));
                const lane=Math.min(6,Math.floor(7*sweep));
                const stroke=lane%2?1-across:across;
                t=(lane+stroke*.9+.1*(7*sweep-lane))/7;
            }
            t+=hash(Math.floor(t*700+across*3))*.024+noise(x*60,y*75)*.018;
        }else if(s.style==='ink'||s.style==='watercolor'){
            const ink=s.style==='ink';
            const dx=noise(5*x,5*y),dy=noise(5*x+7,5*y+8);
            const flow=noise(9*x+1.7*dx,9*y+1.7*dy);
            const detail=noise(34*x,34*y);
            t+=(ink? .28:.15)*(dx+flow*.55+detail*.18)+hash(i)*(ink? .005:.046);
        }
        // Keep texture within its own time slot when several areas are painted.
        if(s.direction==='areas')t=path[i]+(t-path[i])/s.areas.length;
        field[i]=Math.round(unit(t)*4095);
    }
    return field;
}

export function wipeMatte(doc,settings,width,height){
    const {width:w,height:h}=wipeSize(width,height,144000);
    const mask=doc.createElement('canvas'),rim=doc.createElement('canvas');
    mask.width=rim.width=w;mask.height=rim.height=h;
    const m=mask.getContext('2d'),r=rim.getContext('2d');
    const alpha=m.createImageData(w,h),light=r.createImageData(w,h);
    const opacity=new Uint8ClampedArray(4096),shine=new Uint8ClampedArray(4096);
    let s,field,feather,outline;
    function update(next){
        if(!s||s.direction!==next.direction||s.style!==next.style||s.centerX!==next.centerX||s.centerY!==next.centerY||
            next.direction==='draw'&&s.path!==next.path||next.direction==='areas'&&
            (s.radius!==next.radius||s.areas.length!==next.areas.length||s.areas.some((a,i)=>a!==next.areas[i])))
            field=arrival(next,w,h);
        const tint=parseInt(next.lineColor.slice(1),16);
        if(!s||s.lineColor!==next.lineColor){
            for(let i=0;i<light.data.length;i+=4){
                light.data[i]=tint>>16;light.data[i+1]=(tint>>8)&255;light.data[i+2]=tint&255;
            }
        }
        s=next;
        feather=({soft:.18,watercolor:.23,ink:.03,brush:.014,light:.042}[s.style]||0)*(.12+s.softness*.019);
        outline=['compare','light','watercolor'].includes(s.style);
    }
    function paint(progress){
        const center=progress*(1+feather)-feather*.5;
        const edge=Math.min(1,progress*30,(1-progress)*30);
        for(let i=0;i<4096;i++){
            const d=center-i/4095;
            let v=feather?unit(d/feather+.5):Number(progress>0&&d>=0);
            if(s.style==='watercolor')v=.7*v+.3*Math.floor(4*v)/4;
            opacity[i]=255*v*v*(3-2*v);
            if(outline){
                const gap=Math.abs(d);
                shine[i]=edge*(s.style==='compare'?255*unit(1.65-gap*Math.max(1,s.direction==='up'||s.direction==='down'?h:w)):
                    s.style==='light'?255*unit(.9-gap*65)+124*unit(1-gap/.063)**2:
                    49*unit(1-gap/.035));
            }
        }
        for(let i=0,j=3;i<field.length;i++,j+=4){
            alpha.data[j]=opacity[field[i]];
            if(outline)light.data[j]=shine[field[i]];
        }
        m.putImageData(alpha,0,0);
        if(outline)r.putImageData(light,0,0);
    }
    update(settings);
    return {update,paint,mask,rim,get outline(){return outline;},pixels:2*w*h,
        dispose(){mask.width=mask.height=rim.width=rim.height=1;field=null;}};
}
