const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const source=fs.readFileSync(path.join(__dirname,'../studio/editor/json-maker-logic.js'),'utf8');
function runtime(desktop=false,project=''){
 const h={File:class {},DESKTOP_MODE:desktop,isDirectAssetUrl:s=>typeof s==='string'&&(/^[a-z][a-z0-9+.-]*:/i.test(s)||s.startsWith('/')),buildProjectAssetUrl:s=>project?project+s:'',getLocalAssetUrl:()=>'',getObjectUrl:s=>'/media.php?p=owner/test/img/'+s.replace(/^img\//,''),guessMediaFolder:s=>s.startsWith('audio/')?'audio':'img'};
 vm.createContext(h);vm.runInContext(source.slice(source.indexOf('function getRuntimeMediaRef('),source.indexOf('function generateRuntimePreviewJSON(')),h);return h;
}
test('online effect runtime resolves primary, secondary and nested images without changing saved references',()=>{
 const h=runtime(),effect={engine:'appear',config:{imgSrc:'img/a.png',imgSrc2:'b.webp',images:['img/a.png','img/b.png'],nested:{image:'img/c.png'},url:'https://example.test/image.png',text:'unchanged'}};
 const before=JSON.stringify(effect),out=h.normalizeRuntimeEffect(effect);
 assert.equal(out.config.imgSrc,'/media.php?p=owner/test/img/a.png');assert.equal(out.config.imgSrc2,'/media.php?p=owner/test/img/b.webp');assert.equal(out.config.images[1],'/media.php?p=owner/test/img/b.png');assert.equal(out.config.nested.image,'/media.php?p=owner/test/img/c.png');assert.equal(out.config.url,effect.config.url);assert.equal(out.config.text,'unchanged');assert.equal(JSON.stringify(effect),before);
});
test('runtime image fallback preserves desktop, direct assets, local assets and non-image references',()=>{
 const desktop=runtime(true);assert.equal(desktop.getRuntimeMediaRef('img/a.png','img'),'img/a.png');
 const project=runtime(true,'movement-project://fixture/');assert.equal(project.getRuntimeMediaRef('img/a.png','img'),'movement-project://fixture/img/a.png');
 const online=runtime();online.getLocalAssetUrl=()=> 'blob:local';assert.equal(online.getRuntimeMediaRef('img/a.png','img'),'blob:local');online.getLocalAssetUrl=()=>'';
 assert.equal(online.getRuntimeMediaRef('/media.php?p=owner/a.png','img'),'/media.php?p=owner/a.png');assert.equal(online.getRuntimeMediaRef('audio/a.mp3','audio'),'audio/a.mp3');
});
