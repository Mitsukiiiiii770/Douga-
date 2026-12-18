"""組み立てたものを 1 本の mp4 にする。

考え方は「切り抜きごとに同じ形へ揃えてから、つなぐ」。
揃えずにつなぐと、大きさや縦横比や枚数の違うものが混ざった時点で
ffmpeg が止まるか、途中から絵が崩れる。

引数の組み立て（build_args）と、実際に動かす部分（render）を分けてある。
組み立てだけなら ffmpeg が無くても確かめられる。
"""

import re
from pathlib import Path

from backend.core.errors import EditorError
from backend.core.models import Clip, Timeline
from backend.core.probe import MediaInfo, probe
from backend.core import audio as audio_mod
from backend.core import mouth as mouth_mod
from backend.core import overlay as overlay_mod
from backend.core.telop import build_ass
from backend.core.tools import require

# 音の形。切り抜きごとに揃えないと、つなぐ時点で止まる
SAMPLE_RATE = 48000
CHANNELS = 2


# テロップを書き出す作業ファイルの名前。
#
# 場所ではなく名前だけを渡し、ffmpeg はこのファイルのあるフォルダで動かす。
# filter の中に Windows のパスを書くと、ドライブ名の : と区切りの \ が
# フィルタの区切り記号と取られ、逃がし方を間違えると黙って出なくなる。
TELOP_FILE = "telop.ass"


def build_args(
    timeline: Timeline,
    output: Path,
    infos: dict[Path, MediaInfo],
    *,
    telop_file: str | None = None,
) -> list[str]:
    """ffmpeg に渡す引数を作る。

    @param infos 元の動画ごとの調べた結果。音の有無で組み立てが変わる
    @param telop_file テロップの ASS ファイルの名前（作業フォルダからの相対）
    """
    sources: list[Path] = []
    for clip in timeline.clips:
        if clip.source not in sources:
            sources.append(clip.source)
    # 作業フォルダで動かすので、相対のままだと見失う
    full = {source: source.resolve() for source in sources}

    args = ["-y", "-hide_banner", "-nostats"]
    for source in sources:
        args += ["-i", str(full[source])]
    # 音の無い切り抜きには、ここから無音を当てる。
    # 片方だけ音が無いまま concat に渡すと「ストリームの数が合わない」で止まる
    silent = len(sources)
    args += ["-f", "lavfi", "-i", f"anullsrc=r={SAMPLE_RATE}:cl=stereo"]

    # 重ねる画像。1 枚きりだと 1 コマで終わるので、続けて出す
    overlay_at = silent + 1
    for item in timeline.overlays:
        args += overlay_mod.input_args(item, timeline.fps, timeline.seconds)

    # 重ねる音（BGM・効果音・読み上げ）
    audio_at = overlay_at + len(timeline.overlays)
    for item in timeline.audio:
        args += audio_mod.input_args(item, timeline.seconds)

    steps: list[str] = []
    labels: list[str] = []
    for index, clip in enumerate(timeline.clips):
        at = sources.index(clip.source)
        has_audio = infos[clip.source].has_audio if clip.source in infos else True
        steps.append(_video_step(at, index, clip, timeline))
        steps.append(_audio_step(at if has_audio else silent, index, clip, has_audio))
        labels += [f"[v{index}]", f"[a{index}]"]

    steps.append(f"{''.join(labels)}concat=n={len(timeline.clips)}:v=1:a=1[v][a]")

    # 画像 → テロップの順に乗せる。テロップが下に隠れると読めない
    video_label = "[v]"
    for index, item in enumerate(timeline.overlays):
        nxt = f"[ov{index}]"
        steps += overlay_mod.steps(item, index, overlay_at + index, video_label, nxt, timeline.width)
        video_label = nxt

    # 重ねる音は、つないだ後の音に混ぜる
    audio_label = "[a]"
    if timeline.audio:
        labels = ["[a]"]
        for index, item in enumerate(timeline.audio):
            steps.append(audio_mod.step(item, index, audio_at + index, timeline.seconds))
            labels.append(f"[s{index}]")
        steps.append(audio_mod.mix_step(labels, "[amix]"))
        audio_label = "[amix]"

    # テロップはつないだ後に乗せる。切り抜きごとに乗せると、並べ替えたとたんにずれる
    if telop_file:
        steps.append(f"{video_label}ass={telop_file}[vt]")
        video_label = "[vt]"

    args += [
        "-filter_complex", ";".join(steps),
        "-map", video_label, "-map", audio_label,
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", str(SAMPLE_RATE), "-ac", str(CHANNELS),
        # 途中から再生できるようにする。渡す相手の環境を選ばない
        "-movflags", "+faststart",
        "-progress", "pipe:1",
        str(output),
    ]
    return args


def _video_step(at: int, index: int, clip: Clip, timeline: Timeline) -> str:
    """切り出して、はみ出さないよう縮めて、余白を足して、枚数を揃える。

    切り抜き（crop）ではなく余白（pad）にする。勝手に端を落とすと、
    縦の動画をつないだときに人の顔が切れる。
    """
    return (
        f"[{at}:v]trim=start={clip.start:g}:end={clip.end:g},setpts=PTS-STARTPTS,"
        f"scale={timeline.width}:{timeline.height}:force_original_aspect_ratio=decrease,"
        f"pad={timeline.width}:{timeline.height}:(ow-iw)/2:(oh-ih)/2,"
        f"setsar=1,fps={timeline.fps}[v{index}]"
    )


def _audio_step(at: int, index: int, clip: Clip, has_audio: bool) -> str:
    """音を切り出して形を揃える。無い場合は無音を同じ長さだけ切り出す。"""
    cut = (
        f"atrim=start={clip.start:g}:end={clip.end:g}"
        if has_audio
        else f"atrim=duration={clip.seconds:g}"
    )
    return (
        f"[{at}:a]{cut},asetpts=PTS-STARTPTS,"
        f"aformat=sample_rates={SAMPLE_RATE}:channel_layouts=stereo,"
        f"volume={clip.volume:g}[a{index}]"
    )


def render(timeline: Timeline, output: Path, *, on_progress=None) -> Path:
    """実際に書き出す。"""
    import tempfile

    infos = {clip.source: probe(clip.source) for clip in timeline.clips}
    for item in timeline.overlays:
        if not Path(item.source).is_file():
            raise EditorError(f"重ねる画像が見つかりません: {item.source}")
    for item in timeline.audio:
        if not Path(item.source).is_file():
            raise EditorError(f"重ねる音が見つかりません: {item.source}")
    for clip in timeline.clips:
        length = infos[clip.source].duration
        if length and clip.start >= length:
            raise EditorError(
                f"{clip.source.name} の開始位置（{clip.start:g} 秒）が、"
                f"動画の長さ（{length:g} 秒）を超えています。"
            )

    # 口パクを、重ねる画像の並びに変える。
    #
    # ここで変えておくと、引数の組み立ては画像の重ねと同じ道を通る。
    # 口パク専用の組み立てを別に持つと、片方だけ直されてずれる。
    timeline = _with_mouths(timeline)

    # ffmpeg は作業フォルダで動かすので、場所は先に確かめておく
    output = Path(output).resolve()
    output.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="editor-") as temp:
        folder = Path(temp)
        telop_file = None
        if timeline.telops:
            telop_file = TELOP_FILE
            (folder / TELOP_FILE).write_text(
                build_ass(timeline.telops, timeline.width, timeline.height),
                encoding="utf-8",
            )
        args = build_args(timeline, output, infos, telop_file=telop_file)
        _run_ffmpeg(args, timeline.seconds, on_progress, cwd=folder)
    if not output.is_file() or output.stat().st_size == 0:
        raise EditorError("書き出しに失敗しました。もう一度試してください。")
    return output


def _with_mouths(timeline: Timeline) -> Timeline:
    """口パクを広げた組み立てを返す。元は変えない。"""
    if not timeline.mouths:
        return timeline
    from dataclasses import replace

    extra = []
    for mouth in timeline.mouths:
        for image in mouth.images:
            if not Path(image).is_file():
                raise EditorError(f"口の絵が見つかりません: {image}")
        if mouth.audio >= len(timeline.audio):
            raise EditorError("口パクに合わせる音がありません。")
        item = timeline.audio[mouth.audio]
        values = mouth_mod.levels(item.source)
        pieces = mouth_mod.segments(values, len(mouth.images))
        extra += mouth_mod.to_overlays(mouth, item.at, pieces)
    # 口は、ふつうの重ね画像より手前に出す（立ち絵の上に口が乗る）
    return replace(timeline, overlays=[*timeline.overlays, *extra], mouths=[])


def _run_ffmpeg(args: list[str], seconds: float, on_progress, *, cwd: Path | None = None) -> None:
    import subprocess

    process = subprocess.Popen(
        [str(require("ffmpeg")), *args],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        cwd=cwd,
    )
    tail: list[str] = []
    assert process.stdout is not None
    for raw in process.stdout:
        line = raw.decode("utf-8", "replace").strip()
        done = _progress(line, seconds)
        if done is not None and on_progress:
            on_progress(done)
    assert process.stderr is not None
    tail = process.stderr.read().decode("utf-8", "replace").splitlines()[-40:]
    if process.wait() != 0:
        raise EditorError("書き出しに失敗しました。", "\n".join(tail))


def _progress(line: str, seconds: float) -> float | None:
    """out_time_ms は名前に反してマイクロ秒で出てくる（ffmpeg の癖）。"""
    found = re.match(r"^out_time_(?:ms|us)=(-?\d+)$", line)
    if not found or seconds <= 0:
        return None
    return max(0.0, min(100.0, int(found[1]) / 1e6 / seconds * 100))
