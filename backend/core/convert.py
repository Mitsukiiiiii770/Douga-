"""動画の指定範囲をGIFにする。"""

import re
import shutil
import tempfile
from collections.abc import Callable
from pathlib import Path

from .errors import InvalidInputError
from .models import ConvertSettings
from .probe import probe_video
from .tools import find_tool, run_tool

Progress = Callable[[float], None]  # 0.0〜1.0

FRAMES_SHARE = 0.3  # gifski使用時に、コマの切り出しが進捗全体に占める割合


def convert_video(
    source: Path,
    output: Path,
    settings: ConvertSettings,
    on_progress: Progress = lambda _: None,
) -> Path:
    """source の指定範囲をGIFにして output に保存し、そのパスを返す。

    終了時刻が動画の長さを超えるときは動画の終わりまで、幅が元動画を超えるときは
    元の幅のままにする。失敗したときは、既にある output に触れない。
    """
    source, output = Path(source).resolve(), Path(output).resolve()
    if output.suffix.lower() != ".gif":
        raise InvalidInputError("保存先のファイル名は .gif で終わるようにしてください。")
    if source == output:
        raise InvalidInputError("保存先には元のファイルと別の名前を指定してください。")
    find_tool(settings.engine)  # 長い切り出しの後ではなく、先に気づけるように

    info = probe_video(source)
    if settings.start >= info.duration:
        raise InvalidInputError(
            f"開始時刻が動画の長さ（{info.duration:.1f}秒）を超えています。開始を早めてください。"
        )
    duration = min(settings.end, info.duration) - settings.start
    total_frames = round(duration * settings.fps)
    if total_frames < 2:
        raise InvalidInputError("範囲が短すぎます。範囲を広げるか、fpsを上げてください。")

    # 入力より前に -ss / -t を置き、指定区間だけを読む
    read_range = ["-ss", f"{settings.start:.3f}", "-t", f"{duration:.3f}", "-i", source]
    width = min(settings.width, info.width)
    shrink = f"fps={settings.fps},scale=iw*sar:ih,setsar=1,scale={width}:-1:flags=lanczos"
    # GIFの繰り返し指定は「追加で何回か」。1回だけ再生は -1
    repeat = {0: 0, 1: -1}.get(settings.loop, settings.loop - 1)

    with tempfile.TemporaryDirectory(prefix="gifmaker-") as tmp:
        work = Path(tmp)
        if settings.engine == "gifski":
            _ffmpeg(
                [*read_range, "-vf", shrink, "-an", "frame%05d.png"],
                work, total_frames, lambda p: on_progress(p * FRAMES_SHARE),
            )
            def read_progress(line: str) -> None:
                if done := re.search(r"Frame (\d+) / (\d+)", line):
                    share = int(done[1]) / int(done[2])
                    on_progress(FRAMES_SHARE + share * (1 - FRAMES_SHARE))

            # コマが多いとWindowsのコマンド長の上限を超えるので、展開はgifskiに任せる
            run_tool(
                "gifski",
                ["--fps", f"{settings.fps:g}", "--quality", settings.quality,
                 "--width", width,  # 省くと約800x600に縮められる
                 f"--repeat={repeat}", "-o", "out.gif", "frame*.png"],
                cwd=work,
                on_line=read_progress,
            )
        else:
            palette = "split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a"
            _ffmpeg(
                [*read_range, "-vf", f"{shrink},{palette}", "-an", "-loop", repeat, "out.gif"],
                work, total_frames, on_progress,
            )
        output.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(work / "out.gif", output)
    on_progress(1.0)
    return output


def _ffmpeg(args: list, work: Path, total_frames: int, on_progress: Progress) -> None:
    def read_progress(line: str) -> None:
        key, _, value = line.partition("=")
        if key == "frame" and value.strip().isdigit():
            on_progress(min(int(value) / total_frames, 1.0))

    run_tool(
        "ffmpeg",
        ["-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1", "-y", *args],
        cwd=work,
        on_line=read_progress,
    )
