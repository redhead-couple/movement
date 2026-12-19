const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
test('duration overrides survive editor save/reopen and control real speech in preview, desktop and portable playback', {
    skip: process.env.MOVEMENT_TEST_DURATION_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-duration-' + Date.now());
    const env = { ...process.env, MOVEMENT_DURATION_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/slide-duration-override-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 115000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /SLIDE_DURATION_BROWSER_OK/); console.log(result.stdout.trim());
});
