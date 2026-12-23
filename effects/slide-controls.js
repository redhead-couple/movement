import { movementSoundPicker } from './movement-sound-picker.js';
import { slidePath } from './slide-motion.js';

// Shared controls for both makers. Keep temporary pointer data in the editor.
export function slideControls({stage,transition=false,change,begin,finish}){
    const $=id=>document.getElementById(id);
    const host=$('slideOptions');
    host.innerHTML=`
        <label class="check" id="paperRow"><input type="checkbox" id="paper">Curved paper</label>
        <div id="joinRow">
            <label for="join">Panorama overlap<output id="joinValue"></output></label>
            <input id="join" type="range" min="0" max="40">
            <p>Use matching edges. Set overlap to zero for pictures already cut to fit.</p>
        </div>
        <div id="distanceRow">
            <label for="distance">Movement distance<output id="distanceValue"></output></label>
            <input id="distance" type="range" min="5" max="100">
        </div>
        <label for="blur">Motion blur<output id="blurValue"></output></label>
        <input id="blur" type="range" min="0" max="100">
        <label for="camera">Camera<select id="camera">
            <option value="">Still</option><option value="in">Zoom in</option><option value="out">Zoom out</option>
        </select></label>
        <div id="zoomAmountRow">
            <label for="zoomAmount">Camera zoom<output id="zoomAmountValue"></output></label>
            <input id="zoomAmount" type="range" min="1" max="40">
        </div>
        <div id="pathTools">
            <div class="row"><button id="drawPath" type="button">Draw entrance path</button>
            <button id="clearPath" type="button" hidden>Clear</button></div>
            <p id="pathNote">Slide Over follows your stroke and lands in the center.</p>
        </div>
        <div id="soundPicker"></div>`;
    const picker=movementSoundPicker($('soundPicker'),value=>change({sound:value},'sound'));
    const surface=document.createElement('div');
    surface.id='pathSurface';surface.hidden=true;
    surface.style.cssText='position:absolute;inset:0;z-index:8;touch-action:none;cursor:crosshair;background:#0c23442b';
    surface.innerHTML=`<svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none">
        <path d="M465 500H535 M500 465V535" stroke="white" stroke-width="4" vector-effect="non-scaling-stroke"></path>
        <path fill="none" stroke="#0b162a" stroke-width="6" vector-effect="non-scaling-stroke"></path>
        <path fill="none" stroke="#7dffdc" stroke-width="3" vector-effect="non-scaling-stroke"></path>
    </svg>`;
    stage.append(surface);
    let pointer=null,stroke=[],drawing=false;
    function end(points){
        if(!drawing)return;
        drawing=false;surface.hidden=true;pointer=null;
        $('drawPath').textContent='Draw entrance path';
        if(points)change({style:'over',path:points},'path');
        finish(points);
        $('drawPath').dispatchEvent(new Event('change',{bubbles:true}));
    }
    function trace(e){
        if(pointer!==e.pointerId||stroke.length>=1024)return;
        const r=surface.getBoundingClientRect(),clip=v=>Math.round(Math.max(0,Math.min(1,v))*1000)/1000;
        const point=[clip((e.clientX-r.left)/r.width),clip((e.clientY-r.top)/r.height)];
        const last=stroke.at(-1);
        if(last&&Math.hypot(point[0]-last[0],point[1]-last[1])<.003)return;
        stroke.push(point);
        const line=stroke.map(([x,y],i)=>(i?'L':'M')+x*1000+' '+y*1000).join(' ');
        for(const path of surface.querySelectorAll('path:not(:first-child)'))path.setAttribute('d',line);
    }
    $('drawPath').onclick=()=>{
        if(drawing){end(null);return;}
        if(begin()===false)return;
        drawing=true;surface.hidden=false;pointer=null;$('clearPath').hidden=true;
        for(const path of surface.querySelectorAll('path:not(:first-child)'))path.removeAttribute('d');
        $('drawPath').textContent='Cancel drawing';
        $('drawPath').dispatchEvent(new Event('change',{bubbles:true}));
        $('pathNote').textContent='Start near an edge and draw toward the cross. Release to preview.';
    };
    $('clearPath').onclick=()=>{change({path:null},'path');};
    surface.onpointerdown=e=>{
        if(pointer!==null||e.button!==0)return;
        pointer=e.pointerId;stroke=[];surface.setPointerCapture(pointer);trace(e);
    };
    surface.onpointermove=trace;
    surface.onpointerup=e=>{
        if(e.pointerId!==pointer)return;
        trace(e);pointer=null;
        const path=slidePath(stroke);
        if(!path){$('pathNote').textContent='Draw a longer path, or choose Cancel drawing.';return;}
        end(path);
    };
    surface.onpointercancel=surface.onlostpointercapture=e=>{if(e.pointerId===pointer)pointer=null;};
    const escape=e=>{if(drawing&&e.key==='Escape'){e.preventDefault();end(null);}};
    document.addEventListener('keydown',escape);
    for(const key of ['distance','join','blur','zoomAmount']){
        $(key).oninput=e=>change({[key]:Number(e.target.value)},key);
    }
    $('camera').onchange=e=>change({camera:e.target.value},'camera');
    $('paper').onchange=e=>change({paper:e.target.checked?1:0},'paper');
    function update(cfg,ready=true){
        const book=cfg.style==='book',pan=cfg.style==='panorama';
        $('paperRow').hidden=cfg.style!=='page';
        $('paper').checked=cfg.paper===1;
        $('distanceRow').hidden=transition;
        $('joinRow').hidden=!pan;
        $('camera').value=cfg.camera||'';
        $('zoomAmountRow').hidden=!cfg.camera;
        $('drawPath').disabled=!ready;
        const path=cfg.style==='over'&&cfg.path?.length;
        $('clearPath').hidden=!path||drawing;
        if(!drawing){
            $('drawPath').textContent=path?'Redraw path':'Draw entrance path';
            $('pathNote').textContent=path?'Slide Over follows the saved path.':'Slide Over follows your stroke and lands in the center.';
        }
        $('direction').parentElement.hidden=book||!!path;
        if(transition)$('reverse').parentElement.hidden=book;
        for(const opt of $('direction').options)opt.disabled=pan&&opt.value.includes('-');
        for(const [key,fallback] of Object.entries({distance:100,join:12,blur:0,zoomAmount:12})){
            $(key).value=cfg[key]??fallback;
            $(key+'Value').textContent=$(key).value+'%';
        }
        picker.update(cfg.sound);
    }
    return {update,get drawing(){return drawing;},get busy(){return picker.busy;},
        cancel:()=>end(null),silence:picker.stop,
        dispose(){document.removeEventListener('keydown',escape);surface.remove();picker.dispose();}};
}
