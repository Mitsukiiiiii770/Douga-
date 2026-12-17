import pytest

from backend.core.errors import InvalidInputError
from backend.core.probe import probe_video


def test_reads_length_and_size(clip):
    info = probe_video(clip)
    assert info.duration == pytest.approx(12, abs=0.1)
    assert (info.width, info.height, info.fps) == (1280, 720, 30)


@pytest.mark.parametrize("ext", ["mov", "webm", "mkv"])
def test_other_containers(clip, ffmpeg, tmp_path, ext):
    src = tmp_path / f"clip.{ext}"
    ffmpeg("-i", clip, "-t", 1, "-vf", "scale=160:-2", "-an", src)
    info = probe_video(src)
    assert info.duration == pytest.approx(1, abs=0.1)
    assert (info.width, info.height) == (160, 90)


def test_rotated_phone_video(clip, ffmpeg, tmp_path):
    src = tmp_path / "rotated.mp4"
    ffmpeg("-display_rotation", 90, "-i", clip, "-t", 1, "-c", "copy", src)
    info = probe_video(src)
    assert (info.width, info.height) == (720, 1280)


def test_non_square_pixels(clip, ffmpeg, tmp_path):
    src = tmp_path / "sar.mp4"
    ffmpeg("-i", clip, "-t", 1, "-vf", "scale=720:480,setsar=32/27", src)
    info = probe_video(src)
    assert (info.width, info.height) == (853, 480)


def test_not_a_video(tmp_path):
    bad = tmp_path / "メモ.mp4"
    bad.write_text("動画ではない", encoding="utf-8")
    with pytest.raises(InvalidInputError, match="動画として読み込めません"):
        probe_video(bad)
    with pytest.raises(InvalidInputError, match="見つかりません"):
        probe_video(tmp_path / "none.mp4")


def test_screen_recording_without_length(clip, ffmpeg, tmp_path):
    src = tmp_path / "recording.webm"
    ffmpeg("-i", clip, "-t", 2, "-vf", "scale=160:-2", "-an", "-live", 1, src)
    assert probe_video(src).duration == pytest.approx(2, abs=0.1)
