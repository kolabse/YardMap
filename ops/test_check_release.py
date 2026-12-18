import hashlib
import subprocess
import unittest
from unittest.mock import patch
import check_release as check


@patch('builtins.print', new=lambda *args, **kwargs: None)
class ReleaseTest(unittest.TestCase):
    def test_independent_probe(self):
        sha = 'a' * 40
        with patch('sys.argv', ['check_release', '--ip', '192.0.2.1', '--current', 'releases/' + sha]), \
                patch.object(check, 'main_sha', return_value=sha), \
                patch.object(check, 'manifest', return_value={}), \
                patch.object(check, 'dns_errors', return_value=[]), \
                patch.object(check, 'probe', return_value=[]) as probe:
            self.assertEqual(check.main(), 0)
            probe.return_value = ['TLS normal index.html']
            self.assertEqual(check.main(), 1)
            probe.return_value = []
            with patch.object(check, 'main_sha', side_effect=[sha, 'b' * 40]):
                self.assertEqual(check.main(), 2)

    def test_routes(self):
        ip = '192.0.2.1'
        files = {'index.html': hashlib.sha1(b'blob 2\0ok').hexdigest()}
        for normal, direct, expected in [
            ((ip, b'ok'), (ip, b'ok'), []),
            (('192.0.2.2', b'ok'), (ip, b'ok'), ['DNS']),
            (('192.0.2.2', 'TLS'), (ip, b'ok'), ['DNS', 'TLS']),
            (('', 'DNS'), (ip, b'ok'), ['DNS']),
            ((ip, b'ok'), (ip, 'TLS'), ['TLS']),
            ((ip, b'old'), (ip, b'ok'), ['CONTENT']),
            ((ip, b'ok'), (ip, 'HTTP 404'), ['HTTP 404']),
        ]:
            with self.subTest(normal=normal, direct=direct), patch.object(
                    check, 'fetch', side_effect=[normal, direct]) as fetch:
                errors = check.probe(files, ip)
                self.assertEqual([e.split()[0] if not e.startswith('HTTP') else e[:8]
                                  for e in errors], expected)
                self.assertEqual(fetch.call_count, 2)

    def test_tls_verification_and_no_redirects(self):
        with patch.object(subprocess, 'run', return_value=subprocess.CompletedProcess(
                [], 60, b'\n192.0.2.1 000')) as run:
            self.assertEqual(check.fetch('', '192.0.2.1'), ('192.0.2.1', 'TLS'))
            args = run.call_args.args[0]
            self.assertIn('--resolve', args)
            self.assertIn('https://yardmap.mikefedd.ru/', args)
            self.assertFalse(set(args) & {'-k', '--insecure', '-L', '--location'})

    def test_release_identity(self):
        sha = 'a' * 40
        self.assertTrue(check.matches(sha, 'releases/' + sha))
        self.assertFalse(check.matches(sha, 'releases/' + 'b' * 40))
        self.assertFalse(check.matches(sha, 'other/' + sha))

    def test_dns_even_if_tls_hides_remote_ip(self):
        with patch('socket.getaddrinfo', return_value=[
                (2, 1, 6, '', ('192.0.2.2', 443)), (2, 1, 6, '', ('192.0.2.1', 443))]):
            self.assertEqual(check.dns_errors('192.0.2.1'),
                             ['DNS unexpected 192.0.2.2, expected 192.0.2.1'])

    def test_nested_asset_mismatch(self):
        ip = '192.0.2.1'
        oid = hashlib.sha1(b'blob 2\0ok').hexdigest()
        with patch.object(check, 'fetch', side_effect=[
                (ip, b'ok'), (ip, b'old'), (ip, b'ok'), (ip, b'ok')]):
            self.assertEqual(check.probe({'index.html': oid, 'js/app.js': oid}, ip),
                             ['CONTENT normal js/app.js'])
