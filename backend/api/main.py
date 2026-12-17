"""FastAPI本体。画面（frontend/dist）の配信もここで行う。"""

import asyncio
import logging
from collections.abc import Callable
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.types import ASGIApp, Receive, Scope, Send

from backend.core.errors import FetchError, GifmakerError
from backend.core.tools import ROLES, missing_tools

from .jobs import NotFoundError, Workspace, explain
from .routes import router

ROOT = Path(__file__).resolve().parents[2]
ALLOWED_HOSTS = {"127.0.0.1", "localhost"}

logger = logging.getLogger("uvicorn.error")


class LocalOnly:
    """自分の画面以外からのリクエストを断る。

    127.0.0.1で待ち受けていても、ブラウザで開いた他のサイトからは叩けてしまうため、
    宛先（Host）と呼び出し元（Origin）の両方を確かめる。
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            headers = {k.decode("latin-1"): v.decode("latin-1") for k, v in scope["headers"]}
            host = headers.get("host", "")
            origin = headers.get("origin")
            if host.split(":")[0] not in ALLOWED_HOSTS or origin not in (None, f"http://{host}"):
                response = JSONResponse({"message": "このPCの画面以外からは使えません。"}, 403)
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


class Screen(StaticFiles):
    """画面の配信。作り直した画面がすぐ出るよう、ブラウザに毎回更新を確かめさせる。"""

    async def get_response(self, path: str, scope: Scope) -> Response:
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-cache"
        return response


def _ignore_disconnects(loop: asyncio.AbstractEventLoop, context: dict) -> None:
    """動画の読み込みをブラウザが途中でやめると、Windowsでは無害なエラーが毎回出るので隠す。"""
    if not isinstance(context.get("exception"), ConnectionResetError):
        loop.default_exception_handler(context)


def create_app(
    output_dir: Path = ROOT / "output",
    dist: Path = ROOT / "frontend" / "dist",
    *,
    on_saved: Callable[[Path], None] = lambda _: None,
    on_reveal: Callable[[Path], None] = lambda _: None,
) -> FastAPI:
    """on_saved と on_reveal は、ほかのアプリに組み込まれたとき（embed.py）だけ使う。"""

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        asyncio.get_running_loop().set_exception_handler(_ignore_disconnects)
        for name, message in missing_tools().items():
            logger.log(logging.ERROR if ROLES[name].required else logging.WARNING, message)
        app.state.workspace = Workspace(output_dir, on_saved)
        app.state.on_reveal = on_reveal
        yield
        app.state.workspace.close()

    app = FastAPI(title="gifmaker", lifespan=lifespan, docs_url=None, redoc_url=None)
    app.add_middleware(LocalOnly)
    app.include_router(router)

    @app.exception_handler(GifmakerError)
    async def on_known_error(_: Request, error: GifmakerError) -> JSONResponse:
        return JSONResponse(
            {"message": str(error), "update_may_help": isinstance(error, FetchError)},
            404 if isinstance(error, NotFoundError) else 400,
        )

    @app.exception_handler(Exception)
    async def on_unknown_error(_: Request, error: Exception) -> JSONResponse:
        return JSONResponse({"message": explain(error)}, 500)

    @app.exception_handler(HTTPException)
    async def on_http_error(_: Request, error: HTTPException) -> JSONResponse:
        return JSONResponse({"message": error.detail}, error.status_code)

    @app.exception_handler(RequestValidationError)
    async def on_bad_request(_: Request, __: RequestValidationError) -> JSONResponse:
        return JSONResponse({"message": "設定の値が正しくありません。数値を確認してください。"}, 422)

    if dist.is_dir():
        app.mount("/", Screen(directory=dist, html=True))
    else:
        @app.get("/")
        def not_built() -> HTMLResponse:
            return HTMLResponse(
                "<meta charset=utf-8><p>画面がまだビルドされていません。"
                "サーバーを止めて、<code>start.bat</code> を開いてください。"
            )

    return app


app = create_app()
