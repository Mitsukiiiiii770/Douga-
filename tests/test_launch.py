"""ダブルクリック起動の部品。ブラウザは開かない。"""

import os
import socket
import threading

import pytest
import uvicorn

from backend import launch
from backend.api.main import create_app
from backend.core.errors import GifmakerError, ToolFailedError


@pytest.fixture
def occupied():
    """ほかのアプリが使っているポート。その次のポートも空いているとは限らないので、範囲は広めに取る。"""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        s.listen()
        yield s.getsockname()[1]


def test_busy_port_is_skipped(occupied, monkeypatch):
    monkeypatch.setattr(launch, "_is_gifmaker", lambda port: False)
    port, running = launch.choose_port(range(occupied, occupied + 20))
    assert port > occupied and not running
    with pytest.raises(GifmakerError, match="使われています"):
        launch.choose_port(range(occupied, occupied + 1))


def test_running_gifmaker_is_reused(tmp_path):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    app = create_app(tmp_path, tmp_path / "no-dist")
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error"))
    thread = threading.Thread(target=server.run)
    thread.start()
    try:
        while not server.started:
            assert thread.is_alive()
        assert launch.choose_port(range(port, port + 1)) == (port, True)
    finally:
        server.should_exit = True
        thread.join()


@pytest.fixture
def frontend(tmp_path):
    (tmp_path / "src").mkdir()
    for name in ("index.html", "package.json", "src/App.tsx"):
        (tmp_path / name).touch()
        os.utime(tmp_path / name, (1000, 1000))
    (tmp_path / "node_modules").mkdir()
    return tmp_path


def test_screen_is_built_only_when_needed(frontend, monkeypatch):
    calls = []

    def npm(name, args, cwd):
        calls.append((name, args[0]))
        (frontend / "dist").mkdir(exist_ok=True)
        (frontend / "dist" / "index.html").touch()
        os.utime(frontend / "dist" / "index.html", (2000, 2000))

    monkeypatch.setattr(launch, "run_tool", npm)
    launch.prepare_screen(frontend)
    launch.prepare_screen(frontend)
    assert calls == [("npm", "run")]
    os.utime(frontend / "src" / "App.tsx", (3000, 3000))
    launch.prepare_screen(frontend)
    assert len(calls) == 2


def test_failed_build_keeps_the_old_screen(frontend, monkeypatch, capsys):
    def npm(*_, **__):
        raise ToolFailedError("だめ", "network")

    monkeypatch.setattr(launch, "run_tool", npm)
    with pytest.raises(GifmakerError, match="ネット接続"):
        launch.prepare_screen(frontend)
    (frontend / "dist").mkdir()
    (frontend / "dist" / "index.html").touch()
    os.utime(frontend / "dist" / "index.html", (500, 500))
    launch.prepare_screen(frontend)
    assert "前の画面で動かします" in capsys.readouterr().out


def test_start_bat_is_ascii_with_crlf():
    """cmdは、UTF-8の日本語が入ったバッチを途中で切って実行してしまう。"""
    raw = (launch.ROOT / "start.bat").read_bytes()
    assert raw.isascii()
    assert raw.count(b"\n") == raw.count(b"\r\n")
    for name in ("first_run", "no_uv", "sync_failed"):
        assert f"setup\\{name}.txt".encode() in raw
        assert (launch.ROOT / "backend" / "setup" / f"{name}.txt").read_text(encoding="utf-8")
