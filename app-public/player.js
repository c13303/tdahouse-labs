import { h, button, link } from './ui.js';

export function timecode(seconds) {
    if (!Number.isFinite(seconds)) return '—';
    const minutes = Math.floor(seconds / 60);
    return minutes + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

export function recordArtwork(vinyl) {
    const image = vinyl.querySelector('img');
    image.addEventListener('load', () => { image.hidden = !image.naturalWidth; });
    image.addEventListener('error', () => { image.hidden = true; });
    return url => {
        image.hidden = true;
        if (url) image.src = url;
        else image.removeAttribute('src');
    };
}

export function bindRecordPlayback(audio, vinyl) {
    const spin = () => vinyl.toggleAttribute('data-spinning', !audio.paused && !audio.ended && audio.readyState >= 3);
    for (const event of ['playing', 'seeked']) audio.addEventListener(event, spin);
    for (const event of ['pause', 'waiting', 'seeking', 'ended', 'emptied', 'error']) {
        audio.addEventListener(event, () => vinyl.removeAttribute('data-spinning'));
    }
}

export function player(audio, current, play, download) {
    const updates = new WeakMap();
    const durations = new Map();
    const sync = () => {
        const id = current()?.version;
        if (id && audio.readyState >= 1 && Number.isFinite(audio.duration)) durations.set(id, audio.duration);
        document.querySelectorAll('.transport, .audio-duration, .video-position').forEach(node => updates.get(node)?.());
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
    function controls(selection, navigation = null) {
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
            navigation || [h('label', { class: 'volume' }, 'Vol', volume), file]);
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
    function positionButton(selection, apply) {
        const active = () => String(selection()) === current()?.version && audio.readyState >= 1;
        const use = button('Use playback position', () => {
            if (active()) apply(audio.currentTime);
        }, 'video-position');
        const update = () => { use.hidden = !active(); };
        updates.set(use, update);
        update();
        return use;
    }
    return { controls, duration, positionButton, sync, play };
}
