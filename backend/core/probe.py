"""動画の長さ・解像度の取得。"""

import json
from dataclasses import dataclass
from fractions import Fraction
from pathlib import Path

from .errors import InvalidInputError, ToolFailedError
from .tools import run_tool


@dataclass(frozen=True)
class VideoInfo:
    duration: float  # 秒
    width: int  # 画面に表示される向き・縦横比での幅
    height: int
    fps: float


def _ratio(value: str | None) -> Fraction:
    """ "30000/1001" や "4:3" を分数にする。不明なら0。"""
    try:
        return Fraction((value or "0").replace(":", "/"))
    except (ValueError, ZeroDivisionError):
        return Fraction(0)


def _last_timestamp(path: Path) -> str:
    """長さの情報が無い動画（ブラウザの画面録画など）は、最後のコマの時刻を長さとみなす。"""
    output = run_tool(
        "ffprobe",
        ["-v", "quiet", "-select_streams", "V:0", "-show_entries", "packet=pts_time",
         "-of", "csv=p=0", "-i", path],
    )
    return output.split()[-1].strip(",")


def probe_video(path: Path) -> VideoInfo:
    path = Path(path).resolve()
    if not path.is_file():
        raise InvalidInputError(f"ファイルが見つかりません: {path}")
    try:
        output = run_tool(
            "ffprobe",
            ["-v", "quiet", "-print_format", "json=compact=1",
             "-select_streams", "V:0", "-show_streams", "-show_format", "-i", path],
        )
        data = json.loads(output)
        stream = data["streams"][0]
        duration = float(
            stream.get("duration") or data["format"].get("duration") or _last_timestamp(path)
        )
        width, height = int(stream["width"]), int(stream["height"])
    except (ToolFailedError, ValueError, KeyError, IndexError) as e:
        raise InvalidInputError(
            f"動画として読み込めません: {path.name}。mp4・mov・webm・mkvの動画を選んでください。"
        ) from e

    # 正方形でない画素と、スマホ動画などの回転情報を、表示上のサイズに直す
    width = round(width * (_ratio(stream.get("sample_aspect_ratio")) or 1))
    rotation = next(
        (int(d["rotation"]) for d in stream.get("side_data_list", []) if "rotation" in d), 0
    )
    if rotation % 180:
        width, height = height, width
    return VideoInfo(duration, width, height, float(_ratio(stream.get("avg_frame_rate"))))
