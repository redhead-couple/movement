// The timeline and waveform share one scrollable strip. Keep the playhead,
// markers and pointer coordinates in the same time system at every scale.
export function createTimelineZoom({viewport,strip,track,zoom,duration,focusTime}) {
    function reveal(seconds,center=false){
        if(+zoom.value<=1||!duration())return;
        const x=track.offsetLeft+track.clientWidth*seconds/duration();
        const width=viewport.clientWidth,left=viewport.scrollLeft;
        if(center||x<left||x>left+width)
            viewport.scrollLeft=x-width*(center ? .5 : .15);
    }
    function resize(){
        strip.style.width=(100*Number(zoom.value))+'%';
        if(+zoom.value===1)viewport.scrollLeft=0;
        else reveal(focusTime(),true);
    }
    zoom.onchange=resize;
    function delta(pixels){return duration()*pixels/Math.max(1,track.clientWidth);}
    function timeAt(clientX){
        const box=track.getBoundingClientRect();
        return duration()*Math.max(0,Math.min(1,(clientX-box.left)/(box.width||1)));
    }
    return {reveal,delta,timeAt};
}

// Space is shared with canvas panning. Toggle on release only if the
// author did not drag. Leave typing and native keyboard controls alone.
export function bindPreviewKeys({toggle,mark,enabled}){
    let pending=false;
    const abort=new AbortController();
    const options={signal:abort.signal,capture:true};
    const cancel=()=>{pending=false;};
    window.addEventListener('keydown',e=>{
        if(e.altKey||e.metaKey||e.ctrlKey||e.isComposing||!enabled())return;
        const el=e.target;
        if(el.isContentEditable||el.matches?.('textarea,select,input:not([type=checkbox]):not([type=range])'))return;
        if(e.code==='Space'||e.key===' '){
            if(el.matches?.('button:focus-visible,summary:focus-visible,input[type=checkbox]:focus-visible'))return;
            e.preventDefault();
            if(!e.repeat)pending=true;
        } else if(e.key.toLowerCase()==='m'){
            e.preventDefault();
            if(!e.repeat)mark();
        }
    },options);
    window.addEventListener('keyup',e=>{
        if(!pending||(e.code!=='Space'&&e.key!==' '))return;
        pending=false;
        e.preventDefault();
        if(enabled())toggle();
    },options);
    window.addEventListener('pointerdown',cancel,options);
    window.addEventListener('blur',cancel,options);
    document.addEventListener('visibilitychange',cancel,options);
    return ()=>abort.abort();
}
