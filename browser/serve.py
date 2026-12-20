"""Local static server for the Playwright suite."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class TestServer(ThreadingHTTPServer):
    # Browsers can open more connections in parallel than Python's default of five.
    request_queue_size = 64


if __name__ == '__main__':
    handler = partial(SimpleHTTPRequestHandler, directory=Path(__file__).resolve().parents[1])
    with TestServer(('127.0.0.1', 8791), handler) as server:
        server.serve_forever()
