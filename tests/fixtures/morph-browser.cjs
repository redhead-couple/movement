const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, dialog } = require('electron');
const root = path.resolve(__dirname, '../..'), fixture = process.env.MOVEMENT_MORPH_FIXTURE;
if (!fixture || !path.isAbsolute(fixture) || fs.existsSync(fixture)) throw Error('Expected a new fixture directory');
fs.mkdirSync(fixture, { recursive: true });
for (const name of ['userData', 'documents', 'downloads']) { const dir = path.join(fixture, name); fs.mkdirSync(dir); app.setPath(name, dir); }
app.disableHardwareAcceleration();
app.getAppPath = () => root;
app.getVersion = () => require('../../package.json').version;
Object.defineProperty(app, 'isPackaged', { value: true });
const storage = require('../../desktop/services/storage-location-service.cjs');
const storageRoot = path.join(fixture, 'workspaces');
storage.resolvePortableStorageRoot = storage.resolvePackagedStorageRoot = () => storageRoot;
const errors = [];
const progress = label => { fs.appendFileSync(path.join(fixture, 'progress.txt'), label + '\n'); console.log(label); };
dialog.showErrorBox = (title, message) => errors.push(title + ': ' + message);
app.on('browser-window-created', (_, win) => { win.on('show', () => win.hide()); });
app.on('web-contents-created', (_, contents) => {
    contents.setBackgroundThrottling(false);
    // MediaPipe routes the TFLite CPU startup announcement through stderr.
    contents.on('console-message', event => {
        if (event.level === 'error' && event.message !== 'INFO: Created TensorFlow Lite XNNPACK delegate for CPU.') errors.push(event.message);
    });
});
const js = (win, code) => win.webContents.executeJavaScript(code, true);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
    for (let i = 0; i < 300; i++) { if (await check()) return; await delay(30); }
    throw Error('Timeout: ' + label + '\n' + errors.join('\n'));
}
require('../../desktop/main.cjs');
app.whenReady().then(async () => {
    setTimeout(() => app.exit(2), 110000);
    let library, editor;
    await until(() => library = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shared/frontend/index.html')), 'library');
    const remoteRequests=[];
    library.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(details,done)=>{
        remoteRequests.push(details.url); done({cancel:true});
    });
    const workspace = await js(library, "movementDesktop.createWorkspace('Morph Test')");
    const dir = path.join(storageRoot,'Morph Test','shapes');
    fs.mkdirSync(path.join(dir,'img'),{recursive:true});
    const data = await js(library,`[false,true].map(end=>{
        const c=document.createElement('canvas'); c.width=960;c.height=540;
        const g=c.getContext('2d'), sky=g.createLinearGradient(0,0,0,540);
        sky.addColorStop(0,end?'#4e355f':'#143252'); sky.addColorStop(1,end?'#f18d68':'#71c8d4');
        g.fillStyle=sky;g.fillRect(0,0,960,540);
        g.fillStyle=end?'#ffce75':'#fff5df'; g.beginPath();g.arc(end?672:288,162,end?77:54,0,2*Math.PI);g.fill();
        for(let j=0;j<3;j++){
            g.fillStyle=['#314969','#203650','#101e37'][j];
            g.beginPath();g.moveTo(0,540);
            for(let x=0;x<=960;x+=10)g.lineTo(x,330+j*60+Math.sin(x*.009+j+Number(end))*48+Math.cos(x*.024+j*3)*11);
            g.lineTo(960,540);g.closePath();g.fill();
        }
        return c.toDataURL();
    })`);
    for(const [i,name] of ['a','b'].entries())fs.writeFileSync(path.join(dir,'img',name+'.png'),Buffer.from(data[i].split(',')[1],'base64'));
    const config={imgSrc:'img/a.png',imgSrc2:'img/b.png',duration:1,startDelay:0,zoomAmount:.1};
    const flow={schemaVersion:2,title:'Morph Test',slides:[
        {id:'one',transition:'none',seconds:60,background:{src:'a.png',effect:{engine:'morph',config}},foregroundLayers:[],audioLayers:[]},
        {id:'two',transition:'none',seconds:60,background:{src:'b.png'},foregroundLayers:[],audioLayers:[]}
    ]};
    fs.writeFileSync(path.join(dir,'flow.json'),JSON.stringify(flow));
    await js(library,`movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)},'shapes')`);
    await until(()=> editor=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/studio/editor/json-maker.html')),'editor');
    await until(()=>js(editor,"typeof activeProjectRevision !== 'undefined' && !!activeProjectRevision"),'loaded');
    editor.setSize(1500,990);
    const hub = "document.getElementById('effects-iframe').contentDocument";
    const maker = code => js(editor, `${hub}.getElementById('toolFrame').contentWindow.eval(${JSON.stringify(code)})`);
    async function open(){
        await js(editor,"selectSlide(0);openEffectInHub('bg')");
        await until(()=>js(editor,`!!${hub}?.getElementById('toolFrame')?.contentWindow?.MakerAPI`),'maker');
        await until(()=>maker("img1Data.startsWith('data:')&&img2Data.startsWith('data:')&&!document.getElementById('addPair').disabled"),'both images');
    }
    const values=()=>maker('MakerAPI.getExportJSON().config');
    const click=id=>maker(`document.getElementById('${id}').click()`);
    const pixel=()=>maker(`[288,480,672].map(x=>document.getElementById('cvs').getContext('2d').getImageData(x,162,1,1).data[0])`);
    const pin=(x,y)=>maker(`(()=>{const p=document.getElementById('pins'),r=p.getBoundingClientRect();
        p.dispatchEvent(new MouseEvent('click',{clientX:r.x+r.width*${x},clientY:r.y+r.height*${y},bubbles:true}));})()`);
    await open();
    assert.equal((await values()).method,'dissolve');
    await maker("document.getElementById('method').value='points';document.getElementById('method').dispatchEvent(new Event('change'));");
    await pin(.3,.3);
    assert.ok(await maker("document.getElementById('reference').checkVisibility()"));
    await pin(.7,.3);
    assert.equal((await values()).pairs.length,1);
    await click('half');
    const mid=await pixel();
    progress('Midpoint red channel '+mid.join(','));
    assert.ok(mid[0]<180 && mid[1]>230 && mid[2]<180);
    await click('swapStartEnd');
    assert.ok((await pixel())[2]>230);
    assert.equal((await values()).reverse,true);
    await click('endBtn');assert.ok((await pixel())[0]>230);
    await click('startBtn');await pin(.5,.77);await pin(.5,.7);
    assert.equal((await values()).pairs.length,2);
    await click('removePair');assert.equal((await values()).pairs.length,1);
    const xy=await js(editor,`(()=>{
        const outer=document.getElementById('effects-iframe'), inner=outer.contentDocument.getElementById('toolFrame');
        const r=inner.contentDocument.querySelector('.pin').getBoundingClientRect();
        return {x:Math.round(outer.getBoundingClientRect().x+inner.getBoundingClientRect().x+r.x+r.width/2),
            y:Math.round(outer.getBoundingClientRect().y+inner.getBoundingClientRect().y+r.y+r.height/2)};
    })()`);
    editor.webContents.sendInputEvent({type:'mouseDown',...xy,button:'left',clickCount:1});
    editor.webContents.sendInputEvent({type:'mouseMove',x:xy.x+18,y:xy.y,button:'left'});
    editor.webContents.sendInputEvent({type:'mouseUp',x:xy.x+18,y:xy.y,button:'left',clickCount:1});
    await delay(100);
    assert.ok((await values()).pairs[0].u>.705);
    assert.equal(await maker("document.getElementById('reference').hidden"),true);
    await maker("const slider=document.getElementById('n-scrub');slider.value=35;slider.dispatchEvent(new Event('input'));");
    await delay(90);
    assert.equal(await maker("document.getElementById('progress').textContent"),'35%');
    const saved=await values();
    await js(editor,`${hub}.getElementById('globalApplyBtn').click()`);
    await delay(200);await js(editor,'saveProject()');
    const after=JSON.parse(fs.readFileSync(path.join(dir,'flow.json'),'utf8'));
    assert.deepEqual(after.slides[0].background.effect.config,saved);
    await open();assert.deepEqual(await values(),saved);
    await click('autoMatchBtn');
    assert.ok(await maker("document.getElementById('confirmMatch').checkVisibility()"));
    await click('cancelAction');
    assert.deepEqual(await values(),saved);
    await click('autoMatchBtn');await click('confirmAction');
    await maker("MakerAPI.whenMatched()");
    const matched=await values();
    assert.ok(matched.autoMatch && matched.pairs.length>1 && matched.reverse);
    await js(editor,`${hub}.getElementById('globalApplyBtn').click()`);
    await delay(200);await js(editor,'saveProject()');
    const autoFlow=JSON.parse(fs.readFileSync(path.join(dir,'flow.json'),'utf8'));
    assert.deepEqual(autoFlow.slides[0].background.effect.config,matched);
    await open();assert.deepEqual(await values(),matched);
    const w=new BrowserWindow({show:false,width:1240,height:830,webPreferences:{offscreen:true,backgroundThrottling:false,sandbox:true}});
    let paint;
    w.webContents.on('paint',(_,rect,img)=>{paint=img;});
    await w.loadURL(await maker("location.href.split('?')[0]"));
    const current=()=>js(w,'MakerAPI.getExportJSON().config');
    const press=id=>js(w,`document.getElementById('${id}').click();MakerAPI.whenMatched()`);
    const setField=(id,value)=>js(w,`(()=>{
        const n=document.getElementById('${id}');n.value=${JSON.stringify(value)};
        for(const name of ['input','change'])n.dispatchEvent(new Event(name,{bubbles:true}));
    })()`);
    const grip=async index=>{
        const {x,y}=await js(w,`(()=>{
            const r=document.querySelectorAll('.pin')[${index}].getBoundingClientRect();
            return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};
        })()`);
        const send=(type,dx=0,dy=0)=>w.webContents.sendInputEvent({type,x:x+dx,y:y+dy,button:'left',clickCount:1});
        send('mouseDown');
        return send;
    };
    await js(w,`window.img1Data=${JSON.stringify(data[0])};window.img2Data=${JSON.stringify(data[1])};window.run()`);
    await until(()=>js(w,"!document.getElementById('autoMatchBtn').disabled"),'automatic matching');
    const automatic=await current();
    progress('Automatic '+JSON.stringify(automatic.pairs));
    assert.ok(automatic.autoMatch && automatic.pairs.length>0 && automatic.pairs.length<=12);
    assert.ok(automatic.pairs.some(p=>Math.abs(p.x-.3)<.01 && Math.abs(p.u-.7)<.01));
    await press('compare');
    await press('viewIn');
    const panelsAligned=()=>js(w,`['cvs','otherCanvas'].every(id=>{
        const c=document.getElementById(id), rect=c.getBoundingClientRect(), box=c.parentElement.getBoundingClientRect();
        return Math.abs(rect.width-box.width)<1 && Math.abs(rect.height-box.height)<1;
    })`);
    assert.ok(await panelsAligned());
    assert.ok(await js(w,"document.getElementById('viewReset').textContent==='150%' && document.querySelector('#otherPins .pin').checkVisibility()"));
    await press('togglePoints');
    assert.ok(await js(w,"document.getElementById('pins').hidden && document.getElementById('otherPins').hidden"));
    await press('togglePoints'); await press('viewReset');
    assert.deepEqual(await current(),automatic);
    assert.ok(await panelsAligned());
    await delay(140);
    if(paint)fs.writeFileSync(path.join(fixture,'side-by-side.png'),paint.toPNG());
    const mark=async (id,x,y)=>js(w,`(()=>{
        const layer=document.getElementById('${id}'),r=layer.getBoundingClientRect();
        layer.dispatchEvent(new MouseEvent('click',{clientX:r.x+r.width*${x},clientY:r.y+r.height*${y},bubbles:true}));
    })()`);
    await mark('otherPins',.54,.75);
    await mark('pins',.52,.68);
    const created=(await current()).pairs.at(-1);
    assert.ok(Math.abs(created.x-.52)<.01 && Math.abs(created.u-.54)<.01);
    await js(w,"document.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,key:'z'}))");
    assert.deepEqual(await current(),automatic);
    await js(w,"document.querySelector('#otherPins .pin').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))");
    const changedEnd=await current();
    assert.equal(changedEnd.pairs[0].x,automatic.pairs[0].x);
    assert.ok(changedEnd.pairs[0].u<automatic.pairs[0].u);
    await press('undo'); assert.deepEqual(await current(),automatic);
    await press('redo'); assert.deepEqual(await current(),changedEnd);
    await press('undo');
    await press('compare');
    await setField('zoomEnd',1.5);
    await setField('xEnd',.65);
    await setField('blendStart',.24);
    await setField('blendEnd',.68);
    await setField('morphStrength',.73);
    await press('protectBackground');
    const advanced=await current();
    assert.equal(advanced.zoomEnd,1.5);
    assert.equal(advanced.xEnd,.65);
    assert.equal(advanced.morphStrength,.73);
    assert.ok(advanced.protectBackground);
    await press('swapStartEnd');
    assert.deepEqual(await js(w,"['zoomStart','xStart','blendStart','blendEnd'].map(key=>document.getElementById(key).valueAsNumber)"),[1.5,.65,.32,.76]);
    await press('undo');
    assert.deepEqual(await current(),advanced);
    await js(w,"MakerAPI.loadEditConfig(MakerAPI.getExportJSON().config)");
    assert.deepEqual(await current(),advanced);
    await js(w,`MakerAPI.loadEditConfig(${JSON.stringify(automatic)})`);
    await press('half');
    assert.ok(await js(w,"document.getElementById('pins').hidden"));
    const halfway=await js(w,"[288,480,672].map(x=>document.getElementById('cvs').getContext('2d').getImageData(x,162,1,1).data[0])");
    assert.ok(halfway[0]<180 && halfway[1]>230 && halfway[2]<180);
    await press('adjustPoints');
    await js(w,"document.querySelector('.pin').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))");
    const edited=await current();
    assert.ok(!edited.autoMatch && edited.pairs[0].x>automatic.pairs[0].x);
    await press('runBtn'); await press('endBtn');
    assert.deepEqual(await current(),edited);
    await press('autoMatchBtn'); await press('confirmAction');
    assert.deepEqual(await current(),automatic);
    await press('clearPoints'); await press('confirmAction');
    await js(w,"MakerAPI.loadEditConfig(MakerAPI.getExportJSON().config)");
    assert.deepEqual((await current()).pairs,[]);
    await press('autoMatchBtn');
    assert.deepEqual(await current(),automatic);
    await js(w,"window.img2Data=document.createElement('canvas').toDataURL();window.run()");
    await until(()=>js(w,"document.getElementById('matchStatus').textContent.includes('No reliable')"),'fallback');
    assert.deepEqual((await current()).pairs,[]);
    await js(w,`MakerAPI.loadEditConfig(${JSON.stringify(edited)})`);
    await press('autoMatchBtn');await press('confirmAction');
    assert.deepEqual(await current(),edited,'unsuccessful Auto Match must preserve existing manual edits');
    await js(w,`window.img2Data=${JSON.stringify(data[1])};window.run()`);
    await until(()=>js(w,"!document.getElementById('autoMatchBtn').disabled"),'replacement image');
    assert.deepEqual(await current(),edited,'replacing a photo must preserve manually adjusted points');
    const square=[[.25,.25],[.75,.25],[.75,.75],[.25,.75],[.5,.5]].map(([x,y])=>({x,y,u:x,v:y}));
    await js(w,`MakerAPI.loadEditConfig({method:'points',pairs:${JSON.stringify(square)}})`);
    const send=await grip(4);
    const limited=()=>js(w,"!!document.querySelector('.pin.limited') && !document.getElementById('limitHint').hidden");
    send('mouseMove',350);
    await until(limited,'live movement limit');
    assert.deepEqual((await current()).pairs,square,'drag preview is not committed yet');
    send('mouseMove',60);
    await until(async()=>!await limited(),'moving back clears the limit');
    send('mouseMove',350);
    await until(limited,'return to the movement limit');
    const safe=await js(w,"parseFloat(document.querySelector('.pin.limited').style.left)/100");
    assert.ok(safe>.749 && safe<.75);
    send('mouseUp',350);
    await delay(90);
    const accepted=await current();
    assert.ok(Math.abs(accepted.pairs[4].x-safe)<.00001 && await limited());
    assert.equal(accepted.pairs[4].u,.5);
    const back=await grip(4);
    back('mouseMove',-80);
    await delay(80);
    await js(w,"document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    back('mouseUp',-80);
    await delay(60);
    assert.deepEqual(await current(),accepted);
    assert.ok(await js(w,"document.getElementById('reference').hidden"));
    progress('Blocked drag saved at '+safe+', cancel restored previous positions');
    let playbackWidth=960;
    if(process.env.MOVEMENT_MORPH_PORTRAIT){
        const uri='data:image/png;base64,'+fs.readFileSync(process.env.MOVEMENT_MORPH_PORTRAIT).toString('base64');
        await js(w,`(async()=>{
            const portrait=new Image();portrait.src=${JSON.stringify(uri)};await portrait.decode();
            const c=document.createElement('canvas');c.width=400;c.height=400;
            const g=c.getContext('2d');
            g.drawImage(portrait,105,0,240,240,0,0,400,400);window.img1Data=c.toDataURL();
            g.drawImage(portrait,50,12,300,300,0,0,400,400);window.img2Data=c.toDataURL();
            MakerAPI.loadEditConfig({method:'points',pairs:[],autoMatch:true});
        })()`);
        await until(()=>js(w,"!document.getElementById('autoMatchBtn').disabled"),'portrait match');
        const face=await current();
        progress('Portrait '+await js(w,"document.getElementById('matchStatus').textContent")+' '+face.pairs.length+' pins, '+face.faceSupport.length+' support');
        for(const id of [468,473,1,61,291]){
            const p=face.pairs.find(point=>point.landmark===id);
            assert.ok(p,'missing facial landmark '+id+' '+errors.join(' '));
            assert.ok(Math.abs(p.u-(p.x*240+55)/300)<.035 && Math.abs(p.v-(p.y*240-12)/300)<.035);
        }
        assert.ok(face.faceSupport.length>0 && face.faceSupport.length+face.pairs.length<=28);
        await press('adjustPoints');
        assert.ok(await js(w,"document.getElementById('closeUp').checkVisibility()&&document.getElementById('guide').textContent.includes('Left eye')"));
        await delay(180);
        if(paint)fs.writeFileSync(path.join(fixture,'face.png'),paint.toPNG());
        const eye=await grip(0);
        eye('mouseMove',-10);eye('mouseUp',-10);
        await delay(100);
        const moved=await current();
        assert.ok(moved.pairs[0].x<face.pairs[0].x);
        assert.ok(moved.pairs.slice(1).some((p,i)=>p.x<face.pairs[i+1].x));
        assert.ok(moved.pairs.every((p,i)=>p.u===face.pairs[i].u && p.v===face.pairs[i].v));
        assert.notDeepEqual(moved.faceSupport,face.faceSupport);
        await js(w,`MakerAPI.loadEditConfig(${JSON.stringify(face)})`);
        await press('n-followPoints');
        const single=await grip(0);
        single('mouseMove',-8); single('mouseUp',-8);
        await delay(100);
        const isolated=await current();
        assert.ok(isolated.pairs[0].x<face.pairs[0].x);
        assert.deepEqual(isolated.pairs.slice(1),face.pairs.slice(1));
        await js(w,`MakerAPI.loadEditConfig(${JSON.stringify(face)})`);
        await press('endBtn');
        await js(w,"document.querySelector('.pin').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))");
        const updated=await current();
        assert.ok(!updated.autoMatch && updated.pairs[0].u>face.pairs[0].u && updated.pairs[0].landmark===468);
        await js(w,"MakerAPI.loadEditConfig(MakerAPI.getExportJSON().config);MakerAPI.whenMatched()");
        assert.deepEqual(await current(),updated);
        await press('half');
        assert.ok(await js(w,"!document.getElementById('closeUp').checkVisibility()"));
        if(process.env.MOVEMENT_MORPH_SECOND_PORTRAIT){
            const other='data:image/jpeg;base64,'+fs.readFileSync(process.env.MOVEMENT_MORPH_SECOND_PORTRAIT).toString('base64');
            await js(w,`window.img2Data=${JSON.stringify(other)};MakerAPI.loadEditConfig({method:'points',autoMatch:true});MakerAPI.whenMatched()`);
            const different=await current();
            fs.writeFileSync(path.join(dir,'img','face-a.png'),Buffer.from((await js(w,'window.img1Data')).split(',')[1],'base64'));
            fs.copyFileSync(process.env.MOVEMENT_MORPH_SECOND_PORTRAIT,path.join(dir,'img','face-b.jpg'));
            autoFlow.slides[0].background={src:'face-a.png',effect:{engine:'morph',config:{
                ...different,imgSrc:'img/face-a.png',imgSrc2:'img/face-b.jpg',duration:1
            }}};
            playbackWidth=400;
            progress('Different portraits '+different.pairs.map(p=>p.landmark).join(',')+' with '+different.faceSupport.length+' supporting pairs');
            for(const id of [468,473,1,61,291]) assert.ok(different.pairs.some(p=>p.landmark===id),'missing landmark '+id);
            await press('adjustPoints');
            await delay(200);
            if(paint)fs.writeFileSync(path.join(fixture,'portraits.png'),paint.toPNG());
            await press('compare');
            await delay(200);
            if(paint)fs.writeFileSync(path.join(fixture,'split.png'),paint.toPNG());
            await js(w,"document.getElementById('advanced').open=true;document.querySelector('.sidebar').scrollTop=2000");
            await setField('zoomEnd',1.5);
            await setField('yEnd',.3);
            await setField('xEnd',.42);
            await delay(250);
            assert.ok(await panelsAligned());
            assert.ok(await js(w,`(()=>{
                const box=document.getElementById('cvs').getBoundingClientRect();
                const pin=document.querySelector('#pins .pin').getBoundingClientRect();
                const p=MakerAPI.getExportJSON().config.pairs[0];
                return Math.abs(pin.x+pin.width/2-box.x-(.5+1.5*(p.u-.42))*box.width)<1;
            })()`));
            if(paint)fs.writeFileSync(path.join(fixture,'advanced.png'),paint.toPNG());
            await press('undo');await press('undo');await press('undo');
            await press('half');
            await press('swapStartEnd');
            assert.deepEqual((await current()).pairs,different.pairs);
        }
        await js(w,`(async()=>{
            const img=new Image(); img.src=${JSON.stringify(uri)};await img.decode();
            const c=document.createElement('canvas'); c.width=720;c.height=400;
            const g=c.getContext('2d');
            for(const x of [0,360])g.drawImage(img,133,0,180,200,x,0,360,400);
            window.img1Data=window.img2Data=c.toDataURL();
            MakerAPI.loadEditConfig({method:'points',autoMatch:true});
            await MakerAPI.whenMatched();
        })()`);
        const group=await current();
        progress('Face choice '+JSON.stringify(group.faceChoice)+' with '+group.pairs.length+' points');
        assert.deepEqual(group.faceChoice,[0,0]);
        await js(w,"document.querySelectorAll('#faces button[data-face=\"1\"]').forEach(b=>b.click())");
        await press('useFaces');
        const swapped=await current();
        assert.deepEqual(swapped.faceChoice,[1,1]);
        assert.ok(Math.abs(swapped.pairs[0].x-group.pairs[0].x)>.3);
        await press('undo');assert.deepEqual(await current(),group);
        await press('redo');assert.deepEqual(await current(),swapped);
        await js(w,"MakerAPI.loadEditConfig(MakerAPI.getExportJSON().config);MakerAPI.whenMatched()");
        assert.deepEqual(await current(),swapped);
        await js(w,"document.querySelector('.sidebar').scrollTop=0;document.getElementById('facePicker').open=true");
        await delay(200);
        if(paint)fs.writeFileSync(path.join(fixture,'group.png'),paint.toPNG());
        await js(w,`window.img2Data=${JSON.stringify(data[1])};MakerAPI.loadEditConfig({method:'points',autoMatch:true})`);
        await until(()=>js(w,"!document.getElementById('autoMatchBtn').disabled"),'single face fallback');
        assert.ok(!(await current()).pairs.some(p=>p.landmark!=null));
    }
    const pairs=[{x:.3,y:.3,u:.7,v:.3}];
    for (const dx of [-1,1]) for (const dy of [-1,1]) {
        pairs.push({x:.3+dx*.06,y:.3+dy*.105,u:.7+dx*.085,v:.3+dy*.15});
    }
    pairs.push({x:.15,y:.60,u:.12,v:.62},{x:.85,y:.60,u:.82,v:.61});
    await js(w,`window.img1Data=${JSON.stringify(data[0])};window.img2Data=${JSON.stringify(data[1])};
        MakerAPI.loadEditConfig({method:'points',easing:'smooth',pairs:${JSON.stringify(pairs)}});`);
    await until(()=>js(w,"document.querySelectorAll('.pin').length===7"),'pins');
    for(const id of ['startBtn','half','endBtn']){
        await js(w,`document.getElementById('${id}').click()`);
        await delay(250);
        if(paint)fs.writeFileSync(path.join(fixture,id+'.png'),paint.toPNG());
        const png=await js(w,"document.getElementById('cvs').toDataURL()");
        fs.writeFileSync(path.join(fixture,id+'-frame.png'),Buffer.from(png.split(',')[1],'base64'));
    }
    const metrics=await js(w,`(async()=>{
        const {mount,morphMesh}=await import('/effects/morph-engine.js');
        const big=document.createElement('canvas');big.width=6000;big.height=4000;
        big.getContext('2d').drawImage(document.getElementById('cvs'),0,0,6000,4000);
        const pairs=Array.from({length:20},(_,i)=>({x:(i%5+1)/6,y:(Math.floor(i/5)+1)/5,
            u:(i%5+1)/6+.03*Math.sin(i),v:(Math.floor(i/5)+1)/5+.03*Math.cos(i)}));
        if(!morphMesh(pairs))throw Error('Test mesh folded');
        const preloadedImages=new Map([['big',big],['other',document.getElementById('cvs')]]);
        let ticks=0, paints=0;
        const stops=['foreground','background'].map(layerPlacement=>{
            const c=document.createElement('canvas');
            const stop=mount(c,c.getContext('2d'),{layerPlacement,imgSrc:'big',imgSrc2:'other',preloadedImages,
                pairs,method:'points',duration:2,onProgress:()=>paints++});
            if(c.width*c.height>921600)throw Error('Exceeded pixel limit');
            return stop;
        });
        for(let i=0;i<20;i++)stops[i%2].restart();
        paints=0;
        const pulse=setInterval(()=>ticks++,25);
        await new Promise(r=>setTimeout(r,2300));
        clearInterval(pulse);stops.forEach(stop=>stop());
        return {ticks,paints};
    })()`);
    progress('Stress '+JSON.stringify(metrics));
    assert.ok(metrics.ticks>25 && metrics.paints>20);
    w.destroy();
    if (process.env.MOVEMENT_MORPH_DEMO) {
        const demo=new BrowserWindow({show:false,webPreferences:{sandbox:true,offscreen:true,backgroundThrottling:false}});
        await demo.loadFile(process.env.MOVEMENT_MORPH_DEMO);
        await until(()=>js(demo,"document.querySelectorAll('.pin').length>0"),'standalone demo');
        await js(demo,"document.getElementById('half').click()");
        assert.ok(await js(demo,"document.getElementById('cvs').getContext('2d').getImageData(480,162,1,1).data[0]>230"));
        demo.destroy();
    }
    const {buildPortablePlayerHtml}=require('../../desktop/services/portable-project-service.cjs');
    const html=buildPortablePlayerHtml(root,autoFlow);
    assert.doesNotMatch(html,/face_landmarker\.task|vision_wasm|morph-faces\.js/);
    fs.writeFileSync(path.join(dir,'player.html'),html);
    const portable = new BrowserWindow({show:false,webPreferences:{offscreen:true,sandbox:true,backgroundThrottling:false}});
    await portable.loadFile(path.join(dir,'player.html'));
    await until(()=>js(portable,"document.getElementById('maxLabel')?.textContent==='2'&&!document.getElementById('startBtn').disabled"),'portable');
    await js(portable,"document.getElementById('startBtn').click()");
    await delay(1600);
    assert.equal(await js(portable,"document.querySelector('canvas.layer-bg')?.width"),playbackWidth);
    await js(portable,"document.getElementById('nextBtn').click()");
    await until(()=>js(portable,"document.getElementById('posLabel').textContent==='2'"),'navigation');
    await js(portable,"document.getElementById('prevBtn').click()");
    await until(()=>js(portable,"document.getElementById('posLabel').textContent==='1'"),'return');
    assert.deepEqual(remoteRequests,[]);
    assert.deepEqual(errors,[]);
    progress('MORPH_BROWSER_OK');app.exit(0);
}).catch(error=>{console.error(error.stack,errors);app.exit(1);});
