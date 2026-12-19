const fs=require('fs'),path=require('path'),assert=require('assert/strict'),vm=require('vm');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const main=read('desktop/main.cjs');const create=main.slice(main.indexOf('function createPlayerWindow('),main.indexOf('function createRegistryEditorWindow('));
for(const openingImage of [undefined,null,'','   ',123,'cover.png']){let windows=0,loads=0;const ctx={workspaceService:{loadProjectFlow(){loads++;return {flow:{openingImage}}}},createChildWindow(){windows++;return 'window'},PLAYER_PATH:'player'};vm.createContext(ctx);vm.runInContext(create,ctx);if(openingImage==='cover.png'){assert.equal(ctx.createPlayerWindow('w','p'),'window');assert.equal(windows,1);}else{assert.throws(()=>ctx.createPlayerWindow('w','p'),/Add an Opening Image in Edit/);assert.equal(windows,0);}assert.equal(loads,1);}
assert.match(read('dashboard.php'),/\$playUrl = \$project\['webDir'\] \. '&fromLibrary=1'/);
const player=read('player.php');assert.ok(player.indexOf("if (!$isPublished && !$isOwner)")<player.indexOf("($_GET['fromLibrary']"));
for(const file of ['studio/editor/json-maker.html','json-maker.php'])assert.match(read(file),/Required for full presentation playback from the library/);
console.log('PASS: fresh desktop guard, all missing values block without window, valid opens, web card routes and access order, both helpers');
