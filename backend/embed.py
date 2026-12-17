"""ほかのアプリ（Douga）の中で動かすための入口。

標準出力に1行1件のJSONで出来事を知らせ、標準入力から1行1件のJSONで指示を受ける。
標準入力が閉じたら（＝親のアプリが終わったら）、変換を止めて片付けて終わる。
約束の全体は integration/README.md にある。変えるときは、古い組み込み先が動くかを必ず確かめる。
"""

import argparse
import json
import os
import socket
import sys
import threading
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

import uvicorn

from backend.api.jobs import explain
from backend.core.tools import use_tool_dirs
from backend.version import PROTOCOL, VERSION

HOST = "127.0.0.1"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="gifmaker-embed")
    parser.add_argument("--output-dir", type=Path, required=True, help="できたファイルの保存先")
    parser.add_argument("--tools-dir", type=Path, action="append", default=[],
                        help="ffmpegなどを先に探すフォルダ（何度でも書ける）")
    parser.add_argument("--theme", choices=("light", "dark"), help="省くとWindowsの設定に合わせる")
    # 新しい組み込み先が知らない引数を渡してきても、止まらずに動く
    args, _ = parser.parse_known_args(argv)

    use_tool_dirs(args.tools_dir)
    Host(args.output_dir, args.theme).run()
    return 0


class Host:
    """親のアプリとのやり取り。"""

    def __init__(self, output_dir: Path, theme: str | None) -> None:
        from backend.api.main import create_app

        self._print_lock = threading.Lock()
        self._app = create_app(
            output_dir,
            on_saved=lambda path: self._tell("saved", path=str(path), name=path.name,
                                             size=path.stat().st_size),
            on_reveal=lambda path: self._tell("reveal", path=str(path)),
        )
        self._socket = socket.socket()
        self._socket.bind((HOST, 0))  # 空いているポートをWindowsに選ばせる
        query = {"embed": "1"} | ({"theme": theme} if theme else {})
        self._url = f"http://{HOST}:{self._socket.getsockname()[1]}/?{urlencode(query)}"
        self._server = uvicorn.Server(uvicorn.Config(
            self._app, log_level="warning", timeout_graceful_shutdown=2,
        ))

    def run(self) -> None:
        threading.Thread(target=self._follow_parent, daemon=True).start()
        self._server.run(sockets=[self._socket])

    def _follow_parent(self) -> None:
        while not self._server.started:
            if self._server.should_exit:
                return
            threading.Event().wait(0.05)
        self._tell("ready", url=self._url, version=VERSION, protocol=PROTOCOL)
        for line in _read_lines():
            if not line.strip():
                continue
            try:
                message = json.loads(line)
                command = message["command"]
            except (ValueError, TypeError, KeyError):
                continue
            if command == "quit":
                break
            self._obey(command, message)
        self._server.should_exit = True

    def _obey(self, command: str, message: dict[str, Any]) -> None:
        workspace = self._app.state.workspace
        reply = {"id": message.get("id")}
        try:
            if command == "open":
                source = workspace.open_file(Path(message["path"]))
                self._tell("opened", **reply, url=f"{self._url}#source={source.id}")
            elif command == "output_dir":
                workspace.output_dir = Path(message["path"])
            else:
                self._tell("failed", **reply, message=f"この版のgifmakerにはない操作です: {command}")
        except Exception as e:
            self._tell("failed", **reply, message=explain(e))

    def _tell(self, event: str, **values: Any) -> None:
        line = json.dumps({"event": event, **values}) + "\n"  # 英数字だけになるので、文字コードに左右されない
        with self._print_lock:
            try:
                sys.stdout.write(line)
                sys.stdout.flush()
            except OSError:  # 親がもう居ない。標準入力も閉じるので、そちらで終わる
                pass


def _read_lines():
    """標準入力を1行ずつ。sys.stdinだと、終了時に読み込み待ちのロックで落ちることがある。"""
    rest = b""
    while chunk := _read_chunk():
        *lines, rest = (rest + chunk).split(b"\n")
        yield from lines


def _read_chunk() -> bytes:
    try:
        return os.read(0, 65536)
    except OSError:
        return b""


if __name__ == "__main__":
    sys.exit(main())
