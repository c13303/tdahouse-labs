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
    for action in ['library', 'track', 'master_discussion', 'activity', 'audio', 'authors', 'tags']:
        client.call(action, status=401, query={'version': 1})
    client.call('create_track', form={'title': 'Denied'}, headers={'X-CSRF-Token': 'wrong'}, status=403)
    client.call('create_track', form={'title': 'Denied'}, status=401)


def integration(options):
    import getpass
    original = pathlib.Path(options.mp3).read_bytes()
    creator = Client(options.url)
    contributor = Client(options.url)
    administrator = Client(options.url)
    for client, name in zip([creator, contributor, administrator], options.users):
        client.login(name, getpass.getpass(f'Password for {name}: '))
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
    tree = creator.call('track', query=base)[0]
    assert [n['parent_id'] for n in tree['versions']] == [None, root, root]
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
    assert downloaded == original and headers['Content-Disposition'].startswith('attachment')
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
    creator.call('remove_tag', form=base | {'tag_id': tree['tags'][0]['id']})
    creator.call('delete_track', form=base | {'confirm': 1}, status=403)
    administrator.call('delete_track', form=base | {'confirm': 1})
    creator.call('track', query=base, status=404)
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
