"""HTTPS cache migration experiment, isolated from production."""
import argparse
import gzip
import hashlib
import http.client
import json
import ssl
import subprocess as sp
from pathlib import Path
from unittest.mock import patch

import cache_lab
import check_release
import check_gzip
import report_cache


def admit(used, new_assets, limit, stage, free, reserve):
    """Conservative pilot gate. All arguments in bytes, no credit for future cleanup."""
    return used + new_assets <= limit and stage + new_assets + reserve <= free


def configure(root):
    sp.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
            '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1',
            '-keyout', str(root/'key.pem'), '-out', str(root/'cert.pem')],
           check=True, stdout=sp.DEVNULL, stderr=sp.PIPE)
    conf = root/'cache-lab.conf'
    text = conf.read_text().replace('listen 80;', 'listen 80 ssl;').replace('listen 81;', 'listen 81 ssl;')
    text = text.replace('if_modified_since exact;', 'etag off; if_modified_since off;')
    text = text.replace('location /assets/ {', '''location ~ ^/(style[.]css|script[.]js|js/[^/]+[.]js)$ {
        root /srv/legacy;
    }
    location /assets/ { etag on; if_modified_since exact;''')
    conf.write_text('ssl_certificate /lab/cert.pem;\nssl_certificate_key /lab/key.pem;\n'+text)


def checks(root, container, shell, output, versions, source):
    context = ssl.create_default_context(cafile=str(root/'cert.pem'))

    def get(path, encoding='identity', headers=None, port=8794):
        conn = http.client.HTTPSConnection('127.0.0.1', port, context=context, timeout=15)
        try:
            conn.request('GET', '/'+path, headers={'Accept-Encoding': encoding, **(headers or {})})
            r = conn.getresponse()
            return r.status, r.headers, r.read()
        finally:
            conn.close()

    def verify(path, expected, policy):
        for encoding in ['identity', 'gzip']:
            status, h, body = get(path, encoding)
            assert status == 200 and h['Cache-Control'] == policy, path
            if path.endswith(('.css', '.js')):
                assert h.get('Content-Encoding', 'identity') == encoding and 'Accept-Encoding' in h['Vary']
            assert (gzip.decompress(body) if h.get('Content-Encoding') == 'gzip' else body) == expected, path

    def oid(data):
        return hashlib.sha1(f'blob {len(data)}\0'.encode()+data).hexdigest()

    def local_fetch(path, address, encoding, previous):
        status, headers, body = get(path, encoding)
        assert status == 200
        return headers, body

    original = {name: oid(body) for name, body in source.items()}
    built = dict(original)
    built['index.html'] = oid((root/'releases/base/index.html').read_bytes())
    def release_fetch(path, address):
        status, _, body = get(path)
        assert status == 200
        return None, body

    with patch.object(check_release, 'fetch', release_fetch):
        assert check_release.probe(original, '127.0.0.1') == ['CONTENT normal index.html','CONTENT direct index.html']
        assert not check_release.probe(built, '127.0.0.1')
    with patch.object(check_gzip, 'fetch', local_fetch):
        for name in versions['base'][1]:
            check_gzip.verify(name, original[name], None, True, None)

    # Control: same size and timestamp with stock nginx validators.
    shell('cd /srv; cp -p releases/one/script.js plain/script.js')
    old = get('script.js', port=8795)
    shell('cd /srv; cp -p releases/two/script.js plain/script.js')
    assert old[2] != get('script.js', port=8795)[2]
    assert get('script.js', headers={'If-None-Match':old[1]['ETag']}, port=8795)[0] == 304
    shell('cd /srv; ln -s releases/one next; mv -Tf next current')
    prior = {path:get(path) for path in ['', 'script.js', 'style.css']}
    shell('''cd /srv
        ln -s releases/one first
        ln -s releases/two second
        for i in 1 2 3; do
            start=$(date +%s)
            mv -Tf first current
            mv -Tf second current
            if [ "$start" = "$(date +%s)" ]; then exit 0; fi
            ln -s releases/one first; ln -s releases/two second
        done
        exit 1''')
    for path in ['', 'script.js', 'style.css']:
        first = prior[path]
        current = get(path)
        assert first[0] == current[0] == 200 and not current[1].get('ETag')
        assert first[1]['Last-Modified'] == current[1]['Last-Modified']
        assert first[2] != current[2] and len(first[2]) == len(current[2])
        for header in [{'If-Modified-Since':first[1]['Last-Modified']}, {'If-None-Match':old[1]['ETag']}]:
            status, _, body = get(path, headers=header)
            assert status == 200 and body == current[2]
    # Actual ENOSPC in a separate tmpfs. A failed stage must not switch current.
    shell('''cd /srv
        if LC_ALL=C cp -r releases/three /limited/stage 2>/tmp/full; then
            ln -s /limited/stage next; mv -Tf next current
            exit 1
        fi
        grep -q 'No space left on device' /tmp/full
        test "$(readlink current)" = releases/two''')
    verify('', (root/'releases/two/index.html').read_bytes(), 'no-cache')
    sp.run(['node','migration80.js',container,str(output.resolve())], cwd=check_release.ROOT/'browser',
           check=True, timeout=300)
    for name in versions['one'][1]:
        verify(name, versions['one'][0][name], 'no-cache')
    # A pinned legacy path no longer matches the new version's source.
    with patch.object(check_gzip, 'fetch', local_fetch):
        try:
            check_gzip.verify('script.js', oid(versions['two'][0]['script.js']), None, True, None)
        except ValueError as exc:
            assert 'content differs' in str(exc)
        else:
            raise AssertionError('Legacy script unexpectedly matches two')
    shell('cd /srv; ln -s releases/one next; mv -Tf next current; rm -r releases/two')
    verify('', (root/'releases/one/index.html').read_bytes(), 'no-cache')
    for files, paths in versions.values():
        for name, path in paths.items():
            verify(path, files[name], cache_lab.IMMUTABLE)
    asset = versions['two'][1]['script.js']
    tag = get(asset)[1]['ETag']
    assert tag and get(asset, headers={'If-None-Match':tag})[0] == 304
    status, h, _ = get('assets/'+'0'*64+'/script.js')
    assert status == 404 and h['Cache-Control'] == 'no-store'
    sizes = {p:len(files[n]) for files,paths in versions.values() for n,p in paths.items()}
    summary = dict(unique=len(sizes), asset_bytes=sum(sizes.values()),
                   full_set=sum(len(source[n]) for n in versions['base'][1]),
                   release_bytes=sum(p.stat().st_size for p in (root/'releases/base').rglob('*') if p.is_file()),
                   stock_same_second=304, mutable_same_second=200, immutable_repeat=304,
                   enospc='current unchanged', rollback='two to one', original_manifest='index.html mismatch',
                   built_manifest='ok', pinned_script='does not match new Git blob')
    limit, reserve = 256*1024**2, 128*1024**2
    required = summary['release_bytes'] + summary['full_set'] + reserve
    assert admit(summary['asset_bytes'], summary['full_set'], limit, summary['release_bytes'], required, reserve)
    assert not admit(summary['asset_bytes'], summary['full_set'], limit, summary['release_bytes'], required-1, reserve)
    summary.update(asset_limit=limit, free_reserve=reserve, required_free=required,
                   remaining_sets=(limit-summary['asset_bytes'])//summary['full_set'])
    (output/'checks.json').write_text(json.dumps(summary,indent=2)+'\n')
    print(summary)


def run(root, container, shell, output, sha, versions, source, checks_only):
    output.mkdir(parents=True, exist_ok=True)
    manifest = output/'manifest.json'
    if checks_only and manifest.exists() and json.loads(manifest.read_text())['git'] != sha:
        raise ValueError('Use a new folder for a different commit')
    manifest.write_text(json.dumps({'git': sha, 'paths': versions['base'][1]}, indent=2)+'\n', encoding='utf8')
    shell('cd /srv; ln -s current legacy; cp -r releases/one releases/old; '
          'find releases/one releases/two -type f -exec touch -t 202601010000.00 {} +')
    (root/'old.html').write_bytes(versions['one'][0]['index.html'])
    shell('cp /lab/old.html /srv/releases/old/index.html')
    if not checks_only:
        sp.run(['node', 'cache73.js', str(root/'access.log'), str(output.resolve()), container, 'https'],
               cwd=check_release.ROOT/'browser', check=True, timeout=1800)
        report_cache.summarize(output)
    checks(root, container, shell, output, versions, source)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--checks-only', action='store_true')
    args = parser.parse_args()
    cache_lab.run(check_release.git('rev-parse', 'HEAD').strip(), args.output,
                  https=True, checks_only=args.checks_only)
