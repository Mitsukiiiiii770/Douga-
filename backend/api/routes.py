"""画面から呼ばれるAPI。"""

import io
from collections.abc import Callable
from dataclasses import asdict
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from backend.core.fetch import MAX_FETCH_SECONDS, update_yt_dlp
from backend.core.models import (
    MAX_FPS, MAX_IMAGE_SECONDS, MAX_IMAGES, MAX_SECONDS, MAX_SPEED, MAX_TARGET_MB, MAX_TEXT_LENGTH,
    MAX_WIDTH, MIN_FPS, MIN_IMAGE_SECONDS, MIN_SPEED, MIN_TARGET_MB, MIN_WIDTH, ConvertSettings,
    Crop, ImageSettings, TextOverlay,
)
from backend.core.text import render_text
from backend.core.tools import DISK_FULL, check_tools, missing_tools
from backend.version import VERSION

from .jobs import Job, NotFoundError, Source, StoredImage, Workspace, explain

router = APIRouter(prefix="/api")

MEDIA_TYPES = {".gif": "image/gif", ".webp": "image/webp", ".mp4": "video/mp4"}


def get_workspace(request: Request) -> Workspace:
    return request.app.state.workspace


WorkspaceDep = Annotated[Workspace, Depends(get_workspace)]


class TextBody(BaseModel):
    text: str
    position: str
    size: float
    color: str

    def overlay(self) -> TextOverlay:
        return TextOverlay(self.text, self.position, self.size, self.color)


class TextPreviewRequest(TextBody):
    width: int = Field(ge=1, le=MAX_WIDTH)
    height: int = Field(ge=1, le=10000)


class CropBody(BaseModel):
    x: float
    y: float
    width: float
    height: float


class OutputRequest(BaseModel):
    """動画からでも画像からでも使う設定。"""

    width: int
    loop: int
    engine: str
    quality: int
    format: str = "gif"
    text: TextBody | None = None
    target_mb: float | None = None

    def common(self) -> dict[str, Any]:
        fields = self.model_dump(include=set(OutputRequest.model_fields))
        return fields | {"text": self.text.overlay() if self.text else None}


class ConvertRequest(OutputRequest):
    source_id: str
    start: float
    end: float
    fps: float
    speed: float = 1
    direction: str = "normal"
    crop: CropBody | None = None

    def settings(self) -> ConvertSettings:
        return ConvertSettings(
            start=self.start, end=self.end, fps=self.fps, speed=self.speed, direction=self.direction,
            crop=Crop(**self.crop.model_dump()) if self.crop else None, **self.common(),
        )


class ImageEntry(BaseModel):
    id: str
    seconds: float


class ImagesRequest(OutputRequest):
    images: list[ImageEntry]
    fit: str
    background: str

    def settings(self) -> ImageSettings:
        return ImageSettings(fit=self.fit, background=self.background, **self.common())

    def entries(self) -> list[tuple[str, float]]:
        return [(image.id, image.seconds) for image in self.images]


class UrlRequest(BaseModel):
    url: str


class RenameRequest(BaseModel):
    name: str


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
              "message": job.message, "note": job.note, "update_may_help": job.update_may_help}
    if job.status == "done" and job.output:
        result |= {"path": str(job.output), "name": job.output.name,
                   "size": job.output.stat().st_size}
    if job.status == "done" and job.source:
        result["source"] = source_json(job.source)
    return result


@router.get("/status")
def status() -> dict[str, Any]:
    return {
        "app": "gifmaker",  # 起動スクリプトが、動作中かどうかを見分ける
        "version": VERSION,
        "missing_tools": missing_tools(),
        "limits": {"seconds": MAX_SECONDS, "min_width": MIN_WIDTH, "max_width": MAX_WIDTH,
                   "min_fps": MIN_FPS, "max_fps": MAX_FPS,
                   "fetch_seconds": MAX_FETCH_SECONDS, "images": MAX_IMAGES,
                   "min_image_seconds": MIN_IMAGE_SECONDS, "max_image_seconds": MAX_IMAGE_SECONDS,
                   "min_speed": MIN_SPEED, "max_speed": MAX_SPEED, "text": MAX_TEXT_LENGTH,
                   "min_target_mb": MIN_TARGET_MB, "max_target_mb": MAX_TARGET_MB},
    }


@router.get("/tools")
def tools() -> list[dict[str, Any]]:
    return [asdict(tool) for tool in check_tools()]


@router.get("/text")
def text_preview(query: Annotated[TextPreviewRequest, Query()]) -> Response:
    """文字入れのプレビュー。出力と同じ描き方をした、透明なPNG。"""
    png = io.BytesIO()
    render_text(query.overlay(), (query.width, query.height)).save(png, "png", compress_level=1)
    return Response(png.getvalue(), media_type="image/png")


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
        workspace.discard(path.parent)
        if isinstance(e, OSError):
            message = explain(e)
            raise HTTPException(507 if message == DISK_FULL else 500, message) from e
        raise


@router.get("/sources/{source_id}")
def source_info(source_id: str, workspace: WorkspaceDep) -> dict[str, Any]:
    return source_json(workspace.get_source(source_id))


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
        raise NotFoundError("できたファイルが見つかりません。もう一度変換してください。")
    return FileResponse(
        job.output,
        media_type=MEDIA_TYPES[job.output.suffix],
        filename=job.output.name,
        content_disposition_type="attachment" if download else "inline",
    )


@router.post("/jobs/{job_id}/reveal")
def reveal(job_id: str, request: Request, workspace: WorkspaceDep) -> dict[str, Any]:
    """組み込み先のアプリに、できたファイルをフォルダで見せてもらう。"""
    request.app.state.on_reveal(workspace.get_saved(job_id).output)
    return {}


@router.post("/jobs/{job_id}/rename")
def rename(job_id: str, body: RenameRequest, workspace: WorkspaceDep) -> dict[str, Any]:
    return job_json(workspace.rename_output(job_id, body.name))
