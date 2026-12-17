"""動画の指定範囲を、GIF・WebP・MP4にして保存する。"""

import shutil
import tempfile
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path

from .clip import clip_duration, encode_clip, output_size
from .encode import check_output
from .errors import InvalidInputError
from .estimate import estimate_clip
from .models import ConvertSettings
from .probe import probe_video
from .target import encode_within_target
from .tools import Progress


def convert_video(
    source: Path,
    output: Path,
    settings: ConvertSettings,
    on_progress: Progress = lambda _: None,
    on_note: Callable[[str], None] = lambda _: None,
) -> Path:
    """source の指定範囲を変換して output に保存し、そのパスを返す。

    終了時刻が動画の長さを超えるときは動画の終わりまで、幅が元動画を超えるときは
    元の幅のままにする。失敗したときは、既にある output に触れない。
    目標容量のために設定を下げたときは、on_note に説明を渡す。
    """
    source, output = Path(source).resolve(), check_output(output, settings)
    if source == output:
        raise InvalidInputError("保存先には元のファイルと別の名前を指定してください。")

    info = probe_video(source)
    duration = clip_duration(info, settings)
    settings = replace(settings, width=output_size(info, settings)[0])
    with tempfile.TemporaryDirectory(prefix="gifmaker-") as tmp:
        path = encode_within_target(
            settings, Path(tmp),
            estimate=lambda s: estimate_clip(source, info, s),
            encode=lambda s, work, report: encode_clip(source, info, s, s.start, duration, work, report),
            on_progress=on_progress, on_note=on_note,
        )
        on_progress(1.0)  # 中止の最後の機会。保存した後に中止扱いにしない
        output.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(path, output)
    return output
