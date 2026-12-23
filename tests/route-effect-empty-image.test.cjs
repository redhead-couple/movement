const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),vm=require('node:vm');
const {loadEffectEngineSource}=require('./helpers/effect-engine-source.cjs');
test('Route previews safely before an image is selected and cancels its frame on close',()=>{
 const frames=new Map();let next=0,fills=0,draws=0;
 const box={performance:{now:()=>0},requestAnimationFrame:fn=>{frames.set(++next,fn);return next;},cancelAnimationFrame:id=>frames.delete(id)};
 vm.runInNewContext(loadEffectEngineSource(path.resolve(__dirname,'../effects/route-engine.js'))+'\nglobalThis.start=plannerUntimedMount;',box);
 const canvas={width:320,height:180},ctx={clearRect(){},fillRect(){fills++;},drawImage(){draws++;},save(){},restore(){},fillText(){}};
 const stop=box.start(canvas,ctx,{imgSrc:'',count:2});
 for(const time of [16,32]){const batch=[...frames.values()];frames.clear();for(const fn of batch)assert.doesNotThrow(()=>fn(time));}
 assert.equal(fills,2);assert.equal(draws,0);assert.equal(frames.size,1);stop();assert.equal(frames.size,0);
});
