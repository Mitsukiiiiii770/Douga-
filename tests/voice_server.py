"""VOICEVOX のふりをする小さなサーバー。

テストは外へつながない。本物を入れないと確かめられないのでは、
直すたびに手で試すことになる。
"""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlparse

SPEAKERS = [
    {"name": "だれか", "styles": [{"id": 1, "name": "ふつう"}, {"id": 2, "name": "元気"}]},
    {"name": "べつのだれか", "styles": [{"id": 3, "name": "ふつう"}]},
]

# wav の見出しだけ。中身は要らない（渡せたかどうかを見る）
WAV = b"RIFF\x24\x00\x00\x00WAVEfmt " + bytes(16) + b"data" + bytes(4)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # 黙らせる
        pass

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/version":
            return self._send(b'"0.0.0-test"')
        if path == "/speakers":
            return self._send(json.dumps(SPEAKERS).encode("utf-8"))
        self.send_error(404)

    def do_POST(self):
        parsed = urlparse(self.path)
        query = parse_qs(parsed.query)
        if parsed.path == "/audio_query":
            text = (query.get("text") or [""])[0]
            if not text:
                return self.send_error(400, "text required")
            self.server.asked.append({"text": text, "speaker": (query.get("speaker") or [""])[0]})
            return self._send(json.dumps({"text": text, "speedScale": 1.0}).encode("utf-8"))
        if parsed.path == "/synthesis":
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length) or b"{}")
            self.server.recipes.append(body)
            return self._send(WAV, "audio/wav")
        self.send_error(404)

    def _send(self, body: bytes, kind: str = "application/json"):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Fake:
    def __init__(self) -> None:
        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.server.asked = []
        self.server.recipes = []
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    @property
    def asked(self):
        return self.server.asked

    @property
    def recipes(self):
        return self.server.recipes

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()
