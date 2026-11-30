import { h } from './ui.js';

export function homepageTrackUrl(id) {
    const url = new URL('./', location.href);
    url.searchParams.set('track', id);
    return url.href;
}

export function homepageTrackLink(id, title) {
    return h('a', { class: 'badge catalog-tag', href: homepageTrackUrl(id),
        'aria-label': 'Open homepage player for ' + title }, 'Homepage player');
}

export async function copyHomepageLink(url, notice) {
    try {
        await navigator.clipboard.writeText(url);
        notice('Homepage link copied.');
    } catch {
        window.prompt('Copy the homepage link:', url);
    }
}
