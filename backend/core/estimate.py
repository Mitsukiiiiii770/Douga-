"""出力の容量を、範囲の一部だけを実際に変換して見積もる。

容量は映像の中身で何倍も変わるため、幅やfpsからの計算式では当たらない。
"""

import tempfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path

from .clip import clip_duration, encode_clip, frame_count
from .encode import frame_sizes
from .models import ConvertSettings
from .probe import VideoInfo, probe_video

SAMPLE_FRAMES = 8
SAMPLE_COUNT = 3


def estimate_size(source: Path, settings: ConvertSettings) -> int:
    """見積もった容量（バイト）。短い範囲は全体を変換するので実際の値になる。"""
    source = Path(source).resolve()
    return estimate_clip(source, probe_video(source), settings)


def estimate_clip(source: Path, info: VideoInfo, settings: ConvertSettings) -> int:
    duration = clip_duration(info, settings)
    frames = frame_count(duration, settings)
    with tempfile.TemporaryDirectory(prefix="gifmaker-") as tmp:
        if frames <= SAMPLE_FRAMES * SAMPLE_COUNT:
            return encode_clip(
                source, info, settings, settings.start, duration, Path(tmp)
            ).stat().st_size

        length = SAMPLE_FRAMES * settings.speed / settings.fps
        forward = replace(settings, direction="normal")

        def sample(index: int) -> list[int]:
            work = Path(tmp) / str(index)
            work.mkdir()
            start = settings.start + (duration - length) * index / (SAMPLE_COUNT - 1)
            return frame_sizes(encode_clip(source, info, forward, start, length, work))

        with ThreadPoolExecutor(SAMPLE_COUNT) as pool:
            samples = list(pool.map(sample, range(SAMPLE_COUNT)))

    # 最初のコマは絵の全体、以降は前のコマとの差分なので、分けて平均する。
    # 同じ絵が続くとコマがまとめられるため、差分は元のコマ数で割る
    first = sum(s[0] for s in samples) / SAMPLE_COUNT
    delta = sum(sum(s[1:]) for s in samples) / (SAMPLE_COUNT * (SAMPLE_FRAMES - 1))
    if settings.direction == "boomerang":
        frames = frames * 2 - 2
    return round(first + delta * (frames - 1))
