"""テスト用の素材を ffmpeg で作る。

外のサイトからは落とさない。いつどこで走らせても同じ結果になる必要がある。
"""

import subprocess
from pathlib import Path

import pytest

SAMPLES = Path(__file__).resolve().parents[1] / "samples"


def _make(args: list[str]) -> None:
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *args], check=True)


@pytest.fixture(scope="session")
def samples() -> dict[str, Path]:
    SAMPLES.mkdir(exist_ok=True)
    made = {
        "sound": SAMPLES / "sound.mp4",
        "silent": SAMPLES / "silent.mp4",
        "portrait": SAMPLES / "portrait.mp4",
    }
    if not made["sound"].is_file():
        _make([
            "-f", "lavfi", "-i", "testsrc=duration=4:size=640x360:rate=30",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=4",
            "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest",
            str(made["sound"]),
        ])
    if not made["silent"].is_file():
        # 音の無い動画。つなぐときに片方だけ音が無いと ffmpeg が止まる
        _make([
            "-f", "lavfi", "-i", "smptebars=duration=3:size=640x360:rate=30",
            "-c:v", "libx264", "-preset", "ultrafast", str(made["silent"]),
        ])
    if not made["portrait"].is_file():
        # 縦の動画。横のものと混ぜたときに絵が崩れないかを見る
        _make([
            "-f", "lavfi", "-i", "testsrc=duration=3:size=360x640:rate=30",
            "-f", "lavfi", "-i", "sine=frequency=880:duration=3",
            "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest",
            str(made["portrait"]),
        ])
    return made
