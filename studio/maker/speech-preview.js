import { localRhythmSource } from '/effects/effect-media.js';

// Only the host supplies narration. Never read an audio URL from effect JSON.
function narrationTrack() {
    try {
        const tracks=window.PlannerAudioTracks??window.top?.getMakerAudioTracks?.();
        const track=tracks?tracks.find(t=>t.key===0):{url:window.top?.getMakerNarration?.()};
        if(track&&localRhythmSource(track.url)&&Number(track.volume??1)>0)return track;
    } catch { /* Standalone maker or inaccessible parent. */ }
    return null;
}

// Speech boundaries are suggestions, not word recognition. Ignore single
// transients and short gaps within syllables. Times stay in slide seconds.
export function speechCues(peaks,peak,duration) {
    if(peak<.0005||!peaks.length)return [];
    const dt=duration/peaks.length,cues=[];
    const gap=Math.max(1,Math.ceil(.13/dt)),voice=Math.max(1,Math.ceil(.04/dt));
    let start=-1,last=-1,count=0;
    for(let i=0;i<=peaks.length;i++){
        if(peaks[i]>peak*(start<0 ? .075 : .04)){
            if(start<0)start=i;
            last=i;count++;
        } else if(start>=0&&(i-last>=gap||i===peaks.length)){
            if(count>=voice){
                cues.push({time:start*dt,kind:'Speech starts'});
                if(peaks.length-last>gap)cues.push({time:(last+1)*dt,kind:'Pause'});
            }
            start=-1;count=0;
        }
    }
    return cues;
}

export function nearestSpeechCue(cues,time,min=0,max=Infinity,tolerance=.2) {
    if(!cues?.length)return null;
    let low=0,high=cues.length;
    while(low<high){
        const mid=(low+high)>>1;
        if(cues[mid].time<time)low=mid+1;
        else high=mid;
    }
    let result=null,distance=tolerance;
    for(let i=Math.max(0,low-1);i<=low&&i<cues.length;i++){
        const cue=cues[i],delta=Math.abs(cue.time-time);
        if(cue.time>=min&&cue.time<=max&&delta<=distance){
            result=cue;distance=delta;
        }
    }
    return result;
}

// Retain only peak levels, not the decoded recording. Aggregate each channel
// separately so stereo speech cannot cancel itself out.
async function waveform(blob) {
    const decoder=new OfflineAudioContext(1,1,12000);
    const buffer=await decoder.decodeAudioData(await blob.arrayBuffer());
    const peaks=new Float32Array(Math.min(12000,Math.ceil(buffer.duration*100)));
    let peak=0;
    for(let c=0;c<Math.min(2,buffer.numberOfChannels);c++){
        const samples=buffer.getChannelData(c);
        for(let i=0;i<peaks.length;i++){
            const end=Math.floor((i+1)*samples.length/peaks.length);
            let level=peaks[i];
            for(let j=Math.floor(i*samples.length/peaks.length);j<end;j++)level=Math.max(level,Math.abs(samples[j]));
            peaks[i]=level;
            peak=Math.max(peak,level);
        }
    }
    return {peaks,peak,duration:buffer.duration,cues:speechCues(peaks,peak,buffer.duration)};
}

// Shared maker transport. Times are always slide seconds, even at half speed.
// The audio clock owns playback while narration is audible. After the last
// word, or with speech off, the preview continues on a monotonic clock.
export function createSpeechPreview({audio,toggle,speed,canvas,status,onAvailability}) {
    let source='',url='',request,levels,length=0,rate=1;
    let running=false,listening=false,position=0,epoch=0,revision=0;
    const available=()=>!!source;
    function draw() {
        if(!levels||!length||!canvas.clientWidth)return;
        const width=canvas.width=Math.min(16384,canvas.clientWidth),height=canvas.height=canvas.clientHeight;
        const ctx=canvas.getContext('2d'),mid=height/2;
        const {peaks,peak,duration}=levels;
        const extent=width*duration/length;
        ctx.fillStyle='#203c52';ctx.fillRect(0,0,extent,height);
        ctx.fillStyle='#67d8ce';
        for(let x=0;x<Math.min(width,extent);x+=3){
            const from=Math.floor(x*peaks.length/extent),to=Math.ceil((x+3)*peaks.length/extent);
            let level=0;
            for(let i=from;i<Math.min(to,peaks.length);i++)level=Math.max(level,peaks[i]);
            const half=Math.max(.5,(mid-2)*level/(peak||1));
            ctx.fillRect(x,mid-half,2,2*half);
        }
    }
    const observer=new ResizeObserver(draw);
    observer.observe(canvas);
    function setDuration(seconds) {
        if(length!==seconds){length=seconds;draw();}
    }
    function time() {
        if(!running)return position;
        if(listening)return audio.readyState?audio.currentTime:position;
        return position+(performance.now()-epoch)*rate/1000;
    }
    function silence(at) {
        revision++;
        listening=false;
        audio.pause();
        position=at;epoch=performance.now();
    }
    function pause() {
        silence(time());running=false;
        return position;
    }
    function seek(seconds) {
        silence(seconds);
        if(audio.readyState)audio.currentTime=Math.min(seconds,audio.duration);
        if(running)startAudio();
    }
    function startAudio() {
        if(!toggle.checked||!source)return;
        listening=true;
        if(!audio.readyState)return; // loadedmetadata resumes this request
        if(position>=audio.duration){silence(position);return;}
        audio.currentTime=position;
        audio.playbackRate=rate;
        const id=++revision;
        audio.play().catch(()=>{
            if(id!==revision)return;
            silence(time());toggle.checked=false;
            status.textContent='Speech paused. Enable Speech to retry.';
        });
    }
    function play(seconds) {
        silence(seconds);running=true;startAudio();
    }
    audio.onloadedmetadata=()=>{
        audio.currentTime=Math.min(position,audio.duration);
        if(running&&listening)startAudio();
    };
    audio.onended=()=>{
        if(listening&&audio.ended)silence(audio.duration);
    };
    speed.onchange=()=>{
        position=time();epoch=performance.now();
        rate=Number(speed.value);
        audio.playbackRate=rate;
    };
    toggle.onchange=()=>{
        silence(time());
        status.textContent='';
        if(running)startAudio();
    };
    function release() {
        request?.abort();request=null;
        audio.removeAttribute('src');audio.load();
        if(url)URL.revokeObjectURL(url);
        url='';levels=null;canvas.hidden=true;
    }
    function unavailable() {
        if(!source)return;
        silence(time());release();source='';
        toggle.checked=false;toggle.disabled=true;
        status.textContent='Speech unavailable. Preview continues without it.';
        onAvailability?.();
    }
    audio.onerror=()=>{if(audio.error&&url)unavailable();};
    async function refresh() {
        const track=narrationTrack();
        if(track)audio.volume=Math.min(1,Number(track.volume??1));
        if(track&&source===track.url)return;
        pause();release();
        source=track?.url||'';
        toggle.disabled=!source;toggle.checked=!!source;
        status.textContent='';
        onAvailability?.();
        if(!track)return;
        position=0;
        const job=request=new AbortController();
        try {
            const response=await fetch(source,{signal:job.signal,cache:'no-store',redirect:'error'});
            if(!response.ok)throw Error('Missing narration');
            const blob=await response.blob();
            if(job.signal.aborted)return;
            url=URL.createObjectURL(blob);
            audio.src=url;
            // Playback can start without waiting for the waveform.
            const data=await waveform(blob).catch(()=>null);
            if(job.signal.aborted||!data)return;
            levels=data;canvas.hidden=false;draw();onAvailability?.();
        } catch {
            if(!job.signal.aborted)unavailable();
        }
    }
    function dispose() {
        pause();observer.disconnect();
        audio.onloadedmetadata=audio.onended=audio.onerror=toggle.onchange=speed.onchange=null;
        release();
    }
    const hasCues=()=>!!levels?.cues.length;
    const nearestCue=(seconds,min,max)=>nearestSpeechCue(levels?.cues,seconds,min,max);
    return {refresh,available,setDuration,time,seek,play,pause,dispose,hasCues,nearestCue};
}
