// Executed only in the maker's private, same-origin rendering frame.
// Engines use both playbackClock and native animation callbacks. Drive both
// from the maker so a paused preview never advances a delayed effect.
(() => {
    if (window === window.parent) return;
    const base = new URL('../../effects/', document.currentScript.src);
    const registry = fetch(new URL('registry.json', base)).then(response => response.json())
        .then(groups => new Set(groups.flatMap(group => group.engines.split(',').map(name => name.trim()))))
        .catch(() => new Set());
    let now = 1000, id = 0;
    const frames = new Map(), timers = new Map();
    Object.defineProperty(performance, 'now', { value: () => now });
    window.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
    window.cancelAnimationFrame = key => frames.delete(key);
    window.setTimeout = (callback, delay, ...args) => {
        timers.set(++id, { at: now + Math.max(0, Number(delay) || 0), callback, args });
        return id;
    };
    window.clearTimeout = key => timers.delete(key);
    window.setInterval = (callback, delay, ...args) => {
        const key = window.setTimeout(callback, delay, ...args);
        timers.get(key).interval = Math.max(1, Number(delay) || 1);
        return key;
    };
    window.clearInterval = window.clearTimeout;
    // Reference layers are visual only. Never play a second narration or sound.
    window.AudioContext = window.webkitAudioContext = undefined;
    window.Audio = undefined;
    const clock = { getTime: () => (now - 1000) / 1000, isRunning: () => true };
    function render(time) {
        now = time;
        for (const [key, callback] of [...frames]) {
            if (frames.delete(key)) callback(now);
        }
    }
    window.layerTimeline = {
        clock,
        async engine(slug) {
            if (!/^[a-z0-9-]+$/.test(slug) || !(await registry).has(slug)) return null;
            return import(new URL(slug + '-engine.js', base).href);
        },
        reset() {
            frames.clear();
            timers.clear();
            now = 1000;
        },
        advance(seconds) {
            const target = 1000 + seconds * 1000;
            for (const [key, timer] of [...timers].sort((a,b) => a[1].at - b[1].at)) {
                if (timer.at > target || !timers.has(key)) continue;
                now = Math.max(now, timer.at);
                if (timer.interval) timer.at = target + timer.interval;
                else timers.delete(key);
                timer.callback(...timer.args);
                // Some engines start measuring time on their first frame
                // after a delay. Anchor that frame even when seeking past it.
                if (now + 34 < target) render(now);
            }
            render(target);
        }
    };
})();
