import { h, button, link, date, field, text, area, select, badge, rating, panel } from './ui.js';
import { trackView } from './track.js';

const $ = id => document.getElementById(id);
const view = $('view');
const audio = $('audio');
let session;
let playing;
let revision = 0;
let libraryHash = '#library';

function notice(message) {
    $('notice').textContent = message;
    $('notice').hidden = !message;
}

function stopAudio() {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    $('player').hidden = true;
    playing = null;
}

const endpoint = (action, params = {}) => 'api.php?' + new URLSearchParams({ action, ...params });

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

function upload(form, progress) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', endpoint('upload'));
        xhr.setRequestHeader('X-CSRF-Token', session.csrf);
        xhr.upload.addEventListener('progress', event => {
            if (event.lengthComputable) {
                progress.value = event.loaded / event.total;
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
    const submit = h('button', { type: 'submit', class: options.danger ? 'danger' : 'primary' }, label);
    const error = h('p', { class: 'error', role: 'alert', hidden: true });
    const progress = h('progress', { max: 1, 'aria-label': 'Upload progress', hidden: true });
    return h('form', { class: options.inline ? 'inline' : 'form', onsubmit: async event => {
        event.preventDefault();
        if (options.confirm && !window.confirm(options.confirm)) return;
        const data = new FormData(event.currentTarget);
        if (options.confirm) data.set('confirm', '1');
        error.hidden = true;
        submit.disabled = true;
        progress.hidden = action !== 'upload';
        progress.removeAttribute('value');
        notice('');
        try {
            if (action === 'upload' && data.get('audio').size > session.max_bytes) {
                throw new Error('The file exceeds the configured upload limit.');
            }
            const result = action === 'upload' ? await upload(data, progress) : await request(action, {}, data);
            if (action === 'delete_track' && String(result.track) === playing?.track
                || action === 'delete_version' && data.get('version') === playing?.version) stopAudio();
            if (action !== 'login') notice(action === 'upload' ? 'Version uploaded.' : 'Changes saved.');
            await done(result);
        } catch (e) {
            error.textContent = e.message;
            error.hidden = false;
        } finally {
            submit.disabled = false;
            progress.hidden = true;
        }
    } }, controls, submit, progress, error);
}

function play(track, version, title, name) {
    const id = String(version);
    if (playing?.version !== id) {
        playing = { track: String(track), version: id };
        audio.src = endpoint('audio', { version });
        $('playing-title').textContent = title;
        $('playing-version').textContent = name;
        $('download').href = endpoint('audio', { version, download: 1 });
        $('player').hidden = false;
    }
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
    const filters = h('form', { class: 'filters panel', onsubmit: event => {
        event.preventDefault();
        const params = new URLSearchParams({ mode });
        for (const [key, val] of new FormData(event.currentTarget)) if (val) params.set(key, val);
        location.hash = '#library?' + params;
    } },
    field('Search', text('q', value('q'), { type: 'search', maxlength: 200, placeholder: 'Track or version' })),
    field('Author', select('author', [['','All authors'], ...authors.rows.map(name => [name,name])], value('author'))),
    field('Tags', text('tags', value('tags'), { maxlength: 512, placeholder: 'Comma-separated tags' })),
    field('From', text('after', value('after'), { type: 'date' })),
    field('Through', text('before', value('before'), { type: 'date' })),
    field('Minimum rating', select('rating', [['','Any rating'], ...[1,2,3,4,5].map(n => [n,n + ' / 5'])], value('rating'))),
    field('Sort', select('sort', [['','Newest'],['oldest','Oldest'],['rating','Highest rated'],['author','Author'],['title','Title'],['tags','Tags']], value('sort'))),
    h('label', { class: 'check' }, text('master','1',{ type: 'checkbox', checked: value('master') === '1' }), 'Master only'),
    h('button', { class: 'primary' }, 'Apply filters'), link('Clear', '#library?mode=' + mode));
    const create = panel('New track', form('create_track', 'Create track', [
        field('Title', text('title', '', { required: true, maxlength: 160 })),
        field('Description', area('description')),
    ], result => { location.hash = '#track/' + result.track; }));
    const rows = data.rows.map(row => h('tr', {},
        h('td', {}, row.version_id && button('Play', () => play(row.track_id,row.version_id,row.title,row.name), 'play')),
        h('td', {}, link(row.title, '#track/' + row.track_id), h('div', { class: 'muted' }, row.name || 'No versions'),
            row.version_id && row.master_id === row.version_id && badge('Master', 'master')),
        h('td', {}, row.username || '—'), h('td', {}, date(row.created_at)),
        h('td', {}, row.tags.map(tag => badge(tag.name))), h('td', {}, rating(row.average,row.votes))));
    return h('section', {},
        h('div', { class: 'heading' }, h('h1', {}, 'Library'), h('div', { class: 'tabs' },
            h('a', { href: toMode('tracks'), 'aria-current': mode === 'tracks' ? 'page' : null }, 'Tracks'),
            h('a', { href: toMode('versions'), 'aria-current': mode === 'versions' ? 'page' : null }, 'Versions'))),
        create, filters,
        rows.length ? h('div', { class: 'table-wrap' }, h('table', {},
            h('thead', {}, h('tr', {}, ['Playback','Track / Version','Author','Uploaded','Tags','Rating'].map(label => h('th', { scope: 'col' }, label)))),
            h('tbody', {}, rows))) : h('p', { class: 'empty' }, 'No matching ' + mode + '.'),
        pagination(data, '#library', query));
}

const actionLabels = {
    track_created: 'Created track', track_edited: 'Edited track', version_uploaded: 'Uploaded version',
    fork_created: 'Created fork', version_edited: 'Edited version', master_changed: 'Changed master',
    rating_added: 'Added rating', rating_edited: 'Edited rating', rating_deleted: 'Deleted rating',
    tag_added: 'Assigned tag', tag_removed: 'Removed tag', version_deleted: 'Deleted version', track_deleted: 'Deleted track',
};

function detailValue(value) {
    if (Array.isArray(value)) return value.map(detailValue).join(' → ');
    if (value && typeof value === 'object') return Object.entries(value).map(([key, val]) => key + ' ' + detailValue(val)).join(', ');
    return value === null || value === '' ? '—' : String(value);
}

async function activity(track, query) {
    const hash = '#activity' + (track ? '/' + track : '');
    const data = await request('activity', { ...Object.fromEntries(query), track });
    return h('section', {}, h('div', { class: 'heading' }, h('h1', {}, track ? 'Track activity' : 'Activity'),
        track && link('Back to track', '#track/' + track)),
    data.rows.length ? h('ol', { class: 'events' }, data.rows.map(row => h('li', { class: 'panel' },
        h('strong', {}, actionLabels[row.action] || row.action),
        h('div', {}, row.username, ' · ', row.action === 'track_deleted' ? row.title : link(row.title, '#track/' + row.track_id),
            row.version_name && ' · ' + row.version_name),
        h('time', { class: 'muted' }, date(row.created_at)),
        h('dl', {}, Object.entries(JSON.parse(row.details)).map(([key,val]) => [h('dt', {}, key),h('dd', {}, detailValue(val))])))))
        : h('p', { class: 'empty' }, 'No activity yet.'), pagination(data, hash, query));
}

async function render() {
    const requestId = ++revision;
    const [route, search = ''] = (location.hash.slice(1) || 'library').split('?');
    const [page, id = ''] = route.split('/');
    const query = new URLSearchParams(search);
    $('nav').hidden = !session?.user;
    $('identity').textContent = session?.user?.username || '';
    for (const item of $('nav').querySelectorAll('a')) {
        item.toggleAttribute('data-active', item.hash === (page === 'activity' ? '#activity' : '#library'));
    }
    try {
        let content;
        if (!session?.user) content = signIn();
        else if (page === 'track') content = trackView(await request('track', { track: id }), {
            user: session.user, maxBytes: session.max_bytes, form, play, request, render, libraryHash,
        });
        else if (page === 'activity') content = await activity(id, query);
        else {
            libraryHash = '#library' + (search ? '?' + search : '');
            content = await library(query);
        }
        if (requestId === revision) view.replaceChildren(content);
    } catch (error) {
        if (requestId === revision) view.replaceChildren(h('p', { class: 'error', role: 'alert' }, error.message));
    }
}

$('logout').addEventListener('click', async () => {
    try {
        await request('logout', {}, new FormData());
        stopAudio();
        session = await request('session');
        notice('');
        location.hash = '#library';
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
