import { h, button, area, date, hiddenFields } from './ui.js';

export function discussionView(track, {user, canReview, form, request, onCount, pageScroll = false}) {
    const heading = h('h3', { tabindex: -1 }, 'Discussion');
    const older = button('Load older messages', () => load(true), 'thread-link');
    older.hidden = true;
    const history = h('div', { class: 'thread-history', tabindex: 0, 'aria-label': 'Discussion history' });
    const list = h('div');
    const empty = h('p', { class: 'empty' }, 'No messages yet.');
    const status = h('p', { class: 'thread-status', role: 'status' });
    const message = area('message', '', 4000);
    message.required = true;
    message.setAttribute('aria-label', 'Message');
    message.placeholder = 'Write a message about this track…';
    const [replyTo] = hiddenFields({ reply_to: '' });
    const reference = h('span');
    const reply = h('div', { class: 'thread-reply', hidden: true }, reference,
        button('Cancel reply', () => { clearReply(); message.focus({ preventScroll: true }); }, 'thread-link'));
    const entries = new Map();
    let revision = 0;
    let beforeMessage;
    const composer = form('post_message', 'Send', [hiddenFields({ track }), replyTo, reply, message], result => {
        accept(result);
        if (message.value === sentText) message.value = '';
        if (replyTo.value === sentReply) clearReply();
        history.scrollTop = history.scrollHeight;
        if (document.activeElement === document.body) message.focus({ preventScroll: true });
    }, { className: 'thread-composer' });
    let sentText, sentReply;
    composer.addEventListener('submit', () => {
        sentText = message.value;
        sentReply = replyTo.value;
    }, {capture: true});
    const refresh = button('Refresh', () => load(), 'thread-link');
    const element = h('section', { class: 'thread-column', 'aria-label': 'Discussion' },
        h('header', { class: 'thread-heading' }, heading, refresh),
        history, status, canReview && composer);
    history.append(older, empty, list);
    empty.hidden = true;

    function clearReply() {
        replyTo.value = '';
        reply.hidden = true;
    }

    function quotation(row) {
        if (row.reply_deleted) return 'Reply to a deleted message';
        return row.reply_author + ' · ' + row.reply_excerpt;
    }

    function renderMessage(row) {
        const keys = {track, message_id: row.id};
        const own = Number(row.author_id) === Number(user.id);
        const quote = h('blockquote', { class: 'thread-quote', hidden: !row.reply_to_id },
            row.reply_to_id && quotation(row));
        const body = h('p', { class: 'thread-text' }, row.message);
        const editBox = h('div', { hidden: true });
        const edit = button('Edit', () => {
            if (!editBox.hidden) return;
            const input = area('message', row.message, 4000);
            input.required = true;
            input.setAttribute('aria-label', 'Edit message');
            editBox.replaceChildren(form('edit_message', 'Save', [hiddenFields(keys), input], result => {
                const focused = editBox.contains(document.activeElement) || document.activeElement === document.body;
                accept(result);
                if (focused) entries.get(row.id)?.node.querySelector('[data-edit]').focus({ preventScroll: true });
            }, { className: 'thread-composer' }), button('Cancel edit', () => {
                editBox.hidden = true;
                body.hidden = false;
                edit.focus({ preventScroll: true });
            }, 'thread-link'));
            body.hidden = true;
            editBox.hidden = false;
            input.focus({ preventScroll: !pageScroll });
        }, 'thread-link');
        edit.dataset.edit = '';
        const actions = canReview && h('div', { class: 'thread-actions' }, button('Reply', () => {
            replyTo.value = row.id;
            reference.textContent = 'Replying to ' + row.username + ' · ' + row.message.slice(0, 120);
            reply.hidden = false;
            message.focus({ preventScroll: !pageScroll });
        }, 'thread-link'), own && edit,
        (own || user.role === 'admin') && form('delete_message', 'Delete', hiddenFields(keys),
            result => { accept(result); heading.focus({ preventScroll: true }); },
            { inline: true, confirm: 'Delete this message?' }));
        const node = h('article', { class: 'thread-message', 'data-message-id': row.id },
            h('header', {}, h('strong', {}, row.username), h('span', { class: 'meta' },
                h('time', { datetime: row.created_at.replace(' ', 'T') + 'Z' }, date(row.created_at)),
                row.master_name && ' · ' + row.master_name, row.updated_at && ' · Edited')),
            quote, body, editBox, actions);
        return {row, node, quote};
    }

    function accept(result) {
        ++revision;
        older.disabled = refresh.disabled = false;
        status.textContent = '';
        onCount(result);
        const current = entries.get(result.message_id);
        if (result.message) {
            const next = renderMessage(result.message);
            if (current) current.node.replaceWith(next.node);
            else list.append(next.node);
            entries.set(next.row.id, next);
        } else {
            current?.node.remove();
            entries.delete(result.message_id);
        }
        for (const entry of entries.values()) {
            if (entry.row.reply_to_id !== result.message_id) continue;
            entry.row.reply_deleted = !result.message;
            entry.row.reply_excerpt = result.message?.message.slice(0, 120);
            entry.quote.textContent = quotation(entry.row);
        }
        if (!result.message && replyTo.value === String(result.message_id)) clearReply();
        empty.hidden = entries.size > 0;
    }

    async function load(previous = false) {
        const token = ++revision;
        const params = {track};
        if (previous) params.before_message = beforeMessage;
        refresh.disabled = older.disabled = true;
        status.textContent = 'Loading messages…';
        try {
            const data = await request('track_messages', params);
            if (token !== revision || !element.isConnected) return;
            const first = list.firstElementChild;
            const origin = first?.offsetTop;
            const scroll = history.scrollTop;
            if (!previous) {
                entries.clear();
                list.replaceChildren();
            }
            const nodes = [];
            for (const row of data.rows) {
                const entry = renderMessage(row);
                entries.set(row.id, entry);
                nodes.push(entry.node);
            }
            if (previous) list.prepend(...nodes);
            else list.append(...nodes);
            beforeMessage = data.rows[0]?.id;
            older.hidden = !data.more;
            empty.hidden = entries.size > 0;
            onCount(data);
            history.scrollTop = previous && first ? scroll + first.offsetTop - origin : history.scrollHeight;
            status.textContent = '';
        } catch (error) {
            if (token === revision) status.textContent = error.message;
        } finally {
            if (token === revision) refresh.disabled = older.disabled = false;
        }
    }
    return { element, load, focus: () => heading.focus({ preventScroll: true }) };
}
