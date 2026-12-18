"""動画の中身を調べる（ffprobe）。

組み立てる前に、長さ・大きさ・音の有無が要る。音が無い動画を混ぜたまま
つなぐと、ffmpeg は「ストリームの数が合わない」で止まる。先に知っておく。
"""

import json
from dataclasses import dataclass
from pathlib import Path

from backend.core.errors import EditorError
from backend.core.tools import run


@dataclass(frozen=True)
class MediaInfo:
    path: Path
    duration: float
    width: int
    height: int
    fps: float
    has_audio: bool


def probe(path: Path) -> MediaInfo:
    path = Path(path)
    if not path.is_file():
        raise EditorError(f"動画が見つかりません: {path}")
    out = run(
        "ffprobe",
        ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
        timeout=60,
    )
    try:
        data = json.loads(out)
    except ValueError as e:
        raise EditorError("動画の情報を読み取れませんでした。", str(e)) from e

    streams = data.get("streams") or []
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    if not video:
        raise EditorError(f"映像が入っていません: {path.name}")

    width, height = int(video.get("width") or 0), int(video.get("height") or 0)
    if width <= 0 or height <= 0:
        # ffprobe は拡張子から形式を推測するので、中身が壊れていても
        # 「映像はある（幅 0・高さ 0）」として成功を返すことがある。
        # そのまま通すと、書き出しの途中で ffmpeg が止まる
        raise EditorError(f"中身を読み取れませんでした: {path.name}")

    return MediaInfo(
        path=path,
        duration=_seconds(data.get("format", {}).get("duration"), video.get("duration")),
        width=width,
        height=height,
        fps=_fps(video.get("avg_frame_rate") or video.get("r_frame_rate")),
        has_audio=any(s.get("codec_type") == "audio" for s in streams),
    )


def _seconds(*values) -> float:
    for value in values:
        try:
            seconds = float(value)
        except (TypeError, ValueError):
            continue
        if seconds > 0:
            return seconds
    return 0.0


def _fps(rate) -> float:
    """24000/1001 のような書き方で来る。"""
    try:
        top, _, bottom = str(rate).partition("/")
        return float(top) / float(bottom or 1)
    except (TypeError, ValueError, ZeroDivisionError):
        return 0.0


def audio_info(path: Path) -> MediaInfo:
    """音だけのファイルを調べる。

    probe() は映像が無いと断る。BGM や読み上げには映像が無いので、
    こちらを使う。映像の大きさは 0 で返す。
    """
    path = Path(path)
    if not path.is_file():
        raise EditorError(f"音が見つかりません: {path}")
    out = run(
        "ffprobe",
        ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
        timeout=60,
    )
    try:
        data = json.loads(out)
    except ValueError as e:
        raise EditorError("音の情報を読み取れませんでした。", str(e)) from e

    streams = data.get("streams") or []
    sound = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if not sound:
        raise EditorError(f"音が入っていません: {path.name}")

    duration = _seconds(data.get("format", {}).get("duration"), sound.get("duration"))
    if duration <= 0:
        # ffprobe は拡張子から推測するので、中身が壊れていても成功を返すことがある
        raise EditorError(f"中身を読み取れませんでした: {path.name}")

    return MediaInfo(path=path, duration=duration, width=0, height=0, fps=0.0, has_audio=True)
