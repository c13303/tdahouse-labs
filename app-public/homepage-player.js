import { h, button } from './ui.js';
import { player, recordArtwork, bindRecordPlayback, timecode } from './player.js';
import { homepageTrackUrl, copyHomepageLink } from './homepage-link.js';

const SECONDS_PER_REVOLUTION = 10;
const FULL_TURN = 2 * Math.PI;
const SCRUB_INTERVAL_MS = 100;

export function publicHomepagePlayer(tracks, notice, requestedTrack, signedIn) {
    const audio = h('audio', { preload: 'metadata' });
    const record = h('div', { class: 'record' }, h('img', { alt: '', hidden: true, draggable: 'false' }));
    const vinyl = h('div', { class: 'homepage-vinyl', 'aria-hidden': 'true' }, record);
    const showArtwork = recordArtwork(vinyl);
    bindRecordPlayback(audio, vinyl);
    const title = h('h1', { class: 'homepage-track-title', 'aria-live': 'polite' });
    const download = h('a', { class: 'badge catalog-tag', hidden: true }, 'Download');
    const share = h('a', { class: 'homepage-share', onclick: event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        copyHomepageLink(share.href, notice);
    } }, 'Copy link');
    const discussion = signedIn ? h('a', { class: 'badge catalog-tag' }, 'Discussion') : null;
    const value = h('output', { for: 'homepage-pitch' }, '0%');
    const pitch = h('input', { id: 'homepage-pitch', type: 'range', min: -12, max: 12, step: 0.1,
        value: 0, 'aria-label': 'Pitch', 'aria-valuetext': '0%' });
    let index = Math.max(0, tracks.findIndex(track => track.id === requestedTrack));
    let selection;
    let started = false;
    let active = true;
    let load = 0;
    let drag;

    const recordAnimation = () => record.getAnimations().find(animation => animation.animationName === 'record-turn');

    function applyPitch() {
        const percent = Number(pitch.value);
        const rate = 1 + percent / 100;
        const label = (percent > 0 ? '+' : '') + percent + '%';
        value.textContent = label;
        pitch.setAttribute('aria-valuetext', label);
        audio.preservesPitch = false;
        if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = false;
        if ('mozPreservesPitch' in audio) audio.mozPreservesPitch = false;
        if (!drag) audio.playbackRate = rate;
        recordAnimation()?.updatePlaybackRate(rate);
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
        finishDrag(false);
        load++;
        index = (index + offset + tracks.length) % tracks.length;
        const track = tracks[index];
        selection = { version: track.id, title: track.title };
        title.textContent = track.title;
        const downloadUrl = track.download;
        download.hidden = !downloadUrl;
        if (downloadUrl) {
            download.href = downloadUrl;
            download.setAttribute('aria-label', 'Download ' + track.title);
        } else {
            download.removeAttribute('href');
        }
        share.href = homepageTrackUrl(track.id);
        share.setAttribute('aria-label', 'Copy homepage link for ' + track.title);
        if (discussion) {
            discussion.href = './#library?open=' + encodeURIComponent(track.id);
            discussion.setAttribute('aria-label', 'Discussion for ' + track.title);
        }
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
        if (drag) return;
        if (audio.paused) {
            if (audio.error) audio.load();
            applyPitch();
            play();
        } else audio.pause();
    }, () => null);
    const controls = transport.controls(() => selection, [previous, next]);
    const seek = controls.querySelector('input[type="range"]');
    const elapsed = seek.previousElementSibling;
    const toggle = controls.querySelector('.play');

    function previewSeek() {
        if (!drag) return;
        seek.disabled = true;
        seek.value = drag.target;
        elapsed.textContent = timecode(drag.target);
        toggle.textContent = 'Play';
    }

    function sync() {
        transport.sync();
        previewSeek();
    }

    function pointerAngle(event, center) {
        const x = event.clientX - center.x;
        const y = event.clientY - center.y;
        return Math.hypot(x, y) < 8 ? null : Math.atan2(y, x);
    }

    function scrubAudio(turns, now) {
        const current = drag;
        const elapsed = Math.max(1, now - current.lastMovement);
        current.lastMovement = now;
        audio.playbackRate = Math.max(0.5, Math.min(3, Math.abs(turns) * SECONDS_PER_REVOLUTION * 1000 / elapsed));
        clearTimeout(current.idleTimer);
        current.idleTimer = setTimeout(() => {
            if (drag === current) audio.pause();
        }, SCRUB_INTERVAL_MS);

        if (current.target >= audio.duration) {
            audio.pause();
            return;
        }
        if (now - current.lastSeek >= SCRUB_INTERVAL_MS) {
            audio.currentTime = current.target;
            current.lastSeek = now;
            // A pause, seek or track change may interrupt this request.
            if (audio.paused) audio.play().catch(() => {});
        }
    }

    function finishDrag(commit) {
        if (!drag) return;
        const { pointer, target, resume, idleTimer } = drag;
        clearTimeout(idleTimer);
        audio.pause();
        drag = null;
        applyPitch();
        vinyl.removeAttribute('data-spinning');
        vinyl.removeAttribute('data-dragging');
        if (record.hasPointerCapture(pointer)) record.releasePointerCapture(pointer);
        if (commit && Number.isFinite(audio.duration) && !audio.error) {
            if (audio.currentTime !== target) audio.currentTime = target;
            if (resume) play();
        }
        sync();
    }

    record.addEventListener('dragstart', event => event.preventDefault());
    record.addEventListener('pointerdown', event => {
        if (drag || event.button !== 0 || !Number.isFinite(audio.duration) || audio.error) return;
        const animation = recordAnimation();
        if (!animation) return;
        const bounds = vinyl.getBoundingClientRect();
        const center = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
        const angle = pointerAngle(event, center);
        const animationTime = Number(animation.currentTime);
        drag = {
            pointer: event.pointerId, center, angle, animation, animationTime, period: animation.effect.getTiming().duration,
            target: audio.currentTime, resume: !audio.paused && !audio.ended,
            lastMovement: event.timeStamp, lastSeek: -Infinity,
        };
        record.setPointerCapture(event.pointerId);
        vinyl.setAttribute('data-dragging', '');
        vinyl.removeAttribute('data-spinning');
        audio.pause();
        animation.currentTime = animationTime;
        previewSeek();
    });

    function moveDrag(event) {
        if (drag?.pointer !== event.pointerId) return;
        const angle = pointerAngle(event, drag.center);
        if (angle !== null && drag.angle !== null) {
            const difference = angle - drag.angle;
            const turns = Math.atan2(Math.sin(difference), Math.cos(difference)) / FULL_TURN;
            const { period } = drag;
            drag.animationTime = (((drag.animationTime + turns * period) % period) + period) % period;
            drag.animation.currentTime = drag.animationTime;
            drag.target = Math.max(0, Math.min(audio.duration, drag.target + turns * SECONDS_PER_REVOLUTION));
            if (turns && event.type === 'pointermove') scrubAudio(turns, event.timeStamp);
            previewSeek();
        }
        drag.angle = angle;
    }

    record.addEventListener('pointermove', moveDrag);
    record.addEventListener('pointerup', event => {
        if (drag?.pointer !== event.pointerId) return;
        moveDrag(event);
        finishDrag(true);
    });
    for (const event of ['pointercancel', 'lostpointercapture']) {
        record.addEventListener(event, ended => {
            if (drag?.pointer === ended.pointerId) finishDrag(true);
        });
    }
    // Shared transport updates can arrive while a drag previews an uncommitted seek.
    for (const event of ['play', 'pause', 'ended', 'timeupdate', 'durationchange', 'volumechange', 'emptied']) {
        audio.addEventListener(event, previewSeek);
    }

    pitch.addEventListener('input', applyPitch);
    pitch.addEventListener('dblclick', () => {
        pitch.value = '0';
        applyPitch();
    });
    audio.addEventListener('loadstart', applyPitch);
    audio.addEventListener('ended', () => { if (!drag && audio.ended) select(1); });
    audio.addEventListener('error', () => {
        finishDrag(false);
        transport.sync();
        if (active) notice('This audio is unavailable.');
    });
    const element = h('section', { class: 'homepage-player', 'aria-label': 'Homepage player' }, audio,
        h('div', { class: 'homepage-deck' }, vinyl,
            h('div', { class: 'homepage-pitch' },
                h('label', { for: 'homepage-pitch' }, 'Pitch'),
                h('span', {}, '-12%'),
                h('div', { class: 'homepage-pitch-slider' }, pitch, value),
                h('span', {}, '+12%'))),
        title, controls, h('div', { class: 'homepage-actions' }, download, share, discussion));
    select();
    return {
        element,
        sync,
        stop() {
            active = false;
            finishDrag(false);
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
        },
    };
}
