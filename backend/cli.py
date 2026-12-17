"""コマンドから変換する: python -m backend.cli 入力.mp4 --start 1 --end 5 -o out.gif"""

import argparse
import sys
import time
from pathlib import Path

from .core.convert import convert_video
from .core.errors import GifmakerError
from .core.models import ConvertSettings


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")

    parser = argparse.ArgumentParser(prog="gifmaker", description="動画の指定範囲をGIFにします。")
    parser.add_argument("source", type=Path, help="動画ファイル")
    parser.add_argument("-o", "--output", type=Path, help="保存先（省略時は output/元の名前.gif）")
    parser.add_argument("--start", type=float, default=0, help="開始（秒）")
    parser.add_argument("--end", type=float, required=True, help="終了（秒）")
    parser.add_argument("--width", type=int, default=480, help="幅（px）")
    parser.add_argument("--fps", type=float, default=12)
    parser.add_argument("--loop", type=int, default=0, help="再生回数（0は無限）")
    parser.add_argument("--engine", choices=["gifski", "ffmpeg"], default="gifski",
                        help="gifski=高画質（既定）、ffmpeg=gifskiが無いときの代わり")
    parser.add_argument("--quality", type=int, default=90, help="gifskiの画質（1〜100）")
    args = parser.parse_args(argv)

    output = args.output or Path("output") / f"{args.source.stem}.gif"
    began = time.perf_counter()
    try:
        settings = ConvertSettings(args.start, args.end, args.width, args.fps,
                                   args.loop, args.engine, args.quality)
        saved = convert_video(args.source, output, settings)
    except GifmakerError as e:
        print(f"エラー: {e}", file=sys.stderr)
        return 1
    size_mb = saved.stat().st_size / 1_000_000
    print(f"保存しました: {saved}（{size_mb:.2f}MB、{time.perf_counter() - began:.1f}秒）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
