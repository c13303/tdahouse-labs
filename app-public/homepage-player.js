import { h, button } from './ui.js';
import { player, recordArtwork, bindRecordPlayback } from './player.js';

export function publicHomepagePlayer(tracks, notice) {
    const audio = h('audio', { preload: 'metadata' });
    const record = h('div', { class: 'record' }, h('img', { alt: '', hidden: true }));
    const vinyl = h('div', { class: 'homepage-vinyl', 'aria-hidden': 'true' }, record);
    const showArtwork = recordArtwork(vinyl);
    bindRecordPlayback(audio, vinyl);
    const title = h('h1', { class: 'homepage-track-title', 'aria-live': 'polite' });
    const value = h('output', { for: 'homepage-pitch' }, '0%');
    const pitch = h('input', { id: 'homepage-pitch', type: 'range', min: -12, max: 12, step: 0.1,
        value: 0, 'aria-label': 'Pitch', 'aria-valuetext': '0%' });
    let index = 0;
    let selection;
    let started = false;
    let active = true;
    let load = 0;

    function applyPitch() {
        const percent = Number(pitch.value);
        const rate = 1 + percent / 100;
        const label = (percent > 0 ? '+' : '') + percent + '%';
        value.textContent = label;
        pitch.setAttribute('aria-valuetext', label);
        audio.preservesPitch = false;
        if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = false;
        if ('mozPreservesPitch' in audio) audio.mozPreservesPitch = false;
        audio.playbackRate = rate;
        record.getAnimations().find(animation => animation.animationName === 'record-turn')?.updatePlaybackRate(rate);
    }

    function play() {
        const currentLoad = load;
        audio.play().then(() => {
            if (active && currentLoad === load) started = true;
        }).catch(error => {
            if (active && currentLoad === load && error.name !== 'AbortError' && !audio.error) {
                notice('The audio could not be played.');
            }
        });
    }

    function select(offset = 0) {
        load++;
        index = (index + offset + tracks.length) % tracks.length;
        const track = tracks[index];
        selection = { version: track.id, title: track.title };
        title.textContent = track.title;
        showArtwork(track.artwork);
        audio.src = track.audio;
        applyPitch();
        transport.sync();
        if (started) play();
    }

    const previous = button('Prev', () => select(-1));
    const next = button('Next', () => select(1));
    previous.setAttribute('aria-label', 'Previous track');
    next.setAttribute('aria-label', 'Next track');
    previous.disabled = next.disabled = tracks.length === 1;
    const transport = player(audio, () => selection, () => {
        if (audio.paused) {
            if (audio.error) audio.load();
            applyPitch();
            play();
        } else audio.pause();
    }, () => null);
    const controls = transport.controls(() => selection, [previous, next]);
    pitch.addEventListener('input', applyPitch);
    pitch.addEventListener('dblclick', () => {
        pitch.value = '0';
        applyPitch();
    });
    audio.addEventListener('loadstart', applyPitch);
    audio.addEventListener('ended', () => select(1));
    audio.addEventListener('error', () => {
        transport.sync();
        if (active) notice('This audio is unavailable.');
    });
    const element = h('section', { class: 'homepage-player', 'aria-label': 'Homepage player' }, audio,
        h('div', { class: 'homepage-deck' }, vinyl,
            h('div', { class: 'homepage-pitch' },
                h('label', { for: 'homepage-pitch' }, 'Pitch'),
                h('span', {}, '+12%'),
                h('div', { class: 'homepage-pitch-slider' }, pitch, value),
                h('span', {}, '-12%'))),
        title, controls);
    select();
    return {
        element,
        sync: transport.sync,
        stop() {
            active = false;
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
        },
    };
}
