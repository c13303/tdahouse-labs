import { h, button, link, field, select, text, badge, rating, tagInput, hiddenFields, libraryTagHref, disabledTracksFilter } from './ui.js';
import { discussionView } from './discussion.js';
import { timecode } from './player.js';

const $ = id => document.getElementById(id);
export const mobileViewport = matchMedia('(max-width: 768px)');
const pageNumber = query => Math.max(1, Math.min(100000, Number.parseInt(query.get('page'), 10) || 1));
const playbackItem = row => ({
    track: String(row.track_id), version: String(row.version_id), title: row.title,
    name: row.name, author: row.username, artwork: row.artwork, tags: row.tags,
});
const tagLinks = (tags, query) => h('div', { class: 'mobile-tags' },
    tags.map(tag => h('a', { class: 'badge catalog-tag', href: libraryTagHref(query, tag.name) }, tag.name)));

function artwork(id, revision, url, className) {
    return h('span', { class: className, 'aria-hidden': 'true' },
        revision && h('img', { alt: '', src: url(id, revision), loading: 'lazy' }));
}

export function mobileApp({ request, artworkUrl, audio, current, play, notice, render }) {
    const scrollPositions = new Map();
    const vinyl = $('vinyl');
    let libraryHash = '#library';
    let scrollHash;
    let catalog;
    let queue;
    let lastUser;
    let navigating = false;
    let mobileAutoplay = true;
    let published;
    let miniArtworkKey;
    let metadataRequest;
    const defaultScrollRestoration = history.scrollRestoration;
    let mediaEnabled = false;
    let queueLookup;

    function open(hash) {
        if (location.hash === hash) return;
        history.pushState({ mobileBack: true }, '', hash);
        notice('');
        render();
    }

    function back() {
        if (history.state?.mobileBack) history.back();
        else {
            history.replaceState(null, '', libraryHash);
            render();
        }
    }

    const backButton = () => button('‹', back, 'mobile-back');
    const headerBack = backButton();
    headerBack.setAttribute('aria-label', 'Back');
    document.querySelector('.top').prepend(headerBack);
    const openPlayer = button('', () => open('#now-playing'), 'mini-open');
    openPlayer.setAttribute('aria-label', 'Open Now Playing');
    const miniArtwork = h('span', { class: 'mini-artwork', 'aria-hidden': 'true' });
    const miniTitle = h('strong');
    const miniVersion = h('span');
    openPlayer.append(h('span', { 'aria-hidden': 'true' }, '⌃'), miniArtwork,
        h('span', { class: 'mini-label' }, miniTitle, miniVersion));
    const progress = h('progress', { max: 1, value: 0, 'aria-label': 'Playback progress' });
    const toggle = () => {
        if (!current()) return;
        if (audio.paused) audio.play().catch(() => notice('The audio could not be played.'));
        else audio.pause();
    };
    const miniPlay = button('▶', toggle, 'mobile-play');
    const miniNext = button('', () => step(1), 'mobile-skip');
    miniNext.setAttribute('aria-label', 'Next track');
    const mini = h('div', { class: 'mobile-mini', hidden: true }, progress, openPlayer, miniPlay, miniNext);
    mini.addEventListener('click', event => {
        if (!event.target.closest('button')) open('#now-playing');
    });
    $('player').append(mini);

    const previous = button('', () => step(-1), 'mobile-skip mobile-previous');
    previous.setAttribute('aria-label', 'Previous track');
    const next = button('', () => step(1), 'mobile-skip');
    next.setAttribute('aria-label', 'Next track');
    const fullPlay = button('▶', toggle, 'mobile-play');
    const seek = h('input', { type: 'range', min: 0, max: 0, step: 'any', 'aria-label': 'Playback position',
        oninput: () => { audio.currentTime = Number(seek.value); } });
    const elapsed = h('span');
    const duration = h('span');
    const autoplay = h('input', { type: 'checkbox', checked: true, onchange: () => { mobileAutoplay = autoplay.checked; } });
    const disc = h('div', { class: 'mobile-disc' });
    const fullTitle = h('h1');
    const fullVersion = h('p');
    const fullAuthor = h('p');
    const fullTags = h('div');
    const collapse = backButton();
    collapse.textContent = '⌄';
    collapse.setAttribute('aria-label', 'Collapse Now Playing');
    const full = h('section', { class: 'mobile-now' },
        h('header', {}, collapse, h('h2', {}, 'Now Playing')),
        disc, fullTitle, fullVersion, fullAuthor, fullTags,
        h('div', { class: 'mobile-timeline' }, seek, h('div', {}, elapsed, duration)),
        h('div', { class: 'mobile-transport' }, previous, fullPlay, next),
        h('label', { class: 'mobile-autoplay' }, 'Autoplay', autoplay));

    function makePage(query, data) {
        return { query, rows: data.rows.filter(row => row.version_id).map(playbackItem), more: data.more };
    }

    const fetchPage = query => request('library', { ...Object.fromEntries(query), presentation: 'mobile', master: 1 });
    function start(row, page = catalog) {
        const item = playbackItem(row);
        const sameQueue = queue?.track === item.track && queue.query.toString() === page?.query.toString();
        if (current()?.version !== item.version || !sameQueue) setQueue(item, page);
        play(item, true);
        getQueuePage();
        sync();
    }

    function setQueue(item, page) {
        const index = page?.rows.findIndex(entry => entry.track === item.track) ?? -1;
        queue = index >= 0 ? { ...page, index, track: item.track } : {
            query: page?.query ?? new URLSearchParams(libraryHash.split('?')[1]),
            rows: [], index: -1, more: true, track: item.track,
        };
    }

    function getQueuePage() {
        if (!queue || queue.index >= 0 || queue.loaded || queueLookup?.origin === queue) return;
        const origin = queue;
        const result = fetchPage(origin.query).then(data => makePage(origin.query, data));
        queueLookup = { origin, result };
        result.then(page => {
            if (queue !== origin || navigating) return;
            const index = page.rows.findIndex(item => item.track === origin.track);
            queue = { ...page, track: origin.track, index, loaded: true };
            sync();
        }).catch(() => {}).finally(() => {
            if (queueLookup?.origin === origin) queueLookup = null;
        });
    }

    function canStep(direction) {
        if (!queue || String(queue.track) !== current()?.track) return false;
        const page = pageNumber(queue.query);
        if (queue.index < 0) return direction > 0 && (!queue.loaded || !!queue.rows.length || queue.more);
        return !!queue.rows[queue.index + direction] || (direction < 0 ? page > 1 : queue.more);
    }

    async function step(direction) {
        if (navigating || !canStep(direction)) return;
        const origin = queue;
        const version = current()?.version;
        let page = origin;
        let index = origin.index + direction;
        navigating = true;
        try {
            if (origin.index < 0) {
                if (!origin.loaded) {
                    page = queueLookup?.origin === origin ? await queueLookup.result
                        : makePage(origin.query, await fetchPage(origin.query));
                }
                if (queue !== origin || current()?.version !== version || !mobileViewport.matches) return;
                index = page.rows.findIndex(item => item.track === current()?.track) + 1;
            }
            while (!page.rows[index] || page.rows[index].track === current()?.track) {
                if (page.rows[index]) {
                    index += direction;
                    continue;
                }
                const query = new URLSearchParams(page.query);
                const number = pageNumber(query);
                if ((direction < 0 && number <= 1) || (direction > 0 && (!page.more || number === 100000))) return;
                query.set('page', number + direction);
                page = makePage(query, await fetchPage(query));
                if (queue !== origin || current()?.version !== version || !mobileViewport.matches) return;
                index = direction > 0 ? 0 : page.rows.length - 1;
                if (direction > 0 && !page.more && !page.rows.length) {
                    origin.more = false;
                    return;
                }
            }
            queue = { ...page, index, track: page.rows[index].track };
            play(page.rows[index], false);
        } catch (error) {
            notice(error.message);
        } finally {
            navigating = false;
            sync();
        }
    }

    function publishMetadata(item) {
        if (!navigator.mediaSession || published === item) return;
        published = item;
        if (!item) {
            navigator.mediaSession.metadata = null;
            return;
        }
        if (typeof MediaMetadata !== 'undefined') navigator.mediaSession.metadata = new MediaMetadata({
            title: item.title, artist: item.author || '', album: item.name,
            artwork: item.artwork ? [{ src: new URL(artworkUrl(item.track, item.artwork), location.href).href }] : [],
        });
    }

    function sync() {
        const item = current();
        mini.hidden = !mobileViewport.matches || !item;
        if (!mobileViewport.matches) return;
        const active = !!item && !audio.paused && !audio.ended;
        if (item) {
            miniTitle.textContent = item.title;
            miniVersion.textContent = item.name;
            fullTitle.textContent = item.title;
            fullVersion.textContent = item.name;
            fullAuthor.textContent = item.author || '';
            const key = item.track + '/' + item.artwork;
            if (key !== miniArtworkKey) {
                miniArtworkKey = key;
                miniArtwork.replaceChildren(artwork(item.track, item.artwork, artworkUrl, 'mini-image'));
            }
            if (fullTags.tags !== item.tags || fullTags.libraryHash !== libraryHash) {
                fullTags.replaceChildren(tagLinks(item.tags || [], libraryHash.split('?')[1]));
                fullTags.tags = item.tags;
                fullTags.libraryHash = libraryHash;
            }
        }
        publishMetadata(item);
        if (navigator.mediaSession) navigator.mediaSession.playbackState = item ? (active ? 'playing' : 'paused') : 'none';
        const length = Number.isFinite(audio.duration) ? audio.duration : 0;
        progress.value = length ? audio.currentTime / length : 0;
        seek.disabled = !length;
        seek.max = length;
        seek.value = audio.currentTime;
        elapsed.textContent = timecode(audio.currentTime);
        duration.textContent = timecode(length);
        previous.disabled = !canStep(-1);
        miniNext.disabled = next.disabled = !canStep(1);
        for (const control of [miniPlay, fullPlay]) {
            control.textContent = active ? 'Ⅱ' : '▶';
            control.setAttribute('aria-label', active ? 'Pause' : 'Play');
        }
        for (const entry of document.querySelectorAll('.mobile-entry, .mobile-master-play')) {
            const selected = entry.dataset.version === item?.version;
            entry.toggleAttribute('data-current', selected);
            entry.toggleAttribute('data-playing', selected && active);
            const control = entry.querySelector('.mobile-row-play') || entry;
            if (!control.matches('button')) continue;
            control.textContent = selected && active ? 'Ⅱ' : '▶';
            control.setAttribute('aria-label', (selected && active ? 'Pause ' : 'Play ') + entry.dataset.title);
        }
    }

    function mediaActions(enabled) {
        if (!navigator.mediaSession || mediaEnabled === enabled) return;
        mediaEnabled = enabled;
        const actions = {
            play: () => { if (audio.paused) toggle(); },
            pause: () => audio.pause(),
            previoustrack: () => step(-1),
            nexttrack: () => step(1),
            seekto: ({ seekTime }) => {
                if (Number.isFinite(seekTime) && Number.isFinite(audio.duration)) audio.currentTime = seekTime;
            },
        };
        for (const [action, handler] of Object.entries(actions)) {
            try { navigator.mediaSession.setActionHandler(action, enabled ? handler : null); }
            catch { /* Support varies by platform. */ }
        }
        if (!enabled) {
            publishMetadata(null);
            navigator.mediaSession.playbackState = 'none';
        }
    }

    for (const event of ['play', 'pause', 'ended', 'emptied', 'timeupdate', 'durationchange']) audio.addEventListener(event, sync);

    async function library(query, pagination) {
        const [data, authors] = await Promise.all([fetchPage(query), request('authors')]);
        const page = makePage(query, data);
        const value = key => query.get(key) || '';
        const filters = h('form', { class: 'mobile-filters', 'aria-label': 'Library filters', onsubmit: event => {
            event.preventDefault();
            const params = new URLSearchParams();
            for (const [key, val] of new FormData(event.currentTarget)) if (val.trim()) params.set(key, val.trim());
            location.hash = '#library' + (params.size ? '?' + params : '');
        } }, text('q', value('q'), { type: 'search', maxlength: 200,
            'aria-label': 'Search tracks', placeholder: 'Search tracks…' }),
        h('div', { class: 'mobile-filter-fields' },
            field('Author', select('author', [['', 'All authors'], ...authors.rows.map(name => [name, name])], value('author'))),
            field('Tags', text('tags', value('tags'), { maxlength: 512, placeholder: 'All tags' })),
            field('Min. rating', select('rating', [['', 'Any rating'], ...[1, 2, 3, 4, 5].map(n => [n, n + ' / 5'])], value('rating'))),
            field('Sort', select('sort', [['', 'Latest activity'], ['oldest', 'Oldest activity'], ['title', 'Track title'],
                ['author', 'Author'], ['rating', 'Rating'], ['tags', 'Tags']], value('sort')))),
        h('div', { class: 'mobile-filter-actions' }, data.has_disabled && disabledTracksFilter(value('disabled') === '1'), h('button', { class: 'primary' }, 'Apply'), link('Clear', '#library')));
        const rows = data.rows.map(row => {
            const go = '#listen/' + row.track_id;
            const detail = h('a', { class: 'mobile-entry-link', href: go, onclick: event => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                open(go);
            } }, h('strong', {}, row.title));
            const playButton = row.version_id && button('▶', () => start(row, page), 'mobile-row-play');
            return h('article', { class: 'mobile-entry', 'data-disabled-track': !!row.disabled, 'data-version': row.version_id, 'data-title': row.title },
                h('div', { class: 'mobile-tile' }, artwork(row.track_id, row.artwork, artworkUrl, 'mobile-art'), playButton),
                h('div', { class: 'mobile-entry-info' }, detail, row.disabled && badge('Disabled', 'disabled-track-status'),
                    h('p', {}, row.username, row.name && ' · ' + row.name),
                    tagLinks(row.tags, query),
                    h('div', { class: 'mobile-entry-stats' }, rating(row.average, row.votes),
                        h('span', { class: 'mobile-message-count', 'aria-label': row.message_count + ' messages' },
                            h('i', { class: 'bubble', 'aria-hidden': 'true' }), row.message_count)),
                    !!row.updated_since_rating && badge('Updated since your rating', 'review-status')));
        });
        return { page, element: h('section', { class: 'mobile-library' }, h('h1', {}, 'Library'), filters,
            rows.length ? h('div', { class: 'mobile-entries' }, rows) : h('p', { class: 'empty' }, 'No matching tracks.'),
            pagination(data, '#library', query)) };
    }

    async function detail(id, { form, user, can, masterPanels }) {
        const [{ row }, ratings] = await Promise.all([
            request('library_target', { track: id, presentation: 'mobile' }), request('master_discussion', { track: id }),
        ]);
        if (!row) throw new Error('This track is no longer available.');
        const query = libraryHash.split('?')[1];
        const tags = h('div', {}, tagLinks(row.tags, query));
        const tag = can('tag') && tagInput('mobile-tag-suggestions', request);
        const tagForm = tag && h('details', { class: 'mobile-add-tag' }, h('summary', {}, '+ Add tag'),
            form('add_tag', 'Add tag', [hiddenFields({ track: id }), tag.input, tag.suggestions], result => {
                row.tags = result.tags;
                tags.replaceChildren(tagLinks(row.tags, query));
                const item = current();
                if (item?.track === id) item.tags = row.tags;
                tag.input.value = '';
                sync();
            }, { inline: true }));
        const playButton = row.version_id && h('button', { type: 'button', class: 'mobile-master-play mobile-row-play',
            'data-title': row.title, 'data-version': row.version_id, onclick: () => start(row) }, '▶');
        const count = h('span', { class: 'mobile-detail-count' }, row.message_count + ' messages');
        const thread = discussionView(id, { user, canReview: can('review'), form, request, pageScroll: true,
            onCount: data => { count.textContent = data.message_count + ' messages'; } });
        thread.element.querySelector('.thread-heading h3').after(count);
        const ratingBlock = h('div', { class: 'rating-columns mobile-ratings' });
        function showRatings(data) {
            const [summary, editor] = masterPanels(id, data, async () => {
                const next = await request('master_discussion', { track: id });
                if (!ratingBlock.isConnected) return;
                showRatings(next);
                if (document.activeElement === document.body) ratingBlock.querySelector('.your-rating h3')?.focus({ preventScroll: true });
            });
            const reviews = summary.querySelector('.reviews');
            if (reviews?.children.length) {
                reviews.removeAttribute('tabindex');
                ratingBlock.replaceChildren(summary);
                if (editor) ratingBlock.append(editor);
                ratingBlock.append(h('details', { class: 'mobile-reviews', open: true }, h('summary', {}, 'Individual ratings and reviews'), reviews));
            } else {
                ratingBlock.replaceChildren(...[summary, editor].filter(Boolean));
            }
        }
        showRatings(ratings);
        return { load: thread.load, element: h('section', { class: 'mobile-detail' },
            h('header', { class: 'mobile-detail-heading' },
                h('div', { class: 'mobile-tile' }, artwork(id, row.artwork, artworkUrl, 'mobile-art'), playButton),
                h('div', {}, h('h1', {}, row.title), h('p', {}, row.username),
                    badge(row.version_id ? 'Master · ' + row.name : 'No current master', 'mobile-master'))),
            row.track_description && h('p', { class: 'mobile-description' }, row.track_description),
            row.description && row.description !== row.track_description && h('p', { class: 'mobile-description' }, row.description),
            h('div', { class: 'mobile-detail-tags' }, tags, tagForm),
            ratingBlock, thread.element) };
    }

    async function hydratePlayback(item) {
        if (!item || item.mobile || metadataRequest === item) return;
        metadataRequest = item;
        try {
            const { row } = await request('library_target', { track: item.track, presentation: 'mobile' });
            if (current() !== item || !mobileViewport.matches || String(row?.version_id) !== item.version) return;
            Object.assign(item, playbackItem(row), { mobile: true });
            published = null;
            sync();
        } catch {
            // Playback and basic metadata remain available.
        } finally {
            if (metadataRequest === item) metadataRequest = null;
        }
    }

    function route(page, id, query, user) {
        if (lastUser !== user) {
            lastUser = user;
            scrollPositions.clear();
            scrollHash = null;
            catalog = queue = null;
            libraryHash = '#library';
            mobileAutoplay = autoplay.checked = true;
        }
        const enabled = mobileViewport.matches && !!user;
        history.scrollRestoration = enabled ? 'manual' : defaultScrollRestoration;
        if (scrollHash) {
            scrollPositions.set(scrollHash, window.scrollY);
            if (scrollPositions.size > 30) scrollPositions.delete(scrollPositions.keys().next().value);
        }
        scrollHash = null;
        headerBack.hidden = !enabled || ['library', 'now-playing'].includes(page);
        document.body.toggleAttribute('data-mobile-now', enabled && page === 'now-playing' && !!current());
        mediaActions(enabled);
        if (!enabled) {
            if (vinyl.parentElement !== $('player')) $('player').append(vinyl);
            return { page, id };
        }
        if (vinyl.parentElement !== disc) disc.append(vinyl);
        const target = ['track', 'activity', 'listen'].includes(page) ? id : page === 'library' ? query.get('open') : null;
        if (/^[1-9]\d*$/.test(target || '')) {
            if (page === 'library') {
                query.delete('open');
                libraryHash = '#library' + (query.size ? '?' + query : '');
            }
            if (page !== 'listen') history.replaceState(history.state, '', '#listen/' + target);
            headerBack.hidden = false;
            return { page: 'listen', id: target };
        }
        if (page === 'notifications' || page === 'now-playing' && current()) return { page, id };
        headerBack.hidden = true;
        if (page !== 'library') history.replaceState(null, '', libraryHash);
        return { page: 'library', query: page === 'library' ? query : new URLSearchParams(libraryHash.split('?')[1]) };
    }

    function enter(page, hash, loaded) {
        if (page === 'library') {
            libraryHash = scrollHash = hash;
            catalog = loaded.page;
            window.scrollTo(0, scrollPositions.get(hash) || 0);
        } else window.scrollTo(0, 0);
        const item = current();
        if (item && queue?.track !== item.track) setQueue(item, catalog);
        getQueuePage();
        if (!item?.mobile) hydratePlayback(item);
        loaded?.load?.();
        sync();
    }

    return { route, sync, open, library, detail, full, enter, step, autoplay: () => mobileAutoplay,
        get libraryHash() { return libraryHash; } };
}
