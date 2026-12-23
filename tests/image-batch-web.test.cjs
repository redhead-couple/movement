const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net');
const { once } = require('node:events');
const { spawn, spawnSync } = require('node:child_process');
const { sessionData, databaseSource } = require('./helpers/session-fixture.cjs');

test('authenticated web batch imports are ordered, image-only, non-overwriting and recover from partial commit failure', async t => {
  const root = path.resolve(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'movement-image-batch-web-'));
  let child, stopped, log = '';
  t.after(async () => { if (child && child.exitCode === null) child.kill(); if (stopped) await stopped;
    assert.equal(path.dirname(dir), path.resolve(os.tmpdir())); assert.ok(path.basename(dir).startsWith('movement-image-batch-web-')); fs.rmSync(dir, { recursive: true, force: true }); });
  function write(name, data) { const p = path.join(dir, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); }
  for (const p of ['json-maker.php','404.php','not-found.php','server/core/app-init.php','server/core/auth-check.php',
    'server/core/current-user.php','server/core/current-user-record.php','server/core/config-loader.php','server/core/web-session.php',
    'server/core/security-helpers.php','server/core/response.php','server/core/project-paths.php','server/core/project-storage.php','server/core/storage-quota.php']) write(p, fs.readFileSync(path.join(root,p)));
  write('server/core/db.php',databaseSource({1:'owner'}));write('server/core/app-config.php',"<?php $APP_ENVIRONMENT='development';");
  write('sessions/sess_batchowner',sessionData('owner',1));write('token.php',"<?php require 'server/core/security-helpers.php'; echo ensureFormGuard('json_maker')['token'];");
  // Failure injection is confined to this disposable server copy.
  let endpoint=fs.readFileSync(path.join(dir,'json-maker.php'),'utf8');
  endpoint=endpoint.replace("@link($entry['stage'], $entry['destination'])","fixtureImageLink($entry['stage'], $entry['destination'])");
  endpoint=endpoint.replace('<?php',`<?php
function fixtureImageLink($source,$target) {
    static $calls=0; $calls++;
    if (($_GET['fail']??'')==='second' && $calls===2) { file_put_contents($target,'concurrent'); return false; }
    return link($source,$target);
}
`);write('json-maker.php',endpoint);
  const server=net.createServer();server.listen(0,'127.0.0.1');await once(server,'listening');const port=server.address().port;await new Promise(r=>server.close(r));
  child=spawn('php',['-d','extension=gd','-d',`session.save_path=${path.join(dir,'sessions')}`,'-S',`127.0.0.1:${port}`,'-t',dir],{cwd:dir,windowsHide:true,stdio:['ignore','ignore','pipe']});
  stopped=new Promise(r=>child.once('close',r));child.stderr.on('data',b=>log+=b);
  const base=`http://127.0.0.1:${port}`;
  async function request(url,body) { return fetch(base+url,{method:body?'POST':'GET',headers:{Cookie:'PHPSESSID=batchowner'},body}); }
  for(let i=0;i<100;i++){try{await request('/token.php');break;}catch(e){if(i===99)throw Error(log);await new Promise(r=>setTimeout(r,30));}}
  const token=await(await request('/token.php')).text();
  const result=spawnSync('php',['-d','extension=gd','-r','$i=imagecreatetruecolor(10,10);imagefill($i,0,0,imagecolorallocate($i,240,40,20));imagepng($i);'],{windowsHide:true});
  assert.equal(result.status,0,result.stderr.toString());const image=result.stdout;
  const project='private-data/slidedeck/owner/story',flow=JSON.stringify({schemaVersion:2,title:'Untouched',slides:[{background:{src:'old.png'}}]});
  write(project+'/flow.json',flow);write(project+'/img/old.png',image);
  async function upload(names,{bytes=image,csrf=token,fail='',replace=false}={}) {
    const form=new FormData();form.append('action','import_images');form.append('csrf_token',csrf);if(replace)form.append('replace_existing','1');
    for(const name of names){form.append('names[]',name);form.append('images[]',new Blob([bytes],{type:'image/png'}),name);}
    const r=await request('/json-maker.php?project=story&fail='+fail,form);return {status:r.status,data:await r.json()};
  }
  const imported=await upload(['f1.png','f2.png','f10.png']);assert.equal(imported.status,200,JSON.stringify(imported));
  assert.deepEqual(imported.data.files.map(i=>i.filename),['f1.png','f2.png','f10.png']);
  assert.equal(fs.readFileSync(path.join(dir,project,'flow.json'),'utf8'),flow);
  assert.equal((await upload(['old.png'],{replace:true})).status,409);assert.deepEqual(fs.readFileSync(path.join(dir,project,'img/old.png')),image);
  assert.equal((await upload(['OLD.png'])).status,409);
  assert.equal((await upload(['dup.png','dup.png'])).status,409);assert.equal(fs.existsSync(path.join(dir,project,'img/dup.png')),false);
  assert.equal((await upload(['no-token.png'],{csrf:''})).status,403);
  assert.equal((await upload(['bad.png'],{bytes:Buffer.from('not an image')})).status,400);
  assert.equal((await upload(['../escape.png'])).status,400);
  assert.equal((await upload(['first.png','second.png'],{fail:'second'})).status,409);
  assert.equal(fs.existsSync(path.join(dir,project,'img/first.png')),false);
  assert.equal(fs.readFileSync(path.join(dir,project,'img/second.png'),'utf8'),'concurrent');
  assert.equal(fs.readdirSync(path.join(dir,project,'img')).some(n=>n.startsWith('.image-import-')),false);
  assert.equal(fs.readFileSync(path.join(dir,project,'flow.json'),'utf8'),flow);
});
