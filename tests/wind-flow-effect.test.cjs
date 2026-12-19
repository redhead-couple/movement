const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { loadEffectEngineSource } = require('./helpers/effect-engine-source.cjs');

const applicationRoot = path.resolve(__dirname, '..');
const enginePath = path.join(applicationRoot, 'effects', 'wave-engine.js');


function engine(){
  return vm.runInNewContext(loadEffectEngineSource(enginePath)+
    ';({windConfig,windArea,windPresets,windDirection,makeField,configure,displace,gustEnvelope,protectEdges})');
}

test('Wind & Flow normalizes limits and directions and fits the narration window',()=>{
  const {windConfig,windArea,windPresets,windDirection,makeField}=engine();
  const c=windConfig({duration:10,plannerDuration:32,anchors:Array(200).fill([-1,4]),
    freeze:Array(300).fill({points:[[.1,.1]]}),areas:Array(25).fill({strength:999,speed:-5,softness:110,
      strokes:Array(63).fill({points:Array(201).fill([2,.4])})})});
  assert.equal(c.duration,32000);assert.equal(c.areas.length,6);
  assert.equal(c.anchors.length,32);assert.equal(c.freeze.length,60);
  assert.equal(c.areas[0].strokes.length,60);assert.equal(c.areas[0].strokes[0].points.length,200);
  assert.equal(c.areas[0].speed,10);assert.equal(c.areas[0].strength,100);assert.equal(c.areas[0].softness,100);
  assert.equal(Object.keys(windPresets).length,12);
  assert.ok(makeField(4096,270).vertices.length/7<65535);
  const area=windArea({preset:'smoke',arrow:[[0,0],[1,1]]});
  assert.equal(area.flow,true);
  const [dx,dy]=windDirection(area,12,9);
  assert.equal(dx,.8);assert.equal(dy,.6);
  assert.equal(windDirection({...area,reverse:true},12,9)[0],-.8);
});

test('directional motion, fixed roots, gust seeds and seamless cycle boundaries',()=>{
  const {windConfig,makeField,configure,displace,gustEnvelope}=engine();
  const cfg=windConfig({duration:8000,areas:[{preset:'trees'}]});
  const f=makeField(200,150);
  const layer={left:0,right:1,top:0,bottom:1,ids:[0,f.vertices.length-7],weights:[1,1]};
  const frame=t=>{displace(f,[layer],cfg,t);return f.vertices.slice();};
  configure(f,[layer],cfg);
  const first=frame(0),mid=frame(.45);
  assert.notEqual(first[2],mid[2]);
  assert.equal(mid.at(-5),0);
  const last=frame(8);
  assert.ok(first.every((x,i)=>Math.abs(x-last[i])<.0001));
  const a=gustEnvelope(layer,.27);
  cfg.areas[0].seed++;
  configure(f,[layer],cfg);
  assert.notEqual(gustEnvelope(layer,.27),a);
  cfg.seamless=false;configure(f,[layer],cfg);
  assert.equal(Math.abs(frame(8)[2]),0);
});
test('curves bend the field, multiple guides blend, and a ramp follows reversal',()=>{
  const {windConfig,makeField,configure}=engine();
  const cfg=windConfig({areas:[{preset:'clouds',arrow:[[0,.5],[1,.5]],bend:[.5,.15],ramp:true}]});
  const f=makeField(300,150);
  const row=Math.floor(f.rows/2)*7*(f.cols+1);
  const l={left:0,right:1,top:0,bottom:1,ids:[row,row+f.cols*7,(f.vertices.length-7)-f.cols*7],weights:[1,1,1]};
  configure(f,[l],cfg);
  assert.ok(l.directions[1]<-.5&&l.directions[3]>.5);
  assert.ok(l.coords[0]<l.coords[3]);
  cfg.areas[0].reverse=true;
  configure(f,[l],cfg);
  assert.ok(l.directions[1]>.5&&l.directions[3]<-.5);
  assert.ok(l.coords[0]>l.coords[3]);
  const multi=windConfig({areas:[{arrow:[[0,0],[1,0]],paths:Array(12).fill({arrow:[[1,1],[0,1]]})}]});
  assert.equal(multi.areas[0].paths.length,7);
  l.ids[0]=0;
  configure(f,[l],multi);
  assert.ok(l.directions[0]>.7&&l.directions[4]<-.7);
});

test('distortion protection limits both flow samples near fixed pixels and boundaries',()=>{
  const {makeField,protectEdges}=engine(),f=makeField(150,150);
  const v=f.vertices,center=7*(25*(f.cols+1)+25);
  f.clearance=new Float32Array(v.length/7).fill(Infinity);
  f.clearance[center/7]=2;
  for(let j=0;j<v.length;j+=7){v[j+2]=-500;v[j+3]=-500;v[j+4]=500;v[j+5]=500;}
  protectEdges(f);
  assert.equal(Math.abs(v[2]),0);assert.equal(Math.abs(v.at(-3)),0);
  assert.ok(Math.hypot(v[center+2],v[center+3])<1.3);
  assert.ok(Math.hypot(v[center+4],v[center+5])<1.3);
});

test('Wind & Flow gestures, large images and portable playback without network access', {
    skip: process.env.MOVEMENT_TEST_WIND_BROWSER !== '1'
}, () => {
    const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/wind-browser.cjs')],
        {env, encoding:'utf8', windowsHide:true, timeout:90000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/WIND_OFFLINE_OK/);
});

test('Wind & Flow opens in the desktop hub, uses slide length plus two seconds and reopens after Apply', {
    skip:process.env.MOVEMENT_TEST_WIND_BROWSER!=='1'
},()=>{
    const fixture=path.join(require('node:os').tmpdir(),'movement-wind-'+Date.now());
    const env={...process.env,MOVEMENT_WIND_FIXTURE:fixture};delete env.ELECTRON_RUN_AS_NODE;
    const result=spawnSync(require('electron'),[path.join(__dirname,'fixtures/wind-hub.cjs')],
        {env,encoding:'utf8',windowsHide:true,timeout:60000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/WIND_HUB_OK/);
});
