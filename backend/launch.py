"""ダブルクリック起動（start.bat）の中身。画面を用意し、サーバーを動かし、ブラウザで開く。"""

import json
import os
import socket
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

import uvicorn

from backend.core.errors import GifmakerError, ToolFailedError
from backend.core.tools import run_tool

ROOT = Path(__file__).resolve().parents[1]
HOST = "127.0.0.1"
PORTS = range(8000, 8010)


def main() -> int:
    try:
        port, running = choose_port()
        url = f"http://{HOST}:{port}"
        if running:
            print(f"gifmakerはすでに動いています。ブラウザで開きます: {url}")
            webbrowser.open(url)
            return 0
        prepare_screen(ROOT / "frontend")
        serve(port, url)
    except GifmakerError as e:
        print(f"\n起動できませんでした。\n{e}", file=sys.stderr)
        return 1
    return 0


def choose_port(ports: range = PORTS) -> tuple[int, bool]:
    """(使うポート, そこですでにgifmakerが動いているか)。"""
    free = None
    for port in ports:
        if _is_free(port):
            free = free or port
        elif _is_gifmaker(port):
            return port, True
    if free is None:
        raise GifmakerError(
            f"ポート{ports[0]}〜{ports[-1]}がすべて使われています。"
            "ほかのアプリを終了するか、PCを再起動してから、もう一度開いてください。"
        )
    return free, False


def _is_free(port: int) -> bool:
    with socket.socket() as s:
        if os.name == "nt":  # 付けないと、使用中のポートにも重ねて割り込めてしまう
            s.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            s.bind((HOST, port))
        except OSError:
            return False
    return True


def _is_gifmaker(port: int) -> bool:
    direct = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with direct.open(f"http://{HOST}:{port}/api/status", timeout=3) as response:
            return json.load(response).get("app") == "gifmaker"
    except (OSError, ValueError, AttributeError):
        return False


def prepare_screen(frontend: Path) -> None:
    """画面が無いか、元のコードより古ければビルドする。"""
    built = frontend / "dist" / "index.html"
    sources = [frontend / "index.html", frontend / "package.json", *(frontend / "src").rglob("*")]
    newest = max(path.stat().st_mtime for path in sources if path.is_file())
    if built.is_file() and built.stat().st_mtime >= newest:
        return
    print("画面を準備しています…（初回は1〜2分かかることがあります）")
    try:
        if not (frontend / "node_modules").is_dir():
            run_tool("npm", ["ci", "--no-audit", "--no-fund"], cwd=frontend)
        run_tool("npm", ["run", "build"], cwd=frontend)
    except GifmakerError as e:
        if built.is_file():
            print(f"【注意】画面を新しくできなかったので、前の画面で動かします。\n{e}")
        elif isinstance(e, ToolFailedError):
            raise GifmakerError(
                "画面を準備できませんでした。ネット接続を確認して、もう一度開いてください。"
                f"\n{e.detail}"
            ) from e
        else:
            raise


def serve(port: int, url: str) -> None:
    from backend.api.main import app  # 画面の有無を読み込み時に見るので、準備の後に読む

    server = uvicorn.Server(uvicorn.Config(
        app, host=HOST, port=port, log_level="warning", timeout_graceful_shutdown=2,
    ))
    finished = threading.Event()
    _stop_when_window_closes(server, finished)

    def open_browser() -> None:
        while not server.started:
            if finished.is_set():
                return
            time.sleep(0.1)
        print(f"\ngifmakerを起動しました: {url}\n終わるときは、この黒い画面を閉じてください。")
        webbrowser.open(url)

    threading.Thread(target=open_browser, daemon=True).start()
    try:
        server.run()
    except KeyboardInterrupt:  # Ctrl+C。片付けは済んでいる
        pass
    finally:
        finished.set()


def _stop_when_window_closes(server: uvicorn.Server, finished: threading.Event) -> None:
    """黒い画面を閉じたとき、変換を止めて作業ファイルを消してから終わる。

    Windowsは、この処理から戻るか約5秒たつとプロセスを強制終了する。
    """
    if os.name != "nt":
        return
    import ctypes
    from ctypes import wintypes

    ctrl_close_event = 2

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.DWORD)
    def on_event(event: int) -> bool:
        if event < ctrl_close_event:  # Ctrl+Cなどはuvicornに任せる
            return False
        server.should_exit = True
        finished.wait(4.5)
        return True

    server.on_window_close = on_event  # 消えると落ちるので、サーバーと同じ間だけ持つ
    ctypes.windll.kernel32.SetConsoleCtrlHandler(on_event, True)


if __name__ == "__main__":
    sys.exit(main())
