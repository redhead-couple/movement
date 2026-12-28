// Native text layers: shared plain-text normalization and layout, no effect engine.
(function (root) {
    'use strict';
    const number = (v, fallback, min, max) => v === null || v === '' || !Number.isFinite(Number(v)) ? fallback : Math.max(min, Math.min(max, Number(v)));
    const choice = (v, allowed, fallback) => allowed.includes(v) ? v : fallback;
    const color = (v, fallback) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
    const fonts = Object.freeze({
        sans: { label: 'Arial / Helvetica', css: 'Arial,Helvetica,sans-serif' },
        serif: { label: 'Georgia / Times', css: 'Georgia,"Times New Roman",Arial,serif' },
        mono: { label: 'Courier New / Courier', css: '"Courier New",Courier,monospace' },
        system: { label: 'System sans', css: 'system-ui,-apple-system,"Segoe UI",Arial,sans-serif' }
    });
    function normalize(layer = {}) {
        const layout = layer.layout || {}, style = layer.style || {}, timing = layer.timing || {};
        const result = {
            kind: 'text', name: String(layer.name || 'Text').slice(0, 200),
            text: typeof layer.text === 'string' ? layer.text.slice(0, 4000) : '',
            layout: { x: number(layout.x, 10, -100, 200), y: number(layout.y, 10, -100, 200), width: number(layout.width, 80, 1, 200) },
            style: { fontFamily: choice(style.fontFamily, Object.keys(fonts), 'sans'), fontWeight: choice(style.fontWeight, ['normal', 'bold'], 'normal'),
                italic: style.italic === true, underline: style.underline === true,
                fontSize: number(style.fontSize, 40, 8, 300), color: color(style.color, '#ffffff'),
                align: choice(style.align, ['start', 'center', 'end'], 'start'),
                direction: choice(style.direction, ['auto', 'ltr', 'rtl'], 'auto'),
                backgroundColor: color(style.backgroundColor, null) },
            timing: { startDelay: number(timing.startDelay, 0, 0, 86400),
                duration: timing.duration == null || timing.duration === '' ? null : number(timing.duration, null, 0, 86400),
                fadeIn: number(timing.fadeIn, 0, 0, 60), fadeOut: number(timing.fadeOut, 0, 0, 60) }
        };
        const runs = validateRuns(layer.runs, result.text, result.style);
        if (runs) result.runs = runs;
        return result;
    }
    // text is authoritative. Runs cover exactly the same UTF-16 string and contain
    // only these four validated inline properties. Invalid coverage falls back to plain text.
    const inlineKeys = ['fontSize', 'fontWeight', 'italic', 'underline'];
    function marks(value, fallback) {
        return { fontSize: number(value.fontSize, fallback.fontSize, 8, 300),
            fontWeight: choice(value.fontWeight, ['normal', 'bold'], fallback.fontWeight),
            italic: typeof value.italic === 'boolean' ? value.italic : fallback.italic,
            underline: typeof value.underline === 'boolean' ? value.underline : fallback.underline };
    }
    function same(a, b) { return inlineKeys.every(key => a[key] === b[key]); }
    function mergeRuns(runs) {
        const out = [];
        for (const run of runs) {
            if (!run.text) continue;
            const last = out[out.length - 1];
            if (last && same(last, run)) last.text += run.text;
            else out.push({ text: run.text, ...marks(run, run) });
        }
        return out;
    }
    function validateRuns(raw, text, style) {
        if (!Array.isArray(raw) || !raw.length || raw.length > 4000) return null;
        let length = 0; const runs = [];
        for (const run of raw) {
            if (!run || typeof run !== 'object' || typeof run.text !== 'string') return null;
            length += run.text.length; if (length > 4000) return null;
            runs.push({ text: run.text, ...marks(run, style) });
        }
        if (runs.map(run => run.text).join('') !== text) return null;
        return mergeRuns(runs);
    }
    function runsFor(layer) { return layer.runs || (layer.text ? [{ text: layer.text, ...marks(layer.style, layer.style) }] : []); }
    // A translated object contains words only. The same source runs supply
    // formatting in every language, including after editing the shared design.
    function textObjects(layers) {
        const objects = [], names = new Map();
        if (!Array.isArray(layers)) return objects;
        layers.forEach((raw, index) => {
            if (raw?.kind !== 'text') return;
            const layer = normalize(raw), name = layer.name;
            if (!layer.text.trim()) return;
            const ordinal = names.get(name) || 0;
            names.set(name, ordinal + 1);
            objects.push({ index, name, ordinal, source: runsFor(layer).map(run => run.text), layer });
        });
        return objects;
    }
    // Only compare source text this way. Keep the displayed text and speech inputs intact.
    function sourceKey(text) {
        return text.replace(/[\u05b0-\u05bd\u05bf\u05c1\u05c2\u05c7]/gu, '');
    }
    function sameSource(a, b) {
        return typeof a === 'string' && typeof b === 'string' && sourceKey(a) === sourceKey(b);
    }
    function sameParts(a, b) {
        return Array.isArray(b) && a.length === b.length && a.every((s, i) => sameSource(s, b[i]));
    }
    function validForeground(objects, entries) {
        if (entries == null) return true;
        if (!Array.isArray(entries)) return false;
        const matches = matchObjects(objects, entries);
        return matches.size === entries.length && [...matches].every(([obj, entry]) => validParts(obj.source, entry.parts));
    }
    function validParts(source, parts) {
        return Array.isArray(parts) && parts.length === source.length &&
            parts.every((s, i) => typeof s === 'string' && (source[i].trim() ? !!s.trim() : s === source[i])) &&
            parts.join('').length <= 4000;
    }
    function matchObjects(objects, saved, review = false) {
        const available = new Set(Array.isArray(saved) ? saved.filter(Boolean) : []);
        const matches = new Map();
        // Prefer exact matches before considering a reorder, rename or changed source.
        const identity = (o, e) => e.name === o.name && e.ordinal === o.ordinal;
        const exact = (o, e) => sameParts(o.source, e.source);
        function pair(test) {
            for (const obj of objects) {
                if (matches.has(obj)) continue;
                const entry = [...available].find(e => test(obj, e));
                if (entry) { matches.set(obj, entry); available.delete(entry); }
            }
        }
        pair((o, e) => identity(o, e) && exact(o, e));
        pair((o, e) => o.name === e.name && exact(o, e));
        pair((o, e) => exact(o, e) && objects.filter(x => exact(x, e)).length === 1);
        if (review) pair(identity);
        return matches;
    }
    function translatedLayer(layer, parts) {
        const runs = runsFor(layer);
        if (!validParts(runs.map(r => r.text), parts)) return layer;
        return { ...layer, text: parts.join(''),
            ...(layer.runs ? { runs: runs.map((run, i) => ({ ...run, text: parts[i] })) } : {}) };
    }
    function translatedLayers(layers, saved) {
        if (!Array.isArray(saved) || !saved.length) return layers;
        const objects = textObjects(layers), matches = matchObjects(objects, saved);
        const result = layers.slice();
        for (const [obj, entry] of matches) {
            result[obj.index] = translatedLayer(layers[obj.index], entry.parts);
        }
        return result;
    }
    function sliceRuns(layer, start, end) {
        let offset = 0; const out = [];
        for (const run of runsFor(layer)) {
            const text = run.text.slice(Math.max(0, start - offset), Math.max(0, end - offset));
            if (text) out.push({ ...run, text }); offset += run.text.length;
        }
        return out;
    }
    function styleAt(layer, offset) {
        let pos = 0; const runs = runsFor(layer);
        for (const run of runs) { pos += run.text.length; if (offset <= pos) return marks(run, layer.style); }
        return marks(runs[runs.length - 1] || layer.style, layer.style);
    }
    function rangeStyle(layer, start, end) {
        if (start === end) return styleAt(layer, start);
        const runs = sliceRuns(layer, start, end), result = {};
        for (const key of inlineKeys) result[key] = runs.every(run => run[key] === runs[0][key]) ? runs[0][key] : null;
        return result;
    }
    function formatRange(layer, start, end, patch) {
        if (start === end) return layer;
        layer.runs = mergeRuns([...sliceRuns(layer, 0, start), ...sliceRuns(layer, start, end).map(run => ({ ...run, ...marks({ ...run, ...patch }, layer.style) })), ...sliceRuns(layer, end, layer.text.length)]);
        return layer;
    }
    function replaceRange(layer, start, end, text, style) {
        const inserted = String(text).slice(0, Math.max(0, 4000 - layer.text.length + end - start));
        const runs = [...sliceRuns(layer, 0, start), { text: inserted, ...marks(style || styleAt(layer, start), layer.style) }, ...sliceRuns(layer, end, layer.text.length)];
        layer.text = layer.text.slice(0, start) + inserted + layer.text.slice(end);
        layer.runs = mergeRuns(runs); if (!layer.text) delete layer.runs;
        return start + inserted.length;
    }
    function scaleText(layer, requested) {
        const sizes = [layer.style.fontSize, ...runsFor(layer).map(run => run.fontSize)];
        const factor = Math.max(8 / Math.min(...sizes), Math.min(300 / Math.max(...sizes), requested));
        layer.style.fontSize *= factor;
        if (layer.runs) layer.runs.forEach(run => run.fontSize *= factor);
        return factor;
    }
    function renderContent(content, layer) {
        content.replaceChildren();
        if (!layer.runs) { content.textContent = layer.text; return; }
        for (const run of layer.runs) {
            const span = document.createElement('span'); span.textContent = run.text;
            Object.assign(span.style, { fontSize: run.fontSize / layer.style.fontSize + 'em', fontWeight: run.fontWeight,
                fontStyle: run.italic ? 'italic' : 'normal', textDecoration: run.underline ? 'underline' : 'none' });
            content.append(span);
        }
    }
    function fitStageSize(width, height, ratio = 16 / 9) {
        const aspect = number(ratio, 16 / 9, 0.01, 100);
        const w = Math.max(1, Math.min(Math.max(1, width), Math.max(1, height) * aspect));
        return { width: w, height: w / aspect };
    }
    function opacityAt(layer, seconds, slideDuration = null) {
        const t = layer.timing, elapsed = seconds - t.startDelay;
        const end = t.duration == null ? slideDuration : t.startDelay + t.duration;
        if (elapsed < 0 || (end != null && seconds >= end)) return 0;
        const fadeIn = t.fadeIn ? elapsed / t.fadeIn : 1;
        const fadeOut = t.fadeOut && end != null ? (end - seconds) / t.fadeOut : 1;
        return Math.max(0, Math.min(1, fadeIn, fadeOut));
    }
    function mount(parent, raw, options = {}) {
        let layer = normalize(raw); const box = document.createElement('div');
        box.className = 'movement-foreground-text';
        box.style.cssText = 'position:absolute;z-index:2;box-sizing:border-box;pointer-events:none;line-height:1.25;font-family:Arial,Helvetica,sans-serif;';
        Object.assign(box.style, { left: layer.layout.x + '%', top: layer.layout.y + '%', width: layer.layout.width + '%', color: layer.style.color,
            fontFamily: fonts[layer.style.fontFamily].css, fontWeight: layer.style.fontWeight, fontStyle: layer.style.italic ? 'italic' : 'normal',
            textDecoration: !layer.runs && layer.style.underline ? 'underline' : 'none', textAlign: layer.style.align, backgroundColor: layer.style.backgroundColor || 'transparent' });
        const content = document.createElement(options.link ? 'button' : 'div');
        content.className = 'movement-foreground-text-content';
        content.dir = layer.style.direction;
        renderContent(content, layer);
        box.dir = layer.style.direction;
        content.style.cssText = 'display:block;box-sizing:border-box;width:100%;margin:0;border:0;padding:0;background:transparent;color:inherit;font:inherit;text-align:inherit;white-space:pre-wrap;overflow-wrap:anywhere;unicode-bidi:plaintext;';
        content.style.unicodeBidi = layer.style.direction === 'auto' ? 'plaintext' : 'isolate';
        if (options.link) {
            content.type = 'button'; content.style.cursor = 'pointer'; content.style.pointerEvents = 'auto';
            content.style.textDecoration = 'underline'; content.disabled = true;
        }
        box.append(content); parent.append(box);
        const resize = () => { const scale = parent.clientWidth / 1000; box.style.fontSize = layer.style.fontSize * scale + 'px'; box.style.padding = (layer.style.backgroundColor ? 8 * scale : 0) + 'px'; };
        const observer = new ResizeObserver(resize); observer.observe(parent); resize();
        let visible = true;
        function paint(seconds, duration) {
            const opacity = options.preview ? 1 : opacityAt(layer, seconds, duration);
            box.style.opacity = String(opacity); box.style.visibility = opacity > 0 ? 'visible' : 'hidden';
            box.setAttribute('aria-hidden', String(opacity <= 0));
            if (visible !== (opacity > 0)) { visible = opacity > 0; options.onVisibility?.(); }
        }
        function update(next) {
            layer = normalize(next);
            Object.assign(box.style, { left: layer.layout.x + '%', top: layer.layout.y + '%', width: layer.layout.width + '%',
                color: layer.style.color, fontFamily: fonts[layer.style.fontFamily].css, fontWeight: layer.style.fontWeight,
                fontStyle: layer.style.italic ? 'italic' : 'normal', textDecoration: !layer.runs && layer.style.underline ? 'underline' : 'none',
                textAlign: layer.style.align, backgroundColor: layer.style.backgroundColor || 'transparent' });
            box.dir = content.dir = layer.style.direction;
            content.style.unicodeBidi = layer.style.direction === 'auto' ? 'plaintext' : 'isolate';
            renderContent(content, layer);
            resize();
        }
        paint(0, null);
        return { element: box, update, button: options.link ? content : null, paint, cleanup() { observer.disconnect(); box.remove(); } };
    }
    const api = { normalize, opacityAt, mount, fonts, fitStageSize, runsFor, rangeStyle, styleAt, formatRange, replaceRange, scaleText, renderContent,
        textObjects, sourceKey, sameSource, sameParts, validParts, validForeground, matchObjects, translatedLayer, translatedLayers };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.MovementText = api;
})(typeof window !== 'undefined' ? window : globalThis);
