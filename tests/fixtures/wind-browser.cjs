// Offline browser coverage for Wind & Flow and the embedded player.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {app,BrowserWindow,session} = require('electron');
const {buildPortablePlayerHtml} = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname,'../..');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'movement-wave-offline-'));
app.setPath('userData',temp);
app.commandLine.appendSwitch('use-angle','swiftshader');
app.commandLine.appendSwitch('force-device-scale-factor','1');
async function sample(){
    const c=document.createElement('canvas');c.width=1200;c.height=720;
    const g=c.getContext('2d');
    function fill(path,color){g.fillStyle=color;g.fill(new Path2D(path));}
    function ellipse(x,y,w,h,color){
        g.fillStyle=color;g.beginPath();g.ellipse(x,y,w,h,0,0,Math.PI*2);g.fill();
    }
    function gradient(a,b){
        const grad=g.createLinearGradient(0,0,0,560);grad.addColorStop(0,a);grad.addColorStop(1,b);return grad;
    }
    g.fillStyle=gradient('#438eb8','#ffeab1');g.fillRect(0,0,c.width,c.height);
    ellipse(951,174,109,109,'#fff5bc33');ellipse(951,174,81,81,'#fff3b4');
    for(const [x,y,s] of [[-20,171,.8],[640,145,1],[1050,205,.86]]){
        g.save();g.translate(x,y);g.scale(s,s);
        fill('M0 20 Q3 -2 37 2 Q41 -38 77 -37 C95 -97 170 -81 174 -33 Q213 -43 225 0 Q260 -3 279 20Z','#fff4d8');
        fill('M0 20 Q35 9 71 13 C99 -2 122 0 151 4 Q188 -21 212 -1 Q261 -6 279 20Z','#ffdac1');g.restore();
    }
    fill('M0 332 L80 264 280 425 483 342 518 363 780 208 823 245 850 232 1038 367 1160 278 1200 312V590H0Z','#7484a2');
    fill('M780 208 850 263 922 383 728 383Z','#53638b');
    fill('M630 297 780 208 823 245 850 232 930 293 850 268 835 280 789 244 766 283 728 265Z','#fcf0e0');
    fill('M0 352 198 290 529 451 692 373 764 397 1125 309 1200 332V632H0Z','#375f77');
    fill('M0 470 Q260 359 502 466 T1200 407V720H0Z','#59917d');
    fill('M0 500 Q340 372 668 509 T1200 478V720H0Z','#a9be69');
    fill('M0 630 Q331 490 644 540 Q915 442 1200 551V720H0Z','#598960');
    for(let i=0;i<72;i++){
        const x=(i*311)%1200,y=507+50*Math.sin(x*.005)+i%11;
        if(x>570&&x<960)continue;
        const h=20+(i*37)%57;
        fill('M'+(x-h*.28)+' '+y+'l'+h*.28+' -'+h+' '+h*.28+' '+h+'Z','#26565b');
    }
    fill('M0 533 Q260 455 588 570 T1200 570V720H0Z','#326751');
    fill('M0 612 Q160 557 408 633 Q839 696 1200 523V720H0Z','#204e48');
    g.fillStyle='#553a2e';g.fillRect(199,94,15,494);g.fillStyle='#c79c61';g.fillRect(199,94,5,494);
    ellipse(206,92,12,12,'#fbd374');
    g.save();const flag=new Path2D('M213 112 Q303 87 388 125 T580 115 L517 203 585 285 Q459 312 362 273 Q290 241 213 278Z');
    g.fillStyle='#d94b35';g.fill(flag);g.clip(flag);
    fill('M201 149 Q298 115 382 153 T606 142 L606 244 Q472 279 382 238 Q292 202 201 243Z','#ffbd60');
    fill('M201 165 Q298 135 382 173 T606 162 L606 226 Q472 261 382 220 Q292 184 201 225Z','#fff0c5');
    ellipse(318,185,35,35,'#e7653d');
    fill('M318 158 324 177 344 177 328 189 334 208 318 196 302 208 308 189 292 177 312 177Z','#fff0c5');
    g.restore();
    for(let i=0;i<1050;i++){
        const x=i*829.23%1200,y=595+i*71.91%150,h=12+i*7%49;
        const lean=Math.sin(i*.23)*12;
        g.fillStyle=['#77a863','#acc76b','#396e51','#729847'][i%4];
        g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x-5,y-h*.5,x+lean,y-h);g.lineTo(x+4,y);g.fill();
        if(i%8===0)ellipse(x+lean,y-h,5+i%4,5,['#fff1b7','#ffb538','#ff735a'][i%3]);
    }
    const data=c.toDataURL();
    window.img1Data=window.imgData=data;window.name1=window.imgName='valley.png';MakerAPI.run();
    for(let i=0;i<120 && document.getElementById('cvs').width!==1200;i++)await new Promise(r=>setTimeout(r,25));
    return {data};
}
app.whenReady().then(async()=>{
    const allowed=new Set(['effects/wave-maker.html','studio/maker/maker-engine.js','studio/maker/maker-theme.css',
        'effects/wave-engine.js','effects/effect-media.js']);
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
    await win.loadURL('https://test.invalid/effects/wave-maker.html?soundSeconds=6');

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
    assert.equal(initial.duration,8000);assert.equal(initial.areas[0].preset,'breeze');
    await delay(180);
    const at=(u,v)=>js(`(()=>{const r=document.getElementById('surface').getBoundingClientRect();return {x:Math.round(r.x+r.width*${u}),y:Math.round(r.y+r.height*${v})}})()`);
    const tap=async(u,v)=>{const p=await at(u,v);await mouse('mouseDown',p);await mouse('mouseUp',p);};
    const center=selector=>js(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
    const drag=async(a,b)=>{await mouse('mouseDown',a);await mouse('mouseMove',b);await mouse('mouseUp',b);};
    // Preset previews use the local renderer without committing the hovered choice.
    await click('browse');
    assert.equal(await js("document.querySelectorAll('#samples button').length"),12);
    await js("document.querySelector('#samples [data-id=waterfall]').dispatchEvent(new PointerEvent('pointerenter'))");
    assert.equal(await js("document.getElementById('sampleName').textContent"),'Waterfall');
    const thumb=()=>js("document.getElementById('sampleView').toDataURL()");
    const firstSample=await thumb();
    await delay(370);
    assert.notEqual(await thumb()===firstSample,true,'animated preset preview');
    assert.deepEqual(await config(),initial);
    await click('applySample');assert.equal((await config()).areas[0].preset,'waterfall');
    await click('undo');assert.deepEqual(await config(),initial);
    // Smart Brush should stay on the bright disk even as the brush overlaps the sky.
    await click('smart');await input('brush',26);await tap(.834,.24);
    const sun=(await config()).areas[0].strokes[0];
    assert.ok(sun.mask?.runs);
    const sampleMask=await js(`(async()=>{
        const {paintWindMask}=await import('/effects/wave-engine.js');
        const c=document.createElement('canvas');c.width=1200;c.height=720;
        paintWindMask(c,MakerAPI.getExportJSON().config.areas[0].strokes);
        const alpha=x=>c.getContext('2d').getImageData(x,173,1,1).data[3];
        return [alpha(1002),alpha(1058)];
    })()`);
    assert.deepEqual(sampleMask,[255,0]);
    await click('undo');await click('smart');
    // Zoom toward the cursor, pan, then click on the transformed surface.
    await js("(()=>{const s=document.getElementById('stage'),b=s.getBoundingClientRect();s.dispatchEvent(new WheelEvent('wheel',{clientX:b.x+b.width/2,clientY:b.y+b.height/2,deltaY:-100}));})()");
    assert.equal(await js("document.getElementById('zoomLevel').textContent"),'120%');
    await click('pan');
    const startPan=await at(.5,.5);
    await drag(startPan,{x:startPan.x+54,y:startPan.y});
    assert.ok((await at(.5,.5)).x>startPan.x+40);
    await click('paint');await tap(.37,.52);
    const point=(await config()).areas[0].strokes[0].points[0];
    assert.ok(Math.abs(point[0]-.37)<.003&&Math.abs(point[1]-.52)<.003);
    await click('fit');await click('undo');assert.deepEqual(await config(),initial);
    await input('title','Pennant');
    await input('preset','flag');await input('brush',26);
    await drag(await at(.233,.26),await at(.424,.285));
    assert.ok((await config()).areas[0].strokes[0].points.length>=2);
    await click('arrow');await drag(await at(.192,.255),await at(.465,.224));
    await click('reverse');assert.equal((await config()).areas[0].reverse,true);
    await click('undo');await click('redo');await click('undo');
    await drag(await at(.3285,.2395),await at(.327,.195));
    assert.ok((await config()).areas[0].bend[1]<.21);
    await click('straighten');assert.equal((await config()).areas[0].bend,null);
    await click('undo');await click('ramp');await click('addPath');
    await mouse('mouseDown',await at(.2,.31));await mouse('mouseMove',await at(.27,.34));await mouse('mouseMove',await at(.31,.35));
    await delay(180);await mouse('mouseMove',await at(.37,.34));
    await mouse('mouseMove',await at(.434,.31));await mouse('mouseUp',await at(.434,.31));
    const guides=(await config()).areas[0];
    assert.equal(guides.paths.length,1);assert.ok(guides.paths[0].bend,JSON.stringify(guides.paths[0]));
    assert.equal(guides.name,'Pennant');assert.ok(guides.ramp);
    await click('removePath');assert.equal((await config()).areas[0].paths.length,0);
    await click('undo');
    await click('duplicate');
    assert.equal((await config()).areas[1].name,'Pennant copy');
    await input('title','Second');await click('clear');
    assert.deepEqual((await config()).areas[0],guides);
    await click('delete');
    await click('freeze');await input('brush',5);await drag(await at(.172,.13),await at(.172,.51));
    await click('anchor');await tap(.182,.17);await tap(.182,.35);
    assert.equal((await config()).anchors.length,2);
    await click('paint');await click('smart');await input('brush',8);await tap(.308,.264);await click('smart');
    await click('addArea');await input('preset','clouds');await input('brush',19);
    await drag(await at(.59,.164),await at(.73,.164));
    await click('arrow');await drag(await at(.73,.157),await at(.54,.157));
    await click('addArea');await input('preset','grass');await input('brush',24);
    await drag(await at(.02,.909),await at(.98,.909));
    await click('arrow');await drag(await at(.44,.87),await at(.71,.84));
    await click('delete');await click('undo');
    await js("document.querySelector('#order button').click()");
    await click('arrow');
    const cfg=await config();
    assert.deepEqual(cfg.areas.map(a=>a.preset),['flag','clouds','grass']);
    assert.equal(cfg.areas[1].flow,true);
    assert.equal(cfg.freeze.length,1);
    assert.ok(cfg.areas.every(a=>a.arrow&&!a.reverse));
    assert.ok(cfg.areas[0].strokes[1].mask?.runs);
    await click('hide');assert.deepEqual(await config(),cfg);
    await input('scrub',.5);
    const hidden=await js("document.getElementById('cvs').toDataURL()");
    await click('hide');await click('solo');assert.deepEqual(await config(),cfg);
    await input('scrub',.5);
    assert.ok((await js("document.getElementById('cvs').toDataURL()"))!==hidden);
    await click('solo');await click('arrow');
    if(process.env.WIND_SCREENSHOT){
        win.webContents.invalidate();await delay(390);await win.webContents.capturePage();await delay(180);
        fs.writeFileSync(process.env.WIND_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    await js('MakerAPI.loadEditConfig('+JSON.stringify(cfg)+')');
    assert.deepEqual(await config(),cfg);
    await click('previewBtn');await delay(500);await click('previewBtn');
    const pixels=()=>js("document.getElementById('cvs').toDataURL()");
    const before=await pixels(),compare=await center('#compare');
    await mouse('mouseDown',compare);const view=await pixels();
    assert.ok(view!==before,'holding shows original image');await mouse('mouseUp',compare);
    assert.ok(await pixels()===before,'release restores frame');
    const times=[0,.52,1.37,4.25,8,8.52],frames=[];
    for(const time of times){await input('scrub',time%8);frames.push(await pixels());}
    assert.ok(frames[0]!==frames[1]&&frames[0]===frames[4],'motion and loop');
    const measured=await js(`(async()=>{
        const {mount,windArea,windPresets}=await import('/effects/wave-engine.js');
        const cfg=MakerAPI.getExportJSON().config;
        const original=new Image();original.src=window.img1Data;await original.decode();
        const preloadedImages=new Map([[cfg.imgSrc,original]]);
        function test(force){
            const c=document.createElement('canvas'),g=c.getContext('2d');
            const get=HTMLCanvasElement.prototype.getContext;
            if(force)HTMLCanvasElement.prototype.getContext=function(k,...args){return k==='webgl'?null:get.call(this,k,...args)};
            let stop;
            try{stop=mount(c,g,{...cfg,windPreview:true,preloadedImages});}finally{HTMLCanvasElement.prototype.getContext=get;}
            const read=()=>g.getImageData(0,0,c.width,c.height).data;
            stop.paint(-1);const a=read();
            stop.paint(.52);const b=read();
            const delta=(l,t,r,d)=>{
                let n=0;
                for(let y=t;y<d;y++)for(let x=l;x<r;x++){
                    const i=(y*1200+x)*4;
                    if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2])n++;
                }
                return n;
            };
            const stats={renderer:stop.renderer(),flag:delta(273,119,495,278),clouds:delta(670,80,919,169),
                grass:delta(0,601,1200,719),fixed:delta(0,390,1200,535),freeze:delta(201,113,213,281)};
            stop.paint(0);const start=read();stop.paint(7.999);const end=read();
            let error=0;
            for(let i=0;i<start.length;i+=4)error+=Math.abs(start[i]-end[i]);
            if(error>1200*720*.4)throw Error('Loop discontinuity '+error);
            stop.paint(8);if(read().some((v,i)=>v!==start[i]))throw Error('Loop frames differ');
            stop.update({...cfg,seamless:false});stop.paint(8);
            if(read().some((v,i)=>v!==a[i]))throw Error('Did not settle');
            const seen=new Set();
            for(const preset of Object.keys(windPresets)){
                stop.update({...cfg,areas:[windArea({preset,whole:true})]});stop.paint(.61);
                seen.add(g.getImageData(200,100,86,130).data.join(','));
            }
            stats.distinct=seen.size;stop();stop();return stats;
        }
        const results=[test(false),test(true)];
        const large=document.createElement('canvas');large.width=3840;large.height=2160;preloadedImages.set(cfg.imgSrc,large);
        const layers=Array.from({length:2},()=>{
            const c=document.createElement('canvas'),stop=mount(c,c.getContext('2d'),{...cfg,preloadedImages,
                areas:Array.from({length:6},()=>({preset:'waterfall',whole:true,speed:250,strength:100}))});
            return {c,stop};
        });
        await new Promise(r=>setTimeout(r,600));
        for(const l of layers){if(l.c.width*l.c.height>1200000)throw Error('Surface budget');l.stop();}
        return results;
    })()`);
    console.log(JSON.stringify(measured));
    for(const m of measured){
        assert.equal(m.fixed,0);assert.equal(m.freeze,0);assert.equal(m.distinct,12);
        assert.ok(m.flag>300&&m.clouds>200&&m.grass>1000);
    }
    assert.equal(measured[1].renderer,'Canvas');
    fs.mkdirSync(path.join(temp,'img'));
    fs.writeFileSync(path.join(temp,'img','valley.png'),Buffer.from(data.split(',')[1],'base64'));
    const flow={schemaVersion:2,slides:[{background:{effect:{engine:'wave',config:cfg}}}]};
    const html=buildPortablePlayerHtml(root,flow);
    const engineScript=html.match(/<script>([\s\S]*?)<\/script>/)[0];
    const file=path.join(temp,'local.html');
    fs.writeFileSync(file,'<!doctype html><body style="margin:0"><canvas></canvas>'+engineScript);
    await win.loadFile(file);
    const playback=await js(`(async()=>{
        const img=new Image();img.src='img/valley.png';await img.decode();
        const config=PLAYER_BOOTSTRAP.flowData.slides[0].background.effect.config;
        const canvas=document.querySelector('canvas'),g=canvas.getContext('2d');
        const mount=PLAYER_BOOTSTRAP.inlineEngines['wave'].mount;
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
    await win.loadURL('https://test.invalid/effects/wave-maker.html');
    assert.ok(await js('!!window.MakerAPI'));
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('WIND_OFFLINE_OK');
    win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
