export function homepageTrackUrl(id) {
    const url = new URL('./', location.href);
    url.searchParams.set('track', id);
    return url.href;
}

export async function copyHomepageLink(url, notice) {
    try {
        await navigator.clipboard.writeText(url);
        notice('Homepage link copied.');
    } catch {
        window.prompt('Copy the homepage link:', url);
    }
}
