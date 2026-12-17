"""動画の区間を、編集を反映して1つのファイルにする。

コマに切り出す → 並べ替える（逆再生・往復再生） → 1つのファイルにする、の順に進む。
"""

import os
from pathlib import Path

from .encode import encode_frames
from .errors import InvalidInputError
from .models import ConvertSettings
from .probe import VideoInfo
from .text import render_text
from .tools import Progress, run_ffmpeg

FRAMES_SHARE = 0.3  # コマの切り出しが、進捗全体に占める割合


def clip_duration(info: VideoInfo, settings: ConvertSettings) -> float:
    """元動画から実際に切り出せる秒数。切り出せない範囲なら例外にする。"""
    if settings.start >= info.duration:
        raise InvalidInputError(
            f"開始時刻が動画の長さ（{info.duration:.1f}秒）を超えています。開始を早めてください。"
        )
    duration = min(settings.end, info.duration) - settings.start
    if frame_count(duration, settings) < 2:
        raise InvalidInputError("範囲が短すぎます。範囲を広げるか、fpsを上げてください。")
    return duration


def frame_count(duration: float, settings: ConvertSettings) -> int:
    return round(duration / settings.speed * settings.fps)


def output_size(info: VideoInfo, settings: ConvertSettings) -> tuple[int, int]:
    _, _, width, height = _crop_pixels(info, settings)
    output_width = min(settings.width, width)
    return output_width, max(1, round(output_width * height / width))


def _crop_pixels(info: VideoInfo, settings: ConvertSettings) -> tuple[int, int, int, int]:
    """切り抜く範囲の (x, y, 幅, 高さ)。"""
    if not settings.crop:
        return 0, 0, info.width, info.height
    crop = settings.crop
    width = min(max(1, round(crop.width * info.width)), info.width)
    height = min(max(1, round(crop.height * info.height)), info.height)
    x = min(max(0, round(crop.x * info.width)), info.width - width)
    y = min(max(0, round(crop.y * info.height)), info.height - height)
    return x, y, width, height


def encode_clip(
    source: Path,
    info: VideoInfo,
    settings: ConvertSettings,
    start: float,
    duration: float,
    work: Path,
    on_progress: Progress = lambda _: None,
) -> Path:
    """start から duration 秒を、作業フォルダ work の中で変換する。"""
    width, height = output_size(info, settings)
    x, y, crop_width, crop_height = _crop_pixels(info, settings)
    filters = (
        f"setpts=(PTS-STARTPTS)/{settings.speed},fps={settings.fps},"
        f"scale={info.width}:{info.height},setsar=1,"  # 正方形でない画素を、表示どおりの形に直す
        f"crop={crop_width}:{crop_height}:{x}:{y}:exact=1,scale={width}:{height}:flags=lanczos"
    )
    inputs = ["-ss", f"{start:.3f}", "-t", f"{duration:.3f}", "-i", source]  # 指定区間だけを読む
    if settings.text and settings.text.text.strip():
        render_text(settings.text, (width, height)).save(work / "text.png")
        inputs += ["-i", "text.png"]
        filters = f"[0:V:0]{filters}[video];[video][1]overlay=format=gbrp"
    else:
        filters = f"[0:V:0]{filters}"
    run_ffmpeg(
        [*inputs, "-filter_complex", filters, "-an", "-compression_level", "1", "frame%05d.png"],
        work, frame_count(duration, settings), lambda p: on_progress(p * FRAMES_SHARE),
    )
    _arrange(work, settings)
    return encode_frames(
        work, width, settings.fps, settings,
        lambda p: on_progress(FRAMES_SHARE + p * (1 - FRAMES_SHARE)),
    )


def _arrange(work: Path, settings: ConvertSettings) -> None:
    """逆再生・往復再生のために、切り出したコマの順番を変える。"""
    frames = sorted(work.glob("frame*.png"))
    if settings.direction == "reverse":
        parked = [frame.rename(work / f"parked-{frame.name}") for frame in frames]
        for frame, name in zip(reversed(parked), frames, strict=True):
            frame.rename(name)
    elif settings.direction == "boomerang":
        # 行き 1 2 3 4 に、帰り 3 2 を足す。両端を重ねると、折り返しで一瞬止まって見える
        for number, frame in enumerate(frames[-2:0:-1], start=len(frames) + 1):
            os.link(frame, work / f"frame{number:05d}.png")
