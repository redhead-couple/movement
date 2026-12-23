// Shared maker controls for offline voice packs. Each effect supplies its
// vocabulary, speech styles and the keys actually used by its current timeline.
export function recordingKey(filename, keys) {
    const name = filename.replace(/\.[^.]+$/, '').trim().toLowerCase().replace(/[ _]+/g, '-');
    const numbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
    const numeric = /^(?:number-|num-|n)?(\d{1,3})$/.exec(name);
    const aliases = new Map([['add','plus'],['subtract','minus'],['multiply','times'],
        ['divide','divided-by'],['equal','equals'],['greater','greater-than'],['less','less-than']]);
    const key = numeric ? String(Number(numeric[1])) : numbers.includes(name) ?
        String(numbers.indexOf(name)) : aliases.get(name) || name;
    return keys.includes(key) ? key : null;
}

function packStore() {
    const memory = new Map();
    let pending;
    async function open() {
        if (!pending) pending = new Promise((resolve, reject) => {
            const request = indexedDB.open('movement-voice-packs', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('packs', {keyPath:'id'});
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        return pending;
    }
    async function run(method, value) {
        const db = await open();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction('packs', method === 'getAll' ? 'readonly' : 'readwrite');
            const table = transaction.objectStore('packs');
            const query = method === 'getAll' ? table.getAll() : table[method](value);
            transaction.oncomplete = () => resolve(query.result);
            transaction.onabort = () => reject(transaction.error);
        });
    }
    return {
        memory,
        async load() { for (const pack of await run('getAll')) memory.set(pack.id,pack); },
        async save(pack) { await run('put',pack); memory.set(pack.id,pack); },
        async remove(id) { await run('delete',id); memory.delete(id); }
    };
}

// Standardizing clips makes their actual duration and portable playback
// independent of the source codec, container and number of channels.
async function recording(file, decoder) {
    if (file.size > 16*1024*1024) throw Error('File exceeds 16 MB');
    const buffer = await decoder.decodeAudioData(await file.arrayBuffer());
    if (!buffer.length || buffer.duration > 15) throw Error('Use recordings up to 15 seconds');
    const bytes = new Uint8Array(44 + 2*buffer.length);
    const view = new DataView(bytes.buffer);
    const tag = (offset,text) => bytes.set(new TextEncoder().encode(text),offset);
    tag(0,'RIFF'); view.setUint32(4,bytes.length-8,true); tag(8,'WAVEfmt ');
    view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
    view.setUint32(24,24000,true); view.setUint32(28,48000,true);
    view.setUint16(32,2,true); view.setUint16(34,16,true);
    tag(36,'data'); view.setUint32(40,bytes.length-44,true);
    const channels = Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
    for (let i=0; i<buffer.length; i++) {
        let sample=0;
        for (const channel of channels) sample+=channel[i];
        view.setInt16(44+2*i,Math.round(32767*Math.min(1,Math.max(-1,sample/channels.length))),true);
    }
    const src = await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=()=>reject(reader.error);
        reader.readAsDataURL(new Blob([bytes],{type:'audio/wav'}));
    });
    return {src,seconds:buffer.duration};
}

export function setupVoicePacks(root, {keys, styles, getVoices, change, pause, label='Speak numbers'}) {
    root.innerHTML=`
        <label class="check"><input type="checkbox" id="speakNumbers"><span id="speakLabel"></span></label>
        <div id="speechOptions" hidden>
            <label for="voiceChoice">Voice</label><select id="voiceChoice"></select>
            <div class="row"><button id="newPack">+ Add voice</button><button id="editPack">Recordings</button></div>
            <label for="speechStyle">Speech style</label><select id="speechStyle"></select>
            <div id="voiceInfo" class="help" aria-live="polite"></div>
            <div id="speechNotice" class="help" role="status"></div>
            <details><summary>Voice settings</summary>
                <label for="voiceVolume">Volume <output id="volumeText"></output></label>
                <input type="range" min="0" max="100" value="100" id="voiceVolume">
                <label class="compact">Pause between clips (s)<input id="voicePause" type="number" min="0" max="2" step=".05" value=".15"></label>
                <p class="help">Recorded voices travel with the lesson. A computer voice needs the same offline voice on the playback device.</p>
            </details>
        </div>
        <dialog id="packDialog" aria-labelledby="packTitle">
            <div class="bar"><h3 id="packTitle">Voice recordings</h3><button id="cancelPack">Cancel</button></div>
            <label for="packName">Voice name</label>
            <input type="text" id="packName" maxlength="72" placeholder="My English voice">
            <p class="help">Select several files together. Name them 1.mp3, 2.mp3, plus.mp3 or equals.wav in any language. You can also choose files individually below.</p>
            <button type="button" id="addClips">+ Choose recordings</button>
            <input hidden id="clipFiles" type="file" multiple accept="audio/*">
            <div id="packMessage" role="status" class="help"></div>
            <details><summary>Recording names</summary><p class="help" id="wordList"></p></details>
            <div id="clipList"></div>
            <div class="bar"><button id="deletePack">Remove voice</button><button class="run" id="savePack">Save voice</button></div>
        </dialog>`;
    const $=id=>root.querySelector('#'+id);
    $('speakLabel').textContent=label;
    const library=packStore(), dialog=$('packDialog');
    const devices=new Map();
    let choice=null, draft=null, currentKeys=[], selectedKey=null, preview=null, busy=false;
    const status=text=>{ $('speechNotice').textContent=text; };
    const deviceID=v=>'device:'+v.lang+':'+v.name;
    for (const [value,label] of Object.entries(styles)) $('speechStyle').add(new Option(label,value));
    $('wordList').textContent=keys.filter(k=>!/^\d+$/.test(k)).join(', ')+'. Use one file per word or number, up to 15 seconds each.';
    function options(){
        const select=$('voiceChoice');
        select.replaceChildren(new Option('Choose a voice',''));
        for(const pack of library.memory.values())select.add(new Option(pack.name,pack.id));
        devices.clear();
        const rank=v=>v.default?0:v.lang===navigator.language?1:v.lang.startsWith('en')?2:3;
        for(const v of getVoices().sort((a,b)=>rank(a)-rank(b))){
            const id=deviceID(v);
            if(devices.has(id))continue;
            devices.set(id,{id,type:'device',name:v.name,lang:v.lang,clips:{}});
            select.add(new Option(v.name+' · '+v.lang+' (offline)',id));
        }
        if(choice&&!devices.has(choice.id)&&!library.memory.has(choice.id)){
            select.add(new Option(choice.name+(choice.type==='device'?' (unavailable)':' (this slide)'),choice.id));
        }
        select.value=choice?.id||'';
        $('editPack').hidden=!choice||choice.type==='device';
    }
    function value(){
        if(!$('speakNumbers').checked||!choice)return null;
        return {...choice,style:$('speechStyle').value,volume:Number($('voiceVolume').value)/100,
            pause:Math.max(0,Math.min(2,Number($('voicePause').value)||0))};
    }
    function notify(){
        $('speechOptions').hidden=!$('speakNumbers').checked;
        $('volumeText').textContent=$('voiceVolume').value+'%';
        status('');options();change(value());
    }
    function select(id){
        choice=devices.get(id)||library.memory.get(id)||null;
        notify();
    }
    const ready=library.load().then(()=>{
        options();
        if(choice?.type==='pack'&&library.memory.has(choice.id))restore(choice);
    }).catch(()=>{options();status('Local storage unavailable. Voices will last for this session only.');});
    function restore(v){
        choice=v||null;
        if(v?.type==='pack'){
            const stored=library.memory.get(v.id);
            if(stored)choice={...v,clips:{...stored.clips,...v.clips}};
        }
        $('speakNumbers').checked=!!v;
        $('speechStyle').value=v?.style||Object.keys(styles)[0];
        $('voiceVolume').value=Math.round((v?.volume??1)*100);
        $('voicePause').value=v?.pause??.15;
        notify();
    }
    $('speakNumbers').onchange=async()=>{
        if(!$('speakNumbers').checked||choice)return notify();
        await ready;
        if($('speakNumbers').checked&&!choice){
            options();
            const first=library.memory.keys().next().value||devices.keys().next().value;
            if(first)return select(first);
        }
        notify();
    };
    $('voiceChoice').onchange=()=>select($('voiceChoice').value);
    $('speechStyle').onchange=notify;
    $('voicePause').onchange=()=>{notify();$('voicePause').value=value()?.pause??.15;};
    $('voiceVolume').oninput=()=>{$('volumeText').textContent=$('voiceVolume').value+'%';};
    $('voiceVolume').onchange=notify;
    function stopPreview(){
        if(preview){preview.pause();preview.removeAttribute('src');preview=null;}
    }
    function choose(key=null){
        if(busy)return;
        selectedKey=key;
        $('clipFiles').multiple=key===null;
        $('clipFiles').value='';
        $('clipFiles').click();
    }
    function renderClips(){
        const list=$('clipList');list.replaceChildren();
        const rows=new Set([...currentKeys,...Object.keys(draft.clips)]);
        for(const key of rows){
            const clip=draft.clips[key];
            const line=document.createElement('div');line.className='voiceClip';
            const title=document.createElement('span');title.textContent=key;
            const play=document.createElement('button');
            play.textContent=clip?'▶ '+clip.seconds.toFixed(1)+' s':'Missing';
            play.disabled=!clip;
            play.setAttribute('aria-label','Play '+key);
            play.onclick=()=>{
                stopPreview();preview=new Audio(clip.src);
                preview.volume=Number($('voiceVolume').value)/100;
                preview.play().catch(error=>{if(error.name!=='AbortError')$('packMessage').textContent='Cannot play '+key+'. Choose the recording again.';});
            };
            const replace=document.createElement('button');replace.textContent=clip?'Replace':'Choose';
            replace.onclick=()=>choose(key);
            line.append(title,play,replace);list.append(line);
        }
        $('savePack').disabled=busy||!Object.keys(draft.clips).length;
        $('deletePack').hidden=!library.memory.has(draft.id);
    }
    async function open(pack){
        await ready;
        pause();
        draft=pack?{...pack,clips:{...pack.clips}}:{type:'pack',name:'Voice '+(library.memory.size+1),
            id:'pack-'+crypto.getRandomValues(new Uint32Array(4)).join('-'),clips:{}};
        $('packName').value=draft.name;
        $('packMessage').textContent='';
        renderClips();dialog.showModal();
    }
    $('addClips').onclick=()=>choose();
    $('newPack').onclick=()=>open(null);
    $('editPack').onclick=()=>open(choice);
    dialog.onclose=stopPreview;
    dialog.oncancel=e=>{if(busy)e.preventDefault();};
    $('cancelPack').onclick=()=>{if(!busy)dialog.close();};
    $('clipFiles').onchange=async()=>{
        const files=[...$('clipFiles').files];
        if(!files.length||busy)return;
        busy=true;stopPreview();renderClips();
        const seen=new Set(),skipped=[];
        const decoder=new OfflineAudioContext(1,1,24000);
        try{
            for(const file of files){
                const key=selectedKey||recordingKey(file.name,keys);
                if(!key||seen.has(key)){skipped.push(file.name);continue;}
                $('packMessage').textContent='Reading '+file.name;
                try{
                    draft.clips[key]=await recording(file,decoder);
                    seen.add(key);
                }catch(e){skipped.push(file.name+' ('+e.message+')');}
            }
            $('packMessage').textContent=seen.size+' loaded.'+(skipped.length?
                ' Check file names, duplicates or format for '+skipped.slice(0,6).join(', '):'');
        }finally{busy=false;renderClips();}
    };
    $('savePack').onclick=async()=>{
        if(busy)return;
        const name=$('packName').value.trim();
        if(!name){$('packMessage').textContent='Enter a voice name.';return;}
        if([...library.memory.values()].some(p=>p.name===name&&p.id!==draft.id)){
            $('packMessage').textContent='This name is already in use. Choose another.';return;
        }
        busy=true;stopPreview();
        const pack={type:'pack',name,id:draft.id,clips:{...draft.clips}};
        try{
            // Make imported slide recordings independent of the source project.
            for(const [key,clip] of Object.entries(pack.clips)){
                if(clip.src.startsWith('data:audio/'))continue;
                const response=await fetch(clip.src);
                if(!response.ok)throw Error('Recording unavailable. Replace '+key+' first.');
                pack.clips[key]=await recording(await response.blob(),new OfflineAudioContext(1,1,24000));
            }
            let temporary=false;
            try{await library.save(pack);}catch{library.memory.set(pack.id,pack);temporary=true;}
            dialog.close();select(pack.id);
            if(temporary)status('Storage unavailable. This pack is only in memory. Apply to keep the lesson recordings.');
        }catch(error){$('packMessage').textContent=error.message;}
        finally{busy=false;}
    };
    $('deletePack').onclick=async()=>{
        if(busy||!confirm('Remove this voice from the local library? Saved slides keep their recordings.'))return;
        try{
            await library.remove(draft.id);
            dialog.close();select('');
        }catch{$('packMessage').textContent='Unable to remove this voice.';}
    };
    function describe(needed,missing,extra=''){
        currentKeys=needed;
        let message='';
        if(!choice)message='Add a recorded voice or choose an installed offline voice.';
        else if(choice.type==='device'&&!devices.has(choice.id))message='This computer voice is unavailable. Choose another voice.';
        else if(missing.length)message=(choice.type==='device'?'Unsupported words':'Missing recordings')+' — '+
            missing.slice(0,10).join(', ')+(missing.length>10?' and '+(missing.length-10)+' more':'')+'.';
        else if(choice.type==='pack')message=needed.length+' recordings ready.';
        if(missing.length)message+=' Incomplete phrases stay silent.';
        $('voiceInfo').textContent=[message,extra].filter(Boolean).join(' ');
        $('voiceInfo').classList.toggle('incomplete',!!missing.length||!choice);
    }
    globalThis.speechSynthesis?.addEventListener('voiceschanged',options);
    options();
    return {value,restore,describe,status,ready,close(){
        stopPreview();globalThis.speechSynthesis?.removeEventListener('voiceschanged',options);
    }};
}

// The editor stores WAV bytes once per project. A standalone maker can
// instead include its short clips directly in the effect definition.
export async function saveEffectVoice(voice){
    if(!voice||voice.type!=='pack'||typeof window.top.storeEffectVoiceClip!=='function')return;
    for(const clip of Object.values(voice.clips)){
        if(!clip.src.startsWith('data:audio/wav;base64,'))continue;
        const bytes=Uint8Array.from(atob(clip.src.split(',')[1]),ch=>ch.charCodeAt(0));
        clip.src=await window.top.storeEffectVoiceClip(bytes);
    }
}
