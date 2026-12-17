import subprocess
from pathlib import Path

import pytest

from backend.core.tools import find_tool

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
