import { createMovementSound } from '../effects/movement-sound.js';
import { slideSettings, slideProgress, slideSize, drawSlide } from '../effects/slide-motion.js';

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
    const s=slideSettings({...config,duration:config?.duration??duration},true);
    const saved=[],sound=createMovementSound();
    let done=false,raf=null,timer=null,source=null,layer=null,target=null;
    function finish(){
        if(done)return;
        done=true;sound.dispose();
        if(raf!==null)cancelAnimationFrame(raf);
        if(timer!==null)clearTimeout(timer);
        doc?.removeEventListener('visibilitychange',visibility);
        layer?.remove();
        for(const c of [layer,source,target])if(c)c.width=c.height=1;
        layer=source=target=null;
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
        const size=slideSize(rect.width,rect.height);
        source=snapshot(outgoing,rect,size);
        const save=(el,changes)=>{
            const old={};
            for(const key of Object.keys(changes))old[key]=el.style[key];
            saved.push([el,old]);Object.assign(el.style,changes);
        };
        target=snapshot(incoming,rect,size);
        let g;
        if(source&&target){
            layer=doc.createElement('canvas');
            layer.width=size.width;layer.height=size.height;
            layer.setAttribute('aria-hidden','true');
            layer.className='slide-push-overlay';
            Object.assign(layer.style,{position:'absolute',inset:'0',width:'100%',height:'100%',maxWidth:'none',maxHeight:'none',
                zIndex:'3',pointerEvents:'none',boxShadow:'none'});
            g=layer.getContext('2d');
            g.drawImage(source,0,0);host.appendChild(layer);
        }
        const shared={transition:'none',transform:'none'};
        save(outgoing,{...shared,zIndex:'2',opacity:layer?'0':'1'});
        save(incoming,{...shared,zIndex:'1',opacity:'1'});
        const start=performance.now();
        if(s.sound)sound.play(s.sound,0,s.duration);
        let last=-Infinity,previous=-1,previousBlur=false;
        function step(now){
            raf=null;
            if(done)return;
            const at=(now-start)/1000;
            if(at>=s.duration){finish();return;}
            if(now-last>=1000/30-.5){
                last=now;
                const p=slideProgress(s,at);
                if(p!==previous||previousBlur){
                    const moving=p!==previous;
                    previousBlur=moving&&!!s.blur;
                    previous=p;
                    if(layer){
                        try{drawSlide(g,source,target,s,p,moving?at:undefined);}catch{finish();return;}
                    }else outgoing.style.opacity=String(1-p);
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
