"""切り抜き・速さ・向き・文字・形式・目標容量。"""

import math

import pytest
from PIL import Image

from backend.core.convert import convert_video
from backend.core.encode import frame_sizes
from backend.core.errors import InvalidInputError
from backend.core.estimate import estimate_size
from backend.core.images import ImageItem, convert_images
from backend.core.models import ConvertSettings, Crop, ImageSettings, TextOverlay
from backend.core.probe import probe_video
from backend.core.text import _font, _wrap, render_text

RED, GREEN, BLUE, YELLOW = (1, 0, 0), (0, 1, 0), (0, 0, 1), (1, 1, 0)


@pytest.fixture
def scenes(ffmpeg, tmp_path):
    """赤→緑→青が1秒ずつの動画。左上の4分の1だけは、ずっと黄色。"""
    path = tmp_path / "scenes.mp4"
    colors = []
    for color in ("red", "lime", "blue"):
        colors += ["-f", "lavfi", "-i", f"color={color}:size=320x240:rate=20:duration=1"]
    ffmpeg(*colors, "-filter_complex", "concat=n=3,drawbox=0:0:160:120:yellow:fill", path)
    return path


def show(path):
    """[(右下の色, 秒数)]。同じ色が続くコマは合算する。"""
    shown = []
    with Image.open(path) as image:
        for i in range(image.n_frames):
            image.seek(i)
            image.load()
            pixel = image.convert("RGB").getpixel((image.width * 3 // 4, image.height * 3 // 4))
            color = tuple(round(v / 255) for v in pixel)
            seconds = image.info["duration"] / 1000
            if shown and shown[-1][0] == color:
                shown[-1] = (color, shown[-1][1] + seconds)
            else:
                shown.append((color, seconds))
    return [(color, round(seconds, 1)) for color, seconds in shown]


@pytest.mark.parametrize("options", [
    {"engine": "gifski"}, {"engine": "ffmpeg"}, {"format": "webp"},
])
def test_direction_and_speed(scenes, tmp_path, options):
    def convert(**change):
        settings = ConvertSettings(0, 3, fps=10, width=160, **options, **change)
        return show(convert_video(scenes, tmp_path / f"out.{settings.format}", settings))

    assert convert() == [(RED, 1), (GREEN, 1), (BLUE, 1)]
    assert convert(direction="reverse") == [(BLUE, 1), (GREEN, 1), (RED, 1)]
    # 両端のコマは重ねないので、帰りの赤は0.1秒短い
    assert convert(direction="boomerang") == [(RED, 1), (GREEN, 1), (BLUE, 1.9), (GREEN, 1), (RED, 0.9)]
    assert convert(speed=2) == [(RED, 0.5), (GREEN, 0.5), (BLUE, 0.5)]
    assert convert(speed=0.5) == [(RED, 2), (GREEN, 2), (BLUE, 2)]


def test_crop(scenes, tmp_path):
    def convert(crop):
        out = convert_video(scenes, tmp_path / "out.gif", ConvertSettings(0, 1, crop=Crop(*crop)))
        with Image.open(out) as image:
            return image.size, tuple(round(v / 255) for v in image.convert("RGB").getpixel((5, 5)))

    assert convert((0, 0, 0.5, 0.5)) == ((160, 120), YELLOW)
    assert convert((0.5, 0.25, 0.5, 0.75)) == ((160, 180), RED)
    assert convert((0.6667, 0, 0.3333, 1)) == ((107, 240), RED)  # 丸め誤差があってもはみ出さない


def test_crop_of_rotated_phone_video(scenes, ffmpeg, tmp_path):
    """切り抜く位置は、画面に見えている向きで数える。"""
    phone = tmp_path / "phone.mp4"
    ffmpeg("-display_rotation", 90, "-i", scenes, "-c", "copy", phone)
    # 左に90度回るので、黄色は左下に来る
    settings = ConvertSettings(0, 1, crop=Crop(0, 0.5, 0.5, 0.5))
    with Image.open(convert_video(phone, tmp_path / "out.gif", settings)) as image:
        assert image.size == (120, 160)
        assert tuple(round(v / 255) for v in image.convert("RGB").getpixel((60, 80))) == YELLOW


@pytest.mark.parametrize("position", ["top", "middle", "bottom"])
def test_text(scenes, tmp_path, position):
    text = TextOverlay("こんにちは 100%: 'GIF'\\n", position, 10, "white")
    settings = ConvertSettings(0, 1, width=320, text=text)
    with Image.open(convert_video(scenes, tmp_path / "out.gif", settings)) as image:
        picture = image.convert("RGB")
    rows = [y for y in range(240) if any(min(picture.getpixel((x, y))) > 200 for x in range(320))]
    middle = (rows[0] + rows[-1]) / 2 / 240
    assert {"top": middle < 0.25, "middle": 0.4 < middle < 0.6, "bottom": middle > 0.75}[position]


def test_long_text_is_wrapped_inside():
    image = render_text(TextOverlay("とても長い説明の文章なので折り返します " * 3, "middle", 8), (400, 600))
    left, top, right, bottom = image.getbbox()
    assert left >= 5 and right <= 395 and bottom - top > 100
    english = render_text(TextOverlay("several English words wrap nicely", "middle", 12), (300, 300))
    assert english.getbbox()[2] <= 297
    assert render_text(TextOverlay("  "), (100, 100)).getbbox() is None


def test_line_does_not_start_with_punctuation():
    font = _font(20)
    assert _wrap("メーカーの文字", font, 70) == "メー\nカーの\n文字"
    assert _wrap("はい、そう。", font, 42) == "は\nい、\nそ\nう。"


def test_text_on_images(tmp_path):
    items = []
    for color in ("red", "blue"):
        path = tmp_path / f"{color}.png"
        Image.new("RGB", (300, 200), color).save(path)
        items.append(ImageItem(path, 1))
    settings = ImageSettings(width=300, text=TextOverlay("文字", "middle", 20))
    with Image.open(convert_images(items, tmp_path / "out.gif", settings)) as image:
        for i in range(image.n_frames):
            image.seek(i)
            assert any(min(p) > 200 for p in image.convert("RGB").crop((100, 60, 200, 140)).get_flattened_data())


@pytest.mark.parametrize("width", [301, 480])
def test_mp4(clip, tmp_path, width):
    out = convert_video(clip, tmp_path / "out.mp4", ConvertSettings(1, 4, width=width, format="mp4"))
    info = probe_video(out)
    assert info.duration == pytest.approx(3, abs=0.1)
    assert info.width == width // 2 * 2
    assert info.fps == 12


def test_images_to_mp4_and_webp(scenes, tmp_path):
    items = []
    for name in ("red", "lime", "blue"):
        path = tmp_path / f"{name}.png"
        Image.new("RGB", (64, 64), name).save(path)
        items.append(ImageItem(path, 2))
    webp = convert_images(items, tmp_path / "out.webp", ImageSettings(width=64, format="webp"))
    assert show(webp) == [(RED, 2), (GREEN, 2), (BLUE, 2)]
    mp4 = convert_images(items, tmp_path / "out.mp4", ImageSettings(width=64, format="mp4"))
    assert probe_video(mp4).duration == pytest.approx(6, abs=0.2)


@pytest.mark.parametrize(("format", "tolerance"), [("webp", 0.3), ("mp4", 0.6)])
@pytest.mark.parametrize("direction", ["normal", "boomerang"])
def test_estimate_of_other_formats(clip, tmp_path, format, tolerance, direction):
    settings = ConvertSettings(1, 9, format=format, direction=direction, speed=1.5)
    real = convert_video(clip, tmp_path / f"out.{format}", settings)
    assert len(frame_sizes(real)) > 60
    assert estimate_size(clip, settings) == pytest.approx(real.stat().st_size, rel=tolerance)


@pytest.mark.parametrize("options", [
    {"format": "gif"}, {"format": "gif", "engine": "ffmpeg"}, {"format": "webp"},
])
def test_target_size(clip, tmp_path, options):
    out = tmp_path / f"out.{options['format']}"
    free = convert_video(clip, out, ConvertSettings(0, 8, width=640, fps=20, **options)).stat().st_size
    target = free * 0.3 / 1_000_000
    notes, progress = [], []
    settings = ConvertSettings(0, 8, width=640, fps=20, target_mb=target, **options)
    size = convert_video(clip, out, settings, progress.append, notes.append).stat().st_size
    assert target * 0.5 < size / 1_000_000 <= target  # 収まるが、無駄に小さくもしない
    assert len(notes) == 1 and "幅を640→" in notes[0] and "なめらかさを20→" in notes[0]
    assert progress == sorted(progress) and progress[-1] == 1


def test_target_size_is_left_alone_when_it_fits(clip, tmp_path):
    notes = []
    settings = ConvertSettings(0, 1, target_mb=8)
    out = convert_video(clip, tmp_path / "out.gif", settings, on_note=notes.append)
    assert notes == []
    with Image.open(out) as image:
        assert image.size == (480, 270)


def test_impossible_target_is_explained(clip, tmp_path):
    with pytest.raises(InvalidInputError, match="収まりません"):
        convert_video(clip, tmp_path / "out.gif", ConvertSettings(0, 12, target_mb=0.1))
    assert list(tmp_path.iterdir()) == []


def test_target_size_for_images(tmp_path):
    items = []
    for i in range(6):
        path = tmp_path / f"{i}.png"
        Image.effect_mandelbrot((800, 600), (-2 + i * 0.05, -1.5, 1, 1.5), 60).save(path)
        items.append(ImageItem(path, 1))
    free = convert_images(items, tmp_path / "out.gif", ImageSettings(width=800)).stat().st_size
    target = max(0.1, free * 0.4 / 1_000_000)
    notes = []
    settings = ImageSettings(width=800, target_mb=target)
    size = convert_images(items, tmp_path / "out.gif", settings, on_note=notes.append).stat().st_size
    assert size <= target * 1_000_000
    assert "幅を800→" in notes[0]


@pytest.mark.parametrize("make", [
    lambda: Crop(0.5, 0, 0.6, 1), lambda: Crop(-0.1, 0, 0.5, 1), lambda: Crop(0, 0, 0, 1),
    lambda: Crop(math.nan, 0, 1, 1), lambda: TextOverlay("あ" * 201), lambda: TextOverlay("a", "left"),
    lambda: TextOverlay("a", size=100), lambda: ConvertSettings(0, 1, speed=3),
    lambda: ConvertSettings(0, 1, direction="up"), lambda: ConvertSettings(0, 1, format="avi"),
    lambda: ConvertSettings(0, 1, target_mb=0), lambda: ConvertSettings(0, 1, target_mb=math.nan),
])
def test_invalid_edits(make):
    with pytest.raises(InvalidInputError):
        make()
