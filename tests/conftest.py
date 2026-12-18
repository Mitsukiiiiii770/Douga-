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
        "stamp": SAMPLES / "stamp.png",
        "bgm": SAMPLES / "bgm.m4a",
        "talk": SAMPLES / "talk.wav",
        "mouth0": SAMPLES / "mouth0.png",
        "mouth1": SAMPLES / "mouth1.png",
        "animation": SAMPLES / "animation.gif",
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
    if not made["stamp"].is_file():
        # 重ねる画像。透過を持つので、濃さの指定が効くかも見られる
        _make([
            "-f", "lavfi", "-i", "color=c=red@0.8:s=120x80,format=rgba",
            "-frames:v", "1", str(made["stamp"]),
        ])
    if not made["bgm"].is_file():
        # 重ねる音。本編と違う高さにして、混ざったかを見分けられるようにする
        _make([
            "-f", "lavfi", "-i", "sine=frequency=220:duration=2",
            "-c:a", "aac", str(made["bgm"]),
        ])
    if not made["talk"].is_file():
        # しゃべっている / 黙っている が交互に来る音。口が動くかを見るため
        _make([
            "-f", "lavfi", "-i", "sine=frequency=330:duration=3",
            "-af", "volume=enable='between(t,1,2)':volume=0.001",
            "-c:a", "pcm_s16le", str(made["talk"]),
        ])
    for n, color in ((0, "blue"), (1, "yellow")):
        key = f"mouth{n}"
        if not made[key].is_file():
            _make(["-f", "lavfi", "-i", f"color=c={color}:s=60x40,format=rgba",
                   "-frames:v", "1", str(made[key])])
    if not made["animation"].is_file():
        # 動く画像。続けて出す指定の名前が png などと違う
        _make(["-f", "lavfi", "-i", "testsrc=duration=1:size=60x40:rate=10", str(made["animation"])])
    return made
