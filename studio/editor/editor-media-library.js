// Shared by the slide editor and the effect makers it hosts.
window.editorMediaLibrary = (() => {
    const dialog = document.getElementById('media-library-modal');
    dialog.innerHTML = `
        <div class="library-heading">
            <h2 id="mediaLibTitle"></h2>
            <button type="button" id="mediaLibImportBtn" style="display:none">Import New</button>
            <button type="button" id="mediaLibClose" aria-label="Close media library" title="Close (Esc)">×</button>
        </div>
        <div class="library-tools">
            <label>Search<input id="mediaLibSearch" autofocus type="search" placeholder="Search filenames…" autocomplete="off"></label>
            <label>Sort by<select id="mediaLibSort">
                <option value="name">Name · A–Z</option>
                <option value="name-desc">Name · Z–A</option>
                <option value="date">Last modified · Newest first</option>
                <option value="date-asc">Last modified · Oldest first</option>
                <option value="size">File size · Largest first</option>
                <option value="size-asc">File size · Smallest first</option>
                <option value="slide-asc">Slide number · Lowest first</option>
                <option value="slide-desc">Slide number · Highest first</option>
            </select></label>
            <label>Usage<select id="mediaLibUsage">
                <option value="all">All files</option>
                <option value="used">Used files</option>
                <option value="unused">Unused files</option>
            </select></label>
        </div>
        <div class="library-summary">
            <span id="mediaLibCount" role="status"></span>
            <button type="button" id="mediaLibReset" hidden>Clear filters</button>
        </div>
        <div id="mediaLibMessage" role="status" hidden></div>
        <div id="mediaLibGrid"></div>
        <div class="library-tip-frame" hidden>
            <div id="mediaLibUsageTip" role="tooltip"></div>
        </div>
        <div id="mediaLibPlayer" hidden>
            <span dir="auto"></span>
            <audio controls preload="none" aria-label="File preview"></audio>
        </div>`;

    const get = id => document.getElementById('mediaLib' + id);
    const grid = get('Grid'), sort = get('Sort'), search = get('Search'), usage = get('Usage');
    const reset = get('Reset'), count = get('Count'), message = get('Message'), importer = get('ImportBtn');
    const player = get('Player'), audio = player.querySelector('audio');
    const titles = { img: 'Choose an image', speech: 'Choose narration', audio: 'Choose audio' };
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    const byName = (a, b) => collator.compare(a.filename, b.filename) || a.filename.localeCompare(b.filename);
    const date = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    const sortKey = folder => 'movement.browseLib.sort.' + folder;
    let folder, choose, files, playing, request = 0;

    function compare(a, b) {
        if (sort.value === 'name') return byName(a, b);
        if (sort.value === 'name-desc') return byName(b, a);
        const key = sort.value.startsWith('slide') ? 'firstSlide'
            : sort.value.startsWith('date') ? 'modifiedAt' : 'size';
        if (a[key] == null || b[key] == null) return Number(a[key] == null) - Number(b[key] == null) || byName(a, b);
        const direction = sort.value.endsWith('-asc') ? 1 : -1;
        return direction * (a[key] - b[key]) || byName(a, b);
    }

    function notify(text) {
        message.textContent = text;
        message.hidden = !text;
    }

    function stop() {
        if (!playing) return;
        playing.textContent = '▶ Play';
        playing.setAttribute('aria-label', 'Preview ' + playing.dataset.preview);
        playing.removeAttribute('aria-pressed');
        playing = null;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        player.hidden = true;
    }

    function preview(button) {
        const toggleOff = button === playing;
        stop();
        if (toggleOff) return;
        stopCurrentAudioPreview();
        notify('');
        const filename = button.dataset.preview;
        playing = button;
        button.textContent = '■ Stop';
        button.setAttribute('aria-label', 'Stop preview of ' + filename);
        button.setAttribute('aria-pressed', 'true');
        player.querySelector('span').textContent = filename;
        player.hidden = false;
        audio.src = window.resolveMakerMediaUrl(folder, filename);
        audio.play().catch(error => {
            if (playing !== button || error.name === 'AbortError') return;
            stop();
            notify('Could not play ' + filename + '. Try another file.');
        });
    }
    audio.addEventListener('ended', stop);

    function element(tag, className, text) {
        const el = document.createElement(tag);
        el.className = className;
        if (text != null) el.textContent = text;
        return el;
    }

    // Group repeated frames and layers by destination. Zero is Project Settings.
    function usageByFile() {
        const byFile = new Map();
        const key = path => DESKTOP_MODE ? path.toLowerCase() : path;
        function record(path, location) {
            if (!path.startsWith(folder + '/')) return;
            const filename = path.slice(folder.length + 1);
            if (!byFile.has(filename)) byFile.set(filename, new Map());
            const places = byFile.get(filename);
            function add(number) {
                if (!places.has(number)) places.set(number, new Set());
                places.get(number).add(location.role);
            }
            const layer = location.global;
            if (!layer) return add(location.slide);
            const limited = layer.allSlides === false;
            const first = limited ? Math.max(1, Number(layer.startSlide) || 1) : 1;
            const last = limited && layer.endSlide ? Math.max(first, Number(layer.endSlide)) : state.slides.length;
            if (first > state.slides.length) add(0);
            for (let n = first; n <= Math.min(last, state.slides.length); n++) add(n);
        }
        collectReferencedAssetKeys(state, (path, location) => {
            record(key(path), location);
            if (!path.includes('%')) return;
            try { path = decodeURIComponent(path); } catch { return; }
            record(key(path), location);
        });
        return filename => {
            const places = byFile.get(key(filename));
            if (!places) return [];
            return [...places].sort(([a], [b]) => a - b).map(([number, roles]) => ({
                number, label: number ? 'Slide ' + number : 'Project Settings', roles: [...roles].join(', ')
            }));
        };
    }

    const tip = get('UsageTip'), frame = tip.parentElement;
    let anchor, hideTimer;
    function hideTip() {
        clearTimeout(hideTimer);
        anchor?.removeAttribute('aria-describedby');
        anchor = null;
        frame.hidden = true;
    }

    function showTip(button, file, metadata) {
        hideTip();
        anchor = button;
        button.setAttribute('aria-describedby', tip.id);
        const name = element('strong', '', file.filename);
        name.dir = 'auto';
        const heading = element('div', 'library-tip-heading');
        const uses = file.places.length;
        const status = element('strong', 'library-tip-count', uses ? 'Used (' + uses + ')' : 'Unused');
        status.classList.toggle('unused', !uses);
        heading.append(name, status);
        tip.replaceChildren(heading);
        if (metadata) tip.append(element('div', 'library-tip-meta', metadata));
        const list = element('div', 'library-tip-list');
        for (const place of file.places) {
            list.append(element('span', 'library-tip-label', place.label), element('span', '', place.roles));
        }
        if (uses) tip.append(list);
        frame.hidden = false;
        tip.scrollTop = 0;
        const rect = button.getBoundingClientRect();
        const box = dialog.getBoundingClientRect();
        const center = rect.left - box.left - dialog.clientLeft + rect.width / 2;
        const left = Math.max(10, Math.min(center - frame.offsetWidth / 2, dialog.clientWidth - frame.offsetWidth - 10));
        const above = rect.top - box.top - dialog.clientTop;
        const below = dialog.clientHeight - above - rect.height;
        const gap = 12;
        tip.style.maxHeight = Math.max(60, Math.max(above, below) - gap - 10) + 'px';
        frame.style.left = left + 'px';
        frame.style.top = (below >= above ? above + rect.height + gap : above - frame.offsetHeight - gap) + 'px';
        // Keep the pointer aligned even when a card sits against the dialog edge.
        frame.style.setProperty('--pointer-x', (center - left) + 'px');
        frame.classList.toggle('above', above > below);
        frame.classList.toggle('scrollable', tip.scrollHeight > tip.clientHeight);
    }

    // Allow moving onto a long list to scroll through all of its slide numbers.
    function leaveTip() {
        if (!frame.classList.contains('scrollable')) return hideTip();
        clearTimeout(hideTimer);
        hideTimer = setTimeout(hideTip, 150);
    }
    frame.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    frame.addEventListener('mouseleave', hideTip);
    grid.addEventListener('scroll', hideTip);
    window.addEventListener('resize', hideTip);
    grid.addEventListener('keydown', event => {
        if (frame.hidden) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            hideTip();
        } else if (tip.scrollHeight > tip.clientHeight && ['PageUp', 'PageDown'].includes(event.key)) {
            event.preventDefault();
            tip.scrollTop += (event.key === 'PageUp' ? -1 : 1) * tip.clientHeight * .8;
        }
    });

    function card(file) {
        const { filename, size, modifiedAt } = file;
        const row = element('div', 'library-file');
        row.dataset.mediaFilename = filename;
        const select = element('button', 'library-select');
        select.type = 'button';
        const info = [size == null ? '' : formatMediaSize(size), modifiedAt == null ? '' : date.format(modifiedAt)].filter(Boolean);
        const metadata = [size == null ? '' : size.toLocaleString() + ' bytes',
            modifiedAt == null ? '' : 'Last modified ' + new Date(modifiedAt).toLocaleString()].filter(Boolean).join(' · ');
        select.setAttribute('aria-label', 'Select ' + filename);
        select.addEventListener('mouseenter', () => showTip(select, file, metadata));
        select.addEventListener('focus', () => showTip(select, file, metadata));
        select.addEventListener('mouseleave', leaveTip);
        select.addEventListener('blur', hideTip);
        if (folder === 'img') {
            const image = element('img', 'library-thumb');
            image.alt = '';
            image.loading = 'lazy';
            image.src = window.resolveMakerMediaUrl(folder, filename);
            select.append(image);
        } else {
            const play = element('button', 'library-play', '▶ Play');
            play.type = 'button';
            play.dataset.preview = filename;
            play.setAttribute('aria-label', 'Preview ' + filename);
            play.addEventListener('click', () => preview(play));
            row.append(play);
        }
        const name = element('span', 'library-name', filename);
        name.dir = 'auto';
        const caption = element('span', 'library-caption');
        caption.append(name, element('span', 'library-details', info.join(' · ')));
        select.append(caption);
        select.addEventListener('click', () => {
            const assign = choose;
            close();
            assign(filename);
        });
        row.append(select);
        return row;
    }

    function render() {
        if (!files) return;
        hideTip();
        stop();
        const query = search.value.trim().normalize().toLocaleLowerCase();
        const visible = files.filter(file => (usage.value === 'all' || Boolean(file.places.length) === (usage.value === 'used'))
            && file.searchName.includes(query)).sort(compare);
        reset.hidden = !query && usage.value === 'all';
        count.textContent = `Showing ${visible.length} of ${files.length} ${files.length === 1 ? 'file' : 'files'}`;
        grid.replaceChildren(...visible.map(file => file.card ??= card(file)));
        if (!visible.length) grid.append(element('p', 'library-empty', files.length
            ? 'No matching files. Try another name or clear the filters.' : 'No files in this folder yet.'));
        grid.scrollTop = 0;
    }

    function clearFilters() {
        search.value = '';
        usage.value = 'all';
        reset.hidden = true;
    }

    async function refresh() {
        if (!dialog.open) return;
        hideTip();
        const current = ++request;
        stop();
        files = null;
        count.textContent = 'Loading files…';
        grid.replaceChildren();
        try {
            const list = await window.getMakerMediaList(folder, true);
            if (request !== current || !dialog.open) return;
            // Read current assignments directly. Unsaved edits and effects count as usage.
            const locations = usageByFile();
            files = list.map(item => {
                const file = typeof item === 'string' ? { filename: item } : item;
                const places = locations(file.filename);
                // Locations are in slide order. Project Settings has no slide number.
                const firstSlide = places.find(place => place.number > 0)?.number;
                return { ...file, searchName: file.filename.normalize().toLocaleLowerCase(), places, firstSlide };
            });
            render();
        } catch (error) {
            if (request !== current) return;
            count.textContent = 'Could not load files.';
            notify(error.message || 'Close the library and try again.');
        }
    }

    function open(type, onSelect) {
        if (!Object.hasOwn(titles, type)) throw new Error('Unknown media folder.');
        folder = type;
        choose = onSelect;
        get('Title').textContent = titles[folder];
        grid.classList.toggle('library-images', folder === 'img');
        notify('');
        clearFilters();
        sort.value = 'name';
        try { sort.value = localStorage.getItem(sortKey(folder)) || 'name'; } catch { /* storage disabled */ }
        if (!sort.value) sort.value = 'name';
        dialog.showModal();
        search.focus();
        return refresh();
    }

    function close() {
        ++request;
        hideTip();
        stop();
        dialog.close();
        files = choose = null;
        grid.replaceChildren();
    }

    dialog.addEventListener('cancel', event => {
        if (event.target !== dialog) return;
        event.preventDefault();
        close();
    });
    dialog.addEventListener('close', () => {
        if (!dialog.open && choose) close();
    });
    get('Close').addEventListener('click', close);
    search.addEventListener('input', render);
    usage.addEventListener('change', render);
    reset.addEventListener('click', () => { clearFilters(); render(); search.focus(); });
    sort.addEventListener('change', () => {
        try { localStorage.setItem(sortKey(folder), sort.value); } catch { /* sorting still works */ }
        render();
    });

    importer.addEventListener('click', async () => {
        const current = request;
        importer.disabled = true;
        stop();
        notify('Importing media…');
        try {
            const result = folder === 'img' ? await window.importDesktopImageBatch()
                : await chooseDesktopProjectMedia(folder, '', false);
            if (current !== request) return;
            notify(result?.message || '');
            if (!result || result.cancelled) return;
            clearFilters();
            await refresh();
            const item = files?.find(file => file.filename === result.filename)?.card;
            if (item) {
                item.classList.add('library-imported');
                item.scrollIntoView({ block: 'nearest' });
            }
        } catch (error) {
            if (current === request) notify(error.message || 'Could not import media.');
        } finally {
            importer.disabled = false;
        }
    });
    return { open, refresh };
})();
