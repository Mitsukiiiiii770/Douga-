"""出力GIFの容量を、範囲の一部だけを実際に変換して見積もる。

GIFの容量は映像の中身で何倍も変わるため、幅やfpsからの計算式では当たらない。
"""

import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .convert import clip_duration, encode_gif
from .models import ConvertSettings
from .probe import probe_video

SAMPLE_FRAMES = 8
SAMPLE_COUNT = 3


def estimate_size(source: Path, settings: ConvertSettings) -> int:
    """見積もった容量（バイト）。短い範囲は全体を変換するので実際の値になる。"""
    source = Path(source).resolve()
    info = probe_video(source)
    duration = clip_duration(info, settings)
    frames = round(duration * settings.fps)
    with tempfile.TemporaryDirectory(prefix="gifmaker-") as tmp:
        if frames <= SAMPLE_FRAMES * SAMPLE_COUNT:
            gif = encode_gif(source, info, settings, settings.start, duration, Path(tmp))
            return gif.stat().st_size

        length = SAMPLE_FRAMES / settings.fps

        def sample(index: int) -> list[int]:
            work = Path(tmp) / str(index)
            work.mkdir()
            start = settings.start + (duration - length) * index / (SAMPLE_COUNT - 1)
            gif = encode_gif(source, info, settings, start, length, work)
            return frame_sizes(gif.read_bytes())

        with ThreadPoolExecutor(SAMPLE_COUNT) as pool:
            samples = list(pool.map(sample, range(SAMPLE_COUNT)))

    # 最初のコマは絵の全体、以降は前のコマとの差分なので、分けて平均する。
    # 同じ絵が続くとコマがまとめられるため、差分は元のコマ数で割る
    first = sum(s[0] for s in samples) / SAMPLE_COUNT
    delta = sum(sum(s[1:]) for s in samples) / (SAMPLE_COUNT * (SAMPLE_FRAMES - 1))
    return round(first + delta * (frames - 1))


def frame_sizes(gif: bytes) -> list[int]:
    """GIFの各コマが占めるバイト数。"""

    def color_table(flags: int) -> int:
        return 3 * 2 ** ((flags & 7) + 1) if flags & 0x80 else 0

    def skip_blocks(pos: int) -> int:
        while gif[pos]:
            pos += gif[pos] + 1
        return pos + 1

    sizes = []
    pos = begin = 13 + color_table(gif[10])
    while gif[pos] != 0x3B:  # 終端
        if gif[pos] == 0x21:  # 拡張ブロック
            pos = skip_blocks(pos + 2)
        else:  # 画像ブロック
            pos = skip_blocks(pos + 10 + color_table(gif[pos + 9]) + 1)
            sizes.append(pos - begin)
            begin = pos
    return sizes
