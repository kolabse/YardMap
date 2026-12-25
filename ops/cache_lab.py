"""Disposable loopback nginx lab. Never connects to the deployed site."""
import gzip
import hashlib
import http.client
import json
import shutil
import subprocess as sp
import tempfile
import time
from html.parser import HTMLParser
from pathlib import Path

import check_release

HERE = Path(__file__).parent.resolve()
ASSETS = ('style.css', 'script.js')
IMMUTABLE = 'public, max-age=31536000, immutable'


class References(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []

    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'link'):
            path = dict(attrs).get('src' if tag == 'script' else 'href')
            if path:
                self.paths.append(path)


def build(root, version, files):
    paths = {}
    html = files['index.html'].decode()
    for name, body in files.items():
        if not name.endswith(('.css', '.js')):
            continue
        path = 'assets/' + hashlib.sha256(body).hexdigest() + '/' + name
        target = root/path
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            if target.read_bytes() != body:
                raise ValueError('Asset changed: ' + path)
        else:
            target.write_bytes(body)
        paths[name] = path
        html = html.replace('"'+name+'"', '"/'+path+'"')
    refs = References()
    refs.feed(html)
    if sorted(refs.paths) != sorted('/'+p for p in paths.values()):
        raise ValueError('HTML does not match the public CSS/JS manifest')
    release = root/'releases'/version
    release.mkdir(parents=True)
    for name, body in files.items():
        target = release/name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(html.encode() if name == 'index.html' else body)
    return paths


def fetch(path, encoding='identity', tag=None, port=8794, modified=None):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
    try:
        headers = {'Accept-Encoding': encoding}
        if tag:
            headers['If-None-Match'] = tag
        if modified:
            headers['If-Modified-Since'] = modified
        conn.request('GET', '/'+path, headers=headers)
        res = conn.getresponse()
        return res.status, res.headers, res.read()
    finally:
        conn.close()


def verify(path, expected, policy):
    for encoding in ['identity', 'gzip']:
        status, headers, body = fetch(path, encoding)
        assert status == 200 and headers['Cache-Control'] == policy, (path, status, headers.items())
        if path.endswith(('.js', '.css')):
            assert 'Accept-Encoding' in headers.get('Vary', ''), path
            assert headers.get('Content-Encoding', 'identity') == encoding, path
        if headers.get('Content-Encoding') == 'gzip':
            body = gzip.decompress(body)
        assert body == expected, path


def run(sha, output=None, *, https=False, checks_only=False):
    if not __debug__:
        raise RuntimeError('Run without -O')
    manifest = check_release.manifest(sha)
    source = {name: sp.check_output(['git', 'cat-file', 'blob', oid], cwd=check_release.ROOT)
              for name, oid in manifest.items()}
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        for name in ['gzip.conf', 'cache-lab.conf']:
            shutil.copyfile(HERE/name, root/name)
        if https:
            import migration_lab
            migration_lab.configure(root)
        (root/'access.log').touch()
        for name, body in source.items():
            dest = root/'plain'/name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(body)
        versions = {}
        for label in ['base', 'one', 'two', 'three']:
            files = source.copy()
            if label != 'base':
                files['index.html'] = files['index.html'].replace(b'<html ', f'<html data-build="{label}" '.encode())
                files['style.css'] += f'\n:root{{--build-marker:{label}}}'.encode()
                files['script.js'] += f'\nwindow.buildMarker="{label}";'.encode()
            paths = build(root, label, files)
            # Dialogs load their scripts only after a click.
            assert len(set(paths) - {'js/apply-entry.js', 'js/registry.js', 'js/export.js'}) == 25
            versions[label] = (files, paths)
        container = sp.check_output([
            'docker', 'run', '--rm', '--pull=never', '-d',
            '-p', '127.0.0.1:8794:80', '-p', '127.0.0.1:8795:81',
            *(['--tmpfs', '/limited:size=128k'] if https else []),
            '-v', f'{root}:/lab', '-v', f'{root/"cache-lab.conf"}:/etc/nginx/conf.d/default.conf:ro',
            'nginx:latest'], text=True).strip()

        def shell(command):
            sp.run(['docker', 'exec', container, 'sh', '-ec', command], check=True)

        def activate(label):
            shell(f'cd /srv; ln -s releases/{label} next; mv -Tf next current')

        def check(label):
            files, paths = versions[label]
            html = (root/'releases'/label/'index.html').read_bytes()
            verify('', html, 'no-cache')
            verify('index.html', html, 'no-cache')
            for name, body in files.items():
                if name != 'index.html':
                    verify(name, body, 'no-cache')
                if name in paths:
                    verify(paths[name], body, IMMUTABLE)
            tag = fetch('')[1]['ETag']
            assert tag and fetch('', tag=tag)[0] == 304
            return tag

        try:
            # nginx validators use mtime and size. Give each release a distinct
            # second even for equal-length files built in one batch.
            shell('cp -r /lab/plain /lab/releases /lab/assets /srv/; '
                  'i=0; for v in base one two three; do '
                  'find /srv/releases/$v -type f -exec touch -t 202601010000.0$i {} +; i=$((i+1)); done')
            activate('base')
            if https:
                migration_lab.run(root, container, shell, output, sha, versions, source, checks_only)
                return
            for _ in range(50):
                try:
                    if fetch('')[0] == 200:
                        break
                except (OSError, http.client.HTTPException):
                    pass
                time.sleep(.1)
            check('base')
            for name in source:
                status, headers, body = fetch(name, port=8795)
                assert status == 200 and headers['Cache-Control'] == 'no-cache' and body == source[name]
            for missing in ['assets/'+'0'*64+'/script.js', 'missing.js']:
                status, headers, _ = fetch(missing)
                assert status == 404 and headers['Cache-Control'] == 'no-store'
            if output:
                output.mkdir(parents=True, exist_ok=True)
                (output/'manifest.json').write_text(json.dumps(
                    {'git': sha, 'paths': versions['base'][1]}, indent=2)+'\n', encoding='utf8')
                sp.run(['node', 'cache73.js', str(root/'access.log'), str(output.resolve()), container],
                       cwd=check_release.ROOT/'browser', check=True, timeout=1800)
            activate('one')
            old = check('one')
            old_script = fetch('script.js')[1]['ETag']
            activate('two')
            assert fetch('', tag=old)[0] == 200
            assert fetch('script.js', tag=old_script)[0] == 200
            second = check('two')
            shell('rm -r /srv/releases/one')
            for name, path in versions['one'][1].items():
                verify(path, versions['one'][0][name], IMMUTABLE)
            # Simulate a bad legacy file after switching, without touching shared assets.
            activate('three')
            third = fetch('')[1]
            check('three')
            shell('echo broken >> /srv/releases/three/script.js')
            try:
                check('three')
            except Exception as error:
                activate('two')
                if not isinstance(error, AssertionError) or str(error) != 'script.js':
                    raise
            else:
                raise AssertionError('Corrupt legacy script accepted')
            assert check('two') == second
            assert fetch('', tag=third['ETag'])[0] == 200
            assert fetch('', modified=third['Last-Modified'])[0] == 200
            for name in ASSETS:
                verify(versions['three'][1][name], versions['three'][0][name], IMMUTABLE)
            print('OK', sha, 'manifest, gzip, 304, 404, cleanup and rollback', flush=True)
        finally:
            sp.run(['docker', 'stop', container], check=True, stdout=sp.DEVNULL)


if __name__ == '__main__':
    import sys
    run(check_release.git('rev-parse', 'HEAD').strip(), Path(sys.argv[1]) if len(sys.argv)>1 else None)
