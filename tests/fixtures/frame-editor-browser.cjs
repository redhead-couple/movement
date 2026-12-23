const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {app, BrowserWindow} = require('electron');
const root = path.resolve(__dirname, '../..');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'movement-frame-editor-'));
app.setPath('userData', temp);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');

const files = new Set(['effects/frame-animation-maker.html','effects/frame-animation-engine.js','effects/effect-media.js',
    'studio/maker/maker-theme.css','studio/maker/image-import.js','studio/maker/maker-engine.js']);
const server = require('node:http').createServer((req,res) => {
    const file = req.url.slice(1).split('?')[0];
    if (!files.has(file)) {res.writeHead(404); res.end(); return;}
    res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');
    res.end(fs.readFileSync(path.join(root,file)));
});

async function exercise() {
    const $ = id => document.getElementById(id);
    const click = id => $(id).click();
    const change = (id,value,type='change') => {
        $(id).value = value;
        $(id).dispatchEvent(new Event(type,{bubbles:true}));
    };
    const mouse = (el,type,x,y) => {
        const rect = $('cvs').getBoundingClientRect();
        el.dispatchEvent(new MouseEvent(type,{bubbles:true,clientX:rect.left+x*rect.width,clientY:rect.top+y*rect.height}));
    };
    const config = () => window.MakerAPI.getExportJSON().config;
    const check = (condition, label) => { if (!condition) throw Error(label); };
    const c = document.createElement('canvas'), g = c.getContext('2d');
    c.width=1280; c.height=720;
    const sky = g.createLinearGradient(0,0,0,720);
    sky.addColorStop(0,'#83c2f4');sky.addColorStop(1,'#ffeed4');g.fillStyle=sky;g.fillRect(0,0,1280,720);
    const oval = (x,y,w,h,color) => {
        g.fillStyle=color;g.beginPath();g.ellipse(x,y,w,h,0,0,Math.PI*2);g.fill();
    };
    oval(1050,115,60,60,'#fff5bf');
    for(const [x,y] of [[340,150],[800,300],[1070,210]]) {
        for(let i=0;i<3;i++)oval(x+i*44,y,52,i===1?37:21,'#f8faff');
    }
    for (let i=0;i<5;i++) oval(i*360,750,390,i%2?245:190,'#6aafac');
    for (let i=0;i<4;i++) oval(i*450,790,430,i%2?174:227,'#32837f');
    window.img1Data=c.toDataURL();window.name1='sky.png';
    c.width=c.height=180;
    const urls = [0,1,2,3,4].map(i=>{
        g.clearRect(0,0,180,180);g.save();g.translate(76+i*6,85+i*4);g.scale(.82+i*.05,.82+i*.05);
        oval(-44,6,28,10,'#1b374e');oval(0,0,56,35,'#ffac3d');oval(52,0,18,6,'#f46230');
        oval(18,-11,33,31,'#ffac3d');oval(33,-18,6,7,'#233d5c');oval(35,-21,2,2,'white');
        g.translate(-6,0);g.rotate((2-i)*.54);oval(-26,0,39,17,'#e96d30');
        g.restore();return c.toDataURL();
    });
    check(config().travelDuration===8.5,'default duration');
    const frames = urls.map((_,i)=>'img/flight-'+(i+1)+'.png');
    window.MakerAPI.loadEditConfig({...config(), frames, preloadedFrames:urls});
    for(let i=0;i<100 && $('sprite').hidden;i++) await new Promise(r=>setTimeout(r,15));
    check(!$('sprite').hidden,'visible character handles');
    change('anchor','feet');click('align');
    check(config().frameEdits.length===5 && config().frameEdits[0].offsetY>0,'alignment');
    const heights = config().frameEdits.map(e=>e.scale);
    check(heights[0]>heights[4],'scale compensation');
    click('onion');change('hold','.8','input');
    check(config().sequenceDuration===1.6,'individual timing');
    click('later');check(config().frames[1]===frames[0] && config().frameEdits[1].duration===.8,'reorder settings');
    click('duplicate');check(config().frames.length===6,'duplicate');
    click('undo');check(config().frames.length===5,'undo');
    click('redo');click('remove');check(config().frames.length===5,'remove');
    change('sequencePlayback','pingpong');
    change('endZoom','1.6','input');
    check(config().endZoom===1.6,'camera zoom');
    for (const preset of ['Walk','Run','Fly','Swim','Jump','Float','Bounce','Orbit']) {
        change('preset',preset);
        check(config().startX!==config().endX || config().pathPoints?.length===7,'preset '+preset);
    }
    click('draw');
    mouse($('cvs'),'mousedown',.1,.6);
    for (const p of [[.3,.2],[.5,.4],[.7,.2],[.9,.65]])mouse(document,'mousemove',...p);
    mouse(document,'mouseup',.9,.65);
    check(config().pathPoints.length===3,'draw');
    change('pause','.4','input');
    const before=config();
    click('reverse');check(config().pathPoints[2].pause===.4 && config().startX===before.endX && config().frames[0]===before.frames[0],'reverse');
    click('pickEndBtn');
    mouse($('sprite'),'mousedown',.1,.6);mouse(document,'mousemove',.3,.55);mouse(document,'mouseup',.3,.55);
    check(Math.abs(config().endX-.3)<.01,'drag');
    mouse($('sprite').children[1],'mousedown',.45,.45);
    mouse(document,'mousemove',.5,.4);mouse(document,'mouseup',.5,.4);
    check(config().endSize>.25,'resize');
    click('half');check($('scrub').value==='500','halfway');
    click('framesOnly');await new Promise(r=>setTimeout(r,80));click('framesOnly');
    check($('scrub').value==='500','independent playback');
    click('runBtn');
    for(let i=0;i<100 && ($('scrub').value==='500'||$('scrub').value==='0');i++) await new Promise(r=>setTimeout(r,20));
    check(Number($('scrub').value)>0 && Number($('scrub').value)<500,'movement playback '+$('scrub').value+' '+$('runBtn').textContent);
    click('runBtn');
    change('preset','Walk');
    check(config().syncSteps && config().groundShadow && !$('strideLabel').hidden,'walking defaults');
    change('stride','1.3','input');
    change('enterFrom','left');change('exitTo','bottom');
    check(config().startX<0 && config().endY>1,'entrance and exit');
    change('preset','Fly');
    mouse($('nodes').children[0],'mousedown',.4,.4);
    mouse(document,'mouseup',.4,.4);
    check(!$('pointPanel').hidden,'point settings');
    change('pointSize','19','input');change('pointOpacity','63','input');
    change('pointSpeed','1.6','input');change('pointRotation','24','input');
    const p=config().pathPoints[0];
    check(p.speed===1.6 && p.size===.19 && p.rotation===24 && p.opacity===.63,'point controls');
    click('groundShadow');change('shadowDarkness','.5','input');
    click('savePreset');$('presetName').value='My flight';click('storePreset');
    check(localStorage.getItem('movement.frame.presets.v1').indexOf('flight-')===-1,'no media in preset');
    click('duplicate');
    change('preset','Run');change('travelDuration','7.25','input');change('preset','saved-0');
    check(config().frames.length===6 && config().travelDuration===7.25 && config().pathPoints[0].size===.19,'apply saved preset');
    click('remove');
    for(let i=0;i<100 && $('sprite').hidden;i++) await new Promise(r=>setTimeout(r,15));
    click('timelineBtn');
    const total=config().sequenceDuration, first=config().frameEdits[0].duration;
    $('track').querySelector('.divider').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
    check(Math.abs(config().sequenceDuration-total)<1e-6 && config().frameEdits[0].duration>first,'timing split');
    click('pickStartBtn');
    const canvas=$('cvs'),beforeGhosts=canvas.toDataURL();
    click('ghosts');
    check(beforeGhosts!==canvas.toDataURL(),'ghosts visible');
    click('keepLastFrame');
    const saved=config();
    window.MakerAPI.loadEditConfig({...saved,preloadedFrames:window.frameDataUrls.slice()});
    const reopened=config();
    check(saved.keepLastFrame && reopened.keepLastFrame && $('keepLastFrame').checked,'hold after travel survives reopening');
    const original=window.frameDataUrls.slice();
    c.width=c.height=120;
    g.fillStyle='#26de83';g.fillRect(0,0,120,120);g.fillStyle='#310a4f';g.fillRect(40,40,40,40);
    const solid=c.toDataURL();
    window.MakerAPI.loadEditConfig({startX:.5,endX:.5,startY:.5,endY:.5,frames:['img/a.png','img/b.png'],preloadedFrames:[solid,solid]});
    for(let i=0;i<100 && $('sprite').hidden;i++) await new Promise(r=>setTimeout(r,15));
    const pixel=(x,y)=>canvas.getContext('2d').getImageData(x,y,1,1).data[1];
    check(pixel(510,240)===222,'opaque green corner');
    click('removeBackground');
    check(config().keyColor==='#26de83' && pixel(510,240)!==222 && pixel(640,360)===10,'green screen');
    check(window.frameDataUrls[0]===solid,'keying preserves sources');
    click('removeBackground');check(pixel(510,240)===222,'restore original');
    window.MakerAPI.loadEditConfig({...saved,preloadedFrames:original});
    for(let i=0;i<100 && $('sprite').hidden;i++) await new Promise(r=>setTimeout(r,15));
    window.testCleanPreview=async()=>{
        click('fullscreen');await new Promise(r=>setTimeout(r,250));
        check($('previewArea').classList.contains('clean'),'clean preview');
        click('pausePlay');const paused=$('scrub').value;
        await new Promise(r=>setTimeout(r,120));check($('scrub').value===paused,'pause');
        change('rate','.5');click('pausePlay');click('replay');click('exitPreview');
        for (let i=0;i<100 && document.fullscreenElement;i++) await new Promise(r=>setTimeout(r,25));
        check(!document.fullscreenElement && !$('previewArea').classList.contains('clean'),'return to editor');
    };
    change('preset','Fly');change('startZoom','1','input');click('onion');click('pickStartBtn');
    document.querySelector('.sidebar details').open=false;
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return {saved,reopened};
}

app.whenReady().then(async()=>{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const win = new BrowserWindow({width:1290,height:810,show:false,webPreferences:{backgroundThrottling:false}});
    const errors=[];
    win.webContents.on('console-message',e=>{if(e.level==='error'){errors.push(e.message);console.error(e.message);}});
    await win.loadURL('http://127.0.0.1:'+server.address().port+'/effects/frame-animation-maker.html?soundSeconds=6.5');
    const {saved,reopened}=await win.webContents.executeJavaScript('('+exercise.toString()+')()');
    assert.deepEqual(reopened,saved);
    win.setSize(1290,810);
    await new Promise(r=>setTimeout(r,300));
    const divider=await win.webContents.executeJavaScript("(()=>{const r=document.querySelector('.divider').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+8),before:window.MakerAPI.getExportJSON().config.frameEdits[0].duration};})()");
    for(const [type,dx] of [['mouseMove',0],['mouseDown',0],['mouseMove',12],['mouseUp',12]]) {
        win.webContents.sendInputEvent({type,x:divider.x+dx,y:divider.y,button:'left',clickCount:1});
        await new Promise(r=>setTimeout(r,80));
    }
    assert.ok(await win.webContents.executeJavaScript("window.MakerAPI.getExportJSON().config.frameEdits[0].duration")>divider.before,'pointer drag');
    assert.deepEqual(errors,[]);
    if(process.env.FRAME_SCREENSHOT) {
        await new Promise(r=>setTimeout(r,650));
        fs.writeFileSync(process.env.FRAME_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    await win.webContents.executeJavaScript('window.testCleanPreview()',true);
    assert.deepEqual(errors,[]);
    console.log('Frame editor browser checks passed');
    win.destroy();server.close();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
