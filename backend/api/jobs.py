"""開いている素材と、変換ジョブの管理。

素材は1つだけ持ち、別の素材を開いたときと終了時に消す。ジョブは1つずつ順に実行する。
"""

import re
import shutil
import tempfile
import threading
import time
import traceback
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from backend.core.convert import convert_video
from backend.core.errors import GifmakerError, InvalidInputError
from backend.core.estimate import estimate_size
from backend.core.models import ConvertSettings
from backend.core.preview import make_preview
from backend.core.probe import VideoInfo, probe_video
from backend.core.tools import Progress

SESSION_PREFIX = "gifmaker-session-"


class NotFoundError(GifmakerError):
    """指定された素材やジョブがもう無い。"""


class _Cancelled(Exception):
    pass


@dataclass
class Source:
    id: str
    name: str
    path: Path
    info: VideoInfo
    preview: Path | None = None


@dataclass
class Job:
    source_id: str
    id: str = field(default_factory=lambda: uuid.uuid4().hex)
    status: Literal["queued", "running", "done", "error", "cancelled"] = "queued"
    progress: float = 0.0
    message: str | None = None
    output: Path | None = None
    cancel: threading.Event = field(default_factory=threading.Event)


class Workspace:
    def __init__(self, output_dir: Path) -> None:
        self.output_dir = output_dir
        self.source: Source | None = None
        self.jobs: dict[str, Job] = {}
        self._worker = ThreadPoolExecutor(1, thread_name_prefix="gifmaker-job")
        self._estimate_lock = threading.Lock()
        self._latest_estimate = 0
        _remove_abandoned_sessions()
        self._root = Path(tempfile.mkdtemp(prefix=SESSION_PREFIX))
        self._in_use = (self._root / "in-use").open("w")

    def close(self) -> None:
        self._cancel_all()
        self._worker.shutdown(cancel_futures=True)
        self._in_use.close()
        _remove_folder(self._root, seconds=3)

    # --- 素材 ---

    def new_source_path(self, name: str) -> Path:
        """アップロードされた素材の置き場所。元の名前は使わず、拡張子だけ引き継ぐ。"""
        folder = self._root / uuid.uuid4().hex
        folder.mkdir()
        suffix = Path(name).suffix.lower()
        return folder / f"source{suffix if re.fullmatch(r'[.][a-z0-9]{1,5}', suffix) else ''}"

    def open_source(self, name: str, path: Path) -> Source:
        """置かれた素材を読み込み、前の素材と入れ替える。"""
        try:
            info = probe_video(path)
        except InvalidInputError as e:
            raise InvalidInputError(str(e).replace(path.name, name)) from e
        old, self.source = self.source, Source(path.parent.name, name, path, info)
        if old:
            self._cancel_all()
            self.discard(old.path)
        return self.source

    def discard(self, source_path: Path) -> None:
        """素材のフォルダを消す。変換や再生で使用中なら、空くまで裏で待つ。"""
        threading.Thread(
            target=_remove_folder, args=(source_path.parent, 60), daemon=True
        ).start()

    def get_source(self, source_id: str) -> Source:
        source = self.source
        if source is None or source.id != source_id:
            raise NotFoundError("この動画はもう閉じられています。もう一度読み込んでください。")
        return source

    # --- ジョブ ---

    def start_convert(self, source: Source, settings: ConvertSettings) -> Job:
        def work(on_progress: Progress) -> Path:
            return convert_video(source.path, self._output_path(source.name), settings, on_progress)

        return self._start(source, work)

    def start_preview(self, source: Source) -> Job:
        def work(on_progress: Progress) -> Path:
            if source.preview is None:
                source.preview = make_preview(
                    source.path, source.info, source.path.parent / "preview.mp4", on_progress
                )
            return source.preview

        return self._start(source, work)

    def get_job(self, job_id: str) -> Job:
        try:
            return self.jobs[job_id]
        except KeyError:
            raise NotFoundError("この変換はもうありません。もう一度変換してください。") from None

    def _start(self, source: Source, work: Callable[[Progress], Path]) -> Job:
        job = Job(source.id)
        self.jobs[job.id] = job

        def on_progress(value: float) -> None:
            if job.cancel.is_set():
                raise _Cancelled
            job.progress = value

        def run() -> None:
            try:
                on_progress(0)
                job.status = "running"
                job.output = work(on_progress)
                job.status = "done"
            except Exception as e:
                # 中止した後は素材が消えて別の失敗になることもあるので、すべて中止とみなす
                if not job.cancel.is_set():
                    job.message = _explain(e)
                job.status = "cancelled" if job.cancel.is_set() else "error"

        self._worker.submit(run)
        return job

    def _cancel_all(self) -> None:
        for job in self.jobs.values():
            job.cancel.set()

    def _output_path(self, source_name: str) -> Path:
        """既にあるファイルを上書きしない保存先。"""
        stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", Path(source_name).stem).strip(" .")[:100]
        stem = stem or "gifmaker"
        path, number = self.output_dir / f"{stem}.gif", 2
        while path.exists():
            path, number = self.output_dir / f"{stem}-{number}.gif", number + 1
        return path

    # --- 見積もり ---

    def estimate(self, source: Source, settings: ConvertSettings) -> int | None:
        """容量を見積もる。待っている間に新しい依頼が来たら、計算せずNoneを返す。"""
        self._latest_estimate += 1
        ticket = self._latest_estimate
        with self._estimate_lock:
            if ticket != self._latest_estimate:
                return None
            return estimate_size(source.path, settings)


def _explain(error: Exception) -> str:
    if isinstance(error, GifmakerError):
        return str(error)
    if isinstance(error, OSError):
        return f"ファイルの読み書きに失敗しました。空き容量を確認してください。\n詳細: {error}"
    traceback.print_exception(error)
    return "予期しないエラーで止まりました。サーバーの画面に詳細が出ています。"


def _remove_folder(folder: Path, seconds: float) -> None:
    """Windowsでは使用中のファイルを消せないので、空くまで繰り返す。"""
    deadline = time.monotonic() + seconds
    while True:
        shutil.rmtree(folder, ignore_errors=True)
        if not folder.exists() or time.monotonic() > deadline:
            return
        time.sleep(0.3)


def _remove_abandoned_sessions() -> None:
    """強制終了などで残った前回の作業フォルダを消す。動作中のものは残す。"""
    for folder in Path(tempfile.gettempdir()).glob(f"{SESSION_PREFIX}*"):
        try:
            (folder / "in-use").unlink(missing_ok=True)  # 動作中はWindowsが削除を拒む
        except OSError:
            continue
        shutil.rmtree(folder, ignore_errors=True)
