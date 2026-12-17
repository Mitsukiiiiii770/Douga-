"""外部ツール（ffmpeg・ffprobe）の探索と実行。

探すのはここだけにする。あちこちで探すと、片方だけ `--tools-dir` を見ないといった
食い違いが起きる。Douga の中で動くときは、Douga が持っている ffmpeg の場所が渡される。
"""

import shutil
import subprocess
from pathlib import Path

from backend.core.errors import EditorError, ToolMissing

# `--tools-dir` で渡された、PATH より先に見るフォルダ
_extra_dirs: list[Path] = []


def use_tool_dirs(dirs) -> None:
    """先に探すフォルダを決める。Douga から渡される。"""
    global _extra_dirs
    _extra_dirs = [Path(d) for d in (dirs or [])]


def find(name: str) -> Path | None:
    """実行ファイルを探す。無ければ None。"""
    for folder in _extra_dirs:
        for candidate in (folder / name, folder / f"{name}.exe"):
            if candidate.is_file():
                return candidate
    found = shutil.which(name)
    return Path(found) if found else None


def require(name: str) -> Path:
    found = find(name)
    if not found:
        raise ToolMissing(
            f"{name} が見つかりません。Douga の設定タブから入れるか、"
            f"{name} のあるフォルダを PATH に通してください。"
        )
    return found


def run(name: str, args: list[str], *, timeout: float | None = None) -> str:
    """ツールを動かして標準出力を返す。

    引数は必ずリストで渡す（shell=True は使わない）。利用者のフォルダ名に日本語が
    入るので、出力は UTF-8 と明示して読む。
    """
    done = subprocess.run(
        [str(require(name)), *args],
        capture_output=True,
        timeout=timeout,
    )
    out = done.stdout.decode("utf-8", "replace")
    err = done.stderr.decode("utf-8", "replace")
    if done.returncode != 0:
        raise EditorError(f"{name} の実行に失敗しました。", err[-2000:])
    return out
