"""連番の frame*.png から、GIF・WebP・MP4を作る。動画からも画像からも使う。"""

import re
from pathlib import Path

from .errors import InvalidInputError
from .models import OutputSettings
from .tools import Progress, find_tool, run_ffmpeg, run_tool

# stats_mode=diff は、最後に切り替わった絵の色を数え落とすので使わない
PALETTE = "split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=sierra2_4a"
MIN_MP4_FPS = 10  # コマ送りをそのまま1fpsなどのMP4にすると、うまく再生できないソフトがある


def check_output(output: Path, settings: OutputSettings) -> Path:
    """長い処理の前に、保存先の名前と必要なツールを確かめる。"""
    output = Path(output).resolve()
    if output.suffix.lower() != f".{settings.format}":
        raise InvalidInputError(f"保存先のファイル名は .{settings.format} で終わるようにしてください。")
    find_tool("gifski" if uses_gifski(settings) else "ffmpeg")
    return output


def uses_gifski(settings: OutputSettings) -> bool:
    return settings.format == "gif" and settings.engine == "gifski"


def encode_frames(
    work: Path, width: int, fps: float, settings: OutputSettings, on_progress: Progress = lambda _: None
) -> Path:
    """work にある連番のコマを、そのままの大きさで1つのファイルにする。"""
    output = work / f"out.{settings.format}"
    # GIFの繰り返し指定は「追加で何回か」。1回だけ再生は -1
    repeat = {0: 0, 1: -1}.get(settings.loop, settings.loop - 1)

    if uses_gifski(settings):
        def read_progress(line: str) -> None:
            if done := re.search(r"Frame (\d+) / (\d+)", line):
                on_progress(int(done[1]) / int(done[2]))

        # コマが多いとWindowsのコマンド長の上限を超えるので、展開はgifskiに任せる
        run_tool(
            "gifski",
            ["--fps", f"{fps:g}", "--quality", settings.quality,
             "--width", width,  # 省くと約800x600に縮められる
             f"--repeat={repeat}", "-o", output.name, "frame*.png"],
            cwd=work, on_line=read_progress,
        )
        return output

    options = {
        "gif": ["-vf", PALETTE, "-loop", repeat],
        "webp": ["-c:v", "libwebp_anim", "-quality", settings.quality, "-loop", settings.loop],
        "mp4": ["-vf", f"fps={max(fps, MIN_MP4_FPS)},scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1",  # 偶数しか扱えない
                "-c:v", "libx264", "-crf", round(40 - settings.quality * 0.2),
                "-pix_fmt", "yuv420p", "-movflags", "+faststart"],
    }[settings.format]
    frames = len(list(work.glob("frame*.png")))
    run_ffmpeg(
        ["-framerate", fps, "-i", "frame%05d.png", *options, output.name], work, frames, on_progress
    )
    return output


def frame_sizes(path: Path) -> list[int]:
    """GIF・WebP・MP4の、各コマが占めるバイト数。"""
    if path.suffix == ".mp4":
        output = run_tool(
            "ffprobe", ["-v", "quiet", "-show_entries", "packet=size", "-of", "csv=p=0", "-i", path]
        )
        return [int(line.strip(",")) for line in output.split()]
    data = path.read_bytes()
    return _webp_frame_sizes(data) if path.suffix == ".webp" else _gif_frame_sizes(data)


def _webp_frame_sizes(data: bytes) -> list[int]:
    sizes, pos = [], 12
    while pos + 8 <= len(data):
        size = 8 + int.from_bytes(data[pos + 4:pos + 8], "little")
        if data[pos:pos + 4] == b"ANMF":
            sizes.append(size)
        pos += size + size % 2
    return sizes or [len(data)]  # 全部同じ絵だと、動かないWebPになる


def _gif_frame_sizes(data: bytes) -> list[int]:
    def color_table(flags: int) -> int:
        return 3 * 2 ** ((flags & 7) + 1) if flags & 0x80 else 0

    def skip_blocks(pos: int) -> int:
        while data[pos]:
            pos += data[pos] + 1
        return pos + 1

    sizes = []
    pos = begin = 13 + color_table(data[10])
    while data[pos] != 0x3B:  # 終端
        if data[pos] == 0x21:  # 拡張ブロック
            pos = skip_blocks(pos + 2)
        else:  # 画像ブロック
            pos = skip_blocks(pos + 10 + color_table(data[pos + 9]) + 1)
            sizes.append(pos - begin)
            begin = pos
    return sizes
