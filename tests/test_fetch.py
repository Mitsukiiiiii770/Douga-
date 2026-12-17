import time

import pytest
from PIL import Image

from backend.core.errors import FetchError, InvalidInputError
from backend.core.fetch import check_url, download_image, fetch_section, inspect_video
from backend.core.probe import probe_video


def test_finds_title_and_length(media_url):
    page = inspect_video(f"{media_url}/clip.mp4")
    assert page.title == "clip"
    assert page.duration == pytest.approx(12, abs=0.1)


def test_fetches_only_the_section(media_url, tmp_path):
    progress = []
    path = fetch_section(f"{media_url}/clip.mp4", 3, 7, tmp_path, progress.append)
    assert probe_video(path).duration == pytest.approx(4, abs=0.1)
    assert progress == sorted(progress)
    assert progress[-1] == pytest.approx(1, abs=0.05)


def test_cancel_stops_everything(media_url, tmp_path):
    class Stop(Exception):
        pass

    began = time.monotonic()

    def cancel(_):
        if time.monotonic() - began > 1:
            raise Stop

    with pytest.raises(Stop):
        fetch_section(f"{media_url}/clip.mp4", 0, 12, tmp_path, cancel)
    assert time.monotonic() - began < 4
    time.sleep(3)  # 残ったプロセスがあれば、この間にファイルを書く
    assert not list(tmp_path.glob("source.*"))


def test_failures_are_explained(media_url, tmp_path):
    with pytest.raises(FetchError, match="更新して再試行"):
        inspect_video(f"{media_url}/none.mp4")
    with pytest.raises(FetchError):
        fetch_section(f"{media_url}/clip.mp4", 50, 55, tmp_path)
    for start, end in [(5, 5), (-1, 5), (0, 121), (0, float("nan"))]:
        with pytest.raises(InvalidInputError):
            fetch_section(f"{media_url}/clip.mp4", start, end, tmp_path)


def test_image_link(media_url, tmp_path):
    path = download_image(f"{media_url}/image1.png?size=large", tmp_path)
    assert path.name == "image1.png"
    with Image.open(path) as image:
        assert image.size == (640, 480)
    assert download_image(f"{media_url}/clip.mp4", tmp_path) is None
    assert download_image(f"{media_url}/none.png", tmp_path) is None


@pytest.mark.parametrize("url", [
    "", "clip.mp4", "file:///C:/Windows/win.ini", "ftp://example.com/a.mp4", "--exec=calc",
    "http://", "http://example.com/a b", "javascript:alert(1)", "http://[bad",
])
def test_only_web_addresses(url):
    with pytest.raises(InvalidInputError):
        check_url(url)


def test_url_is_trimmed():
    assert check_url(" https://example.com/watch?v=-x ") == "https://example.com/watch?v=-x"
