"""Opt-in local nginx comparison. Run from the repository root with Docker."""
from pathlib import Path
import gzip
import http.client
import os
import subprocess
import tempfile
import time
import unittest
from check_gzip import check_sizes


@unittest.skipUnless(os.environ.get('YARDMAP_NGINX_TEST') == '1', 'requires local Docker')
class Compression(unittest.TestCase):
    def test_release(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ['index.html', 'script.js', 'style.css', *subprocess.check_output(
                    ['git', 'ls-files', 'js/*.js'], text=True).splitlines()]:
                file = root/name
                file.parent.mkdir(exist_ok=True)
                file.write_bytes(subprocess.check_output(['git', 'show', 'HEAD:'+name]))
            conf = root/'default.conf'
            conf.write_text('''
                server { listen 80; root /site; gzip on; add_header Cache-Control no-cache; }
                server { listen 81; root /site; add_header Cache-Control no-cache;
                    include /site/gzip.conf;
                }
            ''', encoding='ascii')
            snippet = Path(__file__).with_name('gzip.conf')
            (root/'gzip.conf').write_bytes(snippet.read_bytes() if snippet.exists() else b'gzip on;')
            container = subprocess.check_output([
                'docker', 'run', '--rm', '-d', '-p', '127.0.0.1:8792:80', '-p', '127.0.0.1:8793:81',
                '-v', f'{root}:/site:ro', '-v', f'{conf}:/etc/nginx/conf.d/default.conf:ro',
                'nginx:latest'], text=True).strip()
            try:
                for attempt in range(50):
                    try:
                        self.fetch('index.html')
                        break
                    except (OSError, http.client.HTTPException):
                        if attempt==49:
                            raise
                        time.sleep(.1)
                sizes = {}
                for file in [*root.glob('*.css'), *root.glob('*.js'), *root.glob('js/*.js')]:
                    name = file.relative_to(root).as_posix()
                    headers, data = self.fetch(name)
                    self.assertEqual(headers.get('Content-Encoding'), 'gzip', name)
                    self.assertIn('Accept-Encoding', headers.get('Vary', ''))
                    self.assertEqual(gzip.decompress(data), file.read_bytes())
                    self.assertEqual(self.fetch(name, 'identity')[1], file.read_bytes())
                    sizes[name] = len(data)
                print('Initial, review, registry, export:', check_sizes(sizes, (root/'index.html').read_text(encoding='utf-8')), flush=True)
                if os.environ.get('YARDMAP_BENCH') == '1':
                    for target in ['plain','gzip']:
                        subprocess.run(['node','startup.js',target],cwd='browser',check=True)
                file = root/'style.css'
                original = file.read_bytes()
                for version in [original+b'\n/* next */', original]:
                    headers,_ = self.fetch('style.css')
                    file.write_bytes(version)
                    _,data = self.fetch('style.css',tag=headers['ETag'])
                    self.assertEqual(gzip.decompress(data),version)
            finally:
                subprocess.run(['docker','stop',container],check=True)

    def fetch(self,name,encoding='gzip',tag=None):
        conn=http.client.HTTPConnection('127.0.0.1',8793,timeout=5)
        try:
            headers={'Accept-Encoding':encoding}
            if tag:
                headers['If-None-Match']=tag
            conn.request('GET','/'+name,headers=headers)
            response=conn.getresponse()
            self.assertEqual(response.status,200)
            return response.headers,response.read()
        finally:
            conn.close()


if __name__=='__main__':
    unittest.main()
