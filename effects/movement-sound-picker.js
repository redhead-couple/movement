import { movementSound, packMovementSound, createMovementSound } from './movement-sound.js';

// A self-contained sound chooser. The maker owns the settings and decides
// when a cue plays. No user file name, file handle or object URL is retained.
export function movementSoundPicker(container,onChange){
    const player=createMovementSound();
    container.innerHTML=`
        <label for="soundKind">Sound<select id="soundKind">
            <option value="">Off</option><option value="page">Page turn</option>
            <option value="swoosh">Swoosh</option><option value="card">Card slide</option>
            <option value="custom">Custom audio…</option>
        </select></label>
        <div id="soundTools" hidden>
            <label for="soundVolume">Volume<output id="soundLevel"></output></label>
            <input id="soundVolume" type="range" min="0" max="100" value="35">
            <div class="row"><button type="button" id="audition">▶ Test sound</button>
            <button type="button" id="changeSound">Replace clip</button></div>
        </div>
        <p id="soundInfo" role="status"></p>`;
    const $=id=>container.querySelector('#'+id);
    const file=document.createElement('input');
    file.type='file';file.accept='audio/*';file.hidden=true;file.id='soundFile';
    // The planner hides image import groups. Keep audio selection independent.
    document.body.append(file);
    let current=null,busy=false,revision=0;
    function update(input){
        current=movementSound(input);
        $('soundKind').value=current?.kind||'';
        $('soundTools').hidden=!current;
        $('soundVolume').value=current?.volume??35;
        $('soundLevel').textContent=$('soundVolume').value+'%';
        $('changeSound').hidden=current?.kind!=='custom';
        if(!busy)$('soundInfo').textContent=current?.kind==='custom'?'Clip included offline · Up to the first 4 seconds.':'';
    }
    function change(value){
        player.stop();update(value);onChange(current);
    }
    function choose(){
        $('soundKind').value=current?.kind||'';
        file.value='';file.click();
    }
    $('soundKind').onchange=e=>{
        const kind=e.target.value;
        if(kind==='custom')choose();
        else change({kind,volume:current?.volume??35});
    };
    $('changeSound').onclick=choose;
    $('soundVolume').oninput=e=>{if(current)change({...current,volume:Number(e.target.value)});};
    $('audition').onclick=()=>{
        if(!player.play(current)&&current?.volume)$('soundInfo').textContent='Could not play this sound.';
    };
    file.onchange=async()=>{
        const chosen=file.files?.[0];
        if(!chosen)return;
        if(chosen.size>12*1024*1024){$('soundInfo').textContent='Choose a short audio file under 12 MB.';return;}
        const token=++revision;
        busy=true;$('soundKind').disabled=$('changeSound').disabled=true;
        $('soundInfo').textContent='Preparing sound…';
        container.dispatchEvent(new Event('change',{bubbles:true}));
        try{
            const decoder=new OfflineAudioContext(1,1,16000);
            const audio=await decoder.decodeAudioData(await chosen.arrayBuffer());
            if(token!==revision)return;
            const clip=packMovementSound(audio,current?.volume??35);
            busy=false;change(clip);
        }catch{
            if(token===revision)$('soundInfo').textContent='Could not read this clip. Try a WAV or MP3 file.';
        }finally{
            if(token===revision){
                busy=false;$('soundKind').disabled=$('changeSound').disabled=false;file.value='';
                container.dispatchEvent(new Event('change',{bubbles:true}));
            }
        }
    };
    return {update,stop:player.stop,get busy(){return busy;},
        dispose(){revision++;file.remove();player.dispose();}};
}
