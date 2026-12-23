// One local, disposable sound player per effect or transition. A custom cue
// is mono 16 kHz signed PCM, stored in small URL-safe chunks with no file paths.
const cueRate=16000;
export function movementSound(input){
    if(!input||!['page','swoosh','card','custom'].includes(input.kind))return null;
    const volume=Number.isFinite(input.volume)?Math.min(100,Math.max(0,input.volume)):35;
    const cue={kind:input.kind,volume};
    if(input.kind==='custom'){
        const chunks=input.samples;
        if(!Array.isArray(chunks)||!chunks.length||chunks.length>112)return null;
        let size=0;
        for(const part of chunks){
            if(typeof part!=='string'||!part.length||part.length>1536||!/^[A-Za-z0-9_-]+$/.test(part))return null;
            size+=part.length;
        }
        if(size>170667||size%4===1||Math.floor(size*3/4)%2)return null;
        cue.samples=chunks;
    }
    return cue;
}

export function packMovementSound(buffer,volume=35){
    const count=Math.min(cueRate*4,Math.floor(buffer.duration*cueRate));
    if(!count)throw Error('Choose a longer recording.');
    const channels=Array.from({length:Math.min(2,buffer.numberOfChannels)},(_,i)=>buffer.getChannelData(i));
    const bytes=new Uint8Array(count*2),view=new DataView(bytes.buffer);
    for(let i=0;i<count;i++){
        const index=Math.floor(i*buffer.sampleRate/cueRate);
        const v=channels.length>1?(channels[0][index]+channels[1][index])*.5:channels[0][index];
        view.setInt16(2*i,Math.round(Math.max(-1,Math.min(1,v))*32767),true);
    }
    const samples=[];
    for(let i=0;i<bytes.length;i+=1152){
        const bin=String.fromCharCode(...bytes.subarray(i,i+1152));
        samples.push(btoa(bin).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,''));
    }
    return {kind:'custom',volume,samples};
}

// Filter short noise bursts with different envelopes for paper, air and cards.
export function movementBuffer(context,cue){
    if(cue.kind==='custom'){
        const raw=atob(cue.samples.join('').replaceAll('-','+').replaceAll('_','/'));
        const buffer=context.createBuffer(1,raw.length/2,cueRate),data=buffer.getChannelData(0);
        for(let i=0;i<data.length;i++)data[i]=((raw.charCodeAt(2*i)|raw.charCodeAt(2*i+1)<<8)<<16>>16)/32768;
        return buffer;
    }
    const page=cue.kind==='page',card=cue.kind==='card';
    const duration=page ? .74 : card ? .42 : .64;
    const buffer=context.createBuffer(1,Math.round(duration*cueRate),cueRate);
    const data=buffer.getChannelData(0);
    let seed=1943,low=0,slow=0,rough=0;
    const burst=x=>Math.exp(-x*x);
    for(let i=0;i<data.length;i++){
        seed=(Math.imul(1664525,seed)+1013904223)>>>0;
        const noise=seed/2147483648-1,u=i/data.length;
        low+=(noise-low)*(.12+.29*Math.sin(Math.PI*u));
        slow+=(low-slow)*.085;
        rough+=(noise-rough)*.78;
        let v;
        if(page){
            const air=.22*burst((u-.46)*4.7);
            const rustle=.39*burst((u-.16)*20)+.29*burst((u-.52)*14)+.58*burst((u-.76)*30);
            v=(rough-low)*(air+rustle)*(.82+.18*Math.cos(105*u))+low*air+slow*burst((u-.79)*32);
        }else if(card){
            const tap=burst((u-.8)*39);
            v=(low-slow)*.44*burst((u-.38)*4.1)+tap*(.36*noise+.16*Math.sin(i*.102));
        }else v=(slow*2.1+low*.19)*burst((u-.51)*4.8);
        data[i]=Math.max(-1,Math.min(1,v));
    }
    return buffer;
}

export function createMovementSound(){
    let context=null,active=null,closed=false;
    function stop(){
        if(!active)return;
        const {node,gain}=active;active=null;
        node.onended=null;
        try{node.stop();}catch{}
        node.disconnect();gain.disconnect();
    }
    function play(input,offset=0,limit=4){
        stop();
        const cue=movementSound(input);
        if(!cue||!cue.volume||closed||limit<=0||typeof AudioContext!=='function')return false;
        try{
            context??=new AudioContext();
            if(context.state==='suspended')context.resume().catch(()=>{});
            const buffer=movementBuffer(context,cue);
            const length=Math.min(limit,buffer.duration-offset);
            if(length<=0)return false;
            const node=context.createBufferSource(),gain=context.createGain();
            const now=context.currentTime,volume=cue.volume/100,fade=Math.min(.016,length/3);
            node.buffer=buffer;node.connect(gain);gain.connect(context.destination);
            gain.gain.setValueAtTime(0,now);
            gain.gain.linearRampToValueAtTime(volume,now+fade);
            gain.gain.setValueAtTime(volume,now+length-fade);
            gain.gain.linearRampToValueAtTime(0,now+length);
            active={node,gain};
            node.onended=()=>{if(active?.node===node)stop();};
            node.start(now,Math.max(0,offset),length);
            return true;
        }catch{stop();return false;}
    }
    function dispose(){
        if(closed)return;
        closed=true;stop();
        if(context&&context.state!=='closed')context.close().catch(()=>{});
        context=null;
    }
    return {play,stop,dispose};
}
