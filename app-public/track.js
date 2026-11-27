import { h, button, link, date, field, text, area, select, hiddenFields, badge, rating, panel } from './ui.js';

function versionForm(version = {}) {
    return [
        field('Version name', text('name', version.name, { required: true, maxlength: 160 })),
        field('Description', area('description', version.description)),
    ];
}

function uploadForm(track, versions, ctx) {
    const file = text('audio', '', { type: 'file', accept: '.mp3,audio/mpeg', required: true });
    const drop = h('label', { class: 'drop',
        ondragover: event => event.preventDefault(),
        ondrop: event => {
            event.preventDefault();
            if (event.dataTransfer.files.length === 1) file.files = event.dataTransfer.files;
        },
    }, 'Drop an MP3 here or choose a file', file);
    const parent = select('parent', versions.length
        ? versions.map(v => [v.id, v.name + ' (#' + v.id + ')']) : [['','First version']], track.master_id);
    const details = panel('Upload version', ctx.form('upload', 'Upload MP3', [
        hiddenFields({ track: track.id }), field('Parent', parent), ...versionForm(), drop,
        h('p', { class: 'muted' }, 'Upload limit: ' + Number((ctx.maxBytes / 1048576).toFixed(2)) + ' MiB'),
    ]));
    details.id = 'upload-version';
    return { details, choose: id => {
        parent.value = id;
        details.open = true;
        details.scrollIntoView({ block: 'nearest' });
        details.querySelector('[name=name]').focus();
    } };
}

function versionCard(track, version, ratings, versions, ctx, chooseParent) {
    const { user, form, play } = ctx;
    const target = hiddenFields({ track: track.id, version: version.id });
    const keys = () => target.map(el => el.cloneNode());
    const master = track.master_id === version.id;
    const deleted = Number(version.deleted) === 1;
    const average = ratings.reduce((sum, vote) => sum + Number(vote.score), 0) / ratings.length;
    const header = h('div', { class: 'version-head' },
        !deleted && button('Play', () => play(track.id,version.id,track.title,version.name), 'play'),
        h('strong', {}, version.name), master && badge('Master','master'), deleted && badge('Deleted'),
        h('span', { class: 'meta' }, version.username, ' · ', date(version.created_at)),
        !deleted && h('span', { class: 'score' }, rating(average, ratings.length)));
    if (deleted) return h('article', { class: 'version deleted' }, header);
    const ownRating = ratings.find(vote => vote.user_id === user.id);
    const canDelete = user.role === 'admin' || user.id === version.author;
    const others = versions.filter(alt => alt.id !== version.id);
    const ratingPanel = panel('Ratings and comments', [
        ratings.map(vote => h('article', { class: 'vote' },
            h('strong', {}, vote.username, ' · ', vote.score + ' / 5'), vote.comment && h('p', {}, vote.comment))),
        form('rate', ownRating ? 'Update my rating' : 'Save rating', [
            keys(), field('Rating', select('score', [1,2,3,4,5].map(n => [n,n + ' / 5']), ownRating?.score || 5)),
            field('Comment', area('comment', ownRating?.comment, 4000)),
        ]),
        ownRating && form('unrate', 'Delete my rating', keys(), undefined,
            { danger: true, confirm: 'Delete your rating and comment?' }),
    ]);
    return h('article', { class: 'version' }, header,
        version.description && h('p', { class: 'description' }, version.description),
        h('div', { class: 'actions' }, button('Upload from here', () => chooseParent(version.id)),
            !master && form('master', 'Make master', keys(), undefined, { inline: true })),
        ratingPanel,
        panel('Edit version', form('edit_version', 'Save version', [keys(), ...versionForm(version)])),
        canDelete && panel('Delete version', form('delete_version', 'Delete version', [
            keys(),
            master && others.length > 0 && field('Replacement master',
                select('replacement', [['','Choose a version'], ...others.map(v => [v.id,v.name + ' (#' + v.id + ')'])])),
        ], undefined, { danger: true, confirm: 'Delete this version and its original MP3?' })));
}

function tagEditor(track, tags, ctx) {
    const suggestions = h('datalist', { id: 'tag-suggestions' });
    let timer;
    const name = text('tag','', { required: true, maxlength: 64, list: 'tag-suggestions',
        oninput: event => update(event.target.value), onfocus: event => update(event.target.value) });
    function update(query) {
        clearTimeout(timer);
        timer = setTimeout(async () => {
            try {
                const result = await ctx.request('tags', { q: query });
                if (name.value === query) suggestions.replaceChildren(...result.rows.map(tag => h('option', { value: tag })));
            } catch {
                suggestions.replaceChildren();
            }
        }, 150);
    }
    return panel('Manage tags', [
        h('div', { class: 'actions' }, tags.map(tag => ctx.form('remove_tag', 'Remove ' + tag.name,
            hiddenFields({ track: track.id, tag_id: tag.id }), undefined, { inline: true }))),
        ctx.form('add_tag', 'Assign tag', [hiddenFields({ track: track.id }), suggestions, field('Tag', name)]),
    ]);
}

export function trackView(data, ctx) {
    const { track, versions, ratings, tags } = data;
    const playable = versions.filter(v => Number(v.deleted) === 0);
    const upload = uploadForm(track, playable, ctx);
    const roots = h('ul', { class: 'tree' });
    const nodes = new Map();
    const votes = new Map();
    for (const vote of ratings) {
        if (!votes.has(vote.version_id)) votes.set(vote.version_id, []);
        votes.get(vote.version_id).push(vote);
    }
    for (const version of versions) {
        const children = h('ul', {});
        const node = h('li', {}, versionCard(track, version, votes.get(version.id) || [], playable, ctx, upload.choose), children);
        nodes.set(version.id, children);
        (nodes.get(version.parent_id) || roots).append(node);
    }
    const canDelete = ctx.user.role === 'admin' || ctx.user.id === track.creator && !data.has_other_contributions;
    return h('section', {},
        h('div', { class: 'actions' }, link('Back to library', ctx.libraryHash), link('Track activity', '#activity/' + track.id)),
        h('h1', {}, track.title),
        h('p', { class: 'meta' }, 'Created by ', track.username, ' · ', date(track.created_at), ' · Last activity ', date(track.updated_at)),
        track.description && h('p', { class: 'description' }, track.description),
        h('div', { class: 'tags' }, tags.map(tag => badge(tag.name))),
        panel('Edit track', ctx.form('edit_track', 'Save track', [
            hiddenFields({ track: track.id }), field('Title', text('title', track.title, { maxlength: 160, required: true })),
            field('Description', area('description', track.description)),
        ])),
        tagEditor(track, tags, ctx),
        upload.details,
        h('h2', {}, 'Version tree'),
        versions.length ? roots : h('p', { class: 'empty' }, 'Upload the first MP3 to start the version tree.'),
        canDelete && panel('Delete track', ctx.form('delete_track', 'Delete track', hiddenFields({ track: track.id }),
            () => { location.hash = ctx.libraryHash; }, { danger: true, confirm: 'Delete this track and all its audio files?' })));
}
