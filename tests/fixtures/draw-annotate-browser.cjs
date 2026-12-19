// Offline browser coverage for annotation editing and the embedded player.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {app,BrowserWindow,session} = require('electron');
const {buildPortablePlayerHtml} = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname,'../..');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'movement-highlight-offline-'));
app.setPath('userData',temp);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');
async function sample() {
    const c=document.createElement('canvas');
    c.width=1200; c.height=760;
    const g=c.getContext('2d');
    g.fillStyle='#fffaf0';g.fillRect(0,0,1200,760);
    function label(text,x,y,font,color) {
        g.fillStyle=color;g.font=font;g.fillText(text,x,y);
    }
    label('PLANT SCIENCE     /     01',76,78,'bold 22px Segoe UI','#238071');
    label('Parts of a flower',72,162,'bold 66px Segoe UI','#16374a');
    label('Petal',88,330,'bold 48px Segoe UI','#224459');
    label('Stem',88,486,'bold 48px Segoe UI','#224459');
    label('Leaf',88,642,'bold 48px Segoe UI','#224459');
    function oval(x,y,w,h,angle,color){
        g.beginPath();g.ellipse(x,y,w,h,angle,0,Math.PI*2);g.fillStyle=color;g.fill();
    }
    oval(845,411,290,291,0,'#f1f1d9');
    g.lineCap='round';g.strokeStyle='#29876a';g.lineWidth=24;
    g.stroke(new Path2D('M859 291 Q831 482 862 680'));
    for(const side of [-1,1]){
        g.save();g.translate(852,610);g.scale(side,1);
        g.fillStyle=side>0?'#43a56a':'#73ba59';
        g.fill(new Path2D('M0 0 Q20 -131 188 -145 Q153 -9 0 0'));
        g.strokeStyle='#287b5d';g.lineWidth=6;g.stroke(new Path2D('M0 0 L130 -104'));g.restore();
    }
    for(let i=0;i<12;i++){
        const a=i*Math.PI/6;
        oval(850+99*Math.cos(a),265+99*Math.sin(a),91,45,a,i%2?'#ff9e29':'#f47739');
    }
    oval(850,265,79,79,0,'#914022');oval(850,265,70,70,0,'#c95520');
    for(let i=0;i<47;i++){
        const a=i*2.4,r=8.7*Math.sqrt(i);
        oval(850+Math.cos(a)*r,265+Math.sin(a)*r,5,5,0,'#ffbf52');
    }
    window.imgData=c.toDataURL();window.imgName='flower.png';MakerAPI.run();
    const canvas=document.getElementById('cvs');
    for(let i=0;i<100 && canvas.hidden;i++) await new Promise(r=>setTimeout(r,25));
    const {x,y,width,height}=canvas.getBoundingClientRect();
    return {data:window.imgData,x,y,width,height};
}
app.whenReady().then(async()=>{
    const allowed=new Set(['effects/highlight-maker.html','studio/maker/maker-engine.js','studio/maker/maker-theme.css',
        'effects/highlight-engine.js','effects/effect-media.js']);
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
    await win.loadURL('https://test.invalid/effects/highlight-maker.html?soundSeconds=6');

    const {data,x,y,width,height}=await js('('+sample.toString()+')()');
    const delay=ms=>new Promise(r=>setTimeout(r,ms));
    const mouse=async(type,at)=>{
        win.webContents.sendInputEvent({type,...at,button:'left',clickCount:1,modifiers:type==='mouseMove'?['leftButtonDown']:[]});
        await delay(65);
    };
    const config=()=>js("MakerAPI.getExportJSON().config");
    const click=id=>js("document.getElementById('"+id+"').click()");
    const input=(id,value)=>js("(()=>{let el=document.getElementById('"+id+"');el.value="+JSON.stringify(value)+";el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'))})()");
    assert.equal((await config()).duration,8);
    const tool=name=>js('document.querySelector(\'[data-tool="'+name+'"]\').click()');
    const drag=async(name,a,b=a)=>{
        await tool(name);
        const at=([u,v])=>({x:Math.round(x+width*u/1200),y:Math.round(y+height*v/760)});
        await mouse('mouseDown',at(a));await mouse('mouseMove',at(b));await mouse('mouseUp',at(b));
    };
    const pixel=(x,y)=>js("Array.from(document.getElementById('cvs').getContext('2d').getImageData("+x+","+y+",1,1).data)");
    const paper=await pixel(420,400);
    // A long continuous gesture should preserve both the beginning and the tip.
    await mouse('mouseDown',{x:Math.round(x+20),y:Math.round(y+50)});
    await js(`(()=>{
        const c=document.getElementById('cvs'),r=c.getBoundingClientRect();
        for(let i=0;i<1400;i++){
            c.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,
                clientX:r.x+20+i*.5,clientY:r.y+50+Math.sin(i/9)*35}));
        }
    })()`);
    await mouse('mouseUp',{x:Math.round(x+width-10),y:Math.round(y+60)});
    const long=(await config()).strokes[0].points;
    assert.ok(long.length>300 && long.length<=480);
    assert.ok(long[0][0]<.05 && long[long.length-1][0]>.95);
    await click('clearBtn');
    await drag('pen',[300,400],[540,400]);
    const ink=await pixel(420,400);
    assert.ok(ink[1]<100);
    await drag('eraser',[420,340],[420,460]);
    assert.deepEqual(await pixel(420,400),paper);
    await input('scrub',4);
    assert.deepEqual(await pixel(420,400),ink);
    await click('undoBtn');assert.equal((await config()).strokes.length,1);
    await click('redoBtn');assert.deepEqual(await pixel(420,400),paper);
    await drag('rectangle',[95,225],[420,350]);
    await drag('cross',[650,370]);
    await click('clearBtn');assert.equal((await config()).strokes.length,0);
    await click('undoBtn');assert.equal((await config()).strokes.length,4);
    await click('clearBtn');
    await drag('marker',[86,151],[600,151]);
    const marker=await pixel(579,151);
    assert.ok(marker[2]>55 && marker[2]<230,'translucent ink over the paper');
    await drag('ellipse',[636,54],[1064,476]);
    await drag('arrow',[255,309],[670,249]);
    await drag('check',[277,469]);
    await drag('underline',[83,652],[201,652]);
    await drag('arrow',[241,622],[700,527]);
    await click('showHand');
    const cfg=await config();
    assert.equal(cfg.showHand,true);
    assert.deepEqual(cfg.strokes.map(s=>s.tool),['marker','ellipse','arrow','check','underline','arrow']);
    const final=await js("document.getElementById('cvs').toDataURL()");
    await click('runBtn');
    for(let i=0;i<100 && !await js("+document.getElementById('scrub').value>0");i++)await delay(30);
    await click('runBtn');
    const paused=await js("document.getElementById('scrub').value");
    await delay(120);assert.ok(+paused>0);
    assert.equal(await js("document.getElementById('scrub').value"),paused);
    await click('restart');await input('scrub',7.5);
    const partial=await js("document.getElementById('cvs').toDataURL()");
    assert.ok(partial!==final);
    await input('scrub',8);assert.ok(await js("document.getElementById('cvs').toDataURL()")===final);
    await click('clearBtn');await js("MakerAPI.loadEditConfig("+JSON.stringify(cfg)+")");
    assert.deepEqual(await config(),cfg);
    assert.ok(await js("document.getElementById('cvs').toDataURL()")===final);
    await tool('arrow');await input('scrub',7.5);
    if(process.env.DRAW_SCREENSHOT) {
        await js("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
        win.webContents.invalidate();await delay(350);
        await win.webContents.capturePage(); await delay(200);
        fs.writeFileSync(process.env.DRAW_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    const stress=await js(`(async()=>{
        const huge=document.createElement('canvas');huge.width=4500;huge.height=3000;
        const g=huge.getContext('2d');g.fillStyle='#778899';g.fillRect(0,0,4500,3000);
        const src=huge.toDataURL();
        const img=new Image();img.src=src;await img.decode();
        const {mount}=await import('/effects/highlight-engine.js');
        const config={imgSrc:src,preloadedImages:new Map([[src,img]]),showHand:true,duration:1,
            strokes:Array.from({length:120},(_,i)=>({tool:'pen',width:100,points:Array.from({length:480},(_,j)=>[j/480,i/120])}))};
        const layers=[0,1].map(()=>{
            const c=document.createElement('canvas');
            const stop=mount(c,c.getContext('2d'),config);
            return {stop,pixels:c.width*c.height};
        });
        for(let i=1;i<80;i++){
            const thickness=document.getElementById('width');thickness.value=i;thickness.dispatchEvent(new Event('input'));
            if(i%10===0)document.getElementById('restart').click();
        }
        await new Promise(r=>setTimeout(r,1350));
        for(const l of layers){l.stop();l.stop();}
        return layers.map(l=>l.pixels);
    })()`);
    assert.ok(stress.every(n=>n>2000000 && n<=2073600));
    fs.mkdirSync(path.join(temp,'img'));
    fs.writeFileSync(path.join(temp,'img','flower.png'),Buffer.from(data.split(',')[1],'base64'));
    const flow={schemaVersion:2,slides:[{foregroundLayers:[{effect:{engine:'highlight',config:cfg}}]}]};
    const html=buildPortablePlayerHtml(root,flow);
    const engineScript=html.match(/<script>([\s\S]*?)<\/script>/)[0];
    const file=path.join(temp,'local.html');
    fs.writeFileSync(file,'<!doctype html><body style="margin:0"><canvas></canvas>'+engineScript);
    await win.loadFile(file);
    const playback=await js(`(async()=>{
        const img=new Image();img.src='img/flower.png';await img.decode();
        const config=PLAYER_BOOTSTRAP.flowData.slides[0].foregroundLayers[0].effect.config;
        const canvas=document.querySelector('canvas'),g=canvas.getContext('2d');
        const mount=PLAYER_BOOTSTRAP.inlineEngines.highlight.mount;
        let time=7.5;
        const stop=mount(canvas,g,{...config,preloadedImages:new Map([[config.imgSrc,img]]),playbackClock:{getTime:()=>time}});
        const wait=()=>new Promise(r=>setTimeout(r,220));
        await wait();const partial=canvas.toDataURL();time=8;await wait();
        stop();return {partial,final:canvas.toDataURL()};
    })()`);
    assert.ok(playback.partial===partial,'hand and ink match in the offline player');
    assert.ok(playback.final===final,'completed image matches in the offline player');
    await win.loadURL('https://test.invalid/effects/highlight-maker.html');
    assert.ok(await js('!!window.MakerAPI'));
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('DRAW_OFFLINE_OK');
    win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
