const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {app, BrowserWindow} = require('electron');
const root = path.resolve(__dirname, '../..');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'movement-frame-editor-'));
app.setPath('userData', temp);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');

const files = new Set(['effects/frame-animation-maker.html','effects/frame-animation-engine.js','effects/effect-media.js','studio/maker/speech-preview.js',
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
    const source=config();
    const choose=(i,modifiers={})=>$('framesList').children[i].dispatchEvent(new MouseEvent('click',{bubbles:true,...modifiers}));
    const ctrl={ctrlKey:true},shift={shiftKey:true};
    const selection=()=>Array.from($('framesList').children,(item,i)=>item.classList.contains('chosen')?i:null)
        .filter(i=>i!==null).join(',');
    const verifyOrder=(indices,selected,action)=>{
        const state=config();
        check(state.frames.length===indices.length&&selection()===selected,action+' selection');
        for (const [j,i] of indices.entries()){
            check(state.frames[j]===source.frames[i]&&window.frameDataUrls[j]===urls[frames.indexOf(source.frames[i])],action+' image '+i);
            check(JSON.stringify(state.frameEdits[j])===JSON.stringify(source.frameEdits[i]),action+' pose '+i);
        }
        const seconds=indices.reduce((sum,i)=>sum+source.frameEdits[i].duration,0);
        check((!indices.length||Math.abs(state.sequenceDuration-seconds)<1e-6)&&state.travelDuration===source.travelDuration,action+' timing');
    };
    const dragFrames=(from,target,after=false,cancel=false)=>{
        const strip=$('framesList'),start=strip.children[from],end=strip.children[target];
        const r=end.getBoundingClientRect(), dataTransfer=new DataTransfer();
        const drag=(el,type)=>el.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer,
            clientX:r.left+r.width*(after ? .8 : .2),clientY:r.top+12}));
        drag(start,'dragstart');drag(end,'dragover');
        check(strip.querySelectorAll('.drop-before,.drop-after').length===1,'one insertion marker');
        if(!cancel)drag(end,'drop');
        drag(start,'dragend');
        check(!strip.querySelector('.drop-before,.drop-after'),'insertion marker cleared');
    };
    const initial=[0,1,2,3,4];
    $('moreFrameActions').open=true;
    const nearly=(a,b)=>Math.abs(a-b)<.000002;
    const width=$('framesList').children[0].offsetWidth;
    change('thumbZoom','1.5');
    check($('framesList').children[0].offsetWidth===width*1.5,'resize thumbnails');
    change('thumbZoom','1');
    choose(1);choose(3,ctrl);click('reverseFrames');
    verifyOrder([0,3,2,1,4],'1,3','reverse in place');click('undo');
    click('copyFrames');choose(0);click('pasteBefore');
    verifyOrder([1,3,...initial],'0,1','paste before');click('undo');
    choose(4);click('pasteAfter');verifyOrder([...initial,1,3],'5,6','paste after');click('undo');
    click('selectAllFrames');click('deleteSelected');click('pasteAfter');
    verifyOrder([1,3],'0,1','paste into empty strip');click('undo');click('undo');
    choose(0);choose(3,shift);click('pingFrames');
    verifyOrder([0,1,2,3,2,1,4],'4,5','ping-pong without doubled endpoints');click('undo');
    choose(1);choose(2,shift);
    change('holdEach','.4');click('applyHold');
    check(config().frameEdits.every((e,i)=>nearly(e.duration,(i===1||i===2) ? .4 : .2)),'hold each');
    click('undo');change('fitTime','2');click('applyFit');
    check(nearly(config().sequenceDuration,2.6)&&nearly(config().frameEdits[1].duration,1.6)&&nearly(config().frameEdits[2].duration,.4),'proportional fit');
    click('undo');change('groupScale','120');change('shiftX','5');change('shiftY','-4');click('applyGroupPose');
    for (const [i,edit] of config().frameEdits.entries()){
        const old=source.frameEdits[i], apply=i===1||i===2;
        check(nearly(edit.scale,old.scale*(apply?1.2:1))&&nearly(edit.offsetX,old.offsetX+(apply ? .05 : 0))&&
            nearly(edit.offsetY,old.offsetY-(apply ? .04 : 0)),'relative group transform');
    }
    click('undo');change('startAt','1.42');click('setStart');
    check(nearly(config().frameEdits[0].duration,1.42)&&config().frameEdits[1].cutIn&&nearly(config().frameEdits[2].duration,.2),'precise group start');
    click('undo');choose(0);change('startAt','.65');click('setStart');
    check(config().startDelay===.65,'first frame uses start delay');
    click('undo');choose(3);change('startAt','.12');click('setStart');
    check(nearly(config().frameEdits.slice(0,3).reduce((sum,e)=>sum+e.duration,0),.12),'shorten prefix');
    click('undo');choose(2);
    for(let i=0;i<120 && ($('speechWave').hidden||!$('speechAudio').readyState);i++) await new Promise(r=>setTimeout(r,20));
    check(!$('speechBar').hidden&&!$('speechWave').hidden&&$('speechEnabled').checked,'local narration waveform');
    change('speechPosition','1.35','input');click('useCue');
    check(nearly(config().frameEdits[1].duration,1.15)&&config().frameEdits[2].cutIn,'place at speech playhead '+JSON.stringify([$('speechPosition').value,$('actionNote').textContent,config().frameEdits]));
    click('undo');click('cuePlay');
    for(let i=0;i<100 && $('speechPosition').valueAsNumber<1.4;i++) await new Promise(r=>setTimeout(r,20));
    check(!$('speechAudio').paused&&$('speechPosition').valueAsNumber>=1.4&&
        Math.abs($('speechPosition').valueAsNumber-$('speechAudio').currentTime)<.15,'listen follows audio time');
    click('cuePlay');check($('speechAudio').paused,'pause speech');
    const checkCue=(seconds,label)=>{
        check($('speechAudio').paused && Math.abs($('speechAudio').currentTime-seconds)<.01 &&
            Math.abs($('speechPosition').valueAsNumber-seconds)<.001,label);
    };
    const listenFrom=async seconds=>{
        click('cuePlay');
        for(let i=0;i<100 && $('speechAudio').currentTime<=seconds+.02;i++) await new Promise(r=>setTimeout(r,15));
        check(!$('speechAudio').paused && $('speechAudio').currentTime>seconds &&
            $('speechAudio').currentTime<seconds+.5,'Listen starts at '+seconds);
    };
    click('pickStartBtn');checkCue(0,'Start rewinds paused speech');
    await listenFrom(0);
    change('scrub','250','input');checkCue(2.125,'scrubbing stops and seeks active speech');
    await listenFrom(2.125);
    click('pickStartBtn');checkCue(0,'Start rewinds playing speech');
    click('half');checkCue(4.25,'Halfway moves the speech playhead');
    click('timelineBtn');$('track').children[2].querySelector('button').click();
    checkCue(1,'frame timeline uses the preceding holds');
    await listenFrom(1);click('cuePlay');
    change('speechPosition','2.5','input');checkCue(2.5,'waveform seeks paused audio');
    change('scrub','0','input');checkCue(0,'scrubbing to zero rewinds');
    click('timelineBtn');click('pickStartBtn');
    verifyOrder(initial,'','all group edits undone');
    $('moreFrameActions').open=false;
    choose(1);choose(3,shift);
    check($('deleteSelected').textContent.includes('3'),'delete button identifies the selection');
    click('moveEarlier');verifyOrder([1,2,3,0,4],'0,1,2','move earlier');
    check($('moveEarlier').disabled&&$('moveToStart').disabled,'beginning limit');
    click('moveLater');verifyOrder(initial,'1,2,3','move later');
    click('moveToEnd');verifyOrder([0,4,1,2,3],'2,3,4','move to end');
    check($('moveLater').disabled&&$('moveToEnd').disabled,'end limit');
    click('moveToStart');verifyOrder([1,2,3,0,4],'0,1,2','move to beginning');
    click('undo');verifyOrder([0,4,1,2,3],'2,3,4','undo move');
    click('redo');verifyOrder([1,2,3,0,4],'0,1,2','redo move');
    click('undo');click('undo');verifyOrder(initial,'1,2,3','restore original');
    dragFrames(2,4,true,true);verifyOrder(initial,'1,2,3','cancel drag');
    dragFrames(2,4,true);verifyOrder([0,4,1,2,3],'2,3,4','drag right');
    dragFrames(3,0);verifyOrder([1,2,3,0,4],'0,1,2','drag left');
    dragFrames(1,2);click('undo');verifyOrder([0,4,1,2,3],'2,3,4','no undo step for unchanged drop');
    click('undo');
    choose(3);choose(1,ctrl);
    dragFrames(3,4);verifyOrder([0,2,1,3,4],'2,3','scattered drag');
    click('undo');verifyOrder(initial,'1,3','restore scattered selection');
    click('deleteSelected');verifyOrder([0,2,4],'','delete selected');
    click('undo');verifyOrder(initial,'1,3','undo delete');
    click('redo');verifyOrder([0,2,4],'','redo delete');
    click('undo');
    $('copyCount').dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true}));
    verifyOrder(initial,'1,3','typing in Copies');
    click('selectAllFrames');click('deleteSelected');
    check(config().frames.length===0&&$('posePanel').hidden,'delete entire strip');
    click('undo');verifyOrder(initial,'0,1,2,3,4','undo delete all');
    choose(3);choose(1,shift);
    check(selection()==='1,2,3','backwards shift selection');
    choose(2,shift);check(selection()==='2,3','shift uses the same anchor');
    choose(0,{metaKey:true});choose(2,ctrl);
    check(selection()==='0,3','individual frames toggle independently');
    choose(1,ctrl);
    check(selection()==='0,1,3'&&$('count').textContent.includes('3 selected'),'visible selection count');
    check($('duplicate').textContent==='Duplicate sequence'&&$('copyCount').max==='165','sequence copy controls');
    change('copyCount','166','input');click('duplicate');
    check($('duplicate').disabled&&config().frames.length===5,'no partial repeats past the limit');
    change('copyCount','2','input');
    check($('copyHint').textContent.includes('6 frames after frame 4'),'preview insertion and count');
    click('duplicate');
    const sequence=config(),indices=[0,1,2,3,0,1,3,0,1,3,4];
    check(sequence.frames.length===indices.length&&selection()==='7,8,9','select the last full repeat');
    check(sequence.sequenceDuration===4&&sequence.travelDuration===source.travelDuration,'repeat timing');
    for(const [i,src] of indices.entries()){
        check(sequence.frames[i]===source.frames[src],'filmstrip order '+i);
        check(window.frameDataUrls[i]===urls[frames.indexOf(source.frames[src])],'repeated image '+i);
        check(JSON.stringify(sequence.frameEdits[i])===JSON.stringify(source.frameEdits[src]),'pose and duration '+i);
    }
    click('undo');
    check(JSON.stringify(config())===JSON.stringify(source)&&selection()==='0,1,3','single undo restores selection and animation');
    click('redo');
    check(JSON.stringify(config())===JSON.stringify(sequence)&&selection()==='7,8,9','redo restores sequence');
    choose(7);change('scale','170','input');
    check(config().frameEdits[7].scale===1.7&&config().frameEdits[4].scale===source.frameEdits[0].scale,'repeats are independent');
    click('undo');click('undo');
    click('selectAllFrames');check(selection()==='0,1,2,3,4','select all');
    change('copyCount','38','input');
    $('copyCount').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
    check(config().frames.length===195&&config().frames.every((name,i)=>name===source.frames[i%5]),'38 full sequences');
    click('undo');
    check(selection()==='0,1,2,3,4','undo restores all selected frames');
    choose(1);check(!selection()&&$('duplicate').textContent==='Duplicate','plain click returns to single frame');
    for(const invalid of ['', '0', '-1', '1.5', '496']){
        change('copyCount',invalid,'input');
        check($('duplicate').disabled&&!$('copyHint').hidden,'invalid number of copies '+invalid);
        click('duplicate');check(config().frames.length===5,'invalid input makes no copies');
    }
    change('copyCount','38','input');click('duplicate');
    const batch=config();
    check(batch.frames.length===43&&batch.sequenceDuration===32,'38 extra frames with matching holds');
    check(batch.travelDuration===source.travelDuration&&!('copyCount' in batch),'copy count stays out of slide settings');
    check(batch.frames[0]===source.frames[0]&&batch.frames[40]===source.frames[2],'neighbors preserved');
    for(let i=2;i<=39;i++){
        check(batch.frames[i]===source.frames[1]&&window.frameDataUrls[i]===urls[0],'duplicate image '+i);
        check(JSON.stringify(batch.frameEdits[i])===JSON.stringify(source.frameEdits[1]),'copy pose and hold '+i);
    }
    check($('copyCount').value==='1'&&$('frameName').textContent.startsWith('40 / 43'),'last copy selected');
    click('undo');check(JSON.stringify(config())===JSON.stringify(source),'one undo removes entire batch');
    click('redo');check(JSON.stringify(config())===JSON.stringify(batch),'one redo restores entire batch');
    change('scale','177','input');
    check(config().frameEdits[39].scale===1.77&&config().frameEdits[38].scale===heights[0],'independent copies');
    click('undo');click('undo');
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
    choose(1);choose(3,shift);change('copyCount','3','input');click('duplicate');
    const repeated=config();
    window.MakerAPI.loadEditConfig({...repeated,preloadedFrames:window.frameDataUrls.slice()});
    check(JSON.stringify(config())===JSON.stringify(repeated)&&!selection(),'reopen repeated sequence without editor selection');
    c.width=c.height=120;
    g.fillStyle='#26de83';g.fillRect(0,0,120,120);g.fillStyle='#310a4f';g.fillRect(40,40,40,40);
    const solid=c.toDataURL();
    window.MakerAPI.loadEditConfig({...source,preloadedFrames:original,sequencePlayback:'reverse',startDelay:.45});
    choose(1);choose(3,shift);change('startAt','1.75');click('setStart');
    const cued=config();
    check(cued.frameEdits[3].cutIn&&nearly(cued.frameEdits[4].duration,1.3),'first selected entry in reverse playback');
    window.MakerAPI.loadEditConfig({...cued,preloadedFrames:original});
    choose(3);
    check(nearly($('startAt').valueAsNumber,1.75)&&config().frameEdits[3].cutIn,'cue survives reopening');
    $('track').children[3].querySelector('button').click();
    checkCue(1.75,'frame timeline honors reverse order and start delay');
    click('pickStartBtn');checkCue(0,'Start includes the silence before delayed animation');
    click('allowFade');check(!config().frameEdits[3].cutIn,'restore automatic fade');
    check(!('speechPosition' in config())&&!('thumbZoom' in config()),'preview settings stay local');
    // Travel half a stride per trip. Frame four begins at 3/4 of the stride.
    window.MakerAPI.loadEditConfig({frames:frames.slice(0,4),preloadedFrames:urls.slice(0,4),
        startX:.25,endX:.5,startSize:.25,endSize:.25,startY:.5,endY:.5,
        syncSteps:true,stride:2,travelDuration:2,alternate:true,loops:2,startDelay:.3});
    $('track').children[3].querySelector('button').click();
    checkCue(3.3,'a frame can first appear on the return trip');
    // A short surviving hold must not stretch to the usual 0.1 s input minimum.
    window.MakerAPI.loadEditConfig({frames,preloadedFrames:urls,sequenceDuration:.2});
    choose(0);choose(3,shift);click('deleteSelected');
    check(config().frames.length===1&&config().sequenceDuration===.04&&config().frameEdits[0].duration===.04,'keep short remaining hold');
    click('undo');
    choose(0);choose(2,ctrl);click('moveToEnd');click('deleteSelected');
    const reduced=config();
    window.MakerAPI.loadEditConfig({...reduced,preloadedFrames:window.frameDataUrls.slice()});
    check(JSON.stringify(config())===JSON.stringify(reduced)&&reduced.frames.join() === [frames[1],frames[3],frames[4]].join(),'reopen after move and delete');
    window.MakerAPI.loadEditConfig({startX:.5,endX:.5,startY:.5,endY:.5,frames:['img/a.png','img/b.png'],preloadedFrames:[solid,solid]});
    for(let i=0;i<100 && $('sprite').hidden;i++) await new Promise(r=>setTimeout(r,15));
    const pixel=(x,y)=>canvas.getContext('2d').getImageData(x,y,1,1).data[1];
    check(pixel(510,240)===222,'opaque green corner');
    click('removeBackground');
    check(config().keyColor==='#26de83' && pixel(510,240)!==222 && pixel(640,360)===10,'green screen');
    check(window.frameDataUrls[0]===solid,'keying preserves sources');
    click('removeBackground');check(pixel(510,240)===222,'restore original');
    click('copyFrames');
    change('copyCount','498','input');
    $('copyCount').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
    check(config().frames.length===500&&$('duplicate').disabled&&$('copyCount').disabled,'Enter adds all remaining copies');
    check($('pasteAfter').disabled,'paste cannot exceed frame limit');
    check(!$('copyHint').hidden,'frame limit explained');
    click('undo');check(config().frames.length===2&&!$('duplicate').disabled,'undo re-enables duplication');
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
    const wav=require('./cursor-speech.cjs')().toString('base64');
    await win.webContents.executeJavaScript("window.PlannerAudioTracks=[{key:0,url:'data:audio/wav;base64,"+wav+"'}];void 0");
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
    const js=code=>win.webContents.executeJavaScript(code);
    const pick=async(index,modifiers=[])=>{
        const point=await js(`(()=>{
            const r=document.getElementById('framesList').children[${index}].getBoundingClientRect();
            return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};
        })()`);
        for(const type of ['mouseDown','mouseUp']){
            win.webContents.sendInputEvent({type,...point,modifiers,button:'left',clickCount:1});
            await new Promise(r=>setTimeout(r,45));
        }
    };
    const picked=()=>js("Array.from(document.querySelectorAll('#framesList .chosen'),item=>item.getAttribute('aria-label').split(' ')[1])");
    await pick(3);await pick(1,['control']);
    assert.deepEqual(await picked(),['2','4']);
    await pick(3,['shift']);
    assert.deepEqual(await picked(),['2','3','4']);
    for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode:'Delete'});
    await new Promise(r=>setTimeout(r,100));
    assert.equal(await js("window.MakerAPI.getExportJSON().config.frames.length"),2,'Delete key removes the selection');
    await js("document.getElementById('undo').click()");
    assert.deepEqual(await picked(),['2','3','4']);
    await js("document.getElementById('framesOnly').click()");
    await new Promise(r=>setTimeout(r,250));
    await js("document.getElementById('framesOnly').click()");
    assert.deepEqual(await picked(),['2','3','4']);
    if(process.env.FRAME_SCREENSHOT) {
        await win.webContents.executeJavaScript(`(()=>{
            const input=document.getElementById('copyCount');
            input.value='38';
            input.dispatchEvent(new Event('input',{bubbles:true}));
            document.getElementById('moreFrameActions').open=true;
            document.getElementById('moreFrameActions').scrollIntoView({block:'nearest'});
        })()`);
        win.webContents.invalidate();
        await win.webContents.capturePage();
        await new Promise(r=>setTimeout(r,650));
        fs.writeFileSync(process.env.FRAME_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    await win.webContents.executeJavaScript('window.testCleanPreview()',true);
    assert.deepEqual(errors,[]);
    console.log('Frame editor browser checks passed');
    win.destroy();server.close();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
