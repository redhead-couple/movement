const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const {spawnSync} = require('node:child_process');

test('Morph editor, real pixel alignment, stress and offline playback', {
    skip:process.env.MOVEMENT_TEST_MORPH_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(),'movement-morph-'+Date.now());
    const env = {...process.env,MOVEMENT_MORPH_FIXTURE:fixture};
    delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'),[path.join(__dirname,'fixtures/morph-browser.cjs')],
        {env,encoding:'utf8',windowsHide:true,timeout:120000});
    console.log(fixture,result.stdout);
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout,/MORPH_BROWSER_OK/);
});
