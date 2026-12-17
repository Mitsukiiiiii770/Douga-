"""変換設定の型と入力チェック。"""

import math
from dataclasses import dataclass
from typing import Literal, get_args

from .errors import InvalidInputError

Engine = Literal["gifski", "ffmpeg"]

MAX_SECONDS = 60
MIN_WIDTH, MAX_WIDTH = 16, 1920
MIN_FPS, MAX_FPS = 1, 50  # 多くのブラウザは50fpsより速いGIFを正しく再生しない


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
        if not MIN_WIDTH <= self.width <= MAX_WIDTH:
            raise InvalidInputError(f"幅は{MIN_WIDTH}〜{MAX_WIDTH}pxで指定してください。")
        if not MIN_FPS <= self.fps <= MAX_FPS:
            raise InvalidInputError(f"fpsは{MIN_FPS}〜{MAX_FPS}で指定してください。")
        if not 0 <= self.loop <= 65535:
            raise InvalidInputError("再生回数は0（無限）〜65535で指定してください。")
        if self.engine not in get_args(Engine):
            raise InvalidInputError("変換方式は gifski か ffmpeg を指定してください。")
        if not 1 <= self.quality <= 100:
            raise InvalidInputError("画質は1〜100で指定してください。")
