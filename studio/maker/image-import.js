/* Shared image-only import review. No filesystem access and no animation settings. */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MovementImageImport = api;
})(typeof window === 'object' ? window : globalThis, function () {
    'use strict';
    const key = name => String(name).normalize('NFKC').toLowerCase();
    function naturalCompare(a, b) {
        const aa = String(a).match(/\d+|\D+/g) || [], bb = String(b).match(/\d+|\D+/g) || [];
        for (let i = 0; i < Math.min(aa.length, bb.length); i++) {
            let d;
            if (/^\d+$/.test(aa[i]) && /^\d+$/.test(bb[i])) {
                const x = BigInt(aa[i]), y = BigInt(bb[i]); d = x < y ? -1 : x > y ? 1 : 0;
            } else d = aa[i] < bb[i] ? -1 : aa[i] > bb[i] ? 1 : 0;
            if (d) return d;
        }
        return aa.length - bb.length || (a < b ? -1 : a > b ? 1 : 0);
    }
    function pattern(name) {
        // Exported frames can carry a delay after their index (frame_000_delay-0.03s.webp).
        // Keep that suffix exact so unrelated names/extensions are not grouped together.
        const m = String(name).match(/^(.*?)(\d+)((?:_delay-\d+(?:\.\d+)?s)?\.[^.]+)$/);
        return m ? { prefix: m[1], number: BigInt(m[2]), suffix: m[3] } : null;
    }
    function sameSequence(a, b) {
        const x = pattern(a), y = pattern(b);
        return !!(x && y && x.prefix === y.prefix && x.suffix === y.suffix);
    }
    function warnings(names) {
        const messages = [], groups = new Map(), seen = new Set();
        for (const name of names) {
            if (seen.has(key(name))) messages.push(`Repeated filename: ${name}`);
            seen.add(key(name));
            const p = pattern(name), group = p ? p.prefix + '\0' + p.suffix : '\0non-numbered';
            if (!groups.has(group)) groups.set(group, []);
            if (p) groups.get(group).push(p.number);
        }
        if (groups.size > 1) messages.push('Different naming groups are selected. Confirm that they belong in this animation.');
        for (const [group, numbers] of groups) {
            numbers.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
            const label = group.replace('\0', '…');
            for (let i = 1; i < numbers.length; i++) {
                if (numbers[i] === numbers[i - 1]) messages.push(`Duplicate frame number ${numbers[i]} in ${label} (including zero padding).`);
                else if (numbers[i] > numbers[i - 1] + 1n) messages.push(`Missing numbers ${numbers[i - 1] + 1n}–${numbers[i] - 1n} in ${label}. No frames will be invented.`);
            }
        }
        return [...new Set(messages)];
    }
    function reserveName(name, occupied) {
        const dot = name.lastIndexOf('.'), stem = name.slice(0, dot), ext = name.slice(dot);
        let result = name, n = 2;
        while (occupied.has(key(result))) result = `${stem.slice(0, 150)}-copy-${n++}${ext}`;
        occupied.add(key(result)); return result;
    }
    function decode(url) {
        return new Promise((resolve, reject) => {
            const img = new Image(); const timer = setTimeout(() => done(false), 15000);
            function done(ok) { clearTimeout(timer); img.onload = img.onerror = null; ok ? resolve() : reject(new Error('Image cannot be decoded.')); }
            img.onload = () => done(img.naturalWidth > 0 && img.naturalHeight > 0);
            img.onerror = () => done(false); img.src = url;
        });
    }
    function needsReview(items, { frames = false, existing = [] } = {}) {
        const valid = items.filter(i => !i.error);
        if (valid.some(i => i.collision || i.suggested)) return true;
        return frames && warnings(existing.concat(valid.map(i => i.name))).some(message => !message.startsWith('Missing numbers'));
    }
    function resultMessage(items, count, { frames = false, names = [] } = {}) {
        const messages = [`${frames ? 'Added' : 'Imported'} ${count} ${frames ? 'frames' : 'images'}.`];
        for (const item of items.filter(i => i.error && !i.suggested)) messages.push(`Skipped ${item.name}: ${item.error}`);
        if (frames) messages.push(...warnings(names));
        return messages.join('\n');
    }
    function showStatus(before, message) {
        if (!before) return;
        const doc = before.ownerDocument, id = before.id + '-import-status';
        let status = doc.getElementById(id);
        if (!status) { status = doc.createElement('p'); status.id = id; status.setAttribute('role', 'status'); before.before(status); }
        status.style.cssText = 'color:#cbd5e1;white-space:pre-line;overflow-wrap:anywhere;margin:8px 0;font-size:14px;';
        status.textContent = message;
    }
    async function review(items, { frames = false, existing = [] } = {}) {
        if (!items.length) return null;
        // Validate previews before acceptance, including project-library images.
        for (const item of items) if (!item.error) {
            try { await decode(item.url); } catch (error) { item.error = error.message; }
        }
        if (!needsReview(items, { frames, existing })) {
            return { items: items.filter(i => !i.error && !i.suggested).sort((a, b) => naturalCompare(a.name, b.name)), mode: 'append' };
        }
        return new Promise(resolve => {
            const dialog = document.createElement('dialog'); dialog.className = 'movement-image-review';
            dialog.style.cssText = 'color:#e2e8f0;background:#172033;border:1px solid #64748b;border-radius:12px;padding:22px;width:min(760px,90vw);max-height:85vh;overflow:auto;box-sizing:border-box;font:14px system-ui;';
            const make = (tag, text, parent = dialog) => { const e = document.createElement(tag); if (text) e.textContent = text; parent.appendChild(e); return e; };
            make('style', '.movement-image-review button:disabled{opacity:.45;cursor:default!important}.movement-image-review :focus-visible{outline:3px solid #fbbf24;outline-offset:3px}.movement-image-review label{justify-content:flex-start;gap:8px}.movement-image-review input[type=checkbox]{width:18px;height:18px;flex-shrink:0}.movement-image-review::backdrop{background:#000a}');
            dialog.addEventListener('keydown', e => { if (e.key === 'Escape') e.stopPropagation(); });
            const heading = make('h2', frames ? 'Review frame order' : 'Import images'); heading.id = 'image-review-heading'; dialog.setAttribute('aria-labelledby', heading.id);
            make('p', 'Only checked images will be used. Name conflicts keep both files using the new names shown below. Existing files will not be replaced.');
            const mode = make('select'); mode.setAttribute('aria-label', 'Existing frames');
            for (const [value, label] of [['append', 'Append to existing frames'], ['replace', 'Replace frame list']]) { const o = make('option', label, mode); o.value = value; o.style.cssText = 'background:#172033;color:#e2e8f0;'; }
            mode.style.cssText = 'background:#172033;color:#e2e8f0;padding:8px;'; mode.hidden = !frames || !existing.length;
            const sorted = [...items].sort((a, b) => naturalCompare(a.name, b.name));
            const choices = new Map();
            if (items.some(i => i.suggested)) {
                const label = make('label'); const all = make('input', '', label); all.type = 'checkbox';
                make('span', ' Include matching images already in this project (review their contents)', label);
                all.onchange = () => { for (const i of sorted.filter(i => i.suggested && !i.error)) choices.get(i).checked = all.checked; update(); };
            }
            const list = make('div'); list.style.cssText = 'display:grid;gap:8px;margin:16px 0;';
            for (const item of sorted) {
                const row = make('label', '', list); row.style.cssText = 'display:flex;gap:10px;align-items:center;padding:8px;border:1px solid #475569;border-radius:6px;overflow-wrap:anywhere;';
                const check = make('input', '', row); check.type = 'checkbox'; check.checked = !item.error && !item.suggested; check.disabled = !!item.error; choices.set(item, check);
                if (!item.error) { const img = make('img', '', row); img.src = item.url; img.alt = ''; img.style.cssText = 'width:64px;height:48px;object-fit:contain;background:#0b1020;'; }
                const info = make('span', item.name, row);
                if (item.collision) make('div', `Name exists. Keep both as: ${item.filename}`, info);
                else if (item.filename && item.filename !== item.name) make('div', `Project filename: ${item.filename}`, info);
                if (item.suggested) make('div', 'Suggested project image — not selected automatically', info);
                if (item.error) make('div', `Excluded: ${item.error}`, info);
                check.onchange = update;
            }
            const order = make('ol'); order.setAttribute('aria-label', 'Final frame order'); order.hidden = !frames;
            const warning = make('div'); warning.style.cssText = 'color:#fbbf24;white-space:pre-line;margin:12px 0;'; warning.setAttribute('role', 'status');
            const controls = make('div'); controls.style.cssText = 'display:flex;gap:12px;margin-top:18px;position:sticky;bottom:-22px;background:#172033;padding:12px 0;';
            const cancel = make('button', 'Cancel', controls), accept = make('button', frames ? 'Use this frame order' : 'Import checked images', controls);
            for (const b of [cancel, accept]) { b.type = 'button'; b.style.cssText = 'background:#243957;color:white;border:1px solid #94a3b8;border-radius:6px;padding:10px;cursor:pointer;'; }
            let selected = [];
            function update() {
                selected = sorted.filter(i => choices.get(i).checked && !i.error);
                const final = (mode.value === 'append' ? existing : []).concat(selected.map(i => i.filename));
                order.replaceChildren(); if (frames) for (const n of final) make('li', n, order);
                const messages = frames ? warnings(selected.map(i => i.name)) : [];
                if (frames && mode.value === 'append' && existing.length) messages.push(...warnings(final));
                if (items.some(i => i.error)) messages.push('Invalid images are excluded. Review the errors above.');
                if (!selected.length) messages.push('Select at least one image, or choose Cancel.');
                warning.textContent = [...new Set(messages)].join('\n');
                accept.disabled = !selected.length;
            }
            mode.onchange = update;
            const previous = document.activeElement;
            function finish(value) { dialog.close(); dialog.remove(); previous?.focus(); resolve(value); }
            cancel.onclick = () => finish(null); dialog.addEventListener('cancel', e => { e.preventDefault(); finish(null); });
            accept.onclick = () => { if (!accept.disabled) finish({ items: selected, mode: mode.value }); };
            document.body.appendChild(dialog); update(); dialog.showModal(); cancel.focus();
        });
    }
    async function prepareWeb(files, projectNames) {
        if (files.length > 100 || files.reduce((n, f) => n + f.size, 0) > 256 * 1024 * 1024) throw Error('Choose at most 100 images and 256 MB per import.');
        const occupied = new Set(projectNames.map(key)), items = [];
        const mime = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };
        for (const [id, file] of files.entries()) {
            const ext = mime[file.type];
            const base = (file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_\-]/g, '_') || 'image').slice(0, 150);
            const name = `${base}.${ext || 'invalid'}`, filename = reserveName(name, occupied);
            items.push({ id, name: file.name, filename, file, collision: filename !== name, url: URL.createObjectURL(file), error: !ext ? 'Unsupported web image type. Use PNG, JPEG, GIF or WebP.' : /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base) ? 'Reserved filename. Rename this image before importing.' : file.size > 50 * 1024 * 1024 ? 'Image exceeds the 50 MB web limit.' : '' });
        }
        return { items, cancel() { for (const i of items) URL.revokeObjectURL(i.url); } };
    }
    async function commitWeb(items, endpoint, token) {
        const data = new FormData(); data.append('action', 'import_images'); data.append('csrf_token', token);
        for (const item of items) { data.append('images[]', item.file); data.append('names[]', item.filename); }
        const response = await fetch(endpoint, { method: 'POST', body: data }); const result = await response.json();
        if (!response.ok || result.status !== 'success') throw Error(result.message || 'Image import failed. No frame list was changed.');
        return result;
    }
    return { key, naturalCompare, pattern, sameSequence, warnings, reserveName, needsReview, resultMessage, showStatus, review, decode, prepareWeb, commitWeb };
});
