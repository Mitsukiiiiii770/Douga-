"""読み上げに合わせて口を動かす。

音の大きさを時間ごとに取り出し、その大きさに応じて口の絵を差し替える。
VOICEVOX の読み方の情報を使えば母音まで分かるが、自分で録った声や
効果音には使えない。どの音にも同じやり方で効くほうを選んだ。

絵は「閉じ → 開き」の順に並べてもらう。何枚でもよい。2 枚なら閉じ／開き、
5 枚なら開き具合が 4 段階になる。

差し替えは、同じ絵が続くところをひとまとめにしてから行う。1 コマずつ
出し分けると、filter の指定が数千個になって ffmpeg が組み立てられない。
"""

import re
from dataclasses import dataclass
from pathlib import Path

from backend.core.errors import EditorError
from backend.core.tools import require

# 音を見る細かさ（1 秒あたり）。細かくしても口は追いつかない
RATE = 30

# これより短い差し替えはまとめる。細かすぎると、口がばたついて見える
MIN_SEGMENT = 0.08

# 1 つの口パクで作る差し替えの上限
MAX_SEGMENTS = 400

# この大きさより下は「閉じ」とみなす
FLOOR_DB = -50.0

# 声の大小に合わせるが、これより狭い幅には広げない
MIN_SPAN_DB = 12.0

# 大小の差がこれだけあれば、その音に合わせて床と天井を取り直す。
# 小さく録れた声でも口が閉じるようにするため。
# 差がこれ未満なら一定の音とみなし、決め打ちの床で測る（一定の音で
# 口が閉じたままになるのを防ぐ）
ADAPT_SPAN_DB = 6.0


@dataclass
class MouthSet:
    """1 人ぶんの口パク。"""

    images: list[Path]
    audio: int = 0
    x: float = 0.5
    y: float = 1.0
    width: float = 0.3
    anchor: str = "bottom"
    opacity: float = 1.0


def levels(path: Path, rate: int = RATE) -> list[float]:
    """音の大きさ（dB）を、1 秒あたり rate 個の並びで取り出す。

    astats は既定だと細かさが入力まかせなので、先に同じ長さに区切る。
    区切らないと、読み込んだファイルによって口の速さが変わる。
    """
    step = max(1, round(48000 / max(rate, 1)))
    out = _run_ffmpeg([
        "-nostats", "-hide_banner", "-i", str(Path(path).resolve()),
        "-af",
        f"aresample=48000,asetnsamples=n={step}:p=0,"
        "astats=metadata=1:reset=1,"
        "ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-",
        "-f", "null", "-",
    ])
    found = []
    for line in out.splitlines():
        hit = re.match(r"lavfi\.astats\.Overall\.RMS_level=(-?[\d.]+|-?inf)", line.strip())
        if hit:
            found.append(FLOOR_DB if hit[1].endswith("inf") else float(hit[1]))
    return found


def pick(level: float, count: int, floor: float, ceiling: float) -> int:
    """その大きさなら何枚目か。0 が閉じ。"""
    if count <= 1:
        return 0
    if level <= floor:
        return 0
    span = max(ceiling - floor, 0.001)
    share = min(max((level - floor) / span, 0.0), 1.0)
    # 0 は「閉じ」に取っておく。少しでも鳴っていれば口は開く
    return 1 + min(int(share * (count - 1)), count - 2)


def segments(values: list[float], count: int, rate: int = RATE) -> list[tuple[float, float, int]]:
    """大きさの並びを「いつからいつまで何枚目か」に変える。

    同じ絵が続くところはまとめる。短すぎるものは隣に吸収する。
    1 コマずつ出し分けると、filter の指定が数千個になって組み立てられない。
    """
    if not values or count <= 0:
        return []
    loud, quiet = max(values), min(values)
    if loud - quiet >= ADAPT_SPAN_DB:
        # 小さく録れた声でも、静かな所では口が閉じるようにする
        floor, ceiling = quiet, loud
    else:
        # 一定の音。決め打ちの床で測らないと、鳴っているのに閉じたままになる
        floor = FLOOR_DB
        ceiling = max(loud, floor + MIN_SPAN_DB)

    step = 1.0 / max(rate, 1)
    runs: list[list[float | int]] = []
    for index, level in enumerate(values):
        shape = pick(level, count, floor, ceiling)
        start = index * step
        if runs and runs[-1][2] == shape:
            runs[-1][1] = start + step
        else:
            runs.append([start, start + step, shape])

    merged = _absorb_short(runs)
    if len(merged) > MAX_SEGMENTS:
        # 細かすぎるものは、口を開く・閉じるの 2 枚ぶんまで落とす
        merged = _absorb_short(merged, MIN_SEGMENT * (len(merged) / MAX_SEGMENTS))
    return [(round(a, 3), round(b, 3), int(c)) for a, b, c in merged[:MAX_SEGMENTS]]


def _absorb_short(runs, shortest: float = MIN_SEGMENT):
    """短すぎるものを隣にまとめる。口がばたついて見えるのを防ぐ。"""
    out: list[list] = []
    for run in runs:
        if out and (run[1] - run[0]) < shortest:
            out[-1][1] = run[1]
            continue
        if out and out[-1][2] == run[2]:
            out[-1][1] = run[1]
            continue
        out.append(list(run))
    return out


def to_overlays(mouth: MouthSet, at: float, pieces: list[tuple[float, float, int]]):
    """差し替えを、重ねる画像の並びに変える。

    @param at その音を置く位置。口の時刻は本編の時刻に直して渡す
    """
    from backend.core.overlay import Overlay

    made = []
    for start, end, shape in pieces:
        image = mouth.images[min(shape, len(mouth.images) - 1)]
        made.append(Overlay(
            source=Path(image),
            start=at + start,
            end=at + end,
            x=mouth.x,
            y=mouth.y,
            width=mouth.width,
            opacity=mouth.opacity,
            anchor=mouth.anchor,
        ))
    return made


def _run_ffmpeg(args: list[str]) -> str:
    import subprocess

    done = subprocess.run([str(require("ffmpeg")), *args], capture_output=True, timeout=300)
    if done.returncode != 0:
        raise EditorError(
            "音の大きさを調べられませんでした。",
            done.stderr.decode("utf-8", "replace")[-800:],
        )
    # ametadata の file=- は標準出力に出る
    return done.stdout.decode("utf-8", "replace")
