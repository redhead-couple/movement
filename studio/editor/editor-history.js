// History owns copies of the editable model only. Project revisions, media
// libraries, playback, and dialog drafts have independent lifetimes.
function createEditorHistory() {
    const undo = document.getElementById('undoBtn');
    const redo = document.getElementById('redoBtn');
    const past = [], future = [];
    let current, saved, selected, input, group;

    // Reuse unchanged branches between history entries. File objects are
    // immutable and must remain Files for previews and subsequent uploads.
    function snapshot(value, previous) {
        if (value === previous || !value || typeof value !== 'object' || value instanceof Blob) return value;
        const array = Array.isArray(value);
        const comparable = previous && typeof previous === 'object'
            && !(previous instanceof Blob) && Array.isArray(previous) === array;
        const keys = Object.keys(value);
        if (!comparable || keys.length !== Object.keys(previous).length || !keys.every(key => Object.hasOwn(previous, key))) {
            if (array) return value.map((item, index) => snapshot(item, previous?.[index]));
            return Object.fromEntries(keys.map(key => [key, snapshot(value[key], previous?.[key])]));
        }
        let result = previous;
        for (const key of keys) {
            const next = snapshot(value[key], previous[key]);
            if (next === previous[key]) continue;
            if (result === previous) result = array ? previous.slice() : { ...previous };
            result[key] = next;
        }
        return result;
    }

    function refresh() {
        undo.disabled = !past.length;
        redo.disabled = !future.length;
    }

    function reset() {
        past.length = future.length = 0;
        group = input = null;
        current = snapshot(state);
        saved = unsavedChanges ? null : current;
        selected = activeSlideIndex;
        refresh();
    }

    function record() {
        const merge = input && input === group && past.length;
        const last = past.at(-1);
        const before = merge ? last.before : current;
        const after = snapshot(state, before);
        if (merge && after === before) past.pop();
        else if (merge) last.after = after;
        else if (after !== current) {
            past.push({ before, after, from: selected, to: activeSlideIndex });
            if (past.length > 50) past.shift();
        } else return current !== saved;
        group = past.length && after !== before ? input : null;
        future.length = 0;
        current = after;
        selected = activeSlideIndex;
        refresh();
        return current !== saved;
    }

    function blocked() {
        return document.querySelector('dialog[open]')
            || [...document.querySelectorAll('[id$="-modal"]')].some(el => el.getClientRects().length);
    }

    function travel(forward) {
        const source = forward ? future : past;
        if (!source.length || blocked()) return;
        const entry = source.pop();
        (forward ? past : future).push(entry);
        group = input = null;
        stopCurrentAudioPreview();
        current = forward ? entry.after : entry.before;
        state = snapshot(current);
        activeSlideIndex = selected = forward ? entry.to : entry.from;
        changeVersion++;
        if (current === saved) clearUnsaved();
        else showUnsaved();
        els.saveStatus.textContent = '';
        renderAll();
        els.timeline.children[selected]?.scrollIntoView({ block: 'nearest' });
        refresh();
    }

    // One uninterrupted edit of a field or drag of a slider is one action.
    document.addEventListener('input', event => {
        input = event.target.matches('textarea, input:is([type=text],[type=url],[type=range],[type=number])')
            ? event.target : null;
    }, true);
    document.addEventListener('input', () => { input = null; });
    for (const name of ['change', 'focusout', 'pointerdown']) {
        document.addEventListener(name, () => { group = input = null; }, true);
    }
    undo.addEventListener('click', () => travel(false));
    redo.addEventListener('click', () => travel(true));
    document.addEventListener('keydown', event => {
        if (event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && (key !== 'y' || event.shiftKey)) return;
        // Preserve native text undo and each open editor's private history.
        if (event.target.isContentEditable || event.target.matches?.('textarea, input:not([type=range],[type=checkbox],[type=button])')
            || blocked()) return;
        event.preventDefault();
        travel(key === 'y' || event.shiftKey);
    });
    reset();
    return {
        reset, record,
        select(index) { selected = index; group = null; },
        checkpoint() { group = null; return current; },
        acknowledge(version) { saved = version; return current === saved; }
    };
}
