const assert = require('node:assert/strict');

// Run inside the isolated desktop editor after its save tests.
module.exports = async function checkClipboard(run, flow) {
    const [from, to] = flow.slides;
    from.background.effect = { name: 'Zoom', engine: 'zoom', config: { zoom: 1.5 } };
    from.foregroundLayers.push({
        kind: 'text', text: 'Hello', style: { color: '#112233' }, layout: { x: 22 },
        timing: { startDelay: 1, fadeIn: .25 }, link: { type: 'slide', slideId: 'b' }
    });
    from.transition = 'push-up';
    from.transitionDraft = { enabled: true, direction: 'right', duration: 2, intensity: .8 };
    to.transition = 'zoom';
    // Use local silent audio, avoiding any reads from the user's library.
    const wav = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgA==';
    from.audioLayers = [{src:wav, volume:.25}, {src:wav, volume:.6, loop:true}];
    to.audioLayers = [{src:wav, volume:.75}, {src:wav, volume:1}];
    flow.globalAudioLayers = [{src:wav, volume:.5, loop:false, allSlides:false, startSlide:1, endSlide:2}];
    flow.slides.push({id:'c',text:'Silent'});
    const load = 'loadFromObject(' + JSON.stringify(flow) + ')';
    await run(load);
    await run(`window.prompts = [];
        window.confirm = text => { prompts.push(text); return window.allowPaste; };
        window.copyItem = (kind,index) => document.querySelectorAll('[data-layer-copy="'+kind+'"]')[index].click();
        window.pasteItem = kind => document.querySelector('[data-layer-paste="'+kind+'"]').click();
        void 0`);
    const enabled = "[...document.querySelectorAll('[data-layer-paste]:enabled')].map(b=>b.dataset.layerPaste)";
    assert.deepEqual(await run(enabled), []);
    const initial = await run('generateFinalJSON()');
    const [source, target] = initial.slides;
    for (const [kind, index, patch] of [
        ['background', 0, {background:source.background}],
        ['transition', 0, {transition:source.transition, transitionDraft:source.transitionDraft}],
        ['speech', 0, {audioLayers:[source.audioLayers[0],target.audioLayers[1]]}],
        ['audio', 0, {audioLayers:[...target.audioLayers,source.audioLayers[1]]}],
        ['foreground', 0, {foregroundLayers:[source.foregroundLayers[0]]}],
        ['foreground', 2, {foregroundLayers:[source.foregroundLayers[2]]}],
        ['global', 0, {}]
    ]) {
        await run(`selectSlide(0);copyItem('${kind}',${index});selectSlide(1);prompts.length=0;allowPaste=false`);
        assert.deepEqual(await run(enabled), [kind]);
        assert.ok(await run('!unsavedChanges && undoBtn.disabled'));
        const paste = "pasteItem('" + kind + "')";
        if (['background','speech','transition'].includes(kind)) {
            await run(paste);
            assert.deepEqual(await run('generateFinalJSON()'),initial);
            assert.ok(await run('!unsavedChanges && undoBtn.disabled && prompts.length===1'));
        }
        await run('allowPaste=true;' + paste);
        const expected = structuredClone(initial);
        Object.assign(expected.slides[1], patch);
        if (kind === 'global') expected.globalAudioLayers.push(initial.globalAudioLayers[0]);
        assert.deepEqual(await run('generateFinalJSON()'),expected,kind);
        assert.equal(await run('prompts.length'), ['background','speech','transition'].includes(kind) ? 2 : 0);
        await run("keys('z')");
        assert.deepEqual(await run('generateFinalJSON()'),initial);
        assert.ok(await run('!unsavedChanges && undoBtn.disabled && activeSlideIndex===1'));
        await run("keys('y')");
        assert.deepEqual(await run('generateFinalJSON()'),expected);
        await run("keys('z')");
    }
    await run("selectSlide(0);copyItem('audio',0);selectSlide(2);pasteItem('audio')");
    assert.ok(await run('!state.slides[2].audio && !state.slides[2].audioLayers[0].src && state.slides[2].audioLayers[1].loop'));
    await run("selectSlide(0);copyItem('speech',0);selectSlide(2);pasteItem('speech')");
    assert.ok(await run('!prompts.length && state.slides[2].audioLayers[0].volume===.25 && state.slides[2].audioLayers[1].loop'));
    await run("selectSlide(0);copyItem('background',0);selectSlide(2);pasteItem('background')");
    assert.ok(await run("!prompts.length && state.slides[2].bgImage==='cover.png'"));
    await run("selectSlide(0);copyItem('foreground',0);selectSlide(1);pasteItem('foreground')");
    await run("state.slides[1].foregroundLayers[0].effect.json.config.startX=.5;markUnsaved();pasteItem('foreground');selectSlide(2);pasteItem('foreground')");
    assert.deepEqual(await run('state.slides.flatMap(s=>s.foregroundLayers.filter(l=>l.effect).map(l=>l.effect.json.config.startX))'),[.1,.5,.1,.1]);
    await run(load);
    assert.deepEqual(await run(enabled), []);
    await run(`setAudioLayerValue(1,{src:new File(['clip'],'sample.wav',{type:'audio/wav'})});
        copyItem('audio',0);setAudioLayerValue(1,{src:null});selectSlide(2);pasteItem('audio')`);
    assert.ok(await run("state.slides[2].audioLayers[1].src instanceof File && state.slides[2].audioLayers[1].src.name==='sample.wav'"));
};
