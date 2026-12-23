const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
for (const engine of ['zoom','blur']) test(engine + ' Start/End editing, real drags, animation, save/reopen and slideshow parity', {
    skip: process.env.MOVEMENT_TEST_ZOOM_STATES_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-zoom-states-' + Date.now());
    const env = { ...process.env, MOVEMENT_ZOOM_STATES_FIXTURE: fixture, MOVEMENT_STATES_ENGINE: engine }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/zoom-states-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 120000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /ZOOM_STATES_BROWSER_OK/);
});
