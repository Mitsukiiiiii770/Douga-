"""画面からの呼び出し。

中身は backend/core にあり、ここは受け渡しだけ。CLI からも同じ関数を呼ぶので、
変換の決まりごとをここに書かない。
"""

import threading
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse

from backend.core.errors import EditorError
from backend.core.models import timeline_from
from backend.core.probe import probe
from backend.core.render import render
from backend.api.jobs import Canceled, Workspace, explain

router = APIRouter(prefix="/api")


def space(request: Request) -> Workspace:
    return request.app.state.workspace


@router.get("/state")
def state(request: Request) -> dict:
    work = space(request)
    return {
        "outputDir": str(work.output_dir),
        "sources": [{"id": token, "name": path.name, "path": str(path)}
                    for token, path in work.sources.items()],
        "job": work.job.as_dict() if work.job else None,
    }


@router.post("/open")
def open_source(request: Request, body: dict) -> dict:
    work = space(request)
    try:
        source = work.open_file(Path(body.get("path", "")))
        info = probe(source.path)
    except EditorError as e:
        raise HTTPException(400, str(e)) from e
    return {
        **source.as_dict(),
        "duration": info.duration,
        "width": info.width,
        "height": info.height,
        "fps": info.fps,
        "hasAudio": info.has_audio,
    }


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


@router.post("/cancel")
def cancel(request: Request) -> dict:
    return {"canceled": space(request).cancel()}


@router.post("/reveal")
def reveal(request: Request, body: dict) -> dict:
    """「フォルダで見る」。Douga の中で動いているときは Douga に頼む。"""
    path = Path(body.get("path", ""))
    request.app.state.on_reveal(path)
    return {"ok": True}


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
