import shutil
import tempfile

import pytest
from PIL import Image

from backend.core import convert as convert_module
from backend.core.convert import convert_video
from backend.core.errors import InvalidInputError, ToolFailedError
from backend.core.models import ConvertSettings

engines = pytest.mark.parametrize("engine", ["gifski", "ffmpeg"])


def read_gif(path):
    """(サイズ, コマ数, 合計秒数, 繰り返し指定) を返す。"""
    with Image.open(path) as gif:
        assert gif.format == "GIF"
        loop = gif.info.get("loop")
        total = 0
        for i in range(gif.n_frames):
            gif.seek(i)
            total += gif.info["duration"]
        return gif.size, gif.n_frames, total / 1000, loop


@engines
def test_size_frames_and_length(clip, tmp_path, engine):
    out = convert_video(clip, tmp_path / "out.gif", ConvertSettings(1, 3, engine=engine))
    size, frames, seconds, loop = read_gif(out)
    assert size == (480, 270)
    assert frames == 24
    assert seconds == pytest.approx(2, abs=0.1)
    assert loop == 0


@engines
def test_takes_the_requested_range(ffmpeg, tmp_path, engine):
    """赤2秒→青2秒の動画から後半を指定したら、青だけになる。"""
    src = tmp_path / "src.mp4"
    ffmpeg("-f", "lavfi", "-i", "color=red:size=320x240:duration=2",
           "-f", "lavfi", "-i", "color=blue:size=320x240:duration=2",
           "-filter_complex", "concat=n=2", src)
    out = convert_video(src, tmp_path / "out.gif", ConvertSettings(2.5, 3.5, engine=engine))
    with Image.open(out) as gif:
        r, g, b = gif.convert("RGB").getpixel((160, 120))
    assert b > 200 and r < 50 and g < 50


@engines
def test_color_of_last_scene_is_kept(ffmpeg, tmp_path, engine):
    """赤から青に切り替わって終わる動画で、最後の青が消えない。"""
    src = tmp_path / "src.mp4"
    ffmpeg("-f", "lavfi", "-i", "color=red:size=320x240:duration=1",
           "-f", "lavfi", "-i", "color=blue:size=320x240:duration=1",
           "-filter_complex", "concat=n=2", src)
    out = convert_video(src, tmp_path / "out.gif", ConvertSettings(0, 2, engine=engine))
    with Image.open(out) as gif:
        gif.seek(gif.n_frames - 1)
        r, g, b = gif.convert("RGB").getpixel((160, 120))
    assert b > 200 and r < 50 and g < 50


@engines
@pytest.mark.parametrize(("plays", "stored"), [(0, 0), (1, None), (3, 2)])
def test_loop_count(clip, tmp_path, engine, plays, stored):
    settings = ConvertSettings(0, 0.5, width=64, loop=plays, engine=engine)
    assert read_gif(convert_video(clip, tmp_path / "out.gif", settings))[3] == stored


@engines
def test_wide_output_is_not_shrunk(clip, tmp_path, engine):
    settings = ConvertSettings(0, 0.5, width=1280, engine=engine)
    assert read_gif(convert_video(clip, tmp_path / "out.gif", settings))[0] == (1280, 720)


@engines
def test_never_enlarges(clip, tmp_path, engine):
    settings = ConvertSettings(0, 0.5, width=1920, engine=engine)
    assert read_gif(convert_video(clip, tmp_path / "out.gif", settings))[0] == (1280, 720)


@engines
def test_japanese_and_special_characters_in_path(clip, tmp_path, engine):
    folder = tmp_path / "動画 100%d 'テスト' [1]"
    folder.mkdir()
    src = folder / "元の動画.mp4"
    shutil.copy(clip, src)
    out = convert_video(src, folder / "出力" / "結果.gif",
                        ConvertSettings(0, 0.5, width=64, engine=engine))
    assert read_gif(out)[1] == 6


@engines
def test_work_files_are_removed(clip, tmp_path, monkeypatch, engine):
    work = tmp_path / "作業"
    work.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(work))
    convert_video(clip, tmp_path / "out.gif", ConvertSettings(0, 1, width=64, engine=engine))
    assert list(work.iterdir()) == []


@engines
def test_progress_moves_forward_to_one(clip, tmp_path, engine):
    progress = []
    convert_video(clip, tmp_path / "out.gif", ConvertSettings(0, 10, engine=engine), progress.append)
    assert progress == sorted(progress)
    assert progress[-1] == 1.0
    assert any(0.3 < p < 1 for p in progress)  # 途中経過が見える


def test_failure_keeps_existing_output_and_cleans_up(clip, tmp_path, monkeypatch):
    work = tmp_path / "work"
    work.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(work))
    out = tmp_path / "out.gif"
    out.write_bytes(b"old")

    def fail(*args, **kwargs):
        raise ToolFailedError("失敗")

    monkeypatch.setattr(convert_module, "run_tool", fail)
    with pytest.raises(ToolFailedError):
        convert_video(clip, out, ConvertSettings(0, 1))
    assert out.read_bytes() == b"old"
    assert list(work.iterdir()) == []


def test_end_is_clamped_to_video_length(clip, tmp_path):
    settings = ConvertSettings(11, 30, width=64, engine="ffmpeg")
    assert read_gif(convert_video(clip, tmp_path / "out.gif", settings))[1] == 12


def test_longest_range_at_high_fps(ffmpeg, tmp_path):
    """コマ数が多くても、Windowsのコマンド長の上限に当たらない。"""
    src = tmp_path / "long.mp4"
    ffmpeg("-f", "lavfi", "-i", "testsrc2=size=64x48:rate=50:duration=60", src)
    out = convert_video(src, tmp_path / "out.gif", ConvertSettings(0, 60, width=32, fps=50))
    assert read_gif(out)[2] == pytest.approx(60, abs=0.5)


@pytest.mark.parametrize(("settings", "name", "message"), [
    (ConvertSettings(20, 21), "out.gif", "動画の長さ"),
    (ConvertSettings(0, 0.05), "out.gif", "短すぎ"),
    (ConvertSettings(0, 1), "out.mp4", ".gif"),
])
def test_bad_requests_are_explained(clip, tmp_path, settings, name, message):
    with pytest.raises(InvalidInputError, match=message):
        convert_video(clip, tmp_path / name, settings)
    assert not (tmp_path / name).exists()
