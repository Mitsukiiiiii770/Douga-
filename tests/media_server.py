"""URL取り込みのテスト用サーバー。動画サイトと同じく、途中からの読み出しに応える。"""

import re
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class RangeHandler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self) -> None:
        path = Path(self.translate_path(self.path))
        wanted = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
        if not path.is_file() or not wanted:
            return super().do_GET()
        data = path.read_bytes()
        start = int(wanted[1])
        end = min(int(wanted[2] or len(data) - 1), len(data) - 1)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(str(path)))
        self.send_header("Content-Range", f"bytes {start}-{end}/{len(data)}")
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers()
        self.wfile.write(data[start:end + 1])

    def end_headers(self) -> None:
        self.send_header("Accept-Ranges", "bytes")
        super().end_headers()

    def copyfile(self, source, outputfile) -> None:
        try:
            super().copyfile(source, outputfile)
        except ConnectionError:
            pass  # 相手が途中で読むのをやめただけ

    def log_message(self, *args) -> None:
        pass


def create_server(folder: Path, port: int = 0) -> ThreadingHTTPServer:
    class Server(ThreadingHTTPServer):
        daemon_threads = True

        def handle_error(self, request, client_address) -> None:
            pass

    return Server(("127.0.0.1", port), lambda *a: RangeHandler(*a, directory=str(folder)))


if __name__ == "__main__":
    create_server(Path(__file__).resolve().parents[1] / "samples", 8765).serve_forever()
