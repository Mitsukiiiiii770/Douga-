"""画面から呼ばれるAPI。"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel

from backend.core.models import MAX_FPS, MAX_SECONDS, MAX_WIDTH, MIN_FPS, MIN_WIDTH, ConvertSettings
from backend.core.tools import missing_tools

from .jobs import Job, NotFoundError, Source, Workspace

router = APIRouter(prefix="/api")


def get_workspace(request: Request) -> Workspace:
    return request.app.state.workspace


WorkspaceDep = Annotated[Workspace, Depends(get_workspace)]


class ConvertRequest(BaseModel):
    source_id: str
    start: float
    end: float
    width: int
    fps: float
    loop: int
    engine: str
    quality: int

    def settings(self) -> ConvertSettings:
        return ConvertSettings(**self.model_dump(exclude={"source_id"}))


def source_json(source: Source) -> dict[str, Any]:
    info = source.info
    return {"id": source.id, "name": source.name, "duration": info.duration,
            "width": info.width, "height": info.height, "fps": info.fps}


def job_json(job: Job) -> dict[str, Any]:
    result = {"id": job.id, "status": job.status, "progress": job.progress, "message": job.message}
    if job.status == "done" and job.output:
        result |= {"path": str(job.output), "name": job.output.name,
                   "size": job.output.stat().st_size}
    return result


@router.get("/status")
def status() -> dict[str, Any]:
    return {
        "missing_tools": missing_tools(("ffmpeg", "ffprobe", "gifski")),
        "limits": {"seconds": MAX_SECONDS, "min_width": MIN_WIDTH, "max_width": MAX_WIDTH,
                   "min_fps": MIN_FPS, "max_fps": MAX_FPS},
    }


@router.post("/sources")
async def open_source(name: str, request: Request, workspace: WorkspaceDep) -> dict[str, Any]:
    """本文に動画ファイルの中身をそのまま受け取る。"""
    path = workspace.new_source_path(name)
    try:
        with path.open("wb") as file:
            async for chunk in request.stream():
                await run_in_threadpool(file.write, chunk)
        return source_json(await run_in_threadpool(workspace.open_source, name, path))
    except BaseException as e:
        workspace.discard(path)
        if isinstance(e, OSError):
            raise HTTPException(507, "動画を一時保存できません。ディスクの空き容量を確認してください。") from e
        raise


@router.get("/sources/{source_id}/video")
def source_video(source_id: str, workspace: WorkspaceDep) -> FileResponse:
    return FileResponse(workspace.get_source(source_id).path)


@router.post("/sources/{source_id}/preview")
def start_preview(source_id: str, workspace: WorkspaceDep) -> dict[str, Any]:
    return job_json(workspace.start_preview(workspace.get_source(source_id)))


@router.get("/sources/{source_id}/preview")
def preview_video(source_id: str, workspace: WorkspaceDep) -> FileResponse:
    source = workspace.get_source(source_id)
    if source.preview is None:
        raise NotFoundError("プレビューはまだできていません。")
    return FileResponse(source.preview)


@router.post("/estimate")
def estimate(body: ConvertRequest, workspace: WorkspaceDep) -> dict[str, int | None]:
    return {"size": workspace.estimate(workspace.get_source(body.source_id), body.settings())}


@router.post("/jobs")
def start_convert(body: ConvertRequest, workspace: WorkspaceDep) -> dict[str, Any]:
    source = workspace.get_source(body.source_id)
    return job_json(workspace.start_convert(source, body.settings()))


@router.get("/jobs/{job_id}")
def job_status(job_id: str, workspace: WorkspaceDep) -> dict[str, Any]:
    return job_json(workspace.get_job(job_id))


@router.delete("/jobs/{job_id}")
def cancel_job(job_id: str, workspace: WorkspaceDep) -> dict[str, Any]:
    job = workspace.get_job(job_id)
    job.cancel.set()
    return job_json(job)


@router.get("/jobs/{job_id}/file")
def job_file(job_id: str, workspace: WorkspaceDep, download: bool = False) -> FileResponse:
    job = workspace.get_job(job_id)
    if job.status != "done" or job.output is None or not job.output.is_file():
        raise NotFoundError("GIFが見つかりません。もう一度変換してください。")
    return FileResponse(
        job.output,
        filename=job.output.name,
        content_disposition_type="attachment" if download else "inline",
    )
