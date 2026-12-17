"""start.bat の中身。

8000〜8009 の空いているところで待ち受け、ブラウザで開く。すでに動いていれば
開くだけにする。画面は、無いか元のコードより新しくないときだけ組み直す。
"""

import socket
import subprocess
import sys
import webbrowser
from pathlib import Path

import uvicorn

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "frontend" / "dist"
SRC = ROOT / "frontend" / "src"
HOST = "127.0.0.1"
PORTS = range(8000, 8010)


def main() -> int:
    port = _running_port()
    if port:
        webbrowser.open(f"http://{HOST}:{port}/")
        print(f"すでに動いています: http://{HOST}:{port}/")
        return 0

    if _needs_build():
        print("画面を組み立てています。初回は数分かかります。")
        if not _build():
            return 1

    port = _free_port()
    if not port:
        print(f"{PORTS.start}〜{PORTS.stop - 1} が全て塞がっています。", file=sys.stderr)
        return 1

    from backend.api.main import create_app

    output = ROOT / "output"
    output.mkdir(exist_ok=True)
    webbrowser.open(f"http://{HOST}:{port}/")
    uvicorn.run(create_app(output), host=HOST, port=port, log_level="warning")
    return 0


def _needs_build() -> bool:
    index = DIST / "index.html"
    if not index.is_file():
        return True
    newest = max((path.stat().st_mtime for path in SRC.rglob("*") if path.is_file()), default=0)
    return newest > index.stat().st_mtime


def _build() -> bool:
    npm = "npm.cmd" if sys.platform == "win32" else "npm"
    folder = ROOT / "frontend"
    if not (folder / "node_modules").is_dir():
        if subprocess.run([npm, "ci", "--no-audit", "--no-fund"], cwd=folder).returncode != 0:
            print("画面の部品を用意できませんでした。Node.js が入っているか確認してください。", file=sys.stderr)
            return False
    if subprocess.run([npm, "run", "build"], cwd=folder).returncode != 0:
        print("画面を組み立てられませんでした。", file=sys.stderr)
        return False
    return True


def _running_port() -> int | None:
    for port in PORTS:
        if not _is_free(port):
            return port
    return None


def _free_port() -> int | None:
    return next((port for port in PORTS if _is_free(port)), None)


def _is_free(port: int) -> bool:
    with socket.socket() as probe:
        return probe.connect_ex((HOST, port)) != 0


if __name__ == "__main__":
    sys.exit(main())
