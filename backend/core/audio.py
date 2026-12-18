"""BGM・効果音・読み上げを、本編の音に重ねる。

重ねるときの落とし穴が 2 つある。

amix は既定で音量を入力の数で割る（normalize=1）。BGM を 1 つ足しただけで
本編の音が半分になり、「BGM を入れたら声が小さくなった」という形で出る。
normalize=0 にして、音量は 1 つずつ指定する。

長さの指定が無いと、重ねた音のほうが長い場合に動画が伸びる。duration=first
で本編の長さに合わせる。
"""

from dataclasses import dataclass
from pathlib import Path

MAX_AUDIO = 60

# 本編と形をそろえる。そろえないと混ぜる時点で止まる
SAMPLE_RATE = 48000


@dataclass
class AudioItem:
    """いつ・どこから・どれだけ鳴らすか。"""

    source: Path
    at: float = 0.0
    start: float = 0.0
    end: float = 0.0
    volume: float = 1.0
    fade_in: float = 0.0
    fade_out: float = 0.0
    loop: bool = False

    @property
    def seconds(self) -> float:
        return max(self.end - self.start, 0.0)


def input_args(item: AudioItem, total: float) -> list[str]:
    """音を入力として渡す引数。

    繰り返す指定（BGM）は終わりの無い入力になるので、-t で本編の長さに
    区切る。区切らないと、本編が終わっても ffmpeg が書き出しを終えられない。
    """
    args: list[str] = []
    if item.loop:
        args += ["-stream_loop", "-1", "-t", f"{max(total, 0.1):g}"]
    args += ["-i", str(Path(item.source).resolve())]
    return args


def step(item: AudioItem, index: int, at: int, total: float) -> str:
    """1 つぶんのフィルタ。切り出す → 音量 → 出入りを和らげる → 位置へずらす。"""
    length = item.seconds if item.seconds else max(total - item.at, 0.1)
    cut = f"atrim=start={item.start:g}"
    if item.seconds:
        cut += f":end={item.end:g}"
    elif item.loop:
        # 繰り返すものは本編の終わりまで。切らないと、ずらした分だけはみ出す
        cut += f":end={item.start + length:g}"

    parts = [cut, "asetpts=PTS-STARTPTS", f"volume={item.volume:g}"]
    if item.fade_in > 0:
        parts.append(f"afade=t=in:st=0:d={item.fade_in:g}")
    if item.fade_out > 0:
        start = max(length - item.fade_out, 0)
        parts.append(f"afade=t=out:st={start:g}:d={item.fade_out:g}")
    parts.append(f"aformat=sample_rates={SAMPLE_RATE}:channel_layouts=stereo")
    if item.at > 0:
        # 置く位置。左右そろって遅れるよう all=1 を付ける
        parts.append(f"adelay={round(item.at * 1000)}:all=1")
    return f"[{at}:a]{','.join(parts)}[s{index}]"


def mix_step(labels: list[str], out: str) -> str:
    """本編と重ねる音を混ぜる。

    normalize=0 にしないと、入力の数で音量が割られる。duration=first で
    本編の長さに合わせる。
    """
    return f"{''.join(labels)}amix=inputs={len(labels)}:normalize=0:duration=first{out}"
