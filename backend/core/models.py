"""変換設定の型と入力チェック。"""

import math
from dataclasses import dataclass
from typing import Literal, get_args

from .errors import InvalidInputError

Engine = Literal["gifski", "ffmpeg"]
Format = Literal["gif", "webp", "mp4"]
Direction = Literal["normal", "reverse", "boomerang"]
Fit = Literal["contain", "cover"]
Background = Literal["white", "black"]
TextPosition = Literal["top", "middle", "bottom"]
TextColor = Literal["white", "black", "yellow"]

MAX_SECONDS = 60
MIN_WIDTH, MAX_WIDTH = 16, 1920
MIN_FPS, MAX_FPS = 1, 50  # 多くのブラウザは50fpsより速いGIFを正しく再生しない
MIN_SPEED, MAX_SPEED = 0.5, 2
MIN_TARGET_MB, MAX_TARGET_MB = 0.1, 100
MAX_TEXT_LENGTH = 200
MAX_IMAGES = 200
MIN_IMAGE_SECONDS, MAX_IMAGE_SECONDS = 0.1, 60
MAX_IMAGES_TOTAL_SECONDS = 300


@dataclass(frozen=True)
class Crop:
    """切り抜く範囲。元の動画の幅と高さを1とした割合。"""

    x: float
    y: float
    width: float
    height: float

    def __post_init__(self) -> None:
        values = (self.x, self.y, self.width, self.height)
        slack = 1e-6  # 画面側の計算の丸め誤差
        if (
            not all(math.isfinite(v) and v >= -slack for v in values)
            or self.width < 0.01 or self.height < 0.01
            or self.x + self.width > 1 + slack or self.y + self.height > 1 + slack
        ):
            raise InvalidInputError("切り抜く範囲が動画からはみ出しているか、小さすぎます。")


@dataclass(frozen=True)
class TextOverlay:
    text: str
    position: TextPosition = "bottom"
    size: float = 8  # 文字の高さ。出力の幅に対する%
    color: TextColor = "white"

    def __post_init__(self) -> None:
        if len(self.text) > MAX_TEXT_LENGTH:
            raise InvalidInputError(f"文字は{MAX_TEXT_LENGTH}字以内にしてください。")
        if not 2 <= self.size <= 30:
            raise InvalidInputError("文字の大きさは2〜30で指定してください。")
        if self.position not in get_args(TextPosition) or self.color not in get_args(TextColor):
            raise InvalidInputError("文字の位置か色の指定が正しくありません。")


@dataclass(frozen=True, kw_only=True)
class OutputSettings:
    """動画からでも画像からでも使う設定。"""

    width: int = 480
    loop: int = 0  # 再生回数。0は無限（MP4では使わない）
    engine: Engine = "gifski"  # GIFだけで使う
    quality: int = 90  # 1〜100。ffmpegで作るGIFでは使わない
    format: Format = "gif"
    text: TextOverlay | None = None
    target_mb: float | None = None  # この容量に収まるよう、幅とfpsを自動で下げる

    def __post_init__(self) -> None:
        if not MIN_WIDTH <= self.width <= MAX_WIDTH:
            raise InvalidInputError(f"幅は{MIN_WIDTH}〜{MAX_WIDTH}pxで指定してください。")
        if not 0 <= self.loop <= 65535:
            raise InvalidInputError("再生回数は0（無限）〜65535で指定してください。")
        if self.engine not in get_args(Engine):
            raise InvalidInputError("変換方式は gifski か ffmpeg を指定してください。")
        if not 1 <= self.quality <= 100:
            raise InvalidInputError("画質は1〜100で指定してください。")
        if self.format not in get_args(Format):
            raise InvalidInputError("形式は gif・webp・mp4 のどれかを指定してください。")
        if self.target_mb is not None and not MIN_TARGET_MB <= self.target_mb <= MAX_TARGET_MB:
            raise InvalidInputError(f"容量の上限は{MIN_TARGET_MB}〜{MAX_TARGET_MB}MBで指定してください。")


@dataclass(frozen=True)
class ConvertSettings(OutputSettings):
    start: float
    end: float
    fps: float = 12
    speed: float = 1
    direction: Direction = "normal"
    crop: Crop | None = None

    def __post_init__(self) -> None:
        if not all(map(math.isfinite, (self.start, self.end, self.fps, self.speed))):
            raise InvalidInputError("開始・終了・fps・速さには数値を指定してください。")
        if self.start < 0 or self.end <= self.start:
            raise InvalidInputError("終了は開始より後の時刻にしてください。")
        if self.end - self.start > MAX_SECONDS:
            raise InvalidInputError(f"範囲が長すぎます。{MAX_SECONDS}秒以内にしてください。")
        if not MIN_FPS <= self.fps <= MAX_FPS:
            raise InvalidInputError(f"fpsは{MIN_FPS}〜{MAX_FPS}で指定してください。")
        if not MIN_SPEED <= self.speed <= MAX_SPEED:
            raise InvalidInputError(f"速さは{MIN_SPEED}〜{MAX_SPEED}倍で指定してください。")
        if self.direction not in get_args(Direction):
            raise InvalidInputError("再生の向きの指定が正しくありません。")
        super().__post_init__()


@dataclass(frozen=True)
class ImageSettings(OutputSettings):
    fit: Fit = "contain"  # 縦横比が違う画像に、余白を足す（contain）か、はみ出しを切る（cover）か
    background: Background = "white"  # 余白と、透明な部分の色

    def __post_init__(self) -> None:
        if self.fit not in get_args(Fit) or self.background not in get_args(Background):
            raise InvalidInputError("画像のそろえ方か背景色の指定が正しくありません。")
        super().__post_init__()
