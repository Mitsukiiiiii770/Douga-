"""書き出しの進み具合と、作業用の場所。

書き出しは 1 つずつ走らせる。並べて走らせると ffmpeg が CPU を取り合って、
どちらも遅くなるうえ、どこまで進んだのかも分からなくなる。
"""

import threading
import uuid
from dataclasses import dataclass, field
from pathlib import Path

from backend.core.errors import EditorError


def explain(error: BaseException) -> str:
    """利用者に見せる文にする。思わぬ失敗の中身はそのまま出さない。"""
    if isinstance(error, EditorError):
        return str(error)
    return f"思わぬ失敗が起きました: {type(error).__name__}"


@dataclass
class Job:
    id: str
    percent: float = 0.0
    state: str = "running"  # running / done / failed / canceled
    message: str = ""
    output: Path | None = None

    def as_dict(self) -> dict:
        return {
            "id": self.id,
            "percent": round(self.percent, 1),
            "state": self.state,
            "message": self.message,
            "output": str(self.output) if self.output else None,
        }


class Canceled(Exception):
    """中止を進捗の通知の中で知らせる。"""


@dataclass
class Workspace:
    """開いている元の動画と、保存先。"""

    output_dir: Path
    sources: dict[str, Path] = field(default_factory=dict)
    # 調べた結果の控え。state は何度も呼ばれるので、毎回 ffprobe を動かさない
    details: dict[str, dict] = field(default_factory=dict)
    job: Job | None = None
    _cancel: bool = False
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def open_file(self, path: Path) -> "Source":
        """元の動画を受け取る。写しは作らず、元のファイルには触れない。"""
        path = Path(path)
        if not path.is_file():
            raise EditorError(f"動画が見つかりません: {path}")
        for known, kept in self.sources.items():
            if kept == path:
                return Source(known, path)
        token = uuid.uuid4().hex[:12]
        self.sources[token] = path
        return Source(token, path)

    def source_path(self, token: str) -> Path:
        path = self.sources.get(token)
        if not path:
            raise EditorError("その動画は開かれていません。もう一度開いてください。")
        return path

    def start(self) -> Job:
        with self._lock:
            if self.job and self.job.state == "running":
                raise EditorError("いま書き出しています。終わるまで待ってください。")
            self._cancel = False
            self.job = Job(id=uuid.uuid4().hex[:12])
            return self.job

    def cancel(self) -> bool:
        with self._lock:
            if not self.job or self.job.state != "running":
                return False
            self._cancel = True
            return True

    def tick(self, percent: float) -> None:
        """書き出しの途中で呼ぶ。中止はここで効かせる。"""
        if self._cancel:
            raise Canceled()
        if self.job:
            self.job.percent = percent


@dataclass(frozen=True)
class Source:
    id: str
    path: Path

    def as_dict(self) -> dict:
        return {"id": self.id, "name": self.path.name, "path": str(self.path)}
