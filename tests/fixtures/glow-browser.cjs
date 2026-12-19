// Offline browser coverage for Glow & Light and the embedded player.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {app,BrowserWindow,session} = require('electron');
const {buildPortablePlayerHtml} = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname,'../..');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'movement-glow-offline-'));
app.setPath('userData',temp);
app.commandLine.appendSwitch('use-angle','swiftshader');
app.commandLine.appendSwitch('force-device-scale-factor','1');
function nightScene(){
    const c=document.createElement('canvas');c.width=1200;c.height=720;
    const g=c.getContext('2d');
    function gradient(top,end,colors){
        const grad=g.createLinearGradient(0,top,0,end);
        colors.forEach((color,i)=>grad.addColorStop(i/(colors.length-1),color));return grad;
    }
    function rect(x,y,w,h,color){g.fillStyle=color;g.fillRect(x,y,w,h);}
    function disk(x,y,r,color){g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,7);g.fill();}
    function shape(d,color){g.fillStyle=color;g.fill(new Path2D(d));}
    let seed=173;
    function random(){seed=(seed*16807)%2147483647;return seed/2147483647;}
    rect(0,0,1200,720,gradient(0,440,['#0a1235','#272d61','#745177','#e59576']));
    for(let i=0;i<240;i++)disk(random()*1200,random()*330,.35+random()*1.15,'#c5e1ff9c');
    for(let i=0;i<14;i++){
        const x=random()*1200,y=random()*230;
        rect(x-3,y,7,1,'#ffe5c4');rect(x,y-3,1,7,'#ffe5c4');
    }
    disk(848,144,59,'#fff3d9');
    for(const [x,y,r] of [[828,167,12],[865,115,7],[870,124,4],[842,181,6],[813,137,7]])disk(x,y,r,'#eddac67a');
    shape('M0 268 L147 171 221 227 309 196 366 244 460 185 545 254 719 326 878 239 960 298 1088 160 1200 246V450H0Z','#41406a');
    shape('M62 226L147 171 205 215 148 195 138 203 129 197Z M995 260L1088 160 1172 225 1100 197 1113 222 1084 200 1060 215 1063 203Z M388 231L460 185 507 223 465 205 442 213 439 204Z','#a290ab');
    shape('M0 276 L110 229 357 321 557 262 780 369 998 305 1200 244V455H0Z','#242e55');
    function pine(x,y,h,color){
        g.save();g.translate(x,y);g.scale(h/100,h/100);
        rect(-2,-40,4,40,color);
        shape('M0 -100 L-12 -68 -7 -70 -18 -48 -12 -50 -23 -27 -15 -32 -29 -9 0 -14 27 -9 15 -30 23 -28 10 -51 18 -47 6 -71 12 -69Z',color);
        g.restore();
    }
    for(let i=0;i<160;i++)pine(i*8,432,42+95*random()+Math.abs(i-89)*.7,'#182344');
    rect(0,425,1200,300,gradient(420,710,['#755876','#344373','#0c1a3b']));
    for(let i=0;i<800;i++){
        const y=426+random()*295;
        rect(random()*1200,y,random()*76,1+random()*2,i%2?'#141b4375':'#8497d12e');
        if(i<160)rect(840+(random()-.5)*(y-350)*.64,y,4+random()*36,1+random()*2,'#ffddad66');
    }
    shape('M0 402 Q236 377 542 446 L692 463 471 485 0 502Z','#101932');
    for(let i=0;i<12;i++)pine(55+i*47,434,145+random()*185,'#111b35');
    rect(203,332,300,111,'#4d3239');
    for(let i=0;i<11;i++)rect(203,337+10*i,300,3,'#302537');
    rect(388,234,26,79,'#2c2639');
    shape('M164 345L281 217H460L541 345Z','#18182c');
    shape('M192 349L282 246 368 349V444H192Z','#774537');
    for(let i=0;i<10;i++)rect(192,351+10*i,176,3,'#442738');
    shape('M166 347L281 211 463 211 480 232 290 229 393 346 366 350 281 246 192 351Z','#221d31');
    shape('M161 343L280 208 468 208 478 223 284 221 176 345Z','#aa90a1');
    shape('M280 221L389 341H533L536 348H382Z','#9c6971');
    rect(253,349,48,95,'#302134');disk(292,400,3,'#ffc051');
    for(const [x,y] of [[226,376],[332,376],[437,378],[281,306]]){
        rect(x-18,y-23,36,46,'#261d31');rect(x-14,y-19,28,38,'#ffda85');
        rect(x-2,y-20,4,40,'#603334');rect(x-14,y-2,28,4,'#663930');
    }
    rect(170,441,358,10,'#0d132c');
    shape('M0 485L111 507 176 487 452 562 672 670 878 642 1200 521V720H0Z','#09132a');
    pine(26,561,507,'#080f24');pine(112,530,295,'#0d142b');
    pine(1170,608,544,'#0b1228');pine(1080,637,367,'#0b142b');
    for(let i=0;i<125;i++)disk(random()*1100,620+random()*116,random()*16,'#081125');
    return c.toDataURL();
}
async function sample(){
    const data=nightScene();
    window.img1Data=window.imgData=data;window.name1=window.imgName='cabin.png';MakerAPI.run();
    for(let i=0;i<120 && document.getElementById('cvs').width!==1200;i++)await new Promise(r=>setTimeout(r,25));
    return {data};
}
app.whenReady().then(async()=>{
    const allowed=new Set(['effects/soft-glow-maker.html','studio/maker/maker-engine.js','studio/maker/maker-theme.css',
        'effects/soft-glow-engine.js','effects/effect-media.js']);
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
    await win.loadURL('https://test.invalid/effects/soft-glow-maker.html?soundSeconds=6');

    const {data}=await js('(()=>{'+nightScene.toString()+';return ('+sample.toString()+')()})()');
    const delay=ms=>new Promise(r=>setTimeout(r,ms));
    const mouse=async(type,at)=>{
        win.webContents.sendInputEvent({type,...at,button:'left',clickCount:1,modifiers:type==='mouseMove'?['leftButtonDown']:[]});
        await delay(65);
    };
    const config=()=>js("MakerAPI.getExportJSON().config");
    const click=id=>js("document.getElementById('"+id+"').click()");
    const input=(id,value)=>js("(()=>{let el=document.getElementById('"+id+"');el.value="+JSON.stringify(value)+";el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'))})()");

    const initial=await config();
    assert.equal(initial.duration,8);assert.equal(initial.lights[0].preset,'sunshine');
    await delay(200);
    const at=(u,v)=>js(`(()=>{const r=document.getElementById('surface').getBoundingClientRect();return {x:Math.round(r.x+r.width*${u}),y:Math.round(r.y+r.height*${v})}})()`);
    const tap=async(u,v)=>{const p=await at(u,v);await mouse('mouseDown',p);await mouse('mouseUp',p);};
    const center=selector=>js(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
    const drag=async(a,b)=>{await mouse('mouseDown',a);await mouse('mouseMove',b);await mouse('mouseUp',b);};
    await click('browse');
    assert.equal(await js("document.querySelectorAll('#samples button').length"),12);
    await js("document.querySelector('#samples [data-id=magic]').click()");
    const thumb=()=>js("document.getElementById('sampleView').toDataURL()");
    const a=await thumb();await delay(330);
    assert.ok(a!==await thumb());
    await click('applySample');assert.equal((await config()).lights[0].preset,'magic');
    await click('undo');assert.deepEqual(await config(),initial);
    await input('preset','moon');await tap(.707,.20);
    await drag(await at(.707-.43*.6,.20),await at(.707-.33*.6,.20));
    assert.ok(Math.abs((await config()).lights[0].size-33)<2);
    await input('animation','breathe');await input('power',80);
    await click('end');await tap(.6,.25);
    const one=(await config()).lights[0];
    assert.ok(Math.abs(one.end[0]-.6)<.004);
    await click('reverse');assert.deepEqual((await config()).lights[0].start,one.end);
    await click('undo');await click('redo');await click('undo');await click('resetPath');
    await input('lightName','Moon');
    await click('pick');await tap(.707,.2);
    assert.equal((await config()).lights[0].color,'#fff3d9','samples the original, not the glow');
    await click('undo');assert.equal((await config()).lights[0].color,'#96c9ff');
    await click('lock');const locked=await config();
    assert.ok(locked.lights[0].locked);
    await tap(.45,.48);assert.deepEqual(await config(),locked);
    await click('duplicate');
    const copy=(await config()).lights[1];
    assert.equal(copy.name,'Moon copy');assert.equal(copy.locked,false);
    await click('delete');await click('lock');
    await input('shape','beam');await input('angle',90);await input('spread',73);await input('softness',74);
    await drag(await at(.707,.53),await at(.55,.46));
    const aimed=(await config()).lights[0];
    assert.ok(Math.abs(aimed.angle-135)<3,'aim handle rotates the beam');
    await input('shape','round');await input('size',32);
    await input('spill',28);await input('flare',28);await click('reflect');
    await js("document.getElementById('extras').open=true");await delay(100);
    await drag(await at(.5,.65),await at(.5,.59));
    assert.equal((await config()).lights[0].waterline,59);
    await input('reach',34);await input('reflection',78);await input('shimmer',65);
    await js("document.getElementById('extras').open=false");
    await click('addLight');await input('preset','candle');await click('paint');await input('brush',6);
    for(const [x,y] of [[226,376],[332,376],[437,378],[281,306]])await tap(x/1200,y/720);
    assert.equal((await config()).lights[1].strokes.length,4);
    await click('independent');await input('lightName','Windows');
    await input('delay',.3);await input('length',7.2);await input('fadeIn',.7);await input('fadeOut',.6);
    await input('spill',37);
    assert.ok((await config()).lights[1].independent);
    assert.equal((await config()).lights[1].length,7.2);
    await click('addLight');await input('preset','fairy');await click('auto');
    assert.ok((await config()).lights[2].mask?.runs);
    await input('threshold',85);await input('power',77);
    await click('addLight');await input('preset','moon');await click('paint');
    await input('animation','shimmer');await input('brush',12);
    await drag(await at(.705,.64),await at(.705,.82));
    await click('protect');await click('smart');await input('brush',7);await tap(.706,.2);
    assert.ok((await config()).protect[0].mask?.runs);
    await click('smart');await tap(.2,.8);
    await input('darkness',23);
    await js("document.querySelector('#order button').click()");
    await click('addLight');await input('shape','rays');await input('spread',28);
    await tap(.362,.525);await input('angle',25);await input('size',42);
    await input('power',52);await input('lightName','Cabin rays');
    const cfg=await config();
    assert.equal(cfg.lights.length,5);
    assert.equal(cfg.lights[4].shape,'rays');
    const frame=()=>js("document.getElementById('cvs').toDataURL()");
    await click('hide');assert.deepEqual(await config(),cfg);
    await input('scrub',1.8);const hidden=await frame();
    await click('hide');await click('solo');assert.deepEqual(await config(),cfg);
    await input('scrub',1.8);assert.ok(hidden!==await frame());
    await click('solo');
    if(process.env.GLOW_SCREENSHOT){
        win.webContents.invalidate();await delay(380);await win.webContents.capturePage();await delay(170);
        fs.writeFileSync(process.env.GLOW_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    await js('MakerAPI.loadEditConfig('+JSON.stringify(cfg)+')');
    assert.deepEqual(await config(),cfg);
    await click('previewBtn');await delay(500);await click('previewBtn');
    const pixels=()=>js("document.getElementById('cvs').toDataURL()");
    const before=await pixels(),compare=await center('#compare');
    await mouse('mouseDown',compare);const view=await pixels();
    assert.ok(view!==before,'hold gives original');await mouse('mouseUp',compare);
    assert.ok(await pixels()===before,'release restores frame');
    const times=[0,.52,1.37,4.25,8,8.52],frames=[];
    for(const time of times){await input('scrub',time%8);frames.push(await pixels());}
    assert.ok(frames[0]!==frames[1]&&frames[0]===frames[4],'motion and loop');
    const measured=await js(`(async()=>{
        const {mount,lightPresets}=await import('/effects/soft-glow-engine.js');
        const cfg=MakerAPI.getExportJSON().config;
        const original=new Image();original.src=window.img1Data;await original.decode();
        const preloadedImages=new Map([[cfg.imgSrc,original]]);
        function test(force){
            const c=document.createElement('canvas'),g=c.getContext('2d');
            const get=HTMLCanvasElement.prototype.getContext;
            if(force)HTMLCanvasElement.prototype.getContext=function(k,...args){return k==='webgl'?null:get.call(this,k,...args)};
            let stop;
            try{stop=mount(c,g,{...cfg,lightPreview:true,preloadedImages});}finally{HTMLCanvasElement.prototype.getContext=get;}
            const read=(x,y)=>g.getImageData(x,y,1,1).data.join(',');
            stop.paint(-1);const moon=read(847,144),shore=read(240,576),sky=read(791,99),windowLight=read(446,395);
            stop.paint(.52);
            const stats={renderer:stop.renderer(),fixed:moon===read(847,144)&&shore===read(240,576),
                sky:sky!==read(791,99),candle:windowLight!==read(446,395)};
            stop.update({...cfg,seamless:false,fade:.8});stop.paint(8);
            if(sky!==read(791,99))throw Error('Lights did not fade');
            const seen=new Set();
            for(const preset of Object.keys(lightPresets)){
                stop.update({...cfg,lights:[{preset}]});stop.paint(.67);
                seen.add(g.getImageData(550,312,80,80).data.join(','));
            }
            stats.distinct=seen.size;
            const render=(options,x,y,t=.74)=>{
                stop.update({duration:8,lights:[options]});stop.paint(t);
                return read(x,y);
            };
            const spot={size:30,power:100,start:[.5,.5],angle:0};
            const shapes=new Set(['round','star','beam','rays'].map(shape=>render({...spot,shape},710,360)));
            if(shapes.size!==4)throw Error('Shape profiles are indistinguishable '+shapes.size);
            if(render({...spot,shape:'beam'},710,360)===render({...spot,shape:'beam',angle:180},710,360))throw Error('Beam direction');
            if(render(spot,835,360)===render({...spot,spill:100},835,360))throw Error('Spill');
            if(render(spot,762,360)===render({...spot,flare:100},762,360))throw Error('Flare');
            const reflected={...spot,reflection:100,waterline:64,reach:30,shimmer:90};
            if(render(spot,600,494)===render(reflected,600,494))throw Error('Reflection');
            if(render(reflected,600,494,0)===render(reflected,600,494,1.2))throw Error('Shimmer');
            if(render({...reflected,shimmer:0},600,494,0)!==render({...reflected,shimmer:0},600,494,1.2))throw Error('Still water');
            const marks={...cfg.lights[1],delay:0,fadeIn:0,length:0};
            if(render(marks,435,374)===render({...marks,independent:false},435,374))throw Error('Independent flicker');
            if(render({...marks,delay:3},435,374)!==render({...marks,power:0},435,374))throw Error('Early illumination');
            stop();stop();return stats;
        }
        return [test(false),test(true)];
    })()`);
    console.log(JSON.stringify(measured));
    for(const m of measured){assert.ok(m.sky&&m.fixed&&m.candle);assert.equal(m.distinct,12);}
    assert.equal(measured[1].renderer,'Canvas');
    fs.mkdirSync(path.join(temp,'img'));
    fs.writeFileSync(path.join(temp,'img','cabin.png'),Buffer.from(data.split(',')[1],'base64'));
    const flow={schemaVersion:2,slides:[{background:{effect:{engine:'soft-glow',config:cfg}}}]};
    const html=buildPortablePlayerHtml(root,flow);
    const engineScript=html.match(/<script>([\s\S]*?)<\/script>/)[0];
    const file=path.join(temp,'local.html');
    fs.writeFileSync(file,'<!doctype html><body style="margin:0"><canvas></canvas>'+engineScript);
    await win.loadFile(file);
    const playback=await js(`(async()=>{
        const img=new Image();img.src='img/cabin.png';await img.decode();
        const config=PLAYER_BOOTSTRAP.flowData.slides[0].background.effect.config;
        const canvas=document.querySelector('canvas'),g=canvas.getContext('2d');
        const mount=PLAYER_BOOTSTRAP.inlineEngines['soft-glow'].mount;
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
    await win.loadURL('https://test.invalid/effects/soft-glow-maker.html');
    assert.ok(await js('!!window.MakerAPI'));
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('GLOW_OFFLINE_OK');
    win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
