import { h, button, link, date, field, text, select, badge, rating, hiddenFields, stars, starInput } from './ui.js';
import { trackView, createView } from './track.js';
import { events } from './events.js';
import { discussionView } from './discussion.js';
import { player } from './player.js';

const $ = id => document.getElementById(id);
const view = $('view');
const audio = $('audio');
const vinyl = $('vinyl');
const vinylImage = vinyl.querySelector('img');
let session;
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
    vinylImage.hidden = true;
    vinylImage.removeAttribute('src');
    vinyl.removeAttribute('data-spinning');
    transport.sync();
}

const endpoint = (action, params = {}) => 'api.php?' + new URLSearchParams({ ...params, action });
const artworkUrl = (track, revision) => endpoint('artwork', { track, ...(revision && { revision }) });

function loadVinyl(track, artwork) {
    vinylImage.hidden = true;
    if (artwork === null) vinylImage.removeAttribute('src');
    else vinylImage.src = artworkUrl(track, artwork);
}
vinylImage.addEventListener('load', () => { vinylImage.hidden = !vinylImage.naturalWidth; });
vinylImage.addEventListener('error', () => { vinylImage.hidden = true; });
const spinVinyl = () => vinyl.toggleAttribute('data-spinning', !audio.paused && !audio.ended && audio.readyState >= 3);
audio.addEventListener('playing', spinVinyl);
audio.addEventListener('seeked', spinVinyl);
for (const event of ['pause', 'waiting', 'seeking', 'ended', 'emptied', 'error']) {
    audio.addEventListener(event, () => vinyl.removeAttribute('data-spinning'));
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

function play(track, version, title, name, toggle = false) {
    const id = String(version);
    if (playing?.version !== id) {
        const changedTrack = playing?.track !== String(track);
        playing = { track: String(track), version: id };
        vinyl.removeAttribute('data-spinning');
        if (changedTrack) loadVinyl(track);
        audio.src = endpoint('audio', { version });
        $('playing-title').textContent = title;
        $('playing-version').textContent = name;
        $('player').hidden = false;
    }
    else if (toggle && !audio.paused) {
        audio.pause();
        return;
    }
    transport.sync();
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
    return h('a', { class: 'manage-versions', href: '#track/' + id }, 'Manage versions');
}

function masterPanels(id, detail, refresh) {
    const summary = h('section', { class: 'master-ratings', 'aria-label': 'Master ratings' },
        h('h2', { class: 'strip' }, 'Master ratings'));
    const editor = h('section', { class: 'your-rating', 'aria-label': 'Your rating' },
        h('h2', { class: 'strip', tabindex: -1 }, 'Your rating'));
    if (!detail.version_id) {
        summary.append(h('p', { class: 'empty' }, 'This track has no current master.'));
        editor.append(h('p', { class: 'empty' }, 'A master is required to rate this track.'));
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
    summary.append(h('div', { class: 'master-caption' }, h('strong', {}, 'Current master: ', detail.name),
        h('p', {}, detail.votes ? rating(detail.average, detail.votes) : 'No ratings yet')),
        h('div', { class: 'rating-distribution', 'aria-label': 'Rating distribution' },
            [5, 4, 3, 2, 1].map(score => h('div', {},
                h('span', {}, score + ' ★'),
                h('meter', { min: 0, max: detail.votes || 1, value: distribution[score], 'aria-label': score + ' stars' }),
                h('span', {}, distribution[score])))),
        h('div', { class: 'reviews', tabindex: detail.votes ? 0 : null, 'aria-label': 'Individual reviews' },
            detail.ratings.map(vote => h('article', { class: 'review' },
                h('div', { class: 'review-author' }, h('strong', {}, vote.username),
                    vote.reviewed_at && h('time', { datetime: vote.reviewed_at.replace(' ', 'T') + 'Z' }, date(vote.reviewed_at))),
                stars(vote.score), vote.comment && h('p', {}, vote.comment)))));
    editor.append(h('p', { class: 'meta' }, 'Ratings apply to the current master only.'));
    if (detail.updated_since_rating) editor.append(badge('Updated since your rating', 'review-status'));
    editor.append(save);
    if (remove) editor.append(remove);
    return [summary, editor];
}

async function library(query) {
    const mode = query.get('mode') === 'versions' ? 'versions' : 'tracks';
    const toMode = mode => {
        const next = new URLSearchParams(query);
        next.set('mode', mode);
        next.delete('page');
        return '#library?' + next;
    };
    const [data, authors] = await Promise.all([request('library', Object.fromEntries(query)), request('authors')]);
    const value = key => query.get(key) || '';
    const filters = h('form', { class: 'filters', onsubmit: event => {
        event.preventDefault();
        const params = new URLSearchParams({ mode });
        for (const [key, val] of new FormData(event.currentTarget)) if (val) params.set(key, val);
        location.hash = '#library?' + params;
    } },
    h('div', { class: 'filter-fields' }, field('Search', text('q', value('q'), { type: 'search', maxlength: 200, placeholder: 'Track or version' })),
    field('Author', select('author', [['','All authors'], ...authors.rows.map(name => [name,name])], value('author'))),
    field('Tags', text('tags', value('tags'), { maxlength: 512, placeholder: 'Comma-separated tags' })),
    field('From', text('after', value('after'), { type: 'date' })),
    field('Through', text('before', value('before'), { type: 'date' })),
    field('Min. rating', select('rating', [['','Any rating'], ...[1,2,3,4,5].map(n => [n,n + ' / 5'])], value('rating')))),
    h('div', { class: 'filter-actions' }, field('Sort', select('sort', [['','Newest'],['oldest','Oldest'],['rating','Highest rated'],['author','Author'],['title','Title'],['tags','Tags']], value('sort'))),
    h('label', { class: 'check' }, text('master','1',{ type: 'checkbox', checked: value('master') === '1' }), 'Master only'),
    h('button', { class: 'primary' }, 'Apply filters'), link('Clear', '#library?mode=' + mode)));
    const sortable = (label, sort, alternate = '') => {
        const next = new URLSearchParams(query);
        const selected = value('sort') === sort;
        if (selected && !alternate) next.delete('sort');
        else next.set('sort', selected ? alternate : sort);
        next.delete('page');
        return h('a', { href: '#library?' + next, 'aria-label': 'Sort by ' + label.toLowerCase() },
            label, h('span', { 'aria-hidden': 'true' }, ' ↕'));
    };
    const tagLink = tag => {
        const next = new URLSearchParams(query);
        next.delete('page');
        next.set('tags', tag.name);
        return h('a', { class: 'badge catalog-tag', href: '#library?' + next }, tag.name);
    };
    const inTracks = mode === 'tracks';
    let closeDiscussion;
    const rows = data.rows.flatMap(row => {
        const id = row.track_id;
        const detailId = 'discussion-' + id;
        const playback = h('button', { class: 'play', type: 'button', 'data-row-play': true,
            'aria-label': 'Play ' + row.title, hidden: !row.version_id,
            onclick: () => play(id, row.version_id, row.title, row.name, true) }, '▶');
        const controls = h('td', { class: 'catalog-play' });
        const master = badge('Master', 'master');
        master.hidden = !row.version_id || row.master_id !== row.version_id;
        const status = badge('Updated since your rating', 'review-status');
        status.hidden = !row.updated_since_rating;
        const activityCell = h('td', { class: 'catalog-date' }, date(inTracks ? row.updated_at : row.created_at));
        const author = h('td', {}, row.username || '—');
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
        const entry = h('tr', { class: 'catalog-entry', 'data-version': row.version_id, 'data-title': row.title },
            controls,
            h('td', {}, h('div', { class: 'catalog-title' }, h('strong', {}, row.title), master, status,
                inTracks && row.track_description && h('span', { class: 'catalog-description', title: row.track_description }, row.track_description)),
                !inTracks && h('div', { class: 'muted' }, row.name)),
            author, h('td', {}, row.tags.map(tagLink)), activityCell, score,
            inTracks && h('td', { class: 'catalog-discussion' }, indicator),
            h('td', { class: 'catalog-actions' }, manageVersions(id)));
        if (!inTracks) {
            controls.append(playback);
            return [entry];
        }

        const cell = h('td', { colspan: 8 });
        const discussion = h('tr', { class: 'discussion-row', id: detailId, hidden: true }, cell);
        let loadId = 0;
        let thread;
        let panels;
        const expand = h('button', { type: 'button', class: 'expand', 'aria-controls': detailId,
            'aria-expanded': 'false', 'aria-label': 'Discuss ' + row.title, onclick: toggle }, '▸');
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
                playback.hidden = master.hidden = !detail.version_id;
                status.hidden = !detail.updated_since_rating;
                score.textContent = rating(detail.average, detail.votes);
                author.textContent = detail.author;
                const keepFocus = restoreFocus && (targets[1].contains(document.activeElement) || document.activeElement === document.body);
                const next = masterPanels(id, detail, () => discussion.hidden || loadRatings(true));
                targets.forEach((target, index) => target.replaceWith(next[index]));
                panels = next;
                if (keepFocus) panels[1].querySelector('h2').focus({ preventScroll: true });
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
            thread = discussionView(id, {user: session.user, form, request, onCount: updateCount});
            panels = [h('p', { class: 'discussion-message', role: 'status' }, 'Loading ratings…'), h('div')];
            cell.replaceChildren(h('div', { class: 'master-discussion' },
                h('div', { class: 'discussion-toolbar' }, manageVersions(id)),
                h('div', { class: 'discussion-grid' }, thread.element, panels)));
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
        return [entry, discussion];
    });
    const total = new Intl.NumberFormat();
    return h('section', { class: 'catalog' },
        h('div', { class: 'heading' },
            h('div', { class: 'catalog-heading' }, h('h1', {}, 'Library'),
                h('div', { class: 'catalog-counts' }, h('div', {}, '// ' + total.format(data.totals.tracks) + ' tracks'),
                    h('div', {}, '// ' + total.format(data.totals.versions) + ' versions'))),
            h('div', { class: 'catalog-tools' },
                h('a', { href: '#new', class: 'primary new-track' }, h('span', { 'aria-hidden': 'true' }, '+ '), 'New track'),
                h('div', { class: 'tabs' },
                    h('a', { href: toMode('tracks'), 'aria-current': inTracks ? 'page' : null }, 'Tracks'),
                    h('a', { href: toMode('versions'), 'aria-current': !inTracks ? 'page' : null }, 'Versions')))),
        filters,
        rows.length ? h('div', { class: 'table-wrap' }, h('table', {},
            h('thead', {}, h('tr', {}, [
                h('span', { class: 'visually-hidden' }, inTracks ? 'Discussion and playback' : 'Playback'),
                sortable(inTracks ? 'Track' : 'Track / Version', 'title'), sortable('Author', 'author'), 'Tags',
                sortable(inTracks ? 'Last activity' : 'Uploaded', 'oldest'),
                sortable('Rating (master)', 'rating'), inTracks ? 'Discussion' : null,
                h('span', { class: 'visually-hidden' }, 'Track workspace'),
            ].filter(Boolean).map(label => h('th', { scope: 'col' }, label)))),
            h('tbody', {}, rows))) : h('p', { class: 'empty' }, 'No matching ' + mode + '.'),
        pagination(data, '#library', query));
}

async function activity(track, query) {
    const hash = '#activity' + (track ? '/' + track : '');
    const data = await request('activity', { ...Object.fromEntries(query), track });
    return h('section', {}, h('div', { class: 'heading' }, h('h1', {}, track ? 'Track activity' : 'Activity'),
        track && link('Back to track', '#track/' + track)),
    events(data.rows), pagination(data, hash, query));
}

const transport = player(audio, () => playing, play,
    version => endpoint('audio', { version, download: 1 }));
$('footer-transport').append(transport.controls(() => playing));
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
}
for (const event of ['play', 'pause', 'ended', 'emptied']) audio.addEventListener(event, syncCatalog);
const context = () => ({
    user: session.user, maxBytes: session.max_bytes, artworkMaxBytes: session.artwork_max_bytes, form, request, libraryHash,
    artworkUrl, artworkChanged: (track, artwork) => {
        if (playing?.track === String(track)) loadVinyl(track, artwork);
    },
    player: transport, render, download: version => endpoint('audio', { version, download: 1 }),
});

async function render() {
    const requestId = ++revision;
    const [route, search = ''] = (location.hash.slice(1) || 'library').split('?');
    const [page, id = ''] = route.split('/');
    const query = new URLSearchParams(search);
    $('nav').hidden = !session?.user;
    $('identity').textContent = session?.user?.username || '';
    for (const item of $('nav').querySelectorAll('a')) {
        item.toggleAttribute('data-active', item.hash.split('?')[0] === (page === 'activity' ? '#activity' : '#library'));
    }
    if (page !== 'track' || workspace?.id !== id || !session?.user) workspace = null;
    try {
        let content;
        if (!session?.user) content = signIn();
        else if (page === 'track') {
            const data = await request('track', { track: id });
            if (requestId !== revision) return;
            if (workspace?.id === id) {
                workspace.update(data);
                return;
            }
            workspace = trackView(data, context());
            content = workspace.element;
        } else if (page === 'new') content = createView(context());
        else if (page === 'activity') content = await activity(id, query);
        else {
            libraryHash = '#library' + (search ? '?' + search : '');
            $('library-nav').href = libraryHash;
            $('search').value = query.get('q') || '';
            content = await library(query);
        }
        if (requestId === revision) {
            view.replaceChildren(content);
            transport.sync();
            syncCatalog();
        }
    } catch (error) {
        if (requestId === revision) view.replaceChildren(h('p', { class: 'error', role: 'alert' }, error.message));
    }
}

document.addEventListener('keydown', event => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || !session?.user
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
        $('library-nav').href = libraryHash;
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
