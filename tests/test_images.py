import pytest
from PIL import Image

from backend.core.errors import InvalidInputError
from backend.core.images import ImageItem, convert_images, estimate_images, prepare_image
from backend.core.models import ImageSettings

engines = pytest.mark.parametrize("engine", ["gifski", "ffmpeg"])


@pytest.fixture
def picture(tmp_path):
    def make(name, size, color, **options):
        path = tmp_path / name
        Image.new("RGBA" if len(color) == 4 else "RGB", size, color).save(path, **options)
        return path

    return make


def read_gif(path):
    """(サイズ, [(中央の色, 秒数)], 繰り返し指定)。同じ色が続くコマは合算する。"""
    shown = []
    with Image.open(path) as gif:
        for i in range(gif.n_frames):
            gif.seek(i)
            frame = gif.convert("RGB")
            color = tuple(round(v / 255) for v in frame.getpixel((frame.width // 2, frame.height // 2)))
            seconds = gif.info["duration"] / 1000
            if shown and shown[-1][0] == color:
                shown[-1] = (color, shown[-1][1] + seconds)
            else:
                shown.append((color, seconds))
        return gif.size, [(c, round(s, 2)) for c, s in shown], gif.info.get("loop")


RED, GREEN, BLUE = (1, 0, 0), (0, 1, 0), (0, 0, 1)


@engines
def test_order_and_seconds(picture, tmp_path, engine):
    items = [
        ImageItem(picture("赤.png", (400, 200), (255, 0, 0)), 0.5),
        ImageItem(picture("緑.jpg", (400, 200), (0, 255, 0)), 1.2),
        ImageItem(picture("青.webp", (400, 200), (0, 0, 255), lossless=True), 3),
    ]
    out = convert_images(items, tmp_path / "結果.gif", ImageSettings(width=200, loop=2, engine=engine))
    size, shown, loop = read_gif(out)
    assert size == (200, 100)
    assert shown == [(RED, 0.5), (GREEN, 1.2), (BLUE, 3)]
    assert loop == 1


@engines
def test_same_image_twice(picture, tmp_path, engine):
    red, blue = picture("r.png", (64, 64), (255, 0, 0)), picture("b.png", (64, 64), (0, 0, 255))
    items = [ImageItem(red, 1), ImageItem(red, 1), ImageItem(blue, 1)]
    out = convert_images(items, tmp_path / "out.gif", ImageSettings(width=64, engine=engine))
    assert read_gif(out)[1] == [(RED, 2), (BLUE, 1)]


@pytest.mark.parametrize(("fit", "background", "corner"), [
    ("contain", "white", (255, 255, 255)), ("contain", "black", (0, 0, 0)), ("cover", "white", (0, 0, 255)),
])
def test_different_shapes_are_unified(picture, tmp_path, fit, background, corner):
    items = [ImageItem(picture("wide.png", (400, 200), (255, 0, 0)), 1),
             ImageItem(picture("tall.png", (100, 300), (0, 0, 255)), 1)]
    out = convert_images(items, tmp_path / "out.gif", ImageSettings(fit=fit, background=background))
    with Image.open(out) as gif:
        assert gif.size == (400, 200)  # 1枚目の縦横比、一番大きい幅まで
        gif.seek(1)
        pixel = gif.convert("RGB").getpixel((5, 100))
    assert all(abs(a - b) < 12 for a, b in zip(pixel, corner, strict=True))


def test_tall_output_is_not_shrunk(picture, tmp_path):
    items = [ImageItem(picture(f"{i}.png", (600, 2400), (i * 200, 0, 0)), 1) for i in range(2)]
    out = convert_images(items, tmp_path / "out.gif", ImageSettings(width=600))
    assert read_gif(out)[0] == (600, 2400)


def test_transparent_part_gets_background(picture, tmp_path):
    clear = picture("clear.png", (64, 64), (0, 0, 0, 0))
    items = [ImageItem(clear, 1), ImageItem(picture("r.png", (64, 64), (255, 0, 0)), 1)]
    out = convert_images(items, tmp_path / "out.gif", ImageSettings(width=64))
    assert read_gif(out)[1][0] == ((1, 1, 1), 1)


def test_rotated_photo(tmp_path):
    exif = Image.Exif()
    exif[0x0112] = 6  # スマホを縦に持って撮った写真
    path = tmp_path / "photo.jpg"
    Image.new("RGB", (400, 300), "red").save(path, exif=exif)
    assert prepare_image(path, tmp_path / "preview.webp") == (300, 400)
    out = convert_images([ImageItem(path, 1)] * 2, tmp_path / "out.gif", ImageSettings(width=150))
    assert read_gif(out)[0] == (150, 200)


@pytest.mark.parametrize("count", [3, 30])
def test_estimate(tmp_path, count):
    items = []
    for i in range(count):
        path = tmp_path / f"{i}.png"
        Image.effect_mandelbrot((320, 240), (-2 + i * 0.02, -1.5, 1, 1.5), 60).save(path)
        items.append(ImageItem(path, 0.5))
    settings = ImageSettings(width=160)
    real = convert_images(items, tmp_path / "out.gif", settings).stat().st_size
    assert estimate_images(items, settings) == pytest.approx(real, rel=0.2)


def test_bad_requests_are_explained(picture, tmp_path):
    red = picture("r.png", (64, 64), (255, 0, 0))
    broken = tmp_path / "broken.png"
    broken.write_bytes(red.read_bytes()[:60])
    for items, message in [
        ([ImageItem(red, 1)], "2〜"),
        ([ImageItem(red, 0)] * 2, "表示秒数"),
        ([ImageItem(red, float("nan"))] * 2, "表示秒数"),
        ([ImageItem(red, 60)] * 6, "長すぎ"),
    ]:
        with pytest.raises(InvalidInputError, match=message):
            convert_images(items, tmp_path / "out.gif", ImageSettings())
    with pytest.raises(InvalidInputError, match="画像として読み込めません"):
        prepare_image(broken, tmp_path / "preview.webp")
    with pytest.raises(InvalidInputError):
        ImageSettings(fit="stretch")
