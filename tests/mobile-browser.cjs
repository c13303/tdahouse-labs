// Run against app-public on loopback. Only static assets come from the server.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const url = new URL(process.argv[2] || 'http://127.0.0.1:18092');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Use a loopback server.');
const sample = process.argv[3];

async function run() {
    assert(sample, 'Pass the path to a short MP3 fixture.');
    const browser = await chromium.launch();
    try {
        for (const width of [360, 390, 430]) {
            const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
            await exercise(page, width);
            await page.close();
        }
    } finally {
        await browser.close();
    }
}

async function exercise(page, width) {
    page.setDefaultTimeout(6500);
    const errors = [];
    const mutations = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    const tag = { name: 'beat' };
    const capture = async name => {
        if (width === 390 && process.env.MOBILE_SCREENSHOTS) {
            await page.screenshot({ path: process.env.MOBILE_SCREENSHOTS + '/' + name + '.png' });
        }
    };
    const fixture = (id, title) => ({
        track_id: id, version_id: id + 100, title, name: 'Mix ' + id, username: 'producer',
        tags: [tag], artwork: null, votes: 3, average: 4, message_count: 1,
        updated_since_rating: true, description: 'Full master description.',
    });
    const tracks = [fixture(1, 'Poulain'), fixture(2, 'Circuit'), fixture(3, 'Riven')];
    const otherTracks = Array.from({ length: 12 }, (_, index) => fixture(4 + index, 'Archive ' + index));
    let user = null;
    let unread = true;
    const notification = {
        id: 1, action: 'version_uploaded', username: 'producer', title: 'Poulain',
        version_name: 'Mix 1', track_id: 1, created_at: '2026-11-25 17:30:00',
    };
    await page.route('**/api.php?*', async route => {
        const params = new URL(route.request().url()).searchParams;
        const action = params.get('action');
        const json = data => route.fulfill({ json: data });
        const form = await route.request().postData();
        const value = key => form?.match(new RegExp('name="' + key + '"\\r\\n\\r\\n([^\\r]*)'))?.[1];
        if (form) mutations.push(action);
        switch (action) {
            case 'session': return json({ user, csrf: 'browser-fixture' });
            case 'homepage_playlist': return json({ tracks: [] });
            case 'login':
                user = { id: 7, username: 'listener', role: 'house', permissions: ['manage', 'review', 'tag', 'download'] };
                return json({ user });
            case 'tags': return json({ rows: ['ambient'] });
            case 'library': {
                const secondPage = params.get('page') === '2';
                const rows = secondPage ? [tracks[2]] : tracks.slice(0, 2);
                return json({ rows: !params.get('q') && !secondPage ? [...rows, ...otherTracks] : rows, more: !secondPage });
            }
            case 'library_target': return json({ row: [...tracks, ...otherTracks].find(row => row.track_id === Number(params.get('track'))) });
            case 'add_tag':
                tracks[0].tags = [tag, { name: value('tag') }];
                return json({ tags: tracks[0].tags });
            case 'notification_count': return json({ unread: Number(unread) });
            case 'notifications': return json({ rows: [{ ...notification, read_at: unread ? null : notification.created_at }] });
            case 'read_notification':
            case 'read_all_notifications': unread = false; return json({});
            case 'artwork': return route.fulfill({ status: 404 });
            case 'audio': return route.fulfill({ path: sample, contentType: 'audio/mpeg' });
            default: throw new Error('Unexpected action ' + action);
        }
    });
    const main = page.locator('main');
    const heading = (name) => main.getByRole('heading', { name, exact: true });
    const btn = (name, scope = page) => scope.getByRole('button', { name, exact: true });
    const mini = page.locator('.mobile-mini');
    const full = page.locator('.mobile-now');
    async function fits() {
        assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), 'Horizontal overflow at ' + width);
    }
    await page.goto(url.href);
    await page.getByLabel('Username').fill('listener');
    await page.getByLabel('Password').fill('fixture-password');
    await btn('Sign in').click();
    await heading('Library').waitFor({ state: 'visible' });
    await fits();
    assert.equal(await main.locator('table').count(), 0);
    await page.evaluate(() => window.scrollTo(0, 430));
    await main.getByRole('link', { name: 'Archive 2', exact: true }).click();
    await heading('Archive 2').waitFor({ state: 'visible' });
    await page.goBack();
    await heading('Library').waitFor({ state: 'visible' });
    assert((await page.evaluate(() => scrollY)) > 300);
    await main.getByRole('searchbox').fill('filtered');
    assert.equal(await main.locator('select[name=author], select[name=rating]').count(), 0);
    assert.doesNotMatch(await main.innerText(), /producer|rating|messages/i);
    await main.locator('select[name=sort]').selectOption('title');
    await btn('Apply').click();
    await page.waitForURL(/q=filtered.*sort=title/);
    await btn('Play Poulain', main).click();
    await btn('Pause', mini).waitFor({ state: 'visible' });
    await capture('library');
    await main.getByRole('link', { name: 'Poulain', exact: true }).click();
    await heading('Poulain').waitFor({ state: 'visible' });
    await fits();
    assert.equal(await page.getByText('Full master description.').count(), 1);
    assert.doesNotMatch(await main.innerText(), /producer|rating|discussion/i);
    await capture('track');
    assert.equal(await page.locator('audio').count(), 1);
    for (const label of ['New track', 'Manage', 'Download', 'Admin', 'Upload version']) {
        assert.equal(await page.getByText(label, { exact: true }).filter({ visible: true }).count(), 0);
    }
    await main.getByText('+ Add tag', { exact: true }).click();
    await main.getByLabel('Tag name').fill('ambient');
    await btn('Add tag').click();
    await main.getByRole('link', { name: 'ambient', exact: true }).waitFor({ state: 'visible' });
    await btn('Open Now Playing').click();
    await heading('Now Playing').waitFor({ state: 'visible' });
    if (await page.evaluate(() => !!navigator.mediaSession)) {
        assert.deepEqual(await page.evaluate(() => [navigator.mediaSession.metadata.title, navigator.mediaSession.metadata.artist]), ['Poulain', '']);
    }
    await capture('now-playing');
    assert.equal(await full.locator('.mobile-disc').evaluate(element => element.textContent.trim()), '');
    await fits();
    const audio = page.locator('audio');
    await audio.evaluate(element => { element.currentTime = 0; });
    await page.waitForFunction(() => document.querySelector('#vinyl').hasAttribute('data-spinning'));
    await btn('Pause', full).click();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.record')).animationPlayState === 'paused');
    await btn('Next track', full).click();
    await full.getByRole('heading', { name: 'Circuit' }).waitFor({ state: 'visible' });
    await btn('Previous track', full).click();
    await heading('Poulain').waitFor({ state: 'visible' });
    await btn('Next track', full).click();
    await heading('Circuit').waitFor({ state: 'visible' });
    await page.waitForFunction(() => Number.isFinite(document.querySelector('audio').duration));
    await audio.evaluate(element => { element.playbackRate = 8; });
    await heading('Riven').waitFor({ state: 'visible' });
    await audio.evaluate(element => { element.playbackRate = 1; });
    await full.getByLabel('Autoplay').uncheck();
    await btn('Previous track', full).click();
    await heading('Circuit').waitFor({ state: 'visible' });
    await page.waitForFunction(() => Number.isFinite(document.querySelector('audio').duration));
    await audio.evaluate(element => { element.playbackRate = 8; });
    await page.waitForFunction(() => document.querySelector('audio').ended);
    await audio.evaluate(element => { element.playbackRate = 1; });
    await heading('Circuit').waitFor({ state: 'visible' });
    await btn('Play', full).click();
    await btn('Collapse Now Playing').click();
    await heading('Poulain').waitFor({ state: 'visible' });
    const activeSource = await audio.getAttribute('src');
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.locator('.catalog table').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#player > #vinyl').count(), 1);
    assert.doesNotMatch(await main.innerText(), /producer|author|rating|discussion/i);
    assert.equal(await audio.getAttribute('src'), activeSource);
    await page.setViewportSize({ width, height: 844 });
    await heading('Poulain').waitFor({ state: 'visible' });
    assert.equal(await audio.getAttribute('src'), activeSource);
    await page.getByRole('button', { name: /Notifications/ }).click();
    await heading('Notifications').waitFor({ state: 'visible' });
    await fits();
    await page.locator('#notification-list [data-unread] a').waitFor();
    await capture('notifications');
    await page.locator('#notification-list [data-unread] a').click();
    await heading('Poulain').waitFor({ state: 'visible' });
    assert.equal(await mini.locator('strong').textContent(), 'Circuit');
    await btn('Back').click();
    await heading('Notifications').waitFor({ state: 'visible' });
    await page.getByText('New version of Poulain', { exact: true }).waitFor({ state: 'visible' });
    assert.doesNotMatch(await main.innerText(), /producer/i);
    assert.equal(await page.locator('#notification-list [data-unread]').count(), 0);
    unread = true;
    await page.getByRole('link', { name: 'TDAHouse Labs' }).click();
    await heading('Library').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: /Notifications/ }).click();
    await page.locator('#notification-list [data-unread]').waitFor();
    await btn('Mark all as read').click();
    await page.locator('#notification-list [data-unread]').waitFor({ state: 'detached' });
    await page.goto(new URL('/#track/1', url).href);
    await page.waitForURL(/#listen\/1$/);
    await heading('Poulain').waitFor({ state: 'visible' });
    await main.getByRole('link', { name: 'beat', exact: true }).click();
    await page.waitForURL(hash => hash.hash.startsWith('#library?') && hash.hash.includes('tags=beat'));
    await heading('Library').waitFor({ state: 'visible' });

    if (width === 390) {
        user = { id: 8, role: 'guest', username: 'guest', permissions: [] };
        await page.reload();
        await main.getByRole('link', { name: 'Poulain', exact: true }).click();
        await heading('Poulain').waitFor({ state: 'visible' });
        assert.equal(await main.getByLabel('Review', { exact: true }).count(), 0);
        assert.equal(await main.getByLabel('Message', { exact: true }).count(), 0);
        assert.equal(await main.getByText('+ Add tag', { exact: true }).count(), 0);
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(new URL('/#library?author=producer&rating=3&sort=rating&open=1', url).href);
    await page.waitForURL(/#library\?open=1$/);
    await main.getByText('Current master: Mix 1').waitFor({ state: 'visible' });
    if (width === 390) {
        const details = title => btn('Details for ' + title, main);
        await details('Circuit').click();
        await page.waitForFunction(() => {
            const audio = document.querySelector('audio');
            return !audio.paused && new URL(audio.src).searchParams.get('version') === '102';
        });
        await audio.evaluate(element => {
            new MutationObserver(() => { element.dataset.sourceChanged = 'true'; })
                .observe(element, { attributes: true, attributeFilter: ['src'] });
        });
        await details('Circuit').click();
        await details('Circuit').click();
        assert(await audio.evaluate(element => !element.paused && !element.dataset.sourceChanged));
        await main.getByText('Poulain', { exact: true }).click();
        await page.waitForFunction(() => {
            const audio = document.querySelector('audio');
            return !audio.paused && new URL(audio.src).searchParams.get('version') === '101';
        });
        await page.evaluate(() => {
            const scrollIntoView = Element.prototype.scrollIntoView;
            Element.prototype.scrollIntoView = function (options) {
                if (this.matches('.catalog-entry')) this.dataset.scrolledIntoView = options.block;
                return scrollIntoView.call(this, options);
            };
        });
        await page.locator('#next-track').click();
        const circuit = main.locator('.catalog-entry[data-track="2"]');
        await circuit.locator('.expand[aria-expanded="true"]').waitFor();
        assert.equal(await circuit.getAttribute('data-scrolled-into-view'), 'center');
        assert.equal(await details('Poulain').getAttribute('aria-expanded'), 'false');
        await page.locator('#autoplay').check();
        await audio.evaluate(element => { element.playbackRate = 8; });
        const archive = main.locator('.catalog-entry[data-track="4"]');
        await archive.locator('.expand[aria-expanded="true"]').waitFor();
        assert.equal(await archive.getAttribute('data-scrolled-into-view'), 'center');
    }
    for (const action of ['login', 'add_tag', 'read_notification', 'read_all_notifications']) {
        assert(mutations.includes(action), 'Missing ' + action);
    }
    assert.deepEqual(errors, []);
    console.log('Mobile browser checks passed at ' + width + 'px');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
