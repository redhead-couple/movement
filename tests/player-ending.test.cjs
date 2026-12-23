const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');

if (process.versions.electron) {
    const { app, BrowserWindow } = require('electron');
    const fixture = process.env.MOVEMENT_ENDING_FIXTURE;
    app.setPath('userData', path.join(fixture, 'profile'));
    app.disableHardwareAcceleration();
    let win;
    app.whenReady().then(async () => {
        const { buildPortablePlayerHtml } = require('../desktop/services/portable-project-service.cjs');
        const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="700"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#28434c"/><stop offset="1" stop-color="#d5a277"/></linearGradient></defs><path fill="url(#sky)" d="M0 0h1200v700H0z"/><circle cx="800" cy="270" r="80" fill="#f7dbc1"/><path d="M0 570L320 290 650 610 940 440 1200 600V700H0" fill="#304d49"/></svg>');
        const cover = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><path fill="red" d="M0 0h300v300H0z"/></svg>');
        const flow = { schemaVersion: 2, title: 'Replay check', openingImage: cover,
            slides: [1, 2].map(n => ({ id: 'slide-' + n, seconds: 2, text: 'Slide ' + n, background: { src: image }, foregroundLayers: [], audioLayers: [] })) };
        const file = path.join(fixture, 'player.html');
        fs.writeFileSync(file, buildPortablePlayerHtml(root, flow));
        win = new BrowserWindow({ show: false, width: 1200, height: 800,
            webPreferences: { sandbox: true, backgroundThrottling: false, offscreen: true } });
        const js = code => win.webContents.executeJavaScript(code, true);
        const until = async (code, timeout = 18000) => {
            const end = Date.now() + timeout;
            while (Date.now() < end) { if (await js(code)) return; await new Promise(r => setTimeout(r, 40)); }
            throw Error('Timed out: ' + code);
        };
        await win.loadFile(file);
        await until("document.getElementById('maxLabel').textContent === '2' && document.getElementById('opener').naturalWidth > 0");
        await js(`(() => {
            window.endingTimes = {};
            new MutationObserver(() => {
                if (document.getElementById('playPauseBtn').hidden && !endingTimes.finished) endingTimes.finished = performance.now();
                if (!document.getElementById('endingNotice').hidden && !endingTimes.notice) endingTimes.notice = performance.now();
            }).observe(document.getElementById('player'), { subtree: true, attributes: true, attributeFilter: ['hidden'] });
            document.getElementById('ccBtn').click();
            document.getElementById('startBtn').click();
        })()`);
        await until('!!endingTimes.finished');
        assert.equal(await js("document.getElementById('endingNotice').hidden"), true);
        assert.equal(await js("document.body.classList.contains('showing-ending')"), false);
        const finalFrame = await js(`(() => ({layers: [...document.querySelectorAll('.slideLayer')].map(n=>n.innerHTML),
            caption: document.getElementById('captionText').innerHTML,
            captionDisplay: getComputedStyle(document.getElementById('captionsOverlay')).display,
            width: document.getElementById('visual').getBoundingClientRect().width,
            height: document.getElementById('visual').getBoundingClientRect().height}))()`);
        await until('!!endingTimes.notice');
        const elapsed = await js('endingTimes.notice - endingTimes.finished');
        assert.ok(elapsed >= 9950 && elapsed < 12000, 'Ten-second ending pause: ' + elapsed);
        const afterFrame = await js(`(() => ({layers: [...document.querySelectorAll('.slideLayer')].map(n=>n.innerHTML),
            caption: document.getElementById('captionText').innerHTML,
            captionDisplay: getComputedStyle(document.getElementById('captionsOverlay')).display,
            width: document.getElementById('visual').getBoundingClientRect().width,
            height: document.getElementById('visual').getBoundingClientRect().height}))()`);
        assert.deepEqual(afterFrame, finalFrame, 'Replay card must preserve the final slide, caption and framing');
        assert.match(afterFrame.caption, /Slide 2/);
        assert.equal(await js("getComputedStyle(document.getElementById('introScreen')).display"), 'none');
        const layouts = [];
        for (const [width, height] of [[1200, 800], [390, 750], [1440, 900]]) {
            win.setContentSize(width, height);
            await js('(async()=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);})()');
            const layout = await js(`(() => {
                const card = document.getElementById('endingNotice'), button = document.getElementById('replayBtn');
                const c = card.getBoundingClientRect(), p = card.parentElement.getBoundingClientRect(), b = button.getBoundingClientRect();
                return { centerX: Math.abs(c.x+c.width/2-p.x-p.width/2), centerY: Math.abs(c.y+c.height/2-p.y-p.height/2),
                    fits: c.left>=p.left && c.right<=p.right && c.top>=p.top && c.bottom<=p.bottom,
                    buttonHeight: b.height, clickable: document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)===button,
                    duplicateStart: document.getElementById('startBtn').getClientRects().length>0, text: card.textContent.trim() };
            })()`);
            assert.ok(layout.centerX < 1 && layout.centerY < 1 && layout.fits, JSON.stringify(layout));
            assert.ok(layout.buttonHeight >= 48 && layout.clickable && !layout.duplicateStart, JSON.stringify(layout));
            assert.match(layout.text, /End of slideshow\s+Play again/);
            layouts.push({ width, height, ...layout });
            if (process.env.MOVEMENT_ENDING_EVIDENCE) {
                fs.mkdirSync(process.env.MOVEMENT_ENDING_EVIDENCE, { recursive: true });
                fs.writeFileSync(path.join(process.env.MOVEMENT_ENDING_EVIDENCE, 'ending-' + width + '.png'), (await win.webContents.capturePage()).toPNG());
            }
        }
        const keyboardAccessible = await js("(() => {const button=document.getElementById('replayBtn');button.focus();return document.activeElement===button && button.tagName==='BUTTON' && !button.disabled && button.tabIndex===0;})()");
        assert.equal(keyboardAccessible, true);
        await js("document.getElementById('replayBtn').click()");
        await until("document.getElementById('posLabel').textContent === '1' && !document.getElementById('playPauseBtn').hidden", 2000);
        assert.equal(await js("document.getElementById('endingNotice').hidden"), true);
        assert.equal(await js("document.body.classList.contains('showing-ending')"), false);
        assert.deepEqual(await js('PLAYER_BOOTSTRAP.flowData'), flow);
        console.log('PLAYER_ENDING_PASSED ' + JSON.stringify({ elapsed, layouts, keyboardAccessible, replayFromFirstSlide: true, flowUnchanged: true }));
        win.destroy(); app.exit(0);
    }).catch(error => { console.error(error.stack || error); win?.destroy(); app.exit(1); });
} else {
    const test = require('node:test'), vm = require('node:vm');
    const source = fs.readFileSync(path.join(root, 'studio/player/player-runtime.js'), 'utf8');
    function fn(name) { const start = source.indexOf('    function ' + name + '('); assert.ok(start >= 0); return source.slice(start, source.indexOf('\n    }', start) + 6); }
    function player() {
        const timers = new Map(); let serial = 0, now = 0;
        const classes = new Set();
        const node = () => ({ hidden: false, inert: false, style: {}, naturalWidth: 100,
            classList: { add: name => classes.add(name), remove: name => classes.delete(name) },
            focus() { c.document.activeElement = this; } });
        const c = vm.createContext({ state: { playing: true, i: 1, slides: [{}, {}] },
            slideshowEnded: false, focusReplayOnEnd: false, endingNoticeTimer: null,
            el: Object.fromEntries(['playPause','endingNotice','replayBtn','layerA','layerB','startBtn','introScreen','opener'].map(k=>[k,node()])),
            document: { body: node(), activeElement: null }, textPlaybackLayer: null,
            stopTextPlayback() {}, stopActiveAudio() {}, stopGlobalAudio() {}, fitPaneToImage() { throw Error('Ending must not refit to opening image'); }, playFrom() {},
            setTimeout(f, ms) { timers.set(++serial, { f, due: now+ms }); return serial; }, clearTimeout: id => timers.delete(id) });
        c.el.endingNotice.hidden = true; c.el.introScreen.style.display = 'none'; c.document.activeElement = c.el.playPause;
        vm.runInContext(source.match(/    const END_SCREEN_DELAY_MS = [^;]+;/)[0], c);
        for (const name of ['clearEnding','showEndingNotice','nextSlide']) vm.runInContext(fn(name), c);
        return { c, timers, classes, tick(ms) { now+=ms;for(const [id,t]of timers)if(t.due<=now){timers.delete(id);t.f();} } };
    }
    test('ending waits ten seconds, shows one replay card and retains keyboard access', () => {
        const { c, tick, classes } = player(); c.nextSlide();
        assert.equal(c.state.playing, false); assert.equal(c.el.endingNotice.hidden, true);
        tick(9999); assert.equal(c.el.endingNotice.hidden, true); assert.equal(classes.has('showing-ending'), false);
        tick(1); assert.equal(c.el.endingNotice.hidden, false); assert.equal(classes.has('showing-ending'), true);
        assert.equal(c.el.introScreen.style.display, 'none');
        assert.equal(c.document.activeElement, c.el.replayBtn);
        tick(20000); assert.equal(c.el.endingNotice.hidden, false);
        c.clearEnding(); assert.equal(c.el.endingNotice.hidden, true); assert.equal(c.el.playPause.hidden, false); assert.equal(c.el.layerA.inert, false);
    });
    test('leaving the ending cancels pending replay and does not steal later focus', () => {
        const { c, tick, timers } = player(); c.nextSlide(); const late = [...timers.values()][0].f;
        c.clearEnding(); tick(10000); late(); assert.equal(c.el.endingNotice.hidden, true); assert.equal(timers.size, 0);
        c.state.playing = true; c.nextSlide(); const other = {}; c.document.activeElement = other; tick(10000);
        assert.equal(c.document.activeElement, other);
    });
    test('desktop and web use the same centered replay design', () => {
        const block = file => fs.readFileSync(path.join(root,file),'utf8').match(/\.ending-notice:not\(\[hidden\]\) \{[\s\S]*?(?=\.showing-ending #controlsBar)/)[0].replace(/\s+/g,' ');
        assert.equal(block('studio/player/local-player.html'), block('templates/player/player-page-template.php'));
    });
    test('real player waits, centers accessible replay at desktop/mobile sizes and restarts', { timeout: 35000 }, () => {
        const os = require('node:os'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'movement-ending-'));
        try {
            const env = { ...process.env, MOVEMENT_ENDING_FIXTURE: dir }; delete env.ELECTRON_RUN_AS_NODE;
            const result = require('node:child_process').spawnSync(require('electron'), [__filename], { env, windowsHide: true, encoding: 'utf8', timeout: 30000 });
            assert.equal(result.status, 0, result.stdout + result.stderr + (result.error || '')); assert.match(result.stdout, /PLAYER_ENDING_PASSED/); console.log(result.stdout);
        } finally { assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir())); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
    });
}
