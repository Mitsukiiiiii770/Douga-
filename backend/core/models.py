"""組み立て（タイムライン）の型と、入力の確かめ方。

画面から来る値は、空欄・打ち間違い・前のファイルの消し忘れが混ざる。
ffmpeg に渡してから落ちると、利用者には何が悪かったのか分からない。
ここを必ず通してから渡す。
"""

import re
from dataclasses import dataclass, field
from pathlib import Path

from backend.core.errors import BadTimeline
from backend.core.audio import MAX_AUDIO, AudioItem
from backend.core.mouth import MouthSet
from backend.core.overlay import ANCHORS, MAX_OVERLAYS, Overlay
from backend.core.telop import ALIGNMENTS, MAX_TEXT, Telop

# 1 本に並べられる切り抜きの数。多すぎると filter_complex が長くなりすぎる
MAX_CLIPS = 200
# 書き出しの大きさの上限
MAX_SIZE = 7680
MAX_FPS = 120
# 1 本に載せられるテロップの数
MAX_TELOPS = 300


@dataclass
class Clip:
    """元の動画の、ここからここまで。"""

    source: Path
    start: float = 0.0
    end: float = 0.0
    volume: float = 1.0

    @property
    def seconds(self) -> float:
        return max(self.end - self.start, 0.0)


@dataclass
class Timeline:
    """並べた切り抜きと、書き出す形。"""

    clips: list[Clip] = field(default_factory=list)
    telops: list[Telop] = field(default_factory=list)
    overlays: list[Overlay] = field(default_factory=list)
    audio: list[AudioItem] = field(default_factory=list)
    mouths: list[MouthSet] = field(default_factory=list)
    width: int = 1280
    height: int = 720
    fps: int = 30

    @property
    def seconds(self) -> float:
        return sum(clip.seconds for clip in self.clips)


def timeline_from(data: dict) -> Timeline:
    """画面から来た形を、そのまま使える形に直す。"""
    if not isinstance(data, dict):
        raise BadTimeline("組み立ての指定が読み取れません。")

    clips = [_clip_from(raw, index) for index, raw in enumerate(data.get("clips") or [])]
    if not clips:
        raise BadTimeline("書き出すものがありません。動画を 1 つ以上並べてください。")
    if len(clips) > MAX_CLIPS:
        raise BadTimeline(f"並べられるのは {MAX_CLIPS} 個までです。分けて書き出してください。")

    telops = [_telop_from(raw, index) for index, raw in enumerate(data.get("telops") or [])]
    if len(telops) > MAX_TELOPS:
        raise BadTimeline(f"テロップは {MAX_TELOPS} 個までです。")

    overlays = [_overlay_from(raw, index) for index, raw in enumerate(data.get("overlays") or [])]
    if len(overlays) > MAX_OVERLAYS:
        raise BadTimeline(f"重ねる画像は {MAX_OVERLAYS} 枚までです。")

    audio = [_audio_from(raw, index) for index, raw in enumerate(data.get("audio") or [])]
    if len(audio) > MAX_AUDIO:
        raise BadTimeline(f"重ねる音は {MAX_AUDIO} 個までです。")

    return Timeline(
        clips=clips,
        telops=telops,
        overlays=overlays,
        audio=audio,
        mouths=[_mouth_from(raw, index, len(audio))
                for index, raw in enumerate(data.get("mouths") or [])],
        width=_even(_number(data.get("width"), 1280, 16, MAX_SIZE, "横幅")),
        height=_even(_number(data.get("height"), 720, 16, MAX_SIZE, "縦幅")),
        fps=int(_number(data.get("fps"), 30, 1, MAX_FPS, "1 秒あたりの枚数")),
    )


def _clip_from(raw: dict, index: int) -> Clip:
    where = f"{index + 1} 個目"
    if not isinstance(raw, dict) or not raw.get("source"):
        raise BadTimeline(f"{where}の元の動画が決まっていません。")
    start = _number(raw.get("start"), 0.0, 0.0, None, f"{where}の開始位置")
    end = _number(raw.get("end"), 0.0, 0.0, None, f"{where}の終了位置")
    if end <= start:
        raise BadTimeline(f"{where}の長さが 0 です。終了位置を開始位置より後ろにしてください。")
    return Clip(
        source=Path(raw["source"]),
        start=start,
        end=end,
        volume=_number(raw.get("volume"), 1.0, 0.0, 4.0, f"{where}の音量"),
    )


def _telop_from(raw: dict, index: int) -> Telop:
    """テロップ 1 件。

    時刻はつないだ後の全体で数える。切り抜きごとに数えると、並べ替えた
    とたんに全部ずれる。
    """
    where = f"{index + 1} 件目のテロップ"
    if not isinstance(raw, dict):
        raise BadTimeline(f"{where}が読み取れません。")
    text = str(raw.get("text") or "").strip()
    if not text:
        raise BadTimeline(f"{where}の文字が空です。")
    if len(text) > MAX_TEXT:
        raise BadTimeline(f"{where}が長すぎます（{MAX_TEXT} 文字まで）。")

    start = _number(raw.get("start"), 0.0, 0.0, None, f"{where}の開始位置")
    end = _number(raw.get("end"), 0.0, 0.0, None, f"{where}の終了位置")
    if end <= start:
        raise BadTimeline(f"{where}の長さが 0 です。終了位置を開始位置より後ろにしてください。")

    align = str(raw.get("align") or "bottom")
    if align not in ALIGNMENTS:
        raise BadTimeline(f"{where}の位置の指定が正しくありません: {align}")

    return Telop(
        text=text,
        start=start,
        end=end,
        size=int(_number(raw.get("size"), 48, 8, 400, f"{where}の文字の大きさ")),
        color=_color(raw.get("color"), "#ffffff", f"{where}の文字の色"),
        outline_color=_color(raw.get("outlineColor"), "#000000", f"{where}の縁の色"),
        outline=_number(raw.get("outline"), 3.0, 0.0, 20.0, f"{where}の縁の太さ"),
        align=align,
        margin=int(_number(raw.get("margin"), 48, 0, MAX_SIZE, f"{where}の余白")),
    )


def _overlay_from(raw: dict, index: int) -> Overlay:
    """重ねる画像 1 枚。

    置き場所と大きさは、画面の幅と高さを 1 とした割合で持つ。画素で持つと、
    書き出す大きさを変えたとたんに全部ずれる。
    """
    where = f"{index + 1} 枚目の画像"
    if not isinstance(raw, dict) or not raw.get("source"):
        raise BadTimeline(f"{where}が決まっていません。")

    start = _number(raw.get("start"), 0.0, 0.0, None, f"{where}の開始位置")
    end = _number(raw.get("end"), 0.0, 0.0, None, f"{where}の終了位置")
    if end <= start:
        raise BadTimeline(f"{where}の長さが 0 です。終了位置を開始位置より後ろにしてください。")

    anchor = str(raw.get("anchor") or "middle")
    if anchor not in ANCHORS:
        raise BadTimeline(f"{where}の置き方の指定が正しくありません: {anchor}")

    return Overlay(
        source=Path(raw["source"]),
        start=start,
        end=end,
        x=_number(raw.get("x"), 0.5, 0.0, 1.0, f"{where}の横の位置"),
        y=_number(raw.get("y"), 0.5, 0.0, 1.0, f"{where}の縦の位置"),
        width=_number(raw.get("width"), 0.3, 0.01, 1.0, f"{where}の大きさ"),
        opacity=_number(raw.get("opacity"), 1.0, 0.0, 1.0, f"{where}の濃さ"),
        anchor=anchor,
    )


def _audio_from(raw: dict, index: int) -> AudioItem:
    """重ねる音 1 つ（BGM・効果音・読み上げ）。

    置く位置はつないだ後の全体で数える。切り抜きごとに数えると、
    並べ替えたとたんに全部ずれる。
    """
    where = f"{index + 1} 個目の音"
    if not isinstance(raw, dict) or not raw.get("source"):
        raise BadTimeline(f"{where}が決まっていません。")

    start = _number(raw.get("start"), 0.0, 0.0, None, f"{where}の切り出しの開始")
    end = _number(raw.get("end"), 0.0, 0.0, None, f"{where}の切り出しの終了")
    if end and end <= start:
        raise BadTimeline(f"{where}の切り出しの長さが 0 です。")

    return AudioItem(
        source=Path(raw["source"]),
        at=_number(raw.get("at"), 0.0, 0.0, None, f"{where}を置く位置"),
        start=start,
        end=end,
        volume=_number(raw.get("volume"), 1.0, 0.0, 4.0, f"{where}の音量"),
        fade_in=_number(raw.get("fadeIn"), 0.0, 0.0, 60.0, f"{where}の入りの長さ"),
        fade_out=_number(raw.get("fadeOut"), 0.0, 0.0, 60.0, f"{where}の終わりの長さ"),
        loop=bool(raw.get("loop")),
    )


def _mouth_from(raw: dict, index: int, audio_count: int) -> MouthSet:
    """1 人ぶんの口パク。

    絵は「閉じ → 開き」の順。2 枚なら閉じ／開き、5 枚なら開き具合が 4 段階。
    """
    where = f"{index + 1} 人目の口パク"
    if not isinstance(raw, dict):
        raise BadTimeline(f"{where}が読み取れません。")
    images = [str(x) for x in (raw.get("images") or []) if str(x).strip()]
    if len(images) < 2:
        raise BadTimeline(f"{where}の絵が足りません。閉じた口と開いた口の 2 枚以上が要ります。")
    if len(images) > 10:
        raise BadTimeline(f"{where}の絵が多すぎます（10 枚まで）。")

    audio = int(_number(raw.get("audio"), 0, 0, None, f"{where}が合わせる音"))
    if audio_count and audio >= audio_count:
        raise BadTimeline(f"{where}が合わせる音が見つかりません。先に読み上げか音を足してください。")

    anchor = str(raw.get("anchor") or "bottom")
    if anchor not in ANCHORS:
        raise BadTimeline(f"{where}の置き方の指定が正しくありません: {anchor}")

    return MouthSet(
        images=[Path(x) for x in images],
        audio=audio,
        x=_number(raw.get("x"), 0.5, 0.0, 1.0, f"{where}の横の位置"),
        y=_number(raw.get("y"), 1.0, 0.0, 1.0, f"{where}の縦の位置"),
        width=_number(raw.get("width"), 0.3, 0.01, 1.0, f"{where}の大きさ"),
        anchor=anchor,
        opacity=_number(raw.get("opacity"), 1.0, 0.0, 1.0, f"{where}の濃さ"),
    )


def _color(value, fallback: str, label: str) -> str:
    if value is None or value == "":
        return fallback
    text = str(value).strip()
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", text):
        raise BadTimeline(f"{label}は #rrggbb の形で指定してください。")
    return text


def _number(value, fallback: float, low: float, high: float | None, label: str) -> float:
    if value is None or value == "":
        return fallback
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise BadTimeline(f"{label}に数字でないものが入っています。") from None
    if number != number or number in (float("inf"), float("-inf")):
        raise BadTimeline(f"{label}の値が正しくありません。")
    if number < low or (high is not None and number > high):
        top = "" if high is None else f"〜{high:g}"
        raise BadTimeline(f"{label}は {low:g}{top} の間で指定してください。")
    return number


def _even(value: float) -> int:
    """mp4 は幅も高さも偶数でないと書き出せない。"""
    return int(value) // 2 * 2
