"""HTTP smoke checks. Use only a disposable instance, never the live site."""
import argparse
import http.cookiejar
import json
import pathlib
import urllib.error
import urllib.parse
import urllib.request
import uuid


class Client:
    def __init__(self, base):
        self.base = base
        jar = http.cookiejar.CookieJar()
        self.http = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
        self.csrf = self.call('session')[0]['csrf']

    def call(self, action, *, query=None, form=None, status=200, headers=None, audio=None):
        headers = dict(headers or {})
        data = None
        if form is not None:
            headers.setdefault('X-CSRF-Token', self.csrf)
            data = urllib.parse.urlencode(form).encode()
            if audio is not None:
                boundary = uuid.uuid4().hex
                headers['Content-Type'] = 'multipart/form-data; boundary=' + boundary
                data = b''.join(
                    f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
                    for key, value in form.items()
                ) + (
                    f'--{boundary}\r\nContent-Disposition: form-data; name="audio"; filename="sample.mp3"\r\n'
                    'Content-Type: audio/mpeg\r\n\r\n'
                ).encode() + audio + f'\r\n--{boundary}--\r\n'.encode()
        req = urllib.request.Request(self.base + '/api.php?' + urllib.parse.urlencode(
            {'action': action, **(query or {})}), data, headers)
        try:
            result = self.http.open(req, timeout=10)
        except urllib.error.HTTPError as error:
            result = error
        with result:
            body = result.read()
            assert result.status == status, (action, status, result.status, body[:300])
            return (json.loads(body) if result.headers.get_content_type() == 'application/json' else body), result.headers

    def login(self, name, password):
        response, _ = self.call('login', form={'username': name, 'password': password})
        self.csrf = response['csrf']


def anonymous(base):
    with urllib.request.urlopen(base + '/', timeout=10) as page:
        assert b'TDAHouse Labs' in page.read()
        assert "frame-ancestors 'none'" in page.headers['Content-Security-Policy']
    client = Client(base)
    for action in ['library', 'track', 'master_discussion', 'activity', 'audio', 'authors', 'tags',
                   'notification_count', 'notifications', 'library_target']:
        client.call(action, status=401, query={'version': 1})
    client.call('create_track', form={'title': 'Denied'}, headers={'X-CSRF-Token': 'wrong'}, status=403)
    client.call('create_track', form={'title': 'Denied'}, status=401)


def integration(options):
    import getpass
    original = pathlib.Path(options.mp3).read_bytes()
    creator = Client(options.url)
    contributor = Client(options.url)
    administrator = Client(options.url)
    passwords = [getpass.getpass(f'Password for {name}: ') for name in options.users]
    for client, name, password in zip([creator, contributor, administrator], options.users, passwords):
        client.login(name, password)
    title = 'Integration ' + uuid.uuid4().hex
    creator.call('create_with_audio', form={'title': title, 'name': 'Invalid'}, audio=b'not an MP3', status=422)
    assert not creator.call('library', query={'q': title})[0]['rows']
    creator.call('create_with_audio', form={'title': title, 'name': 'Invalid', 'tags': 'X' * 65}, audio=original, status=422)
    assert not creator.call('library', query={'q': title})[0]['rows']
    created = creator.call('create_with_audio', form={
        'title': title, 'name': 'Root', 'description': 'Track description',
        'version_description': 'Version description', 'tags': 'initial',
    }, audio=original)[0]
    track = created['track']
    base = {'track': track}
    tree = creator.call('track', query=base)[0]
    root = tree['versions'][0]['id']
    assert tree['track']['master_id'] == root == created['version']
    assert tree['versions'][0]['description'] == 'Version description'
    assert tree['track']['description'] == 'Track description'
    assert tree['tags'][0]['name'] == 'initial'
    assert tree['recent']
    creator.call('edit_track', form=base | {'title': title, 'description': '<script>text</script>'})
    contributor.call('upload', form=base | {'name': 'Child', 'parent': root}, audio=original)
    fork = creator.call('upload', form=base | {'name': 'Fork', 'parent': root, 'make_master': 1}, audio=original)[0]
    contributor.call('upload', form=base | {'name': 'Contributor fork', 'parent': root}, audio=original)
    tree = creator.call('track', query=base)[0]
    assert [n['parent_id'] for n in tree['versions']] == [None, root, root, root]
    assert tree['track']['master_id'] == fork['version'] == tree['versions'][2]['id']
    child = tree['versions'][1]['id']
    target = base | {'version': child}
    contributor.call('edit_version', form=target | {'name': 'Updated'})
    historical = base | {'version': fork['version']}
    creator.call('rate', form=historical | {'score': 3, 'comment': 'Earlier master'})
    creator.call('rate', form=target | {'score': 3}, status=409)
    contributor.call('add_tag', form=base | {'tag': 'Integration test'})
    creator.call('add_tag', form=base | {'tag': 'integration test'})
    assert {tag['name'] for tag in creator.call('track', query=base)[0]['tags']} == {'initial', 'Integration test'}
    contributor.call('master', form=target)
    discussion = creator.call('master_discussion', query=base)[0]
    assert discussion['version_id'] == child and discussion['ratings'] == []
    assert discussion['updated_since_rating'] and not discussion['own']
    assert not contributor.call('master_discussion', query=base)[0]['updated_since_rating']
    assert creator.call('library', query={'q': title})[0]['rows'][0]['updated_since_rating']
    creator.call('unrate', form=historical | {'confirm': 1}, status=409)
    creator.call('rate', form=target | {'score': 3, 'comment': 'First'})
    comment = ('Full comment with punctuation.\n' * 100).strip()
    creator.call('rate', form=target | {'score': 5, 'comment': comment})
    discussion = creator.call('master_discussion', query=base)[0]
    assert discussion['votes'] == 1 and discussion['average'] == 5 and not discussion['updated_since_rating']
    assert discussion['own'] == discussion['ratings'][0]
    assert discussion['own']['comment'] == comment and discussion['own']['reviewed_at']
    result = creator.call('library', query={
        'mode': 'versions', 'author': options.users[1], 'rating': 5, 'sort': 'rating',
        'q': title, 'tags': 'integration test', 'master': 1,
    })[0]['rows']
    assert len(result) == 1 and result[0]['version_id'] == child and result[0]['votes'] == 1
    audio_query = {'version': child}
    first_bytes, headers = creator.call('audio', query=audio_query, headers={'Range': 'bytes=0-63'}, status=206)
    assert first_bytes == original[:64] and headers['Content-Range'] == f'bytes 0-63/{len(original)}'
    last_bytes, _ = creator.call('audio', query=audio_query, headers={'Range': 'bytes=-64'}, status=206)
    assert last_bytes == original[-64:]
    creator.call('audio', query=audio_query, headers={'Range': 'bytes=99999999999-'}, status=416)
    downloaded, headers = creator.call('audio', query=audio_query | {'download': 1})
    tag = b'ID3\x03\x00\x00\x00\x00\x00\x13TPE1\x00\x00\x00\x09\x00\x00\x00TDAHouse'
    assert downloaded.startswith(tag)
    assert f"filename*=UTF-8''TDAHouse%20-%20{title.replace(' ', '%20')}%20-%20Updated.mp3" in headers['Content-Disposition']
    partial, headers = creator.call('audio', query=audio_query | {'download': 1},
                                    headers={'Range': 'bytes=24-63'}, status=206)
    assert partial == downloaded[24:64] and headers['Content-Range'] == f'bytes 24-63/{len(downloaded)}'
    creator.call('unrate', form=target | {'confirm': 1})
    discussion = creator.call('master_discussion', query=base)[0]
    assert discussion['votes'] == 0 and discussion['updated_since_rating']
    contributor.call('master', form=historical)
    assert creator.call('master_discussion', query=base)[0]['own']['comment'] == 'Earlier master'
    contributor.call('master', form=target)
    creator.call('delete_version', form=target | {'confirm': 1}, status=403)
    contributor.call('delete_version', form=target | {'confirm': 1}, status=422)
    contributor.call('delete_version', form=target | {'confirm': 1, 'replacement': root})
    creator.call('audio', query=audio_query, status=404)
    replacement = tree['versions'][2]['id']
    creator.call('delete_version', form=base | {'version': root, 'confirm': 1, 'replacement': replacement})
    tree = creator.call('track', query=base)[0]
    assert tree['versions'][0]['deleted'] == 1 and tree['versions'][2]['parent_id'] == root
    # Verify the notification history for this fixture independently of earlier smoke runs.
    post = contributor.call('post_message', form=base | {'message': 'First message'})[0]['message_id']
    contributor.call('post_message', form=base | {'message': 'A reply', 'reply_to': post})
    contributor.call('edit_message', form=base | {'message_id': post, 'message': 'Edited preview'})
    creator.call('post_message', form=base | {'message': 'Own message'})
    contributor.call('rate', form=base | {'version': replacement, 'score': 4})
    contributor.call('rate', form=base | {'version': replacement, 'score': 5})
    rows = [row for row in creator.call('notifications')[0]['rows'] if row['track_id'] == track]
    assert [row['action'] for row in rows] == [
        'rating_added', 'message_posted', 'message_posted', 'version_uploaded', 'version_uploaded',
    ]
    assert int(rows[0]['score']) == 4 and int(rows[1]['reply_to_id']) == post
    assert rows[2]['preview'] == 'Edited preview' and all(row['read_at'] is None for row in rows)
    notification = {'id': rows[0]['id']}
    contributor.call('read_notification', form=notification | {'recipient_id': tree['track']['creator']})
    assert all(row['track_id'] != track for row in contributor.call('notifications')[0]['rows'])
    assert creator.call('notifications')[0]['rows'][0]['read_at'] is None
    creator.call('read_notification', form=notification, headers={'X-CSRF-Token': 'wrong'}, status=403)
    unread = creator.call('notification_count')[0]['unread']
    assert creator.call('read_notification', form=notification)[0]['unread'] == unread - 1
    another_session = Client(options.url)
    another_session.login(options.users[0], passwords[0])
    assert another_session.call('notifications')[0]['rows'][0]['read_at']
    assert creator.call('read_all_notifications', form={})[0]['unread'] == 0
    assert all(row['read_at'] for row in another_session.call('notifications')[0]['rows'])
    assert creator.call('library_target', query=base | {'q': 'no match', 'page': 200})[0]['row']['track_id'] == track
    creator.call('remove_tag', form=base | {'tag_id': tree['tags'][0]['id']})
    creator.call('delete_track', form=base | {'confirm': 1}, status=403)
    administrator.call('delete_track', form=base | {'confirm': 1})
    creator.call('track', query=base, status=404)
    assert creator.call('library_target', query=base)[0]['row'] is None
    assert all(row['track_id'] != track for row in creator.call('notifications')[0]['rows'])
    actions = {row['action'] for row in creator.call('activity', query=base)[0]['rows']}
    assert actions >= {'version_uploaded', 'fork_created', 'master_changed', 'track_deleted',
                       'rating_added', 'rating_edited', 'rating_deleted', 'tag_added', 'tag_removed'}
    creator.call('logout', form={})
    creator.call('audio', query={'version': replacement}, status=401)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--url', default='http://127.0.0.1:18081')
    parser.add_argument('--mp3')
    parser.add_argument('--users', nargs=3, metavar=('CREATOR', 'CONTRIBUTOR', 'ADMIN'))
    options = parser.parse_args()
    if urllib.parse.urlparse(options.url).hostname not in ('127.0.0.1', '::1', 'localhost'):
        parser.error('Use a loopback development instance.')
    anonymous(options.url)
    print('Anonymous HTTP checks passed.')
    if options.mp3 and options.users:
        integration(options)
        print('Database-backed HTTP checks passed.')
    elif options.mp3 or options.users:
        parser.error('--mp3 and --users are required together.')
