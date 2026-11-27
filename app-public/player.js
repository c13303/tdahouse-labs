import { h, button, link } from './ui.js';

export function timecode(seconds) {
    if (!Number.isFinite(seconds)) return '—';
    const minutes = Math.floor(seconds / 60);
    return minutes + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

export function player(audio, current, play, download) {
    const updates = new WeakMap();
    const durations = new Map();
    const sync = () => {
        const id = current()?.version;
        if (id && audio.readyState >= 1 && Number.isFinite(audio.duration)) durations.set(id, audio.duration);
        document.querySelectorAll('.transport, .audio-duration').forEach(node => updates.get(node)?.());
    };
    for (const event of ['play', 'pause', 'ended', 'timeupdate', 'durationchange', 'volumechange', 'emptied']) {
        audio.addEventListener(event, sync);
    }
    function duration(version) {
        const value = h('span', { class: 'audio-duration' });
        const update = () => { value.textContent = timecode(durations.get(String(version))); };
        updates.set(value, update);
        update();
        return value;
    }
    function controls(selection) {
        const toggle = button('Play', () => {
            const item = selection();
            if (item) play(item.track, item.version, item.title, item.name, true);
        }, 'play');
        const seek = h('input', { type: 'range', min: 0, max: 0, step: 'any', 'aria-label': 'Playback position',
            oninput: () => { audio.currentTime = Number(seek.value); } });
        const volume = h('input', { type: 'range', min: 0, max: 1, step: 0.01, 'aria-label': 'Volume',
            oninput: () => { audio.volume = Number(volume.value); } });
        const elapsed = h('span', {}, '0:00');
        const total = h('span');
        const file = link('Download', '#');
        const row = h('div', { class: 'transport' }, toggle, elapsed, seek, total,
            h('label', { class: 'volume' }, 'Vol', volume), file);
        const update = () => {
            const id = selection()?.version;
            const active = !!id && String(id) === current()?.version;
            const length = durations.get(String(id));
            seek.disabled = !active || !Number.isFinite(audio.duration);
            toggle.disabled = !id;
            toggle.textContent = active && !audio.paused ? 'Pause' : 'Play';
            elapsed.textContent = timecode(active ? audio.currentTime : 0);
            total.textContent = timecode(length);
            seek.max = length || 0;
            seek.value = active ? audio.currentTime : 0;
            volume.value = audio.volume;
            const href = id && download(id);
            file.hidden = !href;
            if (href) file.href = href;
            else file.removeAttribute('href');
        };
        updates.set(row, update);
        update();
        return row;
    }
    return { controls, duration, sync, play };
}
