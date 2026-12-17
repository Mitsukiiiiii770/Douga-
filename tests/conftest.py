import subprocess
import threading
from pathlib import Path

import pytest

from backend.core.tools import find_tool

from .media_server import create_server

SAMPLES = Path(__file__).resolve().parents[1] / "samples"


@pytest.fixture
def clip() -> Path:
    """12秒・1280x720・30fps。"""
    return SAMPLES / "clip.mp4"


@pytest.fixture
def ffmpeg():
    """テスト用の素材をその場で作るための ffmpeg 呼び出し。"""

    def run(*args) -> None:
        subprocess.run(
            [find_tool("ffmpeg"), "-hide_banner", "-loglevel", "error", "-y", *map(str, args)],
            check=True,
        )

    return run


@pytest.fixture
def media_url():
    """samples/ を配るサーバー。外部サイトに頼らずにURL取り込みを試す。"""
    server = create_server(SAMPLES)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    server.server_close()
