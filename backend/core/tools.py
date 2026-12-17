"""外部ツール（ffmpeg / ffprobe / gifski / yt-dlp）の探索と実行。"""

import os
import queue
import re
import shutil
import subprocess
import threading
from collections import deque
from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

from .errors import GifmakerError, ToolFailedError, ToolNotFoundError

Progress = Callable[[float], None]  # 0.0〜1.0

DISK_FULL = "ディスクの空き容量が足りません。不要なファイルを消してから、もう一度試してください。"

TOOLS_DIR = Path(__file__).resolve().parents[2] / "tools"
_given_dirs: list[Path] = []  # 組み込み先のアプリが持っているツールの置き場所

INSTALL_HINTS = {
    "ffmpeg": "winget install Gyan.FFmpeg",
    "ffprobe": "winget install Gyan.FFmpeg",
    # wingetのgifskiはGUI版でコマンドから呼べないため、cargoを案内する
    "gifski": "cargo install gifski --locked",
    "yt-dlp": "winget install yt-dlp.yt-dlp",
    "npm": "winget install OpenJS.NodeJS.LTS",  # 画面のビルドだけで使う
}


@dataclass(frozen=True)
class ToolRole:
    purpose: str
    required: bool


ROLES = {
    "ffmpeg": ToolRole("動画の切り出し・縮小と、WebP・MP4の書き出し", required=True),
    "ffprobe": ToolRole("動画の長さと大きさの確認（ffmpegに付属）", required=True),
    "gifski": ToolRole("きれいで軽いGIFへの変換。無ければffmpegで変換します（入れるにはRustが必要）", required=False),
    "yt-dlp": ToolRole("URLからの動画の取り込み。ほかの機能は無くても使えます", required=False),
}


@dataclass(frozen=True)
class ToolStatus:
    name: str
    purpose: str
    required: bool
    command: str  # 入れるためのコマンド
    version: str | None = None
    path: str | None = None
    problem: str | None = None  # 見つからない・動かないときの説明


def find_tool(name: str) -> Path:
    """組み込み先のアプリが渡した場所、tools/、PATHの順に探す。"""
    for folder in (*_given_dirs, TOOLS_DIR):
        local = folder / (f"{name}.exe" if os.name == "nt" else name)
        if local.is_file():
            return local
    found = shutil.which(name) or shutil.which(name, path=_current_path())
    if found:
        return Path(found)
    raise ToolNotFoundError(
        f"{name} が見つかりません。PowerShellで「{INSTALL_HINTS[name]}」を実行して入れるか、"
        f"実行ファイルを {(*_given_dirs, TOOLS_DIR)[0]} に置いてください。"
    )


def use_tool_dirs(folders: Sequence[Path]) -> None:
    _given_dirs[:] = folders


def find_node() -> Path | None:
    """Node.js。あればyt-dlpに使わせるだけなので、無くても案内はしない。"""
    found = shutil.which("node") or shutil.which("node", path=_current_path())
    return Path(found) if found else None


def _current_path() -> str:
    """Windowsに今登録されているPATH。起動した後に入れたツールも見つけるため。"""
    if os.name != "nt":
        return ""
    import winreg

    folders = []
    for root, key in (
        (winreg.HKEY_CURRENT_USER, "Environment"),
        (winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
    ):
        try:
            with winreg.OpenKey(root, key) as handle:
                folders.append(winreg.ExpandEnvironmentStrings(winreg.QueryValueEx(handle, "Path")[0]))
        except OSError:
            continue
    return os.pathsep.join(folders)


def missing_tools(names: Sequence[str] = tuple(ROLES)) -> dict[str, str]:
    """見つからないツールの {名前: 案内文}。起動時のチェックに使う。"""
    missing = {}
    for name in names:
        try:
            find_tool(name)
        except ToolNotFoundError as e:
            missing[name] = str(e)
    return missing


def check_tools() -> list[ToolStatus]:
    """全ツールを実際に動かして、使えるかとバージョンを調べる。"""

    def check(name: str) -> ToolStatus:
        role = ROLES[name]
        path = version = problem = None
        try:
            path = str(find_tool(name))
            output = run_tool(name, ["-version" if name.startswith("ff") else "--version"])
            found = re.search(r"\d+(\.\d+)*", output.strip().splitlines()[0]) if output.strip() else None
            version = found[0] if found else "不明"
        except GifmakerError as e:
            problem = str(e)
        return ToolStatus(name, role.purpose, role.required, INSTALL_HINTS[name], version, path, problem)

    with ThreadPoolExecutor(len(ROLES)) as pool:
        return list(pool.map(check, ROLES))


def run_tool(
    name: str,
    args: Sequence[str | Path],
    *,
    cwd: Path | None = None,
    on_line: Callable[[str], None] | None = None,
    on_idle: Callable[[], None] | None = None,
) -> str:
    """ツールを実行し、標準出力と標準エラーをまとめた末尾200行を返す。

    on_line には出力を1行ずつ渡す（進捗の読み取り用）。on_idle は出力が無い間も
    定期的に呼ぶ。どちらかが例外を出すと、ツールを止めてからその例外を伝える
    （中止はこれで行う）。
    """
    command = [str(find_tool(name)), *map(str, args)]
    tail: deque[str] = deque(maxlen=200)
    try:
        process = subprocess.Popen(
            command,
            cwd=cwd,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            encoding="utf-8",
            errors="replace",
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except OSError as e:
        raise ToolFailedError(
            f"{name} を起動できません。ファイルが壊れているか、セキュリティソフトに止められています。"
            f"{command[0]} を入れ直してください。", str(e),
        ) from e
    with process:
        lines: queue.SimpleQueue[str | None] = queue.SimpleQueue()

        def read() -> None:
            for line in process.stdout:
                lines.put(line.rstrip())
            lines.put(None)

        reader = threading.Thread(target=read, daemon=True)
        reader.start()
        try:
            while True:
                try:
                    line = lines.get(timeout=0.3)
                except queue.Empty:
                    if on_idle:
                        on_idle()
                    continue
                if line is None:
                    break
                tail.append(line)
                if on_line:
                    on_line(line)
        except BaseException:
            _kill_tree(process)
            raise
        finally:
            reader.join(timeout=5)
    if process.returncode != 0:
        detail = "\n".join(line for line in list(tail)[-8:] if line)
        if re.search(r"No space left|not enough space|os error 112", detail):
            raise ToolFailedError(DISK_FULL, detail)
        raise ToolFailedError(
            f"{name} の処理に失敗しました（終了コード {process.returncode}）。"
            "別の範囲や別のファイルで試してください。", detail,
        )
    return "\n".join(tail)


def _kill_tree(process: subprocess.Popen) -> None:
    """子プロセスごと止める（yt-dlpは中でffmpegを動かすため）。"""
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/T", "/F", "/PID", str(process.pid)],
            stdin=subprocess.DEVNULL, capture_output=True, check=False,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
    process.kill()


def run_ffmpeg(
    args: Sequence, cwd: Path, total_frames: int, on_progress: Progress = lambda _: None
) -> None:
    """ffmpegを実行し、total_frames に対する割合で進捗を知らせる。"""

    def read_progress(line: str) -> None:
        key, _, value = line.partition("=")
        if key == "frame" and value.strip().isdigit():
            on_progress(min(int(value) / max(total_frames, 1), 1.0))

    run_tool(
        "ffmpeg",
        ["-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1", "-y", *args],
        cwd=cwd,
        on_line=read_progress,
    )
