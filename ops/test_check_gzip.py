import gzip
import hashlib
import unittest
from email.message import Message
from unittest.mock import patch

import check_gzip


class Negotiation(unittest.TestCase):
    def test_separate_budgets(self):
        sizes = {'script.js':110000, 'js/apply-entry.js':5000, 'js/registry.js':3000, 'js/export.js':6000}
        html = ''.join(f'<template><script src="{p}"></script></template>' for p in sizes if p.startswith('js/'))
        self.assertEqual(check_gzip.check_sizes(sizes, html), (110000, 5000, 3000, 6000))
        with self.assertRaises(ValueError):
            check_gzip.check_sizes(sizes, html+'<script src="js/export.js"></script>')
        for path in sizes:
            with self.assertRaises(ValueError):
                check_gzip.check_sizes({**sizes, path:sizes[path]+1}, html)

    def setUp(self):
        self.data = b'const yardmap = true;\n' * 40
        self.oid = hashlib.sha1(f'blob {len(self.data)}\0'.encode() + self.data).hexdigest()
        self.plain = Message()
        self.plain['Cache-Control'] = 'no-cache'
        self.plain['Vary'] = 'Origin, Accept-Encoding'
        self.zipped = Message()
        self.zipped['Content-Encoding'] = 'gzip'
        self.zipped['Cache-Control'] = 'no-cache'
        self.zipped['Vary'] = 'accept-encoding'

    def check(self, body):
        with patch.object(check_gzip, 'fetch', side_effect=[
                (self.plain, self.data), (self.zipped, body)]) as fetch:
            result = check_gzip.verify('script.js', self.oid, None, True, '"previous"')
            self.assertEqual(fetch.call_args_list[0].args[-1], None)
            self.assertEqual(fetch.call_args_list[1].args[-1], '"previous"')
            return result

    def test_roundtrip(self):
        compressed = gzip.compress(self.data)
        self.assertEqual(self.check(compressed), [len(self.data), len(compressed)])

    def test_stale_content(self):
        with self.assertRaisesRegex(ValueError, 'differs'):
            self.check(gzip.compress(b'old release'))

    def test_missing_vary(self):
        del self.plain['Vary']
        with self.assertRaisesRegex(ValueError, 'missing Vary'):
            self.check(gzip.compress(self.data))

    def test_uncompressed_response(self):
        del self.zipped['Content-Encoding']
        with self.assertRaisesRegex(ValueError, 'unexpected encoding'):
            self.check(self.data)
