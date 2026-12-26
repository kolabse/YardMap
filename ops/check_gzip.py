"""Verify YardMap's negotiated gzip and identity responses against Git blobs."""
import argparse
import gzip
import hashlib
import ipaddress
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from email.parser import BytesParser

import check_release as release


def fetch(path, address, encoding, etag=None):
    args = ['curl', '-q', '--silent', '--show-error', '--http1.1', '--noproxy', '*',
            '--max-time', '15', '--include', '-H', 'Accept-Encoding: ' + encoding]
    if address:
        args += ['--resolve', f'{release.HOST}:443:{address}']
    if etag:
        args += ['-H', 'If-None-Match: ' + etag]
    raw = subprocess.check_output([*args, f'https://{release.HOST}/{path}'], timeout=20)
    head, sep, body = raw.partition(b'\r\n\r\n')
    status, _, fields = head.partition(b'\r\n')
    if not sep or status.split()[1] != b'200':
        raise ValueError(f'{path} {encoding}: {status!r}')
    return BytesParser().parsebytes(fields), body


def verify(path, oid, address, enabled, previous):
    sizes = []
    for encoding in ['identity', 'gzip']:
        headers, body = fetch(path, address, encoding, previous if encoding == 'gzip' else None)
        sizes.append(len(body))
        compressed = enabled and encoding == 'gzip'
        if headers.get('Content-Encoding', 'identity').lower() != ('gzip' if compressed else 'identity'):
            raise ValueError(f'{path} unexpected encoding for {encoding}')
        vary = ','.join(headers.get_all('Vary', [])).lower().split(',')
        if enabled and 'accept-encoding' not in [v.strip() for v in vary]:
            raise ValueError(f'{path} missing Vary for {encoding}')
        if 'no-cache' not in headers.get('Cache-Control', ''):
            raise ValueError(f'{path} cache policy changed')
        data = gzip.decompress(body) if compressed else body
        if hashlib.sha1(f'blob {len(data)}\0'.encode() + data).hexdigest() != oid:
            raise ValueError(f'{path} content differs from main')
    return sizes


def check_sizes(sizes, html):
    startup = re.sub(r'<template\b[^>]*>.*?</template>', '', html, flags=re.S)
    def deferred(path):
        return sizes.get(path, 0) if path in html and path not in startup else 0
    review = deferred('js/apply-entry.js')
    registry = deferred('js/registry.js')
    export = deferred('js/export.js')
    initial = sum(sizes.values()) - review - registry - export
    if initial > 110000 or review > 5000 or registry > 3000 or export > 6000:
        raise ValueError(f'Compressed JS+CSS: initial {initial}/110000, review {review}/5000, registry {registry}/3000, export {export}/6000')
    return initial, review, registry, export


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--ip', required=True, type=ipaddress.IPv4Address)
    parser.add_argument('--before', action='store_true')
    parser.add_argument('--previous-script-etag', help='ETag of script.js from an older release')
    args = parser.parse_args()
    ip = str(args.ip)
    sha = release.main_sha()
    files = release.manifest(sha)
    errors = release.dns_errors(ip)
    if errors:
        raise ValueError(errors)
    assets = [path for path in files if path.endswith(('.css', '.js'))]
    for address in [None, ip]:
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = [pool.submit(verify, path, files[path], address, not args.before,
                                   args.previous_script_etag if path == 'script.js' else None)
                       for path in assets]
            plain, negotiated = map(sum, zip(*(r.result() for r in results)))
        print(sha, address or 'normal', len(assets), plain, negotiated, flush=True)
        if not args.before:
            print('Initial, review, registry, export:', check_sizes({k:r.result()[1] for k,r in zip(assets,results)}, release.git('show', sha+':index.html')))
    if sha != release.main_sha():
        raise ValueError('main changed during verification')


if __name__ == '__main__':
    main()
