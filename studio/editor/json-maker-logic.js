// --- State Management ---
const PROJECT_CONTEXT = window.PROJECT_CONTEXT || {};
const MAKER_ENDPOINT = PROJECT_CONTEXT.makerEndpoint || 'json-maker.php';
const DESKTOP_BRIDGE = window.movementDesktop || null;
const DESKTOP_MODE = !!PROJECT_CONTEXT.desktopMode;
// CSRF token emitted by json-maker.php into PROJECT_CONTEXT
function getCsrfToken() {
    return (window.PROJECT_CONTEXT && window.PROJECT_CONTEXT.csrfToken) || '';
}
const LOCAL_PREVIEW_STORAGE_KEY = PROJECT_CONTEXT.previewStorageKey || 'timelineJsonStudio.previewProject';
window.MAKER_ENDPOINT = MAKER_ENDPOINT;
const PLAYER_URL = PROJECT_CONTEXT.playerUrl || (DESKTOP_MODE ? '/studio/player/local-player.html' : 'index.php');
const IMG_BASE_URL = PROJECT_CONTEXT.imgBaseUrl || 'img/';
window.IMG_BASE_URL = IMG_BASE_URL;
const SPEECH_BASE_URL = PROJECT_CONTEXT.speechBaseUrl || 'speech/';
const AUDIO_BASE_URL = PROJECT_CONTEXT.audioBaseUrl || 'audio/';
const localAssetFiles = new Map();
const localAssetUrls = new Map();
let activeProjectAssetBase = '';
let desktopMediaVersion = Date.now();
let currentProjectMediaOverview = null;

let state = {
    title: "",
    description: "",
    openingImage: null, // File object or string filename
    defaultDuration: 5,
    globalAudioLayers: [],
    slides: []
};

let activeSlideIndex = 0;
let activeEffectTarget = null; // 'bg' or 'fg' - tracks which effect input opened the modal
let unsavedChanges = false; // Track if the user has made changes since last save/load
let changeVersion = 0;
let pendingLocalPlayerPayload = null;
let activeProjectRevision = null;
let activePublicationState = { isPublished: false, publishedAt: null };

// Helper to mark changes
function markUnsaved() {
    changeVersion += 1;
    if (window.editorHistory && !window.editorHistory.record()) return clearUnsaved();
    showUnsaved();
}

function showUnsaved() {
    unsavedChanges = true;
    const saveBtn = document.getElementById('saveProjectBtn');
    if (saveBtn && saveBtn.textContent === "Save Slideshow") {
        saveBtn.textContent = "* Save Slideshow"; // Visual indicator
    }
    const playBtn = document.getElementById('playSlideshowBtn');
    const playCurrentBtn = document.getElementById('playFromCurrentBtn');

    if (playBtn) {
        playBtn.style.backgroundColor = 'var(--danger)';
        playBtn.textContent = 'Save First to Play';
        playBtn.title = 'You have unsaved changes. Save the slideshow before playing.';
    }

    if (playCurrentBtn) {
        playCurrentBtn.style.backgroundColor = 'var(--danger)';
        playCurrentBtn.textContent = 'Save First to Play';
        playCurrentBtn.title = 'You have unsaved changes. Save the slideshow before playing.';
    }
}

// Helper to clear changes mark
function clearUnsaved(resetHistory = false) {
    unsavedChanges = false;
    if (resetHistory) window.editorHistory?.reset();
    const saveBtn = document.getElementById('saveProjectBtn');
    if (saveBtn && saveBtn.textContent === "* Save Slideshow") {
        saveBtn.textContent = "Save Slideshow";
    }
    const playBtn = document.getElementById('playSlideshowBtn');
    const playCurrentBtn = document.getElementById('playFromCurrentBtn');

    if (playBtn) {
        playBtn.style.backgroundColor = '#10b981'; // Original green
        playBtn.textContent = 'Play Slideshow';
        playBtn.title = 'Play the slideshow from the beginning';
    }

    if (playCurrentBtn) {
        playCurrentBtn.style.backgroundColor = '#3b82f6'; // Original blue
        playCurrentBtn.textContent = 'Play from Current Slide';
        playCurrentBtn.title = 'Play the slideshow starting from the current slide';
    }
}

function completeProjectSave(savedChangeVersion, message, savedSnapshot) {
    // A successful response acknowledges only the snapshot sent in that request.
    // Edits made while awaiting IPC, HTTP, or replacement confirmation still need saving.
    const matches = savedSnapshot ? window.editorHistory.acknowledge(savedSnapshot) : changeVersion === savedChangeVersion;
    if (matches) clearUnsaved();
    else showUnsaved();
    els.saveStatus.textContent = unsavedChanges
        ? `${message}. New changes are not saved yet.`
        : message;
    setTimeout(() => els.saveStatus.textContent = '', 5000);
}

// --- Utils ---
function getFileName(obj) {
    if (!obj) return null;
    if (typeof obj === 'string') {
        if (isDirectAssetUrl(obj)) return obj;
        return obj.replace(/^(?:img|speech|audio)\//i, '');
    }
    if (obj instanceof File) return obj.name;
    return null;
}

function isDirectAssetUrl(src) {
    return typeof src === 'string' && (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('/') || src.startsWith('//'));
}

function normalizeLocalAssetKey(value) {
    return String(value || '')
        .replace(/\\/g, '/')
        .replace(/^\.\/+/, '')
        .replace(/^\/+/, '');
}

function localAssetKeyFor(src, fallbackFolder = '') {
    const val = normalizeLocalAssetKey(src);
    if (!val || isDirectAssetUrl(val)) return '';
    if (val.startsWith('img/') || val.startsWith('speech/') || val.startsWith('audio/')) return val;
    return fallbackFolder ? `${fallbackFolder.replace(/\/+$/, '')}/${val}` : val;
}

function rememberLocalAsset(key, file) {
    const cleanKey = normalizeLocalAssetKey(key);
    if (!cleanKey || !file) return;
    localAssetFiles.set(cleanKey, file);
    localAssetFiles.set(cleanKey.toLowerCase(), file);
}

function getLocalAssetFile(src, fallbackFolder = '') {
    const key = localAssetKeyFor(src, fallbackFolder);
    if (!key) return null;
    return localAssetFiles.get(key) || localAssetFiles.get(key.toLowerCase()) || null;
}

function getLocalAssetUrl(src, fallbackFolder = '') {
    const file = getLocalAssetFile(src, fallbackFolder);
    if (!file) return '';
    const key = `${fallbackFolder}:${localAssetKeyFor(src, fallbackFolder)}`;
    if (!localAssetUrls.has(key)) {
        localAssetUrls.set(key, URL.createObjectURL(file));
    }
    return localAssetUrls.get(key);
}

function mediaSrcForFolder(src, folder) {
    if (!src) return '';
    if (typeof src === 'string' && isDirectAssetUrl(src)) return src;
    const name = getFileName(src);
    if (!name) return '';
    if (typeof src === 'string' && isDirectAssetUrl(src)) return src;
    return `${folder}/${name}`;
}

function resolveAudioPreviewUrl(src, layerIndex = 0) {
    if (!src) return '';
    if (src instanceof File) return URL.createObjectURL(src);
    const val = String(src).trim();
    if (isDirectAssetUrl(val)) return val;
    if (val.startsWith('speech/')) return buildMediaPreviewUrl(SPEECH_BASE_URL, val.slice(7));
    if (val.startsWith('audio/')) return buildMediaPreviewUrl(AUDIO_BASE_URL, val.slice(6));
    return buildMediaPreviewUrl(layerIndex === 0 ? SPEECH_BASE_URL : AUDIO_BASE_URL, val.replace(/^\/+/, ''));
}

function buildMediaPreviewUrl(baseUrl, filename) {
    if (!filename) return '';
    const folder = baseUrl === IMG_BASE_URL ? 'img' : (baseUrl === AUDIO_BASE_URL ? 'audio' : 'speech');
    const projectUrl = buildProjectAssetUrl(filename, folder);
    if (projectUrl) return projectUrl;
    const localUrl = getLocalAssetUrl(filename, folder);
    if (localUrl) return localUrl;
    const cleanBase = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
    const cleanName = String(filename)
        .replace(/^\/+/, '')
        .replace(new RegExp(`^${folder}/`, 'i'), '')
        .split('/')
        .map(encodePathPart)
        .join('/');
    return cleanBase + cleanName;
}

window.resolveMakerMediaUrl = function (type, filename) {
    const mediaType = type === 'audio' ? 'audio' : (type === 'speech' ? 'speech' : 'img');
    const baseUrl = mediaType === 'img' ? IMG_BASE_URL : (mediaType === 'audio' ? AUDIO_BASE_URL : SPEECH_BASE_URL);
    return buildMediaPreviewUrl(baseUrl, filename);
};

window.getMakerMediaList = async function (type) {
    const mediaType = type === 'audio' ? 'audio' : (type === 'speech' ? 'speech' : 'img');
    if (DESKTOP_MODE) {
        if (!DESKTOP_BRIDGE) throw new Error('The desktop bridge is unavailable.');
        return DESKTOP_BRIDGE.listProjectMedia(
            PROJECT_CONTEXT.workspaceId,
            PROJECT_CONTEXT.project,
            mediaType
        );
    }
    const formData = new FormData();
    formData.append('action', 'list_media');
    formData.append('csrf_token', getCsrfToken());
    const res = await fetch(MAKER_ENDPOINT, { method: 'POST', body: formData });
    const data = await res.json();
    if (data.status !== 'success') throw new Error(data.message || 'Could not scan media.');
    return mediaType === 'img' ? data.media.img : (mediaType === 'audio' ? data.media.audio : data.media.speech);
};

function encodePathPart(part) {
    try {
        return encodeURIComponent(decodeURIComponent(part));
    } catch (e) {
        return encodeURIComponent(part);
    }
}

function buildReplaceExistingMessage(files, fallbackMessage) {
    if (!Array.isArray(files) || files.length === 0) {
        return fallbackMessage || 'A file with this name already exists. Would you like to Replace it, or click Browse Lib to use the version already in your library?';
    }

    if (files.length === 1) {
        return `The file "${files[0]}" already exists.\n\nAre you sure you want to replace the existing file?`;
    }

    return `These files already exist:\n- ${files.join('\n- ')}\n\nAre you sure you want to replace the existing files?`;
}

async function postUploadWithConfirmation(file, replaceExisting = false, mediaKind = '') {
    if (DESKTOP_MODE) {
        throw new Error('Use the protected desktop Choose or Import New button to add media.');
    }
    const formData = new FormData();
    formData.append('action', 'upload_media');
    formData.append('file', file);
    formData.append('csrf_token', getCsrfToken());
    if (mediaKind) {
        formData.append('media_kind', mediaKind);
    }

    if (replaceExisting) {
        formData.append('replace_existing', '1');
    }

    const res = await fetch(MAKER_ENDPOINT, { method: 'POST', body: formData });
    const text = await res.text();
    let data = {};
    try {
        data = JSON.parse(text);
    } catch (err) {
        console.error('Non-JSON upload response:', text);
        if (text.includes('POST Content-Length') || res.status === 413) {
            data = { status: 'error', message: 'File is too large. Please upload an MP3 smaller than your server limits.' };
        } else {
            try { data = JSON.parse(text.slice(text.indexOf('{'))); } catch (e) { }
        }
    }

    if (data.status === 'needs_confirmation' && !replaceExisting) {
        const confirmed = window.confirm(buildReplaceExistingMessage(data.files, data.message));
        if (!confirmed) {
            return { cancelled: true, data };
        }
        return postUploadWithConfirmation(file, true, mediaKind);
    }

    if (replaceExisting && res.ok && data.status === 'success' && (mediaKind === 'speech' || mediaKind === 'audio')) {
        clipDurations.delete(resolveAudioPreviewUrl(data.filename, mediaKind === 'speech' ? 0 : 1));
    }
    return { res, data };
}

// Cache object URLs to avoid memory leaks
const urlCache = new WeakMap();
function getObjectUrl(file) {
    if (!file || !(file instanceof File)) {
        if (typeof file === 'string' && isDirectAssetUrl(file)) {
            return file;
        }
        if (typeof file === 'string') {
            const projectUrl = buildProjectAssetUrl(file, 'img');
            if (projectUrl) return projectUrl;
            const localUrl = getLocalAssetUrl(file, 'img');
            if (localUrl) return localUrl;
        }
        // If it's a string, attempt to show from img/ folder for preview purposes
        if (typeof file === 'string' && (file.endsWith('.jpg') || file.endsWith('.png') || file.endsWith('.webp') || file.endsWith('.jpeg'))) {
            return IMG_BASE_URL + getFileName(file);
        }
        return null;
    }
    if (urlCache.has(file)) return urlCache.get(file);
    const url = URL.createObjectURL(file);
    urlCache.set(file, url);
    return url;
}

function buildPlayerPreviewUrl(params = {}) {
    const url = new URL(PLAYER_URL, DESKTOP_MODE ? window.location.href : window.location.origin);
    url.searchParams.set('t', Date.now());
    url.searchParams.set('preview', 'editor');
    Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) url.searchParams.set(key, value);
    });
    return DESKTOP_MODE ? url.href : url.pathname + url.search;
}

function encodePathForUrl(pathValue) {
    return normalizeLocalAssetKey(pathValue)
        .split('/')
        .filter(Boolean)
        .map(part => {
            try {
                return encodeURIComponent(decodeURIComponent(part));
            } catch (err) {
                return encodeURIComponent(part);
            }
        })
        .join('/');
}

function buildProjectAssetUrl(src, fallbackFolder = '') {
    if (!activeProjectAssetBase || !src || src instanceof File) return '';
    if (typeof src !== 'string' || isDirectAssetUrl(src)) return '';

    const val = normalizeLocalAssetKey(src);
    if (!val) return '';

    const relativePath = (val.startsWith('img/') || val.startsWith('speech/') || val.startsWith('audio/'))
        ? val
        : `${fallbackFolder.replace(/\/+$/, '')}/${val}`;

    const assetUrl = activeProjectAssetBase + encodePathForUrl(relativePath);
    return DESKTOP_MODE ? `${assetUrl}?v=${desktopMediaVersion}` : assetUrl;
}

async function chooseDesktopProjectMedia(type, targetInputId = '', assignToTarget = true) {
    if (!DESKTOP_MODE || !DESKTOP_BRIDGE || typeof DESKTOP_BRIDGE.chooseProjectMedia !== 'function') {
        throw new Error('Desktop media importing is unavailable.');
    }

    const result = await DESKTOP_BRIDGE.chooseProjectMedia(
        PROJECT_CONTEXT.workspaceId,
        PROJECT_CONTEXT.project,
        type
    );
    if (!result || result.cancelled) return { cancelled: true };
    if (result.status !== 'success' || !result.filename) {
        throw new Error('The selected media file could not be imported.');
    }

    desktopMediaVersion = Date.now();
    // A confirmed overwrite changes the media even when the stored path is unchanged.
    if ((type === 'speech' || type === 'audio') && result.disposition === 'replaced') {
        invalidateReplacedAudioPreviewFile(type, result.filename);
        const speech = state.slides[activeSlideIndex]?.audio;
        if (!assignToTarget && type === 'speech' && audioPreviewSourceKey(speech, 0) === `speech/${result.filename}`) {
            showAudioDuration('audioDuration-0', speech, 0);
        }
    }
    if (assignToTarget && targetInputId) {
        activeMediaLibType = type === 'img' ? 'img' : 'audio';
        activeMediaLibFolder = type;
        activeMediaLibTarget = targetInputId;
        window.selectMediaFromLib(result.filename);
    }

    if (els.saveStatus) {
        const action = result.disposition === 'replaced'
            ? 'Replaced'
            : (result.disposition === 'existing' ? 'Using existing' : 'Imported');
        els.saveStatus.textContent = `${action} ${result.filename}`;
        setTimeout(() => {
            if (els.saveStatus && els.saveStatus.textContent.includes(result.filename)) {
                els.saveStatus.textContent = '';
            }
        }, 4000);
    }
    return result;
}

window.chooseMediaForTarget = async function (type, targetInputId, browserInputId) {
    if (DESKTOP_MODE) {
        try {
            await chooseDesktopProjectMedia(type, targetInputId, true);
        } catch (error) {
            console.error('Desktop media import failed:', error);
            alert(error && error.message ? error.message : 'Could not import the selected media file.');
        }
        return;
    }
    const browserInput = document.getElementById(browserInputId);
    if (browserInput) browserInput.click();
};

window.importDesktopMediaForMaker = async function (type = 'img') {
    const result = await chooseDesktopProjectMedia(type, '', false);
    if (!result || result.cancelled) return result;
    return {
        ...result,
        url: buildProjectAssetUrl(result.filename, type)
    };
};

// Batch imports never assign to a layer and never use the replacement API.
window.prepareDesktopImagesForMaker = async function () {
    if (!DESKTOP_MODE || !DESKTOP_BRIDGE?.prepareProjectImages) throw new Error('Batch image import is unavailable.');
    const prepared = await DESKTOP_BRIDGE.prepareProjectImages(PROJECT_CONTEXT.workspaceId, PROJECT_CONTEXT.project);
    if (prepared.cancelled) return null;
    return {
        items: prepared.items,
        commit: async items => {
            const result = await DESKTOP_BRIDGE.commitProjectImages(prepared.token, items.map(i => i.id));
            desktopMediaVersion = Date.now();
            return result;
        },
        cancel: () => DESKTOP_BRIDGE.cancelProjectImages(prepared.token)
    };
};

window.importDesktopImageBatch = async function () {
    const prepared = await window.prepareDesktopImagesForMaker();
    if (!prepared) return { cancelled: true };
    try {
        const chosen = await window.MovementImageImport.review(prepared.items);
        if (!chosen) return { cancelled: true };
        const result = chosen.items.length ? await prepared.commit(chosen.items) : { status: 'success', files: [] };
        result.message = window.MovementImageImport.resultMessage(prepared.items, result.files.length);
        return result;
    } finally { await prepared.cancel(); }
};

function openPlaybackModal(params = {}) {
    const pbModal = document.getElementById('playback-modal');
    const pbIframe = document.getElementById('playback-iframe');

    if (!pbModal || !pbIframe) return;

    if (DESKTOP_MODE) {
        let payload;
        try {
            payload = createLocalPlayerPayload();
        } catch (err) {
            alert(err && err.message ? err.message : 'Could not prepare offline playback media.');
            return;
        }
        const refresh = window.refreshEffectRhythms?.(payload.flowData);
        if (refresh) {
            pendingLocalPlayerPayload = null;
            pbModal.rhythmRequest = refresh;
            return refresh.then(() => {
                if (pbModal.rhythmRequest === refresh) showPreview();
            });
        }
        showPreview();
        function showPreview() {
            pbModal.rhythmRequest = null;
            pendingLocalPlayerPayload = payload;
            const sendPayload = () => {
                if (pendingLocalPlayerPayload !== payload) return;
                if (pbIframe.contentWindow) {
                    pbIframe.contentWindow.postMessage(payload, '*');
                }
            };
            pbIframe.onload = sendPayload;
            pbIframe.src = buildPlayerPreviewUrl(params);
            pbModal.style.display = 'block';
            setTimeout(sendPayload, 200);
        }
        return;
    }

    pbIframe.src = buildPlayerPreviewUrl(params);
    pbModal.style.display = 'block';
}

function buildLocalAwareUrl(path) {
    if (window.location.protocol === 'file:') {
        return new URL(path.replace(/^\/+/, ''), new URL('../../', window.location.href));
    }
    return new URL(path, window.location.origin);
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[char]));
}

// --- DOM Elements ---
const els = {
    // Top config
    title: document.getElementById('projectTitle'),
    description: document.getElementById('projectDescription'),
    openImgInput: document.getElementById('openingImageInput'),
    openImgPreview: document.getElementById('openingImagePreview'),
    openImgPlaceholder: document.getElementById('openingImagePlaceholder'),
    defDuration: document.getElementById('defaultDuration'),
    globalAudioLayersList: document.getElementById('globalAudioLayersList'),
    addGlobalAudioLayerBtn: document.getElementById('addGlobalAudioLayerBtn'),

    // Timeline
    timeline: document.getElementById('timelineContainer'),
    addSlideBtn: document.getElementById('addSlideBtn'),

    // Editor
    editorHeader: document.getElementById('editorHeader'),
    editorContent: document.getElementById('editorContent'),
    slideText: document.getElementById('editSlideText'),

    bgInput: document.getElementById('editBgInput'),
    bgName: document.getElementById('editBgName'),
    fgInput: document.getElementById('editFgInput'),
    fgName: document.getElementById('editFgName'),
    audioInput: document.getElementById('editAudioInput'),
    audioName: document.getElementById('editAudioName'),
    audioVolume: document.getElementById('editAudioVolume'),
    audioVolumeValue: document.getElementById('editAudioVolumeValue'),
    audioLayersList: document.getElementById('audioLayersList'),
    addAudioLayerBtn: document.getElementById('addAudioLayerBtn'),
    foregroundLayersList: document.getElementById('foregroundLayersList'),
    addForegroundLayerBtn: document.getElementById('addForegroundLayerBtn'),

    durationMode: document.getElementById('editDurationMode'),
    duration: document.getElementById('editDuration'),
    durationField: document.getElementById('durationField'),
    durationLabel: document.getElementById('durationLabel'),
    durationSpeech: document.getElementById('durationSpeech'),
    durationTotal: document.getElementById('durationTotal'),
    durationHint: document.getElementById('durationHint'),
    transition: document.getElementById('editTransition'),
    transitionAdvancedName: document.getElementById('transitionAdvancedName'),
    transitionHubBtn: document.getElementById('transitionHubBtn'),
    transitionEditBtn: document.getElementById('transitionEditBtn'),
    transitionJsonBtn: document.getElementById('transitionJsonBtn'),
    transitionClearBtn: document.getElementById('transitionClearBtn'),

    bgEffect: document.getElementById('editBgEffect'),
    fgEffect: document.getElementById('editFgEffect'),

    duplicateBtn: document.getElementById('duplicateSlideBtn'),
    delBtn: document.getElementById('deleteSlideBtn'),

    // Preview
    previewBg: document.getElementById('previewBg'),
    previewFg: document.getElementById('previewFg'),
    previewPlaceholder: document.getElementById('previewPlaceholder'),

    // Global Actions
    saveBtn: document.getElementById('saveProjectBtn'),
    exportBtn: document.getElementById('exportJsonBtn'),
    saveStatus: document.getElementById('saveStatus'),
    projectMediaBtn: document.getElementById('openProjectMediaManagerBtn'),

    // Effects modal
    modal: document.getElementById('effects-modal'),
    iframe: document.getElementById('effects-iframe'),

    // Transitions modal
    transitionsModal: document.getElementById('transitions-modal'),
    transitionsIframe: document.getElementById('transitions-iframe'),

    // Effect Edit modal
    editModal: document.getElementById('effect-edit-modal'),
    editName: document.getElementById('effectEditName'),
    editJson: document.getElementById('effectEditJson'),
    editError: document.getElementById('effectEditError')
};

window.renderOpeningImagePreview = function () {
    if (!els.openImgPreview || !els.openImgPlaceholder) return;

    if (state.openingImage) {
        els.openImgPreview.style.display = 'block';
        els.openImgPlaceholder.style.display = 'none';

        let url;
        if (state.openingImage instanceof File) {
            url = getObjectUrl(state.openingImage);
        } else if (typeof state.openingImage === 'string') {
            url = getObjectUrl(state.openingImage) || (isDirectAssetUrl(state.openingImage) ? state.openingImage : IMG_BASE_URL + state.openingImage);
        }

        if (url) {
            els.openImgPreview.src = url;
        }
    } else {
        els.openImgPreview.style.display = 'none';
        els.openImgPlaceholder.style.display = 'block';
        els.openImgPlaceholder.textContent = 'No Image';
        els.openImgPreview.src = '';
    }
};

// --- Initialization ---
function init() {
    bindGlobalEvents();
    bindEditorEvents();
    addSlide(); // Start with 1 empty slide
    renderAll();
    window.editorHistory = createEditorHistory();
}

function createEmptySlide() {
    return {
        ...(state.slides.some(slide => slide.id) ? { id: newSlideLinkId() } : {}),
        text: "",
        bgImage: null,
        fgImage: null,
        foregroundLayers: [],
        audio: null,
        audioLayers: [],
        duration: null,
        afterSpeechSeconds: null,
        bgEffect: null, // Will store {name: "morph-effect", json: {...}}
        fgEffect: null,
        transition: "fade",
        transitionDraft: createDefaultTransitionDraft()
    };
}

function createDefaultTransitionDraft() {
    return {
        version: 1,
        enabled: false,
        name: '',
        engine: 'soft-wipe',
        direction: 'left',
        duration: 1,
        easing: 'ease',
        intensity: 0.5
    };
}

function normalizeTransitionDraft(slide) {
    if (!slide) return createDefaultTransitionDraft();
    const raw = slide.transitionDraft && typeof slide.transitionDraft === 'object' ? slide.transitionDraft : {};
    const draft = {
        ...createDefaultTransitionDraft(),
        ...raw
    };

    draft.enabled = !!draft.enabled;
    draft.name = typeof draft.name === 'string' ? draft.name : '';
    draft.engine = typeof draft.engine === 'string' && draft.engine ? draft.engine : 'soft-wipe';
    draft.direction = typeof draft.direction === 'string' && draft.direction ? draft.direction : 'left';
    draft.duration = Math.max(0.1, Math.min(10, Number(draft.duration) || 1));
    draft.easing = typeof draft.easing === 'string' && draft.easing ? draft.easing : 'ease';
    draft.intensity = Math.max(0, Math.min(1, Number(draft.intensity) || 0));

    slide.transitionDraft = draft;
    return draft;
}

function normalizeAudioLayersForSlide(slide) {
    if (!slide) return [];

    if (!Array.isArray(slide.audioLayers)) {
        slide.audioLayers = [];
    }

    if (slide.audio && slide.audioLayers.length === 0) {
        slide.audioLayers.push({ name: 'Speech', src: slide.audio, volume: 1 });
    }

    slide.audioLayers = slide.audioLayers.map((layer, index) => ({
        name: layer && layer.name ? layer.name : (index === 0 ? 'Speech' : `Audio ${index + 1}`),
        src: layer ? (layer.src || null) : null,
        volume: Math.max(0, Math.min(1, Number(layer && layer.volume != null ? layer.volume : 1)))
    }));

    slide.audio = slide.audioLayers[0] ? slide.audioLayers[0].src : null;
    return slide.audioLayers;
}

function getAudioLayer(slide, index) {
    const layers = normalizeAudioLayersForSlide(slide);
    while (layers.length <= index) {
        layers.push({ name: index === 0 ? 'Speech' : `Audio ${index + 1}`, src: null, volume: 1 });
    }
    slide.audio = layers[0] ? layers[0].src : null;
    return layers[index];
}

function setAudioLayerValue(index, patch) {
    const slide = state.slides[activeSlideIndex];
    if (!slide) return;

    const layer = getAudioLayer(slide, index);
    if (Object.prototype.hasOwnProperty.call(patch, 'src')) {
        invalidateAudioPreviewForLayer(slide, index, patch.src);
    }
    Object.assign(layer, patch);
    if (index === 0) slide.audio = layer.src || null;
    if ('src' in patch) showAudioDuration('audioDuration-' + index, layer.src, index);
    markUnsaved();
    renderTimeline();
}

function normalizeGlobalAudioLayers() {
    if (!Array.isArray(state.globalAudioLayers)) {
        state.globalAudioLayers = [];
    }

    state.globalAudioLayers = state.globalAudioLayers.map((layer, index) => ({
        name: layer && layer.name ? layer.name : `Global Audio ${index + 1}`,
        src: layer ? (layer.src || null) : null,
        volume: Math.max(0, Math.min(1, Number(layer && layer.volume != null ? layer.volume : 1))),
        allSlides: layer ? layer.allSlides !== false : true,
        startSlide: layer && layer.startSlide ? Math.max(1, parseInt(layer.startSlide, 10) || 1) : 1,
        endSlide: layer && layer.endSlide ? Math.max(1, parseInt(layer.endSlide, 10) || 1) : null,
        loop: layer ? layer.loop !== false : true
    }));

    return state.globalAudioLayers;
}

function setGlobalAudioLayerValue(index, patch) {
    const layers = normalizeGlobalAudioLayers();
    while (layers.length <= index) {
        layers.push({ name: `Global Audio ${layers.length + 1}`, src: null, volume: 1, allSlides: true, startSlide: 1, endSlide: null, loop: true });
    }
    layers[index] = { ...layers[index], ...patch };
    if ('src' in patch) showAudioDuration('globalAudioDuration-' + index, patch.src, 1);
    markUnsaved();
}

function normalizeForegroundLayersForSlide(slide) {
    if (!slide) return [];

    if (!Array.isArray(slide.foregroundLayers)) {
        slide.foregroundLayers = [];
    }

    if ((slide.fgImage || slide.fgEffect) && slide.foregroundLayers.length === 0) {
        slide.foregroundLayers.push({
            name: 'Foreground 1',
            src: slide.fgImage || null,
            effect: slide.fgEffect || null
        });
    }

    slide.foregroundLayers = slide.foregroundLayers.map((layer, index) => ({
        ...(layer?.kind === 'text' ? MovementText.normalize(layer) : {}),
        ...(layer?.link ? { link: layer.link } : {}),
        name: layer && layer.name ? layer.name : `Foreground ${index + 1}`,
        src: layer?.kind === 'text' ? null : layer ? (layer.src || null) : null,
        effect: layer?.kind === 'text' ? null : layer ? (layer.effect || null) : null
    }));

    const firstLayer = slide.foregroundLayers[0] || null;
    slide.fgImage = firstLayer ? firstLayer.src : null;
    slide.fgEffect = firstLayer ? firstLayer.effect : null;
    return slide.foregroundLayers;
}

function getForegroundLayer(slide, index) {
    const layers = normalizeForegroundLayersForSlide(slide);
    while (layers.length <= index) {
        layers.push({ name: `Foreground ${layers.length + 1}`, src: null, effect: null });
    }
    const firstLayer = layers[0] || null;
    slide.fgImage = firstLayer ? firstLayer.src : null;
    slide.fgEffect = firstLayer ? firstLayer.effect : null;
    return layers[index];
}

// Audited built-in makers/engines use imgSrc for the layer's primary image.
// Slideshow has an independent images list; scattered-orbs has no image input.
// Unknown/custom engines must establish their own image contract first.
const LAYER_IMAGE_EFFECT_ENGINES = new Set([
    'transform', 'zoom', 'blur', 'darken', 'sequencer', 'flash', 'color-spread',
    'frame-animation', 'wipe', 'reveal', 'slide', 'morph', 'rain', 'affection', 'ghost',
    'highlight', 'pulses', 'puppet','magnify', 'focus-formation', 'scattered-idea', 'diverge', 'route', 'travel',
    'cursor-move-and-click', 'ripple', 'wave', 'reflections', 'soft-glow', 'appear', 'depth', 'adding-items-into-area'
]);

function syncEffectLayerImage(effect, previousSource, nextSource) {
    const definition = effect && typeof effect === 'object' ? effect.json : null;
    const config = definition && definition.config;
    if (!definition || !LAYER_IMAGE_EFFECT_ENGINES.has(definition.engine)
        || !config || typeof config.imgSrc !== 'string' || !config.imgSrc
        || !previousSource || !nextSource) return effect;

    // Only follow a proven link to the old layer image. Do not repair saved
    // mismatches or rewrite secondary images, lists, or arbitrary config paths.
    const imageRef = source => {
        const name = typeof source === 'string' ? source : getFileName(source);
        if (!name) return '';
        return isDirectAssetUrl(name) ? name : `img/${name.replace(/^img\//i, '')}`;
    };
    const previousRef = imageRef(previousSource);
    const nextRef = imageRef(nextSource);
    if (!previousRef || !nextRef
        || imageRef(config.imgSrc) !== previousRef) return effect;

    const imgSrc = isDirectAssetUrl(nextRef) || /^img\//i.test(config.imgSrc)
        ? nextRef : nextRef.replace(/^img\//i, '');
    if (definition.engine === 'focus-formation' && config.energyVersion === 1 && previousRef !== nextRef) {
        const sources = Array.isArray(config.extraSources)
            ? { extraSources: config.extraSources.map(source => ({ ...source, mask: [] })) } : {};
        return { ...effect, json: { ...definition, config: { ...config, ...sources, imgSrc, mask: [] } } };
    }
    if (definition.engine === 'depth' && previousRef !== nextRef
        && ('depthMap' in config || 'edits' in config || 'protection' in config || 'estimate' in config)) {
        // A depth map and its corrections belong to one specific picture.
        return { ...effect, json: { ...definition, config: {
            ...config, imgSrc, depthMap: [], edits: [], protection: [], estimate: 'simple'
        } } };
    }
    if (previousRef !== nextRef && ((definition.engine === 'flash' && config.lightVersion === 1)
        || (definition.engine === 'pulses' && config.pulseVersion === 1))) {
        // Reuse paths and timing while removing areas tied to the previous image.
        const clearArea = point => Array.isArray(point?.mask) ? { ...point, mask: [] } : point;
        const next = { ...clearArea(config), imgSrc };
        const extra = definition.engine === 'flash' ? 'extraLights' : 'extraPulses';
        if (Array.isArray(config[extra])) next[extra] = config[extra].map(clearArea);
        return { ...effect, json: { ...definition, config: next } };
    }
    if (definition.engine === 'reflections' && previousRef !== nextRef
        && ('mask' in config || 'floorY' in config)) {
        // The painted region and measured floor belong to the previous picture.
        return { ...effect, json: { ...definition, config: {
            ...config, imgSrc, mask: [], floorY: 0
        } } };
    }
    return { ...effect, json: { ...definition, config: { ...config, imgSrc } } };
}

function setBackgroundImage(slide, source) {
    slide.bgEffect = syncEffectLayerImage(slide.bgEffect, slide.bgImage, source);
    slide.bgImage = source;
}

function setForegroundLayerValue(index, patch, deferChange = false) {
    const slide = state.slides[activeSlideIndex];
    if (!slide) return;

    const layer = getForegroundLayer(slide, index);
    if (Object.prototype.hasOwnProperty.call(patch, 'src')
        && !Object.prototype.hasOwnProperty.call(patch, 'effect')) {
        layer.effect = syncEffectLayerImage(layer.effect, layer.src, patch.src);
    }
    Object.assign(layer, patch);
    if (index === 0) {
        slide.fgImage = layer.src || null;
        slide.fgEffect = layer.effect || null;
    }
    if (deferChange) return;
    markUnsaved();
    renderTimeline();
}

function parseForegroundTarget(target) {
    if (target === 'fg') return 0;
    if (typeof target === 'string' && target.startsWith('fg:')) {
        const index = parseInt(target.slice(3), 10);
        return Number.isFinite(index) ? index : 0;
    }
    return 0;
}

function getForegroundTargetLayer(target) {
    const slide = state.slides[activeSlideIndex];
    if (!slide) return null;
    return getForegroundLayer(slide, parseForegroundTarget(target));
}

// --- Event Binding ---
function bindGlobalEvents() {
    els.title.addEventListener('input', e => { state.title = e.target.value; markUnsaved(); });
    els.description.addEventListener('input', e => { state.description = e.target.value; markUnsaved(); });

    els.openImgInput.addEventListener('change', async e => {
        const file = e.target.files[0];
        if (file) {
            if (els.openImgPreview) els.openImgPreview.style.display = 'none';
            if (els.openImgPlaceholder) {
                els.openImgPlaceholder.style.display = 'block';
                els.openImgPlaceholder.textContent = 'Reading file...';
            }

            try {
                const { res, data, cancelled } = await postUploadWithConfirmation(file);
                if (cancelled) {
                    if (els.openImgPlaceholder) {
                        els.openImgPlaceholder.textContent = getFileName(state.openingImage) || 'No Image';
                    }
                    return;
                }
                if (res.ok && data.status === 'success') {
                    state.openingImage = file;
                    markUnsaved();
                } else {
                    alert(data.message || 'Could not read the selected file');
                }
            } catch (err) {
                console.error('File selection error', err);
                alert('Could not read the selected file. Check console.');
            }
            if (window.renderOpeningImagePreview) window.renderOpeningImagePreview();
        }
    });



    els.defDuration.addEventListener('input', e => { state.defaultDuration = parseFloat(e.target.value) || 5; markUnsaved(); });
    if (els.addGlobalAudioLayerBtn) {
        els.addGlobalAudioLayerBtn.addEventListener('click', () => {
            const layers = normalizeGlobalAudioLayers();
            layers.push({ name: `Global Audio ${layers.length + 1}`, src: null, volume: 1, allSlides: true, startSlide: 1, endSlide: null, loop: true });
            markUnsaved();
            renderGlobalAudioLayers();
        });
    }
    if (els.globalAudioLayersList) {
        els.globalAudioLayersList.addEventListener('input', handleGlobalAudioLayerInput);
        els.globalAudioLayersList.addEventListener('change', handleGlobalAudioLayerChange);
        els.globalAudioLayersList.addEventListener('click', handleGlobalAudioLayerClick);
    }

    els.addSlideBtn.addEventListener('click', () => { addSlide(); });
    if (els.addAudioLayerBtn) {
        els.addAudioLayerBtn.addEventListener('click', () => {
            const slide = state.slides[activeSlideIndex];
            if (!slide) return;
            const layers = normalizeAudioLayersForSlide(slide);
            if (layers.length === 0) {
                layers.push({ name: 'Speech', src: null, volume: 1 });
            }
            layers.push({ name: `Audio ${layers.length + 1}`, src: null, volume: 1 });
            markUnsaved();
            renderEditor();
            renderTimeline();
        });
    }
    if (els.audioLayersList) {
        els.audioLayersList.addEventListener('input', handleAudioLayerInput);
        els.audioLayersList.addEventListener('change', handleAudioLayerChange);
        els.audioLayersList.addEventListener('click', handleAudioLayerClick);
    }
    if (els.addForegroundLayerBtn) {
        els.addForegroundLayerBtn.addEventListener('click', () => {
            const slide = state.slides[activeSlideIndex];
            if (!slide) return;
            const layers = normalizeForegroundLayersForSlide(slide);
            layers.push({ name: `Foreground ${layers.length + 1}`, src: null, effect: null });
            markUnsaved();
            renderEditor();
            renderTimeline();
        });
    }
    if (els.foregroundLayersList) {
        els.foregroundLayersList.addEventListener('input', handleForegroundLayerInput);
        els.foregroundLayersList.addEventListener('change', handleForegroundLayerChange);
        els.foregroundLayersList.addEventListener('click', handleForegroundLayerClick);
    }
    els.saveBtn.addEventListener('click', saveProject);
    if (els.exportBtn && els.exportBtn.tagName === 'BUTTON') {
        els.exportBtn.addEventListener('click', () => {
            if (DESKTOP_MODE) {
                exportDesktopPortableProject();
            } else {
                downloadJSONOnly();
            }
        });
    }
    bindDesktopLibraryReturn();
    bindProjectMediaManagerEvents();

    // Play Slideshow action
    const playBtn = document.getElementById('playSlideshowBtn');
    if (playBtn) {
        playBtn.addEventListener('click', () => {
            if (unsavedChanges) {
                alert("Please save your project first!");
                return;
            }

            openPlaybackModal();
        });
    }

    // Play from Current Slide action
    const playCurrentBtn = document.getElementById('playFromCurrentBtn');
    if (playCurrentBtn) {
        playCurrentBtn.addEventListener('click', () => {
            if (unsavedChanges) {
                alert("Please save your project first!");
                return;
            }

            openPlaybackModal({ startSlide: activeSlideIndex, autoPlay: 1 });
        });
    }

    // Add drag and drop to timeline
    els.timeline.addEventListener('dragover', handleDragOver);
    els.timeline.addEventListener('drop', handleDrop);

    // Listen for messages from Effects Hub iframe
    window.addEventListener('message', handleEffectMessage);
    window.addEventListener('message', handleTransitionMessage);
    window.addEventListener('message', event => {
        if (!event.data || event.data.type !== 'local-player-ready' || !pendingLocalPlayerPayload) return;
        const pbIframe = document.getElementById('playback-iframe');
        if (pbIframe && pbIframe.contentWindow) {
            pbIframe.contentWindow.postMessage(pendingLocalPlayerPayload, '*');
        }
    });
    window.addEventListener('message', event => {
        if (!event.data || event.data.type !== 'movement-editor-preview-ready') return;
        const pbIframe = document.getElementById('playback-iframe');
        if (!DESKTOP_MODE || !pbIframe || event.source !== pbIframe.contentWindow) return;
        DESKTOP_BRIDGE.reportReady({ surface: 'preview', workspaceCount: 0, projectCount: 1 });
    });
    window.addEventListener('message', event => {
        if (!event.data || event.data.type !== 'movement-effects-hub-failed') return;
        if (!DESKTOP_MODE || !els.iframe || event.source !== els.iframe.contentWindow) return;
        DESKTOP_BRIDGE.reportReady({
            surface: 'effects',
            workspaceCount: 0,
            projectCount: 1,
            error: event.data.message || 'Effects Hub smoke test failed.'
        });
    });
    window.addEventListener('message', event => {
        if (!event.data || event.data.type !== 'movement-open-registry-editor') return;
        const fromEffects = els.iframe && event.source === els.iframe.contentWindow;
        const fromTransitions = (
            els.transitionsIframe
            && event.source === els.transitionsIframe.contentWindow
        );
        if (!fromEffects && !fromTransitions) return;
        if (
            !DESKTOP_MODE
            || !DESKTOP_BRIDGE
            || typeof DESKTOP_BRIDGE.openRegistryEditor !== 'function'
        ) {
            alert('The integrated Registry Editor is available in the desktop edition.');
            return;
        }
        const registryType = event.data.registryType === 'transitions'
            ? 'transitions'
            : 'effects';
        DESKTOP_BRIDGE.openRegistryEditor(registryType).catch(error => {
            alert(error && error.message ? error.message : 'Could not open the Registry Editor.');
        });
    });
    window.addEventListener('message', event => {
        if (!event.data || event.data.type !== 'movement-open-effect-prompt-builder') return;
        const fromEffects = els.iframe && event.source === els.iframe.contentWindow;
        if (!fromEffects) return;
        if (
            !DESKTOP_MODE
            || !DESKTOP_BRIDGE
            || typeof DESKTOP_BRIDGE.openEffectPromptBuilder !== 'function'
        ) {
            alert('The Effect Prompt Builder is available in the desktop edition.');
            return;
        }
        DESKTOP_BRIDGE.openEffectPromptBuilder().catch(error => {
            alert(error && error.message ? error.message : 'Could not open the Effect Prompt Builder.');
        });
    });
    window.addEventListener('message', event => {
        if (!event.data || event.data.type !== 'movement-open-transition-prompt-builder') return;
        const fromTransitions = (
            els.transitionsIframe
            && event.source === els.transitionsIframe.contentWindow
        );
        if (!fromTransitions) return;
        if (
            !DESKTOP_MODE
            || !DESKTOP_BRIDGE
            || typeof DESKTOP_BRIDGE.openTransitionPromptBuilder !== 'function'
        ) {
            alert('The Transition Prompt Builder is available in the desktop edition.');
            return;
        }
        DESKTOP_BRIDGE.openTransitionPromptBuilder().catch(error => {
            alert(
                error && error.message
                    ? error.message
                    : 'Could not open the Transition Prompt Builder.'
            );
        });
    });
    if (
        DESKTOP_MODE
        && DESKTOP_BRIDGE
        && typeof DESKTOP_BRIDGE.onRegistryChanged === 'function'
    ) {
        DESKTOP_BRIDGE.onRegistryChanged(details => {
            const registryType = details && details.type === 'transitions'
                ? 'transitions'
                : 'effects';
            const targetFrame = registryType === 'transitions'
                ? els.transitionsIframe
                : els.iframe;
            if (targetFrame && targetFrame.contentWindow) {
                targetFrame.contentWindow.postMessage({
                    type: 'movement-registry-changed',
                    registryType
                }, '*');
            }
        });
    }

    // Open existing JSON
    const openJsonInput = document.getElementById('openJsonInput');
    if (openJsonInput) {
        openJsonInput.addEventListener('change', handleOpenJSON);
    }
}

function bindEditorEvents() {
    const updateActive = (key, val) => {
        if (!state.slides[activeSlideIndex]) return;
        if (key === 'bgImage') setBackgroundImage(state.slides[activeSlideIndex], val);
        else state.slides[activeSlideIndex][key] = val;
        markUnsaved();
        renderTimeline(); // Update preview in timeline
    };

    els.slideText.addEventListener('input', e => updateActive('text', e.target.value));
    els.durationMode?.addEventListener('change', () => {
        const slide = state.slides[activeSlideIndex];
        const mode = els.durationMode.value;
        const total = slideTotalSeconds(slide, speechSeconds);
        slide.duration = mode === 'fixed' ? Number(total?.toFixed(3)) || 5 : null;
        slide.afterSpeechSeconds = mode === 'after' ? (slide.audio ? 0.8 : 5) : null;
        markUnsaved();
        renderDurationControls();
    });
    els.duration.addEventListener('input', () => {
        const mode = els.durationMode.value;
        if (mode === 'auto') return;
        const seconds = els.duration.valueAsNumber;
        if (validDurationInput(mode, seconds)) {
            updateActive(mode === 'after' ? 'afterSpeechSeconds' : 'duration', seconds);
        }
        renderDurationSummary();
    });
    els.duration.addEventListener('blur', () => renderDurationControls());
    els.transition.addEventListener('change', e => updateActive('transition', e.target.value));
    bindTransitionDraftEvents();
    if (els.audioVolume) {
        els.audioVolume.addEventListener('input', e => {
            const volume = parseFloat(e.target.value);
            setAudioLayerValue(0, { volume: Number.isFinite(volume) ? volume : 1 });
            if (els.audioVolumeValue) els.audioVolumeValue.textContent = `${Math.round((Number.isFinite(volume) ? volume : 1) * 100)}%`;
        });
    }

    // File inputs (with immediate background upload)
    const handleFile = (inputEl, displayEl, stateKey, isImage) => {
        if (!inputEl || !displayEl) return;

        // File Selection Event
        inputEl.addEventListener('change', async e => {
            const file = e.target.files[0];
            if (file) {
                const originalText = displayEl.value;
                displayEl.value = 'Reading file...';

                try {
                    const mediaKind = stateKey === 'audio' ? 'speech' : 'img';
                    const { res, data, cancelled } = await postUploadWithConfirmation(file, false, mediaKind);
                    if (cancelled) {
                        displayEl.value = originalText;
                        return;
                    }
                    if (res.ok && data.status === 'success') {
                        // Keep the local File object in state for drag & drop indexing, but we know it's on the server now
                        if (stateKey === 'audio') {
                            setAudioLayerValue(0, { src: file, name: 'Speech' });
                        } else if (stateKey === 'fgImage') {
                            setForegroundLayerValue(0, { src: file, name: 'Foreground 1' });
                        } else {
                            updateActive(stateKey, file);
                        }
                        displayEl.value = file.name;
                        if (isImage) updatePreview();
                    } else {
                        alert(data.message || 'Could not read the selected file');
                        displayEl.value = originalText;
                    }
                } catch (err) {
                    console.error('File selection error:', err);
                    alert('Could not read the selected file. Check console.');
                    displayEl.value = originalText;
                }
            }
        });

        // Manual Text Input Event (Allows user to type existing file names)
        displayEl.addEventListener('input', e => {
            if (!state.slides[activeSlideIndex]) return;
            const val = e.target.value.trim();

            // If the user hasn't actually changed the name of the file they just uploaded, don't destroy the File object!
            const currentItem = state.slides[activeSlideIndex][stateKey];
            if (currentItem instanceof File && currentItem.name === val) {
                return;
            }

            // Store as a string so the timeline knows it's an existing server file
            if (stateKey === 'bgImage') setBackgroundImage(state.slides[activeSlideIndex], val || null);
            else state.slides[activeSlideIndex][stateKey] = val || null;
            if (stateKey === 'audio') {
                setAudioLayerValue(0, { src: val || null, name: 'Speech' });
            }
            if (stateKey === 'fgImage') {
                setForegroundLayerValue(0, { src: val || null, name: 'Foreground 1' });
            }

            markUnsaved();
            renderTimeline();
            if (isImage) updatePreview();
        });
    };

    handleFile(els.bgInput, els.bgName, 'bgImage', true);
    handleFile(els.fgInput, els.fgName, 'fgImage', true);
    handleFile(els.audioInput, els.audioName, 'audio', false);

    if (els.duplicateBtn) {
        els.duplicateBtn.addEventListener('click', duplicateCurrentSlide);
    }

    els.delBtn.addEventListener('click', () => {
        if (state.slides.length <= 1) return alert('Cannot delete the last slide.');
        if (!confirm('Are you sure you want to delete this slide?')) return;
        state.slides.splice(activeSlideIndex, 1);
        activeSlideIndex = Math.max(0, activeSlideIndex - 1);
        markUnsaved();
        renderAll();
    });
}

function bindTransitionDraftEvents() {
    if (els.transitionHubBtn) els.transitionHubBtn.addEventListener('click', openTransitionsHub);
    if (els.transitionEditBtn) els.transitionEditBtn.addEventListener('click', openTransitionInHub);
    if (els.transitionJsonBtn) els.transitionJsonBtn.addEventListener('click', openTransitionJsonEditor);
    if (els.transitionClearBtn) {
        els.transitionClearBtn.addEventListener('click', clearTransitionDraft);
    }
}

function renderTransitionDraft() {
    const slide = state.slides[activeSlideIndex];
    if (!slide || !els.transitionAdvancedName) return;
    const draft = normalizeTransitionDraft(slide);

    els.transitionAdvancedName.value = draft.enabled
        ? (draft.name || transitionDraftLabel(draft.engine))
        : '';

    const hasAdvancedTransition = !!draft.enabled;
    if (els.transitionEditBtn) els.transitionEditBtn.style.display = hasAdvancedTransition ? 'inline-block' : 'none';
    if (els.transitionJsonBtn) els.transitionJsonBtn.style.display = hasAdvancedTransition ? 'inline-block' : 'none';
    if (els.transitionClearBtn) els.transitionClearBtn.style.display = hasAdvancedTransition ? 'inline-block' : 'none';
}

function transitionDraftLabel(value) {
    return String(value || '')
        .split('-')
        .filter(Boolean)
        .map(part => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ') || 'Advanced';
}

// --- Audio Preview ---
const clipDurations = new Map();
const durationRequests = new WeakMap();

function readClipDuration(src, url) {
    return new Promise(resolve => {
        const probe = new Audio();
        let objectUrl = src instanceof File ? URL.createObjectURL(src) : null;
        const controller = new AbortController();
        const timeout = setTimeout(() => finish(null), 15000);
        function finish(seconds) {
            clearTimeout(timeout);
            controller.abort();
            probe.onloadedmetadata = probe.onerror = null;
            probe.removeAttribute('src');
            probe.load();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            resolve(seconds);
        }
        probe.onloadedmetadata = async () => {
            if (Number.isFinite(probe.duration)) return finish(probe.duration);
            if (objectUrl) return finish(null);
            // Some project MP3s report an unbounded stream until the browser has the complete file.
            try {
                const response = await fetch(url, { signal: controller.signal });
                if (!response.ok) return finish(null);
                const blob = await response.blob();
                if (controller.signal.aborted) return;
                objectUrl = URL.createObjectURL(blob);
                probe.src = objectUrl;
            } catch {
                if (!controller.signal.aborted) finish(null);
            }
        };
        probe.onerror = () => finish(null);
        probe.preload = 'metadata';
        probe.src = objectUrl || url;
    });
}

function getClipDuration(src, key) {
    let request = clipDurations.get(key);
    if (!request) {
        request = readClipDuration(src, key).then(seconds => {
            if (seconds === null && clipDurations.get(key) === request) clipDurations.delete(key);
            return seconds;
        });
        if (clipDurations.size >= 128) clipDurations.delete(clipDurations.keys().next().value);
        clipDurations.set(key, request);
    }
    return request;
}

// Only the selected slide's speech metadata is needed. Never store an estimated
// total in the flow, since replacing the narration must change that total.
let speechSeconds = 0;

function slideTotalSeconds(slide, speech) {
    if (slide.duration != null) return slide.duration;
    if (speech == null) return null;
    return speech + (slide.afterSpeechSeconds ?? (slide.audio ? 0.8 : 5));
}

function validDurationInput(mode, seconds) {
    return Number.isFinite(seconds) && (mode === 'after' ? seconds >= 0 : seconds > 0);
}

function renderDurationControls() {
    const slide = state.slides[activeSlideIndex];
    if (!slide || !els.durationMode) return;
    const mode = slide.duration != null ? 'fixed' : slide.afterSpeechSeconds != null ? 'after' : 'auto';
    els.durationMode.value = mode;
    els.durationField.hidden = els.duration.disabled = mode === 'auto';
    els.durationLabel.textContent = mode === 'fixed' ? 'Total time (s)'
        : slide.audio ? 'Extra time (s)' : 'Slide duration (s)';
    els.duration.value = slide.duration ?? slide.afterSpeechSeconds ?? '';
    renderDurationSummary();
}

function renderDurationSummary() {
    const slide = state.slides[activeSlideIndex];
    const mode = els.durationMode.value;
    const invalid = mode !== 'auto' && !validDurationInput(mode, els.duration.valueAsNumber);
    const format = seconds => seconds == null ? (speechSeconds === undefined ? 'Loading…' : 'Unavailable')
        : Number(seconds.toFixed(3)) + ' s';
    const cutsSpeech = mode === 'fixed' && speechSeconds > slide.duration;
    els.duration.setAttribute('aria-invalid', String(invalid));
    els.durationSpeech.textContent = format(speechSeconds);
    els.durationTotal.textContent = invalid ? '—' : format(slideTotalSeconds(slide, speechSeconds));
    els.durationHint.classList.toggle('warning', invalid || cutsSpeech);
    if (invalid) els.durationHint.textContent = mode === 'fixed' ? 'Enter a positive duration.' : 'Enter 0 or more seconds.';
    else if (mode === 'auto') els.durationHint.textContent = slide.audio
        ? 'Advances 0.8 s after speech ends.' : 'Without speech, Auto lasts 5 s.';
    else if (mode === 'after') els.durationHint.textContent = slide.audio
        ? 'Extra time starts when speech ends.' : 'Without speech, timing starts at the beginning of the slide.';
    else els.durationHint.textContent = cutsSpeech ? 'This duration cuts speech short.'
        : 'The total stays fixed when speech changes.';
}

function showAudioDuration(id, src, layerIndex) {
    const label = document.getElementById(id);
    if (!label) return;
    const key = src instanceof File ? src : resolveAudioPreviewUrl(src, layerIndex);
    const request = key ? getClipDuration(src, key) : null;
    durationRequests.set(label, request);
    label.textContent = '';
    const speech = id === 'audioDuration-0' && els.durationMode;
    if (speech) {
        speechSeconds = key ? undefined : 0;
        renderDurationControls();
    }
    if (!request) return;
    request.then(seconds => {
        if (durationRequests.get(label) !== request) return;
        if (seconds !== null) label.textContent = 'Length: ' + seconds.toFixed(1) + ' s';
        if (speech) {
            speechSeconds = seconds;
            renderDurationSummary();
        }
    });
}

let currentAudioPreview = null;
let currentAudioPreviewOwner = null;

function audioPreviewSourceKey(src, layerIndex) {
    if (typeof src !== 'string') return src;
    const value = src.trim();
    if (!value || isDirectAssetUrl(value) || /^(speech|audio)\//.test(value)) return value;
    return `${layerIndex === 0 ? 'speech' : 'audio'}/${value}`;
}

function stopCurrentAudioPreview() {
    const audio = currentAudioPreview;
    const owner = currentAudioPreviewOwner;
    // Detach ownership before load() can reject an outstanding play() promise.
    currentAudioPreview = null;
    currentAudioPreviewOwner = null;
    if (audio) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
    }
    if (owner) {
        if (owner.objectUrl) URL.revokeObjectURL(owner.objectUrl);
        owner.button.textContent = 'Play';
        if (state.slides[activeSlideIndex] === owner.slide) {
            const button = owner.layerIndex === 0
                ? document.getElementById('playAudioBtn')
                : document.querySelector(`[data-audio-action="play"][data-audio-index="${owner.layerIndex}"]`);
            if (button) button.textContent = 'Play';
        }
    }
}

function invalidateAudioPreviewForLayer(slide, layerIndex, nextSrc) {
    const owner = currentAudioPreviewOwner;
    if (owner && owner.slide === slide && owner.layerIndex === layerIndex
        && audioPreviewSourceKey(owner.src, layerIndex) !== audioPreviewSourceKey(nextSrc, layerIndex)) {
        stopCurrentAudioPreview();
    }
}

function invalidateReplacedAudioPreviewFile(folder, filename) {
    const owner = currentAudioPreviewOwner;
    if (!owner) return;
    const src = owner.src instanceof File ? owner.src.name : owner.src;
    if (audioPreviewSourceKey(src, owner.layerIndex) === `${folder}/${filename}`) {
        stopCurrentAudioPreview();
    }
}

function legacyToggleAudioPreview(btnEl) {
    return window.toggleAudioPreview(btnEl, 0);
}

window.toggleAudioPreview = function (btnEl, layerIndex = 0) {
    const slide = state.slides[activeSlideIndex];
    if (!slide) return;

    const layer = getAudioLayer(slide, layerIndex);
    if (!layer || !layer.src) return;

    const playLabel = layerIndex === 0 ? 'Play' : 'Play';
    const stopLabel = layerIndex === 0 ? 'Stop' : 'Stop';

    if (currentAudioPreview && !currentAudioPreview.paused) {
        stopCurrentAudioPreview();
        btnEl.textContent = playLabel;
        return;
    }

    stopCurrentAudioPreview();
    const url = typeof layer.src === 'string'
        ? resolveAudioPreviewUrl(layer.src, layerIndex)
        : URL.createObjectURL(layer.src);

    if (!url) {
        btnEl.textContent = playLabel;
        return;
    }

    const audio = new Audio(url);
    currentAudioPreview = audio;
    currentAudioPreviewOwner = { slide, layerIndex, src: layer.src, button: btnEl,
        objectUrl: typeof layer.src === 'string' ? null : url };
    audio.volume = Math.max(0, Math.min(1, Number(layer.volume ?? 1)));
    audio.addEventListener('ended', () => {
        if (currentAudioPreview === audio) btnEl.textContent = playLabel;
    });

    btnEl.textContent = stopLabel;
    audio.play().catch(e => {
        if (currentAudioPreview !== audio) return;
        console.warn("Audio preview could not play:", url, e);
        btnEl.textContent = playLabel;
    });
}

// --- Actions ---
function addSlide() {
    state.slides.push(createEmptySlide());
    activeSlideIndex = state.slides.length - 1;
    markUnsaved(); // Adding a slide is an unsaved change
    renderAll();
}

function cloneSlide(slide) {
    if (typeof structuredClone === 'function') {
        return structuredClone(slide);
    }

    if (slide instanceof File) return slide;
    if (Array.isArray(slide)) return slide.map(cloneSlide);
    if (slide && typeof slide === 'object') {
        return Object.fromEntries(Object.entries(slide).map(([key, value]) => [key, cloneSlide(value)]));
    }
    return slide;
}

function duplicateCurrentSlide() {
    const slide = state.slides[activeSlideIndex];
    if (!slide) return;

    const duplicatedSlide = cloneSlide(slide);
    if (duplicatedSlide.id) duplicatedSlide.id = newSlideLinkId();
    state.slides.splice(activeSlideIndex + 1, 0, duplicatedSlide);
    activeSlideIndex += 1;
    markUnsaved();
    renderAll();
}

function selectSlide(index) {
    activeSlideIndex = index;
    window.editorHistory?.select(index);
    renderTimeline(); // update active class
    renderEditor();

    // Scroll the right panel back to the top so the preview is visible
    if (els.editorHeader && els.editorHeader.nextElementSibling) {
        els.editorHeader.nextElementSibling.scrollTo({ top: 0, behavior: 'smooth' });
    }
}

// --- Rendering ---
function renderAll() {
    renderSettings();
    renderTimeline();
    renderEditor();
    renderGlobalAudioLayers();
}

function renderSettings() {
    els.title.value = state.title;
    els.description.value = state.description;
    if (window.renderOpeningImagePreview) window.renderOpeningImagePreview();
    els.defDuration.value = state.defaultDuration;
}

function renderTimeline() {
    els.timeline.innerHTML = '';
    state.slides.forEach((slide, idx) => {
        const audioLayers = normalizeAudioLayersForSlide(slide).filter(layer => layer.src);
        const item = document.createElement('div');
        item.className = `slide-item ${idx === activeSlideIndex ? 'active' : ''}`;
        item.draggable = true;

        // Drag events
        item.addEventListener('dragstart', e => {
            e.dataTransfer.setData('text/plain', idx);
            item.style.opacity = '0.5';
        });
        item.addEventListener('dragend', () => {
            item.style.opacity = '1';
        });

        item.addEventListener('click', () => selectSlide(idx));

        // Use background image for thumbnail, or fallback to frontend image if it exists
        const foregroundPreview = normalizeForegroundLayersForSlide(slide).find(layer => layer.src);
        const previewUrl = getObjectUrl(slide.bgImage) || getObjectUrl(foregroundPreview ? foregroundPreview.src : slide.fgImage);

        item.innerHTML = `
            <div class="slide-thumb"></div>
            <div class="slide-info">
                <div style="display:flex; align-items:center;">
                    <span class="slide-index">${idx + 1}</span>
                    <span class="slide-text-preview">${slide.text ? escapeHtml(slide.text) : '<i>Empty slide</i>'}</span>
                </div>
                <div class="slide-icons">
                    ${slide.audio ? '<span>Audio</span>' : ''}


                </div>
            </div>
        `;
        if (previewUrl) {
            item.querySelector('.slide-thumb').style.backgroundImage = `url("${String(previewUrl)
                .replace(/["\\\n\r\f]/g, '\\$&')}")`;
        }
        els.timeline.appendChild(item);
    });
}

function renderEditor() {
    const slide = state.slides[activeSlideIndex];
    if (!slide) {
        els.editorContent.style.display = 'none';
        return;
    }
    const audioLayers = normalizeAudioLayersForSlide(slide);
    const primaryAudio = audioLayers[0] || { src: null, volume: 1 };
    const foregroundLayers = normalizeForegroundLayersForSlide(slide);
    const primaryForeground = foregroundLayers[0] || { src: null, effect: null };

    els.editorContent.style.display = 'block';
    els.editorHeader.textContent = `Edit Slide ${activeSlideIndex + 1}`;

    els.slideText.value = slide.text;
    renderTextLinksEditor();
    els.bgName.value = getFileName(slide.bgImage) || '';
    if (els.fgName) els.fgName.value = getFileName(primaryForeground.src) || '';
    els.audioName.value = getFileName(primaryAudio.src) || '';
    showAudioDuration('audioDuration-0', primaryAudio.src, 0);
    if (els.audioVolume) els.audioVolume.value = primaryAudio.volume != null ? primaryAudio.volume : 1;
    if (els.audioVolumeValue) els.audioVolumeValue.textContent = `${Math.round((primaryAudio.volume != null ? primaryAudio.volume : 1) * 100)}%`;

    // Toggle Play Audio button visibility
    const playAudioBtn = document.getElementById('playAudioBtn');
    if (playAudioBtn) {
        playAudioBtn.style.display = primaryAudio.src ? 'inline-block' : 'none';

        // Reset button state in case audio was playing on another slide
        playAudioBtn.textContent = 'Play';
    }

    renderAudioLayers();

    els.transition.value = slide.transition || 'fade';
    renderTransitionDraft();

    els.bgEffect.value = slide.bgEffect ? slide.bgEffect.name : '';
    if (els.fgEffect) els.fgEffect.value = primaryForeground.effect ? primaryForeground.effect.name : '';

    // Enable or disable the Edit buttons
    const hasBg = !!slide.bgEffect;
    const editBgBtn = document.getElementById('editBgBtn');
    const jsonBgBtn = document.getElementById('jsonBgBtn');
    const clearBgBtn = document.getElementById('clearBgBtn');

    if (editBgBtn) editBgBtn.style.display = hasBg ? 'inline-block' : 'none';
    if (jsonBgBtn) jsonBgBtn.style.display = hasBg ? 'inline-block' : 'none';
    if (clearBgBtn) clearBgBtn.style.display = hasBg ? 'inline-block' : 'none';

    const hasFg = !!primaryForeground.effect;
    const editFgBtn = document.getElementById('editFgBtn');
    const jsonFgBtn = document.getElementById('jsonFgBtn');
    const clearFgBtn = document.getElementById('clearFgBtn');

    if (editFgBtn) editFgBtn.style.display = hasFg ? 'inline-block' : 'none';
    if (jsonFgBtn) jsonFgBtn.style.display = hasFg ? 'inline-block' : 'none';
    if (clearFgBtn) clearFgBtn.style.display = hasFg ? 'inline-block' : 'none';

    renderForegroundLayers();
    updatePreview();
}

function renderGlobalAudioLayers() {
    if (!els.globalAudioLayersList) return;
    const layers = normalizeGlobalAudioLayers();
    els.globalAudioLayersList.innerHTML = '';

    layers.forEach((layer, index) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:grid; gap:10px; min-width:0; overflow:hidden; padding:10px; border:1px solid var(--border-color); border-radius:var(--app-radius-sm); background:rgba(255,255,255,0.04);';
        row.innerHTML = `
            <div style="display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:8px;">
                <strong style="font-size:0.9rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(layer.name || `Global Audio ${index + 1}`)}">${escapeHtml(layer.name || `Global Audio ${index + 1}`)}</strong>
                <button class="btn outline" type="button" data-global-audio-action="remove" data-global-audio-index="${index}" style="width:auto; padding:6px 10px;">Remove</button>
            </div>
            <div style="display:grid; gap:8px; min-width:0;">
                <div class="audio-clip-file">
                    <input type="text" id="globalAudioLayerName-${index}" data-global-audio-action="name" data-global-audio-index="${index}" value="${escapeHtml(getFileName(layer.src) || '')}" placeholder="No file selected" title="${escapeHtml(layer.src || '')}" aria-describedby="globalAudioDuration-${index}">
                    <small class="audio-clip-length" id="globalAudioDuration-${index}"></small>
                </div>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; min-width:0;">
                    <button class="btn outline" type="button" data-global-audio-action="upload" data-global-audio-index="${index}" style="width:100%; min-width:0;">Choose Audio</button>
                    <button class="btn outline" type="button" data-global-audio-action="browse" data-global-audio-index="${index}" style="width:100%; min-width:0;">Browse Lib</button>
                </div>
                <input type="file" id="globalAudioLayerInput-${index}" data-global-audio-action="file" data-global-audio-index="${index}" accept="audio/*" style="display:none">
            </div>
            <div style="display:grid; grid-template-columns:auto minmax(0,1fr) auto; align-items:center; gap:8px; min-width:0;">
                <label style="margin:0;">Volume</label>
                <input type="range" data-global-audio-action="volume" data-global-audio-index="${index}" min="0" max="1" step="0.05" value="${layer.volume}" style="width:100%; min-width:0;">
                <span style="min-width:40px; color:var(--text-muted); font-size:0.85rem;">${Math.round(layer.volume * 100)}%</span>
            </div>
            <div style="display:grid; gap:8px; min-width:0;">
                <label style="margin:0; display:flex; align-items:center; gap:6px;"><input type="checkbox" data-global-audio-action="all" data-global-audio-index="${index}" ${layer.allSlides ? 'checked' : ''}> All slides</label>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; min-width:0;">
                    <input type="number" data-global-audio-action="start" data-global-audio-index="${index}" min="1" step="1" value="${layer.startSlide || 1}" ${layer.allSlides ? 'disabled' : ''} style="width:100%; min-width:0;" title="Start slide">
                    <input type="number" data-global-audio-action="end" data-global-audio-index="${index}" min="1" step="1" value="${layer.endSlide || ''}" ${layer.allSlides ? 'disabled' : ''} placeholder="End" style="width:100%; min-width:0;" title="End slide">
                </div>
                <label style="margin:0; display:flex; align-items:center; gap:6px;"><input type="checkbox" data-global-audio-action="loop" data-global-audio-index="${index}" ${layer.loop ? 'checked' : ''}> Loop</label>
            </div>
        `;
        els.globalAudioLayersList.appendChild(row);
        showAudioDuration('globalAudioDuration-' + index, layer.src, 1);
    });
}

function handleGlobalAudioLayerInput(e) {
    const target = e.target;
    if (!target || !target.dataset || !target.dataset.globalAudioAction) return;
    const index = parseInt(target.dataset.globalAudioIndex, 10);
    if (!Number.isFinite(index)) return;

    const action = target.dataset.globalAudioAction;
    if (action === 'name') {
        setGlobalAudioLayerValue(index, { src: target.value.trim() || null });
    }
    if (action === 'volume') {
        const volume = parseFloat(target.value);
        const safeVolume = Number.isFinite(volume) ? volume : 1;
        setGlobalAudioLayerValue(index, { volume: safeVolume });
        const valueLabel = target.nextElementSibling;
        if (valueLabel) valueLabel.textContent = `${Math.round(safeVolume * 100)}%`;
    }
    if (action === 'start') {
        setGlobalAudioLayerValue(index, { startSlide: Math.max(1, parseInt(target.value, 10) || 1) });
    }
    if (action === 'end') {
        setGlobalAudioLayerValue(index, { endSlide: target.value ? Math.max(1, parseInt(target.value, 10) || 1) : null });
    }
}

function handleGlobalAudioLayerChange(e) {
    const target = e.target;
    if (!target || !target.dataset || !target.dataset.globalAudioAction) return;
    const index = parseInt(target.dataset.globalAudioIndex, 10);
    if (!Number.isFinite(index)) return;

    const action = target.dataset.globalAudioAction;
    if (action === 'file') {
        const file = target.files && target.files[0];
        if (!file) return;
        uploadGlobalAudioLayerFile(index, file).finally(() => {
            target.value = '';
        });
    }
    if (action === 'all') {
        setGlobalAudioLayerValue(index, { allSlides: target.checked });
        renderGlobalAudioLayers();
    }
    if (action === 'loop') {
        setGlobalAudioLayerValue(index, { loop: target.checked });
    }
}

function handleGlobalAudioLayerClick(e) {
    const btn = e.target.closest('[data-global-audio-action]');
    if (!btn) return;
    const index = parseInt(btn.dataset.globalAudioIndex, 10);
    if (!Number.isFinite(index)) return;

    const action = btn.dataset.globalAudioAction;
    if (action === 'upload') {
        window.chooseMediaForTarget(
            'audio',
            `globalAudioLayerName-${index}`,
            `globalAudioLayerInput-${index}`
        );
    }
    if (action === 'browse') {
        openMediaLibrary('audio', `globalAudioLayerName-${index}`);
    }
    if (action === 'remove') {
        const layers = normalizeGlobalAudioLayers();
        layers.splice(index, 1);
        markUnsaved();
        renderGlobalAudioLayers();
    }
}

async function uploadGlobalAudioLayerFile(index, file) {
    try {
        const { res, data, cancelled } = await postUploadWithConfirmation(file, false, 'audio');
        if (cancelled) return;
        if (res.ok && data.status === 'success') {
            const filename = data.filename || file.name;
            setGlobalAudioLayerValue(index, { src: `audio/${filename}` });
            renderGlobalAudioLayers();
        } else {
            alert(data.message || 'Could not read the selected file');
        }
    } catch (err) {
        console.error('File selection error:', err);
        alert('Could not read the selected file. Check console.');
    }
}

function renderAudioLayers() {
    const slide = state.slides[activeSlideIndex];
    if (!slide || !els.audioLayersList) return;

    const layers = normalizeAudioLayersForSlide(slide);
    els.audioLayersList.innerHTML = '';

    layers.slice(1).forEach((layer, offset) => {
        const index = offset + 1;
        const row = document.createElement('div');
        row.style.cssText = 'display:grid; gap:8px; padding:10px; border:1px solid var(--border-color); border-radius:12px; background:rgba(255,255,255,0.04);';
        row.innerHTML = `
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
                <strong style="font-size:0.9rem;">${escapeHtml(layer.name || `Audio ${index + 1}`)}</strong>
                <button class="btn outline" type="button" data-audio-action="remove" data-audio-index="${index}" style="width:auto; padding:6px 10px;">Remove</button>
            </div>
            <div style="display:flex; gap:8px;">
                <div class="audio-clip-file">
                    <input type="text" id="audioLayerName-${index}" data-audio-action="name" data-audio-index="${index}" value="${escapeHtml(getFileName(layer.src) || '')}" placeholder="No file selected" aria-describedby="audioDuration-${index}">
                    <small class="audio-clip-length" id="audioDuration-${index}"></small>
                </div>
                <button class="btn outline" type="button" data-audio-action="upload" data-audio-index="${index}" style="width:auto;">Choose Audio</button>
                <button class="btn outline" type="button" data-audio-action="browse" data-audio-index="${index}" style="width:auto;">Browse Lib</button>
                <button class="btn outline" type="button" data-audio-action="play" data-audio-index="${index}" style="${layer.src ? '' : 'display:none;'} width:auto; padding:8px 12px;">Play</button>
                <input type="file" id="audioLayerInput-${index}" data-audio-action="file" data-audio-index="${index}" accept="audio/*" style="display:none">
            </div>
            <div style="display:flex; align-items:center; gap:10px;">
                <label style="margin:0; min-width:58px;">Volume</label>
                <input type="range" data-audio-action="volume" data-audio-index="${index}" min="0" max="1" step="0.05" value="${layer.volume != null ? layer.volume : 1}" style="flex:1;">
                <span style="min-width:40px; color:var(--text-muted); font-size:0.85rem;">${Math.round((layer.volume != null ? layer.volume : 1) * 100)}%</span>
            </div>
        `;
        els.audioLayersList.appendChild(row);
        showAudioDuration('audioDuration-' + index, layer.src, index);
    });
}

function renderForegroundLayers() {
    const slide = state.slides[activeSlideIndex];
    if (!slide || !els.foregroundLayersList) return;

    const layers = normalizeForegroundLayersForSlide(slide);
    els.foregroundLayersList.innerHTML = '';

    layers.forEach((layer, index) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:grid; gap:8px; padding:10px; border:1px solid var(--border-color); border-radius:var(--app-radius-sm); background:rgba(255,255,255,0.04);';
        row.innerHTML = `
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
                <strong style="font-size:0.9rem;">Foreground Layer ${index + 1}</strong>
                <div style="display:flex; gap:6px;">
                    <button class="btn outline" type="button" data-fg-action="up" data-fg-index="${index}" style="width:auto; padding:6px 10px;">Up</button>
                    <button class="btn outline" type="button" data-fg-action="down" data-fg-index="${index}" style="width:auto; padding:6px 10px;">Down</button>
                    <button class="btn outline" type="button" data-fg-action="remove" data-fg-index="${index}" style="width:auto; padding:6px 10px;">Remove</button>
                </div>
            </div>
            <div style="display:flex; gap:8px;">
                <input type="text" id="foregroundLayerName-${index}" data-fg-action="name" data-fg-index="${index}" value="${escapeHtml(getFileName(layer.src) || '')}" placeholder="No file selected" style="flex:1;">
                <button class="btn outline" type="button" data-fg-action="upload" data-fg-index="${index}" style="width:auto;">Choose Image</button>
                <button class="btn outline" type="button" data-fg-action="browse" data-fg-index="${index}" style="width:auto;">Browse Lib</button>
                <input type="file" id="foregroundLayerInput-${index}" data-fg-action="file" data-fg-index="${index}" accept="image/*" style="display:none">
            </div>
            <div class="file-wrapper">
                <input type="text" value="${escapeHtml(layer.effect ? layer.effect.name : '')}" placeholder="No effect" readonly>
                <button class="btn outline" type="button" data-fg-action="edit-effect" data-fg-index="${index}" style="${layer.effect ? '' : 'display:none;'} width:auto;">Edit</button>
                <button class="btn outline" type="button" data-fg-action="hub" data-fg-index="${index}" style="width:auto;">Hub</button>
                <button class="btn outline" type="button" data-fg-action="json-effect" data-fg-index="${index}" style="${layer.effect ? '' : 'display:none;'} width:auto; padding:8px 12px;">JSON</button>
                <button class="btn outline" type="button" data-fg-action="clear-effect" data-fg-index="${index}" style="${layer.effect ? '' : 'display:none;'} width:auto;">X</button>
            </div>
        `;
        if (layer.kind === 'text') {
            const heading = row.firstElementChild;
            heading.querySelector('strong').textContent = 'Text Layer ' + (index + 1);
            row.replaceChildren(heading);
            renderForegroundTextFields(row, index);
        }
        renderLinkFields(row, () => getForegroundLayer(state.slides[activeSlideIndex], index).link,
            link => {
                const current = getForegroundLayer(state.slides[activeSlideIndex], index);
                if (link) current.link = link; else delete current.link;
                markUnsaved();
            }, layer.kind === 'text' ? '' : imageLinkSupportMessage(layer, layers.slice(index + 1)));
        renderForegroundTextButton(row, index);
        els.foregroundLayersList.appendChild(row);
    });
}

function handleForegroundLayerInput(e) {
    const target = e.target;
    if (!target || !target.dataset || target.dataset.fgAction !== 'name') return;

    const index = parseInt(target.dataset.fgIndex, 10);
    if (!Number.isFinite(index)) return;
    setForegroundLayerValue(index, { src: target.value.trim() || null });
    renderForegroundTextButton(els.foregroundLayersList.children[index], index);
    updatePreview();
}

function handleForegroundLayerChange(e) {
    const target = e.target;
    if (!target || !target.dataset || target.dataset.fgAction !== 'file') return;

    const index = parseInt(target.dataset.fgIndex, 10);
    const file = target.files && target.files[0];
    if (!Number.isFinite(index) || !file) return;

    uploadForegroundLayerFile(index, file).finally(() => {
        target.value = '';
    });
}

function handleForegroundLayerClick(e) {
    const btn = e.target.closest('[data-fg-action]');
    if (!btn) return;

    const index = parseInt(btn.dataset.fgIndex, 10);
    const action = btn.dataset.fgAction;
    if (!Number.isFinite(index)) return;

    if (action === 'upload') {
        window.chooseMediaForTarget(
            'img',
            `foregroundLayerName-${index}`,
            `foregroundLayerInput-${index}`
        );
    }

    if (action === 'browse') {
        openMediaLibrary('img', `foregroundLayerName-${index}`);
    }

    if (action === 'hub') {
        openEffectsHub(`fg:${index}`);
    }

    if (action === 'edit-effect') {
        openEffectInHub(`fg:${index}`);
    }

    if (action === 'json-effect') {
        openEffectEditor(`fg:${index}`);
    }

    if (action === 'clear-effect') {
        clearEffect(`fg:${index}`);
    }

    if (action === 'remove' || action === 'up' || action === 'down') {
        const slide = state.slides[activeSlideIndex];
        if (!slide) return;
        const layers = normalizeForegroundLayersForSlide(slide);

        if (action === 'remove') {
            layers.splice(index, 1);
        } else if (action === 'up' && index > 0) {
            [layers[index - 1], layers[index]] = [layers[index], layers[index - 1]];
        } else if (action === 'down' && index < layers.length - 1) {
            [layers[index + 1], layers[index]] = [layers[index], layers[index + 1]];
        }

        const firstLayer = layers[0] || null;
        slide.fgImage = firstLayer ? firstLayer.src : null;
        slide.fgEffect = firstLayer ? firstLayer.effect : null;
        markUnsaved();
        renderEditor();
        renderTimeline();
    }
}

async function uploadForegroundLayerFile(index, file) {
    const slide = state.slides[activeSlideIndex];
    if (!slide) return;

    try {
        const { res, data, cancelled } = await postUploadWithConfirmation(file, false, 'img');
        if (cancelled) return;
        if (res.ok && data.status === 'success') {
            setForegroundLayerValue(index, { src: file });
            renderEditor();
            updatePreview();
        } else {
            alert(data.message || 'Could not read the selected file');
        }
    } catch (err) {
        console.error('File selection error:', err);
        alert('Could not read the selected file. Check console.');
    }
}

function handleAudioLayerInput(e) {
    const target = e.target;
    if (!target || !target.dataset || !target.dataset.audioAction) return;

    const index = parseInt(target.dataset.audioIndex, 10);
    if (!Number.isFinite(index)) return;

    if (target.dataset.audioAction === 'name') {
        const value = target.value.trim();
        setAudioLayerValue(index, { src: value || null });
    }

    if (target.dataset.audioAction === 'volume') {
        const volume = parseFloat(target.value);
        const safeVolume = Number.isFinite(volume) ? volume : 1;
        setAudioLayerValue(index, { volume: safeVolume });
        const valueLabel = target.nextElementSibling;
        if (valueLabel) valueLabel.textContent = `${Math.round(safeVolume * 100)}%`;
    }
}

function handleAudioLayerChange(e) {
    const target = e.target;
    if (!target || !target.dataset || target.dataset.audioAction !== 'file') return;

    const index = parseInt(target.dataset.audioIndex, 10);
    const file = target.files && target.files[0];
    if (!Number.isFinite(index) || !file) return;

    uploadAudioLayerFile(index, file).finally(() => {
        target.value = '';
    });
}

function handleAudioLayerClick(e) {
    const btn = e.target.closest('[data-audio-action]');
    if (!btn) return;

    const index = parseInt(btn.dataset.audioIndex, 10);
    const action = btn.dataset.audioAction;
    if (!Number.isFinite(index)) return;

    if (action === 'upload') {
        window.chooseMediaForTarget(
            index === 0 ? 'speech' : 'audio',
            `audioLayerName-${index}`,
            `audioLayerInput-${index}`
        );
    }

    if (action === 'browse') {
        openMediaLibrary('audio', `audioLayerName-${index}`);
    }

    if (action === 'play') {
        toggleAudioPreview(btn, index);
    }

    if (action === 'remove') {
        const slide = state.slides[activeSlideIndex];
        if (!slide) return;
        const layers = normalizeAudioLayersForSlide(slide);
        layers.splice(index, 1);
        slide.audio = layers[0] ? layers[0].src : null;
        markUnsaved();
        renderEditor();
        renderTimeline();
    }
}

async function uploadAudioLayerFile(index, file) {
    const slide = state.slides[activeSlideIndex];
    if (!slide) return;

    try {
        const { res, data, cancelled } = await postUploadWithConfirmation(file, false, index === 0 ? 'speech' : 'audio');
        if (cancelled) return;
        if (res.ok && data.status === 'success') {
            setAudioLayerValue(index, { src: file });
            renderEditor();
        } else {
            alert(data.message || 'Could not read the selected file');
        }
    } catch (err) {
        console.error('File selection error:', err);
        alert('Could not read the selected file. Check console.');
    }
}

// Show the starting pose in the slide editor without running a second animation
// or drawing the foreground's saved reference photo over earlier layers.
async function showFramePose(canvas, config, reference, cleanups) {
    const { mount, frameSequence } = await import(buildLocalAwareUrl('/effects/frame-animation-engine.js').href);
    if (!canvas.isConnected) return;
    const frames = config.frames.filter(Boolean);
    if (!frames.length) return;
    const index = frameSequence(config, frames.length)(0).index;
    const stop = mount(canvas, canvas.getContext('2d'), {
        ...config, layerPlacement: 'foreground', editorPreview: true,
        previewState: { mode: 'still', progress: 0, index: 0 },
        imgSrc: reference, frames: [buildEffectsHubImageUrl(frames[index])],
        frameEdits: [config.frameEdits?.[index]]
    });
    cleanups.push(stop);
}

function updatePreview() {
    const slide = state.slides[activeSlideIndex];
    if (!slide) return;

    const bgUrl = getObjectUrl(slide.bgImage);
    const foregroundLayers = normalizeForegroundLayersForSlide(slide);
    const hasFrameAnimation = foregroundLayers.some(layer => layer.effect?.json?.engine === 'frame-animation');
    const frameReference = hasFrameAnimation && (buildEffectsHubImageUrl(slide.bgEffect?.json?.config?.imgSrc) || bgUrl);
    const previewBackground = frameReference || bgUrl;
    els.previewBg.style.objectFit = hasFrameAnimation ? 'contain' : 'cover';

    if (previewBackground || hasFrameAnimation || foregroundLayers.some(layer => layer.kind === 'text' || getObjectUrl(layer.src))) {
        els.previewPlaceholder.style.display = 'none';
    } else {
        els.previewPlaceholder.style.display = 'block';
    }

    if (previewBackground) {
        els.previewBg.src = previewBackground;
        els.previewBg.style.display = 'block';
    } else {
        els.previewBg.style.display = 'none';
        els.previewBg.src = '';
    }

    if (els.previewFg) {
        els.previewFg.style.display = 'none';
        els.previewFg.src = '';
    }

    const previewBox = els.previewPlaceholder ? els.previewPlaceholder.closest('.preview-box') : null;
    if (!previewBox) return;
    if (getComputedStyle(previewBox).position === 'static') {
        previewBox.style.position = 'relative';
    }

    (previewBox._previewCleanups || []).forEach(cleanup => cleanup()); previewBox._previewCleanups = [];
    previewBox.querySelectorAll('.preview-fg-layer').forEach(node => node.remove());
    foregroundLayers.forEach((layer, index) => {
        if (layer.kind === 'text') {
            const view = MovementText.mount(previewBox, layer, { preview: true });
            view.element.style.zIndex = String(2 + index);
            previewBox._previewCleanups.push(view.cleanup); return;
        }
        const effect = layer.effect?.json;
        const animated = effect?.engine === 'frame-animation';
        const url = getObjectUrl(layer.src);
        if (!animated && !url) return;
        const visual = document.createElement(animated ? 'canvas' : 'img');
        visual.className = 'preview-fg-layer';
        visual.style.cssText = `position:absolute; inset:0; object-fit:contain; width:100%; height:100%; z-index:${2 + index}; pointer-events:none;`;
        previewBox.appendChild(visual);
        if (!animated) { visual.src = url; return; }
        if (!Array.isArray(effect.config?.frames)) return;
        visual.width = 1280;
        visual.height = 720;
        const reference = frameReference || buildEffectsHubImageUrl(effect.config.imgSrc) || url;
        showFramePose(visual, effect.config, reference, previewBox._previewCleanups)
            .catch(error => console.warn('Could not preview the animation frame.', error));
    });
}

// --- Drag & Drop Reordering ---
function handleDragOver(e) {
    e.preventDefault();
}

function handleDrop(e) {
    e.preventDefault();
    const draggedIdx = parseInt(e.dataTransfer.getData('text/plain'));
    if (!state.slides[draggedIdx]) return;

    // Find closest slide-item
    const targetElement = e.target.closest('.slide-item');
    // A drop in empty timeline space moves the slide to the end.
    const items = Array.from(els.timeline.children);
    const targetIdx = targetElement ? items.indexOf(targetElement) : state.slides.length - 1;

    if (targetIdx === -1 || targetIdx === draggedIdx) return;

    const item = state.slides.splice(draggedIdx, 1)[0];
    state.slides.splice(targetIdx, 0, item);

    // Update active index
    if (activeSlideIndex === draggedIdx) {
        activeSlideIndex = targetIdx;
    } else if (activeSlideIndex > draggedIdx && activeSlideIndex <= targetIdx) {
        activeSlideIndex--;
    } else if (activeSlideIndex < draggedIdx && activeSlideIndex >= targetIdx) {
        activeSlideIndex++;
    }

    markUnsaved(); // Reordering slides is an unsaved change
    renderAll();
}

// --- Transitions Hub Integration ---
// Provide session-only sources to the transition maker, including an inherited
// background. Only the transition settings belong in the saved project.
window.getTransitionPreviewPictures = function () {
    function pictures(index) {
        let background = null;
        for (let i = index; i >= 0 && !background; i--) background = state.slides[i]?.bgImage;
        const layers = state.slides[index]?.foregroundLayers || [];
        const images = layers.filter(layer => layer?.kind !== 'text' && layer?.src).map(layer => layer.src);
        return [background || state.openingImage, ...images].filter(Boolean).map(buildEffectsHubImageUrl).filter(Boolean);
    }
    return [pictures(activeSlideIndex - 1), pictures(activeSlideIndex)];
};

function buildTransitionsHubUrl(mode = 'create') {
    const url = buildLocalAwareUrl('/studio/hubs/transitions-hub.html');
    url.searchParams.set('mode', mode);
    url.searchParams.set('slide', String(activeSlideIndex + 1));
    url.searchParams.set('v', String(Date.now()));
    return url;
}

window.openTransitionsHub = function () {
    if (!els.transitionsModal || !els.transitionsIframe) return;
    els.transitionsIframe.src = buildTransitionsHubUrl('create').toString();
    els.transitionsModal.classList.add('open');
};

window.openTransitionInHub = function () {
    if (!state.slides[activeSlideIndex]) return;
    const draft = normalizeTransitionDraft(state.slides[activeSlideIndex]);
    if (!draft.enabled) return;

    sessionStorage.setItem('transitionEditData', JSON.stringify(draft));
    els.transitionsIframe.src = buildTransitionsHubUrl('edit').toString();
    els.transitionsModal.classList.add('open');
};

window.openTransitionJsonEditor = function () {
    if (!state.slides[activeSlideIndex]) return;
    const draft = normalizeTransitionDraft(state.slides[activeSlideIndex]);
    if (!draft.enabled) return;
    alert(JSON.stringify(draft, null, 2));
};

window.clearTransitionDraft = function () {
    const slide = state.slides[activeSlideIndex];
    if (!slide) return;
    slide.transitionDraft = createDefaultTransitionDraft();
    markUnsaved();
    renderTransitionDraft();
};

window.closeTransitionsHub = function () {
    if (!els.transitionsModal || !els.transitionsIframe) return;
    els.transitionsModal.classList.remove('open');
    els.transitionsIframe.src = '';
    sessionStorage.removeItem('transitionEditData');
};

function handleTransitionMessage(event) {
    if (!event.data || event.data.type !== 'transition-config') return;
    const slide = state.slides[activeSlideIndex];
    if (!slide || !event.data.transition || typeof event.data.transition !== 'object') return;

    slide.transitionDraft = {
        ...createDefaultTransitionDraft(),
        ...event.data.transition,
        enabled: true
    };
    normalizeTransitionDraft(slide);
    markUnsaved();
    renderTransitionDraft();
    closeTransitionsHub();
}

// --- Effects Hub Integration ---
// Preview the same plain pictures that the player moves with a depth camera.
window.getDepthPreviewForegrounds = function () {
    const slide = state.slides[activeSlideIndex];
    if (!slide || activeEffectTarget !== 'bg') return [];
    return (slide.foregroundLayers || []).filter(layer =>
        layer?.src && layer.kind !== 'text' && !layer.link && !layer.effect
    ).map(layer => buildEffectsHubImageUrl(layer.src)).filter(Boolean);
};

window.getMakerPreviewBackground = function () {
    const slide = state.slides[activeSlideIndex];
    if (!slide || !activeEffectTarget || activeEffectTarget === 'bg') return null;
    return {
        src: buildEffectsHubImageUrl(slide.bgImage),
        effect: normalizeRuntimeEffect(slide.bgEffect?.json || null)
    };
};

// Maker previews listen to the current narration without copying it into the effect.
window.getMakerNarration = function () {
    const slide = state.slides[activeSlideIndex];
    const src = slide?.audioLayers?.[0]?.src || slide?.audio;
    return src instanceof File ? getObjectUrl(src) : resolveAudioPreviewUrl(src, 0);
};

// Match the serialized track order, including the empty speech slot. URLs
// belong to this editor session. Effects persist only the track and analysis.
window.getMakerAudioTracks = () => slideRhythmTracks(activeSlideIndex);
function slideRhythmTracks(slideIndex) {
    const slide = state.slides[slideIndex];
    if (!slide) return [];
    const tracks = [];
    function add(layer, key, index, label, loop) {
        if (!layer.src || Number(layer.volume ?? 1) <= 0) return;
        const url = layer.src instanceof File ? getObjectUrl(layer.src) : resolveAudioPreviewUrl(layer.src, index);
        if (url) tracks.push({ key, url, label: layer.name || label, loop, volume: Number(layer.volume ?? 1) });
    }
    normalizeAudioLayersForSlide(slide).filter((layer, index) => index === 0 || layer.src)
        .forEach((layer, index) => add(layer, index, index, index ? 'Audio ' + (index + 1) : 'Speech', false));
    normalizeGlobalAudioLayers().filter(layer => layer.src).forEach((layer, index) => {
        const slideNumber = slideIndex + 1;
        if (layer.allSlides === false && (slideNumber < (layer.startSlide || 1)
            || (layer.endSlide && slideNumber > layer.endSlide))) return;
        add(layer, -index - 1, 1, 'Background music ' + (index + 1), layer.loop !== false);
    });
    return tracks;
}

// Work on the outgoing snapshot only. Read the current files, even when a
// recording was overwritten with another of identical name and duration.
// Share each decode across layers and slides and bound peak memory to one track.
window.refreshEffectRhythms = function (flow) {
    const jobs = new Map();
    flow.slides.forEach((slide, index) => {
        let tracks;
        for (const layer of [slide.background, ...(slide.foregroundLayers || [])]) {
            const effect = layer?.effect, input = effect?.config;
            if (input?.syncAudio !== true || !Number.isInteger(input.audioTrack)) continue;
            tracks ??= slideRhythmTracks(index);
            const track = tracks.find(item => item.key === input.audioTrack);
            const config = effect.config = { ...input };
            delete config.rhythm;
            if (!track) continue;
            if (!jobs.has(track.url)) jobs.set(track.url, []);
            jobs.get(track.url).push(config);
        }
    });
    if (!jobs.size) return null;
    return import(buildLocalAwareUrl('/effects/effect-media.js').href).then(async ({ readAudioRhythm }) => {
        for (const [url, configs] of jobs) {
            const rhythm = await readAudioRhythm(url).catch(() => null);
            if (rhythm) for (const config of configs) config.rhythm = rhythm;
        }
    }).catch(() => console.warn('Audio analysis unavailable. Using manual timing.'));
};

function getSlideSoundDuration() {
    const layers = state.slides[activeSlideIndex]?.audioLayers || [];
    const index = layers.findIndex(layer => layer?.src);
    if (index < 0) return null;
    const src = layers[index].src;
    const key = src instanceof File ? src : resolveAudioPreviewUrl(src, index);
    return key ? getClipDuration(src, key) : null;
}

// Only the top-level desktop editor has the trusted project bridge. Makers
// send PCM data, never destination filenames.
if (DESKTOP_MODE && DESKTOP_BRIDGE?.storeVoiceClip) {
    window.storeEffectVoiceClip = bytes => DESKTOP_BRIDGE.storeVoiceClip(
        PROJECT_CONTEXT.workspaceId, PROJECT_CONTEXT.project, bytes
    );
}
window.effectVoiceURL = src => getRuntimeMediaRef(src, 'speech');

function getCountLessonDuration() {
    const slide = state.slides[activeSlideIndex];
    const duration = Number(slide?.duration);
    return duration > 0 ? duration : getFrameSpeechDuration();
}

function getCountNarrationDuration() {
    const slide = state.slides[activeSlideIndex];
    return slide?.audioLayers?.[0]?.src || slide?.audio ? getFrameSpeechDuration() : 0;
}

function getFrameSpeechDuration() {
    const slide = state.slides[activeSlideIndex];
    const src = slide?.audioLayers?.[0]?.src || slide?.audio;
    if (!src) return getBlurSlideDuration();
    const key = src instanceof File ? src : resolveAudioPreviewUrl(src, 0);
    return key ? getClipDuration(src, key) : null;
}

async function getFullSlideDuration() {
    const slide = state.slides[activeSlideIndex];
    if (!slide) return null;
    const speech = slide.audio && slide.duration == null ? await getSlideSoundDuration() : 0;
    return slideTotalSeconds(slide, speech);
}

function getBlurSlideDuration() {
    const slide = state.slides[activeSlideIndex];
    if (!slide) return null;
    const seconds = Number(slide.duration);
    if (Number.isFinite(seconds) && seconds > 0) return seconds;
    if (!slide.audio) return slide.afterSpeechSeconds ?? 5;
    const duration = getSlideSoundDuration();
    if (slide.afterSpeechSeconds == null || !duration) return duration;
    return duration.then(seconds => seconds == null ? null : seconds + slide.afterSpeechSeconds);
}

function buildEffectsHubImageUrl(src) {
    if (!src) return '';
    if (src instanceof File) return getObjectUrl(src) || '';
    if (typeof src !== 'string') return '';
    if (isDirectAssetUrl(src)) return src;
    return buildMediaPreviewUrl(IMG_BASE_URL, src);
}

function buildEffectsHubFetchUrl(src) {
    if (!src) return '';
    if (src instanceof File) return getObjectUrl(src) || '';
    if (typeof src !== 'string') return '';
    if (isDirectAssetUrl(src)) return src;
    return buildProjectAssetUrl(src, 'img') || getLocalAssetUrl(src, 'img') || buildMediaPreviewUrl(IMG_BASE_URL, src);
}

window.openEffectsHub = function (target) {
    activeEffectTarget = target; // 'bg' or 'fg'

    // Get the current slide's appropriate image
    let currentImage = null;

    if (state.slides[activeSlideIndex]) {
        currentImage = target === 'bg'
            ? state.slides[activeSlideIndex].bgImage
            : (getForegroundTargetLayer(target) || {}).src;
    }

    const imgName = getFileName(currentImage) || '';
    const imgUrl = buildEffectsHubImageUrl(currentImage || imgName);

    // Append it to the query string
    const url = buildLocalAwareUrl('/studio/hubs/effects-hub.html');
    url.searchParams.set('countLayer', target === 'bg' ? 'background' : 'foreground');
    if (new URLSearchParams(window.location.search).get('smokeEffects') === '1') {
        url.searchParams.set('smokeEffect', 'all');
    }

    if (imgName) {
        url.searchParams.set('img', imgName);
        if (imgUrl) url.searchParams.set('imgUrl', imgUrl);
    }

    els.iframe.src = url.toString();
    els.modal.classList.add('open');
};

window.openEffectInHub = async function (target) {
    if (!state.slides[activeSlideIndex]) return;

    activeEffectTarget = target;
    const foregroundLayer = target === 'bg' ? null : getForegroundTargetLayer(target);
    const effectData = target === 'bg' ? state.slides[activeSlideIndex].bgEffect : (foregroundLayer ? foregroundLayer.effect : null);

    if (!effectData) return; // Should be disabled anyway

    let effectJsonStr = null;

    if (typeof effectData === 'object' && effectData.json) {
        effectJsonStr = JSON.stringify(effectData.json);
    }

    if (!effectJsonStr) {
        alert("This effect does not have embedded JSON data in flow.json yet. Please recreate or re-save the effect.");
        return;
    }

    // Get the current slide's appropriate image
    let currentImage = target === 'bg'
        ? state.slides[activeSlideIndex].bgImage
        : (foregroundLayer ? foregroundLayer.src : null);
    let imgName = getFileName(currentImage) || '';
    let imgUrl = buildEffectsHubImageUrl(currentImage || imgName);

    // If there is no standard file but there is an active effect, try to pull the first image from its config
    if (!imgName && effectJsonStr) {
        try {
            const parsed = JSON.parse(effectJsonStr);
            if (parsed.config && parsed.config.imgSrc) {
                imgName = parsed.config.imgSrc.replace('img/', '');
            } else if (parsed.config && parsed.config.images && parsed.config.images[0]) {
                imgName = parsed.config.images[0].replace('img/', '');
            }
            imgUrl = buildEffectsHubImageUrl(currentImage || imgName);
        } catch (e) { }
    }

    // Set up Hub URL
    const url = buildLocalAwareUrl('/studio/hubs/effects-hub.html');
    url.searchParams.set('countLayer', target === 'bg' ? 'background' : 'foreground');

    if (imgName) {
        url.searchParams.set('img', imgName);
        if (imgUrl) url.searchParams.set('imgUrl', imgUrl);
    }

    // Tell the Hub it's coming into "edit" mode
    url.searchParams.set('mode', 'edit');

    // Store the JSON in sessionStorage to avoid massive URL parameters
    if (effectJsonStr) {
        try {
            const parsed = JSON.parse(effectJsonStr);
            if (parsed.config) {
                // If it needs specific multi-images, pre-fetch and convert them here in the parent window
                // prior to sending to the iframe hub, avoiding CORS/relative pathing snags across frames.
                let promises = [];

                const loadAsBlobUrl = async (path, targetKey) => {
                    if (!path) return;
                    try {
                        const targetUrl = buildEffectsHubFetchUrl(path);
                        if (!targetUrl) return;
                        const res = await fetch(targetUrl);
                        const blob = await res.blob();
                        parsed.config[targetKey] = URL.createObjectURL(blob);
                    } catch (err) {
                        console.error('Pre-fetch error for Edit Mode Image:', err);
                    }
                };

                // Morph, Slide, Wipe
                if (parsed.config.imgSrc) promises.push(loadAsBlobUrl(parsed.config.imgSrc, "preloadedData1"));
                if (parsed.config.imgSrc2) promises.push(loadAsBlobUrl(parsed.config.imgSrc2, "preloadedData2"));

                // Slideshow / frame arrays
                if (parsed.config.images && Array.isArray(parsed.config.images)) {
                    parsed.config.preloadedImages = [];
                    for (let i = 0; i < parsed.config.images.length; i++) {
                        let path = parsed.config.images[i];
                        let loadP = (async () => {
                            try {
                                const targetUrl = buildEffectsHubFetchUrl(path);
                                if (!targetUrl) return;
                                const res = await fetch(targetUrl);
                                const blob = await res.blob();
                                parsed.config.preloadedImages[i] = URL.createObjectURL(blob);
                            } catch (err) {
                                console.error('Slideshow Pre-fetch error:', err);
                            }
                        })();
                        promises.push(loadP);
                    }
                }

                if (parsed.config.frames && Array.isArray(parsed.config.frames)) {
                    parsed.config.preloadedFrames = [];
                    for (let i = 0; i < parsed.config.frames.length; i++) {
                        let path = parsed.config.frames[i];
                        let loadP = (async () => {
                            try {
                                const targetUrl = buildEffectsHubFetchUrl(path);
                                if (!targetUrl) return;
                                const res = await fetch(targetUrl);
                                const blob = await res.blob();
                                parsed.config.preloadedFrames[i] = URL.createObjectURL(blob);
                            } catch (err) {
                                console.error('Frame Animation Pre-fetch error:', err);
                            }
                        })();
                        promises.push(loadP);
                    }
                }

                await Promise.all(promises);
            }
            effectJsonStr = JSON.stringify(parsed);
        } catch (e) {
            console.error("Failed handling preloads for Edit mode", e);
        }

        sessionStorage.setItem('effectEditData', effectJsonStr);
    }

    els.iframe.src = url.toString();
    els.modal.classList.add('open');
};

window.closeEffectsHub = function (forceClose = false) {
    // Safety check: if there is an active effect loaded in the iframe, warn the user
    if (!forceClose && els.iframe.contentWindow && typeof els.iframe.contentWindow.hasActiveEffect === 'function') {
        if (els.iframe.contentWindow.hasActiveEffect()) {
            const confirmClose = window.confirm("Are you sure you want to close? Any unsaved effect settings will be lost.");
            if (!confirmClose) return; // Abort closing
        }
    }

    els.modal.classList.remove('open');
    els.iframe.src = '';
    activeEffectTarget = null;
    sessionStorage.removeItem('effectEditData');
};

window.closePlaybackModal = function () {
    document.getElementById('playback-modal').rhythmRequest = null;
    const pbModal = document.getElementById('playback-modal');
    const pbIframe = document.getElementById('playback-iframe');

    pendingLocalPlayerPayload = null;
    if (pbModal && pbIframe) {
        pbIframe.onload = null;
        pbIframe.src = ''; // Force unload player engine and audio
        pbModal.style.display = 'none';
    }
};

window.clearEffect = function (target) {
    if (!state.slides[activeSlideIndex]) return;
    if (target === 'bg') {
        state.slides[activeSlideIndex].bgEffect = null;
        els.bgEffect.value = '';

        const editBgBtn = document.getElementById('editBgBtn');
        const jsonBgBtn = document.getElementById('jsonBgBtn');
        const clearBgBtn = document.getElementById('clearBgBtn');
        if (editBgBtn) editBgBtn.style.display = 'none';
        if (jsonBgBtn) jsonBgBtn.style.display = 'none';
        if (clearBgBtn) clearBgBtn.style.display = 'none';

    } else if (target === 'fg') {
        setForegroundLayerValue(0, { effect: null });
        if (els.fgEffect) els.fgEffect.value = '';

        const editFgBtn = document.getElementById('editFgBtn');
        const jsonFgBtn = document.getElementById('jsonFgBtn');
        const clearFgBtn = document.getElementById('clearFgBtn');
        if (editFgBtn) editFgBtn.style.display = 'none';
        if (jsonFgBtn) jsonFgBtn.style.display = 'none';
        if (clearFgBtn) clearFgBtn.style.display = 'none';
    } else if (typeof target === 'string' && target.startsWith('fg:')) {
        setForegroundLayerValue(parseForegroundTarget(target), { effect: null });
        renderEditor();
    }
    markUnsaved();
    renderTimeline();
};

function base64ToFile(dataurl, filename) {
    let arr = dataurl.split(','), mime = arr[0].match(/:(.*?);/)[1],
        bstr = atob(arr[1]), n = bstr.length, u8arr = new Uint8Array(n);
    while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
    }
    return new File([u8arr], filename, { type: mime });
}

async function uploadMediaImmediately(file) {
    try {
        const { res, data, cancelled } = await postUploadWithConfirmation(file);
        if (cancelled) {
            return false;
        }
        return res.ok && data.status === 'success';
    } catch (err) {
        console.error('Failed instant upload of morph image', err);
        return false;
    }
}

function insertPracticeSlides(exercises) {
    const original = state.slides[activeSlideIndex];
    if (!original || !activeEffectTarget || !Array.isArray(exercises)
        || !exercises.length || exercises.length > 30) return;
    if (!exercises.every(({ effect, duration }) =>
        effect?.engine === 'adding-items-into-area' && effect.config?.lesson
        && Number.isFinite(duration) && duration > 0 && duration <= 86400)) return;
    // Build the whole set before touching the timeline so it is one undo step.
    const stamp = Date.now();
    const copies = exercises.map(({ effect, duration }, index) => {
        const slide = cloneSlide(original);
        if (slide.id) slide.id = newSlideLinkId();
        slide.text = '';
        slide.textLinks = [];
        slide.audio = null;
        slide.audioLayers = [];
        slide.duration = Math.ceil(duration * 100) / 100;
        slide.afterSpeechSeconds = null;
        const entry = { name: `practice-${stamp}-${index + 1}`, json: effect };
        if (activeEffectTarget === 'bg') slide.bgEffect = entry;
        else {
            const target = parseForegroundTarget(activeEffectTarget);
            getForegroundLayer(slide, target).effect = entry;
            if (target === 0) slide.fgEffect = entry;
        }
        return slide;
    });
    state.slides.splice(activeSlideIndex + 1, 0, ...copies);
    activeSlideIndex++;
    closeEffectsHub(true);
    markUnsaved();
    renderAll();
}

async function handleEffectMessage(e) {
    // Only accept JSON messages that look like our effects
    if (!e.data || !e.data.engine) return;

    // The effect JSON sent by postMessage
    const effectData = e.data;
    if (effectData.exercises) {
        if (effectData.engine === 'adding-items-into-area' && e.source === els.iframe.contentWindow) {
            insertPracticeSlides(effectData.exercises);
        }
        return;
    }
    const voiceLength = Number(effectData.voiceSlideSeconds);
    delete effectData.voiceSlideSeconds;

    // Extract potential raw image data sent from manual uploads inside the Effect Maker Hub (like Morph Maker)
    const raw1 = effectData.rawData1;
    const raw2 = effectData.rawData2;
    delete effectData.rawData1; // remove from json definition so it doesn't inflate the exported file
    delete effectData.rawData2;

    if (activeEffectTarget && state.slides[activeSlideIndex]) {
        if (effectData.engine === 'adding-items-into-area' && effectData.config?.lesson?.voice
            && Number.isFinite(voiceLength) && voiceLength > 0 && voiceLength <= 86400) {
            const slide = state.slides[activeSlideIndex];
            if (slide.duration != null) slide.duration = Math.max(slide.duration, voiceLength);
            else {
                // Keep automatic narration timing and add only the missing tail.
                const speech = slide.audio ? Number(speechSeconds) || 0 : 0;
                const extra = slide.afterSpeechSeconds ?? (slide.audio ? 0.8 : 5);
                if (voiceLength > speech + extra) {
                    slide.afterSpeechSeconds = Math.ceil((voiceLength - speech) * 100) / 100;
                }
            }
        }
        // Derive a name using the engine and current time to ensure uniqueness
        const effectName = `${effectData.engine === 'highlight' ? 'draw-and-annotate' : effectData.engine}-effect-${Date.now()}`;

        const effectObj = {
            name: effectName,
            json: effectData
        };

        if (activeEffectTarget === 'bg') {
            state.slides[activeSlideIndex].bgEffect = effectObj;
            els.bgEffect.value = effectName;

            // Re-show edit option buttons immediately
            const editBgBtn = document.getElementById('editBgBtn');
            const jsonBgBtn = document.getElementById('jsonBgBtn');
            const clearBgBtn = document.getElementById('clearBgBtn');
            if (editBgBtn) editBgBtn.style.display = 'inline-block';
            if (jsonBgBtn) jsonBgBtn.style.display = 'inline-block';
            if (clearBgBtn) clearBgBtn.style.display = 'inline-block';

        } else if (activeEffectTarget === 'fg' || (typeof activeEffectTarget === 'string' && activeEffectTarget.startsWith('fg:'))) {
            const foregroundIndex = parseForegroundTarget(activeEffectTarget);
            setForegroundLayerValue(foregroundIndex, { effect: effectObj }, true);
            if (foregroundIndex === 0 && els.fgEffect) els.fgEffect.value = effectName;

            // Re-show edit option buttons immediately
            const editFgBtn = document.getElementById('editFgBtn');
            const jsonFgBtn = document.getElementById('jsonFgBtn');
            const clearFgBtn = document.getElementById('clearFgBtn');
            if (foregroundIndex === 0 && editFgBtn) editFgBtn.style.display = 'inline-block';
            if (foregroundIndex === 0 && jsonFgBtn) jsonFgBtn.style.display = 'inline-block';
            if (foregroundIndex === 0 && clearFgBtn) clearFgBtn.style.display = 'inline-block';
        }

        // If the Effect Maker supplied raw DataURI payloads (because the user manually picked them),
        // aggressively assign them to the timeline slide's primary input slots so they physically save to the server!
        if (raw1 && effectData.config && effectData.config.imgSrc) {
            const rawFilename = effectData.config.imgSrc.replace('img/', '');
            let fileObj;
            if (activeEffectTarget === 'bg') {
                fileObj = base64ToFile(raw1, rawFilename);
                state.slides[activeSlideIndex].bgImage = fileObj;
                els.bgName.value = rawFilename;
            } else {
                fileObj = base64ToFile(raw1, rawFilename);
                const foregroundIndex = parseForegroundTarget(activeEffectTarget);
                setForegroundLayerValue(foregroundIndex, { src: fileObj }, true);
                if (foregroundIndex === 0 && els.fgName) els.fgName.value = rawFilename;
            }
            await uploadMediaImmediately(fileObj);
            updatePreview();
        }

        // If there's a second image (e.g. Morph End target) and we have a next slide, push it into the next slide!
        if (raw2 && effectData.config && effectData.config.imgSrc2) {
            const rawFilename2 = effectData.config.imgSrc2.replace('img/', '');
            if (state.slides[activeSlideIndex + 1]) {
                let fileObj2;
                if (activeEffectTarget === 'bg') {
                    fileObj2 = base64ToFile(raw2, rawFilename2);
                    state.slides[activeSlideIndex + 1].bgImage = fileObj2;
                } else {
                    fileObj2 = base64ToFile(raw2, rawFilename2);
                    const nextLayers = normalizeForegroundLayersForSlide(state.slides[activeSlideIndex + 1]);
                    const foregroundIndex = parseForegroundTarget(activeEffectTarget);
                    while (nextLayers.length <= foregroundIndex) {
                        nextLayers.push({ name: `Foreground ${nextLayers.length + 1}`, src: null, effect: null });
                    }
                    nextLayers[foregroundIndex].src = fileObj2;
                    state.slides[activeSlideIndex + 1].fgImage = nextLayers[0] ? nextLayers[0].src : null;
                }
                await uploadMediaImmediately(fileObj2);
                updatePreview();
            }
        }

        markUnsaved();
        renderTimeline();
        renderEditor(); // Force the Editor panel to re-check if effects exist and enable buttons!
    }

    const registryHubButton = Boolean(
        els.iframe
        && els.iframe.contentDocument
        && els.iframe.contentDocument.getElementById('manageRegistryBtn')
    );
    const promptBuilderHubButton = Boolean(
        els.iframe
        && els.iframe.contentDocument
        && els.iframe.contentDocument.getElementById('createEffectPromptBtn')
    );
    closeEffectsHub(true); // pass true to bypass the safety confirmation since we are saving!
    if (DESKTOP_MODE && new URLSearchParams(window.location.search).get('smokeEffects') === '1') {
        DESKTOP_BRIDGE.reportReady({
            surface: 'effects',
            workspaceCount: 0,
            projectCount: 1,
            registryHubButton,
            registryInterface: typeof DESKTOP_BRIDGE.openRegistryEditor === 'function',
            promptBuilderHubButton,
            promptBuilderInterface: typeof DESKTOP_BRIDGE.openEffectPromptBuilder === 'function'
        });
    }
}

// --- Effect JSON Editor Integration ---
let activeEditorTarget = null; // 'bg' or 'fg'

window.openEffectEditor = async function (target) {
    if (!state.slides[activeSlideIndex]) return;

    activeEditorTarget = target;
    const foregroundLayer = target === 'bg' ? null : getForegroundTargetLayer(target);
    const effectData = target === 'bg' ? state.slides[activeSlideIndex].bgEffect : (foregroundLayer ? foregroundLayer.effect : null);

    if (!effectData) {
        alert("Please add an effect first before editing it.");
        return;
    }

    let effectName = '';
    let effectJsonStr = '{\n  \n}'; // Default empty JSON object

    if (typeof effectData === 'object') {
        effectName = effectData.name || '';

        if (effectData.json) {
            // It's a modern effect with embedded JSON
            effectJsonStr = JSON.stringify(effectData.json, null, 2);
        }
    } else if (typeof effectData === 'string') {
        effectName = effectData;
    }

    if (!effectJsonStr.trim() || effectJsonStr === '{\n  \n}') {
        alert("This effect does not have embedded JSON data in flow.json yet. Please recreate or re-save the effect.");
        return;
    }

    els.editName.value = effectName;
    els.editJson.value = effectJsonStr;
    els.editError.style.display = 'none';

    els.editModal.style.display = 'flex';
};

window.closeEffectEditor = function () {
    els.editModal.style.display = 'none';
    activeEditorTarget = null;
    els.editName.value = '';
    els.editJson.value = '';
};

window.saveEffectEditor = function () {
    if (!activeEditorTarget) return;

    try {
        const parsedJson = JSON.parse(els.editJson.value);
        const effectName = els.editName.value.trim() || `edited-effect-${Date.now()}`;

        const newEffectObj = {
            name: effectName,
            json: parsedJson
        };

        if (activeEditorTarget === 'bg') {
            state.slides[activeSlideIndex].bgEffect = newEffectObj;
            els.bgEffect.value = effectName;
        } else if (activeEditorTarget === 'fg') {
            setForegroundLayerValue(0, { effect: newEffectObj });
            if (els.fgEffect) els.fgEffect.value = effectName;
        } else if (typeof activeEditorTarget === 'string' && activeEditorTarget.startsWith('fg:')) {
            setForegroundLayerValue(parseForegroundTarget(activeEditorTarget), { effect: newEffectObj });
            renderEditor();
        }

        markUnsaved();
        renderTimeline();
        closeEffectEditor();
    } catch (e) {
        els.editError.style.display = 'block';
    }
};

// --- Data Export & Saving ---


// Helper to safely extract filename from File object or string without losing query params
function getFileName(val) {
    if (!val) return '';
    if (typeof val === 'string') return val.replace(/^(?:img|speech|audio)\//i, '');
    if (val instanceof File) return val.name;
    return '';
}

function generateFinalJSON() {
    const obj = {
        title: state.title.trim(),
        schemaVersion: 2,
        defaultBeatSeconds: state.defaultDuration,
        slides: []
    };

    if (state.description.trim()) obj.description = state.description.trim();
    if (state.openingImage) obj.openingImage = getFileName(state.openingImage);
    const globalAudioLayers = normalizeGlobalAudioLayers()
        .filter(layer => layer.src)
        .map((layer, index) => ({
            name: layer.name || `Global Audio ${index + 1}`,
            src: mediaSrcForFolder(layer.src, 'audio'),
            volume: Math.max(0, Math.min(1, Number(layer.volume ?? 1))),
            allSlides: layer.allSlides !== false,
            startSlide: layer.allSlides === false ? Math.max(1, parseInt(layer.startSlide, 10) || 1) : null,
            endSlide: layer.allSlides === false && layer.endSlide ? Math.max(1, parseInt(layer.endSlide, 10) || 1) : null,
            loop: layer.loop !== false
        }));
    if (globalAudioLayers.length) obj.globalAudioLayers = globalAudioLayers;

    state.slides.forEach((s, idx) => {
        const beat = {};
        if (typeof s.id === 'string' && s.id) beat.id = s.id;
        if (s.textLinks?.length) beat.textLinks = s.textLinks.map(item => ({
            label: String(item.label || '').slice(0, 500),
            ...(savedLink(item.link) ? { link: savedLink(item.link) } : {})
        }));
        if (s.text) beat.text = s.text.trim();
        if (s.duration) beat.seconds = s.duration;
        else if (s.afterSpeechSeconds != null) beat.afterSpeechSeconds = s.afterSpeechSeconds;
        if (s.transition && s.transition !== 'fade') beat.transition = s.transition;
        const transitionDraft = normalizeTransitionDraft(s);
        if (transitionDraft.enabled) {
            beat.transitionDraft = { ...transitionDraft };
        }

        const serializeEffect = (effect) => {
            if (!effect) return null;
            if (typeof effect === 'object' && effect.json) {
                return { name: effect.name, ...effect.json };
            }
            return typeof effect === 'string' ? { name: effect } : { name: effect.name };
        };

        beat.background = {
            src: s.bgImage ? getFileName(s.bgImage) : '',
            effect: serializeEffect(s.bgEffect)
        };

        beat.foregroundLayers = normalizeForegroundLayersForSlide(s)
            .filter(layer => layer.kind === 'text' || layer.src || layer.effect)
            .map((layer, layerIndex) => ({
                ...(layer.kind === 'text' ? MovementText.normalize(layer) : {}),
                ...(layer.link && savedLink(layer.link) ? { link: savedLink(layer.link) } : {}),
                name: layer.name || `Foreground ${layerIndex + 1}`,
                src: layer.src ? getFileName(layer.src) : '',
                effect: serializeEffect(layer.effect)
            }));

        beat.audioLayers = normalizeAudioLayersForSlide(s)
            .map((layer, originalIndex) => ({ layer, originalIndex }))
            // Keep the speech slot even when silent, so music retains its audio folder.
            .filter(({ layer, originalIndex }) => originalIndex === 0 || layer.src)
            .map(({ layer, originalIndex }) => ({
                name: layer.name || (originalIndex === 0 ? 'Speech' : `Audio ${originalIndex + 1}`),
                src: mediaSrcForFolder(layer.src, originalIndex === 0 ? 'speech' : 'audio'),
                volume: Math.max(0, Math.min(1, Number(layer.volume ?? 1)))
            }));

        if (s.bgEffect) {
            if (typeof s.bgEffect === 'object' && s.bgEffect.json) {
                beat.background.effect = { name: s.bgEffect.name, ...s.bgEffect.json };
            } else {
                beat.background.effect = serializeEffect(s.bgEffect);
            }
        }

        obj.slides.push(beat);
    });

    return obj;
}

function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = ev => resolve(ev.target.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

async function getPortableMediaRef(src) {
    if (src instanceof File) return fileToDataUrl(src);
    const localFile = getLocalAssetFile(src, guessMediaFolder(src));
    if (localFile) return fileToDataUrl(localFile);
    return src;
}

function getRuntimeMediaRef(src, fallbackFolder = '') {
    if (!src) return '';
    if (src instanceof File) return getObjectUrl(src) || '';
    if (typeof src === 'string' && isDirectAssetUrl(src)) return src;
    const projectUrl = buildProjectAssetUrl(src, fallbackFolder || guessMediaFolder(src));
    if (projectUrl) return projectUrl;
    const folder = fallbackFolder || guessMediaFolder(src);
    const localUrl = getLocalAssetUrl(src, folder);
    if (localUrl) return localUrl;
    // Online composition uses the same authorized image endpoint as ordinary previews.
    // Resolve runtime copies only; keep relative references in saved effect data.
    if (!DESKTOP_MODE && folder === 'img') return getObjectUrl(src) || src;
    return src;
}

function normalizeRuntimeEffectAssets(input) {
    if (Array.isArray(input)) return input.map(normalizeRuntimeEffectAssets);
    if (input && typeof input === 'object') {
        const out = {};
        Object.entries(input).forEach(([key, value]) => {
            out[key] = normalizeRuntimeEffectAssets(value);
        });
        return out;
    }
    if (typeof input !== 'string') return input;

    const val = input.trim();
    if (!val || isDirectAssetUrl(val)) return input;
    if (!/\.(png|jpe?g|webp|gif|avif|bmp|svg|mp3|wav|ogg|m4a|aac|flac)(?:[?#].*)?$/i.test(val)) return input;

    return getRuntimeMediaRef(val, guessMediaFolder(val)) || input;
}

function normalizeRuntimeEffect(effect) {
    if (!effect || typeof effect !== 'object') return effect || null;
    const out = { ...effect };
    if (out.config && typeof out.config === 'object') {
        out.config = normalizeRuntimeEffectAssets(out.config);
    }
    return out;
}

function generateRuntimePreviewJSON() {
    const obj = generateFinalJSON();

    obj.openingImage = getRuntimeMediaRef(state.openingImage, 'img');

    const globalLayers = normalizeGlobalAudioLayers();
    if (Array.isArray(obj.globalAudioLayers)) {
        obj.globalAudioLayers.forEach((layer, index) => {
            layer.src = getRuntimeMediaRef(globalLayers[index] ? globalLayers[index].src : layer.src, 'audio');
        });
    }

    obj.slides.forEach((slideObj, index) => {
        const slideState = state.slides[index] || {};

        if (slideObj.background) {
            slideObj.background.src = getRuntimeMediaRef(slideState.bgImage, 'img');
            slideObj.background.effect = normalizeRuntimeEffect(slideObj.background.effect);
        }

        const foregroundLayers = normalizeForegroundLayersForSlide(slideState).filter(layer => layer.kind === 'text' || layer.src || layer.effect);
        if (Array.isArray(slideObj.foregroundLayers)) {
            slideObj.foregroundLayers.forEach((layer, layerIndex) => {
                layer.src = getRuntimeMediaRef(foregroundLayers[layerIndex] ? foregroundLayers[layerIndex].src : layer.src, 'img');
                layer.effect = normalizeRuntimeEffect(layer.effect);
            });
        }

        const audioLayers = normalizeAudioLayersForSlide(slideState).filter((layer, index) => index === 0 || layer.src);
        if (Array.isArray(slideObj.audioLayers)) {
            slideObj.audioLayers.forEach((layer, layerIndex) => {
                layer.src = getRuntimeMediaRef(audioLayers[layerIndex] ? audioLayers[layerIndex].src : layer.src, layerIndex === 0 ? 'speech' : 'audio');
            });
        }
    });

    return obj;
}

function prepareLocalPlayerPreview() {
    try {
        sessionStorage.setItem(LOCAL_PREVIEW_STORAGE_KEY, JSON.stringify(generateRuntimePreviewJSON()));
    } catch (err) {
        console.error('Could not prepare local player preview', err);
    }
}

function createLocalPlayerPayload() {
    const flowData = DESKTOP_MODE
        ? generateRuntimePreviewJSON()
        : generateFinalJSON();
    const assets = [];
    const seen = new Map();
    const referencedKeys = collectReferencedAssetKeys(flowData);

    function addAsset(key, file) {
        const cleanKey = normalizeLocalAssetKey(key);
        if (!cleanKey || !file) return;
        const collisionKey = cleanKey.toLowerCase();
        const existing = seen.get(collisionKey);
        if (existing) {
            const sameFile = existing === file || (
                existing.name === file.name &&
                existing.size === file.size &&
                existing.lastModified === file.lastModified
            );
            if (!sameFile) {
                throw new Error(`Two different offline files use the same name: "${cleanKey}". Rename one of them before playing or exporting.`);
            }
            return;
        }
        seen.set(collisionKey, file);
        assets.push({ key: cleanKey, file });
    }

    referencedKeys.forEach(key => {
        const cleanKey = normalizeLocalAssetKey(key);
        const file = localAssetFiles.get(cleanKey) || localAssetFiles.get(cleanKey.toLowerCase());
        if (file) addAsset(cleanKey, file);

        const basename = cleanKey.split('/').pop();
        if (basename) {
            const basenameFile = localAssetFiles.get(basename) || localAssetFiles.get(basename.toLowerCase());
            if (basenameFile) addAsset(basename, basenameFile);
        }
    });

    if (state.openingImage instanceof File) {
        addAsset(`img/${state.openingImage.name}`, state.openingImage);
        addAsset(state.openingImage.name, state.openingImage);
    }

    state.slides.forEach(slide => {
        if (slide.bgImage instanceof File) {
            addAsset(`img/${slide.bgImage.name}`, slide.bgImage);
            addAsset(slide.bgImage.name, slide.bgImage);
        }

        normalizeForegroundLayersForSlide(slide).forEach(layer => {
            if (layer.src instanceof File) {
                addAsset(`img/${layer.src.name}`, layer.src);
                addAsset(layer.src.name, layer.src);
            }
        });

        normalizeAudioLayersForSlide(slide).forEach((layer, index) => {
            if (layer.src instanceof File) {
                const folder = index === 0 ? 'speech' : 'audio';
                addAsset(`${folder}/${layer.src.name}`, layer.src);
                addAsset(layer.src.name, layer.src);
            }
        });
    });

    normalizeGlobalAudioLayers().forEach(layer => {
        if (layer.src instanceof File) {
            addAsset(`audio/${layer.src.name}`, layer.src);
            addAsset(layer.src.name, layer.src);
        }
    });

    return {
        type: 'local-player-data',
        flowData,
        assets
    };
}

function collectReferencedAssetKeys(flowData) {
    const keys = new Set();

    function add(value, fallbackFolder = '') {
        if (typeof value !== 'string') return;
        const val = normalizeLocalAssetKey(value.split('?')[0].split('#')[0]);
        if (!val || isDirectAssetUrl(val)) return;
        if (!/\.(png|jpe?g|webp|gif|avif|bmp|svg|mp3|wav|ogg|m4a|aac|flac)$/i.test(val)) return;

        keys.add(val);
        if (!val.startsWith('img/') && !val.startsWith('speech/') && !val.startsWith('audio/') && fallbackFolder) {
            keys.add(`${fallbackFolder}/${val}`);
        }
    }

    function walk(value) {
        if (Array.isArray(value)) {
            value.forEach(walk);
            return;
        }

        if (value && typeof value === 'object') {
            Object.values(value).forEach(walk);
            return;
        }

        add(value, guessMediaFolder(value));
    }

    add(flowData.openingImage, 'img');
    if (Array.isArray(flowData.globalAudioLayers)) {
        flowData.globalAudioLayers.forEach(layer => add(layer && layer.src, 'audio'));
    }

    (flowData.slides || []).forEach(slide => {
        add(slide && slide.background && slide.background.src, 'img');
        walk(slide && slide.background && slide.background.effect);

        (slide.foregroundLayers || []).forEach(layer => {
            add(layer && layer.src, 'img');
            walk(layer && layer.effect);
        });

        (slide.audioLayers || []).forEach((layer, index) => {
            add(layer && layer.src, index === 0 ? 'speech' : 'audio');
        });
    });

    return keys;
}

function guessMediaFolder(src) {
    const val = String(src || '').toLowerCase();
    if (val.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(val)) return val.startsWith('audio/') ? 'audio' : 'speech';
    if (val.startsWith('speech/')) return 'speech';
    return 'img';
}

async function generatePortableJSON() {
    const obj = generateFinalJSON();

    obj.openingImage = await getPortableMediaRef(state.openingImage);

    const globalLayers = normalizeGlobalAudioLayers();
    if (obj.globalAudioLayers && globalLayers.length) {
        for (let i = 0; i < obj.globalAudioLayers.length; i++) {
            obj.globalAudioLayers[i].src = await getPortableMediaRef(globalLayers[i].src);
        }
    }

    for (let i = 0; i < obj.slides.length; i++) {
        const slideState = state.slides[i] || {};
        const slideObj = obj.slides[i];

        if (slideObj.background) {
            slideObj.background.src = await getPortableMediaRef(slideState.bgImage);
        }

        const foregroundLayers = normalizeForegroundLayersForSlide(slideState);
        if (Array.isArray(slideObj.foregroundLayers)) {
            for (let j = 0; j < slideObj.foregroundLayers.length; j++) {
                if (foregroundLayers[j]) {
                    slideObj.foregroundLayers[j].src = await getPortableMediaRef(foregroundLayers[j].src);
                }
            }
        }

        const audioLayers = normalizeAudioLayersForSlide(slideState).filter((layer, index) => index === 0 || layer.src);
        if (Array.isArray(slideObj.audioLayers)) {
            for (let j = 0; j < slideObj.audioLayers.length; j++) {
                if (audioLayers[j]) {
                    slideObj.audioLayers[j].src = await getPortableMediaRef(audioLayers[j].src);
                }
            }
        }
    }

    return obj;
}

function desktopHasPendingMediaFiles() {
    if (state.openingImage instanceof File) return true;
    if (normalizeGlobalAudioLayers().some(layer => layer.src instanceof File)) return true;
    return state.slides.some(slide => (
        slide.bgImage instanceof File
        || normalizeForegroundLayersForSlide(slide).some(layer => layer.src instanceof File)
        || normalizeAudioLayersForSlide(slide).some(layer => layer.src instanceof File)
    ));
}

async function saveProject() {
    // Validate
    if (!state.title.trim()) {
        alert("Please provide a Project Title before saving.");
        return;
    }

    // Safety guard to prevent saving an empty project over an existing flow.json
    // Check if we only have 1 slide, and that slide has absolutely no data (empty text, no images, etc)
    if (state.slides.length === 0 || (state.slides.length === 1 &&
        !state.slides[0].text && !state.slides[0].bgImage &&
        normalizeForegroundLayersForSlide(state.slides[0]).every(layer => !layer.src && !layer.effect) && normalizeAudioLayersForSlide(state.slides[0]).every(layer => !layer.src) &&
        !state.slides[0].duration && state.slides[0].afterSpeechSeconds == null)) {

        if (!confirm("This project appears completely empty. Are you sure you want to save and overwrite the existing timeline?")) {
            return;
        }
    }

    const savedChangeVersion = changeVersion;
    const savedSnapshot = window.editorHistory?.checkpoint();
    els.saveBtn.textContent = "Saving...";
    els.saveBtn.disabled = true;

    if (DESKTOP_MODE) {
        try {
            if (!DESKTOP_BRIDGE) throw new Error('The desktop bridge is unavailable.');
            if (desktopHasPendingMediaFiles()) {
                throw new Error(
                    'This project contains newly selected media that is not in its library. '
                    + 'Import it with a desktop Choose button before saving.'
                );
            }
            const finalJSON = generateFinalJSON();
            const refresh = window.refreshEffectRhythms?.(finalJSON);
            if (refresh) await refresh;
            finalJSON.isPublished = !!activePublicationState.isPublished;
            if (activePublicationState.publishedAt) {
                finalJSON.publishedAt = activePublicationState.publishedAt;
            }
            const result = await DESKTOP_BRIDGE.saveProjectFlow(
                PROJECT_CONTEXT.workspaceId,
                PROJECT_CONTEXT.project,
                finalJSON,
                activeProjectRevision
            );
            activeProjectRevision = result.revision;
            completeProjectSave(savedChangeVersion, "Saved to flow.json at " + new Date().toLocaleTimeString(), savedSnapshot);
        } catch (err) {
            console.error(err);
            alert(err && err.message ? err.message : "Could not save this project.");
        } finally {
            els.saveBtn.textContent = unsavedChanges ? "* Save Slideshow" : "Save Slideshow";
            els.saveBtn.disabled = false;
        }
        return;
    }

    const finalJSON = generateFinalJSON();
    const refresh = window.refreshEffectRhythms?.(finalJSON);
    if (refresh) await refresh;

    // Gather all files and effects
    const formData = new FormData();
    formData.append('json_data', JSON.stringify(finalJSON, null, 2));
    formData.append('title', state.title);
    formData.append('description', state.description);

    const mediaFiles = new Map();
    function addMediaFile(file, kind) {
        if (!(file instanceof File)) return;
        mediaFiles.set(`${kind}:${file.name}:${file.size}`, { file, kind });
    }

    addMediaFile(state.openingImage, 'img');
    normalizeGlobalAudioLayers().forEach(layer => {
        addMediaFile(layer.src, 'audio');
    });

    const effectsData = {};

    state.slides.forEach(s => {
        addMediaFile(s.bgImage, 'img');
        normalizeForegroundLayersForSlide(s).forEach(layer => {
            addMediaFile(layer.src, 'img');
        });
        normalizeAudioLayersForSlide(s).forEach((layer, layerIndex) => {
            addMediaFile(layer.src, layerIndex === 0 ? 'speech' : 'audio');
        });

        if (s.bgEffect && typeof s.bgEffect === 'object') {
            effectsData[s.bgEffect.name] = JSON.stringify(s.bgEffect.json, null, 2);
        }
        normalizeForegroundLayersForSlide(s).forEach(layer => {
            if (layer.effect && typeof layer.effect === 'object') {
                effectsData[layer.effect.name] = JSON.stringify(layer.effect.json, null, 2);
            }
        });
    });

    mediaFiles.forEach(({ file, kind }) => {
        formData.append('media[]', file, file.name);
        formData.append('media_kind[]', kind);
    });

    formData.append('effects_data', JSON.stringify(effectsData));

    formData.append('csrf_token', getCsrfToken());

    try {
        let res = await fetch(MAKER_ENDPOINT, { method: 'POST', body: formData });
        let data = await res.json();
        if (data.status === 'needs_confirmation') {
            if (!window.confirm(buildReplaceExistingMessage(data.files, data.message))) return;
            formData.set('replace_existing', '1');
            res = await fetch(MAKER_ENDPOINT, { method: 'POST', body: formData });
            data = await res.json();
        }
        if (!res.ok || data.status === 'error') {
            throw new Error(data.message || 'Could not save the project.');
        }
        completeProjectSave(savedChangeVersion, "Saved " + new Date().toLocaleTimeString(), savedSnapshot);
    } catch (err) {
        console.error(err);
        alert(err && err.message ? err.message : "Error saving project. Check console.");
    } finally {
        els.saveBtn.textContent = unsavedChanges ? "* Save Slideshow" : "Save Slideshow";
        els.saveBtn.disabled = false;
    }
}

async function downloadJSONOnly() {
    if (!state.title.trim()) return alert("Please provide a Project Title.");
    const exportObj = DESKTOP_MODE ? await generatePortableJSON() : generateFinalJSON();
    const refresh = window.refreshEffectRhythms(exportObj);
    if (refresh) await refresh;
    const v = JSON.stringify(exportObj, null, 2);
    const blob = new Blob([v], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = state.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.json';
    a.click();
    URL.revokeObjectURL(url);
}

// --- Loading existing JSON ---
function handleOpenJSON(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
        try {
            const obj = JSON.parse(ev.target.result);
            loadFromObject(obj);
        } catch (err) {
            alert('Invalid JSON file.');
        }
        e.target.value = '';
    };
    reader.readAsText(file);
}

function loadFromObject(obj) {
    if ((obj.schemaVersion || 0) !== 2) {
        alert('This editor now expects schemaVersion 2 flow.json. Please run the v2 converter first.');
        return;
    }

    state.title = obj.title || '';
    state.description = obj.description || '';
    state.openingImage = obj.openingImage || null;
    state.defaultDuration = obj.defaultBeatSeconds || 5;
    state.globalAudioLayers = Array.isArray(obj.globalAudioLayers)
        ? obj.globalAudioLayers.map((layer, index) => ({
            name: layer && layer.name ? layer.name : `Global Audio ${index + 1}`,
            src: layer ? (layer.src || null) : null,
            volume: Math.max(0, Math.min(1, Number(layer && layer.volume != null ? layer.volume : 1))),
            allSlides: layer ? layer.allSlides !== false : true,
            startSlide: layer && layer.startSlide ? Math.max(1, parseInt(layer.startSlide, 10) || 1) : 1,
            endSlide: layer && layer.endSlide ? Math.max(1, parseInt(layer.endSlide, 10) || 1) : null,
            loop: layer ? layer.loop !== false : true
        }))
        : [];

    state.slides = [];
    const arr = Array.isArray(obj.slides) ? obj.slides : [];

    if (arr.length === 0) {
        addSlide();
    } else {
        arr.forEach(s => {
            const background = (s.background && typeof s.background === 'object' && !Array.isArray(s.background)) ? s.background : {};
            const foregroundLayers = Array.isArray(s.foregroundLayers) ? s.foregroundLayers : [];
            const firstForeground = foregroundLayers[0] || {};
            const audioLayers = Array.isArray(s.audioLayers) ? s.audioLayers : [];
            const firstAudio = audioLayers[0] || {};
            const fixed = typeof s.seconds === 'string' ? Number(s.seconds) : s.seconds;
            const duration = Number.isFinite(fixed) && fixed > 0 ? fixed : null;
            const normalizeEditorEffect = effect => effect
                ? (typeof effect === 'string' ? { name: effect } : { name: effect.name, json: { ...effect } })
                : null;

            const simpleTransition = typeof s.transition === 'string' ? s.transition : 'fade';

            state.slides.push({
                ...(typeof s.id === 'string' && s.id ? { id: s.id } : {}),
                ...(Array.isArray(s.textLinks) ? { textLinks: s.textLinks.map(item => ({
                    label: String(item?.label || '').slice(0, 500), link: savedLink(item?.link)
                })) } : {}),
                text: s.text || "",
                bgImage: background.src || null,
                fgImage: firstForeground.src || null,
                foregroundLayers: foregroundLayers.map((layer, index) => ({
                    ...(layer?.kind === 'text' ? MovementText.normalize(layer) : {}),
                    ...(layer?.link && savedLink(layer.link) ? { link: savedLink(layer.link) } : {}),
                    name: layer && layer.name ? layer.name : `Foreground ${index + 1}`,
                    src: layer?.kind === 'text' ? null : layer ? (layer.src || null) : null,
                    effect: layer?.kind === 'text' ? null : normalizeEditorEffect(layer ? layer.effect : null)
                })),
                audio: firstAudio.src || null,
                audioLayers: audioLayers.map((layer, index) => ({
                    name: layer && layer.name ? layer.name : (index === 0 ? 'Speech' : `Audio ${index + 1}`),
                    src: layer ? (layer.src || null) : null,
                    volume: Math.max(0, Math.min(1, Number(layer && layer.volume != null ? layer.volume : 1)))
                })),
                duration,
                afterSpeechSeconds: duration == null && Number.isFinite(s.afterSpeechSeconds) && s.afterSpeechSeconds >= 0
                    ? s.afterSpeechSeconds : null,
                bgEffect: normalizeEditorEffect(background.effect),
                fgEffect: normalizeEditorEffect(firstForeground.effect),
                transition: simpleTransition || "fade",
                transitionDraft: s.transitionDraft && typeof s.transitionDraft === 'object'
                    ? { ...createDefaultTransitionDraft(), ...s.transitionDraft }
                    : createDefaultTransitionDraft()
            });
        });
        activeSlideIndex = 0;
    }
    renderAll();
    clearUnsaved(true); // Only loading a project starts a new undo history.
}

function resetEditorStateForProjectLoad() {
    state = {
        title: '',
        description: '',
        openingImage: null,
        defaultDuration: 5,
        globalAudioLayers: [],
        slides: []
    };
    activeSlideIndex = 0;
    if (els.previewBg) els.previewBg.src = '';
    if (els.previewFg) els.previewFg.src = '';
    if (els.openImgPreview) els.openImgPreview.src = '';
}

function bindDesktopLibraryReturn() {
    const openBtn = document.getElementById('openProjectDashboardBtn');
    if (openBtn && DESKTOP_MODE) {
        openBtn.addEventListener('click', () => {
            if (DESKTOP_BRIDGE) DESKTOP_BRIDGE.closeCurrentWindow();
        });
    }
}

function applyDesktopEditorUi() {
    const saveModeNote = document.getElementById('editorSaveModeNote');
    const backButton = document.getElementById('openProjectDashboardBtn');
    if (backButton) backButton.textContent = 'Back to Library';
    if (els.exportBtn) {
        els.exportBtn.textContent = 'Export Portable ZIP';
        els.exportBtn.title = 'Export player.html, flow.json, and all project media.';
    }
    if (saveModeNote) {
        saveModeNote.textContent =
            'Save writes flow.json safely. Export creates a browser-playable ZIP that can also be re-imported.';
    }

    document.querySelectorAll('input[type="file"]').forEach(input => {
        input.disabled = true;
        input.title = 'Desktop imports use the protected native file picker.';
    });
    const mediaImportButton = document.getElementById('mediaLibImportBtn');
    if (mediaImportButton) mediaImportButton.style.display = 'inline-block';
    if (els.projectMediaBtn) els.projectMediaBtn.style.display = 'inline-block';

    window.addEventListener('beforeunload', event => {
        if (!unsavedChanges) return;
        event.preventDefault();
        event.returnValue = '';
    });
}

async function exportDesktopPortableProject() {
    if (
        !DESKTOP_BRIDGE
        || typeof DESKTOP_BRIDGE.exportPortableProject !== 'function'
    ) {
        alert('Portable slideshow export is unavailable.');
        return;
    }
    if (unsavedChanges) {
        alert('Save the slideshow before exporting the portable ZIP.');
        return;
    }
    els.exportBtn.disabled = true;
    const originalText = els.exportBtn.textContent;
    els.exportBtn.textContent = 'Preparing ZIP…';
    try {
        const result = await DESKTOP_BRIDGE.exportPortableProject(
            PROJECT_CONTEXT.workspaceId,
            PROJECT_CONTEXT.project
        );
        if (!result || result.cancelled) return;
        if (els.saveStatus) {
            els.saveStatus.textContent = `Exported ${result.filename}`;
            setTimeout(() => {
                if (els.saveStatus && els.saveStatus.textContent.includes(result.filename)) {
                    els.saveStatus.textContent = '';
                }
            }, 5000);
        }
    } catch (error) {
        console.error('Portable slideshow export failed:', error);
        alert(error && error.message ? error.message : 'Could not export the portable slideshow.');
    } finally {
        els.exportBtn.disabled = false;
        els.exportBtn.textContent = originalText;
    }
}

async function loadDesktopProject() {
    if (!DESKTOP_BRIDGE) {
        throw new Error('The desktop bridge is unavailable.');
    }
    if (!PROJECT_CONTEXT.workspaceId || !PROJECT_CONTEXT.project) {
        throw new Error('The editor did not receive a workspace and project.');
    }

    const [loaded, assetBase] = await Promise.all([
        DESKTOP_BRIDGE.loadProjectFlow(
            PROJECT_CONTEXT.workspaceId,
            PROJECT_CONTEXT.project
        ),
        DESKTOP_BRIDGE.getProjectAssetBase(
            PROJECT_CONTEXT.workspaceId,
            PROJECT_CONTEXT.project
        )
    ]);
    if (loaded.readOnly) {
        throw new Error('Copy this example into a local workspace before editing.');
    }

    activeProjectAssetBase = assetBase;
    activeProjectRevision = loaded.revision;
    activePublicationState = {
        isPublished: !!loaded.flow.isPublished,
        publishedAt: loaded.flow.publishedAt || null
    };
    resetEditorStateForProjectLoad();
    loadFromObject(loaded.flow);
    clearUnsaved();
    document.title = `${loaded.flow.title || PROJECT_CONTEXT.project} — Movement Editor`;
    if (els.saveStatus) {
        els.saveStatus.textContent = 'Loaded from the local project library';
        setTimeout(() => els.saveStatus.textContent = '', 4000);
    }
    const desktopParams = new URLSearchParams(window.location.search);
    if (desktopParams.get('smokePreview') === '1') {
        openPlaybackModal();
    } else if (desktopParams.get('smokeEffects') === '1') {
        openEffectsHub('bg');
    } else if (desktopParams.get('smokeMedia') === '1') {
        await openProjectMediaManager();
        DESKTOP_BRIDGE.reportReady({
            surface: 'editor',
            workspaceCount: 0,
            projectCount: 1,
            mediaWrite: typeof DESKTOP_BRIDGE.chooseProjectMedia === 'function',
            mediaManagement: typeof DESKTOP_BRIDGE.getProjectMediaOverview === 'function'
                && typeof DESKTOP_BRIDGE.removeUnusedProjectMedia === 'function',
            importExport: typeof DESKTOP_BRIDGE.exportPortableProject === 'function',
            mediaManagerRows: document.querySelectorAll('.media-usage-row').length
        });
    } else {
        DESKTOP_BRIDGE.reportReady({
            surface: 'editor',
            workspaceCount: 0,
            projectCount: 1,
            mediaWrite: typeof DESKTOP_BRIDGE.chooseProjectMedia === 'function',
            mediaManagement: typeof DESKTOP_BRIDGE.getProjectMediaOverview === 'function'
                && typeof DESKTOP_BRIDGE.removeUnusedProjectMedia === 'function',
            importExport: typeof DESKTOP_BRIDGE.exportPortableProject === 'function'
        });
    }
}


// --- Start ---
function boot() {
    init();

    if (DESKTOP_MODE) {
        applyDesktopEditorUi();
        loadDesktopProject().catch(err => {
            console.error('Failed to load desktop project', err);
            if (els.saveBtn) els.saveBtn.disabled = true;
            if (els.saveStatus) {
                els.saveStatus.textContent = err && err.message
                    ? err.message
                    : 'Could not load this desktop project.';
            }
        });
        return;
    }

    // Auto-load project if injected by PHP
    if (window.INITIAL_PROJECT_DATA && typeof window.INITIAL_PROJECT_DATA === 'object') {
        try {
            console.log("Auto-loading existing project...");
            loadFromObject(window.INITIAL_PROJECT_DATA);
        } catch (e) {
            console.error("Failed to parse INITIAL_PROJECT_DATA", e);
        }
    }
}

boot();


// --- Project-wide Media Manager ---
function bindProjectMediaManagerEvents() {
    if (els.projectMediaBtn) {
        els.projectMediaBtn.addEventListener('click', openProjectMediaManager);
    }
    const closeButton = document.getElementById('closeProjectMediaManagerBtn');
    const refreshButton = document.getElementById('refreshProjectMediaManagerBtn');
    const modal = document.getElementById('project-media-manager-modal');
    if (closeButton) closeButton.addEventListener('click', closeProjectMediaManager);
    if (refreshButton) refreshButton.addEventListener('click', () => refreshProjectMediaManager());
    if (modal) {
        modal.addEventListener('click', event => {
            if (event.target === modal) closeProjectMediaManager();
        });
    }
    document.querySelectorAll('[data-media-manager-import]').forEach(button => {
        button.addEventListener('click', async () => {
            const type = button.dataset.mediaManagerImport;
            button.disabled = true;
            try {
                const result = type === 'img' ? await window.importDesktopImageBatch() : await chooseDesktopProjectMedia(type, '', false);
                if (!result || result.cancelled) return;
                await refreshProjectMediaManager(result.message || (result.files ? `Imported ${result.files.length} images.` : `Imported ${result.filename}.`));
            } catch (error) {
                console.error('Project media import failed:', error);
                alert(error && error.message ? error.message : 'Could not import the selected media file.');
            } finally {
                button.disabled = false;
            }
        });
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && modal && modal.classList.contains('open')) {
            if (document.querySelector('.media-trash-image-dialog[open]')) return;
            closeProjectMediaManager();
        }
    });
}

let projectMediaScreen = 'media';

async function openProjectMediaManager() {
    projectMediaScreen = 'media';
    if (
        !DESKTOP_MODE
        || !DESKTOP_BRIDGE
        || typeof DESKTOP_BRIDGE.getProjectMediaOverview !== 'function'
    ) {
        alert('The project media manager is available in the desktop edition.');
        return;
    }
    const modal = document.getElementById('project-media-manager-modal');
    const title = document.getElementById('projectMediaManagerTitle');
    if (title) title.textContent = `${state.title || PROJECT_CONTEXT.project || 'Project'} · Media`;
    if (modal) modal.classList.add('open');
    await refreshProjectMediaManager();
}

function closeProjectMediaManager() {
    window.MediaTrashPreview?.stop(document.getElementById('projectMediaManagerContent'));
    const modal = document.getElementById('project-media-manager-modal');
    if (modal) modal.classList.remove('open');
}

async function refreshProjectMediaManager(message = '') {
    const content = document.getElementById('projectMediaManagerContent');
    const status = document.getElementById('projectMediaManagerStatus');
    if (!content || !status) return;
    window.MediaTrashPreview?.stop(content);
    content.replaceChildren(createMediaManagerEmpty('Scanning the saved project…'));
    status.className = 'media-manager-status';
    status.textContent = message;
    try {
        currentProjectMediaOverview = await DESKTOP_BRIDGE.getProjectMediaOverview(
            PROJECT_CONTEXT.workspaceId,
            PROJECT_CONTEXT.project
        );
        renderProjectMediaManager(currentProjectMediaOverview);
        const title = document.getElementById('projectMediaManagerTitle');
        if (title) title.textContent = `${state.title || PROJECT_CONTEXT.project || 'Project'} · ${projectMediaScreen === 'trash' ? 'Media Trash' : 'Media'}`;
        if (title?.nextElementSibling) title.nextElementSibling.textContent = projectMediaScreen === 'trash'
            ? 'Restore deleted files or empty this project’s Media Trash.'
            : 'See unused files and every saved media connection in slideshow order.';
        document.querySelectorAll('[data-media-manager-import]').forEach(button => { button.style.display = projectMediaScreen === 'trash' ? 'none' : ''; });
        const notes = [];
        if (message) notes.push(message);
        if (projectMediaScreen === 'trash') {
            notes.push('Files in Media Trash can be restored until you permanently delete them.');
        } else if (unsavedChanges) {
            notes.push('Usage is based on the last saved flow.json. Save the slideshow before removing media.');
            status.classList.add('warning');
        } else {
            notes.push('Unused-file removal is recoverable and is checked against the current saved revision.');
        }
        status.textContent = notes.join(' ');
    } catch (error) {
        console.error('Project media scan failed:', error);
        content.replaceChildren(createMediaManagerEmpty(
            error && error.message ? error.message : 'Could not scan project media.'
        ));
        status.textContent = '';
    }
}

function createMediaManagerEmpty(message) {
    const empty = document.createElement('div');
    empty.className = 'media-empty';
    empty.textContent = message;
    return empty;
}

function formatMediaSize(size) {
    const bytes = Number(size);
    if (!Number.isFinite(bytes) || bytes < 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function createMediaSummaryCard(value, label) {
    const card = document.createElement('div');
    card.className = 'media-summary-card';
    const count = document.createElement('strong');
    count.textContent = String(value);
    const caption = document.createElement('span');
    caption.textContent = label;
    card.append(count, caption);
    return card;
}

function createMediaFileCard(item, options = {}) {
    const card = document.createElement('article');
    card.className = `media-file-card${options.missing ? ' missing' : ''}`;

    const preview = document.createElement('div');
    preview.className = 'media-file-preview';
    if (options.missing) {
        preview.textContent = 'Missing';
    } else if (item.type === 'img') {
        const image = document.createElement('img');
        image.alt = '';
        image.loading = 'lazy';
        image.src = buildProjectAssetUrl(item.filename, 'img');
        image.addEventListener('error', () => {
            preview.replaceChildren();
            preview.textContent = 'No preview';
        }, { once: true });
        preview.appendChild(image);
    } else {
        const audio = document.createElement('audio');
        audio.controls = true;
        audio.preload = 'none';
        audio.src = buildProjectAssetUrl(item.filename, item.type);
        preview.appendChild(audio);
    }

    const text = document.createElement('div');
    text.style.minWidth = '0';
    const name = document.createElement('div');
    name.className = 'media-file-name';
    name.textContent = item.filename;
    name.title = item.filename;
    const detail = document.createElement('div');
    detail.className = 'media-file-detail';
    const roles = (item.references || []).map(reference => reference.role);
    detail.textContent = options.missing
        ? `Referenced but not found${roles.length ? ` · ${roles.join(', ')}` : ''}`
        : (roles.length ? roles.join(', ') : (formatMediaSize(item.size) || 'Unused'));
    text.append(name, detail);
    card.append(preview, text);

    if (options.removable) {
        const removeButton = document.createElement('button');
        removeButton.className = 'btn outline media-file-remove';
        removeButton.type = 'button';
        removeButton.textContent = 'Remove';
        removeButton.disabled = unsavedChanges;
        removeButton.title = unsavedChanges
            ? 'Save the slideshow before removing unused media.'
            : 'Move this unused file to recoverable project media trash.';
        removeButton.addEventListener('click', () => {
            removeUnusedProjectMedia(item, removeButton);
        });
        card.appendChild(removeButton);
    }
    return card;
}

function appendMediaItems(container, items, options = {}) {
    if (items.length === 0) {
        container.appendChild(createMediaManagerEmpty(options.emptyMessage || 'None'));
        return;
    }
    const list = document.createElement('div');
    list.className = 'media-file-list';
    items.forEach(item => list.appendChild(createMediaFileCard(item, options)));
    container.appendChild(list);
}

function createMediaFolderColumn(type, items, options = {}) {
    const labels = { img: 'Images', speech: 'Speech', audio: 'Audio' };
    const column = document.createElement('div');
    column.className = options.usage ? 'media-usage-column' : 'media-folder-column';
    const heading = document.createElement('h4');
    heading.textContent = labels[type];
    column.appendChild(heading);
    appendMediaItems(column, items, options);
    return column;
}

function createMediaManagerSection(title, note = '') {
    const section = document.createElement('section');
    section.className = 'media-manager-section';
    const header = document.createElement('div');
    header.className = 'media-manager-section-head';
    const heading = document.createElement('h3');
    heading.textContent = title;
    header.appendChild(heading);
    if (note) {
        const caption = document.createElement('span');
        caption.textContent = note;
        header.appendChild(caption);
    }
    section.appendChild(header);
    return section;
}

function mediaItemsForReference(overview, type, predicate) {
    const existing = (overview.media[type] || []).flatMap(item => {
        const references = item.references.filter(predicate);
        return references.length ? [{ ...item, references }] : [];
    });
    const missing = (overview.missing[type] || []).flatMap(item => {
        const references = item.references.filter(predicate);
        return references.length ? [{ ...item, references, missing: true }] : [];
    });
    return { existing, missing };
}

function appendUsageColumn(row, overview, type, predicate) {
    const { existing, missing } = mediaItemsForReference(overview, type, predicate);
    const column = document.createElement('div');
    column.className = 'media-usage-column';
    const labels = { img: 'Images', speech: 'Speech', audio: 'Audio' };
    const heading = document.createElement('h4');
    heading.textContent = labels[type];
    column.appendChild(heading);
    const combined = [
        ...existing.map(item => ({ item, missing: false })),
        ...missing.map(item => ({ item, missing: true }))
    ];
    if (combined.length === 0) {
        column.appendChild(createMediaManagerEmpty('No linked files'));
    } else {
        const list = document.createElement('div');
        list.className = 'media-file-list';
        combined.forEach(entry => {
            list.appendChild(createMediaFileCard(entry.item, { missing: entry.missing }));
        });
        column.appendChild(list);
    }
    row.appendChild(column);
}

function createMediaUsageRow(overview, title, predicate) {
    const row = document.createElement('article');
    row.className = 'media-usage-row';
    const heading = document.createElement('div');
    heading.className = 'media-usage-row-title';
    const titleElement = document.createElement('h4');
    titleElement.textContent = title;
    heading.appendChild(titleElement);
    row.appendChild(heading);
    ['img', 'speech', 'audio'].forEach(type => appendUsageColumn(row, overview, type, predicate));
    return row;
}

function renderProjectMediaManager(overview) {
    const content = document.getElementById('projectMediaManagerContent');
    if (!content) return;
    content.replaceChildren();
    const navigation = document.createElement('button');
    navigation.type = 'button';
    navigation.className = 'btn secondary';
    navigation.id = projectMediaScreen === 'trash' ? 'backToProjectMedia' : 'openMediaTrash';
    if (projectMediaScreen === 'trash') {
        navigation.textContent = 'Back to Media';
    } else {
        const count = (overview.trash || []).length;
        navigation.className = `media-trash-card${count ? ' has-files' : ''}`;
        navigation.dataset.trashCount = String(count);
        navigation.innerHTML = '<span class="media-trash-card__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg></span>'
            + '<span class="media-trash-card__body"><span class="media-trash-card__heading"><strong>Media Trash</strong><span class="media-trash-card__count"></span></span><span class="media-trash-card__description"></span></span>'
            + '<span class="media-trash-card__action">Open Trash <span aria-hidden="true">→</span></span>';
        navigation.querySelector('.media-trash-card__count').textContent = `${count} ${count === 1 ? 'file' : 'files'}`;
        navigation.querySelector('.media-trash-card__description').textContent = count
            ? 'Restore deleted files or empty the trash.'
            : 'Trash is empty. You can restore deleted files here.';
        navigation.title = navigation.querySelector('.media-trash-card__description').textContent;
    }
    navigation.addEventListener('click', () => {
        projectMediaScreen = projectMediaScreen === 'trash' ? 'media' : 'trash';
        void refreshProjectMediaManager().then(() => document.getElementById(projectMediaScreen === 'trash' ? 'backToProjectMedia' : 'openMediaTrash')?.focus());
    });
    const toolbar = document.createElement('div');
    toolbar.className = 'media-manager-actions';
    toolbar.style.marginBottom = '16px';
    if (projectMediaScreen === 'trash') {
        toolbar.appendChild(navigation);
        content.appendChild(toolbar);
    } else {
        content.appendChild(navigation);
    }
    if (projectMediaScreen === 'trash') {
        const empty = document.createElement('button');
        empty.type = 'button';
        empty.id = 'emptyMediaTrash';
        empty.className = 'btn secondary';
        empty.textContent = 'Empty Trash…';
        empty.disabled = overview.readOnly || !(overview.trash || []).length;
        empty.addEventListener('click', () => runMediaTrashAction(empty, async () => {
            const result = await DESKTOP_BRIDGE.emptyProjectMediaTrash(PROJECT_CONTEXT.workspaceId, PROJECT_CONTEXT.project, overview.trashToken);
            if (!result || result.cancelled) return '';
            return `Permanently deleted ${result.deleted} files. ${result.error || 'Media Trash is empty.'}`;
        }));
        toolbar.appendChild(empty);
        const trashSection = createMediaManagerSection(`Media Trash (${(overview.trash || []).length})`, 'Restore removed files. Existing files are never overwritten. Trash still uses disk space.');
        if (!(overview.trash || []).length) trashSection.appendChild(createMediaManagerEmpty('Media Trash is empty.'));
        (overview.trash || []).forEach(item => {
            const row = document.createElement('div');
            row.className = 'media-trash-row';
            row.dataset.trashType = item.type;
            const preview = document.createElement('div');
            preview.className = 'media-trash-preview';
            preview.dataset.mediaType = item.type;
            preview.dataset.filename = item.filename;
            preview.dataset.previewUrl = `movement-project://trash/${[PROJECT_CONTEXT.workspaceId, PROJECT_CONTEXT.project, item.trashId, item.type, item.filename].map(encodeURIComponent).join('/')}`;
            const label = document.createElement('span');
            label.style.overflowWrap = 'anywhere';
            label.textContent = `${item.type}/${item.filename} · ${item.trashId.split('--')[0]} `;
            const restore = document.createElement('button');
            restore.type = 'button';
            restore.className = 'btn outline';
            restore.style.cssText = 'width:auto;flex:0 0 auto;margin:0;';
            restore.textContent = 'Restore';
            restore.disabled = overview.readOnly;
            restore.addEventListener('click', () => runMediaTrashAction(restore, async () => {
                await DESKTOP_BRIDGE.restoreProjectMedia(PROJECT_CONTEXT.workspaceId, PROJECT_CONTEXT.project,
                    item.trashId, item.type, item.filename);
                return `Restored ${item.filename}.`;
            }));
            row.append(preview, label, restore);
            trashSection.appendChild(row);
        });
        content.appendChild(trashSection);
        window.MediaTrashPreview.initialize(content);
        return;

    }
    const mediaItems = Object.values(overview.media).flat();
    const missingItems = Object.values(overview.missing).flat();
    const unusedItems = mediaItems.filter(item => item.references.length === 0);
    const usedItems = mediaItems.filter(item => item.references.length > 0);

    const summary = document.createElement('div');
    summary.className = 'media-manager-summary';
    summary.append(
        createMediaSummaryCard(mediaItems.length, 'Files in project'),
        createMediaSummaryCard(usedItems.length, 'Files currently used'),
        createMediaSummaryCard(unusedItems.length, 'Unused files'),
        createMediaSummaryCard(missingItems.length, 'Missing references')
    );
    content.appendChild(summary);

    const unusedSection = createMediaManagerSection(
        'Unused Media',
        'Files not referenced by the saved slideshow'
    );
    const unusedColumns = document.createElement('div');
    unusedColumns.className = 'media-unused-columns';
    ['img', 'speech', 'audio'].forEach(type => {
        const items = overview.media[type].filter(item => item.references.length === 0);
        const column = createMediaFolderColumn(type, items, {
            removable: true,
            emptyMessage: 'No unused files'
        });
        const cleanupButton = document.createElement('button');
        cleanupButton.type = 'button';
        cleanupButton.className = 'btn secondary';
        cleanupButton.dataset.cleanupType = type;
        const cleanup = overview.cleanup[type];
        const label = { img: 'images', audio: 'audio files', speech: 'speech files' }[type];
        cleanupButton.textContent = `Delete all unused ${label} (${cleanup.files.length})…`;
        cleanupButton.disabled = overview.readOnly || unsavedChanges || cleanup.files.length === 0;
        cleanupButton.addEventListener('click', () => runMediaTrashAction(cleanupButton, async () => {
            if (unsavedChanges) throw new Error('Save the slideshow before removing unused media.');
            const result = await DESKTOP_BRIDGE.trashUnusedMedia(
                PROJECT_CONTEXT.workspaceId, PROJECT_CONTEXT.project, type, cleanup.token
            );
            if (!result || result.cancelled) return '';
            return `Moved ${result.moved} ${label} to Media Trash.${result.error ? ` Stopped: ${result.error} Remaining files were kept.` : ''}`;
        }));
        column.appendChild(cleanupButton);
        unusedColumns.appendChild(column);
    });
    unusedSection.appendChild(unusedColumns);
    content.appendChild(unusedSection);

    if (missingItems.length > 0) {
        const missingSection = createMediaManagerSection(
            'Missing Referenced Media',
            'These names occur in flow.json but the project file is absent'
        );
        const missingColumns = document.createElement('div');
        missingColumns.className = 'media-unused-columns';
        ['img', 'speech', 'audio'].forEach(type => {
            missingColumns.appendChild(createMediaFolderColumn(type, overview.missing[type], {
                missing: true,
                emptyMessage: 'No missing references'
            }));
        });
        missingSection.appendChild(missingColumns);
        content.appendChild(missingSection);
    }

    const usageSection = createMediaManagerSection(
        'Media By Slide',
        'Opening, global, and slide-linked files in presentation order'
    );
    const rows = document.createElement('div');
    rows.className = 'media-usage-rows';
    const hasOpening = ['img', 'speech', 'audio'].some(type => (
        [...overview.media[type], ...overview.missing[type]]
            .some(item => item.references.some(reference => reference.scope === 'opening'))
    ));
    if (hasOpening) {
        rows.appendChild(createMediaUsageRow(
            overview,
            'Opening Image',
            reference => reference.scope === 'opening'
        ));
    }
    const hasGlobal = ['img', 'speech', 'audio'].some(type => (
        [...overview.media[type], ...overview.missing[type]]
            .some(item => item.references.some(reference => reference.scope === 'global'))
    ));
    if (hasGlobal) {
        rows.appendChild(createMediaUsageRow(
            overview,
            'Global Audio',
            reference => reference.scope === 'global'
        ));
    }
    for (let slideNumber = 1; slideNumber <= overview.slideCount; slideNumber += 1) {
        rows.appendChild(createMediaUsageRow(
            overview,
            `Slide ${slideNumber}`,
            reference => reference.scope === 'slide' && reference.slideNumber === slideNumber
        ));
    }
    if (!hasOpening && !hasGlobal && overview.slideCount === 0) {
        rows.appendChild(createMediaManagerEmpty('No slideshow media references yet.'));
    }
    usageSection.appendChild(rows);
    content.appendChild(usageSection);
}

async function runMediaTrashAction(button, action) {
    window.MediaTrashPreview?.stop(document.getElementById('projectMediaManagerContent'));
    button.disabled = true;
    try {
        const message = await action();
        desktopMediaVersion = Date.now();
        await refreshProjectMediaManager(message);
        if (activeMediaLibFolder) await refreshDesktopMediaLibrary();
    } catch (error) {
        alert(error.message || 'Could not update Media Trash.');
        await refreshProjectMediaManager();
    }
}

async function removeUnusedProjectMedia(item, button) {
    if (
        !currentProjectMediaOverview
        || !DESKTOP_BRIDGE
        || typeof DESKTOP_BRIDGE.removeUnusedProjectMedia !== 'function'
    ) return;
    if (unsavedChanges) {
        alert('Save the slideshow before removing unused media.');
        return;
    }
    button.disabled = true;
    try {
        const result = await DESKTOP_BRIDGE.removeUnusedProjectMedia(
            PROJECT_CONTEXT.workspaceId,
            PROJECT_CONTEXT.project,
            item.type,
            item.filename,
            currentProjectMediaOverview.revision
        );
        if (!result || result.cancelled) {
            button.disabled = false;
            return;
        }
        desktopMediaVersion = Date.now();
        await refreshProjectMediaManager(`Moved ${result.filename} to recoverable project media trash.`);
        if (activeMediaLibFolder) await refreshDesktopMediaLibrary();
    } catch (error) {
        console.error('Unused media removal failed:', error);
        alert(error && error.message ? error.message : 'Could not remove the unused media file.');
        await refreshProjectMediaManager();
    }
}

// --- Media Library Server Selection ---
let activeMediaLibTarget = null;
let activeMediaLibType = null;
let activeMediaLibFolder = null;

function mediaFolderForTarget(type, inputId) {
    if (type === 'img') return 'img';
    const isAdditionalAudio = inputId.startsWith('globalAudioLayerName-')
        || (inputId.startsWith('audioLayerName-') && !inputId.endsWith('-0'));
    return isAdditionalAudio ? 'audio' : 'speech';
}

async function refreshDesktopMediaLibrary() {
    if (!DESKTOP_MODE || !activeMediaLibFolder) return;
    const files = await window.getMakerMediaList(activeMediaLibFolder);
    renderMediaLibGrid(files, activeMediaLibType);
}

window.openMediaLibrary = async function (type, inputId) {
    activeMediaLibType = type;
    activeMediaLibTarget = inputId;
    activeMediaLibFolder = mediaFolderForTarget(type, inputId);

    // Show Modal
    const modal = document.getElementById('media-library-modal');
    if (!modal) return;
    modal.style.display = 'block';

    const grid = document.getElementById('mediaLibGrid');
    const title = document.getElementById('mediaLibTitle');

    title.textContent = type === 'img' ? 'Select Existing Image' : 'Select Existing Audio';
    grid.innerHTML = '<div style="grid-column: 1 / -1; text-align: center; color: var(--text-muted); padding: 40px;">Scanning Server Library...</div>';

    if (DESKTOP_MODE) {
        try {
            await refreshDesktopMediaLibrary();
        } catch (err) {
            grid.textContent = err && err.message ? err.message : 'Could not scan project media.';
            console.error('Desktop media library error:', err);
        }
        return;
    }

    try {
        const formData = new FormData();
        formData.append('action', 'list_media');
        formData.append('csrf_token', getCsrfToken());
        const res = await fetch(MAKER_ENDPOINT, { method: 'POST', body: formData });
        const data = await res.json();

        if (data.status === 'success') {
            const files = type === 'img' ? data.media.img : (type === 'audio' ? data.media.audio : data.media.speech);
            renderMediaLibGrid(files, type);
        } else {
            grid.innerHTML = '<div style="color:var(--danger)">Failed to load library.</div>';
        }
    } catch (err) {
        grid.innerHTML = '<div style="color:var(--danger)">Network error while scanning server.</div>';
        console.error("Media Lib Error:", err);
    }
};

window.importMediaIntoActiveLibrary = async function () {
    if (!DESKTOP_MODE || !activeMediaLibFolder) return;
    const grid = document.getElementById('mediaLibGrid');
    const importButton = document.getElementById('mediaLibImportBtn');
    if (importButton) importButton.disabled = true;
    if (grid) {
        grid.innerHTML = '<div style="grid-column: 1 / -1; text-align: center; color: var(--text-muted); padding: 40px;">Importing media...</div>';
    }
    try {
        const result = activeMediaLibFolder === 'img' ? await window.importDesktopImageBatch() : await chooseDesktopProjectMedia(activeMediaLibFolder, '', false);
        await refreshDesktopMediaLibrary();
        if (result?.message) window.MovementImageImport.showStatus(grid, result.message);
        if (result && !result.cancelled && grid) {
            const importedItem = [...grid.querySelectorAll('[data-media-filename]')]
                .find(item => item.dataset.mediaFilename === result.filename);
            if (importedItem) importedItem.style.borderColor = 'var(--primary)';
        }
    } catch (error) {
        console.error('Desktop media import failed:', error);
        if (grid) grid.textContent = error && error.message ? error.message : 'Could not import media.';
    } finally {
        if (importButton) importButton.disabled = false;
    }
};

window.renderMediaLibGrid = function (files, type) {
    const grid = document.getElementById('mediaLibGrid');
    grid.innerHTML = '';

    if (!files || !files.length) {
        grid.innerHTML = '<div style="grid-column: 1 / -1; text-align: center; color: var(--text-muted); padding: 40px;">No files found in this folder.</div>';
        return;
    }

    files.forEach(filename => {
        const item = document.createElement('div');
        item.dataset.mediaFilename = filename;
        const itemH = type === 'img' ? '135px' : '60px';
        item.style.cssText = `height: ${itemH}; min-height: ${itemH}; ${`
            background: rgba(255,255,255,0.05); border: 1px solid var(--border-color);
            flex-shrink: 0; border-radius: var(--app-radius-sm); cursor: pointer;
            display: flex; flex-direction: column; overflow: hidden;
            transition: transform 0.1s, border-color 0.1s;
        ` }`;
        item.onmouseover = () => { item.style.transform = 'scale(1.03)'; item.style.borderColor = 'var(--primary)'; };
        item.onmouseout = () => { item.style.transform = 'scale(1)'; item.style.borderColor = 'var(--border-color)'; };
        item.onclick = () => selectMediaFromLib(filename);

        const previewBox = document.createElement('div');
        const boxH = type === 'img' ? '100px' : '30px';
        previewBox.style.cssText = `height: ${boxH}; min-height: ${boxH}; ${'flex-shrink: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; overflow: hidden;'}`;

        if (type === 'img') {
            const imgPath = buildProjectAssetUrl(filename, 'img') || IMG_BASE_URL + filename;
            previewBox.innerHTML = `<img src="${imgPath}" style="width: 100%; height: 100%; object-fit: cover;" loading="lazy" onerror="this.onerror=null; this.src=''; this.alt='Missing';">`;
        } else {
            previewBox.innerHTML = `<div style="font-size: 1.2rem; margin-top: -4px; color: var(--primary);">🎵</div>`;
        }

        const label = document.createElement('div');
        label.style.cssText = 'padding: 8px; font-size: 0.75rem; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: rgba(0,0,0,0.2);';
        label.textContent = filename;
        label.title = filename;

        item.appendChild(previewBox);
        item.appendChild(label);
        grid.appendChild(item);
    });
}

window.selectMediaFromLib = function (filename) {
    const modal = document.getElementById('media-library-modal');
    if (modal) modal.style.display = 'none';

    const targetInput = document.getElementById(activeMediaLibTarget);

    if (targetInput) {
        targetInput.value = filename; // Visual text update

        // Update the actual State Model!
        const slide = state.slides[activeSlideIndex];

        if (activeMediaLibTarget === 'openingImageName') {
            state.openingImage = filename;
            if (typeof markUnsaved === 'function') markUnsaved();
            if (typeof renderTimeline === 'function') renderTimeline();
            if (typeof window.renderOpeningImagePreview === 'function') window.renderOpeningImagePreview();
        } else if (activeMediaLibTarget === 'editBgName') {
            setBackgroundImage(slide, filename);
            if (typeof markUnsaved === 'function') markUnsaved();
            if (typeof renderTimeline === 'function') renderTimeline();
            if (typeof updatePreview === 'function') updatePreview();
        } else if (activeMediaLibTarget === 'editFgName') {
            slide.fgImage = filename;
            setForegroundLayerValue(0, { src: filename, name: 'Foreground 1' });
            if (typeof markUnsaved === 'function') markUnsaved();
            if (typeof renderTimeline === 'function') renderTimeline();
            if (typeof updatePreview === 'function') updatePreview();
        } else if (activeMediaLibTarget === 'editAudioName') {
            slide.audio = `speech/${filename}`;
            setAudioLayerValue(0, { src: `speech/${filename}`, name: 'Speech' });
            if (typeof markUnsaved === 'function') markUnsaved();
            if (typeof renderTimeline === 'function') renderTimeline();
        } else if (activeMediaLibTarget && activeMediaLibTarget.startsWith('audioLayerName-')) {
            const index = parseInt(activeMediaLibTarget.replace('audioLayerName-', ''), 10);
            if (Number.isFinite(index)) {
                setAudioLayerValue(index, { src: `${index === 0 ? 'speech' : 'audio'}/${filename}` });
                renderEditor();
            }
        } else if (activeMediaLibTarget && activeMediaLibTarget.startsWith('globalAudioLayerName-')) {
            const index = parseInt(activeMediaLibTarget.replace('globalAudioLayerName-', ''), 10);
            if (Number.isFinite(index)) {
                setGlobalAudioLayerValue(index, { src: `audio/${filename}` });
                renderGlobalAudioLayers();
            }
        } else if (activeMediaLibTarget && activeMediaLibTarget.startsWith('foregroundLayerName-')) {
            const index = parseInt(activeMediaLibTarget.replace('foregroundLayerName-', ''), 10);
            if (Number.isFinite(index)) {
                setForegroundLayerValue(index, { src: filename });
                renderEditor();
                updatePreview();
            }
        }
    }
}
