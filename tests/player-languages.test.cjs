const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

if (process.versions.electron) {
  const { app, BrowserWindow } = require('electron');
  const { buildPortablePlayerHtml } = require('../desktop/services/portable-project-service.cjs');
  app.setPath('userData', process.env.MOVEMENT_LANGUAGE_TEST);
  app.disableHardwareAcceleration();
  app.whenReady().then(async () => {
    const playback = { defaultLanguage: 'es', autoDetect: true, remember: true };
    const slides = ['Hello', 'Second'].map(text => ({ text, seconds: 4, languageVersions: {
      original: 'en', source: text, playback, tracks: [
        { language: 'he', text: 'שלום', src: null }, { language: 'es', text: 'Hola', src: null }
      ]
    }}));
    let blocked = false, languageFromUrlOnly = false;
    const server = require('node:http').createServer((req, res) => {
      const html = buildPortablePlayerHtml(root, { schemaVersion: 2, slides }, { languageFromUrlOnly });
      const setup = `Object.defineProperty(navigator,'languages',{value:['fr-FR','he-IL']});
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async link=>{window.copied=link}}});
        if (${blocked}) Object.defineProperty(window,'localStorage',{get(){throw Error('Storage blocked')}});`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(html.replace('window.PLAYER_BOOTSTRAP = ',setup+'window.PLAYER_BOOTSTRAP = '));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port + '/player.php?username=owner&project=';
    const win = new BrowserWindow({show:false, webPreferences:{backgroundThrottling:false,sandbox:true}});
    const js = s => win.webContents.executeJavaScript(s, true);
    const open = async (address, expected) => {
      await win.loadURL(base + address);
      await js('window.timelinePlayer.ready.then(()=>true)');
      assert.equal(await js("document.getElementById('player-language')?.value"),expected,address);
      assert.equal(await js("document.getElementById('intro-language')?.value"),expected);
      assert.equal(await js("document.getElementById('captionText').textContent"),{en:'Hello',he:'שלום',es:'Hola'}[expected]);
      if (expected!=='en') assert.ok(await js("!document.getElementById('captionsOverlay').classList.contains('cc-hidden')"));
    };
    const choose = code => js("(()=>{const s=document.querySelector('#player-language');s.value='"+code+"';s.dispatchEvent(new Event('change'))})()");
    await open('one&token=private#ignore','he');
    await js("document.querySelector('#player-language + button').click()");
    assert.equal(await js('window.copied'),base+'one&lang=he');
    await choose('es');
    await open('one','es');
    await open('one&lang=en-US','en');
    await open('one&lang=HE','he');
    await open('one&lang=unknown','es');
    await open('two','he');
    await choose('en');
    // Stored choice is English, browser matches Hebrew and the project default is Spanish.
    languageFromUrlOnly = true;
    for (const [suffix, expected] of [['','es'],['&lang=unknown','es'],['&lang=he-IL','he'],['&lang=en','en']]) {
      await win.loadURL(base + 'two' + suffix);
      await js('window.timelinePlayer.ready.then(()=>true)');
      assert.equal(await js("document.querySelector('#captionText').lang"),expected);
      assert.equal(await js("document.querySelectorAll('#player-language,#intro-language').length"),0);
      assert.equal(await js("document.body.innerText.includes('Copy language link')"),false);
    }
    languageFromUrlOnly = false;
    await open('two','en');
    playback.remember = false;
    await open('one','he');
    playback.autoDetect = false;
    await open('one','es');
    await choose('en');
    await open('one','es');
    playback.remember = true;
    blocked = true;
    await open('one','es');
    await choose('he');
    await open('one&lang=iw','he');
    slides[1].languageVersions.tracks.pop();
    await open('one&lang=es','en');
    assert.ok(await js("!Array.from(document.querySelector('#player-language').options).some(o=>o.value==='es')"));
    console.log('LANGUAGE_LINKS_OK');
    server.close();win.destroy();app.exit(0);
  }).catch(error=>{console.error(error.stack);app.exit(1);});
} else {
  require('node:test')('hosted player language links, remembered choices, browser matching and project defaults', () => {
    const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'movement-player-language-'));
    try {
      const env = {...process.env,MOVEMENT_LANGUAGE_TEST:temp};
      delete env.ELECTRON_RUN_AS_NODE;
      const result = require('node:child_process').spawnSync(require('electron'),[__filename],{env,windowsHide:true,encoding:'utf8',timeout:50000});
      assert.equal(result.status,0,result.stdout+result.stderr+(result.error||''));
      assert.match(result.stdout,/LANGUAGE_LINKS_OK/);
    } finally {fs.rmSync(temp,{recursive:true,force:true,maxRetries:6,retryDelay:100});}
  });
}
