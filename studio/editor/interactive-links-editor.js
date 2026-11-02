// Optional schema-v2 fields. No project is migrated just by opening it.
function externalLinkUrl(value) {
    if (typeof value !== 'string' || /[\u0000-\u0020\u007f]/.test(value.trim())) return null;
    try {
        const url = new URL(value.trim());
        return ['http:', 'https:'].includes(url.protocol) && url.hostname && !url.username && !url.password
            ? url.href : null;
    } catch { return null; }
}

function savedLink(link) {
    if (!link || typeof link !== 'object') return null;
    if (link.type === 'slide' && typeof link.slideId === 'string' && link.slideId.trim()) {
        return { type: 'slide', slideId: link.slideId };
    }
    const url = link.type === 'url' ? externalLinkUrl(link.url) : null;
    return url ? { type: 'url', url } : null;
}

function newSlideLinkId() {
    if (typeof crypto.randomUUID === 'function') return 'slide-' + crypto.randomUUID();
    // Custom HTTP development hosts lack randomUUID; getRandomValues remains available.
    // Keep the same UUIDv4 format and cryptographic randomness without changing saved IDs.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return 'slide-' + [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function ensureSlideLinkIds() {
    state.slides.forEach(slide => { if (!slide.id) slide.id = newSlideLinkId(); });
}

function imageLinkSupportMessage(layer, followingLayers = []) {
    const supported = item => {
        const effect = item.effect?.json || item.effect;
        return !effect || (effect.engine === 'transform' && !(Number(effect.config?.blur) > 0));
    };
    if (!supported(layer)) return 'Image links support plain images and Transform with Blur = 0. This effect is not clickable; its settings are preserved.';
    if (followingLayers.some(item => !supported(item))) return 'An unsupported effect above this image prevents safe hit testing. This image link will be disabled.';
    return '';
}

function linkWarning(link) {
    if (!link) return '';
    if (link.type === 'url') return externalLinkUrl(link.url) ? '' : 'Enter a valid HTTP or HTTPS address. Invalid addresses are not active or saved.';
    if (link.type === 'slide') {
        const matches = state.slides.filter(slide => slide.id && slide.id === link.slideId);
        return matches.length === 1 ? '' : 'Target slide is missing or ambiguous. Choose another slide.';
    }
    return 'Unsupported link type.';
}

function linkControl(labelText, control) {
    const label = document.createElement('label');
    label.style.cssText = 'display:grid;gap:4px;margin:0;min-width:0';
    label.append(document.createTextNode(labelText), control);
    return label;
}

let linkSettingsSequence = 0;

function renderLinkFields(container, getLink, setLink, extraWarning = '', initiallyExpanded = false) {
    const panel = document.createElement('div');
    panel.className = 'interactive-link-settings';
    panel.style.cssText = 'display:grid;gap:8px;min-width:0;border-top:1px solid var(--border-color);padding-top:8px';
    let expanded = initiallyExpanded;
    const header = document.createElement('div'); header.className = 'interactive-link-header';
    const summary = document.createElement('span'); summary.className = 'interactive-link-summary';
    const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'btn outline';
    const fields = document.createElement('div'); fields.className = 'interactive-link-fields';
    fields.id = `link-settings-${++linkSettingsSequence}`;
    toggle.setAttribute('aria-controls', fields.id);
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn outline'; remove.textContent = 'Remove';
    remove.setAttribute('aria-label', 'Remove link');
    const type = document.createElement('select');
    type.setAttribute('aria-label', 'Link destination');
    for (const [value, text] of [['', 'No link'], ['slide', 'Slide in this presentation'], ['url', 'Website (HTTP/HTTPS)']]) {
        const option = document.createElement('option'); option.value = value; option.textContent = text; type.append(option);
    }
    type.value = getLink()?.type || '';
    const detail = document.createElement('div'), warning = document.createElement('div');
    warning.setAttribute('role', 'status'); warning.style.cssText = 'color:var(--danger,#ef4444);font-size:.85rem';
    function updateSummary() {
        const link = getLink();
        const targetIndex = link?.type === 'slide' ? state.slides.findIndex(slide => slide.id && slide.id === link.slideId) : -1;
        summary.textContent = !link ? '' : link.type === 'slide'
            ? `Link: ${linkWarning(link) ? 'Missing or invalid slide' : `Slide ${targetIndex + 1}`}`
            : link.type === 'url' ? `Link: ${link.url || 'Website address required'}` : 'Link: Unsupported destination';
        summary.title = summary.textContent;
        summary.hidden = !link;
        remove.hidden = !link;
        toggle.textContent = expanded ? 'Done' : link ? 'Edit' : 'Add link';
        toggle.setAttribute('aria-expanded', String(expanded));
        fields.hidden = !expanded;
        warning.textContent = [linkWarning(link), link ? extraWarning : ''].filter(Boolean).join(' ');
        warning.hidden = !warning.textContent;
    }
    function draw() {
        detail.replaceChildren();
        const link = getLink();
        if (link?.type === 'slide') {
            const target = document.createElement('select');
            const empty = document.createElement('option'); empty.value = ''; empty.textContent = 'Choose a slide'; target.append(empty);
            state.slides.forEach((slide, index) => {
                const option = document.createElement('option'); option.value = slide.id || '';
                const text = String(slide.text || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 70);
                option.textContent = `${index + 1} — ${text || 'Untitled slide'}`;
                option.disabled = !slide.id || state.slides.filter(s => s.id === slide.id).length !== 1;
                target.append(option);
            });
            target.value = link.slideId || '';
            target.addEventListener('change', () => { setLink({ type: 'slide', slideId: target.value }); updateSummary(); });
            detail.append(linkControl('Target slide', target));
        } else if (link?.type === 'url') {
            const input = document.createElement('input'); input.type = 'url'; input.placeholder = 'https://example.com'; input.value = link.url || '';
            input.addEventListener('input', () => { setLink({ type: 'url', url: input.value }); updateSummary(); });
            detail.append(linkControl('Website address', input));
        }
        updateSummary();
    }
    type.addEventListener('change', () => {
        if (type.value === 'slide') ensureSlideLinkIds();
        setLink(type.value === 'slide' ? { type: 'slide', slideId: '' } : type.value === 'url' ? { type: 'url', url: '' } : null);
        draw();
    });
    toggle.addEventListener('click', () => {
        expanded = !expanded; updateSummary();
        if (expanded) type.focus();
    });
    remove.addEventListener('click', () => { setLink(null); type.value = ''; expanded = false; draw(); toggle.focus(); });
    header.append(summary, toggle, remove);
    fields.append(linkControl('Link', type), detail);
    panel.append(header, fields, warning); container.append(panel); draw();
}

function renderTextLinksEditor(expandedIndex = -1) {
    const list = document.getElementById('textLinksList');
    if (!list) return;
    const slide = state.slides[activeSlideIndex]; list.replaceChildren();
    const section = document.getElementById('legacyTextLinksSection');
    const details = document.getElementById('legacyTextLinksDetails');
    const hasLinks = !!slide.textLinks?.length;
    if (section.dataset.slideIndex !== String(activeSlideIndex) || !hasLinks) details.open = false;
    section.dataset.slideIndex = String(activeSlideIndex);
    section.hidden = !hasLinks; section.style.display = hasLinks ? '' : 'none';
    document.getElementById('legacyTextLinksSummary').textContent = `Existing text links (${slide.textLinks?.length || 0})`;
    (slide.textLinks || []).forEach((item, index) => {
        const row = document.createElement('div'); row.style.cssText = 'display:grid;gap:8px;padding:10px;border:1px solid var(--border-color);min-width:0';
        const label = document.createElement('input'); label.type = 'text'; label.value = item.label || ''; label.maxLength = 500;
        label.addEventListener('input', () => { item.label = label.value; markUnsaved(); });
        row.append(linkControl('Link text', label));
        renderLinkFields(row, () => item.link, link => { item.link = link; markUnsaved(); }, '', index === expandedIndex);
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn outline'; remove.textContent = 'Delete text item';
        remove.addEventListener('click', () => { slide.textLinks.splice(index, 1); markUnsaved(); renderTextLinksEditor(); });
        row.append(remove); list.append(row);
    });
    // Surface broken links anywhere in the presentation, including after deleting a target.
    const warnings = [];
    state.slides.forEach((s, i) => {
        const links = [...(s.textLinks || []).map(item => item.link), ...(s.foregroundLayers || []).map(layer => layer.link)];
        if (links.some(link => linkWarning(link))) warnings.push(String(i + 1));
    });
    const warning = document.getElementById('presentationLinkWarnings');
    warning.textContent = warnings.length ? `Check links on slides: ${warnings.join(', ')}.` : '';
    warning.hidden = !warnings.length; warning.style.display = warnings.length ? '' : 'none';
}


function renderForegroundTextFields(row, index) {
    const layer = getForegroundLayer(state.slides[activeSlideIndex], index);
    const summary = document.createElement('div');
    summary.className = 'foreground-text-summary';
    summary.textContent = layer.text || 'Empty text'; summary.title = layer.text || 'Empty text';
    summary.dir = layer.style?.direction || 'auto';
    summary.style.cssText = 'white-space:nowrap;text-overflow:ellipsis;overflow:hidden;min-width:0;opacity:.85';
    row.style.minWidth = '0'; row.append(summary);
}

function renderForegroundTextButton(row, index) {
    if (!row) return;
    row.querySelector('[data-fg-text]')?.remove();
    const layer = getForegroundLayer(state.slides[activeSlideIndex], index);
    if (layer.kind !== 'text' && (layer.src || layer.effect)) return;
    const header = row.querySelector('.interactive-link-header'); if (!header) return;
    header.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0';
    const button = document.createElement('button'); button.type = 'button';
    button.className = 'btn outline'; button.textContent = layer.kind === 'text' ? 'Edit Text' : 'Text'; button.dataset.fgText = String(index);
    button.title = layer.kind === 'text' ? 'Edit this text layer' : 'Use this empty layer for text';
    button.addEventListener('click', () => openForegroundTextEditor(index));
    header.querySelector('button').after(button);
}
