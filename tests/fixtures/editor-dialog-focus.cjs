// Windows regression for Electron #54380 / #54462. Uses disposable windows only.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const temp = process.env.MOVEMENT_FOCUS_TEST_DIR;
if (!temp) throw Error('Set MOVEMENT_FOCUS_TEST_DIR to an isolated test directory.');
fs.mkdirSync(temp, { recursive: true });
app.setPath('userData', temp);
app.disableHardwareAcceleration();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const deadline = setTimeout(() => app.exit(2), 15000);
app.whenReady().then(async () => {
  const editor = new BrowserWindow({ width: 600, height: 300, title: 'JSON input regression test',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  await editor.loadURL('data:text/html,' + encodeURIComponent('<title>JSON input regression test</title><p>Temporary keyboard-focus test. Your projects are not loaded.</p><textarea id="json">{"interval":1}</textarea><script>window.onbeforeunload=()=>false;</script>'));
  editor.webContents.focus();
  await editor.webContents.executeJavaScript("document.getElementById('json').focus()");
  const other = new BrowserWindow({ width: 300, height: 200, title: 'Focus test helper' });
  await other.loadURL('data:text/html,<title>Focus test helper</title>');
  editor.setAlwaysOnTop(true);
  editor.show(); editor.moveTop(); editor.focus(); editor.webContents.focus();
  await wait(500);
  assert.equal(editor.isFocused(), true, 'Activate the test window before exercising dialog recovery');
  assert.equal(await editor.webContents.executeJavaScript('document.hasFocus()'), true);
  editor.webContents.once('will-prevent-unload', () => { other.focus(); editor.focus(); });
  const prevented = once(editor.webContents, 'will-prevent-unload');
  editor.close();
  await prevented;
  await wait(200);
  const result = { electron: process.versions.electron, nativeFocused: editor.webContents.isFocused(),
    documentFocused: await editor.webContents.executeJavaScript('document.hasFocus()'),
    text: await editor.webContents.executeJavaScript("document.getElementById('json').value") };
  fs.writeFileSync(path.join(temp, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  assert.equal(result.nativeFocused, true);
  assert.equal(result.documentFocused, true, 'Native window regained focus but the text editor did not');
  assert.equal(result.text, '{"interval":1}');
  console.log('EDITOR_DIALOG_FOCUS_OK');
  clearTimeout(deadline); app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
