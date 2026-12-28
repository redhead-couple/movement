const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../studio/maker/maker-engine.js'), 'utf8');

function element(id = '') {
  return {
    id, style: {}, listeners: new Map(), children: [],
    addEventListener(type, listener) { this.listeners.set(type, listener); },
    append(...children) { this.children.push(...children); },
    appendChild(child) { this.append(child); },
    replaceChildren(...children) { this.children = children; },
    set textContent(value) { this.text = String(value); this.children = []; },
    get textContent() { return (this.text || '') + this.children.map(child => child.textContent).join(''); }
  };
}

function bootMaker({ desktop = false, config = null, standalone = false, search = '', files = [], existingLabels = true } = {}) {
  const elements = new Map();
  for (const id of ['media-library-modal', 'img1Input', 'img2Input', 'overrideLabel',
    'overrideLabel2', 'overrideContainer1', 'overrideContainer2', 'mediaLibGrid',
    'mediaLibTitle', 'makerMediaImportBtn', 'slideshowInput', 'framesInput']) {
    elements.set(id, element(id));
  }
  if (!existingLabels) { elements.delete('overrideLabel'); elements.delete('overrideLabel2'); }
  const requests = [];
  const previews = [];
  const imports = [];
  const mediaUrl = name => '/media.php?p=user/story/img/' + name.replace(/^img\//, '');
  const top = {
    PROJECT_CONTEXT: { desktopMode: desktop, csrfToken: 'test-token' },
    MAKER_ENDPOINT: '/json-maker.php?project=story',
    getMakerMediaList: async () => files,
    resolveMakerMediaUrl: (_type, name) => desktop
      ? 'movement-project://workspace/story/img/' + name.replace(/^img\//, '')
      : mediaUrl(name),
    // The web editor also exposes this function; presence alone is not capability.
    importDesktopMediaForMaker: async type => {
      imports.push(type);
      if (!desktop) throw new Error('Desktop media importing is unavailable.');
      return { filename: 'chosen.webp', url: 'movement-project://workspace/story/img/chosen.webp' };
    }
  };
  const window = {
    top, location: { protocol: 'http:', search }, addEventListener() {},
    MakerAPI: {
      loadEditConfig(value) {
        previews.push([window.img1Data || value.imgSrc, window.img2Data || value.imgSrc2]);
      },
      run() { previews.push([window.img1Data, window.img2Data]); }
    }
  };
  if (standalone) window.top = window;
  let ready;
  const context = {
    window, URLSearchParams, FormData, console,
    sessionStorage: { getItem: () => config ? JSON.stringify({ config }) : null },
    document: {
      createElement: tag => Object.assign(element(), { tagName: tag.toUpperCase() }),
      getElementById: id => elements.get(id) || null,
      addEventListener: (_type, listener) => { ready = listener; }
    },
    fetch: async (url, options) => {
      requests.push({ url, options });
      return {
        blob: async () => ({}),
        json: async () => ({ status: 'success', filename: 'uploaded.webp' })
      };
    },
    FileReader: class {
      readAsDataURL() { this.onload({ target: { result: 'data:image/webp;base64,AAAA' } }); }
    },
    alert(message) { throw new Error(message); }
  };
  vm.runInNewContext(source, context);
  ready();
  return { window, elements, requests, previews, imports, mediaUrl };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('hosted makers open the shared browser and assign to the requested image input', async () => {
  const maker = bootMaker();
  maker.window.top.editorMediaLibrary = {
    open(type, choose) {
      assert.equal(type, 'img');
      choose('chosen.webp');
    }
  };
  await maker.window.openMediaLibrary('img', 'img2');
  await flush();
  assert.equal(maker.window.name2, 'chosen.webp');
  assert.equal(maker.requests[0].url, maker.mediaUrl('chosen.webp'));
});

test('web makers keep the browser picker and upload to the project endpoint', async () => {
  const maker = bootMaker();
  const input = maker.elements.get('img1Input');
  assert.equal(input.listeners.has('click'), false);
  assert.equal(input.listeners.has('change'), true);
  assert.equal(maker.elements.get('img2Input').listeners.has('click'), false);
  assert.equal(maker.elements.get('slideshowInput').listeners.has('click'), false);
  assert.equal(maker.elements.get('framesInput').listeners.has('click'), false);
  assert.equal(maker.elements.get('makerMediaImportBtn').listeners.has('click'), false);
  input.listeners.get('change')({ target: { files: [new Blob(['image'])] } });
  await flush();
  assert.equal(maker.imports.length, 0);
  assert.equal(maker.requests[0].url, '/json-maker.php?project=story');
  assert.equal(maker.requests[0].options.body.get('action'), 'upload_media');
  assert.equal(maker.requests[0].options.body.get('csrf_token'), 'test-token');
  assert.equal(maker.window.name1, 'uploaded.webp');
});

test('desktop makers still use native project media importing', async () => {
  const maker = bootMaker({ desktop: true });
  const input = maker.elements.get('img1Input');
  assert.equal(input.listeners.has('change'), false);
  let prevented = false;
  await input.listeners.get('click')({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(maker.imports, ['img']);
  assert.equal(maker.window.name1, 'chosen.webp');
  assert.equal(maker.requests[0].url, 'movement-project://workspace/story/img/chosen.webp');
});

test('edit preview uses preloaded sources before asynchronous image conversion completes', async () => {
  const maker = bootMaker({
    search: '?mode=edit&img=view1.webp',
    config: { imgSrc: 'img/view1.webp', preloadedData1: 'blob:http://redhead.local/saved-image' }
  });
  assert.equal(maker.previews[0][0], 'blob:http://redhead.local/saved-image');
  assert.equal(maker.requests[0].url, 'blob:http://redhead.local/saved-image');
  await flush();
  assert.equal(maker.window.img1Data, 'data:image/webp;base64,AAAA');
  assert.equal(maker.window.name1, 'view1.webp');
});

test('saved primary and secondary images resolve through the web project before edit hydration', async () => {
  const maker = bootMaker({
    search: '?mode=edit&img=slide.webp&imgUrl=%2Fmedia.php%3Fp%3Duser%2Fstory%2Fimg%2Fslide.webp',
    config: { imgSrc: 'img/view1.webp', imgSrc2: 'img/view2.webp' }
  });
  assert.deepEqual(maker.previews[0], [maker.mediaUrl('view1.webp'), maker.mediaUrl('view2.webp')]);
  assert.deepEqual(maker.requests.map(request => request.url), maker.previews[0]);
  await flush();
  assert.equal(maker.window.name1, 'view1.webp');
  assert.equal(maker.window.name2, 'view2.webp');
});

test('desktop edit hydration retains project protocol URLs', () => {
  const maker = bootMaker({ desktop: true, search: '?mode=edit', config: { imgSrc: 'img/view1.webp' } });
  assert.equal(maker.previews[0][0], 'movement-project://workspace/story/img/view1.webp');
});

test('a standalone maker uses the supplied project URL for its linked saved image', () => {
  const maker = bootMaker({
    standalone: true,
    search: '?mode=edit&img=view1.webp&imgUrl=%2Fmedia.php%3Fp%3Duser%2Fstory%2Fimg%2Fview1.webp',
    config: { imgSrc: 'img/view1.webp' }
  });
  assert.equal(maker.previews[0][0], maker.mediaUrl('view1.webp'));
});

test('standalone relative paths avoid duplicate img directories and retain data URLs', () => {
  const maker = bootMaker({
    standalone: true, search: '?mode=edit',
    config: { imgSrc: 'img/view1.webp', imgSrc2: 'data:image/webp;base64,BBBB' }
  });
  assert.equal(maker.previews[0][0], '/img/view1.webp');
  assert.equal(maker.previews[0][1], 'data:image/webp;base64,BBBB');
});

const markupName = '<img src=x onerror="globalThis.injected=true">\' & צילום.webp';

for (const existingLabels of [true, false]) {
  test(`URL image names are literal text (${existingLabels ? 'existing' : 'new'} label)`, () => {
    const maker = bootMaker({ standalone: true, existingLabels,
      search: '?img=' + encodeURIComponent(markupName) + '&imgUrl=data:image/png;base64,AAAA' });
    const label = existingLabels ? maker.elements.get('overrideLabel')
      : maker.elements.get('overrideContainer1').children[0];
    assert.equal(label.children[1].tagName, 'STRONG');
    assert.equal(label.children[1].textContent, markupName);
    assert.equal(label.innerHTML, undefined);
    assert.equal(maker.window.imgName, markupName);
  });
}

for (const desktop of [false, true]) {
  test(`${desktop ? 'desktop' : 'web'} saved effect filenames are text and library URLs cannot create attributes`, async () => {
    const maker = bootMaker({ desktop, search: '?mode=edit',
      config: { imgSrc: 'img/' + markupName, imgSrc2: 'img/' + markupName }, files: [markupName] });
    assert.equal(maker.elements.get('overrideLabel2').children[1].textContent, markupName);
    await maker.window.openMediaLibrary('img');
    const image = maker.elements.get('mediaLibGrid').children[0].children[0].children[0];
    assert.equal(image.tagName, 'IMG');
    assert.ok(image.src.endsWith(markupName));
    assert.equal(image.onerror, undefined);
    assert.equal(image.loading, 'lazy');
  });
}
