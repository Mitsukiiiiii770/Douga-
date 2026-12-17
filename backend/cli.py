"""コマンドから変換する: python -m backend.cli 入力.mp4 --start 1 --end 5 -o out.gif"""

import argparse
import sys
import time
from pathlib import Path
from typing import get_args

from .core.convert import convert_video
from .core.errors import GifmakerError
from .core.models import ConvertSettings, Direction, Engine, TextOverlay


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")

    parser = argparse.ArgumentParser(prog="gifmaker", description="動画の指定範囲をGIFにします。")
    parser.add_argument("source", type=Path, help="動画ファイル")
    parser.add_argument("-o", "--output", type=Path,
                        help="保存先。拡張子で形式が決まる: .gif .webp .mp4（省略時は output/元の名前.gif）")
    parser.add_argument("--start", type=float, default=0, help="開始（秒）")
    parser.add_argument("--end", type=float, required=True, help="終了（秒）")
    parser.add_argument("--width", type=int, default=480, help="幅（px）")
    parser.add_argument("--fps", type=float, default=12)
    parser.add_argument("--speed", type=float, default=1, help="速さ（0.5〜2倍）")
    parser.add_argument("--direction", choices=get_args(Direction), default="normal",
                        help="normal=そのまま、reverse=逆再生、boomerang=往復")
    parser.add_argument("--text", help="画面の下に重ねる文字")
    parser.add_argument("--target-mb", type=float, help="この容量に収まるよう、幅とfpsを自動で下げる")
    parser.add_argument("--loop", type=int, default=0, help="再生回数（0は無限）")
    parser.add_argument("--engine", choices=get_args(Engine), default="gifski",
                        help="gifski=高画質（既定）、ffmpeg=gifskiが無いときの代わり")
    parser.add_argument("--quality", type=int, default=90, help="画質（1〜100）")
    args = parser.parse_args(argv)

    output = args.output or Path("output") / f"{args.source.stem}.gif"
    began = time.perf_counter()
    try:
        settings = ConvertSettings(
            args.start, args.end, fps=args.fps, speed=args.speed, direction=args.direction,
            width=args.width, loop=args.loop, engine=args.engine, quality=args.quality,
            format=output.suffix.lower().lstrip("."), target_mb=args.target_mb,
            text=TextOverlay(args.text) if args.text else None,
        )
        saved = convert_video(args.source, output, settings, on_note=print)
    except GifmakerError as e:
        print(f"エラー: {e}", file=sys.stderr)
        return 1
    size_mb = saved.stat().st_size / 1_000_000
    print(f"保存しました: {saved}（{size_mb:.2f}MB、{time.perf_counter() - began:.1f}秒）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
