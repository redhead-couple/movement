// Offline browser coverage for local image masking and the embedded player.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {app,BrowserWindow,session} = require('electron');
const {buildPortablePlayerHtml} = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname,'../..');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'movement-transform-offline-'));
app.setPath('userData',temp);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');
async function sample() {
    const c=document.createElement('canvas');
    c.width=600;c.height=660;
    const g=c.getContext('2d');
    g.fillStyle='#32ff54';g.fillRect(0,0,600,660);
    const oval=(x,y,rx,ry,color)=>{
        g.fillStyle=color;g.beginPath();g.ellipse(x,y,rx,ry,0,0,Math.PI*2);g.fill();
    };
    g.strokeStyle='#42283e';g.lineWidth=7;
    for(const x of [150,450]) {
        g.beginPath();g.moveTo(x,375);g.lineTo(300+(x-300)*.28,563);g.stroke();
    }
    g.fillStyle='#945230';g.fillRect(235,548,130,81);
    g.fillStyle='#edaf58';g.fillRect(226,540,148,25);
    oval(300,258,228,230,'#cf3a4d');
    oval(300,258,177,230,'#ffdf94');
    oval(300,258,107,230,'#f04f54');
    oval(300,258,48,230,'#ff9949');
    const data=c.toDataURL();
    g.fillStyle='#8bc5ed';g.fillRect(0,0,600,660);
    for(const [x,y] of [[30,110],[520,290],[80,470]]) {
        for(let i=0;i<3;i++) oval(x+40*i,y,50,i===1?30:16,'#f3fbff');
    }
    const sky=c.toDataURL();
    window.getMakerPreviewBackground=()=>({src:sky});
    window.img1Data=data;window.name1='balloon.png';
    window.MakerAPI.loadEditConfig({stageWidth:1000,stageHeight:700,fit:'contain',width:58,height:72,rotation:-12,
        outline:true,outlineWidth:7,shadow:true,shadowDistance:18,shadowSoftness:20,shadowDarkness:.38,removeBackground:true,keyColor:'#32ff54'});
    const $=id=>document.getElementById(id);
    for(let i=0;i<100 && $('rotate-handle').hidden;i++) await new Promise(r=>setTimeout(r,20));
    const appearance=$('shadow').closest('details');
    appearance.open=true;
    const cfg=window.MakerAPI.getExportJSON().config;
    return {data,cfg};
}

app.whenReady().then(async()=>{
    const allowed=new Set(['effects/transform-maker.html','studio/maker/maker-engine.js','studio/maker/maker-theme.css',
        'studio/maker/transform-preview.js','effects/transform-engine.js','effects/effect-media.js']);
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
    await win.loadURL('https://test.invalid/effects/transform-maker.html');
    const {data,cfg}=await js('('+sample.toString()+')()');
    assert.equal(cfg.removeBackground,true);
    assert.equal(await js("document.querySelector('#cvs').getContext('2d').getImageData(500,350,1,1).data[3]"),255);
    if(process.env.TRANSFORM_SCREENSHOT){
        await new Promise(resolve=>setTimeout(resolve,300));
        fs.writeFileSync(process.env.TRANSFORM_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    fs.mkdirSync(path.join(temp,'img'));
    fs.writeFileSync(path.join(temp,'img','balloon.png'),Buffer.from(data.split(',')[1],'base64'));
    const flow={schemaVersion:2,slides:[{foregroundLayers:[{effect:{engine:'transform',config:cfg}}]}]};
    const html=buildPortablePlayerHtml(root,flow);
    const engineScript=html.match(/<script>([\s\S]*?)<\/script>/)[0];
    const file=path.join(temp,'local.html');
    fs.writeFileSync(file,'<!doctype html><body style="margin:0;background:#112233"><canvas></canvas>'+engineScript);
    await win.loadFile(file);
    await js(`(async()=>{
        const img=new Image(); img.src='img/balloon.png'; await img.decode();
        const config=PLAYER_BOOTSTRAP.flowData.slides[0].foregroundLayers[0].effect.config;
        const canvas=document.querySelector('canvas'),g=canvas.getContext('2d');
        window.paint=()=>PLAYER_BOOTSTRAP.inlineEngines.transform.mount(canvas,g,{
            ...config,stageWidth:600,stageHeight:660,rotation:0,width:100,height:100,
            outlineColor:'#ffffff',outlineWidth:7,shadow:false,preloadedImages:new Map([[config.imgSrc,img]])
        });
        window.stopDrawing=paint();
    })()`);
    const pixel=async(x,y)=>{
        const bitmap=(await win.webContents.capturePage({x,y,width:1,height:1})).toBitmap();
        return [bitmap[2],bitmap[1],bitmap[0]];
    };
    async function checkColors(label) {
        await new Promise(resolve=>setTimeout(resolve,150));
        assert.deepEqual(await pixel(10,10),[17,34,51],label+' background');
        const center=await pixel(300,258);
        assert.ok(center.every((v,i)=>Math.abs(v-[255,153,73][i])<=1),label+' subject '+center);
        assert.deepEqual(await pixel(300,24),[255,255,255],label+' outline');
    }
    await checkColors('file');
    // Exercise the restricted-pixel path even on builds with readable file URLs.
    await js(`stopDrawing();const read=CanvasRenderingContext2D.prototype.getImageData;
        CanvasRenderingContext2D.prototype.getImageData=()=>{throw new DOMException('Local file','SecurityError')};
        try { window.stopDrawing=paint(); } finally {CanvasRenderingContext2D.prototype.getImageData=read;} true;`);
    await checkColors('protected');
    await js('stopDrawing()');
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log('TRANSFORM_OFFLINE_OK');
    win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
