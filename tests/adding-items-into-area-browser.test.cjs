const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
test('Adding items actual Electron maker, editor, full player, portable player and stress checks', {
    skip: process.env.MOVEMENT_TEST_ADDING_ITEMS_BROWSER !== '1'
}, () => {
    const fixture = path.join(os.tmpdir(), 'movement-adding-items-' + Date.now());
    const env = { ...process.env, MOVEMENT_ADDING_ITEMS_FIXTURE: fixture }; delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/adding-items-into-area-browser.cjs')],
        { env, encoding: 'utf8', windowsHide: true, timeout: 140000 });
    console.log('Browser evidence: ' + fixture);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.match(result.stdout, /ADDING_ITEMS_BROWSER_OK/); console.log(result.stdout.trim());
});
