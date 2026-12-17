"""URLからの取り込み。動画は必要な区間だけをyt-dlpで、画像は直リンクから取る。"""

import json
import math
import re
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import unquote, urlsplit

from .errors import FetchError, GifmakerError, InvalidInputError, ToolFailedError
from .probe import probe_video
from .tools import DISK_FULL, Progress, find_node, find_tool, run_tool

MAX_FETCH_SECONDS = 120  # 取り込んだ後に範囲を微調整できるよう、GIFの上限より長くする
MAX_IMAGE_BYTES = 50_000_000
TIMEOUT_SECONDS = 20

RETRY_HINT = (
    "URLが正しいか、非公開や会員限定でないかを確認してください。"
    "見られるはずの動画なら、「更新して再試行」で直ることがあります。"
)


@dataclass(frozen=True)
class VideoPage:
    title: str
    duration: float | None  # 分からないこともある


def check_url(url: str) -> str:
    url = url.strip()
    try:
        parts = urlsplit(url)
        valid = parts.scheme in ("http", "https") and bool(parts.hostname)
    except ValueError:
        valid = False
    if not valid or re.search(r"[\s\x00-\x1f]", url):
        raise InvalidInputError("http:// か https:// で始まるURLを入力してください。")
    return url


def download_image(url: str, folder: Path) -> Path | None:
    """URLが画像の直リンクなら保存してパスを返す。画像でなければNone。"""
    request = urllib.request.Request(check_url(url), headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            if not response.headers.get_content_type().startswith("image/"):
                return None
            data = response.read(MAX_IMAGE_BYTES + 1)
            name = Path(unquote(urlsplit(response.url).path)).name
    except (OSError, ValueError, urllib.error.URLError):
        return None  # 動画ページならyt-dlpで開けることもあるので、ここでは失敗にしない
    if len(data) > MAX_IMAGE_BYTES:
        raise InvalidInputError("画像が大きすぎます。50MB以内の画像を指定してください。")
    path = folder / (re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name)[-100:] or "image")
    path.write_bytes(data)
    return path


def inspect_video(url: str) -> VideoPage:
    """動画をダウンロードせずに、題名と長さを調べる。"""
    output = _yt_dlp(["--dump-single-json", "--no-warnings"], check_url(url))
    try:
        data = json.loads(next(line for line in output.splitlines() if line.startswith("{")))
        if "entries" in data:  # 動画が複数あるページは最初の1本
            data = data["entries"][0]
        title = data.get("title") or "動画"
    except (StopIteration, ValueError, LookupError, TypeError, AttributeError) as e:
        raise FetchError(f"このページから動画を見つけられませんでした。{RETRY_HINT}") from e
    if data.get("is_live"):
        raise InvalidInputError("配信中のライブは取り込めません。終了後の録画を指定してください。")
    return VideoPage(title, data.get("duration") or _remote_duration(data.get("url")))


def fetch_section(
    url: str, start: float, end: float, folder: Path, on_progress: Progress = lambda _: None
) -> Path:
    """動画の start〜end 秒だけを folder に保存し、そのパスを返す。"""
    url = check_url(url)
    if not (math.isfinite(start) and math.isfinite(end) and 0 <= start < end):
        raise InvalidInputError("終了は開始より後の時刻にしてください。")
    if end - start > MAX_FETCH_SECONDS:
        raise InvalidInputError(f"一度に取り込めるのは{MAX_FETCH_SECONDS}秒までです。")

    latest = 0.0

    def read_progress(line: str) -> None:
        nonlocal latest
        if done := re.search(r"time=(\d+):(\d+):([\d.]+)", line):
            seconds = int(done[1]) * 3600 + int(done[2]) * 60 + float(done[3])
            latest = min(seconds / (end - start), 1.0)
        on_progress(latest)

    _yt_dlp(
        ["--format", "bv*/b", "--format-sort", "res:1080,vcodec:h264",
         "--download-sections", f"*{start:.2f}-{end:.2f}",
         "--force-keyframes-at-cuts",  # 指定した時刻ちょうどで切る
         "--ffmpeg-location", find_tool("ffmpeg").parent,
         "--no-mtime", "--output", "source.%(ext)s"],
        url, cwd=folder, on_line=read_progress, on_idle=lambda: on_progress(latest),
    )
    # 何も取れなくても成功扱いになることがあるので、中身を確かめる
    for path in folder.glob("source.*"):
        try:
            if probe_video(path).duration > 0:
                return path
        except GifmakerError:
            continue
    raise FetchError(f"指定した区間を取り込めませんでした。区間が動画の長さの中か確認してください。{RETRY_HINT}")


def update_yt_dlp() -> str:
    """yt-dlpを最新版にして、結果のバージョンを返す。"""
    try:
        run_tool("yt-dlp", ["--ignore-config", "--encoding", "utf-8", "--update"])
    except ToolFailedError as e:
        raise GifmakerError(
            "yt-dlpを更新できませんでした。ネット接続を確認するか、"
            "「winget upgrade yt-dlp.yt-dlp」を実行してください。"
        ) from e
    return run_tool("yt-dlp", ["--version"]).strip().splitlines()[-1]


def _yt_dlp(args: list, url: str, **options) -> str:
    common = [
        "--ignore-config", "--encoding", "utf-8", "--no-playlist", "--playlist-items", "1",
        "--socket-timeout", TIMEOUT_SECONDS, "--retries", "3", "--newline",
    ]
    if node := find_node():  # 動画の場所を調べるのにJavaScriptが要るサイトがある
        common += ["--js-runtimes", f"node:{node}"]
    try:
        return run_tool("yt-dlp", [*common, *args, "--", url], **options)
    except ToolFailedError as e:
        if str(e).startswith(DISK_FULL):
            raise
        reasons = re.findall(r"ERROR: (.+)", str(e))
        detail = f"\n詳細: {reasons[-1]}" if reasons else ""
        raise FetchError(f"このURLからは取り込めませんでした。{RETRY_HINT}{detail}") from e


def _remote_duration(media_url: str | None) -> float | None:
    """動画ファイルの直リンクなど、ページに長さの情報が無いときに本体から調べる。"""
    if not media_url:
        return None
    try:
        output = run_tool(
            "ffprobe",
            ["-v", "quiet", "-protocol_whitelist", "http,https,tcp,tls,crypto",
             "-rw_timeout", TIMEOUT_SECONDS * 1_000_000,
             "-show_entries", "format=duration", "-of", "csv=p=0", "-i", check_url(media_url)],
        )
        return float(output.split()[-1])
    except (GifmakerError, ValueError, IndexError):
        return None
