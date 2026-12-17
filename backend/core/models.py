"""変換設定の型と入力チェック。"""

import math
from dataclasses import dataclass
from typing import Literal, get_args

from .errors import InvalidInputError

Engine = Literal["gifski", "ffmpeg"]
Fit = Literal["contain", "cover"]
Background = Literal["white", "black"]

MAX_SECONDS = 60
MIN_WIDTH, MAX_WIDTH = 16, 1920
MIN_FPS, MAX_FPS = 1, 50  # 多くのブラウザは50fpsより速いGIFを正しく再生しない

MAX_IMAGES = 200
MIN_IMAGE_SECONDS, MAX_IMAGE_SECONDS = 0.1, 60
MAX_IMAGES_TOTAL_SECONDS = 300


@dataclass(frozen=True)
class ConvertSettings:
    start: float
    end: float
    width: int = 480
    fps: float = 12
    loop: int = 0  # 再生回数。0は無限
    engine: Engine = "gifski"
    quality: int = 90  # gifskiだけで使う（1〜100）

    def __post_init__(self) -> None:
        if not all(map(math.isfinite, (self.start, self.end, self.fps))):
            raise InvalidInputError("開始・終了・fpsには数値を指定してください。")
        if self.start < 0 or self.end <= self.start:
            raise InvalidInputError("終了は開始より後の時刻にしてください。")
        if self.end - self.start > MAX_SECONDS:
            raise InvalidInputError(f"範囲が長すぎます。{MAX_SECONDS}秒以内にしてください。")
        if not MIN_FPS <= self.fps <= MAX_FPS:
            raise InvalidInputError(f"fpsは{MIN_FPS}〜{MAX_FPS}で指定してください。")
        _check_common(self)


@dataclass(frozen=True)
class ImageSettings:
    width: int = 480
    loop: int = 0
    engine: Engine = "gifski"
    quality: int = 90
    fit: Fit = "contain"  # 縦横比が違う画像に、余白を足す（contain）か、はみ出しを切る（cover）か
    background: Background = "white"  # 余白と、透明な部分の色

    def __post_init__(self) -> None:
        if self.fit not in get_args(Fit) or self.background not in get_args(Background):
            raise InvalidInputError("画像のそろえ方か背景色の指定が正しくありません。")
        _check_common(self)


def _check_common(settings: ConvertSettings | ImageSettings) -> None:
    if not MIN_WIDTH <= settings.width <= MAX_WIDTH:
        raise InvalidInputError(f"幅は{MIN_WIDTH}〜{MAX_WIDTH}pxで指定してください。")
    if not 0 <= settings.loop <= 65535:
        raise InvalidInputError("再生回数は0（無限）〜65535で指定してください。")
    if settings.engine not in get_args(Engine):
        raise InvalidInputError("変換方式は gifski か ffmpeg を指定してください。")
    if not 1 <= settings.quality <= 100:
        raise InvalidInputError("画質は1〜100で指定してください。")
