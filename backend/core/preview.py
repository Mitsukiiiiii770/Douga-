"""ブラウザで再生できない動画を、プレビュー用の軽いmp4にする。"""

from pathlib import Path

from .probe import VideoInfo
from .tools import Progress, run_ffmpeg


def make_preview(
    source: Path, info: VideoInfo, output: Path, on_progress: Progress = lambda _: None
) -> Path:
    run_ffmpeg(
        ["-i", Path(source).resolve(), "-map", "0:V:0",
         "-vf", "scale=iw*sar:ih,setsar=1,scale='trunc(min(960,iw)/2)*2':-2,setsar=1",
         "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28", "-pix_fmt", "yuv420p",
         "-g", "15",  # 範囲を選ぶときの頭出しを速くする
         "-movflags", "+faststart", output.name],
        output.parent, round(info.duration * info.fps), on_progress,
    )
    return output
