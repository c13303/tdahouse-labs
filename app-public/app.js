import { h, button, link, date, field, text, select, badge, rating, hiddenFields, stars, starInput, libraryTagHref, tagInput, panel, disabledTracksFilter } from './ui.js';
import { trackView, createView } from './track.js?v=homepage-link';
import { events } from './events.js?v=anonymous-discussion';
import { discussionView } from './discussion.js?v=anonymous-discussion';
import { notificationCenter } from './notifications.js?v=anonymous-discussion';
import { mobileApp, mobileViewport } from './mobile.js?v=library-homepage-link';
import { player, recordArtwork, bindRecordPlayback } from './player.js';
import { publicHomepagePlayer } from './homepage-player.js?v=homepage-discussion';
import { homepageTrackLink } from './homepage-link.js?v=library';

const $ = id => document.getElementById(id);
const view = $('view');
const audio = $('audio');
const vinyl = $('vinyl');
const showVinylArtwork = recordArtwork(vinyl);
bindRecordPlayback(audio, vinyl);
let session;
let homepage;
let homepageKey;
let playing;
let revision = 0;
let workspace;
let libraryHash = '#library';

let noticeTimer;
function notice(message) {
    clearTimeout(noticeTimer);
    $('notice').textContent = message;
    $('notice').hidden = !message;
    if (message) noticeTimer = setTimeout(() => notice(''), 2600);
}

function stopAudio() {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    $('player').hidden = true;
    playing = null;
    showVinylArtwork(null);
    vinyl.removeAttribute('data-spinning');
    transport.sync();
}

const endpoint = (action, params = {}) => 'api.php?' + new URLSearchParams({ ...params, action });
const artworkUrl = (track, revision) => endpoint('artwork', { track, ...(revision && { revision }) });

function loadVinyl(track, artwork) {
    showVinylArtwork(artwork === null ? null : artworkUrl(track, artwork));
}

async function response(res) {
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
        if (res.status === 401 && session?.user) {
            session = await request('session');
            stopAudio();
            render();
        }
        throw new Error(body.error || (res.status === 413 ? 'The server rejected the upload size.' : 'Request failed.'));
    }
    return body;
}

async function request(action, params, form) {
    return response(await fetch(endpoint(action, params), form ? {
        method: 'POST', body: form, headers: { 'X-CSRF-Token': session.csrf },
    } : {}));
}

const notifications = notificationCenter(request, track => {
    if (mobileViewport.matches) return mobile.open('#listen/' + track);
    const target = '#library?open=' + track;
    if (location.hash === target) render();
    else location.hash = target;
}, () => mobile.open('#notifications'));

function upload(action, form, progress, percent) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', endpoint(action));
        xhr.setRequestHeader('X-CSRF-Token', session.csrf);
        xhr.upload.addEventListener('progress', event => {
            if (event.lengthComputable) {
                progress.value = event.loaded / event.total;
                percent.textContent = Math.round(progress.value * 100) + '%';
                progress.setAttribute('aria-label', 'Upload ' + Math.round(progress.value * 100) + '%');
            }
        });
        xhr.addEventListener('load', () => response(new Response(xhr.responseText, {
            status: xhr.status,
        })).then(resolve, reject));
        xhr.addEventListener('error', () => reject(new Error('Upload connection failed.')));
        xhr.send(form);
    });
}

function form(action, label, controls, done = () => render(), options = {}) {
    const uploading = ['upload', 'create_with_audio', 'set_artwork'].includes(action);
    const submit = h('button', { type: 'submit', 'aria-label': options.submitLabel, class: options.danger ? 'danger' : 'primary' }, label);
    const error = h('p', { class: 'error', role: 'alert', hidden: true });
    const progress = h('progress', { max: 1, 'aria-label': 'Upload progress', hidden: true });
    const percent = h('output', {}, '0%');
    const progressLine = h('div', { class: 'upload-progress', hidden: true }, progress, percent);
    return h('form', { class: options.className || (options.inline ? 'inline' : 'form'), onsubmit: async event => {
        event.preventDefault();
        if (options.confirm && !window.confirm(options.confirm)) return;
        const data = new FormData(event.currentTarget);
        if (options.confirm) data.set('confirm', '1');
        error.hidden = true;
        submit.disabled = true;
        progressLine.hidden = !uploading;
        progress.hidden = false;
        percent.textContent = '0%';
        progress.removeAttribute('value');
        notice('');
        try {
            if ((data.get('audio')?.size || 0) > session.max_bytes
                || (data.get('artwork')?.size || 0) > session.artwork_max_bytes) {
                throw new Error('The file exceeds the configured upload limit.');
            }
            const result = uploading ? await upload(action, data, progress, percent) : await request(action, {}, data);
            if (action === 'delete_track' && String(result.track) === playing?.track
                || action === 'delete_version' && data.get('version') === playing?.version) stopAudio();
            if (action !== 'login') notice(uploading ? 'Upload complete.' : 'Changes saved.');
            await done(result);
        } catch (e) {
            error.textContent = e.message;
            error.hidden = false;
        } finally {
            submit.disabled = false;
            progressLine.hidden = true;
        }
    } }, controls, submit, progressLine, error);
}

function play(track, version, title, name, toggle = false, metadata = {}) {
    const id = String(version);
    if (playing?.version !== id) {
        const changedTrack = playing?.track !== String(track);
        playing = { ...metadata, track: String(track), version: id, title, name };
        vinyl.removeAttribute('data-spinning');
        if (changedTrack || metadata.artwork !== undefined) loadVinyl(track, metadata.artwork);
        audio.src = endpoint('audio', { version });
        $('playing-title').textContent = title;
        $('playing-version').textContent = name;
        $('player').hidden = false;
    }
    else if (toggle && !audio.paused) {
        audio.pause();
        return;
    }
    else if (metadata.mobile && !playing.mobile) {
        Object.assign(playing, metadata);
        loadVinyl(track, metadata.artwork);
    }
    transport.sync();
    syncCatalog();
    audio.play().catch(() => notice('The audio could not be played.'));
}

function signIn() {
    return h('section', { class: 'login panel' }, h('h1', {}, 'Sign in'), form('login', 'Sign in', [
        field('Username', text('username', '', { autocomplete: 'username', required: true, maxlength: 64 })),
        field('Password', text('password', '', { type: 'password', autocomplete: 'current-password', required: true })),
    ], result => {
        session = { ...session, ...result };
        return render();
    }));
}

function can(permission) {
    return session?.user?.permissions?.includes(permission) ?? false;
}

async function adminView() {
    const [{ rows }, video, homepageSettings] = await Promise.all([
        request('admin_users'), request('video_settings'), request('homepage_player_settings'),
    ]);
    const homepageForm = form('save_homepage_player_settings', 'Save homepage player', [
        h('label', { class: 'check' }, text('enabled', '1', { type: 'checkbox', checked: homepageSettings.enabled }),
            'Allow player on homepage'),
        field('Minimum rating', text('minimum_rating', homepageSettings.minimum_rating,
            { type: 'number', min: 0, max: 5, step: 0.1, required: true })),
    ], () => notice('Homepage player settings saved.'));
    const storage = h('p', { class: 'meta', role: 'status' });
    const showStorage = ({count, bytes}) => {
        storage.textContent = count + (count === 1 ? ' video · ' : ' videos · ') +
            (bytes / 1048576).toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' MiB';
    };
    showStorage(video);
    const retention = form('save_video_settings', 'Save retention', [
        field('Video retention (days)', text('days', video.days, { type: 'number', min: 1, max: 30, step: 1, required: true })),
    ], result => {
        showStorage(result);
        notice('Video retention saved.');
    });
    const purge = form('purge_videos', 'Purge all videos', [], result => {
        showStorage(result);
        const count = result.purged;
        notice(result.pending ? 'Video links removed. Remaining files will be retried during cleanup.'
            : count ? count + (count === 1 ? ' video deleted.' : ' videos deleted.') : 'No generated videos to delete.');
    }, { inline: true, danger: true, confirm: 'Permanently delete all completed video exports? Queued and running exports will continue.' });
    const credentials = h('div', { class: 'generated-account', 'aria-live': 'polite' });
    const roles = [['admin', 'Admin'], ['house', 'House'], ['editeur', 'Éditeur'], ['auditeur', 'Auditeur'], ['guest', 'Guest']];
    const role = select('role', [['', 'Choose a role'], ...roles]);
    role.required = true;
    role.setAttribute('aria-label', 'Role');
    const create = form('create_user', 'Create account', [
        field('Username', text('username', '', { required: true, maxlength: 64, pattern: '[A-Za-z0-9_.\\-]+', autocomplete: 'off' })),
        field('Role', role),
    ], ({ username, password }) => {
        create.reset();
        request('admin_users').then(({rows}) => showAccounts(rows)).catch(error => notice(error.message));
        const output = text('generated', password, { readonly: true, autocomplete: 'off' });
        credentials.replaceChildren(h('strong', {}, username), field('Generated password', output),
            button('Copy password', async () => {
                try {
                    await navigator.clipboard.writeText(password);
                    notice('Password copied.');
                } catch {
                    output.select();
                }
            }));
    });
    const reset = form('reset_user_password', 'Save password', [
        field('Account username', text('username', '', { required: true, maxlength: 64, autocomplete: 'off' })),
        field('New password', text('password', '', { type: 'password', required: true, autocomplete: 'new-password' })),
    ], ({ username }) => {
        reset.reset();
        notice('Password updated for ' + username + '.');
    });
    const accounts = h('div', { class: 'admin-accounts' });
    function showAccounts(rows) {
        accounts.replaceChildren(...rows.map(account => {
            const update = account.username !== 'masterloveclub' && account.id !== session.user?.id;
            const choice = select('role', roles, account.role);
            choice.setAttribute('aria-label', 'Role for ' + account.username);
            return h('div', { class: 'admin-account' }, h('strong', {}, account.username),
                update ? form('update_user_role', 'Save role', [hiddenFields({user_id: account.id}), choice],
                    result => { choice.value = result.role; }, { inline: true })
                    : h('span', { class: 'meta' }, roles.find(([value]) => value === account.role)?.[1]));
        }));
    }
    showAccounts(rows);
    return h('section', { class: 'admin-panel' },
        h('div', { class: 'panel' }, h('h1', { class: 'strip' }, 'Add a user'), h('div', { class: 'panel-body' }, create, credentials)),
        h('div', { class: 'panel' }, h('h2', { class: 'strip' }, 'Change a password'), h('div', { class: 'panel-body' }, reset)),
        h('div', { class: 'panel' }, h('h2', { class: 'strip' }, 'User roles'), h('div', { class: 'panel-body' }, accounts)),
        panel('Social media video export', [retention, storage, purge]),
        panel('Public homepage player', homepageForm));
}

function pagination(data, hash, query) {
    const page = Number(query.get('page') || 1);
    const to = n => {
        const next = new URLSearchParams(query);
        next.set('page', n);
        return hash + '?' + next;
    };
    return h('div', { class: 'pagination' }, page > 1 && link('Previous', to(page - 1)),
        (page > 1 || data.more) && h('span', {}, 'Page ' + page), data.more && link('Next', to(page + 1)));
}

function manageVersions(id) {
    return h('a', { class: 'manage-versions', href: '#track/' + id }, 'Manage');
}

function masterPanels(id, detail, refresh) {
    const summary = h('section', { class: 'master-ratings', 'aria-label': 'Master ratings' },
        h('h3', {}, 'Master ratings'));
    const editor = can('review') && h('section', { class: 'your-rating', 'aria-label': 'Your rating' },
        h('h3', { tabindex: -1 }, 'Your rating'));
    if (!detail.version_id) {
        summary.append(h('p', { class: 'empty' }, 'This track has no current master.'));
        if (editor) editor.append(h('p', { class: 'empty' }, 'A master is required to rate this track.'));
        return [summary, editor];
    }
    const own = detail.own;
    const keys = () => hiddenFields({ track: id, version: detail.version_id });
    const save = form('rate', own ? 'Update rating' : 'Save rating', [
        keys(), starInput(own?.score), h('textarea', { name: 'comment', rows: 4, maxlength: 4000,
            'aria-label': 'Review', placeholder: 'Optional review of this master…' }, own?.comment),
    ], refresh, { className: 'form review-form' });
    const remove = own && form('unrate', 'Delete my rating', keys(), refresh,
        { inline: true, confirm: 'Delete your rating and comment?' });
    const distribution = Array(6).fill(0);
    for (const vote of detail.ratings) distribution[vote.score]++;
    summary.append(detail.votes
        ? h('p', { class: 'rating-average' }, h('strong', {}, '★ ' + Number(detail.average).toFixed(1) + ' / 5'),
            h('span', {}, '(' + detail.votes + (detail.votes === 1 ? ' rating)' : ' ratings)')))
        : h('p', { class: 'empty' }, 'No ratings yet'),
        h('div', { class: 'rating-distribution', 'aria-label': 'Rating distribution' },
            [5, 4, 3, 2, 1].map(score => h('div', {},
                h('span', {}, score, ' ', h('span', { class: 'distribution-star', 'aria-hidden': 'true' }, '★')),
                h('meter', { min: 0, max: detail.votes || 1, value: distribution[score], 'aria-label': score + ' stars' }),
                h('span', {}, distribution[score])))),
        h('div', { class: 'reviews', tabindex: detail.votes ? 0 : null, 'aria-label': 'Individual reviews' },
            detail.ratings.map(vote => h('article', { class: 'review' },
                h('div', { class: 'review-author' }, h('strong', {}, 'Anonymous'),
                    vote.reviewed_at && h('time', { datetime: vote.reviewed_at.replace(' ', 'T') + 'Z' }, date(vote.reviewed_at))),
                stars(vote.score), vote.comment && h('p', {}, vote.comment)))));
    if (editor) {
        if (detail.updated_since_rating) editor.append(badge('Updated since your rating', 'review-status'));
        editor.append(save);
        if (remove) editor.append(remove);
    }
    return [summary, editor];
}

async function library(query, openTrack) {
    const data = await request('library', Object.fromEntries(query));
    const hasTarget = /^[1-9]\d*$/.test(openTrack || '');
    let missingTrack = false;
    if (hasTarget && !data.rows.some(row => String(row.track_id) === openTrack)) {
        const { row } = await request('library_target', { track: openTrack });
        if (row && (!row.disabled || query.get('disabled') === '1')) data.rows.unshift(row);
        else missingTrack = true;
    }
    const value = key => query.get(key) || '';
    const filters = h('form', { class: 'filters', 'aria-label': 'Library filters', onsubmit: event => {
        event.preventDefault();
        const params = new URLSearchParams();
        if (value('sort')) params.set('sort', value('sort'));
        for (const [key, val] of new FormData(event.currentTarget)) if (val) params.set(key, val);
        location.hash = '#library' + (params.size ? '?' + params : '');
    } },
    h('div', { class: 'filter-fields' },
        field('Search', text('q', value('q'), { type: 'search', maxlength: 200, placeholder: 'Track or version…' })),
        field('Tags', text('tags', value('tags'), { maxlength: 512, placeholder: 'Comma-separated tags…' })),
        field('Min. rating', select('rating', [['','Any rating'], ...[1,2,3,4,5].map(n => [n,n + ' / 5'])], value('rating')))),
    h('div', { class: 'filter-actions' }, data.has_disabled && disabledTracksFilter(value('disabled') === '1'), h('button', { class: 'primary' }, 'Apply filters'), link('Clear', '#library')));
    const sortable = (label, sort, alternate = '') => {
        const next = new URLSearchParams(query);
        const selected = value('sort') === sort;
        if (selected && !alternate) next.delete('sort');
        else next.set('sort', selected ? alternate : sort);
        next.delete('page');
        return h('a', { href: '#library?' + next, 'aria-label': 'Sort by ' + label.toLowerCase() },
            label, h('span', { 'aria-hidden': 'true' }, selected ? (sort === 'rating' ? ' ↓' : ' ↑')
                : (sort === 'oldest' && !value('sort') ? ' ↓' : ' ↕')));
    };
    const tagLink = tag => h('a', { class: 'badge catalog-tag', href: libraryTagHref(query, tag.name) }, tag.name);
    let closeDiscussion;
    const rows = data.rows.flatMap(row => {
        const id = row.track_id;
        const detailId = 'discussion-' + id;
        const playback = h('button', { class: 'play', type: 'button', 'data-row-play': true,
            'aria-label': 'Play ' + row.title, hidden: !row.version_id,
            onclick: () => play(id, row.version_id, row.title, row.name, true) }, '▶');
        const controls = h('td', { class: 'catalog-play' });
        const status = badge('Updated since your rating', 'review-status');
        status.hidden = !row.updated_since_rating;
        const activityCell = h('td', { class: 'catalog-date' }, date(row.updated_at));
        const score = h('td', { class: 'catalog-score' }, rating(row.average, row.votes));
        const count = h('span', {}, row.message_count);
        const indicator = h('button', { type: 'button', class: 'discussion-count', 'aria-controls': detailId,
            'aria-expanded': 'false', onclick: () => open(true) }, h('span', { class: 'bubble', 'aria-hidden': 'true' }), count);
        const updateCount = data => {
            count.textContent = data.message_count;
            indicator.setAttribute('aria-label', 'Discussion for ' + row.title + ' (' + data.message_count + ')');
            if (data.updated_at) activityCell.textContent = date(data.updated_at);
        };
        updateCount(row);
        const rowTags = h('td', {}, row.tags.map(tagLink));
        const thumbnail = row.artwork && h('span', { class: 'catalog-thumbnail' },
            h('img', { src: artworkUrl(id, row.artwork), alt: '', loading: 'lazy' }));
        const title = h('div', { class: 'catalog-title' }, h('strong', {}, row.title),
            row.disabled && badge('Disabled', 'disabled-track-status'), status, homepageTrackLink(id, row.title));
        const entry = h('tr', { class: 'catalog-entry', 'data-disabled-track': !!row.disabled, 'data-track': id, 'data-version': row.version_id, 'data-title': row.title },
            controls,
            h('td', {}, h('div', { class: 'catalog-track' }, thumbnail, title)),
            h('td', {}, row.version_id && can('download') && h('a', {
                class: 'badge catalog-tag',
                href: endpoint('audio', { version: row.version_id, download: 1 }),
                'aria-label': 'Download ' + row.title,
            }, 'Download')),
            rowTags, activityCell, score,
            h('td', { class: 'catalog-discussion' }, indicator),
            h('td', { class: 'catalog-actions' }, can('manage') && manageVersions(id)));
        const cell = h('td', { colspan: 8 });
        const discussion = h('tr', { class: 'discussion-row', id: detailId, hidden: true }, cell);
        let loadId = 0;
        let thread;
        let panels;
        let masterCaption;
        const expand = h('button', { type: 'button', class: 'expand', 'aria-controls': detailId,
            'aria-expanded': 'false', 'aria-label': 'Details for ' + row.title, onclick: toggle }, '▸');
        controls.append(expand, playback);
        const setOpen = open => {
            discussion.hidden = !open;
            entry.toggleAttribute('data-expanded', open);
            expand.setAttribute('aria-expanded', String(open));
            indicator.setAttribute('aria-expanded', String(open));
            expand.textContent = open ? '▾' : '▸';
        };
        const close = () => {
            ++loadId;
            setOpen(false);
            // Detach pending requests along with the closed panel.
            cell.replaceChildren();
            closeDiscussion = null;
        };

        async function loadRatings(restoreFocus = false) {
            const currentLoad = ++loadId;
            const targets = panels;
            try {
                const detail = await request('master_discussion', { track: id });
                if (currentLoad !== loadId || !discussion.isConnected) return;
                row.version_id = detail.version_id;
                row.name = detail.name;
                entry.dataset.version = detail.version_id ?? '';
                playback.hidden = !detail.version_id;
                status.hidden = !detail.updated_since_rating;
                score.textContent = rating(detail.average, detail.votes);
                const keepFocus = restoreFocus && (targets[1].contains(document.activeElement) || document.activeElement === document.body);
                masterCaption.replaceChildren(h('strong', {}, detail.version_id ? 'Current master: ' + detail.name : 'No current master'),
                    detail.version_id && h('p', {}, 'Ratings apply to the current master version only.'));
                const next = masterPanels(id, detail, () => discussion.hidden || loadRatings(true));
                targets.forEach((target, index) => next[index] ? target.replaceWith(next[index]) : target.remove());
                panels = next;
                if (keepFocus) panels[1]?.querySelector('h3').focus({ preventScroll: true });
                syncCatalog();
            } catch (error) {
                if (currentLoad !== loadId || !discussion.isConnected) return;
                if (restoreFocus) throw error;
                targets[0].replaceChildren(h('p', { class: 'discussion-message error', role: 'alert' }, error.message),
                    button('Retry ratings', () => loadRatings()));
            }
        }
        function open(focus = false) {
            if (!discussion.hidden) {
                if (focus) thread.focus();
                return;
            }
            closeDiscussion?.();
            closeDiscussion = close;
            setOpen(true);
            thread = discussionView(id, {user: session.user, canReview: can('review'), form, request, onCount: updateCount});
            panels = [h('p', { class: 'discussion-message', role: 'status' }, 'Loading ratings…'), h('div')];
            masterCaption = h('div', { class: 'master-caption' });
            const chips = h('div', { class: 'tags' }, row.tags.map(tagLink));
            const tag = tagInput('library-tag-suggestions-' + id, request);
            const addTag = form('add_tag', 'Add tag', [hiddenFields({ track: id }), tag.input, tag.suggestions], result => {
                row.tags = result.tags;
                rowTags.replaceChildren(...row.tags.map(tagLink));
                chips.replaceChildren(...row.tags.map(tagLink));
                activityCell.textContent = date(result.updated_at);
                tag.input.value = '';
                if (addTag.contains(document.activeElement) || document.activeElement === document.body) {
                    tag.input.focus({ preventScroll: true });
                }
            }, { inline: true });
            const tags = h('div', { class: 'discussion-tags' }, h('strong', {}, 'Tags'), chips, addTag);
            cell.replaceChildren(h('div', { class: 'master-discussion' },
                h('header', { class: 'discussion-toolbar' }, h('h2', {}, row.title),
                    masterCaption, can('manage') && manageVersions(id)), can('tag') && tags,
                h('div', { class: 'discussion-grid' }, h('div', { class: 'rating-columns' }, panels), thread.element)));
            if (focus) thread.focus();
            thread.load();
            loadRatings();
        }
        function toggle() {
            if (discussion.hidden) open();
            else close();
        }
        entry.addEventListener('click', event => {
            if (!event.target.closest('a, button') && !window.getSelection()?.toString()) toggle();
        });
        if (String(id) === openTrack) requestAnimationFrame(() => {
            if (!entry.isConnected || !discussion.hidden) return;
            open();
            entry.scrollIntoView({ block: 'nearest' });
        });
        return [entry, discussion];
    });
    return h('section', { class: 'catalog', 'aria-label': 'Library' },
        h('h1', { class: 'visually-hidden' }, 'Library'),
        filters,
        missingTrack && h('p', { class: 'empty', role: 'status' }, 'This track is no longer available.'),
        rows.length ? h('div', { class: 'table-wrap' }, h('table', {},
            h('thead', {}, h('tr', {}, [
                h('span', { class: 'visually-hidden' }, 'Discussion and playback'),
                sortable('Track', 'title'), 'Download', 'Tags',
                sortable('Last activity', 'oldest'),
                sortable('Rating', 'rating'), 'Discussion',
                h('span', { class: 'visually-hidden' }, 'Track workspace'),
            ].map(label => h('th', { scope: 'col' }, label)))),
            h('tbody', {}, rows))) : h('p', { class: 'empty' }, 'No matching tracks.'),
        pagination(data, '#library', query));
}

async function activity(track, query) {
    const hash = '#activity' + (track ? '/' + track : '');
    const data = await request('activity', { ...Object.fromEntries(query), track });
    return h('section', {}, h('div', { class: 'heading' }, h('h1', {}, track ? 'Track activity' : 'Activity'),
        h('div', { class: 'actions' }, track ? [link('Back to track', '#track/' + track), link('All activity', '#activity')]
            : link('Back to library', libraryHash))),
    events(data.rows), pagination(data, hash, query));
}

const transport = player(audio, () => playing, play,
    version => can('download') ? endpoint('audio', { version, download: 1 }) : null);
$('footer-transport').append(transport.controls(() => playing));
const previousTrack = $('previous-track');
const nextTrack = $('next-track');

function adjacentPlayback() {
    const rows = [...view.querySelectorAll('.catalog-entry[data-track]')];
    const index = rows.findIndex(row => row.dataset.track === playing?.track);
    if (index === -1) return {};
    const playable = row => row.dataset.version;
    const previous = rows.slice(0, index).findLast(playable);
    const next = rows.slice(index + 1).find(playable);
    return { previous: previous?.querySelector('[data-row-play]'), next: next?.querySelector('[data-row-play]') };
}

previousTrack.addEventListener('click', () => adjacentPlayback().previous?.click());
nextTrack.addEventListener('click', () => adjacentPlayback().next?.click());

function syncCatalog() {
    for (const row of view.querySelectorAll('tr[data-version]')) {
        const active = row.dataset.version === playing?.version && !audio.paused;
        row.toggleAttribute('data-playing', active);
        const control = row.querySelector('[data-row-play]');
        if (control) {
            control.textContent = active ? 'Ⅱ' : '▶';
            control.setAttribute('aria-label', (active ? 'Pause ' : 'Play ') + row.dataset.title);
        }
    }
    mobile.sync();
    const { previous, next } = adjacentPlayback();
    previousTrack.disabled = !previous;
    nextTrack.disabled = !next;
}
for (const event of ['play', 'pause', 'ended', 'emptied']) audio.addEventListener(event, syncCatalog);
audio.addEventListener('ended', () => {
    if (mobileViewport.matches) {
        if (mobile.autoplay()) mobile.step(1);
    } else if ($('autoplay').checked) adjacentPlayback().next?.click();
});
const context = () => ({
    user: session.user, maxBytes: session.max_bytes, artworkMaxBytes: session.artwork_max_bytes, form, request, libraryHash, can, endpoint, notice,
    artworkUrl, artworkChanged: (track, artwork) => {
        if (playing?.track === String(track)) loadVinyl(track, artwork);
    },
    player: transport, pausePlayback: () => audio.pause(), render, download: version => endpoint('audio', { version, download: 1 }),
});

const mobile = mobileApp({ request, artworkUrl, audio, current: () => playing, notice, render,
    play: (item, toggle) => play(item.track, item.version, item.title, item.name, toggle, { ...item, mobile: true }) });
mobileViewport.addEventListener('change', render);

async function render() {
    const requestId = ++revision;
    const requestedTrack = !location.hash ? new URLSearchParams(location.search).get('track') : null;
    const standalone = requestedTrack !== null;
    const homepageMode = standalone || !session?.user;
    const key = JSON.stringify([requestedTrack, session?.user?.id]);
    if (homepage && (!homepageMode || homepageKey !== key)) {
        homepage.stop();
        homepage = null;
    }
    document.querySelector('.brand').href = standalone ? new URL('./', location.href) : '#library';
    const [route, search = ''] = (location.hash.slice(1) || 'library').split('?');
    let [page, id = ''] = route.split('/');
    let query = new URLSearchParams(search);
    $('account-bar').hidden = standalone || !session?.user;
    notifications.setUser(session?.user?.id);
    query.delete('author');
    if (query.get('sort') === 'author') query.delete('sort');
    const onMobile = mobileViewport.matches;
    const resolved = mobile.route(page, id, query, standalone ? null : session?.user?.id);
    ({ page, id } = resolved);
    query = resolved.query || query;
    const mobileHash = !onMobile && ['listen', 'notifications', 'now-playing'].includes(page);
    if (mobileHash) {
        const track = page === 'listen' ? id : null;
        page = 'library';
        query = new URLSearchParams(mobile.libraryHash.split('?')[1]);
        if (track) query.set('open', track);
    }
    $('admin-link').hidden = onMobile || !can('admin');
    $('new-track-action').hidden = standalone || onMobile || !can('manage') || ['track', 'new', 'activity', 'admin'].includes(page);
    if (page !== 'track' || workspace?.id !== id || !session?.user) workspace = null;
    try {
        let content;
        let loaded;
        let notificationView;
        if (!onMobile || page !== 'notifications' || !session?.user) notifications.present(onMobile);
        if (homepageMode) {
            if (homepage) return;
            const validTrack = /^[1-9]\d{0,18}$/.test(requestedTrack ?? '');
            const { tracks = [] } = standalone && !validTrack ? {} :
                await request('homepage_playlist', standalone ? { track: requestedTrack } : {}).catch(() => ({}));
            if (standalone && validTrack && session?.user && !tracks.some(track => track.id === requestedTrack)) {
                const { row } = await request('library_target', { track: requestedTrack, presentation: 'mobile' }).catch(() => ({}));
                if (row?.version_id) tracks.unshift({
                    id: requestedTrack, title: row.title,
                    audio: endpoint('audio', { version: row.version_id }),
                    download: can('download') ? endpoint('audio', { version: row.version_id, download: 1 }) : null,
                    artwork: row.artwork ? artworkUrl(row.track_id, row.artwork) : null,
                });
            }
            if (requestId !== revision) return;
            const login = !standalone && signIn();
            if (standalone && !tracks.some(track => track.id === requestedTrack)) {
                content = h('p', { class: 'error', role: 'status' }, 'This track is unavailable.');
            } else if (tracks.length) {
                if (playing) stopAudio();
                homepage = publicHomepagePlayer(tracks, notice, requestedTrack, !!session?.user);
                homepageKey = key;
                content = h('div', { class: 'homepage-layout' }, homepage.element, login);
            } else content = login;
        }
        else if (onMobile) {
            if (page === 'now-playing') content = mobile.full;
            else if (page === 'notifications') content = notificationView = h('section', { class: 'mobile-notifications' });
            else {
                if (page === 'listen') loaded = await mobile.detail(id, { form, user: session.user, can, masterPanels });
                else {
                    for (const obsolete of ['mode', 'after', 'before', 'master', 'open', 'presentation', 'track', 'action']) query.delete(obsolete);
                    libraryHash = '#library' + (query.size ? '?' + query : '');
                    if (location.hash && location.hash !== libraryHash) history.replaceState(history.state, '', libraryHash);
                    loaded = await mobile.library(query, pagination);
                }
                content = loaded.element;
            }
        } else if (page === 'admin') {
            content = can('admin') ? await adminView() : h('p', { class: 'error', role: 'alert' }, 'Access denied.');
        } else if ((page === 'new' || page === 'track') && !can('manage')) {
            content = h('p', { class: 'error', role: 'alert' }, 'Access denied.');
        } else if (page === 'track') {
            const [data, { tracks = [] }] = await Promise.all([
                request('track', { track: id }),
                request('homepage_playlist').catch(() => ({})),
            ]);
            if (requestId !== revision) return;
            data.onHomepage = tracks.some(track => track.id === String(data.track.id));
            if (workspace?.id === id) {
                workspace.update(data);
                return;
            }
            workspace = trackView(data, context());
            content = workspace.element;
        } else if (page === 'new') content = createView(context());
        else if (page === 'activity') content = await activity(id, query);
        else {
            for (const obsolete of ['mode', 'after', 'before', 'master']) query.delete(obsolete);
            const openTrack = query.get('open');
            query.delete('open');
            libraryHash = '#library' + (query.size ? '?' + query : '');
            const target = /^[1-9]\d*$/.test(openTrack || '')
                ? libraryHash + (query.size ? '&' : '?') + 'open=' + openTrack : libraryHash;
            if (!mobileHash && location.hash && location.hash !== target) history.replaceState(history.state, '', target);
            $('search').value = query.get('q') || '';
            content = await library(query, openTrack);
        }
        if (requestId === revision) {
            view.replaceChildren(content);
            homepage?.sync();
            if (onMobile && !homepageMode) {
                if (notificationView) notifications.present(true, notificationView);
                mobile.enter(page, libraryHash, loaded);
            }
            transport.sync();
            syncCatalog();
        }
    } catch (error) {
        if (requestId === revision) {
            view.replaceChildren(h('p', { class: 'error', role: 'alert' }, error.message));
            syncCatalog();
        }
    }
}

document.addEventListener('keydown', event => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || $('account-bar').hidden || mobileViewport.matches
        || event.target.closest('input, textarea, select, [contenteditable]')) return;
    event.preventDefault();
    $('search').focus();
});
$('global-search').addEventListener('submit', event => {
    event.preventDefault();
    const query = new URLSearchParams(libraryHash.split('?')[1]);
    query.delete('page');
    const term = $('search').value.trim();
    if (term) query.set('q', term);
    else query.delete('q');
    location.hash = '#library?' + query;
});

$('logout').addEventListener('click', async () => {
    try {
        await request('logout', {}, new FormData());
        stopAudio();
        session = await request('session');
        notice('');
        libraryHash = '#library';
        location.hash = libraryHash;
        render();
    } catch (error) {
        notice(error.message);
    }
});
window.addEventListener('hashchange', () => { notice(''); render(); });
try {
    session = await request('session');
    render();
} catch (error) {
    view.replaceChildren(h('p', { class: 'error', role: 'alert' }, error.message));
}
