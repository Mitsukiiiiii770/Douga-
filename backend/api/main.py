"""FastAPI 本体。画面（frontend/dist）も配る。

127.0.0.1 でも、ほかのサイトのページから叩かれ得る。Host と Origin を確かめる。
"""

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.api.jobs import Workspace
from backend.core.voice import DEFAULT_URL
from backend.api.routes import router

DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
ALLOWED_HOSTS = ("127.0.0.1", "localhost")


def create_app(output_dir: Path, *, on_saved=None, on_reveal=None) -> FastAPI:
    import tempfile

    app = FastAPI(title="editor", docs_url=None, redoc_url=None)
    app.state.workspace = Workspace(output_dir=Path(output_dir))
    # 確かめるための動画の置き場。保存先には混ぜない
    app.state.preview_holder = tempfile.TemporaryDirectory(prefix="editor-preview-")
    app.state.preview_dir = Path(app.state.preview_holder.name)
    # 画面から受け取った画像の置き場。利用者のフォルダには足さない
    app.state.image_holder = tempfile.TemporaryDirectory(prefix="editor-images-")
    app.state.image_dir = Path(app.state.image_holder.name)
    # 読み上げのつなぎ先。自分の PC の中だけ
    app.state.voice_url = DEFAULT_URL
    app.state.on_saved = on_saved or (lambda path: None)
    app.state.on_reveal = on_reveal or (lambda path: None)

    @app.middleware("http")
    async def only_local(request: Request, call_next):
        if not _local(request.headers.get("host")) or not _local_origin(request.headers.get("origin")):
            return JSONResponse({"detail": "この接続は受け付けません。"}, status_code=403)
        return await call_next(request)

    app.include_router(router)

    if DIST.is_dir():
        app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

        @app.get("/{rest:path}")
        def page(rest: str) -> FileResponse:
            # 画面の中の移動は、どの道のりでも同じページを返す
            return FileResponse(DIST / "index.html")

    return app


def _local(host: str | None) -> bool:
    return bool(host) and host.split(":")[0] in ALLOWED_HOSTS


def _local_origin(origin: str | None) -> bool:
    if not origin:
        return True  # 同じページからの呼び出しには付かない
    from urllib.parse import urlparse

    return urlparse(origin).hostname in ALLOWED_HOSTS
