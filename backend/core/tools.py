"""外部ツール（ffmpeg / ffprobe / gifski / yt-dlp）の探索と実行。"""

import os
import queue
import shutil
import subprocess
import threading
from collections import deque
from collections.abc import Callable, Sequence
from pathlib import Path

from .errors import ToolFailedError, ToolNotFoundError

Progress = Callable[[float], None]  # 0.0〜1.0

TOOLS_DIR = Path(__file__).resolve().parents[2] / "tools"

INSTALL_HINTS = {
    "ffmpeg": "winget install Gyan.FFmpeg",
    "ffprobe": "winget install Gyan.FFmpeg",
    # wingetのgifskiはGUI版でコマンドから呼べないため、cargoを案内する
    "gifski": "cargo install gifski --locked",
    "yt-dlp": "winget install yt-dlp.yt-dlp",
}


def find_tool(name: str) -> Path:
    """tools/ を優先し、無ければPATHから探す。"""
    local = TOOLS_DIR / (f"{name}.exe" if os.name == "nt" else name)
    if local.is_file():
        return local
    found = shutil.which(name) or shutil.which(name, path=_current_path())
    if found:
        return Path(found)
    raise ToolNotFoundError(
        f"{name} が見つかりません。「{INSTALL_HINTS[name]}」で入れて起動し直すか、"
        f"実行ファイルを {TOOLS_DIR} に置いてください。"
    )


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


def missing_tools(names: Sequence[str] = tuple(INSTALL_HINTS)) -> dict[str, str]:
    """見つからないツールの {名前: 案内文}。起動時のチェックに使う。"""
    missing = {}
    for name in names:
        try:
            find_tool(name)
        except ToolNotFoundError as e:
            missing[name] = str(e)
    return missing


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
    with subprocess.Popen(
        command,
        cwd=cwd,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        encoding="utf-8",
        errors="replace",
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ) as process:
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
        raise ToolFailedError(
            f"{name} の処理に失敗しました（終了コード {process.returncode}）。"
            f"別の範囲や別のファイルで試してください。\n詳細:\n{detail}"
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
