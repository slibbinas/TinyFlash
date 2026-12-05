"""Vietinis serveris kurimui: servuoja site/, o produkto kelius (/tinylaser ir pan.)
atiduoda index.html - taip pat elgsis viesas adresas flash.tinyowllabs.com.
Paleidimas: python serve.py [prievadas]  (numatytasis 8790)."""
import http.server
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent / "site"


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def send_head(self):
        path = self.path.split("?", 1)[0].split("#", 1)[0]
        if not (ROOT / path.lstrip("/")).exists():
            self.path = "/index.html"
        return super().send_head()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8790
http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
