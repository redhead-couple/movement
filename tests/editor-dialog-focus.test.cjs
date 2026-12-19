const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('Windows editor retains keyboard focus after cancelling a blocking dialog', {
  skip: process.platform !== 'win32' || process.env.MOVEMENT_TEST_DIALOG_FOCUS !== '1',
  timeout: 20000
}, () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'movement-dialog-focus-'));
  try {
    const env = { ...process.env, MOVEMENT_FOCUS_TEST_DIR: temp };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [path.join(__dirname, 'fixtures/editor-dialog-focus.cjs')],
      { env, encoding: 'utf8', windowsHide: true, timeout: 18000 });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /EDITOR_DIALOG_FOCUS_OK/);
  } finally {
    assert.equal(path.dirname(path.resolve(temp)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(temp).startsWith('movement-dialog-focus-'));
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
