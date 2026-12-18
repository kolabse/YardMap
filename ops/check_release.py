"""Read-only comparison of main, the current symlink and both HTTPS routes."""
import argparse
import hashlib
import ipaddress
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

HOST = 'yardmap.mikefedd.ru'
REMOTE = 'https://github.com/kolabse/YardMap.git'
ROOT = Path(__file__).resolve().parents[1]
PUBLIC = {'index.html', 'script.js', 'style.css', 'docs/rules/placement-rules.md'}


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, timeout=60,
                                   env=dict(os.environ, GIT_TERMINAL_PROMPT='0')).decode()


def main_sha():
    sha, ref = git('ls-remote', '--exit-code', REMOTE, 'refs/heads/main').split()
    if ref != 'refs/heads/main' or not re.fullmatch('[a-f0-9]{40}', sha):
        raise ValueError('Invalid main reference')
    return sha


def manifest(sha):
    files = {}
    for entry in git('ls-tree', '-rz', sha).split('\0'):
        if not entry:
            continue
        meta, name = entry.split('\t', 1)
        if name in PUBLIC or re.fullmatch(r'js/[a-zA-Z0-9_.-]+\.js', name):
            mode, kind, oid = meta.split()
            if mode not in ('100644', '100755') or kind != 'blob':
                raise ValueError('Invalid asset ' + name)
            files[name] = oid
    if not PUBLIC <= files.keys():
        raise ValueError('Incomplete release')
    return files


def matches(sha, current):
    return current in ('releases/' + sha, '/var/www/yardmap/releases/' + sha)


def dns_errors(ip):
    try:
        records = socket.getaddrinfo(HOST, 443, socket.AF_INET, socket.SOCK_STREAM)
    except socket.gaierror as error:
        return [f'DNS {error}']
    addresses = {record[4][0] for record in records}
    return [f'DNS unexpected {addr}, expected {ip}' for addr in sorted(addresses - {ip})]


def fetch(path, address):
    args = ['curl', '-q', '-s', '--noproxy', '*', '--max-time', '12',
            '--write-out', '\n%{remote_ip} %{http_code}']
    if address:
        args.extend(['--resolve', HOST + ':443:' + address])
    result = subprocess.run([*args, 'https://' + HOST + '/' + path],
                            stdout=subprocess.PIPE, timeout=18)
    body, _, info = result.stdout.rpartition(b'\n')
    ip, _, status = info.decode('ascii').partition(' ')
    code = result.returncode
    if code == 6:
        return ip, 'DNS'
    if code in (35, 51, 58, 60, 77, 83, 90, 91):
        return ip, 'TLS'
    if code:
        return ip, 'CURL-' + str(code)
    return ip, body if status == '200' else 'HTTP ' + status


def probe(files, ip):
    errors = []
    for route, address in [('normal', None), ('direct', ip)]:
        def verify(name):
            actual, result = fetch('' if name == 'index.html' else name, address)
            issues = []
            if actual and actual != ip:
                issues.append('DNS ' + route + ' got ' + actual + ', expected ' + ip)
            if isinstance(result, str):
                issues.append(f'{result} {route} {name}')
            else:
                # Git hashes raw blob bytes, independent of checkout line endings.
                oid = hashlib.sha1(f'blob {len(result)}\0'.encode() + result).hexdigest()
                if oid != files[name]:
                    issues.append(f'CONTENT {route} {name}')
            return issues

        # Fail fast on a broken route but always test the second route.
        issues = verify('index.html')
        if not issues:
            with ThreadPoolExecutor(max_workers=4) as pool:
                for findings in pool.map(verify, sorted(files.keys() - {'index.html'})):
                    issues.extend(findings)
        if not issues:
            print(f'OK {route} {ip} files={len(files)}')
        errors.extend(issues)
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ip', required=True, type=ipaddress.IPv4Address)
    parser.add_argument('--current', help='Output of readlink /var/www/yardmap/current')
    args = parser.parse_args()
    try:
        current = args.current or os.readlink('/var/www/yardmap/current')
        sha = main_sha()
        print(f'main={sha} current={current}')
        errors = [] if matches(sha, current) else ['RELEASE current differs from main']
        errors.extend(dns_errors(str(args.ip)))
        errors.extend(probe(manifest(sha), str(args.ip)))
        if main_sha() != sha:
            print('main changed during verification, retry', file=sys.stderr)
            return 2
        for error in errors:
            print(error)
        return int(bool(errors))
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print('Check incomplete, verify current link and fetch main:', error, file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
