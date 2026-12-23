// Offline browser coverage for entrance, stay and exit and the embedded player.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {app,BrowserWindow,session} = require('electron');
const {buildPortablePlayerHtml} = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname,'../..');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'movement-appear-offline-'));
app.setPath('userData',temp);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');
async function sample() {
    const c=document.createElement('canvas');
    c.width=600;c.height=660;
    const g=c.getContext('2d');
    
    const oval=(x,y,rx,ry,color)=>{
        g.fillStyle=color;g.beginPath();g.ellipse(x,y,rx,ry,0,0,Math.PI*2);g.fill();
    };
    g.strokeStyle='#42283e';g.lineWidth=7;
    for(const x of [150,450]) {
        g.beginPath();g.moveTo(x,375);g.lineTo(300+(x-300)*.28,563);g.stroke();
    }
    g.fillStyle='#945230';g.fillRect(235,548,130,81);
    g.fillStyle='#edaf58';g.fillRect(226,540,148,25);
    oval(300,258,228,230,'#cf3a4d');
    oval(300,258,177,230,'#ffdf94');
    oval(300,258,107,230,'#f04f54');
    oval(300,258,48,230,'#ff9949');
    const data=c.toDataURL();
    c.width=1280;c.height=720;
    const skyColor=g.createLinearGradient(0,0,0,720);
    skyColor.addColorStop(0,'#5b98df');skyColor.addColorStop(1,'#bdeff5');
    g.fillStyle=skyColor;g.fillRect(0,0,1280,720);
    oval(998,145,73,73,'#ffeb97');
    oval(982,785,680,234,'#499d91');
    oval(275,866,758,276,'#63b497');
    oval(1030,922,800,285,'#377990');
    for(const [x,y] of [[30,110],[935,357],[1115,212],[400,180],[80,470]]) {
        for(let i=0;i<3;i++) oval(x+40*i,y,50,i===1?30:16,'#f3fbff');
    }
    const sky=c.toDataURL();

    document.getElementById('reference').src=sky;
    document.getElementById('reference').hidden=false;
    window.img1Data=data;window.name1='balloon.png';MakerAPI.run();
    for(let i=0;i<100 && document.getElementById('surface').hidden;i++)await new Promise(r=>setTimeout(r,20));
    return {data};
}
app.whenReady().then(async()=>{
    const allowed=new Set(['effects/appear-maker.html','studio/maker/maker-engine.js','studio/maker/maker-theme.css',
        'effects/appear-engine.js','effects/effect-media.js']);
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
    const win=new BrowserWindow({show:false,width:1280,height:900,webPreferences:{backgroundThrottling:false}});
    const errors=[];
    win.webContents.on('console-message',e=>{if(e.level==='error') errors.push(e.message);});
    const js=code=>win.webContents.executeJavaScript(code,true);
    await win.loadURL('https://test.invalid/effects/appear-maker.html?soundSeconds=6');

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
    assert.equal(initial.windowSeconds,6);
    assert.equal(initial.exitStyle,'none');
    assert.equal(initial.style,'fade');
    const center=selector=>js(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
    const drag=async(selector,dx,dy)=>{
        const p=await center(selector),q={x:p.x+dx,y:p.y+dy};
        await mouse('mouseDown',p);await mouse('mouseMove',q);await mouse('mouseUp',q);
    };
    await delay(340);
    await drag('#box button:nth-child(3)',-85,-85);
    assert.ok((await config()).size<initial.size-5);
    await drag('#box',-60,0);
    assert.ok((await config()).x<50);
    assert.equal((await config()).x,(await config()).endX);
    await drag('#rotate',45,7);
    assert.ok((await config()).rotation>4);
    await click('end');await drag('#box',135,0);
    const end=await config();
    assert.ok(end.endX>end.x+5);
    await click('undo');assert.equal((await config()).endX,end.x);
    await click('redo');assert.deepEqual(await config(),end);
    await input('preset','fly');
    assert.equal((await config()).motion,'float');
    await input('exitStyle','spin');
    const styled=await config();
    await click('reverse');
    assert.equal((await config()).style,'spin');
    assert.equal((await config()).x,styled.endX);
    await click('reverse');
    assert.deepEqual(await config(),styled);
    await drag('#inMark',55,0);
    assert.ok((await config()).duration>1);
    await drag('#outMark',-75,0);
    assert.ok((await config()).until<5);
    await click('stayVisible');assert.equal((await config()).exitStyle,'none');
    await click('stayVisible');assert.equal((await config()).exitStyle,'fade');
    await click('runBtn');
    for(let i=0;i<120 && !await js("+document.getElementById('scrub').value>0");i++)await delay(25);
    await click('runBtn');
    assert.ok(await js("+document.getElementById('scrub').value>0"));
    const saved=await config();
    await js("MakerAPI.loadEditConfig("+JSON.stringify(saved)+")");
    assert.deepEqual(await config(),saved);
    await js("MakerAPI.loadEditConfig({style:'rise',delay:1,until:4,duration:.45})");
    const legacy=await config();
    assert.equal(legacy.exitStyle,'rise');assert.equal(legacy.exitDuration,.45);
    await js("MakerAPI.loadEditConfig("+JSON.stringify({...saved,x:31,endX:65,y:53,endY:45,rotation:-8,endRotation:6,size:28,endSize:26,exitStyle:'fly',duration:1.2,until:4.8,exitDuration:1.2})+")");
    const cfg=await config();
    if(process.env.APPEAR_SCREENSHOT) {
        win.webContents.invalidate();
        await delay(420);await win.webContents.capturePage();await delay(220);
        fs.writeFileSync(process.env.APPEAR_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    const times=[.6,3,5.4,6],frames=[];
    const screenshot="document.getElementById('cvs').toDataURL()";
    for (const t of times) {
        await input('scrub',t);
        frames.push(await js(screenshot));
    }
    assert.equal(new Set(frames).size,4);
    assert.equal(await js("document.getElementById('cvs').getContext('2d').getImageData(0,0,1920,1080).data.some(Boolean)"),false);
    const stress=await js(`(async()=>{
        const huge=document.createElement('canvas');huge.width=4500;huge.height=3000;
        const g=huge.getContext('2d');g.fillStyle='#778899';g.fillRect(0,0,4500,3000);
        const src=huge.toDataURL();
        const img=new Image();img.src=src;await img.decode();
        const {mount}=await import('/effects/appear-engine.js');
        const config={imgSrc:src,preloadedImages:new Map([[src,img]]),shadow:true,style:'assemble',motion:'sway',
            shadowStrength:100,delay:0,duration:.5,size:200,exitStyle:'spin',until:1,exitDuration:.5,stageWidth:7680,stageHeight:4320};
        const layers=[0,1].map(()=>{
            const c=document.createElement('canvas');
            const stop=mount(c,c.getContext('2d'),config);
            return {stop,pixels:c.width*c.height};
        });
        for(let i=1;i<80;i++){
            const opacity=document.getElementById('opacity');opacity.value=i;opacity.dispatchEvent(new Event('input'));
            if(i%10===0)document.getElementById('restart').click();
        }
        await new Promise(r=>setTimeout(r,1650));
        for(const l of layers){l.stop();l.stop();}
        return layers.map(l=>l.pixels);
    })()`);
    assert.ok(stress.every(n=>n>2000000 && n<=2073600));
    fs.mkdirSync(path.join(temp,'img'));
    fs.writeFileSync(path.join(temp,'img','balloon.png'),Buffer.from(data.split(',')[1],'base64'));
    const flow={schemaVersion:2,slides:[{foregroundLayers:[{effect:{engine:'appear',config:cfg}}]}]};
    const html=buildPortablePlayerHtml(root,flow);
    const engineScript=html.match(/<script>([\s\S]*?)<\/script>/)[0];
    const file=path.join(temp,'local.html');
    fs.writeFileSync(file,'<!doctype html><body style="margin:0"><canvas></canvas>'+engineScript);
    await win.loadFile(file);
    const playback=await js(`(async()=>{
        const img=new Image();img.src='img/balloon.png';await img.decode();
        const config=PLAYER_BOOTSTRAP.flowData.slides[0].foregroundLayers[0].effect.config;
        const canvas=document.querySelector('canvas'),g=canvas.getContext('2d');
        const mount=PLAYER_BOOTSTRAP.inlineEngines.appear.mount;
        let time=.6,sampled=null;
        const stop=mount(canvas,g,{...config,preloadedImages:new Map([[config.imgSrc,img]]),playbackClock:{getTime:()=>sampled=time}});
        const frames=[];
        for(const t of ${JSON.stringify(times)}) {
            time=t;
            for(let i=0;i<120 && sampled!==t;i++)await new Promise(r=>setTimeout(r,25));
            if(sampled!==t)throw Error('Clock stopped at '+sampled+' before '+t);
            if(t===6 && g.getImageData(0,0,1920,1080).data.some(Boolean))throw Error('Exit pixels remain');
            frames.push(canvas.toDataURL());
        }
        stop();return frames;
    })()`);
    for(let i=0;i<times.length;i++)assert.ok(frames[i]===playback[i],'offline frame at '+times[i]);
    await win.loadURL('https://test.invalid/effects/appear-maker.html');
    assert.ok(await js('!!window.MakerAPI'));
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('APPEAR_OFFLINE_OK');
    win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
