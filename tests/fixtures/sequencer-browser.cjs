// Offline browser coverage for point editing and the embedded player.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {app,BrowserWindow,session} = require('electron');
const {buildPortablePlayerHtml} = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname,'../..');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'movement-sequencer-offline-'));
app.setPath('userData',temp);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');
async function sample() {
    const c=document.createElement('canvas');
    c.width=1200; c.height=760;
    const g=c.getContext('2d');
    const sky=g.createLinearGradient(0,0,0,565);
    sky.addColorStop(0,'#132257'); sky.addColorStop(.48,'#936cb6'); sky.addColorStop(.86,'#fc9178'); sky.addColorStop(1,'#ffcb82');
    g.fillStyle=sky; g.fillRect(0,0,1200,760);
    for(let i=0;i<110;i++) {
        g.fillStyle='#ffffffaf'; g.beginPath(); g.arc(i*173%1200,i*71%310,1+i%3*.4,0,2*Math.PI);g.fill();
    }
    g.fillStyle='#fff3ce';g.beginPath();g.arc(924,176,62,0,Math.PI*2);g.fill();
    for(const [y,color] of [[387,'#795693'],[455,'#4d497f'],[514,'#2c3869'],[615,'#1e3051'],[703,'#142241']]) {
        g.fillStyle=color;g.beginPath(); g.moveTo(0,760);
        for(let i=0;i<=1200;i+=60)g.lineTo(i,y+Math.sin(i/115+y)*55+Math.cos(i/71)*25);
        g.lineTo(1200,760); g.fill();
    }
    for(let i=0;i<140;i++) {
        const x=i*71%1200, y=565+(i*37%215);
        g.fillStyle=y<675?'#192945':'#0e1936';
        for(let n=0;n<3;n++){
            g.beginPath();g.moveTo(x-16,y-17*n);g.lineTo(x,y-46-17*n);g.lineTo(x+16,y-17*n);g.fill();
        }
    }
    const locations=[[120,594],[320,395],[535,485],[725,327],[1030,465]];
    for(const [x,y] of locations) {
        g.save();g.translate(x,y);
        g.fillStyle='#192242'; g.fillRect(-46,-29,92,68);g.fillRect(23,-62,13,40);
        g.fillStyle='#f07a56';g.beginPath();g.moveTo(-58,-25);g.lineTo(0,-79);g.lineTo(58,-25);g.fill();
        g.fillStyle='#ffdf7c';g.fillRect(-14,-14,28,28);
        g.fillStyle='#9e4a36';g.fillRect(-1,-14,2,28);g.fillRect(-14,-1,28,2);
        g.restore();
    }
    window.imgData=c.toDataURL();
    window.imgName='village.png'; window.MakerAPI.run();
    const $=id=>document.getElementById(id);
    for(let i=0;i<100 && $('picture').hidden;i++)await new Promise(r=>setTimeout(r,20));
    const r=$('cvs').getBoundingClientRect();
    return {data:window.imgData,coords:locations.map(([x,y])=>({x:Math.round(r.x+x*r.width/1200),y:Math.round(r.y+y*r.height/760)}))};
}
app.whenReady().then(async()=>{
    const allowed=new Set(['effects/sequencer-maker.html','studio/maker/maker-engine.js','studio/maker/maker-theme.css',
        'effects/sequencer-engine.js','effects/effect-media.js']);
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
    await win.loadURL('https://test.invalid/effects/sequencer-maker.html?soundSeconds=6');

    const {data,coords}=await js('('+sample.toString()+')()');
    const delay=ms=>new Promise(r=>setTimeout(r,ms));
    const mouse=async(type,at)=>{
        win.webContents.sendInputEvent({type,...at,button:'left',clickCount:1,modifiers:type==='mouseMove'?['leftButtonDown']:[]});
        await delay(65);
    };
    const config=()=>js("MakerAPI.getExportJSON().config");
    const click=id=>js("document.getElementById('"+id+"').click()");
    const input=(id,value)=>js("(()=>{let el=document.getElementById('"+id+"');el.value="+JSON.stringify(value)+";el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'))})()");
    assert.equal((await config()).duration,8);
    for(const p of coords) {await mouse('mouseDown',p);await mouse('mouseUp',p);}
    const original=await config();
    assert.equal(original.points.length,5);
    const moved={x:coords[2].x+50,y:coords[2].y-30};
    await mouse('mouseDown',coords[2]);await mouse('mouseMove',moved);await mouse('mouseUp',moved);
    assert.ok((await config()).points[2].x>original.points[2].x+.02);
    await click('undoBtn');assert.deepEqual(await config(),original);
    await click('redo');await click('undoBtn');
    await click('earlier');assert.deepEqual((await config()).points[1],original.points[2]);
    await click('later');
    await click('reverse');assert.deepEqual((await config()).points,original.points.slice().reverse());
    await click('reverse');await click('remove');assert.equal((await config()).points.length,4);
    await click('undoBtn');await click('clearBtn');await click('undoBtn');
    await input('cue',3.1);await input('pointColor','#7ce1ff');await input('pointSize',89);await input('pointIntensity',.8);
    const edited=await config();
    assert.deepEqual(edited.points[2],{...original.points[2],time:3.1,color:'#7ce1ff',size:89,intensity:.8});
    await js("MakerAPI.loadEditConfig("+JSON.stringify(edited)+")");assert.deepEqual(await config(),edited);
    await click('runBtn');
    for(let i=0;i<100 && !await js("+document.getElementById('scrub').value>0");i++) await delay(30);
    assert.ok(await js("document.getElementById('pins').hidden && +document.getElementById('scrub').value>0"));
    await click('runBtn');const paused=await js("document.getElementById('scrub').value");
    await delay(100);assert.equal(await js("document.getElementById('scrub').value"),paused);
    await input('scrub',4.2);await click('restart');
    assert.ok(await js("+document.getElementById('scrub').value<1"));
    await click('edit');
    await js("MakerAPI.loadEditConfig({points:[{x:.5,y:.5}],interval:.75,fadeSpeed:.35})");
    const old=await config(); assert.equal(old.interval,.75); assert.equal(old.duration,undefined);
    await js("MakerAPI.loadEditConfig({interval:.5,points:Array.from({length:124},()=>({x:.1,y:.2}))})");
    assert.equal((await config()).points.length,124);
    assert.equal(await js("document.querySelectorAll('.pin').length"),120);
    await js("MakerAPI.loadEditConfig("+JSON.stringify(original)+")");
    await input('mode','travel');await input('size',86);await input('darken',.25);await click('connect');
    const cfg=await config();
    assert.equal(cfg.connect,true);
    if(process.env.SEQUENCER_SCREENSHOT) {
        await js("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
        win.webContents.invalidate();
        await delay(400);
        await win.webContents.capturePage();
        await delay(200);
        fs.writeFileSync(process.env.SEQUENCER_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    const stress=await js(`(async()=>{
        const huge=document.createElement('canvas');huge.width=4500;huge.height=3000;
        const g=huge.getContext('2d');g.fillStyle='#778899';g.fillRect(0,0,4500,3000);
        const src=huge.toDataURL();
        const img=new Image();img.src=src;await img.decode();
        const {mount}=await import('/effects/sequencer-engine.js');
        const config={imgSrc:src,preloadedImages:new Map([[src,img]]),size:400,duration:1,loop:true,
            points:Array.from({length:160},(_,i)=>({x:(i%13)/13,y:i%11/11})),connect:true,lineWidth:16};
        const layers=[0,1].map(()=>{
            const c=document.createElement('canvas');
            const stop=mount(c,c.getContext('2d'),config);
            return {stop,pixels:c.width*c.height};
        });
        const size=document.getElementById('size');
        for(let i=0;i<80;i++) {
            size.value=400-i;size.dispatchEvent(new Event('input'));
            if(i%10===0) document.getElementById('restart').click();
        }
        size.dispatchEvent(new Event('change'));
        await new Promise(r=>setTimeout(r,1300));
        for(const l of layers){l.stop();l.stop();}
        return layers.map(l=>l.pixels);
    })()`);
    assert.ok(stress.every(n=>n>2000000 && n<=2073600));
    fs.mkdirSync(path.join(temp,'img'));
    fs.writeFileSync(path.join(temp,'img','village.png'),Buffer.from(data.split(',')[1],'base64'));
    const flow={schemaVersion:2,slides:[{foregroundLayers:[{effect:{engine:'sequencer',config:cfg}}]}]};
    const html=buildPortablePlayerHtml(root,flow);
    const engineScript=html.match(/<script>([\s\S]*?)<\/script>/)[0];
    const file=path.join(temp,'local.html');
    fs.writeFileSync(file,'<!doctype html><body style="margin:0;background:#112233"><canvas></canvas>'+engineScript);
    await win.loadFile(file);
    const checks=await js(`(async()=>{
        const img=new Image();img.src='img/village.png';await img.decode();
        const config=PLAYER_BOOTSTRAP.flowData.slides[0].foregroundLayers[0].effect.config;
        const canvas=document.querySelector('canvas'),g=canvas.getContext('2d');
        const mount=PLAYER_BOOTSTRAP.inlineEngines.sequencer.mount;
        const test={...config,preloadedImages:new Map([[config.imgSrc,img]]),darken:1,style:'spotlight',
            intensity:1,connect:false,dispersion:.2,points:[{x:.25,y:.25},{x:.75,y:.25}],playbackClock:{getTime:()=>3.75}};
        const stop=mount(canvas,g,test);
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
        const at=x=>Array.from(g.getImageData(x,190,1,1).data);
        const result=[at(300),at(600),at(900)];
        stop();
        return result;
    })()`);
    assert.equal(checks[0][2],0);assert.ok(checks[1][2]>50);assert.equal(checks[2][2],0);
    await win.loadURL('https://test.invalid/effects/sequencer-maker.html');
    assert.ok(await js('!!window.MakerAPI'));
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('SEQUENCER_OFFLINE_OK');
    win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
