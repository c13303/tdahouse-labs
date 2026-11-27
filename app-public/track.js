import { h, button, link, date, field, text, area, select, hiddenFields, badge, rating, panel } from './ui.js';
import { events } from './events.js';

function filePicker(maxBytes, suggest = () => {}) {
    const file = text('audio', '', { type: 'file', accept: '.mp3,audio/mpeg', required: true });
    const label = h('p', { class: 'file-status', role: 'status' });
    const remove = button('Remove file', () => {
        file.value = '';
        refresh();
    });
    const refresh = () => {
        const selected = file.files[0];
        label.textContent = selected ? selected.name + ' · ' + (selected.size / 1048576).toFixed(2) + ' MiB' : '';
        remove.hidden = !selected;
        if (selected) suggest(selected.name.replace(/\.mp3$/i, ''));
    };
    file.addEventListener('change', refresh);
    refresh();
    return h('div', { class: 'drop',
        ondragover: event => {
            event.preventDefault();
            event.currentTarget.classList.add('dragging');
        },
        ondragleave: event => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.classList.remove('dragging');
        },
        ondrop: event => {
            event.preventDefault();
            event.currentTarget.classList.remove('dragging');
            if (event.dataTransfer.files.length === 1) {
                file.files = event.dataTransfer.files;
                refresh();
            } else label.textContent = 'Drop one MP3 file.';
        },
    }, h('strong', {}, 'Drag & drop an MP3 here'), field('Choose file', file),
    h('span', { class: 'meta' }, 'Limit ' + Number((maxBytes / 1048576).toFixed(2)) + ' MiB'), label, remove);
}

const nameInput = (value = '') => text('name', value, { required: true, maxlength: 160, placeholder: 'e.g. V5, mix2' });

export function createView(ctx) {
    const title = text('title', '', { required: true, maxlength: 160 });
    let suggested = '';
    const drop = filePicker(ctx.maxBytes, value => {
        if (title.value === '' || title.value === suggested) title.value = value.slice(0, 160);
        suggested = value.slice(0, 160);
    });
    const create = ctx.form('create_with_audio', 'Create track', [
        drop,
        h('div', { class: 'upload-fields' },
            field('Track title', title), field('Track description', area('description')),
            field('Initial version name', nameInput('V1')), field('Version description', area('version_description')),
            field('Tags', text('tags', '', { maxlength: 512, placeholder: 'Comma-separated tags' }))),
    ], result => { location.hash = '#track/' + result.track; }, { className: 'upload-form' });
    return h('section', { class: 'workspace' },
        h('div', { class: 'main-workspace' }, link('Back to library', ctx.libraryHash),
            h('h1', {}, 'New track'), panel('First MP3', create)),
        h('aside', { class: 'sidebar' }, panel('Version tree', h('p', {}, 'The first MP3 becomes V1 and the initial master.'))));
}

function versionTree(versions, selected, master, choose) {
    const byParent = new Map();
    for (const v of versions) {
        if (!byParent.has(v.parent_id)) byParent.set(v.parent_id, []);
        byParent.get(v.parent_id).push(v);
    }
    const root = h('ul', { class: 'tree' });
    const stack = [[root, byParent.get(null) || []]];
    while (stack.length) {
        const [list, items] = stack.pop();
        for (const version of items) {
            const isMaster = version.id === master;
            const selectedHere = version.id === selected;
            const kids = byParent.get(version.id) || [];
            const nested = kids.length > 0 && h('ul', { class: kids.length > 1 ? 'branch' : 'continuation' });
            const node = h('button', { type: 'button', class: 'tree-node' + (isMaster ? ' tree-master' : ''),
                'aria-pressed': String(selectedHere), onclick: () => choose(version.id) },
            h('strong', {}, version.name), isMaster && badge('Master', 'master'),
            !!version.deleted && badge('Deleted', 'deleted-badge'),
            h('small', {}, version.username, ' · ', date(version.created_at)));
            list.append(h('li', {}, node, nested));
            if (nested) stack.push([nested, kids]);
        }
    }
    return root;
}

function ratingsPanel(votes, track, version, ctx, refresh) {
    if (!version) return h('p', { class: 'empty' }, 'Select a version to view ratings.');
    if (version.deleted) return h('p', { class: 'empty' }, 'This version has been deleted.');
    const own = votes.find(vote => vote.user_id === ctx.user.id);
    const average = votes.length ? votes.reduce((sum, vote) => sum + Number(vote.score), 0) / votes.length : 0;
    const stars = Math.round(average);
    const keys = () => hiddenFields({ track: track.id, version: version.id });
    return [
        h('div', { class: 'score' }, h('span', { 'aria-hidden': 'true' }, '★'.repeat(stars) + '☆'.repeat(5 - stars)), rating(average, votes.length)),
        h('div', { class: 'votes' }, votes.map(vote => h('article', { class: 'vote' },
            h('strong', {}, vote.username, ' · ', vote.score + ' / 5'), vote.comment && h('p', {}, vote.comment)))),
        ctx.form('rate', own ? 'Update rating' : 'Save rating', [
            keys(), field('Rating', select('score', [1,2,3,4,5].map(n => [n,n + ' / 5']), own?.score || 5)),
            field('Comment', area('comment', own?.comment, 4000)),
        ], refresh, { className: 'form ratings-form' }),
        own && ctx.form('unrate', 'Delete my rating', keys(), refresh,
            { inline: true, danger: true, confirm: 'Delete your rating and comment?' }),
    ];
}

function inspector(track, version, versions, votes, ctx, fork, refresh) {
    if (!version) return h('p', { class: 'empty' }, 'Upload an MP3 to start the version tree.');
    const parent = versions.find(v => v.id === version.parent_id);
    const master = track.master_id === version.id;
    const canDelete = ctx.user.role === 'admin' || ctx.user.id === version.author;
    const alternatives = versions.filter(v => !v.deleted && v.id !== version.id);
    const keys = () => hiddenFields({ track: track.id, version: version.id });
    const edit = ctx.form('edit_version', 'Save version', [
        keys(), field('Version name', nameInput(version.name)),
        field('Description', area('description', version.description)),
    ], async () => {
        edit.hidden = true;
        await refresh();
    });
    edit.hidden = true;
    const remove = canDelete && ctx.form('delete_version', 'Confirm deletion', [
        keys(), master && alternatives.length > 0 && field('Replacement master',
            select('replacement', [['','Choose a version'], ...alternatives.map(v => [v.id,v.name])])),
    ], refresh, { confirm: 'Delete this version and its original MP3?', danger: true });
    if (remove) remove.hidden = true;
    return [
        h('dl', { class: 'version-facts' }, [
            ['Name', version.name], ['Author', version.username], ['Uploaded', date(version.created_at)],
            ['Parent', parent?.name || '—'], ['Duration', ctx.player.duration(version.id)],
            ['Status', master ? badge('Master', 'master') : version.deleted ? 'Deleted' : 'Playable'],
            ['Rating', rating(votes.reduce((sum, vote) => sum + Number(vote.score), 0) / votes.length, votes.length)],
            ['Description', version.description || '—'],
        ].map(([key, value]) => [h('dt', {}, key), h('dd', {}, value)])),
        !version.deleted && h('div', { class: 'inspector-actions' },
            button('Play', () => ctx.player.play(track.id, version.id, track.title, version.name)),
            link('Download', ctx.download(version.id)),
            !master && ctx.form('master', 'Make master', keys(), refresh, { inline: true }),
            button('Create fork', fork),
            button('Edit version', () => {
                edit.hidden = !edit.hidden;
                if (!edit.hidden) edit.querySelector('[name=name]').focus();
            }),
            remove && button('Delete version', () => { remove.hidden = !remove.hidden; }, 'danger')),
        !version.deleted && edit, !version.deleted && remove,
    ];
}

export function trackView(initial, ctx) {
    let data = initial;
    let selected = data.track.master_id ?? data.versions.find(v => !v.deleted)?.id ?? data.versions[0]?.id;
    const title = h('h1');
    const meta = h('p', { class: 'meta' });
    const tags = h('div', { class: 'tags' });
    const description = h('p', { class: 'description' });
    const tree = h('div', { class: 'tree-scroll' });
    const summary = h('div', { class: 'inspector' });
    const comments = h('div');
    const recent = h('div');
    const playerName = h('span');
    const treeCount = h('span', { class: 'tree-count' });
    const trackId = data.track.id;
    const trackLink = '#activity/' + trackId;
    const current = () => data.versions.find(v => v.id === selected);
    const activePlayer = ctx.player.controls(() => {
        const v = current();
        return v && !v.deleted ? { track: trackId, version: v.id, title: data.track.title, name: v.name } : null;
    });
    const parent = select('parent', []);
    const uploadName = nameInput();
    const refresh = () => element.isConnected && ctx.render();
    const upload = ctx.form('upload', 'Upload version', [
        hiddenFields({ track: trackId }), filePicker(ctx.maxBytes),
        h('div', { class: 'upload-fields' },
            field('Version name', uploadName), field('Version description', area('description')),
            h('div', { class: 'upload-options' }, field('Parent version', parent),
                h('label', { class: 'check' }, text('make_master','1',{ type: 'checkbox' }), 'Set as master'))),
    ], async result => {
        selected = result.version;
        uploaded = true;
        upload.reset();
        upload.querySelector('[type=file]').dispatchEvent(new Event('change'));
        await refresh();
    }, { className: 'upload-form' });
    const titleInput = text('title', data.track.title, { maxlength: 160, required: true });
    const descriptionInput = area('description', data.track.description);
    const tagInput = text('tag', '', { required: true, maxlength: 64, list: 'tag-suggestions', placeholder: 'Add tag' });
    const tagSuggestions = h('datalist', { id: 'tag-suggestions' });
    let suggestTimer;
    for (const event of ['focus', 'input']) tagInput.addEventListener(event, () => {
        clearTimeout(suggestTimer);
        const query = tagInput.value;
        suggestTimer = setTimeout(async () => {
            try {
                const result = await ctx.request('tags', { q: query });
                if (tagInput.value === query) tagSuggestions.replaceChildren(...result.rows.map(tag => h('option', { value: tag })));
            } catch { tagSuggestions.replaceChildren(); }
        }, 150);
    });
    const tagForm = ctx.form('add_tag', 'Add', [hiddenFields({ track: trackId }), tagInput, tagSuggestions], async () => {
        tagInput.value = '';
        await refresh();
    }, { inline: true });
    const removeTrack = ctx.form('delete_track', 'Delete track', hiddenFields({ track: trackId }),
        () => { location.hash = ctx.libraryHash; }, { inline: true, danger: true, confirm: 'Delete this track and all its audio files?' });

    const element = h('section', { class: 'workspace' },
        h('div', { class: 'main-workspace' },
            h('div', { class: 'actions breadcrumbs' }, link('Back to library', ctx.libraryHash), link('Track activity', trackLink)),
            h('header', { class: 'track-heading' }, title, meta, h('div', { class: 'tag-line' }, tags, tagForm), description),
            panel('Upload new version', upload),
            h('div', { class: 'work-row' },
                panel('Track metadata', h('div', { class: 'metadata-controls' }, ctx.form('edit_track', 'Save track', [
                    hiddenFields({ track: trackId }), field('Title', titleInput), field('Description', descriptionInput),
                ], refresh, { className: 'form metadata-form' }), removeTrack)),
                panel(h('span', {}, 'Audio player', playerName), activePlayer)),
            h('div', { class: 'work-row' },
                panel('Ratings & comments', comments),
                panel('Activity / history', [link('View full activity', trackLink), recent]))),
        h('aside', { class: 'sidebar' },
            panel('Version tree', [treeCount, tree], 'tree-panel'),
            panel('Selected version', summary)));

    let inspectorKey, ratingsKey, uploaded = false;
    function repaint(selectParent = false) {
        const { track, versions, ratings } = data;
        const v = current();
        const votes = ratings.filter(vote => vote.version_id === selected);
        const playable = versions.filter(item => !item.deleted);
        const previousParent = Number(parent.value);
        const preferred = !selectParent && playable.some(item => item.id === previousParent) ? previousParent
            : v && !v.deleted ? v.id : track.master_id ?? playable[0]?.id;
        parent.replaceChildren(...(playable.length ? playable.map(item =>
            h('option', { value: item.id, selected: item.id === preferred }, item.name + (item.id === track.master_id ? ' (MASTER)' : '')))
            : [h('option', { value: '' }, 'First version')]));
        const scroll = tree.scrollTop;
        const focusedNode = tree.contains(document.activeElement);
        const branches = new Map();
        for (const item of versions) branches.set(item.parent_id, (branches.get(item.parent_id) || 0) + 1);
        const forks = [...branches.values()].filter(count => count > 1).length;
        treeCount.textContent = versions.length + ' versions · ' + forks + (forks === 1 ? ' fork' : ' forks');
        tree.replaceChildren(versions.length ? versionTree(versions, selected, track.master_id, id => {
            selected = id;
            repaint(true);
        }) : h('p', { class: 'empty' }, 'No versions yet.'));
        tree.scrollTop = scroll;
        if (focusedNode) tree.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
        playerName.textContent = v ? ' / ' + v.name + (track.master_id === v.id ? ' · MASTER' : '') : '';
        const nextInspector = JSON.stringify([v, track.master_id, votes, versions.map(item => [item.id, item.name, item.deleted])]);
        if (inspectorKey !== nextInspector) {
            summary.replaceChildren(...[inspector(track, v, versions, votes, ctx, () => {
                parent.value = v.id;
                uploadName.focus();
            }, refresh)].flat().filter(value => value != null && value !== false));
            inspectorKey = nextInspector;
        }
        const nextRatings = JSON.stringify([v?.id, v?.deleted, votes]);
        if (ratingsKey !== nextRatings) {
            comments.replaceChildren(...[ratingsPanel(votes, track, v, ctx, refresh)].flat().filter(value => value != null && value !== false));
            ratingsKey = nextRatings;
        }
        ctx.player.sync();
    }

    function update(next, initial = false) {
        const previous = data.track;
        data = next;
        const { track } = data;
        if (!current()) selected = track.master_id ?? data.versions[0]?.id;
        if (titleInput.value === previous.title) titleInput.value = track.title;
        if (descriptionInput.value === previous.description) descriptionInput.value = track.description;
        title.textContent = track.title;
        meta.textContent = 'Created by ' + track.username + ' · ' + date(track.created_at) + ' · Last activity ' + date(track.updated_at);
        description.textContent = track.description;
        description.hidden = !track.description;
        tags.replaceChildren(...data.tags.map(tag => h('span', { class: 'tag' }, tag.name,
            ctx.form('remove_tag', '×', hiddenFields({ track: trackId, tag_id: tag.id }), refresh,
                { inline: true, submitLabel: 'Remove tag ' + tag.name }))));
        removeTrack.hidden = !(ctx.user.role === 'admin' || ctx.user.id === track.creator && !data.has_other_contributions);
        recent.replaceChildren(events(data.recent || [], true));
        repaint(initial || uploaded);
        uploaded = false;
    }
    update(initial, true);
    return { id: String(trackId), element, update };
}
