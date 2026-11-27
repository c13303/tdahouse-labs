import { timecode } from './player.js';
import { h, field, text, select, button, link, panel } from './ui.js';

const presets = [
    ['story', 'Instagram Story', '1080 × 1920', 30],
    ['post', 'Instagram Post', '1080 × 1080', 60],
    ['youtube', 'YouTube', '1920 × 1080', 0],
];

function availability(seconds) {
    if (seconds >= 86400) return Math.floor(seconds / 86400) + 'd ' + Math.floor(seconds % 86400 / 3600) + 'h left';
    if (seconds >= 3600) return Math.floor(seconds / 3600) + 'h ' + Math.floor(seconds % 3600 / 60) + 'm left';
    if (seconds >= 60) return Math.floor(seconds / 60) + 'm left';
    return 'Less than 1m left';
}

export function videoExportPanel(track, ctx) {
    let selected, selectionKey, timer, polling = 0, enabled = false, sending = false;
    let occupied = new Set();
    let length = 0, limit = 0, rangeStart = 0, rangeEnd = 0, opening = 0, frame = 0;
    const preset = select('preset', presets.map(([id, name, dimensions]) => [id, name + ' · ' + dimensions]));
    const full = text('full', '1', { type: 'checkbox' });
    const background = text('background', '#000000', { type: 'color' });
    const status = h('p', { class: 'meta video-status', role: 'status' });
    const formStatus = h('p', { class: 'meta video-status', role: 'status' });
    const jobs = h('div', { class: 'video-jobs' });
    const excerpt = h('audio', { preload: 'none', hidden: true });
    const listen = button('Preview excerpt', previewExcerpt);
    const start = h('input', { type: 'range', min: 0, step: 1, 'aria-label': 'Excerpt start' });
    const end = h('input', { type: 'range', min: 0, step: 1, 'aria-label': 'Excerpt end' });
    const timeline = h('div', { class: 'video-timeline' }, start, end);
    const startLabel = h('span');
    const endLabel = h('span');
    const selection = h('div', { class: 'video-selection' },
        h('div', { class: 'video-time-labels' }, startLabel, endLabel), timeline);
    const usePosition = ctx.player.positionButton(() => selected?.id, seconds => {
        if (!length) return;
        full.checked = false;
        moveHandle(start, Math.round(seconds * 1000));
    });
    const generate = h('button', { type: 'submit', class: 'primary', disabled: true }, 'Generate video');
    const open = button('Generate video', openDialog, 'primary');
    open.disabled = true;
    const controls = h('form', { class: 'video-controls', onsubmit: submit },
        field('Format', preset), selection, h('div', { class: 'actions' }, listen, usePosition),
        h('label', { class: 'check' }, full, 'Full track'), field('Background color', background),
        formStatus, generate, excerpt);
    const confirmation = h('div', { class: 'video-confirmation', role: 'status', hidden: true });
    const close = button('Close', () => modal.close());
    let backdropPress = false;
    const modal = h('dialog', {
        class: 'video-dialog', 'aria-labelledby': 'video-dialog-title', onclose: resetPreview,
        onpointerdown: event => { backdropPress = event.target === modal; },
        onclick: event => {
            if (modal.open && (!confirmation.hidden || (backdropPress && event.target === modal))) modal.close();
        },
    }, h('header', {}, h('h2', { id: 'video-dialog-title' }, 'Generate social media video'), close),
    controls, confirmation);
    const element = panel('Social media video', [open, status, jobs, modal], 'video-export');

    function timestamp(ms) {
        return timecode(ms / 1000) + '.' + Math.floor(ms % 1000 / 100);
    }

    function syncTime() {
        const ready = length >= 100;
        const slidersDisabled = !ready || full.checked;
        start.disabled = end.disabled = slidersDisabled;
        full.disabled = !ready || length > limit;
        listen.disabled = !ready;
        generate.disabled = !ready || !enabled || sending || !preset.value || occupied.has(preset.value);
        open.hidden = !selected || !!selected.deleted || occupied.size === presets.length;
        start.max = end.max = length || 1;
        start.value = rangeStart;
        end.value = rangeEnd;
        start.setAttribute('aria-valuetext', timestamp(rangeStart));
        end.setAttribute('aria-valuetext', timestamp(rangeEnd));
        startLabel.textContent = 'Start ' + timestamp(rangeStart);
        endLabel.textContent = 'End ' + timestamp(rangeEnd);
        timeline.style.setProperty('--range-start', (length ? rangeStart / length * 100 : 0) + '%');
        timeline.style.setProperty('--range-end', (length ? rangeEnd / length * 100 : 0) + '%');
    }

    function applyPreset() {
        const seconds = presets.find(([id]) => id === preset.value)?.[3] ?? 0;
        full.checked = length >= 100 && length <= limit && seconds === 0;
        rangeStart = 0;
        rangeEnd = Math.min(length, seconds ? seconds * 1000 : limit);
        stopPreview();
        syncTime();
    }

    function moveHandle(handle, value) {
        if (handle === start) {
            rangeStart = Math.max(0, rangeEnd - limit, Math.min(rangeEnd - 100, value));
        } else {
            rangeEnd = Math.min(length, rangeStart + limit, Math.max(rangeStart + 100, value));
        }
        stopPreview();
        syncTime();
    }

    for (const handle of [start, end]) {
        handle.addEventListener('input', () => moveHandle(handle, handle.valueAsNumber));
        handle.addEventListener('keydown', event => {
            const direction = {ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1}[event.key];
            if (!direction) return;
            event.preventDefault();
            moveHandle(handle, handle.valueAsNumber + direction * (event.shiftKey ? 1000 : 100));
        });
    }
    full.addEventListener('change', () => {
        if (full.checked) {
            rangeStart = 0;
            rangeEnd = length;
        }
        stopPreview();
        syncTime();
    });
    preset.addEventListener('change', applyPreset);

    async function openDialog() {
        if (!enabled || open.hidden || modal.open) return;
        const token = ++opening;
        const params = {track, version: selected.id};
        backdropPress = false;
        confirmation.hidden = true;
        confirmation.replaceChildren();
        controls.hidden = false;
        length = limit = rangeStart = rangeEnd = 0;
        full.checked = false;
        syncTime();
        formStatus.textContent = 'Loading audio duration…';
        modal.showModal();
        excerpt.src = ctx.endpoint('audio', {version: params.version});
        try {
            const info = await ctx.request('video_range', params);
            if (token !== opening || !modal.open) return;
            length = info.length_ms;
            limit = info.limit_ms;
            applyPreset();
            formStatus.textContent = length < 100 ? 'This audio is too short to export.' : '';
        } catch (error) {
            if (token === opening && modal.open) formStatus.textContent = error.message;
        }
    }

    function stopPreview() {
        excerpt.pause();
        cancelAnimationFrame(frame);
        listen.textContent = 'Preview excerpt';
    }

    function resetPreview() {
        opening++;
        stopPreview();
        excerpt.removeAttribute('src');
        excerpt.load();
    }

    function checkPreview() {
        if (!modal.open || !element.isConnected || excerpt.currentTime >= rangeEnd / 1000) {
            stopPreview();
            return;
        }
        if (!excerpt.paused) frame = requestAnimationFrame(checkPreview);
    }

    function previewExcerpt() {
        if (!excerpt.paused) {
            stopPreview();
            return;
        }
        const token = opening;
        ctx.pausePlayback();
        formStatus.textContent = '';
        excerpt.currentTime = rangeStart / 1000;
        listen.textContent = 'Stop preview';
        excerpt.play().then(checkPreview).catch(error => {
            if (token === opening && modal.open && error.name !== 'AbortError') {
                stopPreview();
                formStatus.textContent = 'The excerpt could not be played.';
            }
        });
    }
    excerpt.addEventListener('timeupdate', () => {
        if (excerpt.currentTime >= rangeEnd / 1000) stopPreview();
    });
    excerpt.addEventListener('ended', stopPreview);

    function submit(event) {
        event.preventDefault();
        if (!selected || selected.deleted || generate.disabled) return;
        const payload = new FormData(controls);
        payload.set('track', track);
        payload.set('version', selected.id);
        payload.set('start', (rangeStart / 1000).toFixed(3));
        payload.set('duration', ((rangeEnd - rangeStart) / 1000).toFixed(3));
        stopPreview();
        queue(payload);
    }

    async function queue(payload) {
        if (!enabled || sending) return;
        const key = selectionKey;
        const token = opening;
        sending = true;
        syncTime();
        formStatus.textContent = '';
        try {
            const result = await ctx.request('queue_video', null, payload);
            if (key === selectionKey) {
                if (token === opening && modal.open) {
                    controls.hidden = true;
                    confirmation.hidden = false;
                    const ready = result.state === 'completed';
                    confirmation.replaceChildren(
                        h('strong', {}, ready ? 'Your video is ready.' : 'Your video export is queued.'),
                        h('p', {}, ready ? 'You can close this window and download the video in Track Manage.'
                            : 'You can close this window. The download link will appear in Track Manage when the video is ready.')
                    );
                    close.focus();
                }
                status.textContent = result.state === 'completed' ? 'Matching video available below.' : '';
            }
        } catch (error) {
            if (key === selectionKey) (token === opening && modal.open ? formStatus : status).textContent = error.message;
        } finally {
            sending = false;
            syncTime();
            if (element.isConnected) refresh();
        }
    }

    const removing = new Set();
    async function removeJob(job) {
        const completed = job.state === 'completed';
        if (removing.has(job.id) || (completed && !window.confirm('Delete this video export?'))) return;
        removing.add(job.id);
        const key = selectionKey;
        const payload = new FormData();
        payload.set('track', track);
        payload.set('id', job.id);
        try {
            if (completed) payload.set('confirm', '1');
            await ctx.request(completed ? 'delete_video' : 'cancel_video', null, payload);
            if (key === selectionKey) status.textContent = completed ? 'Video deleted.' : 'Video export canceled.';
        } catch (error) {
            if (key === selectionKey) status.textContent = error.message;
        } finally {
            if (element.isConnected) await refresh();
            removing.delete(job.id);
        }
    }

    function group(title, rows, showVersion = false) {
        if (!rows.length) return null;
        return h('section', {}, h('h3', {}, title), ...rows.map(job => {
            const name = presets.find(([id]) => id === job.preset)[1];
            const range = (job.start_ms / 1000) + 's start · ' + (job.duration_ms / 1000) + 's duration · #' + job.background;
            let detail;
            if (job.state === 'completed') {
                detail = h('div', { class: 'actions' }, link('Download MP4', ctx.endpoint('video_download', { id: job.id })),
                    button('Delete', () => removeJob(job), 'danger'),
                    h('small', {}, availability(job.remaining)));
            } else if (job.state === 'generating') {
                detail = h('div', {}, 'Generating · ' + job.progress + '%',
                    h('progress', { max: 100, value: job.progress, 'aria-label': name + ' generation progress' }));
            } else {
                detail = h('div', {}, job.state === 'queued' ? 'Queued' : job.error);
            }
            const pending = job.state === 'queued' || job.state === 'generating';
            const remove = pending && button('Cancel', () => removeJob(job));
            return h('div', { class: 'video-job' }, h('strong', {}, name),
                showVersion && h('small', {}, job.version_name),
                h('small', {}, range, Number(job.current_artwork) ? '' : ' · Previous artwork'), detail,
                remove && h('div', { class: 'actions' }, remove));
        }));
    }

    async function refresh() {
        clearTimeout(timer);
        const revision = ++polling;
        try {
            const result = await ctx.request('video_exports', { track, version: selected?.id ?? '' });
            if (revision !== polling || !element.isConnected) return;
            enabled = result.enabled;
            occupied = new Set(result.jobs.filter(job => job.state !== 'failed').map(job => job.preset));
            const currentFormat = preset.value;
            for (const option of preset.options) option.disabled = occupied.has(option.value);
            if (occupied.has(currentFormat) || !currentFormat) {
                preset.value = presets.find(([id]) => !occupied.has(id))?.[0] ?? '';
                if (preset.value) applyPreset();
            }
            open.disabled = !enabled;
            syncTime();
            if (!enabled) status.textContent = 'The video worker is currently unavailable.';
            const master = result.jobs.filter(job => String(job.version_id) === String(result.master));
            const nonMaster = result.jobs.filter(job => String(job.version_id) !== String(result.master));
            const chosen = nonMaster.filter(job => String(job.version_id) === String(selected?.id));
            const other = nonMaster.filter(job => String(job.version_id) !== String(selected?.id));
            jobs.replaceChildren(...[group('Selected version', chosen), group('Master — available videos', master),
                group('Other versions', other, true)].filter(Boolean));
            const running = result.jobs.some(job => ['queued', 'generating'].includes(job.state));
            timer = setTimeout(() => { if (element.isConnected) refresh(); }, running ? 1500 : 15000);
        } catch (error) {
            if (revision !== polling || !element.isConnected) return;
            status.textContent = error.message;
            timer = setTimeout(() => { if (element.isConnected) refresh(); }, 15000);
        }
    }

    return { element, select(version, artwork, master) {
        selected = version;
        open.hidden = !version || !!version.deleted;
        const key = JSON.stringify([version?.id, version?.deleted, artwork, master]);
        if (key !== selectionKey) {
            if (modal.open) modal.close();
            selectionKey = key;
            status.textContent = '';
            jobs.replaceChildren();
        }
        refresh();
    } };
}
