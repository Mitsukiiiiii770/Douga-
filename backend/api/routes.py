"""画面から呼ばれるAPI。"""

from collections.abc import Callable
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel

from backend.core.fetch import MAX_FETCH_SECONDS, update_yt_dlp
from backend.core.models import (
    MAX_FPS, MAX_IMAGE_SECONDS, MAX_IMAGES, MAX_SECONDS, MAX_WIDTH, MIN_FPS, MIN_IMAGE_SECONDS,
    MIN_WIDTH, ConvertSettings, ImageSettings,
)
from backend.core.tools import missing_tools

from .jobs import Job, NotFoundError, Source, StoredImage, Workspace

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


class ImageEntry(BaseModel):
    id: str
    seconds: float


class ImagesRequest(BaseModel):
    images: list[ImageEntry]
    width: int
    loop: int
    engine: str
    quality: int
    fit: str
    background: str

    def settings(self) -> ImageSettings:
        return ImageSettings(**self.model_dump(exclude={"images"}))

    def entries(self) -> list[tuple[str, float]]:
        return [(image.id, image.seconds) for image in self.images]


class UrlRequest(BaseModel):
    url: str


class FetchRequest(BaseModel):
    url: str
    title: str
    start: float
    end: float


def image_json(image: StoredImage) -> dict[str, Any]:
    return {"id": image.id, "name": image.name, "width": image.width, "height": image.height}


def source_json(source: Source) -> dict[str, Any]:
    info = source.info
    return {"id": source.id, "name": source.name, "duration": info.duration,
            "width": info.width, "height": info.height, "fps": info.fps}


def job_json(job: Job) -> dict[str, Any]:
    result = {"id": job.id, "status": job.status, "progress": job.progress,
              "message": job.message, "update_may_help": job.update_may_help}
    if job.status == "done" and job.output:
        result |= {"path": str(job.output), "name": job.output.name,
                   "size": job.output.stat().st_size}
    if job.status == "done" and job.source:
        result["source"] = source_json(job.source)
    return result


@router.get("/status")
def status() -> dict[str, Any]:
    return {
        "missing_tools": missing_tools(),
        "limits": {"seconds": MAX_SECONDS, "min_width": MIN_WIDTH, "max_width": MAX_WIDTH,
                   "min_fps": MIN_FPS, "max_fps": MAX_FPS,
                   "fetch_seconds": MAX_FETCH_SECONDS, "images": MAX_IMAGES,
                   "min_image_seconds": MIN_IMAGE_SECONDS, "max_image_seconds": MAX_IMAGE_SECONDS},
    }


@router.post("/sources")
async def open_source(name: str, request: Request, workspace: WorkspaceDep) -> dict[str, Any]:
    """本文に動画ファイルの中身をそのまま受け取る。"""
    return source_json(await _receive(name, request, workspace, workspace.open_source))


@router.post("/images")
async def add_image(name: str, request: Request, workspace: WorkspaceDep) -> dict[str, Any]:
    """本文に画像ファイルの中身をそのまま受け取る。"""
    return image_json(await _receive(name, request, workspace, workspace.add_image))


async def _receive[T](
    name: str, request: Request, workspace: Workspace, accept: Callable[[str, Path], T]
) -> T:
    path = workspace.new_source_path(name)
    try:
        with path.open("wb") as file:
            async for chunk in request.stream():
                await run_in_threadpool(file.write, chunk)
        return await run_in_threadpool(accept, name, path)
    except BaseException as e:
        workspace.discard(path)
        if isinstance(e, OSError):
            raise HTTPException(507, "ファイルを一時保存できません。ディスクの空き容量を確認してください。") from e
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


@router.get("/images/{image_id}/preview")
def image_preview(image_id: str, workspace: WorkspaceDep) -> FileResponse:
    return FileResponse(workspace.get_image(image_id).preview, media_type="image/webp")


@router.delete("/images/{image_id}")
def remove_image(image_id: str, workspace: WorkspaceDep) -> dict[str, Any]:
    workspace.remove_image(image_id)
    return {}


@router.post("/url")
def open_url(body: UrlRequest, workspace: WorkspaceDep) -> dict[str, Any]:
    found = workspace.open_url(body.url)
    if isinstance(found, StoredImage):
        return {"kind": "image", "image": image_json(found)}
    return {"kind": "video", "title": found.title, "duration": found.duration}


@router.post("/url/fetch")
def start_fetch(body: FetchRequest, workspace: WorkspaceDep) -> dict[str, Any]:
    return job_json(workspace.start_fetch(body.url, body.title, body.start, body.end))


@router.post("/yt-dlp/update")
def update_tool() -> dict[str, str]:
    return {"version": update_yt_dlp()}


@router.post("/estimate")
def estimate(body: ConvertRequest, workspace: WorkspaceDep) -> dict[str, int | None]:
    return {"size": workspace.estimate(workspace.get_source(body.source_id), body.settings())}


@router.post("/images/estimate")
def estimate_images(body: ImagesRequest, workspace: WorkspaceDep) -> dict[str, int | None]:
    return {"size": workspace.estimate_images(body.entries(), body.settings())}


@router.post("/images/jobs")
def start_convert_images(body: ImagesRequest, workspace: WorkspaceDep) -> dict[str, Any]:
    return job_json(workspace.start_convert_images(body.entries(), body.settings()))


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
