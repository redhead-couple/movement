// Offline browser coverage for Cursor & Actions and the embedded player.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {app,BrowserWindow,session} = require('electron');
const {buildPortablePlayerHtml} = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname,'../..');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'movement-cursor-move-and-click-offline-'));
app.setPath('userData',temp);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');
async function sample() {
    const c=document.createElement('canvas');
    c.width=1200;c.height=680;
    const g=c.getContext('2d');
    const sky=g.createLinearGradient(0,0,1200,680);
    sky.addColorStop(0,'#242757');sky.addColorStop(1,'#0f1c32');
    g.fillStyle=sky;g.fillRect(0,0,c.width,c.height);
    const dot=(x,y,r,color)=>{
        g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();
    };
    for(let i=0;i<130;i++)dot(i*671%1200,i*i*11%680,i%3+1,'#ffffff35');
    g.textAlign='center';g.fillStyle='#b2e3ff';g.font='bold 22px Segoe UI';g.fillText('THE SOLAR SYSTEM',600,88);
    g.font='bold 52px Segoe UI';g.fillStyle='white';g.fillText('Which planet is our home?',600,162);
    for(const [i,planet] of ['Mercury','Earth','Mars'].entries()){
        const x=230+i*370,y=348;
        const r=[76,110,91][i];
        const base=['#c7b6ac','#5cc2fa','#ff975e'][i];
        dot(x,y,r,base);
        g.save();g.clip();
        if(i===1) {
            g.fillStyle='#79dc98';
            g.fill(new Path2D('M500 270 L560 230 L610 250 L570 294 L572 317 L530 335 L565 363 L595 357 L621 382 L582 441 L559 381 L521 353 L475 325 Z M630 260 L720 275 L731 422 L703 406 L665 369 L641 384 L610 331 L652 309 Z'));
        }else for(let j=0;j<9;j++)dot(x-r+43*j%(2*r),y-r+71*j%(2*r),9+18*Math.sin(j)**2,'#52263a30');
        const shade=g.createRadialGradient(x-r*.4,y-r*.4,5,x-r*.4,y-r*.4,r*1.45);
        shade.addColorStop(0,'#ffffff44');shade.addColorStop(.53,'#22183600');shade.addColorStop(1,'#180b35b0');
        dot(x,y,r,shade);g.restore();
        g.fillStyle='#ffffff16';g.beginPath();g.roundRect(x-138,490,276,75,24);g.fill();
        g.font='600 34px Segoe UI';g.fillStyle='white';g.fillText(planet,x,540);
    }
    const data=c.toDataURL();
    window.img1Data=data;window.name1='lesson.png';MakerAPI.run();
    for(let i=0;i<100 && document.getElementById('cvs').width!==1200;i++)await new Promise(r=>setTimeout(r,20));
    return {data};
}
app.whenReady().then(async()=>{
    const allowed=new Set(['effects/cursor-move-and-click-maker.html','studio/maker/maker-engine.js','studio/maker/maker-theme.css',
        'effects/cursor-move-and-click-engine.js','effects/effect-media.js']);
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
    await win.loadURL('https://test.invalid/effects/cursor-move-and-click-maker.html?soundSeconds=6');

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
    assert.equal(initial.sound,'off');
    assert.deepEqual(initial.actions,[]);
    await delay(170);
    const at=(u,v)=>js(`(()=>{const r=document.getElementById('surface').getBoundingClientRect();return {x:Math.round(r.x+r.width*${u}),y:Math.round(r.y+r.height*${v})}})()`);
    const tap=async(u,v)=>{const p=await at(u,v);await mouse('mouseDown',p);await mouse('mouseUp',p);};
    await click('start');await tap(.09,.65);
    await tap(.19,.51);await tap(.5,.51);await tap(.81,.51);
    assert.deepEqual((await config()).actions.map(s=>s.type),['click','click','click']);
    await mouse('mouseDown',await at(.5,.51));await mouse('mouseMove',await at(.49,.49));await mouse('mouseUp',await at(.49,.49));
    assert.ok(Math.abs((await config()).actions[1].x-.49)<.003);
    await input('actionType','double');
    await click('earlier');assert.equal((await config()).actions[0].type,'double');
    await click('undo');await click('reverse');assert.ok((await config()).actions[0].x>.8);
    await click('undo');await click('redo');await click('undo');
    await click('end');await input('actionType','hover');
    await input('cursor','pointer');await input('clickEffect','ripple');
    const original=await config();
    for(const [preset,cursor] of Object.entries({classic:'arrow',teacher:'hand',touch:'finger',presentation:'laser',focus:'arrow',tutorial:'arrow'})){
        await input('preset',preset);
        const c=await config();
        assert.equal(c.cursor,cursor);
        assert.deepEqual(c.actions,original.actions);
        assert.equal(c.lens,preset==='focus');
        assert.equal(c.autoPointer,preset==='tutorial');
        assert.equal(c.sound,preset==='tutorial'?'mouse':'off');
    }
    await input('pauseBefore',2);await input('pauseAfter',.5);
    await input('entrance','pop');await input('exit','fade');
    const dragControl=async(selector,dx,dy)=>{
        const p=await js(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
        const end={x:p.x+dx,y:p.y+dy};
        await mouse('mouseDown',p);await mouse('mouseMove',end);await mouse('mouseUp',end);
    };
    await dragControl('#pins .bend',0,-85);
    assert.ok((await config()).actions[2].curve.y<.4);
    const dots=()=>js("[...document.querySelectorAll('#track button')].map(b=>parseFloat(b.style.left))");
    const before=await dots();
    await dragControl('#track button:nth-of-type(2)',24,0);
    const after=await dots();
    assert.ok(after[1]>before[1]+1 && Math.abs(after[0]-before[0])<.001 && Math.abs(after[2]-before[2])<.001,
        'drag changes only one action time '+JSON.stringify([before,after]));
    await click('duplicate');
    const duplicate=(await config()).actions;
    assert.equal(duplicate.length,4);assert.equal(duplicate[1].type,duplicate[2].type);
    await click('undo');await click('end');
    const manual=await config();
    await js('MakerAPI.loadEditConfig('+JSON.stringify(manual)+')');
    assert.deepEqual(await config(),manual);
    await click('end');
    if(process.env.CURSOR_SCREENSHOT){
        win.webContents.invalidate();await delay(410);await win.webContents.capturePage();await delay(220);
        fs.writeFileSync(process.env.CURSOR_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    await mouse('mouseDown',await at(.2,.3));await mouse('mouseMove',await at(.34,.37));await mouse('mouseUp',await at(.46,.28));
    assert.equal((await config()).actions[3].type,'drag');
    await click('undo');
    const recordEvent=(type,u,v)=>js(`(()=>{
        const area=document.getElementById('surface'),box=area.getBoundingClientRect();
        area.dispatchEvent(new PointerEvent('pointer'+ '${type}',{isPrimary:true,pointerId:9,
          clientX:box.x+${u}*box.width,clientY:box.y+${v}*box.height,bubbles:true}));
    })()`);
    // Reproduce a small hand tremor with fixed event times so smoothing
    // can be compared with an unfiltered take, independent of machine speed.
    const jitter=()=>js(`(()=>{
        const area=document.getElementById('surface'),r=area.getBoundingClientRect();
        const now=performance.now.bind(performance);
        let t=now();
        try {
            performance.now=()=>t;
            document.getElementById('record').click();
            for(const [event,offset] of [['move',0],['move',4],['down',0],['up',0]]) {
                t+=30;
                area.dispatchEvent(new PointerEvent('pointer'+event,{isPrimary:true,pointerId:8,
                    clientX:r.x+r.width*.5+offset,clientY:r.y+r.height*.5,bubbles:true}));
            }
            document.getElementById('record').click();
            return MakerAPI.getExportJSON().config.actions[0].path[0][1];
        } finally {delete performance.now;}
    })()`);
    const clean=await jitter();await click('undo');await click('cleanup');
    const raw=await jitter();await click('undo');await click('cleanup');
    assert.ok(Math.abs(clean-.5)<Math.abs(raw-.5)*.5,'recording cleanup should reduce jitter');
    await click('continue');
    await recordEvent('move',.81,.51);await delay(50);
    await recordEvent('down',.87,.45);await delay(45);await recordEvent('up',.87,.45);
    await click('record');
    const extended=await config();
    assert.ok(extended.duration>manual.duration && extended.actions.length>manual.actions.length);
    assert.deepEqual(extended.actions.slice(0,3),manual.actions);
    await click('undo');assert.deepEqual(await config(),manual);
    await js('MakerAPI.loadEditConfig('+JSON.stringify(original)+')');
    await click('record');
    await recordEvent('move',.2,.3);await delay(180);await recordEvent('move',.32,.41);
    for(let i=0;i<2;i++){await delay(40);await recordEvent('down',.36,.45);await delay(40);await recordEvent('up',.36,.45);}
    assert.deepEqual(await config(),original,'reading config should not stop a recording');
    await delay(55);await recordEvent('down',.46,.52);await delay(105);await recordEvent('move',.66,.71);
    await delay(90);await recordEvent('up',.72,.6);await click('record');
    const recorded=await config();
    assert.deepEqual(recorded.actions.slice(0,2).map(a=>a.type),['double','drag']);
    assert.ok(recorded.actions[0].path.some(p=>p[0]>.3 && Math.abs(p[1]-.2)<.005),'recorded pause');
    assert.ok(recorded.actions[1].dragPath.length);
    await click('undo');assert.deepEqual(await config(),original);await click('redo');
    await js('MakerAPI.loadEditConfig('+JSON.stringify(recorded)+')');
    assert.deepEqual(await config(),recorded);
    for(const tool of ['hand','finger','pencil','laser','pointer'])await input('cursor',tool);
    for(const effect of ['ring','flash','pulse','press','ripple'])await input('clickEffect',effect);
    for(const id of ['spotlight','trail','lens'])await click(id);
    await js(`window.tones=[];window.AudioContext=class{
        state='running';currentTime=0;close(){return Promise.resolve()}
        createOscillator(){return {frequency:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},start(){tones.push(this.type)},stop(){}}}
        createGain(){return {connect(){},gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}}}}
    };void 0`);
    await input('sound','touch');await click('restart');for(let i=0;i<100 && !await js('tones.length');i++)await delay(35);
    assert.ok(await js('tones.includes("sine")'),await js('JSON.stringify([tones,document.hidden,document.getElementById("clock").textContent,MakerAPI.getExportJSON().config])')+errors.join('; '));
    await input('sound','off');
    await js('MakerAPI.loadEditConfig('+JSON.stringify({...manual,sound:'off',spotlight:true,lens:true,trail:true})+')');
    const cfg=await config();
    const handTime=cfg.pauseBefore+cfg.actions[0].travel-.05;
    const times=[.12,1,1.8,handTime,5.8,7.65,7.92,cfg.duration];
    const frames=[];
    for(const time of times){
        await input('scrub',time);
        frames.push(await js('document.getElementById("cvs").toDataURL()'));
    }
    assert.ok(frames[0]!==frames[1] && frames[1]===frames[2] && frames[2]!==frames[3],'pop, visible pause and move');
    const diff=await js(`(async()=>{
        const original=new Image();original.src=window.img1Data;await original.decode();
        const c=document.getElementById('cvs'),ctx=c.getContext('2d'),a=ctx.getImageData(0,0,c.width,c.height).data;
        ctx.drawImage(original,0,0,c.width,c.height);
        const b=ctx.getImageData(0,0,c.width,c.height).data;
        return a.reduce((n,v,i)=>n+(b[i]!==v),0);
    })()`);
    assert.equal(diff,0,'clean final frame');
    const stress=await js('MakerAPI.runStressCheck()');
    assert.ok(stress.safe && stress.instances===2);
    fs.mkdirSync(path.join(temp,'img'));
    fs.writeFileSync(path.join(temp,'img','lesson.png'),Buffer.from(data.split(',')[1],'base64'));
    const flow={schemaVersion:2,slides:[{foregroundLayers:[{effect:{engine:'cursor-move-and-click',config:cfg}}]}]};
    const html=buildPortablePlayerHtml(root,flow);
    const engineScript=html.match(/<script>([\s\S]*?)<\/script>/)[0];
    const file=path.join(temp,'local.html');
    fs.writeFileSync(file,'<!doctype html><body style="margin:0"><canvas></canvas>'+engineScript);
    await win.loadFile(file);
    const playback=await js(`(async()=>{
        const img=new Image();img.src='img/lesson.png';await img.decode();
        const config=PLAYER_BOOTSTRAP.flowData.slides[0].foregroundLayers[0].effect.config;
        const canvas=document.querySelector('canvas'),g=canvas.getContext('2d');
        const mount=PLAYER_BOOTSTRAP.inlineEngines['cursor-move-and-click'].mount;
        let time=.6,sampled=null;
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
    await win.loadURL('https://test.invalid/effects/cursor-move-and-click-maker.html');
    assert.ok(await js('!!window.MakerAPI'));
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('CURSOR_OFFLINE_OK');
    win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
