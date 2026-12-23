// Keep the incoming pane live while the outgoing picture is wiped away.
import { wipeSettings, wipeProgress, wipeMatte, wipeSize } from '../effects/wipe-mask.js';

function snapshot(layer,rect,size){
    const c=layer.ownerDocument.createElement('canvas');
    c.width=size.width;c.height=size.height;
    const g=c.getContext('2d');
    g.scale(c.width/rect.width,c.height/rect.height);
    g.fillStyle='#000';g.fillRect(0,0,rect.width,rect.height);
    let painted=false;
    for(const media of layer.querySelectorAll('canvas,img,video')){
        const box=media.getBoundingClientRect(),style=getComputedStyle(media);
        const w=media.naturalWidth||media.videoWidth||media.width;
        const h=media.naturalHeight||media.videoHeight||media.height;
        if(!w||!h||!box.width||!box.height||style.visibility==='hidden'||style.display==='none')continue;
        const x=box.left-rect.left,y=box.top-rect.top;
        const fit=style.objectFit;
        const k=(fit==='cover'?Math.max:Math.min)(box.width/w,box.height/h);
        const dw=fit==='fill'?box.width:w*k,dh=fit==='fill'?box.height:h*k;
        g.save();g.globalAlpha=Number(style.opacity);
        g.beginPath();g.rect(x,y,box.width,box.height);g.clip();
        try{
            g.drawImage(media,x+(box.width-dw)/2,y+(box.height-dh)/2,dw,dh);
            painted=true;
        }catch{/* A missing optional overlay must not prevent navigation. */}
        g.restore();
    }
    return painted?c:null;
}

export function runTransition({ root, outgoing, incoming, config={}, duration=1, onComplete }){
    const host=root||incoming?.parentElement;
    const doc=host?.ownerDocument;
    const s=wipeSettings({...config,duration:config?.duration??duration},true);
    const saved=[];
    let done=false,raf=null,timer=null,source=null,layer=null,matte=null;
    function finish(){
        if(done)return;
        done=true;
        if(raf!==null)cancelAnimationFrame(raf);
        if(timer!==null)clearTimeout(timer);
        doc?.removeEventListener('visibilitychange',visibility);
        layer?.remove();matte?.dispose();
        for(const c of [layer,source])if(c)c.width=c.height=1;
        layer=source=matte=null;
        for(const [element,styles] of saved)Object.assign(element.style,styles);
        if(typeof onComplete==='function')onComplete();
    }
    function visibility(){if(doc.hidden)finish();}
    if(!doc||!outgoing?.style||!incoming?.style||doc.hidden||globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches){
        finish();return finish;
    }
    try{
        const rect=host.getBoundingClientRect();
        if(!rect.width||!rect.height){finish();return finish;}
        const size=wipeSize(rect.width,rect.height,880000);
        source=snapshot(outgoing,rect,size);
        const save=(el,changes)=>{
            const old={};
            for(const key of Object.keys(changes))old[key]=el.style[key];
            saved.push([el,old]);Object.assign(el.style,changes);
        };
        let g;
        if(source){
            layer=doc.createElement('canvas');
            layer.width=size.width;layer.height=size.height;
            layer.setAttribute('aria-hidden','true');
            layer.className='wipe-compare-overlay';
            Object.assign(layer.style,{position:'absolute',inset:'0',width:'100%',height:'100%',maxWidth:'none',maxHeight:'none',
                zIndex:'3',pointerEvents:'none',boxShadow:'none'});
            g=layer.getContext('2d');
            matte=wipeMatte(doc,s,size.width,size.height);
            g.drawImage(source,0,0);host.appendChild(layer);
        }
        save(outgoing,{transition:'none',zIndex:'2',opacity:source?'0':'1'});
        save(incoming,{transition:'none',zIndex:'1',opacity:'1'});
        const start=performance.now();
        let last=-Infinity,previous=-1;
        function step(now){
            raf=null;
            if(done)return;
            const at=(now-start)/1000;
            if(at>=s.duration){finish();return;}
            if(now-last>=1000/30-.5){
                last=now;
                const p=wipeProgress(s,at);
                if(p!==previous){
                    previous=p;
                    if(!source)outgoing.style.opacity=String(1-at/s.duration);
                    else{
                        matte.paint(p);
                        g.globalCompositeOperation='copy';g.drawImage(source,0,0);
                        g.globalCompositeOperation=s.reverse?'destination-in':'destination-out';
                        g.drawImage(matte.mask,0,0,size.width,size.height);
                        g.globalCompositeOperation='source-over';
                        if(matte.outline)g.drawImage(matte.rim,0,0,size.width,size.height);
                    }
                }
            }
            raf=requestAnimationFrame(step);
        }
        timer=setTimeout(finish,s.duration*1000+150);
        doc.addEventListener('visibilitychange',visibility);
        raf=requestAnimationFrame(step);
    }catch{finish();}
    return finish;
}
