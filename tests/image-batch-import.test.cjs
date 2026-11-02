const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const helper = require('../studio/maker/image-import.js');
const { createWorkspaceService } = require('../desktop/services/workspace-service.cjs');
const { createImageImportPreview } = require('../desktop/services/image-import-preview.cjs');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');

test('native preview falls back to immutable browser image data for WebP, without accepting unknown types', () => {
  const unsupported={createFromBuffer:()=>({isEmpty:()=>true})},bytes=Buffer.from('RIFF-test-WEBP');
  assert.equal(createImageImportPreview(unsupported,bytes,'frame.webp'),'data:image/webp;base64,'+bytes.toString('base64'));
  assert.equal(createImageImportPreview(unsupported,bytes,'frame.AVIF'),'data:image/avif;base64,'+bytes.toString('base64'));
  assert.throws(()=>createImageImportPreview(unsupported,bytes,'unsafe.html'),/Unsupported/);
  const supported={createFromBuffer:()=>({isEmpty:()=>false,resize:()=>({toDataURL:()=> 'data:image/png;base64,thumbnail'})})};
  assert.equal(createImageImportPreview(supported,png,'frame.png'),'data:image/png;base64,thumbnail');
});

test('ordinary selected images bypass review; gaps and corrupt exclusions do not block import', () => {
  const items = ['f10.png','f2.png','f1.png'].map(name=>({name,filename:name}));
  assert.equal(helper.needsReview(items), false);
  assert.equal(helper.needsReview(items,{frames:true}), false);
  assert.equal(helper.needsReview([...items,{name:'broken.png',error:'Cannot decode'}],{frames:true}), false);
  assert.match(helper.resultMessage([{name:'broken.png',error:'Cannot decode'}],3,{frames:true,names:items.map(i=>i.name)}),/Skipped broken.png/);
  assert.match(helper.resultMessage(items,3,{frames:true,names:items.map(i=>i.name)}),/Missing numbers/);
});

test('conflicts, ambiguous frames and project suggestions still require an explicit decision', () => {
  const item=name=>({name,filename:name});
  assert.equal(helper.needsReview([{...item('f1.png'),collision:true}]),true);
  assert.equal(helper.needsReview([item('f1.png'),{...item('f2.png'),suggested:true}],{frames:true}),true);
  assert.equal(helper.needsReview([item('f1.png'),item('f01.png')],{frames:true}),true);
  assert.equal(helper.needsReview([item('f1.png'),item('other2.png')],{frames:true}),true);
  assert.equal(helper.needsReview([item('f1.png')],{frames:true,existing:['f1.png']}),true);
  assert.equal(helper.needsReview([item('f1.png'),item('other2.png')]),false);
});

test('automatic import decodes files, skips failures and returns numeric order without creating a dialog', async () => {
  const previous=global.Image;
  global.Image=class { set src(value){queueMicrotask(()=>{this.naturalWidth=this.naturalHeight=12;value==='bad'?this.onerror():this.onload();});} };
  try {
    const items=['f10.png','f2.png','f1.png'].map(name=>({name,filename:name,url:'ok'}));
    items.push({name:'broken.png',url:'bad'});
    const result=await helper.review(items,{frames:true});
    assert.equal(result.mode,'append');assert.deepEqual(result.items.map(i=>i.name),['f1.png','f2.png','f10.png']);
    const empty=await helper.review([{name:'broken.png',url:'bad'}]);assert.deepEqual(empty.items,[]);
  } finally {if(previous===undefined)delete global.Image;else global.Image=previous;}
});

test('natural ordering is numeric, deterministic and does not lose precision', () => {
  assert.deepEqual(['f10.png','f2.png','f1.png'].sort(helper.naturalCompare), ['f1.png','f2.png','f10.png']);
  assert.ok(helper.naturalCompare('f9007199254740992.png', 'f9007199254740993.png') < 0);
  assert.ok(helper.naturalCompare('scene2_frame9.png','scene10_frame1.png') < 0);
  assert.deepEqual(['f1.png','f01.png'].sort(helper.naturalCompare), ['f01.png','f1.png']);
});
test('sequence matching never widens prefix or extension and exposes gaps and ambiguity', () => {
  assert.equal(helper.sameSequence('walk1.png','walk10.png'), true);
  for (const other of ['walk2.jpg','Walk2.png','other2.png','walk2_final.png']) assert.equal(helper.sameSequence('walk1.png',other), false);
  assert.match(helper.warnings(['walk1.png','walk3.png']).join(' '), /Missing numbers 2–2/);
  assert.match(helper.warnings(['walk01.png','walk1.png']).join(' '), /Duplicate frame number/);
  assert.match(helper.warnings(['walk1.png','other2.png']).join(' '), /Different naming groups/);
  assert.match(helper.warnings(['walk1.png','Walk1.png']).join(' '), /Repeated filename/);
});
test('portable destination names preserve originals and reserve all batch collisions', () => {
  const occupied = new Set(['walk1.png', 'walk1-copy-2.png']);
  assert.equal(helper.reserveName('Walk1.png',occupied),'Walk1-copy-3.png');
  assert.equal(helper.reserveName('walk1.png',occupied),'walk1-copy-4.png');
  assert.equal(helper.reserveName('a.png',occupied),'a.png');
});

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'movement-image-batch-'));
  t.after(() => { assert.equal(path.dirname(dir),path.resolve(os.tmpdir())); assert.ok(path.basename(dir).startsWith('movement-image-batch-')); fs.rmSync(dir,{recursive:true,force:true}); });
  const project = path.join(dir,'workspaces','Trial','story'); fs.mkdirSync(path.join(project,'img'),{recursive:true});
  const flow = JSON.stringify({schemaVersion:2,title:'Existing',slides:[{background:{src:'old.png'},foregroundLayers:[]}]});
  fs.writeFileSync(path.join(project,'flow.json'),flow); fs.writeFileSync(path.join(project,'img','old.png'),png);
  fs.mkdirSync(path.join(dir,'selected')); fs.mkdirSync(path.join(dir,'examples'));
  const service = createWorkspaceService({storageRoot:path.join(dir,'workspaces'),examplesRoot:path.join(dir,'examples')});
  const ws = service.listWorkspaces().find(w=>w.name==='Trial');
  const pick = (name,bytes=png) => {const p=path.join(dir,'selected',name);fs.writeFileSync(p,bytes);return p;};
  const prepare = paths => service.prepareImageImport(7,ws.id,'story',paths,bytes=>bytes.length > 8 ? 'data:image/png;base64,'+png.toString('base64') : '');
  return {dir,project,flow,service,ws,pick,prepare};
}
test('prepare/cancel never creates project files; only chosen images are committed, without assignments', t => {
  const f=fixture(t);const batch=f.prepare([f.pick('f10.png'),f.pick('f2.png'),f.pick('f1.png')]);
  assert.deepEqual(fs.readdirSync(path.join(f.project,'img')),['old.png']);
  f.service.cancelImageImport(7,batch.token);assert.throws(()=>f.service.commitImageImport(7,batch.token,[0]),/expired/);
  const next=f.prepare([f.pick('f10.png'),f.pick('f2.png'),f.pick('f1.png')]);
  const result=f.service.commitImageImport(7,next.token,[2,1,0]);
  assert.deepEqual(result.files.map(i=>i.filename),['f1.png','f2.png','f10.png']);
  assert.equal(fs.readFileSync(path.join(f.project,'flow.json'),'utf8'),f.flow);
  assert.deepEqual(fs.readFileSync(path.join(f.project,'img','old.png')),png);
});
test('collisions keep both only under reviewed names; invalid images and unauthorized tokens cannot commit', t => {
  const f=fixture(t);const batch=f.prepare([f.pick('OLD.png'),f.pick('truncated.png',png.subarray(0,8)),f.pick('bad.png',Buffer.from('not png'))]);
  assert.equal(batch.items[0].filename,'OLD-copy-2.png'); assert.equal(batch.items[0].collision,true);
  assert.match(batch.items[1].error,/decoded/);assert.ok(batch.items[2].error);
  assert.throws(()=>f.service.commitImageImport(8,batch.token,[0]),/expired/);
  f.service.commitImageImport(7,batch.token,[0]);
  assert.deepEqual(fs.readFileSync(path.join(f.project,'img','old.png')),png);
});
test('destination appearing after review aborts instead of overwriting or attaching partial frames', t => {
  const f=fixture(t),batch=f.prepare([f.pick('new.png'),f.pick('next.png')]);
  fs.writeFileSync(path.join(f.project,'img','NEW.png'),'other operation');
  assert.throws(()=>f.service.commitImageImport(7,batch.token,[0,1]),/appeared/);
  assert.equal(fs.existsSync(path.join(f.project,'img','next.png')),false);
  assert.equal(fs.readFileSync(path.join(f.project,'img','NEW.png'),'utf8'),'other operation');
});
test('no-clobber commit failure rolls back only batch-owned files', t => {
  const f=fixture(t),batch=f.prepare([f.pick('new.png'),f.pick('next.png')]);
  const link=fs.linkSync;let calls=0;
  fs.linkSync=(a,b)=>{if(++calls===2){fs.writeFileSync(b,'concurrent file');throw Error('injected conflict');}return link(a,b);};
  try {assert.throws(()=>f.service.commitImageImport(7,batch.token,[0,1]),/without replacing/);} finally {fs.linkSync=link;}
  assert.equal(fs.existsSync(path.join(f.project,'img','new.png')),false);
  assert.equal(fs.readFileSync(path.join(f.project,'img','next.png'),'utf8'),'concurrent file');
  assert.equal(fs.readdirSync(path.join(f.project,'img')).some(n=>n.startsWith('.image-import')),false);
});
test('prepared data is a snapshot and a consumed ticket cannot be replayed', t => {
  const f=fixture(t),source=f.pick('new.png'),batch=f.prepare([source]);fs.writeFileSync(source,'changed source');
  f.service.commitImageImport(7,batch.token,[0]);assert.deepEqual(fs.readFileSync(path.join(f.project,'img','new.png')),png);
  assert.throws(()=>f.service.commitImageImport(7,batch.token,[0]),/expired/);
});
test('web upload sends approved filenames and CSRF, and rejects HTTP failures', async () => {
  const fetch=global.fetch;let request;
  global.fetch=async(url,options)=>{request={url,options};return {ok:true,json:async()=>({status:'success',files:[{filename:'safe.png'}]})};};
  try {
    await helper.commitWeb([{file:new Blob([png],{type:'image/png'}),filename:'safe.png'}],'/local-project','token');
    assert.equal(request.options.body.get('csrf_token'),'token');assert.equal(request.options.body.get('action'),'import_images');
    assert.deepEqual(request.options.body.getAll('names[]'),['safe.png']);
    global.fetch=async()=>({ok:false,json:async()=>({status:'error',message:'conflict'})});
    await assert.rejects(helper.commitWeb([], '/local-project','token'),/conflict/);
  } finally {global.fetch=fetch;}
});
