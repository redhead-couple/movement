// Transactional visual editing of native text layers. No project mutation until Apply.
(function () {
    'use strict';
    let active = null;
    const copy = value => structuredClone(value);
    const normalized = layer => ({ ...MovementText.normalize(layer), ...(layer.link ? { link: copy(layer.link) } : {}) });
    const cloneLayers = layers => layers.map(layer => layer.kind === 'text' ? normalized(layer) : layer);
    const signature = layers => JSON.stringify(layers);
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    function element(tag, className, text) {
        const node = document.createElement(tag); if (className) node.className = className;
        if (text !== undefined) node.textContent = text; return node;
    }
    function button(text, action, parent, id) {
        const node = element('button', 'btn outline', text); node.type = 'button';
        if (id) node.id = id; node.addEventListener('click', action); parent.append(node); return node;
    }
    window.openForegroundTextEditor = function (index = -1) {
        if (active) { active.dialog.focus(); return; }
        const slide = state.slides[activeSlideIndex]; if (!slide) return;
        const original = normalizeForegroundLayersForSlide(slide);
        if (!Number.isInteger(index) || index < 0 || !original[index]) return;
        if (original[index].kind !== 'text' && (original[index].src || original[index].effect)) return;
        const baseline = signature(original);
        let layers = cloneLayers(original), selected = index >= 0 && layers[index]?.kind === 'text' ? index : -1;
        let insertionTarget = index >= 0 && original[index] && original[index].kind !== 'text'
            ? { index } : null;
        let armed = selected < 0, ratio = 16 / 9, closed = false, typing = null, gesture = null, lastClick = null;
        let textRange = { start: 0, end: 0 }, insertionStyle = null, composing = false;
        let undo = [], redo = [], views = new Map(), cleanups = [], contextNodes = [], groupBefore = null;
        const linkIds = new Map(state.slides.map(item => [item, item.id || newSlideLinkId()]));
        const returnFocus = document.activeElement;
        const dialog = element('dialog', 'vte-dialog'); dialog.id = 'foregroundTextEditor';
        dialog.setAttribute('aria-label', 'Visual text editor');
        const shell = element('div', 'vte-shell'), header = element('header', 'vte-header');
        header.append(element('h2', '', 'Text composition'));
        const undoButton = button('Undo', () => travel(false), header, 'vteUndo');
        const redoButton = button('Redo', () => travel(true), header, 'vteRedo');
        button('Close', requestClose, header, 'vteClose');
        const body = element('div', 'vte-body'), work = element('div', 'vte-workspace');
        const hint = element('p', 'vte-hint'), area = element('div', 'vte-stage-area');
        const stage = element('div', 'vte-stage'); stage.id = 'vteStage'; stage.tabIndex = 0;
        stage.setAttribute('aria-label', 'Composition stage. Click to place text; arrows move the selection.');
        area.append(stage);
        work.append(hint, area, element('p', 'vte-hint', 'Double-click to type · Corners scale text · Sides wrap · Shift + arrows: 10 px'));
        const panel = element('aside', 'vte-panel'); panel.id = 'vtePanel'; panel.setAttribute('aria-label', 'Text settings');
        body.append(work, panel);
        const footer = element('footer', 'vte-footer'), status = element('p', 'vte-status', 'Apply updates this slide. Save the project afterward.');
        footer.append(status);
        button('Cancel', () => close(false), footer, 'vteCancel');
        button('Apply to slide', apply, footer, 'vteApply');
        const discard = element('div', 'vte-discard'); discard.hidden = true;
        discard.append(element('span', '', 'Keep your changes?'));
        button('Apply changes', apply, discard);
        button('Discard changes', () => close(false), discard);
        button('Keep editing', () => { discard.hidden = true; stage.focus(); }, discard);
        footer.append(discard); shell.append(header, body, footer); dialog.append(shell); document.body.append(dialog);
        active = { dialog }; dialog.showModal();
        function snapshot() { return { layers: cloneLayers(layers), selected, insertionTarget: insertionTarget && { ...insertionTarget }, editing: !!typing, textRange: { ...textRange }, insertionStyle: insertionStyle && { ...insertionStyle } }; }
        function record(before) {
            if (signature(before.layers) === signature(layers) && JSON.stringify(before.insertionStyle) === JSON.stringify(insertionStyle)) return;
            undo.push(before); if (undo.length > 80) undo.shift(); redo = []; historyButtons();
        }
        function historyButtons() { undoButton.disabled = !undo.length; redoButton.disabled = !redo.length; }
        function beginGroup() { if (!groupBefore) groupBefore = snapshot(); }
        function endGroup() { if (groupBefore) { record(groupBefore); groupBefore = null; } }
        function travel(forward) {
            const current = snapshot(); finishTyping(); endGroup(); const from = forward ? redo : undo, to = forward ? undo : redo;
            if (!from.length) return; to.push(current); const previous = from.pop();
            layers = cloneLayers(previous.layers); selected = previous.selected; insertionTarget = previous.insertionTarget; armed = !!insertionTarget;
            drawTexts(); drawPanel(); showHint(); historyButtons(); stage.focus();
            if (previous.editing && selected >= 0) { startTyping(); textRange = previous.textRange; insertionStyle = previous.insertionStyle; restoreRange(); refreshInlineControls(); }
        }
        function showHint() {
            stage.classList.toggle('vte-armed', armed);
            hint.textContent = armed ? 'Click the stage to place your text, then type. Press Enter to place it in the center.'
                : 'Select a text layer on the stage or in the panel. Image and text layers stay separate.';
        }
        function fit() {
            if (closed) return;
            const style = getComputedStyle(area);
            const width = area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            const height = area.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
            const size = MovementText.fitStageSize(width, height, ratio);
            stage.style.width = size.width + 'px'; stage.style.height = size.height + 'px';
            requestAnimationFrame(drawSelection);
        }
        const observer = new ResizeObserver(fit); observer.observe(area);
        const selectionObserver = new ResizeObserver(drawSelection);
        const selection = element('div', 'vte-selection'); selection.id = 'vteSelection'; selection.hidden = true; stage.append(selection);
        for (const name of ['nw', 'ne', 'sw', 'se', 'w', 'e']) {
            const handle = element('button', 'vte-handle'); handle.type = 'button'; handle.dataset.handle = name;
            handle.setAttribute('aria-label', name.length === 1 ? 'Resize text width ' + name : 'Scale text ' + name);
            handle.tabIndex = -1; selection.append(handle);
        }
        function drawSelection() {
            if (closed) return;
            const view = views.get(selected); selection.hidden = !view;
            if (!view) return;
            const box = view.element, rect = box.getBoundingClientRect(), sr = stage.getBoundingClientRect();
            Object.assign(selection.style, { left: (rect.left - sr.left) + 'px', top: (rect.top - sr.top) + 'px', width: rect.width + 'px', height: Math.max(rect.height, 18) + 'px' });
            if (typing) {
                const style = getComputedStyle(box);
                for (const key of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'textDecoration', 'lineHeight', 'color', 'textAlign', 'backgroundColor', 'padding']) typing.style[key] = style[key];
                typing.style.lineHeight = '1.25';
                typing.dir = layers[selected].style.direction;
                typing.style.unicodeBidi = typing.dir === 'auto' ? 'plaintext' : 'isolate';
            }
        }
        function drawTexts() {
            for (const item of contextNodes) item.node.style.zIndex = String(item.background ? 1 : 2 + layers.indexOf(item.layer));
            selectionObserver.disconnect();
            for (const view of views.values()) view.cleanup(); views.clear();
            layers.forEach((layer, i) => {
                if (layer.kind !== 'text') return;
                const view = MovementText.mount(stage, layer, { preview: true });
                view.element.style.zIndex = String(2 + i); view.element.dataset.textIndex = String(i);
                views.set(i, view);
                selectionObserver.observe(view.element);
            });
            drawSelection();
        }
        function update() {
            const layer = layers[selected]; if (!layer) return;
            layers[selected] = normalized(layer); views.get(selected)?.update(layers[selected]);
            drawSelection();
            for (const input of panel.querySelectorAll('[data-vte-field]')) {
                if (input === document.activeElement || inlineField(input.dataset.vteField)) continue;
                const [group, key] = input.dataset.vteField.split('.'); const value = layers[selected][group][key];
                if (input.type === 'checkbox') input.checked = value === true;
                else if (input.type !== 'color' || value != null) input.value = typeof value === 'number' ? Number(value.toFixed(3)) : value ?? '';
            }
            refreshInlineControls();
        }
        function select(i) { finishTyping(); endGroup(); if (selected !== i) lastClick = null; selected = i; armed = i < 0 && !!insertionTarget; drawSelection(); drawPanel(); showHint(); }
        function insert(x, y) {
            // Only an explicitly added empty slot can become text. Never append a layer here.
            if (!insertionTarget) return;
            const target = insertionTarget.index, existing = layers[target];
            if (!existing || existing.kind === 'text' || existing.src || existing.effect) return;
            const before = snapshot();
            const layer = MovementText.normalize({ name: existing.name, text: '', layout: { x, y, width: Math.min(50, Math.max(15, 98 - x)) } });
            if (existing.link) layer.link = copy(existing.link);
            layers.splice(target, 1, layer); selected = target; insertionTarget = null;
            armed = false; record(before);
            drawTexts(); drawPanel(); showHint(); startTyping();
        }
        const inlineNames = ['fontSize', 'fontWeight', 'italic', 'underline'];
        function inlineField(path) { return path?.startsWith('style.') && inlineNames.includes(path.split('.')[1]); }
        function readRange() {
            if (!typing || document.activeElement !== typing) return;
            const sel = window.getSelection(); if (!sel.rangeCount) return;
            const range = sel.getRangeAt(0);
            if (!typing.contains(range.startContainer) || !typing.contains(range.endContainer)) return;
            const a = document.createRange(); a.selectNodeContents(typing); a.setEnd(range.startContainer, range.startOffset);
            const b = document.createRange(); b.selectNodeContents(typing); b.setEnd(range.endContainer, range.endOffset);
            const next = { start: a.toString().length, end: b.toString().length };
            if (next.start !== textRange.start || next.end !== textRange.end) insertionStyle = null;
            textRange = next;
        }
        function restoreRange(focus = true) {
            if (!typing) return;
            if (focus) typing.focus();
            const walker = document.createTreeWalker(typing, NodeFilter.SHOW_TEXT), nodes = [];
            while (walker.nextNode()) nodes.push(walker.currentNode);
            function point(offset) { for (const node of nodes) { if (offset <= node.length) return [node, offset]; offset -= node.length; } return nodes.length ? [nodes.at(-1), nodes.at(-1).length] : [typing, 0]; }
            const range = document.createRange(); range.setStart(...point(textRange.start)); range.setEnd(...point(textRange.end));
            const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
        }
        function refreshInlineControls() {
            if (selected < 0) return;
            const layer = layers[selected], style = typing ? (textRange.start === textRange.end && insertionStyle || MovementText.rangeStyle(layer, textRange.start, textRange.end)) : MovementText.rangeStyle(layer, 0, layer.text.length);
            const label = panel.querySelector('#vteFormatScope');
            if (label) label.textContent = typing ? (textRange.start === textRange.end ? 'Typing style: applies to new text at the caret.' : 'Selected characters: formatting applies only to this selection.') : 'Whole layer: formatting applies to all text. Edit content to select characters.';
            for (const key of inlineNames) {
                const input = panel.querySelector('[data-vte-field="style.' + key + '"]'); if (!input || input === document.activeElement) continue;
                const value = style[key];
                if (input.type === 'checkbox') { input.indeterminate = value == null; input.checked = value === true; input.setAttribute('aria-checked', value == null ? 'mixed' : String(value)); }
                else { input.value = value == null ? '' : typeof value === 'number' ? Number(value.toFixed(3)) : value; input.placeholder = value == null ? 'Mixed' : ''; }
            }
        }
        function paintTyping() {
            if (!typing) return;
            const focused = document.activeElement;
            MovementText.renderContent(typing, layers[selected]);
            drawSelection(); restoreRange(false);
            if (focused && focused !== typing && focused.isConnected) focused.focus({ preventScroll: true });
        }
        function formatInline(key, value) {
            endGroup(); readRange(); const before = snapshot(), layer = layers[selected];
            if (typing && textRange.start === textRange.end) {
                insertionStyle = { ...(insertionStyle || MovementText.styleAt(layer, textRange.start)), [key]: value };
                // Pending marks are intentionally transient until characters are typed.
            } else if (typing) MovementText.formatRange(layer, textRange.start, textRange.end, { [key]: value });
            else { layer.style[key] = value; MovementText.formatRange(layer, 0, layer.text.length, { [key]: value }); }
            update(); if (typing) paintTyping(); record(before); refreshInlineControls();
        }
        function editText(text, start = textRange.start, end = textRange.end) {
            const before = snapshot(), style = insertionStyle || MovementText.styleAt(layers[selected], start);
            const caret = MovementText.replaceRange(layers[selected], start, end, text, style);
            textRange = { start: caret, end: caret }; insertionStyle = style;
            update(); paintTyping(); restoreRange(); record(before);
        }
        function startTyping() {
            if (selected < 0 || typing) return;
            endGroup(); typing = element('div', 'vte-typing'); typing.id = 'vteTyping'; typing.contentEditable = 'true';
            typing.setAttribute('role', 'textbox'); typing.setAttribute('aria-multiline', 'true'); typing.setAttribute('aria-label', 'Edit selected text'); typing.spellcheck = false;
            views.get(selected).element.firstElementChild.style.visibility = 'hidden';
            selection.append(typing); textRange = { start: layers[selected].text.length, end: layers[selected].text.length }; insertionStyle = null;
            paintTyping(); restoreRange(); refreshInlineControls();
            typing.addEventListener('keyup', selectionChanged);
            typing.addEventListener('pointerup', selectionChanged);
            typing.addEventListener('beforeinput', event => {
                if (event.isComposing || composing) return;
                readRange();
                if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') { event.preventDefault(); travel(event.inputType === 'historyRedo'); return; }
                if (['insertText', 'insertReplacementText', 'insertParagraph', 'insertLineBreak'].includes(event.inputType)) {
                    event.preventDefault(); editText(event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak' ? '\n' : event.data || '');
                } else if (event.inputType.startsWith('delete')) {
                    event.preventDefault(); let { start, end } = textRange;
                    if (start === end) {
                        // Intl.Segmenter prevents splitting surrogate pairs or combining graphemes.
                        const segments = [...new Intl.Segmenter(undefined, { granularity: event.inputType.includes('Word') ? 'word' : 'grapheme' }).segment(layers[selected].text)];
                        if (event.inputType.includes('Backward')) start = segments.filter(part => part.index < start).at(-1)?.index ?? 0;
                        else end = segments.find(part => part.index > end)?.index ?? layers[selected].text.length;
                    }
                    editText('', start, end);
                } else if (event.inputType.startsWith('format') || event.inputType.startsWith('insertFrom')) event.preventDefault();
            });
            typing.addEventListener('paste', event => { event.preventDefault(); readRange(); editText(event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')); });
            typing.addEventListener('drop', event => event.preventDefault());
            typing.addEventListener('cut', event => { readRange(); if (textRange.start === textRange.end) return; event.preventDefault(); event.clipboardData.setData('text/plain', layers[selected].text.slice(textRange.start, textRange.end)); editText(''); });
            typing.addEventListener('copy', event => { readRange(); if (textRange.start === textRange.end) return; event.preventDefault(); event.clipboardData.setData('text/plain', layers[selected].text.slice(textRange.start, textRange.end)); });
            function reconcile() {
                if (!typing || composing) return;
                // Fallback for native IME edits. Extract plain characters; rebuild only safe spans.
                const next = typing.innerText.replace(/\r\n?/g, '\n'), old = layers[selected].text;
                let start = 0; while (start < next.length && start < old.length && next[start] === old[start]) start++;
                let a = old.length, b = next.length; while (a > start && b > start && old[a - 1] === next[b - 1]) { a--; b--; }
                editText(next.slice(start, b), start, a);
            }
            typing.addEventListener('compositionstart', () => { readRange(); composing = true; });
            typing.addEventListener('compositionend', () => { composing = false; reconcile(); });
            typing.addEventListener('input', reconcile);
            typing.addEventListener('keydown', event => {
                if ((event.ctrlKey || event.metaKey) && ['b', 'i', 'u'].includes(event.key.toLowerCase())) {
                    event.preventDefault(); const key = { b: 'fontWeight', i: 'italic', u: 'underline' }[event.key.toLowerCase()]; readRange();
                    const current = insertionStyle || MovementText.rangeStyle(layers[selected], textRange.start, textRange.end);
                    formatInline(key, key === 'fontWeight' ? current[key] === 'bold' ? 'normal' : 'bold' : current[key] !== true); restoreRange();
                }
                if (event.key === 'Escape' || ((event.ctrlKey || event.metaKey) && event.key === 'Enter')) { event.preventDefault(); event.stopPropagation(); finishTyping(); stage.focus(); }
            });
            typing.addEventListener('blur', event => { if (typing && !panel.contains(event.relatedTarget) && !header.contains(event.relatedTarget)) finishTyping(); });
        }
        function selectionChanged() { if (!typing) return; readRange(); refreshInlineControls(); }
        document.addEventListener('selectionchange', selectionChanged);
        panel.addEventListener('pointerdown', readRange, true);
        header.addEventListener('pointerdown', readRange, true);
        function finishTyping() {
            if (!typing) return; const input = typing; typing = null; input.remove(); insertionStyle = null;
            const content = views.get(selected)?.element.firstElementChild; if (content) content.style.visibility = '';
            update(); endGroup();
        }
        function field(parent, label, path, options = {}) {
            const wrapper = element('label'); const input = element(options.values ? 'select' : 'input');
            wrapper.append(element('span', '', label), input); if (options.wide) wrapper.className = 'vte-wide';
            if (options.values) for (const [value, name] of options.values) { const item = element('option', '', name); item.value = value; input.append(item); }
            else { input.type = options.type || 'number'; if (input.type === 'number') { input.step = 'any'; if (options.min != null) input.min = options.min; if (options.max != null) input.max = options.max; } }
            input.dataset.vteField = path; input.setAttribute('aria-label', label);
            const [group, key] = path.split('.'), current = layers[selected][group][key];
            if (input.type === 'checkbox') input.checked = current; else input.value = typeof current === 'number' ? Number(current.toFixed(3)) : current ?? '';
            input.addEventListener('focus', () => { if (!inlineField(path)) beginGroup(); });
            input.addEventListener('blur', endGroup);
            input.addEventListener(options.values || input.type === 'checkbox' || input.type === 'color' ? 'change' : 'input', () => {
                const value = input.type === 'checkbox' ? input.checked : input.type === 'number' ? (input.value === '' ? null : Number(input.value)) : input.value;
                if (inlineField(path)) { if (value == null || value === '') return; formatInline(key, key === 'fontSize' ? clamp(Number(value), 8, 300) : value); return; }
                beginGroup(); layers[selected][group][key] = value;
                update(); if (options.values || input.type === 'checkbox' || input.type === 'color') endGroup();
            });
            parent.append(wrapper); return input;
        }
        function drawPanel() {
            panel.replaceChildren();
            const selectLayer = element('select'); selectLayer.id = 'vteLayerSelect'; selectLayer.setAttribute('aria-label', 'Text layer');
            const empty = element('option', '', 'Select text'); empty.value = '-1'; selectLayer.append(empty);
            layers.forEach((layer, i) => { if (layer.kind === 'text') { const option = element('option', '', (i + 1) + '. ' + (layer.text || 'Empty text').slice(0, 50)); option.value = String(i); selectLayer.append(option); } });
            selectLayer.value = String(selected); selectLayer.addEventListener('change', () => select(Number(selectLayer.value))); panel.append(selectLayer);
            if (selected < 0) { panel.append(element('p', 'vte-note', armed ? 'Click on the stage to create one text layer. Nothing is added until you place it.' : 'Choose an existing text layer. To add another layer, return to Add Foreground Layer in the main editor.')); return; }
            panel.append(element('h3', '', 'Selected text'));
            button('Edit content', startTyping, panel, 'vteEditContent');
            button('Finish typing / whole layer', () => { finishTyping(); stage.focus(); }, panel, 'vteFinishTyping');
            const scope = element('p', 'vte-note'); scope.id = 'vteFormatScope'; panel.append(scope);
            const grid = element('div', 'vte-grid'); panel.append(grid);
            field(grid, 'Font family', 'style.fontFamily', { wide: true, values: Object.entries(MovementText.fonts).map(([key, font]) => [key, font.label]) });
            field(grid, 'Font size', 'style.fontSize', { min: 8, max: 300 });
            field(grid, 'Weight', 'style.fontWeight', { values: [['', 'Mixed'], ['normal', 'Regular'], ['bold', 'Bold']] });
            field(grid, 'Italic', 'style.italic', { type: 'checkbox' }); field(grid, 'Underline', 'style.underline', { type: 'checkbox' });
            field(grid, 'Text color', 'style.color', { type: 'color' });
            field(grid, 'Alignment', 'style.align', { values: [['start', 'Start'], ['center', 'Center'], ['end', 'End']] });
            field(grid, 'Direction', 'style.direction', { wide: true, values: [['auto', 'Auto'], ['ltr', 'LTR — left to right'], ['rtl', 'RTL — right to left']] });
            const useBg = element('label', '', 'Use background'), check = element('input'); check.type = 'checkbox'; check.checked = !!layers[selected].style.backgroundColor; check.setAttribute('aria-label', 'Use background'); useBg.append(check); grid.append(useBg);
            const bg = field(grid, 'Background color', 'style.backgroundColor', { type: 'color' }); bg.value = layers[selected].style.backgroundColor || '#172033'; bg.disabled = !check.checked;
            check.addEventListener('change', () => { const before = snapshot(); layers[selected].style.backgroundColor = check.checked ? bg.value : null; bg.disabled = !check.checked; update(); record(before); });
            field(grid, 'X (%)', 'layout.x', { min: -100, max: 200 }); field(grid, 'Y (%)', 'layout.y', { min: -100, max: 200 });
            field(grid, 'Width (%)', 'layout.width', { min: 1, max: 200 });
            panel.append(element('p', 'vte-note', 'Font size uses a 1000 px stage. Fonts use local fallbacks; Windows, Mac and exports may wrap differently.'));
            const timing = element('details'); timing.append(element('summary', '', 'Timing')); const timingGrid = element('div', 'vte-grid'); timing.append(timingGrid);
            field(timingGrid, 'Start delay (s)', 'timing.startDelay', { min: 0 }); field(timingGrid, 'Duration (s)', 'timing.duration', { min: 0 });
            field(timingGrid, 'Fade in (s)', 'timing.fadeIn', { min: 0, max: 60 }); field(timingGrid, 'Fade out (s)', 'timing.fadeOut', { min: 0, max: 60 });
            timing.append(element('p', 'vte-note', 'Blank duration lasts to the slide end. All text is visible here for composition; use Play to check timing.')); panel.append(timing);
            const link = element('details'); link.append(element('summary', '', 'Optional link')); const linkBody = element('div'); link.append(linkBody); panel.append(link);
            const type = element('select'); type.setAttribute('aria-label', 'Link destination');
            for (const [value, label] of [['', 'No link'], ['slide', 'Slide in this presentation'], ['url', 'Website (HTTP/HTTPS)']]) {
                const option = element('option', '', label); option.value = value; type.append(option);
            }
            type.value = layers[selected].link?.type || ''; linkBody.append(type);
            const destination = element('div'), warning = element('p', 'vte-note'); linkBody.append(destination, warning);
            function changeLink(value) {
                const before = snapshot(); if (value) layers[selected].link = value; else delete layers[selected].link;
                warning.textContent = value?.type === 'url' && !externalLinkUrl(value.url) ? 'Enter a valid HTTP/HTTPS address. Invalid links are not active or saved.' : '';
                record(before);
            }
            function linkDetail() {
                destination.replaceChildren(); const value = layers[selected].link;
                if (value?.type === 'url') {
                    const input = element('input'); input.type = 'url'; input.placeholder = 'https://example.com'; input.value = value.url || ''; input.setAttribute('aria-label', 'Website address');
                    input.addEventListener('input', () => changeLink({ type: 'url', url: input.value })); destination.append(input);
                } else if (value?.type === 'slide') {
                    const input = element('select'); input.setAttribute('aria-label', 'Target slide');
                    const empty = element('option', '', 'Choose a slide'); empty.value = ''; input.append(empty);
                    state.slides.forEach((item, i) => { const option = element('option', '', 'Slide ' + (i + 1) + ' — ' + String(item.text || '').replace(/<[^>]*>/g, '').slice(0, 40)); option.value = linkIds.get(item); input.append(option); });
                    input.value = value.slideId || ''; input.addEventListener('change', () => changeLink({ type: 'slide', slideId: input.value })); destination.append(input);
                }
            }
            type.addEventListener('change', () => { changeLink(type.value === 'url' ? { type: 'url', url: '' } : type.value === 'slide' ? { type: 'slide', slideId: '' } : null); linkDetail(); });
            linkDetail(); refreshInlineControls();
            button('Delete text layer', () => { const before = snapshot(); finishTyping(); layers.splice(selected, 1); selected = -1; record(before); drawTexts(); drawPanel(); }, panel, 'vteDelete');
        }
        stage.addEventListener('pointerdown', event => {
            if (event.button !== 0 || typing?.contains(event.target)) return;
            if (armed) { const rect = stage.getBoundingClientRect(); insert((event.clientX - rect.left) / rect.width * 100, (event.clientY - rect.top) / rect.height * 100); event.preventDefault(); return; }
            const hit = event.target.closest('[data-text-index]');
            if (hit) select(Number(hit.dataset.textIndex));
            else if (!selection.contains(event.target)) { select(-1); stage.focus(); return; }
            if (selected < 0) return;
            finishTyping(); stage.focus(); event.preventDefault();
            gesture = { before: snapshot(), layer: copy(layers[selected]), startX: event.clientX, startY: event.clientY,
                handle: event.target.dataset.handle || '', rect: views.get(selected).element.getBoundingClientRect(), stage: stage.getBoundingClientRect(), pointer: event.pointerId };
            stage.setPointerCapture(event.pointerId);
        });
        stage.addEventListener('pointermove', event => {
            if (!gesture || gesture.pointer !== event.pointerId) return;
            const g = gesture, dx = event.clientX - g.startX, dy = event.clientY - g.startY;
            if (Math.abs(dx) + Math.abs(dy) > 3) g.moved = true;
            const layer = copy(g.layer), pos = layer.layout, sx = 100 / g.stage.width, sy = 100 / g.stage.height;
            if (!g.handle) { pos.x += dx * sx; pos.y += dy * sy; }
            else if (g.handle.length === 1) {
                const width = clamp(g.layer.layout.width + dx * sx * (g.handle === 'w' ? -1 : 1), 1, 200);
                if (g.handle === 'w') pos.x += g.layer.layout.width - width;
                pos.width = width;
            } else {
                const vx = g.rect.width * (g.handle.includes('w') ? -1 : 1), vy = g.rect.height * (g.handle.includes('n') ? -1 : 1);
                const scale = clamp(1 + (dx * vx + dy * vy) / (vx * vx + vy * vy), Math.max(8 / layer.style.fontSize, 1 / pos.width), Math.min(300 / layer.style.fontSize, 200 / pos.width));
                const appliedScale = MovementText.scaleText(layer, scale); pos.width *= appliedScale;
                if (g.handle.includes('w')) pos.x += g.layer.layout.width - pos.width;
                if (g.handle.includes('n')) pos.y += g.rect.height * (1 - scale) * sy;
            }
            layers[selected] = layer; update();
            if (g.handle.includes('n')) {
                layers[selected].layout.y = g.layer.layout.y + (g.rect.height - views.get(selected).element.getBoundingClientRect().height) * sy;
                update();
            }
        });
        function endGesture(cancelled) {
            if (!gesture) return; const g = gesture; gesture = null;
            if (stage.hasPointerCapture(g.pointer)) stage.releasePointerCapture(g.pointer);
            if (cancelled) { layers = cloneLayers(g.before.layers); drawTexts(); drawPanel(); }
            else {
                record(g.before);
                if (!g.moved && !g.handle) {
                    const now = performance.now();
                    if (lastClick?.index === selected && now - lastClick.time < 400) { lastClick = null; startTyping(); }
                    else lastClick = { index: selected, time: now };
                } else lastClick = null;
            }
        }
        stage.addEventListener('pointerup', () => endGesture(false)); stage.addEventListener('pointercancel', () => endGesture(true));
        stage.addEventListener('dblclick', event => {
            const rect = selection.getBoundingClientRect();
            if (selected >= 0 && event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) startTyping();
        });
        dialog.addEventListener('keydown', event => {
            const input = event.target.closest('input,textarea,select');
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); event.stopPropagation(); status.textContent = 'Apply to slide first, then Save the project.'; return; }
            if (input) return;
            if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) { event.preventDefault(); travel(event.shiftKey || event.key.toLowerCase() === 'y'); return; }
            if (typing?.contains(event.target)) return;
            if (event.key === 'Enter' && event.target === stage) { event.preventDefault(); if (armed) insert(25, 40); else startTyping(); return; }
            if (selected >= 0 && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
                event.preventDefault(); const before = snapshot(), amount = event.shiftKey ? 1 : 0.1;
                if (event.key === 'ArrowLeft') layers[selected].layout.x -= amount;
                if (event.key === 'ArrowRight') layers[selected].layout.x += amount;
                if (event.key === 'ArrowUp') layers[selected].layout.y -= amount * ratio;
                if (event.key === 'ArrowDown') layers[selected].layout.y += amount * ratio;
                update(); record(before);
            }
        }, true);
        dialog.addEventListener('cancel', event => { event.preventDefault(); requestClose(); });
        function dirty() { return signature(layers) !== signature(cloneLayers(original)); }
        function requestClose() { finishTyping(); endGroup(); if (dirty()) discard.hidden = false; else close(false); }
        function apply() {
            finishTyping(); endGroup();
            if (!state.slides.includes(slide) || signature(slide.foregroundLayers) !== baseline) {
                status.textContent = 'The slide changed while this editor was open. Cancel and reopen to avoid overwriting it.'; status.classList.add('vte-error'); return;
            }
            if (dirty()) {
                const referencedIds = new Set(layers.filter(item => item.link?.type === 'slide').map(item => item.link.slideId));
                for (const [item, id] of linkIds) if (!item.id && referencedIds.has(id)) item.id = id;
                slide.foregroundLayers = cloneLayers(layers);
                const first = slide.foregroundLayers[0]; slide.fgImage = first?.src || null; slide.fgEffect = first?.effect || null;
                markUnsaved(); renderEditor(); renderTimeline();
            }
            close(true);
        }
        function unloading(event) { if (dirty()) { event.preventDefault(); event.returnValue = ''; } }
        window.addEventListener('beforeunload', unloading);
        function close(applied) {
            if (closed) return; closed = true; observer.disconnect(); selectionObserver.disconnect(); cleanups.forEach(cleanup => cleanup());
            for (const view of views.values()) view.cleanup();
            document.removeEventListener('selectionchange', selectionChanged);
            window.removeEventListener('beforeunload', unloading); dialog.close(); dialog.remove(); active = null;
            if (returnFocus?.isConnected) returnFocus.focus(); else (document.querySelector('[data-fg-text="' + (selected >= 0 ? selected : index) + '"]') || document.getElementById('addForegroundLayerBtn'))?.focus();
        }
        async function contextLayer(source, effect, order, background, sourceLayer) {
            const definition = effect?.json || effect;
            if (definition?.engine && /^[a-z0-9-]+$/.test(definition.engine)) {
                try {
                    const engine = await import(new URL('/effects/' + definition.engine + '-engine.js', location.href).href);
                    if (closed) return;
                    const canvas = element('canvas', 'vte-context'); canvas.style.zIndex = String(background ? 1 : 2 + layers.indexOf(sourceLayer)); stage.prepend(canvas);
                    contextNodes.push({ node: canvas, layer: sourceLayer, background });
                    const runtime = normalizeRuntimeEffect(definition);
                    const config = { ...runtime.config, imgSrc: runtime.config?.imgSrc || getObjectUrl(source),
                        layerPlacement: background ? 'background' : 'foreground',
                        onResize: value => { if (background && value.width && value.height) { ratio = value.width / value.height; fit(); } } };
                    const stop = engine.mount(canvas, canvas.getContext('2d'), config);
                    if (typeof stop === 'function') cleanups.push(stop); return;
                } catch { if (!closed) status.textContent = 'An image effect preview is unavailable. Its image and settings are preserved.'; }
            }
            const url = getObjectUrl(source); if (!url || closed) return;
            const image = element('img', 'vte-context'); image.alt = ''; image.style.zIndex = String(order);
            contextNodes.push({ node: image, layer: sourceLayer, background });
            image.onload = () => { if (background && !closed && image.naturalWidth) { ratio = image.naturalWidth / image.naturalHeight; fit(); } };
            image.src = url; stage.prepend(image);
        }
        contextLayer(slide.bgImage, slide.bgEffect, 1, true);
        layers.forEach((layer, i) => { if (layer.kind !== 'text') contextLayer(layer.src, layer.effect, 2 + i, false, layer); });
        drawTexts(); drawPanel(); showHint(); historyButtons(); fit(); stage.focus();
    };
})();
