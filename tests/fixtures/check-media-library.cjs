const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

// Both callers run a real editor in an isolated temporary project.
module.exports = async function checkMediaLibrary(js, dir, capture) {
    const png = fs.readFileSync(path.join(dir, 'img', fs.readdirSync(path.join(dir, 'img')).find(f => f.endsWith('.png'))));
    const names = ['Scene 2.png', 'Scene 10.png', 'Scene 20.png'];
    names.forEach((name, i) => {
        const file = path.join(dir, 'img', name);
        fs.writeFileSync(file, Buffer.concat([png, Buffer.alloc([12, 8, 16][i])]));
        fs.utimesSync(file, 1700000000, 1700000000 + [20, 30, 10][i]);
    });
    // A small library fits the viewport even when auto-sized rows can collapse.
    const existing = fs.readdirSync(path.join(dir, 'img')).filter(f => f.endsWith('.png')).length;
    for (let i = existing; i < 196; i++) fs.writeFileSync(path.join(dir, 'img', 'Picture ' + i + '.png'), png);
    const wav = Buffer.alloc(32044, 128);
    wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28);
    wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34);
    wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
    for (const folder of ['audio','speech']) {
        fs.mkdirSync(path.join(dir,folder),{recursive:true});
        for (const name of ['Clip.wav', 'Second.wav']) fs.writeFileSync(path.join(dir,folder,name),wav);
    }
    await js(`loadFromObject({schemaVersion:2,title:'Browse Lib',openingImage:'Scene 2.png',
        globalAudioLayers:[{src:'audio/Clip.wav'}],slides:[{text:'A',audioLayers:[{src:'speech/Second.wav'}]},{text:'B'}]});
        state.slides[1].foregroundLayers.push({effect:{name:'Frames',json:{config:{frames:['img/Scene%2010.png']}}}});
        markUnsaved();
        window.picker = id => document.getElementById('mediaLib'+id);
        window.pickFilter = (id,val) => {
            const el = picker(id); el.value = val;
            el.dispatchEvent(new Event(id === 'Search' ? 'input' : 'change',{bubbles:true}));
        };
        void 0`);
    const ordered = () => js("[...picker('Grid').querySelectorAll('[data-media-filename]')].map(c=>c.dataset.mediaFilename)");
    const open = (type,target) => js(`openMediaLibrary('${type}','${target}')`);
    const set = (id,val) => js(`pickFilter('${id}','${val}')`);
    const close = () => js("picker('Close').click()");
    const initial = await js('changeVersion');
    await open('img','editBgName');
    const total = (await ordered()).length;
    assert.equal(total, 196);
    await set('Sort','size');
    const minHeight = await js("Math.min(...[...picker('Grid').children].map(row => row.clientHeight))");
    assert.ok(minHeight > 112, 'Expected room for thumbnail and caption, got ' + minHeight + 'px');
    assert.ok(await js("picker('Grid').scrollHeight > picker('Grid').clientHeight"));
    assert.ok(await js("picker('Grid').querySelector('.library-select').dispatchEvent(new MouseEvent('mouseenter'));picker('UsageTip').innerText.includes('Last modified')"));
    assert.ok(await js("picker('Grid').scrollWidth <= picker('Grid').clientWidth && picker('Search') === document.activeElement"));
    await set('Search','sCEnE');
    assert.equal(await js("picker('Count').textContent"),'Showing 3 of '+total+' files');
    for (const [sort, order] of Object.entries({
        name:[0,1,2], 'name-desc':[2,1,0], date:[1,0,2], 'date-asc':[2,0,1], size:[2,0,1], 'size-asc':[1,0,2]
    })) {
        await set('Sort',sort);
        assert.deepEqual(await ordered(), order.map(i=>names[i]),sort);
    }
    await set('Usage','unused');
    assert.deepEqual(await ordered(), [names[2]]);
    await set('Usage','used');
    assert.deepEqual(await ordered(), [names[1],names[0]]);
    await set('Search','no such file');
    assert.ok(await js("picker('Grid').textContent.includes('No matching files')"));
    await js("picker('Reset').click()");
    assert.equal((await ordered()).length,total);
    assert.ok(await js(`(async () => {
        const grid = picker('Grid');
        const last = grid.lastElementChild;
        last.scrollIntoView({ block: 'end' });
        const thumb = last.querySelector('img');
        await thumb.decode();
        const bounds = grid.getBoundingClientRect();
        return thumb.naturalWidth > 0 && thumb.getBoundingClientRect().top >= bounds.top
            && last.getBoundingClientRect().bottom <= bounds.bottom + 1;
    })()`));
    if (capture) await capture('browse-images');
    await close();
    await open('audio','globalAudioLayerName-0');
    assert.equal(await js("picker('Sort').value"),'name');
    await set('Usage','used');
    assert.deepEqual(await ordered(), ['Clip.wav']);
    await set('Sort','date');
    await js("document.querySelector('.library-play').click()");
    const playing = folder => js(`(async()=>{
        const audio = picker('Player').querySelector('audio');
        for(let i=0;i<60 && audio.currentTime===0;i++) await new Promise(r=>setTimeout(r,40));
        return [audio.src.includes('/${folder}/'),audio.currentTime>0,picker('Message').textContent];
    })()`);
    assert.deepEqual(await playing('audio'), [true,true,'']);
    if (capture) await capture('browse-audio');
    await set('Usage','all');
    assert.ok(await js("picker('Player').hidden && !picker('Player').querySelector('audio').hasAttribute('src')"));
    await close();
    await open('speech','editAudioName');
    assert.equal(await js("picker('Sort').value"),'name');
    await set('Sort','name-desc');
    await set('Usage','used');
    assert.deepEqual(await ordered(), ['Second.wav']);
    await js("document.querySelector('.library-play').click()");
    assert.deepEqual(await playing('speech'), [true,true,'']);
    await close();
    assert.ok(await js("picker('Player').hidden && !picker('Player').querySelector('audio').hasAttribute('src')"));
    assert.equal(await js('changeVersion'),initial);
    for (const [type, target, sort] of [['audio','globalAudioLayerName-0','date'],['speech','editAudioName','name-desc'],['img','editBgName','size-asc']]) {
        await open(type,target);
        assert.deepEqual(await js("[picker('Sort').value,picker('Search').value,picker('Usage').value]"),[sort,'','all']);
        await close();
    }
    await open('speech','editAudioName');
    await set('Usage','unused');
    await js("document.querySelector('.library-select').click()");
    assert.equal(await js("state.slides[0].audio"),'speech/Clip.wav');
    assert.ok(await js("!document.getElementById('media-library-modal').open"));
    await js("document.getElementById('undoBtn').click()");
    assert.equal(await js("state.slides[0].audio"),'speech/Second.wav');

    await js(`loadFromObject({schemaVersion:2,title:'Usage',openingImage:'Scene 2.png',
        globalAudioLayers:[{src:'audio/Clip.wav',allSlides:false,startSlide:2,endSlide:3}],
        slides:[{background:{src:'Scene 10.png'}, foregroundLayers:[{src:'Scene 10.png'}]},
            {background:{src:'Scene 2.png'}}, {audioLayers:[{src:'speech/Second.wav'},{src:'audio/Clip.wav'}]},
            {languageVersions:{tracks:[{src:'speech/Second.wav'}]}},
            ...Array.from({length:24},()=>({background:{src:'Picture 50.png'}}))]});
        state.slides[3].foregroundLayers.push({name:'Frames',src:null,effect:{name:'Frames',json:{
            engine:'frame-animation',config:{frames:['img/Scene%2010.png','img/Scene%2010.png']}}}});
        markUnsaved();
        window.fileButton = name => [...picker('Grid').children].find(row=>row.dataset.mediaFilename===name).querySelector('.library-select');
        void 0`);
    const beforeBrowse = await js('[changeVersion,generateFinalJSON()]');
    const hover = name => js(`fileButton(${JSON.stringify(name)}).dispatchEvent(new MouseEvent('mouseenter'));picker('UsageTip').innerText`);
    await open('img','editBgName');
    await set('Search','scene');
    assert.ok(await js("!document.querySelector('.library-used, #mediaLibDestinations')"));
    assert.match(await hover('Scene 20.png'),/Unused/);
    assert.match(await hover('Scene 2.png'),/Project Settings\s+Opening image/);
    // The first use is slide 1 even though this file is also used on slide 4.
    await set('Sort','slide-desc');
    assert.deepEqual(await ordered(),['Scene 2.png','Scene 10.png','Scene 20.png']);
    await set('Sort','slide-asc');
    assert.deepEqual(await ordered(),['Scene 10.png','Scene 2.png','Scene 20.png']);
    const tip = await hover('Scene 10.png');
    assert.ok(tip.includes('Used (2)') && tip.includes('Last modified') && tip.includes('Scene 10.png'));
    assert.match(tip,/Slide 1\s+Background, Foreground layer 1/);
    assert.match(tip,/Slide 4\s+Foreground layer 1 · Frame Animation/);
    assert.ok(await js(`(() => {
        const frame = picker('UsageTip').parentElement;
        const rect = frame.getBoundingClientRect();
        const box = document.getElementById('media-library-modal').getBoundingClientRect();
        const card = fileButton('Scene 10.png').getBoundingClientRect();
        const pointer = parseFloat(getComputedStyle(frame,'::before').left);
        return rect.left >= box.left && rect.right <= box.right && rect.top >= box.top && rect.bottom <= box.bottom
            && (rect.top >= card.bottom || rect.bottom <= card.top)
            && Math.abs(rect.left + pointer - card.left - card.width / 2) < 2;
    })()`));
    if (capture) await capture('usage-tooltip');
    await set('Search','Picture 50.png');
    const longTip = await hover('Picture 50.png');
    assert.ok(longTip.includes('Used (24)') && /Slide 28\s+Background/.test(longTip));
    assert.ok(await js("picker('UsageTip').scrollHeight > picker('UsageTip').clientHeight"));
    await close();

    await open('audio','globalAudioLayerName-0');
    await set('Sort','slide-asc');
    assert.deepEqual(await ordered(), ['Clip.wav','Second.wav']);
    const audioTip = await js("fileButton('Clip.wav').dispatchEvent(new FocusEvent('focus'));picker('UsageTip').innerText");
    assert.match(audioTip,/Slide 3\s+Global audio 1, Audio layer 1/);
    assert.ok(audioTip.includes('Used (2)'));
    await close();
    await open('speech','editAudioName');
    await set('Sort','slide-desc');
    assert.deepEqual(await ordered(), ['Second.wav','Clip.wav']);
    assert.match(await hover('Second.wav'),/Slide 4\s+Translated narration/);
    await close();
    assert.deepEqual(await js('[changeVersion,generateFinalJSON()]'),beforeBrowse);

    await open('img','editBgName');
    assert.equal(await js("picker('Sort').value"),'slide-asc');
    await js("fileButton('Scene 2.png').querySelector('img').click()");
    assert.deepEqual(await js("[activeSlideIndex,state.slides[0].bgImage,document.getElementById('media-library-modal').open]"),[0,'Scene 2.png',false]);
    await js("document.getElementById('undoBtn').click()");
    assert.equal(await js('state.slides[0].bgImage'),'Scene 10.png');
};
