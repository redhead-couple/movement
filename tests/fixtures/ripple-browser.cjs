// Offline browser coverage for Ripple and the embedded player.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {app,BrowserWindow,session} = require('electron');
const {buildPortablePlayerHtml} = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname,'../..');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'movement-ripple-offline-'));
app.setPath('userData',temp);
app.commandLine.appendSwitch('use-angle','swiftshader');
app.commandLine.appendSwitch('force-device-scale-factor','1');
async function sample(){
    const c=document.createElement('canvas');c.width=1200;c.height=720;
    const g=c.getContext('2d');
    function gradient(y,h,a,b){
        const grad=g.createLinearGradient(0,y,0,y+h);
        grad.addColorStop(0,a);grad.addColorStop(1,b);g.fillStyle=grad;g.fillRect(0,y,c.width,h);
    }
    function fill(shape,color){g.fillStyle=color;g.fill(new Path2D(shape));}
    gradient(0,356,'#5b83b7','#ffcb98');
    g.fillStyle='#fff0bb';g.beginPath();g.arc(738,199,69,0,Math.PI*2);g.fill();
    fill('M0 136 149 44 339 212 406 165 615 299 867 129 916 158 1050 70 1200 157V370H0Z','#857999');
    fill('M56 103 149 44 251 135 186 100 166 124 115 82Z M987 112 1050 70 1147 127 1075 105 1040 119 1038 98Z','#ffe6d6');
    fill('M0 129 261 247 360 229 694 345 958 217 1200 159V370H0Z','#455a80');
    fill('M0 204 448 328 620 343 850 332 1200 236V370H0Z','#243e58');
    for(let i=0;i<280;i++){
        const x=i*61%1200,y=360-123*Math.pow(Math.abs(x-650)/650,2),h=5+((i*13)%41);
        fill('M'+(x-9)+' '+y+'l9 -'+h+' 9 '+h+'Z','#142e46');
    }
    gradient(356,364,'#e6a186','#235581');
    g.save();g.translate(0,712);g.scale(1,-1);g.globalAlpha=.48;g.drawImage(c,0,0,1200,356,0,0,1200,356);g.restore();
    for(let i=0;i<2100;i++){
        const x=i*539.25%1200,y=356+i*53.67%363;
        g.fillStyle=Math.abs(x-738)<40+(y-355)*.15?'#ffe5a888':i%2?'#ebd7cc40':'#112e472e';
        g.fillRect(x,y,10+i%61,1.2+i%3);
    }
    fill('M327 392 L490 392 L462 410 H354Z','#202d48');
    fill('M403 386 L403 246 339 386Z','#fff5db');fill('M413 386 L413 287 473 386Z','#ffbd7b');
    fill('M404 393 L404 238 409 238 409 393Z','#202d48');
    const data=c.toDataURL();
    window.img1Data=window.imgData=data;window.name1=window.imgName='lake.png';MakerAPI.run();
    for(let i=0;i<120 && document.getElementById('cvs').width!==1200;i++)await new Promise(r=>setTimeout(r,25));
    return {data};
}
app.whenReady().then(async()=>{
    const allowed=new Set(['effects/ripple-maker.html','studio/maker/maker-engine.js','studio/maker/maker-theme.css',
        'effects/ripple-engine.js','effects/effect-media.js']);
    const unexpected=[];
    session.defaultSession.protocol.handle('https',req=>{
        const url=new URL(req.url),name=url.pathname.slice(1);
        if(url.hostname!=='test.invalid'||!allowed.has(name)) {
            unexpected.push(req.url);return new Response('',{status:403});
        }
        return new Response(fs.readFileSync(path.join(root,name)),{headers:{
            'Content-Type':name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html'}});
    });
    session.defaultSession.protocol.handle('http',req=>{unexpected.push(req.url);return new Response('',{status:403});});
    const win=new BrowserWindow({show:false,width:1350,height:950,webPreferences:{backgroundThrottling:false}});
    const errors=[];
    win.webContents.on('console-message',e=>{if(e.level==='error') errors.push(e.message);});
    const js=code=>win.webContents.executeJavaScript(code,true);
    await win.loadURL('https://test.invalid/effects/ripple-maker.html?soundSeconds=6');

    const {data}=await js('('+sample.toString()+')()');
    const delay=ms=>new Promise(r=>setTimeout(r,ms));
    const mouse=async(type,at)=>{
        win.webContents.sendInputEvent({type,...at,button:'left',clickCount:1,modifiers:type==='mouseMove'?['leftButtonDown']:[]});
        await delay(65);
    };
    const config=()=>js("MakerAPI.getExportJSON().config");
    const click=id=>js("document.getElementById('"+id+"').click()");
    const input=(id,value)=>js("(()=>{let el=document.getElementById('"+id+"');el.value="+JSON.stringify(value)+";el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'))})()");

    const initial=await config();
    assert.equal(initial.duration,8);
    assert.equal(initial.preset,'water');
    assert.equal(initial.points.length,1);
    await delay(170);
    const at=(u,v)=>js(`(()=>{const r=document.getElementById('surface').getBoundingClientRect();return {x:Math.round(r.x+r.width*${u}),y:Math.round(r.y+r.height*${v})}})()`);
    const tap=async(u,v)=>{const p=await at(u,v);await mouse('mouseDown',p);await mouse('mouseUp',p);};
    const center=selector=>js(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
    const drag=async(a,b)=>{await mouse('mouseDown',a);await mouse('mouseMove',b);await mouse('mouseUp',b);};
    await drag(await center('#pins button'),await at(.26,.74));
    assert.ok(Math.abs((await config()).points[0].y-.74)<.005);
    await tap(.63,.72);
    assert.equal((await config()).points.length,2);
    const grip=await center('#handle');
    await drag(grip,{x:grip.x+65,y:grip.y});
    assert.ok((await config()).points[1].size<1);
    const dot=await center('#track button:nth-of-type(2)');
    await drag(dot,{x:dot.x+83,y:dot.y});
    assert.ok((await config()).points[1].at>1);
    await click('reverse');assert.equal((await config()).direction,'in');
    await click('undo');await click('redo');assert.equal((await config()).direction,'in');
    for(const preset of ['water','splash','underwater','portal','shock','dream','heartbeat','rain','pond']) {
        await input('preset',preset);
        assert.equal((await config()).preset,preset);
        await input('scrub',.63);
    }
    await click('edit');await input('size',47);await input('strength',65);
    await click('paint');await input('brush',42);
    await drag(await at(.02,.77),await at(.98,.77));
    assert.equal((await config()).strokes.length,1);
    await click('erase');await input('brush',6);await tap(.12,.75);
    assert.equal((await config()).strokes[1].erase,true);
    await click('done');await click('resetMask');await click('undo');
    const prior=await config();
    assert.equal(prior.strokes.length,2);
    const line=await center('#horizonLine');
    await drag(line,await at(.5,.49));
    assert.ok(Math.abs((await config()).horizon-.49)<.01,'drag horizon');
    await input('softness',58);await input('variation',43);
    await click('float');await input('brush',13);
    await drag(await at(.34,.37),await at(.34,.54));
    await input('brush',8);
    await drag(await at(.285,.55),await at(.405,.55));
    await click('unfloat');await tap(.4,.44);
    await click('done');await input('bob',72);
    await click('resetFloat');await click('undo');
    await click('path');await mouse('mouseDown',await at(.1,.86));
    for(const pair of [[.28,.8],[.45,.87],[.61,.9],[.81,.76]])await mouse('mouseMove',await at(...pair));
    await mouse('mouseUp',await at(.91,.76));
    await click('edit');
    await click('clearPath');await click('undo');
    await click('seamless');
    const cfg=await config();
    assert.ok(cfg.path.length>=3 && cfg.floating.length===3 && cfg.floating[2].erase);
    assert.ok(cfg.seamless && cfg.softness===58 && cfg.variation===43);
    assert.equal(cfg.sound,'off');
    await js('MakerAPI.loadEditConfig('+JSON.stringify(cfg)+')');
    assert.deepEqual(await config(),cfg);
    await js("document.querySelector('#order button:nth-child(2)').click()");
    const pixels=()=>js("document.getElementById('cvs').toDataURL()");
    const before=await pixels(),compare=await center('#compare');
    await mouse('mouseDown',compare);
    const originalView=await pixels();
    assert.ok(originalView!==before,'hold for original');
    await mouse('mouseUp',compare);
    assert.ok(await pixels()===before,'release restores frame');
    await js("document.getElementById('motion').open=true;document.querySelector('.sidebar').scrollTop=130");
    if(process.env.RIPPLE_SCREENSHOT){
        win.webContents.invalidate();await delay(350);await win.webContents.capturePage();await delay(250);
        fs.writeFileSync(process.env.RIPPLE_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    await click('previewBtn');await delay(390);await click('previewBtn');
    const times=[0,.87,2.15,3.81,7.99,8,8.87],frames=[];
    for(const time of times){
        await input('scrub',time%8);
        frames.push(await js("document.getElementById('cvs').toDataURL()"));
    }
    assert.ok(frames[1]!==frames[0],'visible movement');assert.ok(frames[0]===frames[5] && frames[1]===frames[6],'seamless restart');
    await js('MakerAPI.loadEditConfig('+JSON.stringify(prior)+')');
    await input('scrub',8);assert.ok(await pixels()===originalView,'non-looping clean finish');
    await js('MakerAPI.loadEditConfig('+JSON.stringify(cfg)+')');
    const checked=await js(`(async()=>{
        const {mount}=await import('/effects/ripple-engine.js');
        const cfg=MakerAPI.getExportJSON().config;
        const original=new Image();original.src=window.img1Data;await original.decode();
        const preloadedImages=new Map([[cfg.imgSrc,original]]);
        const render=(force)=>{
            const c=document.createElement('canvas'),ctx=c.getContext('2d');
            const get=HTMLCanvasElement.prototype.getContext;
            if(force)HTMLCanvasElement.prototype.getContext=function(k,...args){return k==='webgl'?null:get.call(this,k,...args)};
            let stop;
            try {
                stop=mount(c,ctx,{version:2,imgSrc:cfg.imgSrc,ripplePreview:true,preloadedImages});
                stop.update(cfg);
            }
            finally {HTMLCanvasElement.prototype.getContext=get;}
            const pixels=()=>ctx.getImageData(0,0,c.width,c.height).data;
            stop.paint(-1);const a=pixels();stop.paint(2.15);const floating=pixels();
            stop.update({...cfg,floating:[]});stop.paint(2.15);const b=pixels();
            let object=0;
            for(let i=0;i<4*1200*360;i+=4)if(floating[i]!==b[i])object++;
            if(object<50)throw Error('Floating object did not move');
            stop.update({...cfg,softness:0,floating:[]});stop.paint(2.15);
            const hard=pixels();
            if(!hard.some((v,i)=>v!==b[i]))throw Error('Softness did not change mask');
            stop.update(cfg);stop.paint(0);const seam=pixels();
            stop.paint(cfg.duration-.001);const near=pixels();
            let diff=0;
            for(let i=0;i<seam.length;i+=4)diff+=Math.abs(seam[i]-near[i]);
            if(diff>1200*720*.3)throw Error('Loop discontinuity '+diff);
            stop.paint(cfg.duration);
            if(pixels().some((v,i)=>v!==seam[i]))throw Error('Loop frames differ');
            let moving=0,sky=0;
            for(let i=0;i<a.length;i+=4)if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2]){
                if(i<4*1200*360)sky++;else moving++;
            }
            const renderer=stop.renderer();
            const rain={...cfg,points:[],path:[],rain:true};
            stop.update(rain);stop.paint(.61);const first=c.toDataURL();
            stop.paint(2);stop.paint(.61);const stable=c.toDataURL()===first;
            stop();stop();return {renderer,sky,moving,stable};
        };
        const result=[render(false),render(true)];
        const Audio=window.AudioContext;
        try {
            const clips=[];
            window.AudioContext=class {
                state='running';currentTime=0;
                createGain(){return {gain:{},connect(){}}}
                createBuffer(channels,length,rate){return new AudioBuffer({numberOfChannels:channels,length,sampleRate:rate})}
                createBufferSource(){return {connect(){},disconnect(){},start(){clips.push(this.buffer)},stop(){}}}
                close(){return Promise.resolve()}
            };
            const c=document.createElement('canvas');
            const audioConfig={...cfg,points:[{x:.5,y:.5}],path:[],floating:[],strokes:[],ripplePreview:true,preloadedImages};
            const stop=mount(c,c.getContext('2d'),audioConfig);
            for(const sound of ['off','drops','splash','water']){
                stop.update({...audioConfig,sound});stop.playAudio();stop.paint(.05,true);stop.pauseAudio();
            }
            stop();
            if(clips.length!==3||clips.some(c=>!c.getChannelData(0).some(x=>Math.abs(x)>.01)))throw Error('Missing offline audio');
        } finally {window.AudioContext=Audio;}
        const large=document.createElement('canvas');large.width=3840;large.height=2160;
        preloadedImages.set(cfg.imgSrc,large);
        const layers=Array.from({length:2},()=>{
            const c=document.createElement('canvas'),stop=mount(c,c.getContext('2d'),{...cfg,preloadedImages,
                points:Array.from({length:12},(_,i)=>({x:i/12,y:.6})),rain:true,repeat:true,density:10,interval:.2});
            return {c,stop};
        });
        await new Promise(r=>setTimeout(r,750));
        for(const l of layers){if(l.c.width*l.c.height>1200000)throw Error('Surface budget');l.stop();}
        return result;
    })()`);
    console.log(JSON.stringify(checked));
    for(const r of checked){assert.equal(r.sky,0);assert.ok(r.moving>500&&r.stable);}
    assert.equal(checked[1].renderer,'Canvas');
    const legacy={x:.3,y:.6,count:3,startTime:30,interval:800,freq:.02,amp:30,speed:12,decay:.04,imgSrc:'img/lake.png'};
    await js('MakerAPI.loadEditConfig('+JSON.stringify(legacy)+')');assert.deepEqual(await config(),legacy);
    fs.mkdirSync(path.join(temp,'img'));
    fs.writeFileSync(path.join(temp,'img','lake.png'),Buffer.from(data.split(',')[1],'base64'));
    const flow={schemaVersion:2,slides:[{background:{effect:{engine:'ripple',config:cfg}}}]};
    const html=buildPortablePlayerHtml(root,flow);
    const engineScript=html.match(/<script>([\s\S]*?)<\/script>/)[0];
    const file=path.join(temp,'local.html');
    fs.writeFileSync(file,'<!doctype html><body style="margin:0"><canvas></canvas>'+engineScript);
    await win.loadFile(file);
    const playback=await js(`(async()=>{
        const img=new Image();img.src='img/lake.png';await img.decode();
        const config=PLAYER_BOOTSTRAP.flowData.slides[0].background.effect.config;
        const canvas=document.querySelector('canvas'),g=canvas.getContext('2d');
        const mount=PLAYER_BOOTSTRAP.inlineEngines['ripple'].mount;
        let time=0,sampled=null;
        const stop=mount(canvas,g,{...config,preloadedImages:new Map([[config.imgSrc,img]]),playbackClock:{getTime:()=>sampled=time}});
        const frames=[];
        for(const t of ${JSON.stringify(times)}) {
            time=t;
            for(let i=0;i<120 && sampled!==t;i++)await new Promise(r=>setTimeout(r,25));
            if(sampled!==t)throw Error('Clock stopped at '+sampled+' before '+t);
            frames.push(canvas.toDataURL());
        }
        stop();return frames;
    })()`);
    for(let i=0;i<times.length;i++)assert.ok(frames[i]===playback[i],'offline frame at '+times[i]);
    await win.loadURL('https://test.invalid/effects/ripple-maker.html');
    assert.ok(await js('!!window.MakerAPI'));
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('RIPPLE_OFFLINE_OK');
    win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
