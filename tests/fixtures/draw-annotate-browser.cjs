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
        'studio/player/foreground-text.js','studio/maker/layer-preview.js','studio/maker/layer-timeline.js',
        'studio/maker/canvas-zoom.js','studio/maker/speech-preview.js','studio/maker/timeline-zoom.js','effects/registry.json',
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
    assert.deepEqual((await config()).strokes.map(s=>s.autoDuration),[.8,.8]);
    await input('scrub',.8);
    assert.deepEqual(await pixel(420,400),ink);
    await click('undoBtn');assert.equal((await config()).strokes.length,1);
    await click('redoBtn');assert.deepEqual(await pixel(420,400),paper);
    await drag('rectangle',[95,225],[420,350]);
    await drag('cross',[650,370]);
    assert.deepEqual((await config()).strokes.slice(2).map(s=>s.autoDuration),[.6,.3]);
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
    assert.deepEqual(cfg.strokes.map(s=>s.autoDuration),[.6,.6,.5,.3,.4,.5]);
    const final=await js("document.getElementById('cvs').toDataURL()");
    await click('runBtn');
    for(let i=0;i<100 && !await js("+document.getElementById('scrub').value>0");i++)await delay(30);
    await click('runBtn');
    const paused=await js("document.getElementById('scrub').value");
    await delay(120);assert.ok(+paused>0);
    assert.equal(await js("document.getElementById('scrub').value"),paused);
    await click('restart');await input('scrub',2.7);
    const partial=await js("document.getElementById('cvs').toDataURL()");
    assert.ok(partial!==final);
    await input('scrub',3);assert.ok(await js("document.getElementById('cvs').toDataURL()")===final);
    await input('scrub',8);assert.ok(await js("document.getElementById('cvs').toDataURL()")===final);
    await click('clearBtn');await js("MakerAPI.loadEditConfig("+JSON.stringify(cfg)+")");
    assert.deepEqual(await config(),cfg);
    assert.ok(await js("document.getElementById('cvs').toDataURL()")===final);
    // The second start limits the first duration without changing its preference.
    await input('strokeList',1);await input('drawAt',.2);await input('strokeList',0);
    const autoTime=()=>js("document.getElementById('drawDuration').placeholder");
    assert.equal(await autoTime(),'Auto 0.2');
    const close=await config();
    assert.equal(close.strokes[0].autoDuration,.6);
    await js("MakerAPI.loadEditConfig("+JSON.stringify(close)+")");
    assert.equal(await autoTime(),'Auto 0.2');
    await input('strokeList',1);await input('drawAt',1);await input('strokeList',0);
    assert.equal(await autoTime(),'Auto 0.6');
    await input('drawDuration',.9);assert.equal((await config()).strokes[0].drawDuration,.9);
    await input('drawDuration','');assert.equal(await autoTime(),'Auto 0.6');
    await js("MakerAPI.loadEditConfig("+JSON.stringify(cfg)+")");
    await tool('arrow');await input('scrub',2.7);
    if(process.env.DRAW_SCREENSHOT) {
        await js("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
        win.webContents.invalidate();await delay(350);
        await win.webContents.capturePage(); await delay(200);
        fs.writeFileSync(process.env.DRAW_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    // Exercise pointer edits at actual canvas zoom, including the selection handles.
    const center=selector=>js(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
        return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
    async function move(selector,dx,dy){
        const a=await center(selector),b={x:a.x+dx,y:a.y+dy};
        await mouse('mouseDown',a);await mouse('mouseMove',b);await mouse('mouseUp',b);
    }
    const load=c=>js("MakerAPI.loadEditConfig("+JSON.stringify(c)+")");
    const zoom=n=>js("document.querySelector('[data-view-zoom=\""+n+"\"]').click()");
    const line={tool:'pen',color:'#ed394f',width:10,points:[[.4,.5],[.6,.5]]};
    const legacy={...cfg,showHand:false,strokes:[line]};
    const order=async()=> (await config()).strokes.map(s=>s.tool);
    await load(cfg);
    assert.ok(await js("document.getElementById('moveEarlier').disabled"));
    await click('moveLater');
    assert.deepEqual((await order()).slice(0,2),['ellipse','marker']);
    assert.equal(await js("document.getElementById('strokeList').value"),'1');
    const swapped=await config();
    await click('undoBtn');assert.deepEqual(await config(),cfg);
    await click('redoBtn');assert.deepEqual(await config(),swapped);
    await click('autoNext');await input('scrub',4);await click('markTime');
    assert.equal((await config()).strokes[1].drawAt,4);
    assert.equal(await js("document.getElementById('strokeList').value"),'2');
    await click('autoNext');await click('undoBtn');assert.deepEqual(await config(),swapped);
    await click('moveEarlier');
    assert.deepEqual((await order()).slice(0,2),['marker','ellipse']);
    await input('drawAt',3.5);
    assert.deepEqual(await order(),['ellipse','arrow','check','underline','arrow','marker']);
    assert.ok(await js("document.getElementById('moveLater').disabled"));
    await input('drawAt',.1);
    assert.equal((await order())[0],'marker');
    // Drag the first marker past all others, then back across the timeline.
    const pixels=await js("document.getElementById('track').clientWidth");
    await move('#track button',Math.round(pixels/2),0);
    assert.equal((await order()).at(-1),'marker');
    await move('#track button:last-child',-Math.round(pixels/2),0);
    assert.equal((await order())[0],'marker');
    await click('undoBtn');assert.equal((await order()).at(-1),'marker');
    await click('redoBtn');assert.equal((await order())[0],'marker');
    // The blue pen was drawn after the eraser. Moving it earlier must
    // neither erase it nor restore the original red ink under the eraser.
    await load({...legacy,strokes:[
        {...line,drawAt:1,drawDuration:1.5},
        {...line,tool:'eraser',drawAt:3,width:48,points:[[.5,.4],[.5,.6]]},
        {...line,drawAt:5,color:'#0033ff',points:[[.495,.5],[.505,.5]]}
    ]});
    const canvasFrame=()=>js("document.getElementById('cvs').toDataURL()");
    const beforeMove=await canvasFrame();
    await input('strokeList',2);await input('drawAt',.25);
    const reordered=await config();
    assert.deepEqual(reordered.strokes.map(s=>s.drawAt),[.25,1,3]);
    assert.ok(await canvasFrame()===beforeMove);
    await load(reordered);assert.deepEqual(await config(),reordered);
    await input('scrub',.9);assert.deepEqual(await pixel(600,380),[0,51,255,255]);
    await input('scrub',8);assert.ok(await canvasFrame()===beforeMove);
    await input('scrub',.9);assert.deepEqual(await pixel(600,380),[0,51,255,255]);
    const earlyFrame=await canvasFrame();
    await load(legacy);assert.deepEqual(await config(),legacy);
    await click('selectStroke');await zoom(2);
    const cw=await js("document.getElementById('cvs').getBoundingClientRect().width");
    assert.ok(cw>1.9*width);
    await move('#selection',30,20);
    const moved=(await config()).strokes[0];
    assert.ok(Math.abs(moved.points[0][0]-.4-30/cw)<.001);
    await move('#resizeStroke',-35,0);
    const resized=(await config()).strokes[0];
    assert.ok(resized.points[1][0]-resized.points[0][0]<.18);
    await move('#rotateStroke',35,15);
    assert.ok((await config()).strokes[0].rotation>30);
    await click('undoBtn');assert.deepEqual((await config()).strokes[0],resized);
    await click('redoBtn');await zoom(1);await click('deleteStroke');
    assert.equal((await config()).strokes.length,0);
    await click('smartShapes');await tool('pen');
    for(const shape of ['rectangle','ellipse']){
        const a={x:Math.round(x+width*.3),y:Math.round(y+height*.3)};
        const pts=shape==='rectangle'?[[110,0],[110,80],[0,80],[0,0]]:
            Array.from({length:24},(_,i)=>[50*Math.sin((i+1)*Math.PI/12),50*(1-Math.cos((i+1)*Math.PI/12))]);
        await mouse('mouseDown',a);
        for(const [dx,dy] of pts)await mouse('mouseMove',{x:a.x+Math.round(dx),y:a.y+Math.round(dy)});
        await mouse('mouseUp',a);
        assert.equal((await config()).strokes.at(-1).tool,shape);
        assert.equal((await config()).strokes.at(-1).autoDuration,.6);
    }
    await load(legacy);
    await input('drawAt',1);await input('drawDuration',1);
    await input('finish','fade');await input('linger',.5);
    await input('scrub',0);const blank=await pixel(600,380);
    await input('scrub',2);const full=await pixel(600,380);
    await input('scrub',2.75);const faded=await pixel(600,380);
    assert.ok(faded[1]>full[1]&&faded[1]<blank[1]);
    await input('scrub',3);assert.deepEqual(await pixel(600,380),blank);
    await input('finish','erase');await input('scrub',2.75);
    assert.deepEqual(await pixel(520,380),full);assert.deepEqual(await pixel(675,380),blank);
    for(const name of ['pencil','chalk','marker']){
        await input('instrument',name);await input('scrub',1.5);
        assert.equal((await config()).instrument,name);
    }
    const timed=await config();
    const timedFrame=await js("document.getElementById('cvs').toDataURL()");
    await load(timed);assert.deepEqual(await config(),timed);
    await input('timelineZoom',2);
    const trackWidth=await js("document.getElementById('track').clientWidth");
    await move('#track button',Math.round(trackWidth/8),0);
    assert.ok(Math.abs((await config()).strokes[0].drawAt-2)<.02);
    await input('timelineZoom',1);
    const wav=require('./cursor-speech.cjs')().toString('base64');
    await js("window.PlannerAudioTracks=[{key:0,url:'data:audio/wav;base64,"+wav+"'}];void 0");
    await load(cfg);
    for(let i=0;i<100&&await js("document.getElementById('speechWave').hidden");i++)await delay(30);
    assert.ok(await js("!document.getElementById('speechWave').hidden&&document.getElementById('withSpeech').checked"));
    await click('selectStroke');
    if(process.env.DRAW_SCREENSHOT) {
        await js("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
        win.webContents.invalidate();await delay(350);await win.webContents.capturePage();await delay(240);
        fs.writeFileSync(process.env.DRAW_SCREENSHOT.replace('.png','-edit.png'),(await win.webContents.capturePage()).toPNG());
    }
    await click('autoNext');await click('restart');
    await delay(450);
    const mark=()=>js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'m',bubbles:true}))");
    await mark();const first=(await config()).strokes[0].drawAt;
    assert.ok(first>0&&first<2);
    assert.equal(await js("document.getElementById('strokeList').value"),'1');
    assert.equal(await js("document.getElementById('speech').paused"),false);
    await delay(300);await mark();assert.ok((await config()).strokes[1].drawAt>first);
    await input('scrub',3.39);await click('snapSpeech');await click('markTime');
    assert.ok(Math.abs((await config()).strokes[2].drawAt-3.4)<.05);
    await js(`window.PlannerAudioTracks=[];
        window.PlannerPreviewScene={target:-1,background:{src:window.imgData},foregroundLayers:[
            {src:window.imgData},{kind:'text',text:'Ready',layout:{x:10,y:10,width:40}}]};void 0`);
    await load(cfg);await zoom(4);
    assert.ok(await js(`(()=>{
        const box=q=>document.querySelector(q).getBoundingClientRect();
        const label=box('.movement-foreground-text'),surface=box('#surface');
        return Math.abs(label.left-surface.left-.1*surface.width)<.1&&
            box('[data-preview-layer="0"]').width===surface.width;
    })()`));
    await click('showLayers');
    assert.ok(await js("Array.from(document.querySelectorAll('[data-preview-layer]')).every(el=>el.hidden)"));
    assert.deepEqual(await config(),cfg);
    await js("window.PlannerPreviewScene=null");await zoom(1);await load(cfg);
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
    const flow={schemaVersion:2,slides:[{foregroundLayers:[{effect:{engine:'highlight',config:cfg}},{effect:{engine:'highlight',config:timed}},{effect:{engine:'highlight',config:reordered}}]}]};
    const html=buildPortablePlayerHtml(root,flow);
    const engineScript=html.match(/<script>([\s\S]*?)<\/script>/)[0];
    const file=path.join(temp,'local.html');
    fs.writeFileSync(file,'<!doctype html><body style="margin:0"><canvas></canvas>'+engineScript);
    await win.loadFile(file);
    const playback=await js(`(async()=>{
        const img=new Image();img.src='img/flower.png';await img.decode();
        const mount=PLAYER_BOOTSTRAP.inlineEngines.highlight.mount;
        const layers=PLAYER_BOOTSTRAP.flowData.slides[0].foregroundLayers;
        // Wait for a paint at the requested time, not a fixed wall-clock delay.
        const frame=(index,time)=>new Promise((resolve,reject)=>{
            const config=layers[index].effect.config;
            const canvas=document.createElement('canvas');
            document.body.append(canvas);
            const timeout=setTimeout(()=>reject(Error('No player frame for layer '+index)),4000);
            const stop=mount(canvas,canvas.getContext('2d'),{...config,
                preloadedImages:new Map([[config.imgSrc,img]]),playbackClock:{getTime(){
                    queueMicrotask(()=>{
                        clearTimeout(timeout);resolve(canvas.toDataURL());stop();canvas.remove();
                    });
                    return time;
                }}});
        });
        const [partial,final,timed,reordered,early]=await Promise.all([
            frame(0,2.7),frame(0,8),frame(1,1.5),frame(2,8),frame(2,.9)]);
        return {partial,final,timed,reordered,early};
    })()`);
    assert.ok(playback.partial===partial,'hand and ink match in the offline player');
    assert.ok(playback.final===final,'completed image matches in the offline player');
    assert.ok(playback.timed===timedFrame,'timed drawing and instrument match in the offline player');
    assert.ok(playback.reordered===beforeMove,'offline erasers still act on their original ink');
    assert.ok(playback.early===earlyFrame,'reordered drawing appears first in the offline player');
    await win.loadURL('https://test.invalid/effects/highlight-maker.html');
    assert.ok(await js('!!window.MakerAPI'));
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('DRAW_OFFLINE_OK');
    win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
