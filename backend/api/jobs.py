"""開いている素材と、変換ジョブの管理。

素材は「動画1本」か「画像の集まり」のどちらか一方だけを持ち、もう一方を開いたときと
終了時に消す。ジョブは1つずつ順に実行する。
"""

import errno
import re
import shutil
import tempfile
import threading
import time
import traceback
import uuid
from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from backend.core.convert import convert_video
from backend.core.errors import FetchError, GifmakerError, InvalidInputError
from backend.core.estimate import estimate_size
from backend.core.fetch import VideoPage, download_image, fetch_section, inspect_video
from backend.core.images import ImageItem, convert_images, estimate_images, prepare_image
from backend.core.models import ConvertSettings, ImageSettings
from backend.core.preview import make_preview
from backend.core.probe import VideoInfo, probe_video
from backend.core.tools import DISK_FULL, Progress

SESSION_PREFIX = "gifmaker-session-"
FORBIDDEN_IN_NAME = r'[<>:"/\\|?*\x00-\x1f]'  # Windowsのファイル名に使えない文字
RESERVED_NAMES = re.compile(r"(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])([ .].*)?", re.IGNORECASE)
MAX_NAME_LENGTH = 100
RENAME_WAIT_SECONDS = 3


class NotFoundError(GifmakerError):
    """指定された素材やジョブがもう無い。"""


class _Cancelled(Exception):
    pass


@dataclass
class Source:
    id: str
    name: str
    path: Path  # 作業フォルダの中とは限らない（ほかのアプリから渡された動画）
    info: VideoInfo
    folder: Path  # この素材専用の作業フォルダ。閉じるときに丸ごと消す
    preview: Path | None = None


@dataclass
class StoredImage:
    id: str
    name: str
    path: Path
    preview: Path
    width: int
    height: int


@dataclass
class Job:
    id: str = field(default_factory=lambda: uuid.uuid4().hex)
    status: Literal["queued", "running", "done", "error", "cancelled"] = "queued"
    progress: float = 0.0
    message: str | None = None
    note: str | None = None  # 目標容量のために下げた設定の説明
    update_may_help: bool = False  # yt-dlpの更新で直る可能性がある失敗
    output: Path | None = None
    source: Source | None = None  # URLから取り込んだ動画
    saves: bool = False  # 利用者のファイルを作る変換か（プレビューや取り込みではないか）
    cancel: threading.Event = field(default_factory=threading.Event)


class Workspace:
    def __init__(self, output_dir: Path, on_saved: Callable[[Path], None] = lambda _: None) -> None:
        self.output_dir = output_dir
        self._on_saved = on_saved
        self.source: Source | None = None
        self.images: dict[str, StoredImage] = {}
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
        folder = self._new_folder()
        suffix = Path(name).suffix.lower()
        return folder / f"source{suffix if re.fullmatch(r'[.][a-z0-9]{1,5}', suffix) else ''}"

    def _new_folder(self) -> Path:
        folder = self._root / uuid.uuid4().hex
        folder.mkdir()
        return folder

    def open_source(self, name: str, path: Path, opener: Job | None = None) -> Source:
        """置かれた動画を読み込み、前の素材と入れ替える。opener は取り込み中のジョブ自身。"""
        try:
            info = probe_video(path)
        except InvalidInputError as e:
            raise InvalidInputError(str(e).replace(path.name, name)) from e
        self._close_materials(opener)
        self.source = source = Source(path.parent.name, name, path, info, path.parent)
        return source

    def open_file(self, path: Path) -> Source:
        """このPCにある動画を、写しを作らずに開く。元のファイルには書き込まず、消しもしない。"""
        if any(job.saves and job.status in ("queued", "running") for job in self.jobs.values()):
            raise InvalidInputError("変換中なので開けません。終わるか中止してから、もう一度開いてください。")
        path = Path(path)
        if not path.is_absolute() or not path.is_file():
            raise InvalidInputError(f"動画が見つかりません。移動したか、削除されています。\n詳細: {path}")
        info = probe_video(path)
        folder = self._new_folder()
        self._close_materials()
        self.source = source = Source(folder.name, path.name, path, info, folder)
        return source

    def add_image(self, name: str, path: Path) -> StoredImage:
        """置かれた画像を読み込んで加える。動画を開いていたら閉じる。"""
        preview = path.parent / "preview.webp"
        try:
            width, height = prepare_image(path, preview)
        except InvalidInputError as e:
            raise InvalidInputError(str(e).replace(path.name, name)) from e
        if self.source:
            self._close_materials()
        image = StoredImage(path.parent.name, name, path, preview, width, height)
        self.images[image.id] = image
        return image

    def remove_image(self, image_id: str) -> None:
        self.discard(self.get_image(image_id).path.parent)
        del self.images[image_id]

    def get_image(self, image_id: str) -> StoredImage:
        try:
            return self.images[image_id]
        except KeyError:
            raise NotFoundError("この画像はもう閉じられています。もう一度読み込んでください。") from None

    def _close_materials(self, keep: Job | None = None) -> None:
        if self.source or self.images:
            self._cancel_all(keep)
        folders = [image.path.parent for image in self.images.values()]
        if self.source:
            folders.append(self.source.folder)
        self.source, self.images = None, {}
        for folder in folders:
            self.discard(folder)

    def discard(self, folder: Path) -> None:
        """素材の作業フォルダを消す。変換や再生で使用中なら、空くまで裏で待つ。"""
        if folder.parent != self._root:  # 利用者のフォルダを消す事故を、ここで必ず止める
            raise ValueError(f"作業フォルダではありません: {folder}")
        threading.Thread(target=_remove_folder, args=(folder, 60), daemon=True).start()

    def get_source(self, source_id: str) -> Source:
        source = self.source
        if source is None or source.id != source_id:
            raise NotFoundError("この動画はもう閉じられています。もう一度読み込んでください。")
        return source

    # --- URL ---

    def open_url(self, url: str) -> StoredImage | VideoPage:
        """画像の直リンクなら取り込み、それ以外は動画ページとして題名と長さを調べる。"""
        folder = self.new_source_path("").parent
        path = None
        try:
            path = download_image(url, folder)
            if path:
                return self.add_image(path.name, path)
        finally:
            if folder.name not in self.images:
                self.discard(folder)
        return inspect_video(url)

    def start_fetch(self, url: str, title: str, start: float, end: float) -> Job:
        def work(job: Job, on_progress: Progress) -> None:
            folder = self.new_source_path("").parent
            try:
                path = fetch_section(url, start, end, folder, on_progress)
                on_progress(1.0)  # 中止の最後の機会
                job.source = self.open_source(f"{title}{path.suffix}", path, opener=job)
            except BaseException:
                self.discard(folder)
                raise

        return self._start(work)

    # --- ジョブ ---

    def start_convert(self, source: Source, settings: ConvertSettings) -> Job:
        def work(job: Job, on_progress: Progress) -> None:
            output = self._output_path(source.name, settings.format)
            job.output = convert_video(
                source.path, output, settings, on_progress, lambda note: setattr(job, "note", note)
            )

        return self._start(work, saves=True)

    def start_convert_images(self, images: Sequence[tuple[str, float]], settings: ImageSettings) -> Job:
        items = self._image_items(images)
        name = self.get_image(images[0][0]).name if images else ""

        def work(job: Job, on_progress: Progress) -> None:
            job.output = convert_images(
                items, self._output_path(name, settings.format), settings, on_progress,
                lambda note: setattr(job, "note", note),
            )

        return self._start(work, saves=True)

    def _image_items(self, images: Sequence[tuple[str, float]]) -> list[ImageItem]:
        return [ImageItem(self.get_image(image_id).path, seconds) for image_id, seconds in images]

    def start_preview(self, source: Source) -> Job:
        def work(job: Job, on_progress: Progress) -> None:
            if source.preview is None:
                source.preview = make_preview(
                    source.path, source.info, source.folder / "preview.mp4", on_progress
                )
            job.output = source.preview

        return self._start(work)

    def get_job(self, job_id: str) -> Job:
        try:
            return self.jobs[job_id]
        except KeyError:
            raise NotFoundError("この変換はもうありません。もう一度変換してください。") from None

    def get_saved(self, job_id: str) -> Job:
        """利用者のファイルを作り終えたジョブ。"""
        job = self.get_job(job_id)
        if not job.saves or job.status != "done" or job.output is None or not job.output.is_file():
            raise NotFoundError("できたファイルが見つかりません。移動したか、削除されています。もう一度変換してください。")
        return job

    def rename_output(self, job_id: str, name: str) -> Job:
        """できたファイルの名前を変える。拡張子は変えず、ほかのファイルは上書きしない。"""
        job = self.get_saved(job_id)
        path = job.output
        target = path.with_name(_check_name(name, path.suffix) + path.suffix)
        if target.name == path.name:
            return job
        # 大文字と小文字だけの違いは同じファイルを指すので、「すでにある」とは数えない
        if target.exists() and not target.samefile(path):
            raise InvalidInputError(f"「{target.name}」はすでにあります。別の名前にしてください。")
        deadline = time.monotonic() + RENAME_WAIT_SECONDS
        while True:
            try:
                job.output = path.rename(target)
                return job
            except FileExistsError:
                raise InvalidInputError(f"「{target.name}」はすでにあります。別の名前にしてください。") from None
            except PermissionError as e:  # 画面に出すために読んでいる間は変えられないので、少し待つ
                if time.monotonic() > deadline:
                    raise InvalidInputError(
                        "ファイルが使用中のため、名前を変えられませんでした。"
                        f"ほかのアプリで開いていたら閉じて、もう一度試してください。\n詳細: {e}"
                    ) from e
                time.sleep(0.1)

    def _start(self, work: Callable[[Job, Progress], None], *, saves: bool = False) -> Job:
        job = Job(saves=saves)
        self.jobs[job.id] = job

        def on_progress(value: float) -> None:
            if job.cancel.is_set():
                raise _Cancelled
            job.progress = value

        def run() -> None:
            try:
                on_progress(0)
                job.status = "running"
                work(job, on_progress)
                job.status = "done"
                if saves:
                    self._on_saved(job.output)
            except Exception as e:
                # 中止した後は素材が消えて別の失敗になることもあるので、すべて中止とみなす
                if not job.cancel.is_set():
                    job.message = explain(e)
                    job.update_may_help = isinstance(e, FetchError)
                job.status = "cancelled" if job.cancel.is_set() else "error"

        self._worker.submit(run)
        return job

    def _cancel_all(self, keep: Job | None = None) -> None:
        for job in self.jobs.values():
            if job is not keep:
                job.cancel.set()

    def _output_path(self, source_name: str, suffix: str) -> Path:
        """既にあるファイルを上書きしない保存先。"""
        stem = re.sub(FORBIDDEN_IN_NAME, "_", Path(source_name).stem).strip(" .")[:MAX_NAME_LENGTH]
        stem = stem or "gifmaker"
        path, number = self.output_dir / f"{stem}.{suffix}", 2
        while path.exists():
            path, number = self.output_dir / f"{stem}-{number}.{suffix}", number + 1
        return path

    # --- 見積もり ---

    def estimate(self, source: Source, settings: ConvertSettings) -> int | None:
        return self._estimate(lambda: estimate_size(source.path, settings))

    def estimate_images(
        self, images: Sequence[tuple[str, float]], settings: ImageSettings
    ) -> int | None:
        items = self._image_items(images)
        return self._estimate(lambda: estimate_images(items, settings))

    def _estimate(self, calculate: Callable[[], int]) -> int | None:
        """容量を見積もる。待っている間に新しい依頼が来たら、計算せずNoneを返す。"""
        self._latest_estimate += 1
        ticket = self._latest_estimate
        with self._estimate_lock:
            if ticket != self._latest_estimate:
                return None
            return calculate()


def _check_name(name: str, suffix: str) -> str:
    """利用者が付けた名前から、拡張子を除いた部分を返す。使えない名前は、直さずに理由を伝える。"""
    name = name.strip()
    if name.lower().endswith(suffix):
        name = name[: -len(suffix)]
    name = name.strip().rstrip(" .")  # 末尾の点と空白は、Windowsが黙って落とす
    if not name:
        raise InvalidInputError("名前を入力してください。")
    if re.search(FORBIDDEN_IN_NAME, name):
        raise InvalidInputError('名前に \\ / : * ? " < > | は使えません。別の文字にしてください。')
    if RESERVED_NAMES.fullmatch(name):
        raise InvalidInputError(f"「{name}」はWindowsが使う名前なので付けられません。別の名前にしてください。")
    if len(name) > MAX_NAME_LENGTH:
        raise InvalidInputError(f"名前が長すぎます。{MAX_NAME_LENGTH}文字以内にしてください。")
    return name


def explain(error: Exception) -> str:
    """利用者に見せる文。「何が起きたか」と「次にどうするか」を書く。"""
    if isinstance(error, GifmakerError):
        return str(error)
    if isinstance(error, OSError) and (error.errno == errno.ENOSPC or getattr(error, "winerror", 0) == 112):
        return DISK_FULL
    traceback.print_exception(error)
    if isinstance(error, OSError):
        return (
            "ファイルの読み書きに失敗しました。ほかのアプリでファイルを開いていないか確認して、"
            f"もう一度試してください。\n詳細: {error}"
        )
    return (
        "予期しないエラーで止まりました。もう一度試し、続くときはgifmakerを開き直してください。"
        f"\n詳細: {type(error).__name__}: {error}"
    )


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
