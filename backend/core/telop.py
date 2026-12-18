"""テロップを ASS 字幕にする。

ffmpeg の drawtext ではなく ASS にする理由:
  - 縁取り・影・位置・改行が、1 つの形式でそろって書ける
  - 日本語の折り返しと字間を libass が面倒を見る
  - 文字そのものを引数に埋め込まずに済む（drawtext は : や ' の扱いが難しい）

ASS の決まりで、つまずきやすい所:
  - 色は &HAABBGGRR。RGB ではなく BGR で、先頭は「透け具合」。00 が不透明
  - 時刻は H:MM:SS.cc（1/100 秒まで）。時は 1 桁
  - 本文の { } は書式の指定に使われる。そのまま書くと文字が消える
"""

import re
from dataclasses import dataclass

# 画面に置く位置 → ASS の番号（テンキーの並び）
ALIGNMENTS = {
    "bottom-left": 1, "bottom": 2, "bottom-right": 3,
    "middle-left": 4, "middle": 5, "middle-right": 6,
    "top-left": 7, "top": 8, "top-right": 9,
}

# Windows 11 の日本語環境にある書体。無ければ libass が別の書体に置き換える
DEFAULT_FONT = "Yu Gothic UI"

MAX_TEXT = 500


@dataclass
class Telop:
    """いつ・どこに・何を出すか。"""

    text: str
    start: float
    end: float
    size: int = 48
    color: str = "#ffffff"
    outline_color: str = "#000000"
    outline: float = 3.0
    align: str = "bottom"
    margin: int = 48
    font: str = DEFAULT_FONT

    @property
    def seconds(self) -> float:
        return max(self.end - self.start, 0.0)


def ass_time(seconds: float) -> str:
    """0:00:01.50 の形。負の値は 0 にする。"""
    whole = max(0.0, float(seconds))
    hours, rest = divmod(whole, 3600)
    minutes, secs = divmod(rest, 60)
    # 1/100 秒まで。切り捨てると最後の 1 枚が出ないことがあるので四捨五入する
    return f"{int(hours)}:{int(minutes):02d}:{secs:05.2f}"


def ass_color(value: str) -> str:
    """#rrggbb を &HAABBGGRR に。RGB の並びが逆になることに注意。"""
    text = str(value or "").strip().lstrip("#")
    if not re.fullmatch(r"[0-9a-fA-F]{6}", text):
        return "&H00FFFFFF"
    red, green, blue = text[0:2], text[2:4], text[4:6]
    return f"&H00{blue}{green}{red}".upper()


def escape_text(text: str) -> str:
    r"""本文を ASS に載せられる形にする。

    改行は \\N。{ } は書式の指定と取られるので、そのまま書くと文字が消える。

    順番が大事。改行をそろえるのを後回しにすると、制御文字を落とす段で
    \r が消え、\r だけで改行していた文が 1 行につながってしまう。
    逆斜線を逃がすのは、こちらで \N を入れる前に済ませる。
    """
    cleaned = str(text).replace("\r\n", "\n").replace("\r", "\n")
    cleaned = "".join(ch for ch in cleaned if ch == "\n" or ch >= " ")
    cleaned = cleaned.replace("\\", "\\\\")
    cleaned = cleaned.replace("{", "\\{").replace("}", "\\}")
    return cleaned.replace("\n", "\\N")


def build_ass(telops: list[Telop], width: int, height: int) -> str:
    """ASS 字幕の中身を作る。

    PlayResX/Y を書き出す大きさに合わせる。合わせないと、文字の大きさと
    余白が画面の大きさで変わってしまう。
    """
    font = telops[0].font if telops else DEFAULT_FONT
    lines = [
        "[Script Info]",
        "ScriptType: v4.00+",
        "WrapStyle: 0",
        "ScaledBorderAndShadow: yes",
        f"PlayResX: {int(width)}",
        f"PlayResY: {int(height)}",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, "
        "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, "
        "Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        # 既定は 1 つだけ置き、1 件ごとの違いは本文の先頭で上書きする
        f"Style: base,{font},48,&H00FFFFFF,&H00000000,&H00000000,"
        "0,0,0,0,100,100,0,0,1,3,0,2,40,40,48,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    for item in telops:
        lines.append(
            f"Dialogue: 0,{ass_time(item.start)},{ass_time(item.end)},base,,0,0,"
            f"{int(item.margin)},,{_overrides(item)}{escape_text(item.text)}"
        )
    return "\n".join(lines) + "\n"


def _overrides(item: Telop) -> str:
    """1 件ごとの見た目。本文の先頭に書く。"""
    parts = [
        f"\\an{ALIGNMENTS.get(item.align, 2)}",
        f"\\fn{item.font}",
        f"\\fs{int(item.size)}",
        f"\\c{ass_color(item.color)}",
        f"\\3c{ass_color(item.outline_color)}",
        f"\\bord{item.outline:g}",
    ]
    return "{" + "".join(parts) + "}"
