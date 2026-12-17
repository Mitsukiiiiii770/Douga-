"""動画の指定範囲をGIFにする。"""

import re
import shutil
import tempfile
from pathlib import Path

from .errors import InvalidInputError
from .models import ConvertSettings, ImageSettings
from .probe import VideoInfo, probe_video
from .tools import Progress, find_tool, run_ffmpeg, run_tool

FRAMES_SHARE = 0.3  # gifski使用時に、コマの切り出しが進捗全体に占める割合

# stats_mode=diff は、最後に切り替わった絵の色を数え落とすので使わない
PALETTE = "split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=sierra2_4a"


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
    source, output = Path(source).resolve(), check_output_path(output)
    if source == output:
        raise InvalidInputError("保存先には元のファイルと別の名前を指定してください。")
    find_tool(settings.engine)  # 長い切り出しの後ではなく、先に気づけるように

    info = probe_video(source)
    duration = clip_duration(info, settings)
    with tempfile.TemporaryDirectory(prefix="gifmaker-") as tmp:
        gif = encode_gif(source, info, settings, settings.start, duration, Path(tmp), on_progress)
        on_progress(1.0)  # 中止の最後の機会。保存した後に中止扱いにしない
        output.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(gif, output)
    return output


def check_output_path(output: Path) -> Path:
    output = Path(output).resolve()
    if output.suffix.lower() != ".gif":
        raise InvalidInputError("保存先のファイル名は .gif で終わるようにしてください。")
    return output


def clip_duration(info: VideoInfo, settings: ConvertSettings) -> float:
    """実際に切り出せる秒数。切り出せない範囲なら例外にする。"""
    if settings.start >= info.duration:
        raise InvalidInputError(
            f"開始時刻が動画の長さ（{info.duration:.1f}秒）を超えています。開始を早めてください。"
        )
    duration = min(settings.end, info.duration) - settings.start
    if round(duration * settings.fps) < 2:
        raise InvalidInputError("範囲が短すぎます。範囲を広げるか、fpsを上げてください。")
    return duration


def encode_gif(
    source: Path,
    info: VideoInfo,
    settings: ConvertSettings,
    start: float,
    duration: float,
    work: Path,
    on_progress: Progress = lambda _: None,
) -> Path:
    """start から duration 秒を、作業フォルダ work の中でGIFにする。"""
    total_frames = round(duration * settings.fps)
    # 入力より前に -ss / -t を置き、指定区間だけを読む
    read_range = ["-ss", f"{start:.3f}", "-t", f"{duration:.3f}", "-i", source]
    width = min(settings.width, info.width)
    shrink = f"fps={settings.fps},scale=iw*sar:ih,setsar=1,scale={width}:-1:flags=lanczos"

    if settings.engine == "ffmpeg":
        run_ffmpeg(
            [*read_range, "-vf", f"{shrink},{PALETTE}", "-an",
             "-loop", _repeat(settings), "out.gif"],
            work, total_frames, on_progress,
        )
        return work / "out.gif"

    run_ffmpeg(
        [*read_range, "-vf", shrink, "-an", "frame%05d.png"],
        work, total_frames, lambda p: on_progress(p * FRAMES_SHARE),
    )
    return frames_to_gif(
        work, width, settings.fps, settings,
        lambda p: on_progress(FRAMES_SHARE + p * (1 - FRAMES_SHARE)),
    )


def frames_to_gif(
    work: Path,
    width: int,
    fps: float,
    settings: ConvertSettings | ImageSettings,
    on_progress: Progress = lambda _: None,
) -> Path:
    """work にある連番の frame*.png を、そのままの大きさでGIFにする。"""
    if settings.engine == "ffmpeg":
        run_ffmpeg(
            ["-framerate", fps, "-i", "frame%05d.png", "-vf", PALETTE,
             "-loop", _repeat(settings), "out.gif"],
            work, len(list(work.glob("frame*.png"))), on_progress,
        )
        return work / "out.gif"

    def read_progress(line: str) -> None:
        if done := re.search(r"Frame (\d+) / (\d+)", line):
            on_progress(int(done[1]) / int(done[2]))

    # コマが多いとWindowsのコマンド長の上限を超えるので、展開はgifskiに任せる
    run_tool(
        "gifski",
        ["--fps", f"{fps:g}", "--quality", settings.quality,
         "--width", width,  # 省くと約800x600に縮められる
         f"--repeat={_repeat(settings)}", "-o", "out.gif", "frame*.png"],
        cwd=work,
        on_line=read_progress,
    )
    return work / "out.gif"


def _repeat(settings: ConvertSettings | ImageSettings) -> int:
    """GIFの繰り返し指定は「追加で何回か」。1回だけ再生は -1。"""
    return {0: 0, 1: -1}.get(settings.loop, settings.loop - 1)
