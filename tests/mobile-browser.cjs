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
        tags: [tag], artwork: id === 1 ? 'fixture-artwork' : null, votes: 3, average: 4, message_count: 1,
        updated_since_rating: true, description: 'Full master description.',
    });
    const tracks = [fixture(1, 'Poulain'), fixture(2, 'Circuit'), fixture(3, 'Riven')];
    const otherTracks = Array.from({ length: 12 }, (_, index) => fixture(4 + index, 'Archive ' + index));
    let user = null;
    let publicTracks = [];
    let own = null;
    const messages = [{ id: 1, author_id: 9, username: 'producer', message: 'More bass.',
        created_at: '2026-11-25 17:30:00', master_name: 'Mix 1' }];
    let unread = true;
    const notification = {
        id: 1, action: 'message_posted', username: 'producer', title: 'Poulain',
        preview: 'More bass.', track_id: 1, created_at: '2026-11-25 17:30:00',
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
            case 'homepage_playlist': return json({ tracks: publicTracks });
            case 'login':
                user = { id: 7, username: 'listener', role: 'house', permissions: ['manage', 'review', 'tag', 'download'] };
                return json({ user });
            case 'authors': return json({ rows: ['producer'] });
            case 'tags': return json({ rows: ['ambient'] });
            case 'library': {
                const secondPage = params.get('page') === '2';
                const rows = secondPage ? [tracks[2]] : tracks.slice(0, 2);
                return json({ rows: !params.get('q') && !secondPage ? [...rows, ...otherTracks] : rows, more: !secondPage });
            }
            case 'library_target': return json({ row: [...tracks, ...otherTracks].find(row => row.track_id === Number(params.get('track'))) });
            case 'master_discussion': return json({ version_id: Number(params.get('track')) + 100,
                name: 'Mix ' + params.get('track'), average: own?.score || 4, votes: 1, ratings: own ? [own] : [{ score: 4, username: 'producer', comment: 'Good mix.' }], own });
            case 'rate':
                own = { score: Number(value('score')), comment: value('comment'), username: 'listener' };
                return json({});
            case 'unrate': own = null; return json({});
            case 'track_messages': {
                const older = { ...messages[0], id: 0, message: 'Earlier notes.', master_name: 'Initial mix' };
                return json({ rows: params.has('before_message') ? [older] : messages,
                    more: !params.has('before_message'), message_count: messages.length + 1 });
            }
            case 'post_message': {
                const message = { ...messages[0], id: messages.length + 1, username: 'listener', author_id: 7,
                    message: value('message'), reply_to_id: Number(value('reply_to')), reply_author: 'producer', reply_excerpt: 'More bass.' };
                messages.push(message);
                return json({ message, message_id: message.id, message_count: messages.length });
            }
            case 'edit_message': {
                const message = messages.find(item => item.id === Number(value('message_id')));
                message.message = value('message');
                return json({ message, message_id: message.id, message_count: messages.length });
            }
            case 'delete_message': {
                const id = Number(value('message_id'));
                messages.splice(messages.findIndex(item => item.id === id), 1);
                return json({ message_id: id, message_count: messages.length });
            }
            case 'add_tag':
                tracks[0].tags = [tag, { name: value('tag') }];
                return json({ tags: tracks[0].tags });
            case 'notification_count': return json({ unread: Number(unread) });
            case 'notifications': return json({ rows: [{ ...notification, read_at: unread ? null : notification.created_at }] });
            case 'read_notification':
            case 'read_all_notifications': unread = false; return json({});
            case 'artwork': return route.fulfill({ contentType: 'image/png', body: Buffer.from(
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=', 'base64') });
            case 'homepage_audio': {
                const headers = params.get('download') === '1'
                    ? { 'Content-Disposition': 'attachment; filename="TDAHouse - Circuit - Mix 2.mp3"' } : {};
                return route.fulfill({ path: sample, contentType: 'audio/mpeg', headers });
            }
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
    assert.equal(await main.getByRole('link', { name: 'Open homepage player for Circuit' }).getAttribute('href'),
        new URL('/?track=2', url).href);
    await page.evaluate(() => window.scrollTo(0, 430));
    await main.getByRole('link', { name: 'Archive 2', exact: true }).click();
    await heading('Archive 2').waitFor({ state: 'visible' });
    assert.equal(await page.locator('audio').getAttribute('src'), null);
    await page.goBack();
    await heading('Library').waitFor({ state: 'visible' });
    assert((await page.evaluate(() => scrollY)) > 300);
    await main.getByRole('searchbox').fill('filtered');
    assert.equal(await main.locator('select[name=author]').count(), 0);
    await main.locator('select[name=rating]').selectOption('3');
    await main.locator('select[name=sort]').selectOption('title');
    await btn('Apply').click();
    await page.waitForURL(/q=filtered.*rating=3.*sort=title/);
    await btn('Play Poulain', main).click();
    await btn('Pause', mini).waitFor({ state: 'visible' });
    await capture('library');
    await main.getByRole('link', { name: 'Poulain', exact: true }).click();
    await heading('Poulain').waitFor({ state: 'visible' });
    await fits();
    assert.equal(await page.getByText('Full master description.').count(), 1);
    await page.getByText('Good mix.').waitFor({ state: 'visible' });
    assert.equal(await main.locator('.review-author strong').first().textContent(), 'Anonymous');
    assert.equal(await main.locator('.thread-message header strong').first().textContent(), 'Anonymous');
    assert.doesNotMatch(await main.innerText(), /producer/i);
    await capture('track');
    await btn('Load older messages').click();
    await main.getByText('Earlier notes.', { exact: true }).waitFor({ state: 'visible' });
    assert.equal(await page.locator('audio').count(), 1);
    for (const label of ['New track', 'Manage', 'Download', 'Admin', 'Upload version']) {
        assert.equal(await page.getByText(label, { exact: true }).filter({ visible: true }).count(), 0);
    }
    await main.locator('.star-input label').last().click();
    await main.getByLabel('Review', { exact: true }).fill('Great production.');
    await btn('Save rating').click();
    await page.getByText('Great production.', { exact: true }).last().waitFor({ state: 'visible' });
    await main.getByLabel('Review', { exact: true }).fill('Updated review.');
    await btn('Update rating').click();
    await page.getByText('Updated review.', { exact: true }).last().waitFor({ state: 'visible' });
    await btn('Delete my rating').click();
    await btn('Save rating').waitFor({ state: 'visible' });
    await btn('Reply', main.locator('.thread-message').filter({ hasText: 'More bass.' })).click();
    await main.getByText('Replying to Anonymous · More bass.', { exact: true }).waitFor();
    assert.equal(await main.getByLabel('Message', { exact: true }).evaluate(el => el === document.activeElement), true);
    await main.getByLabel('Message', { exact: true }).fill('Agreed.');
    await btn('Send').click();
    const reply = main.locator('.thread-message').filter({ hasText: 'Agreed.' });
    await reply.waitFor({ state: 'visible' });
    assert.match(await reply.locator('blockquote').textContent(), /^Anonymous · /);
    await btn('Edit', reply).click();
    await reply.getByLabel('Edit message').fill('Agreed, thanks.');
    await btn('Save', reply).click();
    await main.getByText('Agreed, thanks.', { exact: true }).waitFor({ state: 'visible' });
    await btn('Delete', main.locator('.thread-message').filter({ hasText: 'Agreed, thanks.' })).click();
    await main.getByText('Agreed, thanks.', { exact: true }).waitFor({ state: 'detached' });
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
    await page.getByText('More bass.', { exact: true }).waitFor({ state: 'visible' });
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
    await page.goto(new URL('/#library?author=producer&sort=author&open=1', url).href);
    await page.waitForURL(/#library\?open=1$/);
    await main.getByText('Current master: Mix 1').waitFor({ state: 'visible' });
    const columns = await main.getByRole('columnheader').allTextContents();
    assert.deepEqual(columns.slice(2, 4), ['Download', 'Tags']);
    const download = main.locator('.catalog-entry[data-track="1"] td').nth(2)
        .getByRole('link', { name: 'Download Poulain' });
    if (width === 390) {
        assert.equal(await download.count(), 0);
    } else {
        assert.equal(await download.getAttribute('href'), 'api.php?version=101&download=1&action=audio');
    }
    assert.equal(await main.locator('#discussion-1 td').getAttribute('colspan'), String(columns.length));
    if (width === 390) {
        const details = title => btn('Details for ' + title, main);
        const expanded = () => main.locator('.catalog-entry[data-expanded]').getAttribute('data-track');
        const poulain = main.locator('.catalog-entry[data-track="1"]');
        const thumbnail = poulain.locator('.catalog-thumbnail img');
        assert.equal(await thumbnail.isVisible(), false);
        await details('Poulain').click();
        await thumbnail.waitFor({ state: 'visible' });
        await page.waitForFunction(() => document.querySelector('.catalog-thumbnail img')?.naturalWidth > 0);
        for (const desktopWidth of [769, 1024, 1366, 1920]) {
            await page.setViewportSize({ width: desktopWidth, height: 768 });
            const heights = await poulain.evaluate(row => {
                const thumbnail = row.querySelector('.catalog-thumbnail');
                const withThumbnail = row.getBoundingClientRect().height;
                thumbnail.style.display = 'none';
                const withoutThumbnail = row.getBoundingClientRect().height;
                thumbnail.style.removeProperty('display');
                return { withThumbnail, withoutThumbnail };
            });
            assert(heights.withThumbnail <= heights.withoutThumbnail * 1.5, JSON.stringify({ desktopWidth, ...heights }));
        }
        await page.setViewportSize({ width: 1366, height: 768 });
        assert.equal(await main.locator('.catalog-entry[data-track="2"] .catalog-thumbnail').count(), 0);
        const waitForPlayback = version => page.waitForFunction(version => {
            const audio = document.querySelector('audio');
            return !audio.paused && new URL(audio.src).searchParams.get('version') === version;
        }, version);
        assert.equal(await audio.getAttribute('src'), null);
        await details('Circuit').click();
        assert.equal(await expanded(), '2');
        assert.equal(await audio.getAttribute('src'), null);
        await btn('Play Poulain', main).click();
        await waitForPlayback('101');
        assert.equal(await expanded(), '2');
        const playingSource = await audio.getAttribute('src');
        await main.getByRole('button', { name: /^Discussion for Poulain/ }).click();
        assert.equal(await expanded(), '1');
        await main.getByText('Circuit', { exact: true }).click();
        assert.equal(await expanded(), '2');
        assert.equal(await audio.getAttribute('src'), playingSource);
        await page.locator('#next-track').click();
        await waitForPlayback('102');
        assert.equal(await expanded(), '2');
        await page.locator('#autoplay').check();
        await audio.evaluate(element => { element.playbackRate = 8; });
        await waitForPlayback('104');
        assert.equal(await expanded(), '2');

        const sharedPlayer = main.getByRole('region', { name: 'Homepage player' });
        await main.getByRole('link', { name: 'Open homepage player for Circuit' }).click();
        await page.waitForURL('**/?track=2');
        await sharedPlayer.getByRole('heading', { name: 'Circuit', exact: true }).waitFor();
        assert.equal(await main.locator('.login').count(), 0);
        assert.equal(await sharedPlayer.locator('audio').evaluate(element =>
            new URL(element.src).searchParams.get('version')), '102');
        assert.equal(await sharedPlayer.getByRole('link', { name: 'Download Circuit' }).count(), 0);
        await sharedPlayer.getByRole('button', { name: 'Play', exact: true }).click();
        await sharedPlayer.getByRole('button', { name: 'Pause', exact: true }).waitFor();
        const discussion = sharedPlayer.getByRole('link', { name: 'Discussion for Circuit' });
        assert.equal(await discussion.evaluate(link => link.previousElementSibling.textContent), 'Copy link');
        await discussion.click();
        await page.waitForURL('**/#library?open=2');
        await main.getByText('Current master: Mix 2').waitFor({ state: 'visible' });
        assert.equal(await expanded(), '2');
        await main.getByText('More bass.', { exact: true }).waitFor({ state: 'visible' });

        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(new URL('/?track=2', url).href);
        await discussion.click();
        await page.waitForURL('**/#listen/2');
        await heading('Circuit').waitFor({ state: 'visible' });
        await main.getByText('More bass.', { exact: true }).waitFor({ state: 'visible' });
        await page.setViewportSize({ width: 1366, height: 768 });

        user = null;
        await page.goto(new URL('/?track=2', url).href);
        await main.getByText('This track is unavailable.', { exact: true }).waitFor();
        assert.equal(await main.locator('.login').count(), 0);
        publicTracks = tracks.slice(0, 2).map(row => ({ id: String(row.track_id), title: row.title,
            audio: 'api.php?action=homepage_audio&track=' + row.track_id,
            download: 'api.php?action=homepage_audio&track=' + row.track_id + '&download=1', artwork: null }));
        await page.reload();
        await sharedPlayer.getByRole('heading', { name: 'Circuit', exact: true }).waitFor();
        assert.equal(await main.locator('.login').count(), 0);
        assert.equal(await sharedPlayer.getByRole('link', { name: 'Discussion for Circuit' }).count(), 0);
        const downloadLink = sharedPlayer.getByRole('link', { name: 'Download Circuit' });
        assert.equal(await downloadLink.evaluate(link => link.nextElementSibling.textContent), 'Copy link');
        const [downloaded] = await Promise.all([page.waitForEvent('download'), downloadLink.click()]);
        assert.equal(downloaded.suggestedFilename(), 'TDAHouse - Circuit - Mix 2.mp3');
        assert.equal(new URL(downloaded.url()).searchParams.get('track'), '2');
        await sharedPlayer.getByRole('button', { name: 'Play', exact: true }).click();
        await sharedPlayer.getByRole('button', { name: 'Pause', exact: true }).waitFor();
        await page.getByRole('link', { name: 'TDAHouse Labs' }).click();
        await heading('Sign in').waitFor();
        await sharedPlayer.getByRole('heading', { name: 'Poulain', exact: true }).waitFor();
    }
    for (const action of ['login', 'rate', 'unrate', 'post_message', 'edit_message', 'delete_message', 'add_tag', 'read_notification', 'read_all_notifications']) {
        assert(mutations.includes(action), 'Missing ' + action);
    }
    assert.deepEqual(errors, []);
    console.log('Mobile browser checks passed at ' + width + 'px');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
