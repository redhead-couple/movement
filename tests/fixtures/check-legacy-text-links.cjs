const assert=require('node:assert/strict');
// Only called by isolated browser fixtures. Never run against a user's open editor.
module.exports=async function checkLegacyTextLinks(js,capture=async()=>{}){
 assert.equal(await js("document.querySelectorAll('#addTextLinkBtn,#addForegroundTextBtn').length"),0);
 const original=await js("({links:state.slides[0].textLinks,has:Object.hasOwn(state.slides[0],'textLinks'),fg:structuredClone(state.slides[0].foregroundLayers)})");
 await js("activeSlideIndex=0;delete state.slides[0].textLinks;renderEditor();document.getElementById('editSlideText').scrollIntoView({block:'start'})");
 assert.equal(await js("document.getElementById('legacyTextLinksSection').getBoundingClientRect().height"),0);
 assert.equal(await js("document.getElementById('presentationLinkWarnings').hidden"),true);
 assert.equal(await js("Object.hasOwn(state.slides[0],'textLinks')"),false);
 // Warm the native compositor after the first fixture state change.
 await capture('legacy-none-warmup');
 await capture('legacy-none');
 await js("state.slides[0].textLinks=[{label:'Existing <b>safe</b> link',link:{type:'slide',slideId:state.slides[1].id}},{label:'Second link',link:{type:'url',url:'https://example.invalid/'}}];renderTextLinksEditor()");
 assert.equal(await js("document.getElementById('legacyTextLinksSection').hidden"),false);
 assert.equal(await js("document.getElementById('legacyTextLinksDetails').open"),false);
 const before=await js('generateFinalJSON()');
 await capture('legacy-collapsed');
 await js("document.getElementById('legacyTextLinksSummary').click()");
 assert.equal(await js("document.querySelectorAll('#textLinksList input[type=text]').length"),2);
 assert.deepEqual(await js('generateFinalJSON()'),before);
 await js("(()=>{const e=document.querySelector('#textLinksList input');e.value='Edited existing link';e.dispatchEvent(new Event('input',{bubbles:true}))})()");
 assert.equal(await js('state.slides[0].textLinks[0].label'),'Edited existing link');
 await capture('legacy-expanded');
 await js("[...document.querySelectorAll('#textLinksList button')].find(e=>e.textContent==='Delete text item').click()");
 assert.equal(await js('state.slides[0].textLinks.length'),1);
 assert.equal(await js('state.slides[0].textLinks[0].label'),'Second link');
 await js("[...document.querySelectorAll('#textLinksList button')].find(e=>e.textContent==='Delete text item').click()");
 assert.equal(await js("document.getElementById('legacyTextLinksSection').getBoundingClientRect().height"),0);
 assert.deepEqual(await js('state.slides[0].foregroundLayers'),original.fg);
 await js(original.has?'state.slides[0].textLinks='+JSON.stringify(original.links)+';renderEditor()':'delete state.slides[0].textLinks;renderEditor()');
 assert.equal(await js("document.querySelectorAll('#addTextLinkBtn').length"),0);
 return 'Legacy creation absent; empty/new slides have no section; existing links collapse, edit and remove without affecting Foreground';
};
