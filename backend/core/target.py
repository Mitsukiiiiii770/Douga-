"""目標容量モード。収まるまで幅とfpsを下げて作り直す。"""

import shutil
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path

from .errors import InvalidInputError
from .models import ConvertSettings, ImageSettings
from .tools import Progress

MIN_FIT_WIDTH = 120
MIN_FIT_FPS = 6
MARGIN = 0.95  # 見積もりの誤差を見込み、目標より少し小さくねらう
MAX_TRIES = 8


def encode_within_target[S: (ConvertSettings, ImageSettings)](
    settings: S,
    work: Path,
    estimate: Callable[[S], int],
    encode: Callable[[S, Path, Progress], Path],
    on_progress: Progress,
    on_note: Callable[[str], None],
) -> Path:
    """目標があれば、それに収まる設定を探して変換する。

    settings.width は、実際に出力される幅にして渡す。
    """
    if settings.target_mb is None:
        return encode(settings, work, on_progress)
    target = settings.target_mb * 1_000_000

    # まず見積もりだけで当たりをつけ、作り直す回数を減らす
    current = settings
    for _ in range(MAX_TRIES):
        on_progress(0)
        size = estimate(current)
        if size <= target:
            break
        current = _shrink(current, size, target)

    for attempt in range(MAX_TRIES):
        folder = work / f"try{attempt}"
        folder.mkdir()
        begin = 1 - 0.5**attempt  # 何回で終わるか分からないので、残りを半分ずつ使う
        path = encode(current, folder, lambda p, b=begin: on_progress(b + p * (1 - b) / 2))
        size = path.stat().st_size
        if size <= target:
            if current != settings:
                on_note(_describe(settings, current))
            return path
        shutil.rmtree(folder, ignore_errors=True)
        current = _shrink(current, size, target)
    raise _too_big(settings)


def _shrink[S: (ConvertSettings, ImageSettings)](settings: S, size: int, target: float) -> S:
    """容量の超え方に応じて小さくする。容量はおよそ、幅の2乗とfpsに比例する。"""
    ratio = min(target * MARGIN / size, 0.95)
    narrow = settings.width > MIN_FIT_WIDTH
    if isinstance(settings, ConvertSettings) and settings.fps > MIN_FIT_FPS:
        fps = max(MIN_FIT_FPS, int(settings.fps * ratio ** (0.25 if narrow else 1)))
        left = ratio / (fps / settings.fps)
        smaller = replace(settings, fps=fps)
    else:
        left, smaller = ratio, settings
    if narrow and left < 1:
        smaller = replace(smaller, width=max(MIN_FIT_WIDTH, int(settings.width * left**0.5)))
    if smaller == settings:
        raise _too_big(settings)
    return smaller


def _describe(before: ConvertSettings | ImageSettings, after: ConvertSettings | ImageSettings) -> str:
    changes = []
    if before.width != after.width:
        changes.append(f"幅を{before.width}→{after.width}px")
    if isinstance(before, ConvertSettings) and before.fps != after.fps:
        changes.append(f"なめらかさを{before.fps:g}→{after.fps:g}fps")
    return f"{before.target_mb:g}MB以内に収めるため、{'、'.join(changes)}に下げました。"


def _too_big(settings: ConvertSettings | ImageSettings) -> InvalidInputError:
    video = isinstance(settings, ConvertSettings)
    hint = "" if settings.format == "mp4" else "形式をMP4にするか、"
    return InvalidInputError(
        f"{'幅とfps' if video else '幅'}を下げても{settings.target_mb:g}MBに収まりません。"
        f"{hint}{'範囲を短くする' if video else '画像を減らす'}か、容量の上限を上げてください。"
    )
