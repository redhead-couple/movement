// Exercise actual stacked canvases, including project media loaded from another origin.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {app, BrowserWindow, dialog} = require('electron');
const {buildPortablePlayerHtml} = require('../../desktop/services/portable-project-service.cjs');
const root = path.resolve(__dirname, '../..');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'movement-frame-layers-'));
for (const key of ['userData','downloads','documents']) {
    const dir = path.join(temp,key);
    fs.mkdirSync(dir);
    app.setPath(key,dir);
}
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.getAppPath = () => root;
app.getVersion = () => require('../../package.json').version;
Object.defineProperty(app,'isPackaged',{value:true});
const storage = require('../../desktop/services/storage-location-service.cjs');
const workspaces = path.join(temp,'workspaces');
storage.resolvePortableStorageRoot = storage.resolvePackagedStorageRoot = () => workspaces;
const errors = [];
dialog.showErrorBox = (title,message) => errors.push(title+' '+message);
app.on('browser-window-created',(_,win)=>win.on('show',()=>win.hide()));
app.on('web-contents-created',(_,contents)=>{
    contents.setBackgroundThrottling(false);
    contents.on('console-message',e=>{if(e.level==='error') errors.push(e.message);});
});
const js = (win,code) => win.webContents.executeJavaScript(code,true);
const wait = ms => new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=8000) {
    const end = Date.now()+timeout;
    do {
        const result = await fn();
        if (result) return result;
        await wait(40);
    } while(Date.now()<end);
    throw Error(label+' '+errors.join('\n'));
}
const find = url => until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes(url)),url);

// Inspect the rendered stack without requiring pixel access to project images in JS.
async function checkStack(win,selector,name) {
    const rect = await until(()=>js(win,`(() => {
        const frame = '${name}'==='preview' ? document.getElementById('playback-iframe') : null;
        const doc = frame?.contentDocument || document;
        if (doc.getElementById('introScreen')?.offsetWidth) return null;
        const layers = [...doc.querySelectorAll('${selector}')].filter(c=>c.getBoundingClientRect().width);
        if(layers.length!==2 || !layers.every(c=>c.width===640 && c.height===480)) return null;
        const {x,y,width,height} = layers[0].getBoundingClientRect();
        const outer = frame?.getBoundingClientRect();
        return {x:Math.ceil(x+(outer?.x||0)),y:Math.ceil(y+(outer?.y||0)),width:Math.floor(width),height:Math.floor(height)};
    })()`), name+' stage dimensions');
    // The red layer finishes at 0.5 s. Check its endpoint while blue is moving.
    if (name!=='editor') await wait(850);
    await until(async()=>{
        const image = (await win.webContents.capturePage(rect)).resize({width:320});
        fs.writeFileSync(path.join(temp,name+'.png'),image.toPNG());
        const pixels = image.toBitmap();
        let red=0, blue=0, green=0;
        for(let i=0;i<pixels.length;i+=4) {
            const b=pixels[i],g=pixels[i+1],r=pixels[i+2];
            if(r>g+75 && r>b+75 && (name==='editor' || (i/4)%320>102)) red++;
            if(b>g+75 && b>r+75) blue++;
            if(g>r+75 && g>b+75) green++;
        }
        return red>60 && blue>60 && green>1000;
    }, name+' missing red or blue pose or green background in '+temp,3000);
}
require('../../desktop/main.cjs');
app.whenReady().then(async()=>{
    console.log('Frame fixture '+temp);
    const library = await find('/shared/frontend/index.html');
    const workspace = await js(library,"movementDesktop.createWorkspace('Frames')");
    const dir = path.join(workspaces,'Frames','layers');
    fs.mkdirSync(path.join(dir,'img'),{recursive:true});
    const assets = await js(library,`['green','yellow','red','blue'].map(color=>{
        const c=document.createElement('canvas');
        c.width=color==='green'?640:100; c.height=color==='green'?480:100;
        const g=c.getContext('2d');g.fillStyle=color;g.fillRect(0,0,c.width,c.height);
        return [color,c.toDataURL()];
    })`);
    for(const [name,url] of assets) fs.writeFileSync(path.join(dir,'img',name+'.png'),Buffer.from(url.split(',')[1],'base64'));
    const foregroundLayers = ['red','blue'].map((name,i)=>({src:'yellow.png',effect:{
        engine:'frame-animation',config:{imgSrc:i ? 'img/yellow.png' : '',frames:['img/'+name+'.png'],
            startX:i ? .8 : .2,endX:i ? .6 : .4,startY:.5,endY:.5,startSize:.2,endSize:.2,
            travelDuration:i?4:.5,loops:i?0:1,keepLastFrame:!i,startDelay:i*.3}
    }}));
    const flow = {schemaVersion:2,title:'Frame layers',openingImage:'green.png',slides:[
        {background:{src:'green.png'},foregroundLayers,transition:'none',seconds:30}
    ]};
    fs.writeFileSync(path.join(dir,'flow.json'),JSON.stringify(flow));
    await js(library,`movementDesktop.openProjectEditor(${JSON.stringify(workspace.id)},'layers')`);
    const editor = await find('/studio/editor/json-maker.html');
    await checkStack(editor,'.preview-box canvas.preview-fg-layer','editor');
    await js(editor,"openEffectInHub('fg:1')");
    await until(()=>js(editor,`(() => {
        const maker = document.getElementById('effects-iframe')?.contentDocument?.getElementById('toolFrame')?.contentWindow;
        return maker?.MakerAPI && maker.document.getElementById('cvs').width===640
            && !maker.document.getElementById('referenceHint').hidden
            && maker.document.getElementById('backgroundCamera').hidden
            && maker.MakerAPI.getExportJSON().config.imgSrc==='img/yellow.png';
    })()`),'maker uses the slide reference without exporting it');
    await js(editor,'closeEffectsHub(true)');
    await js(editor,'openPlaybackModal({startSlide:0,autoPlay:1})');
    await checkStack(editor,'canvas.layer-fg','preview');
    await js(editor,'closePlaybackModal()');
    await js(library,`movementDesktop.openProjectPlayer(${JSON.stringify(workspace.id)},'layers')`);
    const player = await find('/studio/player/local-player.html');
    fs.writeFileSync(path.join(dir,'player.html'),buildPortablePlayerHtml(root,flow));
    const portable = new BrowserWindow({show:false,width:1200,height:800,webPreferences:{backgroundThrottling:false}});
    await portable.loadFile(path.join(dir,'player.html'));
    for(const [win,name] of [[player,'desktop'],[portable,'portable']]) {
        await until(()=>js(win,"!!window.timelinePlayer?.ready"),name+' initialized');
        await js(win,"window.timelinePlayer.ready.then(()=>document.getElementById('startBtn').click())");
        await checkStack(win,'canvas.layer-fg',name);
    }
    assert.deepEqual(errors,[]);
    console.log('Frame layers passed');
    app.exit(0);
}).catch(error=>{console.error(error,errors);app.exit(1);});
