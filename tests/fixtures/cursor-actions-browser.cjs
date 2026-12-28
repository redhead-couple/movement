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
        'studio/player/foreground-text.js','studio/maker/layer-preview.js',
        'studio/maker/precision-magnifier.js',
        'studio/maker/canvas-zoom.js', 'studio/maker/speech-preview.js', 'studio/maker/timeline-zoom.js',
        'studio/maker/layer-timeline.js','effects/registry.json','effects/transform-engine.js','effects/appear-engine.js','effects/zoom-engine.js',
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

    const lens=()=>js(`(()=>{
        const panel=document.querySelector('.precision-magnifier');
        const box=panel.getBoundingClientRect();
        return {hidden:panel.hidden,cursor:getComputedStyle(document.getElementById('cvs')).cursor,
            pins:getComputedStyle(document.getElementById('pins')).visibility,
            cross:!!panel.querySelector('svg'),inside:box.left>=0&&box.right<=innerWidth&&box.top>=0&&box.bottom<=innerHeight};
    })()`);
    const initial=await config();
    assert.deepEqual(await js("[document.getElementById('precision').checked,document.getElementById('precisionZoom').value]"),[true,'4']);
    assert.ok(!('precision' in initial)&&!('precisionZoom' in initial));
    assert.equal(initial.duration,8);
    assert.equal(initial.sound,'off');
    assert.deepEqual(initial.actions,[]);
    await delay(170);
    const at=(u,v)=>js(`(()=>{const r=document.getElementById('surface').getBoundingClientRect();return {x:Math.round(r.x+r.width*${u}),y:Math.round(r.y+r.height*${v})}})()`);
    const tap=async(u,v)=>{const p=await at(u,v);await mouse('mouseDown',p);await mouse('mouseUp',p);};
    await click('start');await tap(.09,.65);
    await tap(.19,.51);await tap(.5,.51);await tap(.81,.51);
    assert.deepEqual((await config()).actions.map(s=>s.type),['click','click','click']);
    const untouched=await config();
    const pathData=()=>js("document.querySelector('#path path').getAttribute('d')");
    const activePath=()=>js("document.getElementById('activePath').getAttribute('d')");
    const beforeMove=await pathData();
    // Hidden windows can coalesce pointer moves. Verify the redraw before
    // releasing the mouse, independently of when Chromium delivers the move.
    async function expectLiveChange(read,previous) {
        for(let i=0;i<40;i++){
            if(await read()!==previous)return;
            await delay(25);
        }
        assert.fail('Path did not redraw during the drag. '+errors.join('; '));
    }
    await mouse('mouseDown',await at(.5,.51));await mouse('mouseMove',await at(.47,.5));
    assert.deepEqual(await lens(),{hidden:false,cursor:'none',pins:'visible',cross:true,inside:true});
    await expectLiveChange(pathData,beforeMove);
    assert.ok(await js("document.getElementById('path').getBoundingClientRect().width>0&&getComputedStyle(document.getElementById('path')).visibility==='visible'"));
    if(process.env.PRECISION_SCREENSHOT){
        win.webContents.invalidate();await delay(400);
        fs.writeFileSync(process.env.PRECISION_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    await mouse('mouseMove',await at(.999,.001));assert.ok((await lens()).inside);
    await js("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await mouse('mouseUp',await at(.999,.001));
    assert.deepEqual(await config(),untouched);
    assert.equal((await lens()).hidden,true);
    await click('precision');assert.ok(await js("document.getElementById('precisionZoom').disabled"));
    await mouse('mouseDown',await at(.5,.51));assert.ok((await lens()).hidden);
    await mouse('mouseUp',await at(.5,.51));await click('precision');
    await mouse('mouseDown',await at(.5,.51));await mouse('mouseMove',await at(.49,.49));await mouse('mouseUp',await at(.49,.49));
    assert.equal((await lens()).pins,'visible');assert.notEqual((await lens()).cursor,'none');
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
    const dragControl=async(selector,dx,dy,during)=>{
        const p=await js(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
        const end={x:p.x+dx,y:p.y+dy};
        await mouse('mouseDown',p);await mouse('mouseMove',end);
        if(during)await during();
        await mouse('mouseUp',end);
    };
    const beforePath=await config();
    // Zoom operates on the editable slide, including all SVG and DOM controls.
    const zoomTo=factor=>js(`document.querySelector('[data-view-zoom="${factor}"]').click()`);
    const bounds=selector=>js(`document.querySelector('${selector}').getBoundingClientRect().toJSON()`);
    const fitted=await bounds('#surface');
    const pixelWidth=await js("document.getElementById('cvs').width");
    const anchor=await at(.58,.36);
    const wheel=dy=>js(`document.getElementById('cvs').dispatchEvent(new WheelEvent('wheel',{
        clientX:${anchor.x},clientY:${anchor.y},deltaY:${dy},bubbles:true,cancelable:true}))`);
    assert.equal(await wheel(-100),false);
    assert.ok((await bounds('#surface')).width>fitted.width);
    assert.deepEqual(await at(.58,.36),anchor);
    await wheel(100);
    for(const factor of [2,4,8]){
        await zoomTo(factor);
        assert.ok(Math.abs((await bounds('#surface')).width-fitted.width*factor)<.15);
        assert.equal((await bounds('#clickMarker')).width,28);
        assert.equal(await js("document.getElementById('cvs').width"),pixelWidth);
    }
    const enlarged=await bounds('#surface');
    const active=await bounds('#pins button.active');
    const grab={x:Math.round(active.x+14),y:Math.round(active.y+14)};
    const shifted={x:grab.x+83,y:grab.y+31};
    await js("document.getElementById('stage').focus({preventScroll:true})");
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Space'});
    await mouse('mouseDown',grab);
    assert.ok(await js("document.getElementById('stage').classList.contains('panning')"));
    await mouse('mouseMove',shifted);
    await expectLiveChange(async()=>(await bounds('#surface')).x,enlarged.x);
    await mouse('mouseUp',shifted);
    win.webContents.sendInputEvent({type:'keyUp',keyCode:'Space'});
    await delay(60);
    assert.ok(await js("document.getElementById('runBtn').textContent.includes('Play')"),'pan must not start playback');
    const panned=await bounds('#surface');
    assert.ok(Math.abs(panned.x-enlarged.x-83)<.1&&Math.abs(panned.y-enlarged.y-31)<.1);
    assert.deepEqual(await config(),beforePath);
    await dragControl('#pins button.active',48,-24);
    const movedPoint=(await config()).actions[2],basePoint=beforePath.actions[2];
    assert.ok(Math.abs((movedPoint.x-basePoint.x)*panned.width-48)<.25,JSON.stringify([active,grab,movedPoint,basePoint,panned]));
    assert.ok(Math.abs((movedPoint.y-basePoint.y)*panned.height+24)<.25);
    await click('undo');assert.deepEqual(await config(),beforePath);
    await click('editPath');
    const bend=await bounds('#pins .bend'),stage=await bounds('#stage');
    assert.ok(bend.left>=stage.left&&bend.right<=stage.right);
    await dragControl('#pins .bend',15,-62);
    const curve=(await config()).actions[2].curve;
    const viewAfter=await bounds('#surface');
    assert.ok(Math.abs(curve.y*viewAfter.height+viewAfter.top-(bend.y+bend.height/2-62))<.25);
    await zoomTo(1);
    assert.deepEqual(await bounds('#surface'),fitted);
    assert.deepEqual((await config()).actions[2].curve,curve);
    await click('undo');assert.deepEqual(await config(),beforePath);
    await click('editPath');
    assert.ok(await js("document.getElementById('editPath').getAttribute('aria-pressed')==='true'"));
    await tap(.4,.9); // Empty space cannot accidentally add a new action.
    await tap(.19,.51);
    assert.equal(await js("document.querySelector('#pins .bend').dataset.index"),'0');
    await tap(.81,.51);
    assert.deepEqual(await config(),beforePath);
    const highlight=await activePath();
    assert.ok(highlight);
    await dragControl('#pins .bend',0,-85,async()=>{
        await expectLiveChange(activePath,highlight);
        assert.ok(await js(`(async()=>{
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            const lens=document.querySelector('.precision-magnifier').getBoundingClientRect();
            const path=document.querySelector('#path path').getBoundingClientRect();
            return lens.left>path.right||lens.right<path.left||lens.top>path.bottom||lens.bottom<path.top;
        })()`),'magnifier must leave room for this path');
        assert.equal((await lens()).pins,'visible');
        assert.equal((await lens()).hidden,false);
        if(process.env.PATH_EDIT_SCREENSHOT){
            win.webContents.invalidate();await delay(350);
            fs.writeFileSync(process.env.PATH_EDIT_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
        }
    });
    assert.ok((await config()).actions[2].curve.y<.4);
    const bent=await config();
    if(process.env.CANVAS_ZOOM_SCREENSHOT){
        await zoomTo(2);win.webContents.invalidate();await delay(350);
        await win.webContents.capturePage();await delay(250);
        fs.writeFileSync(process.env.CANVAS_ZOOM_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
        await zoomTo(1);
    }
    await click('undo');assert.deepEqual(await config(),beforePath);
    await click('redo');assert.deepEqual(await config(),bent);
    await click('edit');assert.equal(await activePath(),'');
    const dots=()=>js("[...document.querySelectorAll('#track button')].map(b=>parseFloat(b.style.left))");
    const before=await dots();
    await dragControl('#track button:nth-of-type(2)',24,0);
    const after=await dots();
    assert.ok(after[1]>before[1]+1 && Math.abs(after[0]-before[0])<.001 && Math.abs(after[2]-before[2])<.001,
        'drag changes only one action time '+JSON.stringify([before,after]));
    const dragged=(await config()).actions[1].clickAt;
    assert.ok(Math.abs(after[1]*.08-dragged)<.0001);
    assert.equal(await js("Number(document.getElementById('clickAt').value)"),dragged);
    await click('duplicate');
    const duplicate=(await config()).actions;
    assert.equal(duplicate.length,4);assert.equal(duplicate[1].type,duplicate[2].type);
    await click('undo');await click('end');
    const manual=await config();
    const wav=require('./cursor-speech.cjs')().toString('base64');
    await js("window.PlannerAudioTracks=[{key:0,url:'data:audio/wav;base64,"+wav+"'}];void 0");
    await js('MakerAPI.loadEditConfig('+JSON.stringify(manual)+')');
    const speechState=()=>js(`(()=>{
        const el=id=>document.getElementById(id),a=el('speech');
        return {enabled:el('withSpeech').checked,paused:a.paused,position:a.currentTime,rate:a.playbackRate,
            preview:+el('scrub').value,wave:!el('speechWave').hidden,duration:a.duration,error:el('speechStatus').textContent};
    })()`);
    async function expectSpeech(predicate){
        for(let i=0;i<100;i++){
            const s=await speechState();
            if(predicate(s))return s;
            await delay(30);
        }
        assert.fail('Unexpected narration state '+JSON.stringify(await speechState()));
    }
    await expectSpeech(s=>s.wave&&s.duration===6&&s.enabled);
    assert.ok(await js(`(()=>{
        const c=document.getElementById('speechWave'),ctx=c.getContext('2d');
        const pixels=ctx.getImageData(0,0,c.width,c.height).data;
        return pixels.some((v,i)=>i%4===0&&v===103)&&pixels.at(-1)===0;
    })()`),'waveform has peaks and leaves the remaining two seconds empty');
    assert.deepEqual(await config(),manual);
    await click('end');
    if(process.env.CURSOR_SCREENSHOT){
        await js("document.querySelector('#order button').click()");
        await input('clickAt',3.25);
        win.webContents.invalidate();await delay(410);await win.webContents.capturePage();await delay(220);
        fs.writeFileSync(process.env.CURSOR_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
        if(process.env.CURSOR_SCROLLED_SCREENSHOT){
            await js(`document.getElementById('advanced').open=true;
                document.getElementById('sequence').scrollIntoView({block:'start'});`);
            win.webContents.invalidate();await delay(250);
            fs.writeFileSync(process.env.CURSOR_SCROLLED_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
            await click('backToTiming');
            await js("document.getElementById('advanced').open=false");
        }
        await js('MakerAPI.loadEditConfig('+JSON.stringify(manual)+')');
        await click('end');
    }
    await js(`window.tones=[];window.AudioContext=class{
        state='running';currentTime=0;close(){return Promise.resolve()}
        createOscillator(){return {frequency:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},start(){tones.push(this.type)},stop(){}}}
        createGain(){return {connect(){},gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}}}}
    };void 0`);
    await input('previewSpeed',.5);await click('restart');
    await expectSpeech(s=>!s.paused&&s.position>.1&&s.rate===.5&&Math.abs(s.position-s.preview)<.08);
    await input('previewSpeed',.75);
    await expectSpeech(s=>s.rate===.75&&Math.abs(s.position-s.preview)<.08);
    await click('runBtn');
    const pausedSpeech=await speechState();
    await js("document.querySelector('#order button').click()");
    assert.equal((await speechState()).preview,pausedSpeech.preview,'choosing the next action keeps the paused word');
    assert.equal(await js("document.getElementById('stepLabel').textContent"),'Action 1');
    await js("document.getElementById('order').lastChild.click()");
    assert.ok(pausedSpeech.paused&&Math.abs(pausedSpeech.position-pausedSpeech.preview)<.02);
    await delay(90);assert.equal((await speechState()).position,pausedSpeech.position);
    await input('scrub',2.5);assert.equal((await speechState()).position,2.5);
    await click('runBtn');await expectSpeech(s=>s.position>2.56);
    await click('withSpeech');await expectSpeech(s=>s.paused&&!s.enabled&&s.preview>s.position+.04);
    await click('withSpeech');await expectSpeech(s=>s.enabled&&!s.paused&&Math.abs(s.position-s.preview)<.08);
    await click('runBtn');await input('previewSpeed',1);
    await input('scrub',5.9);await click('runBtn');
    await expectSpeech(s=>s.paused&&s.preview>6.08&&s.position===6);
    await click('runBtn');
    const wavePoint=await js(`(()=>{const r=document.getElementById('speechWave').getBoundingClientRect();
        return {x:Math.round(r.left+r.width*.7),y:Math.round(r.top+10)};})()`);
    await mouse('mouseDown',wavePoint);await mouse('mouseUp',wavePoint);
    const cue=await speechState();
    assert.ok(Math.abs(cue.position-5.6)<.02&&Math.abs(cue.position-cue.preview)<.001,JSON.stringify({cue,wavePoint,errors,boxes:await js("['track','speechWave','timelineView'].map(id=>document.getElementById(id).getBoundingClientRect().toJSON())")}));
    await click('markTime');
    assert.ok(Math.abs((await config()).actions[2].clickAt-cue.preview)<.001);
    await click('undo');assert.deepEqual(await config(),manual);
    // Selected-action review, exact nudges and style editing.
    const practice={startDelay:0,duration:8,actions:[
        {type:'click',x:.3,y:.45,clickAt:3},{type:'double',x:.5,y:.55},{type:'right',x:.7,y:.45}
    ]};
    const resetPractice=()=>js('MakerAPI.loadEditConfig('+JSON.stringify(practice)+')');
    await resetPractice();
    await click('plusTime');assert.equal((await config()).actions[0].clickAt,3.1);
    await click('minusTime');assert.equal((await config()).actions[0].clickAt,3);
    await input('arriveEarly',.3);await input('actionEffect','flash');await input('actionSize',144);
    await input('actionColor','#cc3399');
    const styled=await config();
    assert.deepEqual(styled.actions[0],{...practice.actions[0],arriveEarly:.3,highlightColor:'#cc3399',highlightSize:144,clickEffect:'flash'});
    assert.deepEqual(styled.actions[1].highlightSize,undefined);
    await js('MakerAPI.loadEditConfig('+JSON.stringify(styled)+')');
    assert.deepEqual(await config(),styled);
    await click('styleDefaults');assert.deepEqual((await config()).actions[0],{...practice.actions[0],arriveEarly:.3});
    await click('undo');assert.deepEqual(await config(),styled);
    await click('previewAction');
    await expectSpeech(s=>!s.paused&&s.preview>=1&&s.preview<1.8&&Math.abs(s.position-s.preview)<.1);
    await delay(950);
    await expectSpeech(s=>s.paused&&s.position===4&&s.preview===4);
    assert.deepEqual(await config(),styled);
    // The magnified waveform, marker drag and playhead use one time scale.
    await input('timelineZoom',4);
    const zoomInfo=await js(`(()=>{
        const r=id=>document.getElementById(id).getBoundingClientRect();
        const wave=r('speechWave'),track=r('track'),view=r('timelineView');
        return [wave.width,track.width,view.width,track.left,wave.top,view.left+view.width*.32];
    })()`);
    assert.ok(zoomInfo[0]===zoomInfo[1]&&zoomInfo[0]>3.9*zoomInfo[2]&&zoomInfo[3]<0,JSON.stringify(zoomInfo));
    const pointInWave={x:Math.round(zoomInfo[5]),y:Math.round(zoomInfo[4]+8)};
    await mouse('mouseDown',pointInWave);await mouse('mouseUp',pointInWave);
    assert.ok(Math.abs((await speechState()).preview-(pointInWave.x-zoomInfo[3])*8/zoomInfo[1])<.005);
    await input('timelineZoom',1);
    await input('scrub',3);await input('timelineZoom',4);
    await dragControl('#track button:nth-of-type(1)',42,0);
    assert.ok(Math.abs((await config()).actions[0].clickAt-3-42*8/zoomInfo[1])<.003);
    await input('timelineZoom',1);await resetPractice();
    // Timing helpers never get serialized. Only accepted marks are changes.
    const tapKey=async keyCode=>{
        win.webContents.sendInputEvent({type:'keyDown',keyCode});
        win.webContents.sendInputEvent({type:'keyUp',keyCode});
        await delay(75);
    };
    await js("document.getElementById('stage').focus({preventScroll:true})");
    await click('snapSpeech');await input('scrub',.32);
    assert.ok(await js("document.getElementById('snapAdvice').textContent.includes('Speech starts')"));
    await tapKey('M');
    assert.ok(Math.abs((await config()).actions[0].clickAt-.35)<.04);
    await click('snapSpeech');await resetPractice();
    await click('autoNext');
    await tapKey('Space');await expectSpeech(s=>!s.paused&&s.preview>.12);
    await tapKey('M');
    const firstMark=await config();
    assert.ok(firstMark.actions[0].clickAt<1.5);
    assert.equal(await js("document.getElementById('stepLabel').textContent"),'Action 2');
    await expectSpeech(s=>!s.paused&&s.position>firstMark.actions[0].clickAt+.25);
    await tapKey('M');
    const secondMark=await config();
    assert.equal(secondMark.actions[0].clickAt,firstMark.actions[0].clickAt);
    assert.ok(secondMark.actions[1].clickAt>firstMark.actions[0].clickAt+.2);
    await expectSpeech(s=>!s.paused&&s.position>secondMark.actions[1].clickAt+.35);
    await tapKey('M');
    assert.ok((await speechState()).paused,'stop after last mark');
    assert.ok((await config()).actions[2].clickAt>secondMark.actions[1].clickAt+.3);
    await click('undo');assert.deepEqual(await config(),secondMark);
    await click('autoNext');
    await tapKey('Space');await expectSpeech(s=>!s.paused&&s.position>.05);
    await tapKey('Space');await expectSpeech(s=>s.paused);
    await js("document.getElementById('clickAt').focus()");
    await tapKey('M');assert.deepEqual(await config(),secondMark);
    await js("window.PlannerAudioTracks=[{key:0,url:'data:audio/wav;base64,AAAA'}];MakerAPI.loadEditConfig("+JSON.stringify(manual)+")");
    await expectSpeech(s=>!s.enabled&&s.error.includes('unavailable'));
    await click('restart');await expectSpeech(s=>s.preview>.05);await click('runBtn');
    assert.deepEqual(await config(),manual,'invalid speech falls back to silent preview');
    await js("window.PlannerAudioTracks=[{key:0,url:'https://nonlocal.invalid/voice.wav'}];MakerAPI.loadEditConfig("+JSON.stringify(manual)+")");
    assert.ok(await js("document.getElementById('withSpeech').disabled"));
    await js("window.PlannerAudioTracks=[];MakerAPI.loadEditConfig("+JSON.stringify(manual)+")");
    assert.ok(await js("document.getElementById('withSpeech').disabled&&!document.getElementById('speech').hasAttribute('src')"));
    await click('end');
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
    await js("window.tones.length=0");
    await input('sound','touch');await click('restart');for(let i=0;i<100 && !await js('tones.length');i++)await delay(35);
    assert.ok(await js('tones.includes("sine")'),await js('JSON.stringify([tones,document.hidden,document.getElementById("clock").textContent,MakerAPI.getExportJSON().config])')+errors.join('; '));
    await input('sound','off');
    await js('MakerAPI.loadEditConfig('+JSON.stringify({...manual,actions:manual.actions.map((a,i)=>i===1?{...a,arriveEarly:.15,highlightColor:'#ee1177',highlightSize:140,clickEffect:'flash'}:a),sound:'off',spotlight:true,lens:true,trail:true})+')');
    const cfg=await config();
    const handTime=cfg.pauseBefore+cfg.actions[0].travel-.05;
    const times=[.12,1,1.8,handTime,cfg.actions[1].clickAt,cfg.actions[1].clickAt+.08,5.8,7.65,7.92,cfg.duration];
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
    // Same-origin generated artwork lets us check actual pixels without
    // reading protected desktop project canvases.
    const pixels=await js(`(async()=>{
        const src=(await (${sample.toString()})()).data;
        window.PlannerPreviewScene={target:-1,background:{src},foregroundLayers:[
            {src,effect:{engine:'transform',config:{width:20,height:20,x:25,y:25}}},
            {src,effect:{engine:'appear',config:{delay:1,duration:.3,size:30}}},
            {src,effect:{engine:'zoom',config:{startDelay:1,duration:1,startOpacity:0,endOpacity:1}}},
            {src,effect:{engine:'unregistered',config:{}}}
        ]};
        MakerAPI.loadEditConfig({imgSrc:src,duration:4,startDelay:0,alwaysOnTop:true,actions:[{type:'click',x:.6,y:.3,travel:.1,hold:3.9}]});
        const layers=()=>document.querySelectorAll('[data-preview-layer] canvas');
        for(let i=0;i<120&&layers().length<3;i++)await new Promise(r=>setTimeout(r,25));
        const alpha=(c,f)=>c.getContext('2d').getImageData(c.width*f,c.height*f,1,1).data[3];
        const scrub=document.getElementById('scrub');
        function at(t) {scrub.value=t;scrub.dispatchEvent(new Event('input'));return [alpha(layers()[1],.5),alpha(layers()[2],.5)];}
        return [alpha(layers()[0],.25),alpha(layers()[0],.5),alpha(layers()[1],.5),at(.4),at(2),at(.85),at(2)];
    })()`);
    assert.deepEqual(pixels,[255,0,255,[0,0],[255,255],[0,0],[255,255]]);
    // Check magnification and centering on a narrow stripe in the top layer,
    // grabbing the handle off-center. Keep text separate from the sampled media.
    await js(`(async()=>{
        const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=500;
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='red';ctx.fillRect(0,0,1000,500);const src=canvas.toDataURL();
        ctx.fillStyle='blue';ctx.fillRect(0,0,1000,500);ctx.fillStyle='#00ff00';ctx.fillRect(495,0,10,500);
        window.img1Data=src;
        window.PlannerPreviewScene={target:-1,background:{src},foregroundLayers:[
            {src:canvas.toDataURL()},{kind:'text',text:'Ready',layout:{x:10,y:10,width:40}}]};
        MakerAPI.loadEditConfig({imgSrc:src,duration:4,startPosition:{x:.5,y:.5},actions:[{type:'click',x:.5,y:.5}]});
        await Promise.all([...document.querySelectorAll('[data-preview-layer] img')].map(i=>i.decode()));
    })()`);
    await delay(120);
    const prior=await config();
    await zoomTo(4);
    const artwork=await bounds('#surface');
    assert.deepEqual(await bounds('[data-preview-layer="0"]'),artwork);
    const textBox=await bounds('.movement-foreground-text');
    assert.ok(Math.abs(textBox.left-artwork.left-.1*artwork.width)<.1);
    await zoomTo(1);
    const center=await at(.5,.5);center.x+=7;
    for(const factor of [2,4,8]){
        await input('precisionZoom',String(factor));
        await mouse('mouseDown',center);
        const sample=await js(`(()=>{
            const panel=document.querySelector('.precision-magnifier');
            const c=panel.querySelector('canvas'),g=c.getContext('2d');
            const row=g.getImageData(0,c.height/2,c.width,1).data;
            const green=[];
            for(let x=0;x<c.width;x++)if(row[4*x+1]>128)green.push(x);
            return [green.length,(green[0]+green.at(-1)+1)/2-c.width/2,
                document.getElementById('surface').getBoundingClientRect().width*.01,
                panel.querySelector('.movement-foreground-text')?.textContent];
        })()`);
        assert.ok(Math.abs(sample[0]-sample[2]*factor)<2,JSON.stringify(sample));
        assert.ok(Math.abs(sample[1])<=1,'crosshair must stay over the click center');
        assert.equal(sample[3],'Ready');
        await mouse('mouseUp',center);
        assert.equal((await lens()).hidden,true);
        assert.deepEqual(await config(),prior);
    }
    // Coincident points have no space for the normal midpoint handle.
    await click('editPath');
    await dragControl('#pins .bend',0,-50);
    assert.ok((await config()).actions[0].curve.y<.5);
    await click('undo');assert.deepEqual(await config(),prior);
    // The top panel follows the engine clock, including start delay, visible
    // pauses, both double-clicks and any scaling applied to manual times.
    win.setContentSize(960,510);
    await delay(160);
    await js(`MakerAPI.loadEditConfig({duration:8,startDelay:2,pauseBefore:1,actions:[
        {type:'double',x:.25,y:.4,travel:1,hold:1,gap:.2},{type:'click',x:.75,y:.6}
    ]})`);
    const initialTiming=await config();
    const timing=()=>js(`(()=>{
        const el=id=>document.getElementById(id);
        return [el('stepLabel').textContent,el('eventTime').textContent,
            el('order').firstChild.textContent,Number(el('scrub').value),el('total').textContent];
    })()`);
    assert.equal((await timing())[1],'Clicks at 4 & 4.2 s');
    // A single scroll panel gives the lower settings the entire sidebar.
    // Preview geometry and the current cue stay unchanged on the round trip.
    const scrollState=()=>js(`(()=>{
        const el=id=>document.getElementById(id),rect=id=>el(id).getBoundingClientRect();
        return {offset:el('sidebar').scrollTop,timingTop:rect('timing').top,timingBottom:rect('timing').bottom,
            nested:['timing','settings'].some(id=>el(id).scrollHeight>el(id).clientHeight+1),
            back:!el('backToTiming').hidden&&rect('backToTiming').top>=0&&rect('backToTiming').bottom<50,
            hidden:el('backToTiming').hidden,buttonY:rect('backToTiming').top,
            lastVisible:rect('downloadBtn').top>0&&rect('downloadBtn').bottom<=innerHeight,
            focused:document.activeElement.id,preview:['stage','track','runBtn'].map(id=>[rect(id).top,rect(id).height])};
    })()`);
    // Hidden Electron windows may deliver scroll events on a later frame.
    async function afterScroll(backVisible){
        win.webContents.invalidate();
        for(let i=0;i<60;i++){
            const state=await scrollState();
            if(state.hidden===!backVisible)return state;
            await delay(25);
        }
        assert.fail('Scroll did not update the return button '+JSON.stringify(await scrollState()));
    }
    await js("document.getElementById('advanced').open=true;document.getElementById('sidebar').scrollTop=0");
    const atTop=await afterScroll(false);
    assert.ok(!atTop.back&&!atTop.nested&&atTop.timingTop>=0,JSON.stringify(atTop));
    await js("document.getElementById('sidebar').scrollTop=document.getElementById('sidebar').scrollHeight");
    const atBottom=await afterScroll(true);
    assert.ok(atBottom.offset>0&&atBottom.timingBottom<0&&atBottom.back&&atBottom.lastVisible,JSON.stringify(atBottom));
    assert.deepEqual(atBottom.preview,atTop.preview);
    await click('backToTiming');
    const returned=await afterScroll(false);
    assert.equal(returned.offset,0);
    assert.equal(returned.timingTop,atTop.timingTop);
    assert.equal(returned.focused,'timing');
    assert.equal(returned.back,false);
    assert.deepEqual(returned.preview,atTop.preview);
    assert.deepEqual(await config(),initialTiming);
    await js(`(()=>{
        const el=document.getElementById('travel');
        el.focus();
        for(const value of ['','2','2.5']){el.value=value;el.dispatchEvent(new Event('input'));}
    })()`);
    assert.deepEqual(await timing(),['Action 1','Clicks at 5.5 & 5.7 s','1 · 5.5 s',5.5,'Ends at 10 s']);
    assert.equal((await dots())[0],55);
    await js("document.getElementById('travel').dispatchEvent(new Event('change'))");
    await click('undo');assert.deepEqual(await config(),initialTiming);
    await click('redo');assert.equal((await config()).actions[0].travel,2.5);
    await click('auto');
    assert.equal((await config()).actions[0].travel,undefined);
    assert.equal((await config()).actions[0].hold,undefined);
    await js("document.querySelectorAll('#track button')[1].click()");
    assert.equal((await timing())[0],'Action 2');
    await js("document.querySelector('#order button').click()");
    assert.equal((await timing())[0],'Action 1');
    await input('travel',12);
    assert.match(await js("document.getElementById('timingHelp').textContent"),/Fitted to duration/);
    assert.ok((await timing())[3]<10);
    // Pins use slide seconds. Invalid intermediate keystrokes and conflicting
    // edits must not change a neighboring pin or the undo stack.
    await js(`MakerAPI.loadEditConfig({duration:13,startDelay:1,pauseBefore:.75,actions:[
        {type:'click',x:.25,y:.4,hold:.5},{type:'double',x:.5,y:.3,gap:.2},{type:'right',x:.75,y:.6}
    ]})`);
    const chooseTime=i=>js("document.getElementById('order').children["+i+"].click()");
    const field=id=>js("document.getElementById('"+id+"').value");
    const pinnedTimes=async()=>(await config()).actions.map(a=>a.clickAt);
    await input('clickAt',3);
    assert.equal(await field('travel'),'1.25');
    await chooseTime(2);await input('clickAt',12);
    const twoPins=await config();
    await chooseTime(1);
    await js(`(()=>{
        const el=document.getElementById('clickAt');
        for(const v of ['','7','7.5']){el.value=v;el.dispatchEvent(new Event('input'));}
    })()`);
    assert.equal((await timing())[1],'Clicks at 7.5 & 7.7 s');
    assert.equal((await timing())[3],7.5);
    assert.equal(await field('travel'),'4');
    assert.ok(await js("document.getElementById('travel').readOnly"));
    assert.ok(Math.abs((await dots())[1]-750/14)<.001);
    await js("document.getElementById('clickAt').dispatchEvent(new Event('change'))");
    const schedule=await config();
    assert.deepEqual(await pinnedTimes(),[3,7.5,12]);
    for(const value of [3.2,11.95,-1,17]){
        await input('clickAt',value);
        assert.equal(await field('clickAt'),'7.5');
        assert.equal(await js("document.getElementById('timeWarning').hidden"),false);
        assert.deepEqual(await config(),schedule);
    }
    await click('undo');assert.deepEqual(await config(),twoPins);
    await click('redo');assert.deepEqual(await config(),schedule);
    await js('MakerAPI.loadEditConfig('+JSON.stringify(schedule)+')');
    assert.deepEqual(await config(),schedule);
    await input('duration',8);assert.deepEqual(await config(),schedule);
    await input('duration',15);assert.deepEqual(await pinnedTimes(),[3,7.5,12]);
    await input('startDelay',2);assert.equal(await field('travel'),'0.25');
    await chooseTime(1);await input('clickAt',8.25);
    assert.deepEqual(await pinnedTimes(),[3,8.25,12]);
    assert.equal(await field('travel'),'4.75');
    await click('lockTime');assert.deepEqual(await pinnedTimes(),[3,undefined,12]);
    await click('lockTime');assert.equal(typeof (await pinnedTimes())[1],'number');
    await click('auto');assert.deepEqual(await pinnedTimes(),[3,undefined,12]);
    assert.equal(await js("document.getElementById('travel').readOnly"),false);
    await click('reverse');assert.deepEqual(await pinnedTimes(),[3,undefined,12]);
    await click('duplicate');assert.deepEqual(await pinnedTimes(),[3,undefined,12,undefined]);
    await js(`MakerAPI.loadEditConfig({startDelay:0,duration:5,actions:[
        {type:'click',x:.25,y:.5,clickAt:2},{type:'click',x:.75,y:.5,clickAt:2.15}
    ]})`);
    await input('actionType','double');
    assert.equal((await config()).actions[0].type,'click','a double-click would run into the next pin');
    assert.equal(await js("document.getElementById('timeWarning').hidden"),false);
    await js("document.querySelector('#track button').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft'}))");
    assert.deepEqual(await pinnedTimes(),[1.9,2.15]);
    assert.equal(await field('clickAt'),'1.9');
    await input('clickAt','');
    assert.deepEqual(await pinnedTimes(),[undefined,2.15]);
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('CURSOR_OFFLINE_OK');
    win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
