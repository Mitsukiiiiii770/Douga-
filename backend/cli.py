"""画面を使わずに書き出す。

    uv run python -m backend.cli 組み立て.json -o 出来上がり.mp4

組み立ての形は API と同じ。CLI と API で別々に書くと、片方だけ直されてずれる。
"""

import argparse
import json
import sys
from pathlib import Path

from backend.core.errors import EditorError
from backend.core.models import timeline_from
from backend.core.render import render


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="editor")
    parser.add_argument("timeline", type=Path, help="組み立てを書いた JSON")
    parser.add_argument("-o", "--output", type=Path, required=True, help="書き出し先の mp4")
    args = parser.parse_args(argv)

    try:
        data = json.loads(args.timeline.read_text(encoding="utf-8"))
        timeline = timeline_from(data)
        render(timeline, args.output, on_progress=_show)
    except (OSError, ValueError) as e:
        print(f"組み立てを読めませんでした: {e}", file=sys.stderr)
        return 1
    except EditorError as e:
        print(str(e), file=sys.stderr)
        return 1
    print(f"\nできました: {args.output}")
    return 0


def _show(percent: float) -> None:
    print(f"\r書き出しています… {percent:5.1f}%", end="", flush=True)


if __name__ == "__main__":
    sys.exit(main())
