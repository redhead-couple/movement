const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict'),test=require('node:test'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),source=fs.readFileSync(path.join(root,'studio/editor/interactive-links-editor.js'),'utf8');
const pattern=/^slide-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
function context(api){const h={crypto:api,state:{slides:[]}};vm.createContext(h);vm.runInContext(source,h);return h;}
test('secure contexts keep using native randomUUID',()=>{const h=context({randomUUID:()=> '01234567-89ab-4cde-8fab-0123456789ab',getRandomValues:()=>{throw Error('Fallback should not run')}});assert.equal(h.newSlideLinkId(),'slide-01234567-89ab-4cde-8fab-0123456789ab');});
test('HTTP fallback generates distinct UUIDv4 IDs using getRandomValues',()=>{const h=context({getRandomValues:crypto.webcrypto.getRandomValues.bind(crypto.webcrypto)});const ids=Array.from({length:256},()=>h.newSlideLinkId());ids.forEach(id=>assert.match(id,pattern));assert.equal(new Set(ids).size,ids.length);});
test('HTTP fallback preserves existing IDs and leaves assigned targets stable',()=>{const h=context({getRandomValues:crypto.webcrypto.getRandomValues.bind(crypto.webcrypto)});h.state.slides=[{id:'old-slide'},{text:'no id'}];h.ensureSlideLinkIds();const ids=h.state.slides.map(s=>s.id);assert.equal(ids[0],'old-slide');assert.match(ids[1],pattern);h.ensureSlideLinkIds();assert.deepEqual(h.state.slides.map(s=>s.id),ids);});
test('authenticated clean HTTP route supports fresh Foreground Text entry with no preexisting slide IDs',{skip:process.env.MOVEMENT_TEST_HTTP_TEXT_ENTRY!=='1',timeout:120000},()=>{
 const dir=process.env.MOVEMENT_HTTP_TEXT_FIXTURE||path.join(os.tmpdir(),'movement-http-text-'+crypto.randomUUID());
 const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/online-http-text-entry.cjs')],{cwd:root,windowsHide:true,encoding:'utf8',timeout:110000,env:{...process.env,ELECTRON_RUN_AS_NODE:undefined,MOVEMENT_SOURCE_ROOT:root,MOVEMENT_HTTP_TEXT_FIXTURE:dir,MOVEMENT_EXPECT_HTTP_TEXT_BUG:'0'}});
 assert.equal(result.status,0,result.stdout+result.stderr);assert.match(result.stdout,/HTTP_TEXT_ENTRY_OK/);
 const report=JSON.parse(fs.readFileSync(path.join(dir,'report.json'),'utf8'));assert.equal(report.environment.secure,false);assert.equal(report.environment.randomUUID,'undefined');assert.deepEqual(report.errors,[]);console.log('HTTP route acceptance:',report.cases.length,'groups;',dir);
});
