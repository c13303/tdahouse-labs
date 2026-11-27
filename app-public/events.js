import { h, link, date } from './ui.js';

const actionLabels = {
    track_created: 'Created track', track_edited: 'Edited track', version_uploaded: 'Uploaded version',
    fork_created: 'Created fork', version_edited: 'Edited version', master_changed: 'Changed master',
    rating_added: 'Added rating', rating_edited: 'Edited rating', rating_deleted: 'Deleted rating',
    message_posted: 'Posted discussion message', message_edited: 'Edited discussion message', message_deleted: 'Deleted discussion message',
    artwork_updated: 'Updated artwork', artwork_removed: 'Removed artwork',
    tag_added: 'Assigned tag', tag_removed: 'Removed tag', version_deleted: 'Deleted version', track_deleted: 'Deleted track',
    track_disabled: 'Disabled track', track_enabled: 'Enabled track',
};

function detailValue(value) {
    if (Array.isArray(value)) return value.map(detailValue).join(' → ');
    if (value && typeof value === 'object') return Object.entries(value).map(([key, val]) => key + ' ' + detailValue(val)).join(', ');
    return value === null || value === '' ? '—' : String(value);
}

export function events(rows, compact = false) {
    if (!rows.length) return h('p', { class: 'empty' }, 'No activity yet.');
    return h('ol', { class: 'events' + (compact ? ' recent' : '') }, rows.map(row => h('li', {},
        h('strong', {}, actionLabels[row.action] || row.action, row.version_name && ' · ' + row.version_name),
        h('div', { class: 'meta' }, row.username, ' · ', h('time', {}, date(row.created_at)),
            !compact && ' · ', !compact && (Number(row.track_deleted) ? row.title : link(row.title, '#track/' + row.track_id))),
        !compact && h('dl', {}, Object.entries(JSON.parse(row.details)).map(([key, val]) => [
            h('dt', {}, key), h('dd', {}, detailValue(val)),
        ])))));
}
