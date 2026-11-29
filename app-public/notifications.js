import { date, h } from './ui.js';

function relativeDate(value) {
    const elapsed = Math.floor((Date.now() - new Date(value.replace(' ', 'T') + 'Z')) / 60000);
    if (elapsed < 1) return 'Just now';
    const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    if (elapsed < 60) return format.format(-elapsed, 'minute');
    if (elapsed < 1440) return format.format(-Math.floor(elapsed / 60), 'hour');
    if (elapsed < 10080) return format.format(-Math.floor(elapsed / 1440), 'day');
    return date(value);
}

export function notificationCenter(request, openTrack, mobileRoute) {
    const byId = id => document.getElementById('notification-' + id);
    const bell = byId('bell');
    const count = byId('count');
    const panel = byId('panel');
    const list = byId('list');
    const status = byId('status');
    const more = byId('more');
    const readAll = byId('read-all');
    const dropdown = panel.parentElement;
    let mobile = false;
    let user, timer, cursor, unreadCount = 0;
    let countRevision = 0;
    let listRevision = 0;
    let loading = false;
    let markingAll = false;

    function showCount(unread) {
        unreadCount = unread;
        count.hidden = unread === 0;
        count.textContent = unread > 99 ? '99+' : unread;
        bell.setAttribute('aria-label', unread ? `Notifications (${unread} unread)` : 'Notifications');
        readAll.disabled = !unread || markingAll;
        positionPanel();
    }

    function positionPanel() {
        if (mobile || panel.hidden) return;
        panel.style.removeProperty('--notification-offset');
        const { left } = panel.getBoundingClientRect();
        if (left < 12) panel.style.setProperty('--notification-offset', (left - 12) + 'px');
    }

    async function refreshCount() {
        clearTimeout(timer);
        if (!user || document.hidden) return;
        const revision = ++countRevision;
        try {
            const { unread } = await request('notification_count', { presentation: 'anonymous' });
            if (revision === countRevision) showCount(unread);
        } catch {
            // The next poll can recover a transient failure.
        }
        if (user && !document.hidden && revision === countRevision) timer = setTimeout(refreshCount, 30000);
    }

    function close() {
        panel.hidden = true;
        bell.setAttribute('aria-expanded', 'false');
        listRevision++;
        loading = false;
    }

    async function markRead(action, form) {
        const recipient = user;
        try {
            await request(action, { presentation: 'anonymous' }, form);
        } finally {
            if (user === recipient) refreshCount();
        }
    }

    function item(row) {
        const entry = h('li', { 'data-unread': row.read_at == null },
            h('a', {
                href: mobile ? '#listen/' + row.track_id : '#library?open=' + row.track_id,
                onclick: event => {
                    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    const form = new FormData();
                    form.set('id', row.id);
                    markRead('read_notification', form).catch(() => {});
                    close();
                    openTrack(row.track_id);
                },
            }, h('span', { class: 'notification-summary' },
                'New version of ', h('strong', {}, row.title)),
            row.version_name && h('span', { class: 'notification-preview' }, row.version_name),
            h('span', { class: 'notification-time', title: date(row.created_at) }, relativeDate(row.created_at))));
        return entry;
    }

    async function load(append = false) {
        if (loading) return;
        const revision = ++listRevision;
        loading = more.disabled = true;
        status.textContent = append ? '' : 'Loading…';
        try {
            const data = await request('notifications', { presentation: 'anonymous', ...(append && { before: cursor }) });
            if (revision !== listRevision) return;
            list.append(...data.rows.map(item));
            cursor = data.rows.at(-1)?.id;
            more.hidden = !data.more;
            status.textContent = list.children.length ? '' : 'No notifications yet';
        } catch {
            if (revision === listRevision) status.textContent = 'Could not load notifications.';
        } finally {
            if (revision === listRevision) loading = more.disabled = false;
        }
    }

    function reload() {
        listRevision++;
        loading = false;
        list.replaceChildren();
        more.hidden = true;
        load();
    }

    bell.addEventListener('click', () => {
        if (mobile) return mobileRoute();
        if (!panel.hidden) return close();
        panel.hidden = false;
        positionPanel();
        bell.setAttribute('aria-expanded', 'true');
        reload();
        refreshCount();
    });
    more.addEventListener('click', () => load(true));
    readAll.addEventListener('click', async () => {
        const recipient = user;
        markingAll = readAll.disabled = true;
        try {
            await markRead('read_all_notifications', new FormData());
            if (user === recipient && !panel.hidden) reload();
        } catch {
            if (user === recipient && !panel.hidden) status.textContent = 'Could not mark notifications as read.';
        } finally {
            if (user === recipient) {
                markingAll = false;
                readAll.disabled = !unreadCount;
            }
        }
    });
    document.addEventListener('click', event => {
        if (!mobile && !panel.hidden && !bell.parentElement.contains(event.target)) close();
    });
    document.addEventListener('keydown', event => {
        if (!mobile && event.key === 'Escape' && !panel.hidden) {
            close();
            bell.focus();
        }
    });
    window.addEventListener('resize', positionPanel);
    document.addEventListener('visibilitychange', refreshCount);

    return {
        present(onMobile, destination) {
            mobile = onMobile;
            if (destination) {
                destination.append(panel);
                panel.hidden = false;
                bell.setAttribute('aria-expanded', 'true');
                reload();
                refreshCount();
            } else if (panel.parentElement !== dropdown || (mobile && !panel.hidden)) {
                close();
                dropdown.append(panel);
            }
        },
        setUser(id) {
            if (user === id) return;
            user = id;
            countRevision++;
            markingAll = false;
            close();
            list.replaceChildren();
            showCount(0);
            refreshCount();
        },
    };
}
