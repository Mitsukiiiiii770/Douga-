"""画面からの呼び出し。

中身は backend/core にあり、ここは受け渡しだけ。CLI からも同じ関数を呼ぶので、
変換の決まりごとをここに書かない。
"""

import base64
import binascii
import threading
import uuid
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse

from backend.core.cut import MAX_SECONDS, cut
from backend.core.errors import EditorError
from backend.core.models import timeline_from
from backend.core.probe import audio_info, probe
from backend.core.render import render
from backend.core import voice
from backend.api.jobs import Canceled, Workspace, explain

router = APIRouter(prefix="/api")


def space(request: Request) -> Workspace:
    return request.app.state.workspace


@router.get("/state")
def state(request: Request) -> dict:
    work = space(request)
    return {
        "outputDir": str(work.output_dir),
        # 長さや大きさも返す。画面はここから拾うので、名前だけ返すと
        # 長さが分からないまま組み立てが始まり、全部が NaN になる
        "sources": [_describe(work, token) for token in work.sources],
        "job": work.job.as_dict() if work.job else None,
    }


@router.post("/open")
def open_source(request: Request, body: dict) -> dict:
    work = space(request)
    try:
        source = work.open_file(Path(body.get("path", "")))
        return _describe(work, source.id)
    except EditorError as e:
        raise HTTPException(400, str(e)) from e


def _describe(work: Workspace, token: str) -> dict:
    """開いた動画の中身。一度調べたら控えておく。"""
    if token in work.details:
        return work.details[token]
    path = work.source_path(token)
    info = probe(path)
    work.details[token] = {
        "id": token,
        "name": path.name,
        "path": str(path),
        "duration": info.duration,
        "width": info.width,
        "height": info.height,
        "fps": info.fps,
        "hasAudio": info.has_audio,
    }
    return work.details[token]


@router.get("/source/{token}")
def source_file(request: Request, token: str) -> FileResponse:
    """画面のプレビュー用に、開いた動画をそのまま返す。"""
    try:
        return FileResponse(space(request).source_path(token))
    except EditorError as e:
        raise HTTPException(404, str(e)) from e


@router.post("/render")
def start_render(request: Request, body: dict) -> dict:
    work = space(request)
    app = request.app
    try:
        timeline = timeline_from(_with_paths(work, body))
        job = work.start()
    except EditorError as e:
        raise HTTPException(400, str(e)) from e

    name = str(body.get("name") or "編集した動画")
    output = _free_name(work.output_dir, name)

    def work_thread() -> None:
        try:
            render(timeline, output, on_progress=work.tick)
            job.state, job.percent, job.output = "done", 100.0, output
            app.state.on_saved(output)
        except Canceled:
            job.state, job.message = "canceled", "中止しました。"
            output.unlink(missing_ok=True)
        except BaseException as e:  # noqa: BLE001 画面に理由を返すため、ここで受ける
            job.state, job.message = "failed", explain(e)
            output.unlink(missing_ok=True)

    threading.Thread(target=work_thread, daemon=True).start()
    return job.as_dict()


# 画面から受け取る画像の大きさの上限。立ち絵やロゴなら十分足りる
MAX_IMAGE_BYTES = 12 * 1024 * 1024


@router.post("/image")
def add_image(request: Request, body: dict) -> dict:
    """重ねる画像を受け取る。

    ブラウザからは、選んだファイルの置き場所が分からない（分からないように
    なっている）。中身を送ってもらい、こちらで置き場所を決める。

    置くのは作業用の場所。利用者のフォルダには何も足さない。
    """
    saved = _store(request, body, (".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"), ".png")
    try:
        # 本当に絵として読めるかを、重ねる前に確かめる。
        # ここで弾かないと、書き出しの途中で ffmpeg が止まる
        info = probe(saved)
    except EditorError as e:
        saved.unlink(missing_ok=True)
        raise HTTPException(400, f"画像として読めませんでした: {body.get('name')}") from e
    return {
        "path": str(saved),
        "name": str(body.get("name") or "画像"),
        "width": info.width,
        "height": info.height,
    }


@router.post("/sound")
def add_sound(request: Request, body: dict) -> dict:
    """重ねる音（BGM・効果音）を受け取る。画像と同じく、置き場所はこちらで決める。"""
    saved = _store(request, body, (".mp3", ".m4a", ".aac", ".wav", ".ogg", ".opus", ".flac"), ".mp3")
    try:
        info = audio_info(saved)
    except EditorError as e:
        saved.unlink(missing_ok=True)
        raise HTTPException(400, f"音として読めませんでした: {body.get('name')}") from e
    return {"path": str(saved), "name": str(body.get("name") or "音"), "seconds": info.duration}


@router.get("/voice/status")
def voice_status(request: Request) -> dict:
    """読み上げが使えるか。入っていなくても失敗にはしない。"""
    return voice.status(request.app.state.voice_url)


@router.get("/voice/speakers")
def voice_speakers(request: Request) -> list[dict]:
    try:
        return voice.speakers(request.app.state.voice_url)
    except EditorError as e:
        raise HTTPException(400, str(e)) from e


@router.post("/voice/say")
def voice_say(request: Request, body: dict) -> dict:
    """読み上げて、重ねられる音にする。

    同梱していない。利用者が自分で入れて動かしている VOICEVOX につなぐ。
    """
    folder = request.app.state.image_dir
    made = folder / f"{uuid.uuid4().hex[:12]}.wav"
    try:
        voice.say(
            str(body.get("text") or ""),
            int(body.get("speaker") or 0),
            made,
            base=request.app.state.voice_url,
            speed=float(body.get("speed") or 1.0),
        )
        info = probe(made)
    except EditorError as e:
        made.unlink(missing_ok=True)
        raise HTTPException(400, str(e)) from e
    except (TypeError, ValueError) as e:
        made.unlink(missing_ok=True)
        raise HTTPException(400, "読み上げの指定が正しくありません。") from e
    return {"path": str(made), "seconds": info.duration}


@router.post("/preview")
def preview(request: Request, body: dict) -> dict:
    """見たい所の前後だけを、実物と同じ道のりで書き出す。

    画面に重ねた当たり付けは、書体も縁取りの付き方もブラウザのもので、
    書き出した絵とは必ずどこか違う。位置を数字で決める以上、合っているかは
    実物で見るしかない。全部を書き出すと長いので、短く切って出す。

    書き出し（/render）とは別の場所に置く。確かめるたびに保存先が
    増えるのでは、確かめる気がなくなる。
    """
    work = space(request)
    try:
        timeline = timeline_from(_with_paths(work, body))
        piece = cut(timeline, float(body.get("at") or 0), float(body.get("seconds") or 4))
    except (EditorError, TypeError, ValueError) as e:
        raise HTTPException(400, str(e)) from e

    # 確かめるためのものなので、小さく早く作る
    piece.width = min(piece.width, 854)
    piece.height = round(piece.height * piece.width / max(timeline.width, 1) / 2) * 2

    folder = request.app.state.preview_dir
    folder.mkdir(parents=True, exist_ok=True)
    token = uuid.uuid4().hex[:12]
    made = folder / f"{token}.mp4"
    try:
        render(piece, made)
    except EditorError as e:
        raise HTTPException(400, str(e)) from e

    # 前に作った分は消す。見比べるものではないので、溜める意味がない
    for old in folder.glob("*.mp4"):
        if old != made:
            old.unlink(missing_ok=True)
    return {"url": f"/api/preview/{token}", "seconds": piece.seconds}


@router.get("/preview/{token}")
def preview_file(request: Request, token: str) -> FileResponse:
    made = request.app.state.preview_dir / f"{token}.mp4"
    if not made.is_file():
        raise HTTPException(404, "その確認用の動画はもうありません。")
    return FileResponse(made, media_type="video/mp4")


@router.get("/limits")
def limits() -> dict:
    return {"previewSeconds": MAX_SECONDS}


@router.post("/cancel")
def cancel(request: Request) -> dict:
    return {"canceled": space(request).cancel()}


@router.post("/reveal")
def reveal(request: Request, body: dict) -> dict:
    """「フォルダで見る」。Douga の中で動いているときは Douga に頼む。"""
    path = Path(body.get("path", ""))
    request.app.state.on_reveal(path)
    return {"ok": True}


def _store(request: Request, body: dict, suffixes: tuple[str, ...], fallback: str) -> Path:
    """画面から送られた中身を、作業用の場所に置く。

    ブラウザは、選んだファイルの置き場所を教えない（教えないようになっている）。
    中身を受け取り、置き場所はこちらで決める。利用者のフォルダには何も足さない。
    """
    raw = str(body.get("data") or "")
    payload = raw.split(",", 1)[1] if raw.startswith("data:") else raw
    try:
        content = base64.b64decode(payload, validate=True)
    except (ValueError, binascii.Error) as e:
        raise HTTPException(400, "中身を読み取れませんでした。") from e
    if not content:
        raise HTTPException(400, "中身が空です。")
    if len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(400, f"大きすぎます（{MAX_IMAGE_BYTES // (1024 * 1024)}MB まで）。")

    folder = request.app.state.image_dir
    folder.mkdir(parents=True, exist_ok=True)
    suffix = Path(str(body.get("name") or "")).suffix.lower()
    saved = folder / f"{uuid.uuid4().hex[:12]}{suffix if suffix in suffixes else fallback}"
    saved.write_bytes(content)
    return saved


def _with_paths(work: Workspace, body: dict) -> dict:
    """画面は開いたときの印で指す。実際の場所はここで引く。"""
    data = dict(body)
    clips = []
    for raw in data.get("clips") or []:
        clip = dict(raw) if isinstance(raw, dict) else {}
        if clip.get("sourceId"):
            clip["source"] = str(work.source_path(str(clip["sourceId"])))
        clips.append(clip)
    data["clips"] = clips
    return data


def _free_name(folder: Path, name: str) -> Path:
    """同じ名前があれば番号を足す。黙って上書きすると、前に作った分が消える。"""
    safe = "".join("_" if ch in '\\/:*?"<>|' else ch for ch in name).strip() or "編集した動画"
    folder.mkdir(parents=True, exist_ok=True)
    candidate = folder / f"{safe}.mp4"
    number = 2
    while candidate.exists():
        candidate = folder / f"{safe} ({number}).mp4"
        number += 1
    return candidate
