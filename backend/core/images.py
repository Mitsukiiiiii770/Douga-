"""複数の画像を、1枚ごとの表示秒数を指定してGIF・WebP・MP4にする。"""

import math
import os
import shutil
import tempfile
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from pathlib import Path

from PIL import Image, ImageOps

from .encode import check_output, encode_frames
from .errors import InvalidInputError
from .models import (
    MAX_IMAGE_SECONDS, MAX_IMAGES, MAX_IMAGES_TOTAL_SECONDS, MIN_IMAGE_SECONDS, ImageSettings,
)
from .target import encode_within_target
from .text import render_text
from .tools import Progress

PREVIEW_WIDTH = 960
ESTIMATE_IMAGES = 12
TICKS_PER_SECOND = 10  # 表示秒数は0.1秒きざみ


@dataclass(frozen=True)
class ImageItem:
    path: Path
    seconds: float


def prepare_image(source: Path, preview: Path) -> tuple[int, int]:
    """画像を確かめ、画面用の縮小版を作り、表示上のサイズを返す。"""
    image = _open(source)
    size = image.size
    image.thumbnail((PREVIEW_WIDTH, PREVIEW_WIDTH))
    image.save(preview, "WEBP", quality=85)
    return size


def convert_images(
    items: Sequence[ImageItem],
    output: Path,
    settings: ImageSettings,
    on_progress: Progress = lambda _: None,
    on_note: Callable[[str], None] = lambda _: None,
) -> Path:
    """画像を順に並べて変換し、output に保存して、そのパスを返す。"""
    output = check_output(output, settings)
    _check(items)
    settings = replace(settings, width=_canvas(items, settings)[0])
    with tempfile.TemporaryDirectory(prefix="gifmaker-") as tmp:
        path = encode_within_target(
            settings, Path(tmp),
            estimate=lambda s: estimate_images(items, s),
            encode=lambda s, work, report: _encode(items, s, work, report),
            on_progress=on_progress, on_note=on_note,
        )
        on_progress(1.0)
        output.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(path, output)
    return output


def estimate_images(items: Sequence[ImageItem], settings: ImageSettings) -> int:
    """見積もった容量（バイト）。枚数が多いときは、一部の画像から全体を見積もる。"""
    _check(items)
    count = len(items)
    sample = items
    if count > ESTIMATE_IMAGES:
        sample = [items[i * (count - 1) // (ESTIMATE_IMAGES - 1)] for i in range(ESTIMATE_IMAGES)]
    with tempfile.TemporaryDirectory(prefix="gifmaker-") as tmp:
        size = _encode(sample, settings, Path(tmp), canvas=_canvas(items, settings)).stat().st_size
    return round(size * count / len(sample))


def _encode(
    items: Sequence[ImageItem],
    settings: ImageSettings,
    work: Path,
    on_progress: Progress = lambda _: None,
    canvas: tuple[int, int] | None = None,
) -> Path:
    canvas = canvas or _canvas(items, settings)

    # 秒数のぶんだけ同じコマを並べる。続いた同じコマは変換時に1コマへまとめられる。
    # 並べる数が減るよう、全部の秒数を割り切れる一番遅いfps（最低1）にする
    ticks = [round(item.seconds * TICKS_PER_SECOND) for item in items]
    step = max(d for d in range(1, TICKS_PER_SECOND + 1) if all(t % d == 0 for t in ticks))
    text = None
    if settings.text and settings.text.text.strip():
        text = render_text(settings.text, canvas)
    number = 0
    for index, (item, tick) in enumerate(zip(items, ticks, strict=True)):
        first = work / f"frame{number:05d}.png"
        page = _render(item.path, canvas, settings)
        if text:
            page.paste(text, mask=text)
        page.save(first, compress_level=1)
        for copy in range(number + 1, number + tick // step):
            os.link(first, work / f"frame{copy:05d}.png")
        number += tick // step
        on_progress((index + 1) / len(items) * 0.5)
    return encode_frames(
        work, canvas[0], TICKS_PER_SECOND / step, settings, lambda p: on_progress(0.5 + p * 0.5)
    )


def _check(items: Sequence[ImageItem]) -> None:
    if not 2 <= len(items) <= MAX_IMAGES:
        raise InvalidInputError(f"画像は2〜{MAX_IMAGES}枚で指定してください。")
    seconds = [item.seconds for item in items]
    if not all(math.isfinite(s) and MIN_IMAGE_SECONDS <= s <= MAX_IMAGE_SECONDS for s in seconds):
        raise InvalidInputError(
            f"表示秒数は{MIN_IMAGE_SECONDS}〜{MAX_IMAGE_SECONDS}秒で指定してください。"
        )
    if sum(seconds) > MAX_IMAGES_TOTAL_SECONDS:
        raise InvalidInputError(
            f"全体が長すぎます。合計{MAX_IMAGES_TOTAL_SECONDS}秒以内にしてください。"
        )


def _open(path: Path) -> Image.Image:
    """画像を開き、スマホ写真などの回転情報を反映する。"""
    try:
        with Image.open(path) as image:
            return ImageOps.exif_transpose(image).convert("RGBA")
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as e:
        raise InvalidInputError(
            f"画像として読み込めません: {path.name}。png・jpg・webpの画像を選んでください。"
        ) from e


def _canvas(items: Sequence[ImageItem], settings: ImageSettings) -> tuple[int, int]:
    """出力サイズ。縦横比は1枚目に合わせ、幅は一番大きい画像を超えない。"""
    sizes = [_size(item.path) for item in items]
    width = min(settings.width, max(w for w, _ in sizes))
    first_width, first_height = sizes[0]
    return width, max(1, round(width * first_height / first_width))


def _size(path: Path) -> tuple[int, int]:
    with Image.open(path) as image:
        turned = image.getexif().get(0x0112, 1) >= 5  # 縦横が入れ替わる回転
        return (image.height, image.width) if turned else image.size


def _render(path: Path, canvas: tuple[int, int], settings: ImageSettings) -> Image.Image:
    image = _open(path)
    if settings.fit == "cover":
        image = ImageOps.fit(image, canvas, Image.Resampling.LANCZOS)
    else:
        image = ImageOps.contain(image, canvas, Image.Resampling.LANCZOS)
    page = Image.new("RGB", canvas, settings.background)
    page.paste(image, ((canvas[0] - image.width) // 2, (canvas[1] - image.height) // 2), image)
    return page
