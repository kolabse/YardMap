import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import check_release


class CacheLab(unittest.TestCase):
    def test_pilot_budget(self):
        from migration_lab import admit
        # A full set, staging copy and rollback reserve must fit before switching.
        self.assertTrue(admit(100, 300, 400, 50, 550, 200))
        self.assertFalse(admit(101, 300, 400, 50, 550, 200))
        self.assertFalse(admit(100, 300, 400, 50, 549, 200))

    def test_build(self):
        import cache_lab as lab
        with TemporaryDirectory() as folder:
            root = Path(folder)
            files = {'index.html': b'<link href="style.css"><script src="script.js"></script>',
                     'style.css': b'body{}', 'script.js': b'one'}
            first = lab.build(root, 'a', files)
            second = lab.build(root, 'b', dict(files, **{'script.js': b'two'}))
            self.assertEqual(first['style.css'], second['style.css'])
            self.assertNotEqual(first['script.js'], second['script.js'])
            self.assertEqual((root/first['script.js']).read_bytes(), b'one')
            self.assertEqual(first['script.js'], 'assets/7692c3ad3540bb803c020b3aee66cd8887123234ea0c6e7143c0add73ff431ed/script.js')
            self.assertIn(first['script.js'].encode(), (root/'releases/a/index.html').read_bytes())
            self.assertEqual((root/'releases/a/script.js').read_bytes(), b'one')
            (root/first['style.css']).write_bytes(b'changed')
            with self.assertRaises(ValueError):
                lab.build(root, 'c', files)

    def test_unmapped(self):
        import cache_lab as lab
        with TemporaryDirectory() as folder:
            for html in [b'<script src="other.js"></script>', b'<script src="script.js?v=3"></script>']:
                with self.assertRaises(ValueError):
                    lab.build(Path(folder), 'bad', {'index.html': html, 'script.js': b'one'})

    @unittest.skipUnless(os.environ.get('YARDMAP_NGINX_TEST') == '1', 'requires local Docker')
    def test_nginx(self):
        import cache_lab as lab
        lab.run(check_release.git('rev-parse', 'HEAD').strip())
