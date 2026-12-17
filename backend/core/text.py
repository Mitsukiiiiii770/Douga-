"""画面に重ねる文字を、透明な画像として描く。画面のプレビューと出力で同じものを使う。"""

import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from .errors import GifmakerError
from .models import TextOverlay

FONTS = [Path("C:/Windows/Fonts") / name for name in ("YuGothB.ttc", "meiryob.ttc", "msgothic.ttc")]
NOT_AT_START = set("、。，．・？！：；ー～…）」』】〕ぁぃぅぇぉっゃゅょァィゥェォッャュョ,.?!:;)]")
COLORS = {"white": ("#ffffff", "#000000"), "black": ("#000000", "#ffffff"), "yellow": ("#ffe14d", "#000000")}


def render_text(overlay: TextOverlay, size: tuple[int, int]) -> Image.Image:
    """size の大きさの透明な画像に、縁取りした文字を描く。長い行は折り返す。"""
    width, height = size
    image = Image.new("RGBA", size)
    draw = ImageDraw.Draw(image)
    pixels = max(6, width * overlay.size / 100)
    font = _font(pixels)
    stroke = max(1, round(pixels / 10))
    margin = round(width * 0.03) + stroke

    text = "\n".join(_wrap(line, font, width - margin * 2) for line in overlay.text.strip().splitlines())
    anchor, y = {
        "top": ("ma", margin), "middle": ("mm", height / 2), "bottom": ("md", height - margin),
    }[overlay.position]
    fill, outline = COLORS[overlay.color]
    draw.multiline_text(
        (width / 2, y), text, font=font, fill=fill, anchor=anchor, align="center",
        stroke_width=stroke, stroke_fill=outline, spacing=pixels * 0.2,
    )
    return image


def _wrap(line: str, font: ImageFont.FreeTypeFont, limit: float) -> str:
    """日本語は1文字ずつ、英単語は単語ごとに折り返す。句読点や「ー」は行頭に置かない。"""
    rows = [""]
    for word in re.findall(r"[!-~]+|.", line):
        if rows[-1] and font.getlength(rows[-1] + word) > limit:
            rows.append("")
            if word[0] in NOT_AT_START and len(rows[-2]) > 1:  # 前の1文字も次の行へ送る
                rows[-2:] = rows[-2][:-1], rows[-2][-1]
        if rows[-1] or not word.isspace():
            rows[-1] += word
    return "\n".join(row.rstrip() for row in rows)


def _font(pixels: float) -> ImageFont.FreeTypeFont:
    for path in FONTS:
        if path.is_file():
            return ImageFont.truetype(path, pixels)
    raise GifmakerError("文字入れに使う日本語フォントが見つかりません。Windowsのフォント設定を確認してください。")
