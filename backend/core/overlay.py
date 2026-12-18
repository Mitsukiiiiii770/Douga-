"""画像（立ち絵・ロゴ・吹き出し）を映像に重ねる。

置き場所は、画面の幅と高さを 1 とした割合で持つ。画素で持つと、書き出す
大きさを変えたとたんに全部ずれる。1280x720 で合わせたものが 1920x1080 で
崩れるのでは、作り直しになる。

大きさも割合。画像そのものの画素数に合わせると、用意した画像の大きさで
見え方が変わってしまう。
"""

from dataclasses import dataclass
from pathlib import Path

# 置き場所の数え方。画像のどの点を (x, y) に合わせるか
ANCHORS = {
    "top-left": ("left", "top"),
    "top": ("center", "top"),
    "top-right": ("right", "top"),
    "middle-left": ("left", "middle"),
    "middle": ("center", "middle"),
    "middle-right": ("right", "middle"),
    "bottom-left": ("left", "bottom"),
    "bottom": ("center", "bottom"),
    "bottom-right": ("right", "bottom"),
}

MAX_OVERLAYS = 60


@dataclass
class Overlay:
    """いつ・どこに・どの大きさで出すか。"""

    source: Path
    start: float
    end: float
    x: float = 0.5
    y: float = 0.5
    width: float = 0.3
    opacity: float = 1.0
    anchor: str = "middle"

    @property
    def seconds(self) -> float:
        return max(self.end - self.start, 0.0)


def position(anchor: str, x: float, y: float) -> tuple[str, str]:
    """overlay に渡す置き場所の式。

    main_w / overlay_w を使い、画素ではなく式で書く。書き出す大きさが
    変わっても、同じ割合の所に出る。
    """
    across, down = ANCHORS.get(anchor, ANCHORS["middle"])
    left = {
        "left": f"main_w*{x:g}",
        "center": f"main_w*{x:g}-overlay_w/2",
        "right": f"main_w*{x:g}-overlay_w",
    }[across]
    top = {
        "top": f"main_h*{y:g}",
        "middle": f"main_h*{y:g}-overlay_h/2",
        "bottom": f"main_h*{y:g}-overlay_h",
    }[down]
    return left, top


def input_args(overlay: Overlay, fps: int, seconds: float) -> list[str]:
    """画像を入力として渡す引数。

    1 枚きりの画像をそのまま渡すと 1 コマで終わる。続けて出すよう指定するが、
    それだけだと終わりの無い入力になり、ffmpeg が書き出しを終えられない
    （本編が終わっても待ち続ける）。-t で本編の長さに区切る。

    続けて出す指定は形式によって名前が違う。GIF は gif の読み取りが受け持ち、
    `-loop` を渡すと「Option loop not found」で止まる。`-ignore_loop 0` が
    GIF 側の言い方。ここを間違えると、書き出しがまるごと失敗する。
    """
    source = Path(overlay.source)
    if source.suffix.lower() == ".gif":
        repeat = ["-ignore_loop", "0"]
    else:
        repeat = ["-loop", "1", "-framerate", str(fps)]
    return [*repeat, "-t", f"{max(seconds, 0.1):g}", "-i", str(source.resolve())]


def steps(overlay: Overlay, index: int, at: int, base: str, out: str, canvas_width: int) -> list[str]:
    """1 枚ぶんのフィルタ。

    大きさは、書き出す幅に対する割合をここで画素に直す。scale の中では
    本編の大きさを参照できないので、分かっている書き出しの幅から計算する。

    高さは -2。-1 だと奇数になることがあり、mp4 に書き出せなくなる。

    透け具合を変えるには、先に透過を持てる形にしておく必要がある。
    format=rgba を挟まないと、透明度の指定が効かない。
    """
    left, top = position(overlay.anchor, overlay.x, overlay.y)
    pixels = max(2, round(canvas_width * overlay.width))
    return [
        f"[{at}:v]scale={pixels}:-2,format=rgba,"
        f"colorchannelmixer=aa={overlay.opacity:g}[o{index}]",
        f"{base}[o{index}]overlay=x={left}:y={top}:"
        f"enable='between(t,{overlay.start:g},{overlay.end:g})'{out}",
    ]
