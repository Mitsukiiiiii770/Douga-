import pytest
from PIL import Image

from backend.core.convert import convert_video
from backend.core.encode import frame_sizes
from backend.core.estimate import estimate_size
from backend.core.models import ConvertSettings
from backend.core.preview import make_preview
from backend.core.probe import probe_video


@pytest.mark.parametrize("engine", ["gifski", "ffmpeg"])
@pytest.mark.parametrize("width", [160, 480])
def test_estimate_is_close_to_real_size(clip, tmp_path, engine, width):
    settings = ConvertSettings(1, 9, width=width, engine=engine)
    real = convert_video(clip, tmp_path / "out.gif", settings).stat().st_size
    assert estimate_size(clip, settings) == pytest.approx(real, rel=0.3)


def test_short_range_is_exact(clip, tmp_path):
    settings = ConvertSettings(0, 1, width=160)
    real = convert_video(clip, tmp_path / "out.gif", settings).stat().st_size
    assert estimate_size(clip, settings) == pytest.approx(real, rel=0.01)


@pytest.mark.parametrize("engine", ["gifski", "ffmpeg"])
def test_frame_sizes(clip, tmp_path, engine):
    gif = convert_video(clip, tmp_path / "out.gif", ConvertSettings(0, 1, width=64, engine=engine))
    sizes = frame_sizes(gif)
    with Image.open(gif) as image:
        assert len(sizes) == image.n_frames
    assert sum(sizes) == pytest.approx(gif.stat().st_size, abs=800)


def test_preview_of_odd_sized_mkv(clip, ffmpeg, tmp_path):
    src = tmp_path / "src.mkv"
    ffmpeg("-i", clip, "-t", 2, "-vf", "scale=321:181", "-pix_fmt", "yuv444p", src)
    progress = []
    out = make_preview(src, probe_video(src), tmp_path / "preview.mp4", progress.append)
    info = probe_video(out)
    assert (info.width, info.height) == (320, 180)
    assert info.duration == pytest.approx(2, abs=0.1)
    assert progress[-1] == 1.0
