const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
for(const file of ['json-maker.php','studio/editor/json-maker.html'])test(file+': legacy creation entry absent and existing-link management initially hidden',()=>{
 const source=fs.readFileSync(path.join(__dirname,'..',file),'utf8');
 assert.doesNotMatch(source,/addTextLinkBtn|Add Text Link|Clickable Text:|addForegroundTextBtn/);
 assert.match(source,/<div[^>]+id="legacyTextLinksSection"[^>]+hidden[^>]+display:none/);
 assert.match(source,/<details id="legacyTextLinksDetails">/);
 assert.match(source,/Existing text links/);
 assert.ok(source.indexOf('id="editAudioName"')<source.indexOf('id="editBgName"'));
 assert.ok(source.indexOf('id="editBgName"')<source.indexOf('id="foregroundLayersList"'));
 assert.ok(source.indexOf('id="foregroundLayersList"')<source.indexOf('id="editTransition"'));
});
