const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
test('portable Transform masks solid backgrounds and outlines the subject without network access', {
    skip: process.env.MOVEMENT_TEST_TRANSFORM_BROWSER !== '1'
}, () => {
    const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/transform-offline-browser.cjs')],
        {env, encoding:'utf8', windowsHide:true, timeout:45000});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/TRANSFORM_OFFLINE_OK/);
});
test('transform maker drag, background, save/reopen and slideshow pixel parity', {
    skip: process.env.MOVEMENT_TEST_TRANSFORM_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-transform-' + Date.now());
    const env = { ...process.env, MOVEMENT_TRANSFORM_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/transform-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 120000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /TRANSFORM_BROWSER_OK/);
});
