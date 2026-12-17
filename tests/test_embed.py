"""ほかのアプリに組み込まれたときの約束。実際に別プロセスで動かして確かめる。"""

import importlib.util
import json
import re
import shutil
import subprocess
import sys
import time
import tomllib
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from backend.core.errors import InvalidInputError
from backend.api.jobs import Workspace
from backend.version import PROTOCOL, VERSION

ROOT = Path(__file__).resolve().parents[1]


class Parent:
    """親のアプリの役。"""

    def __init__(self, output_dir: Path, *args: str) -> None:
        self.process = subprocess.Popen(
            [sys.executable, "-X", "utf8", "-m", "backend.embed", "--output-dir", str(output_dir), *args],
            cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        )

    def read(self) -> dict:
        line = self.process.stdout.readline()
        assert line and line.isascii()
        return json.loads(line)

    def write(self, **message) -> None:
        self.process.stdin.write(json.dumps(message, ensure_ascii=False).encode() + b"\n")
        self.process.stdin.flush()


@pytest.fixture
def parent(tmp_path):
    started = []

    def start(*args: str) -> Parent:
        started.append(Parent(tmp_path / "保存先", *args))
        return started[-1]

    yield start
    for p in started:
        p.process.kill()
        p.process.communicate()


def call(base: str, path: str, body: dict | None = None, **headers):
    request = urllib.request.Request(
        base + path, None if body is None else json.dumps(body).encode(),
        {"Content-Type": "application/json", **headers},
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def test_open_convert_and_quit(parent, clip, tmp_path):
    folder = tmp_path / "元の 動画"
    folder.mkdir()
    video = Path(shutil.copy(clip, folder / "クリップ.mp4"))
    (folder / "ほかの大事なファイル.txt").write_text("残ること")

    p = parent("--theme", "dark", "--tools-dir", str(tmp_path), "--これから増える引数", "1")
    ready = p.read()
    assert ready["event"] == "ready"
    assert (ready["version"], ready["protocol"]) == (VERSION, PROTOCOL)
    base = re.fullmatch(r"(http://127\.0\.0\.1:\d+)/\?embed=1&theme=dark", ready["url"])[1]

    p.write(command="open", id=7, path=str(video))
    opened = p.read()
    assert opened["event"] == "opened" and opened["id"] == 7
    source_id = opened["url"].removeprefix(ready["url"] + "#source=")
    assert call(base, f"/api/sources/{source_id}")["name"] == "クリップ.mp4"

    job = call(base, "/api/jobs", {
        "source_id": source_id, "start": 0, "end": 1, "fps": 8, "width": 160, "loop": 0,
        "engine": "ffmpeg", "quality": 90,
    })
    saved = p.read()
    assert saved["event"] == "saved" and saved["size"] > 0
    assert Path(saved["path"]) == tmp_path / "保存先" / "クリップ.gif"
    assert Path(saved["path"]).is_file()
    call(base, f"/api/jobs/{job['id']}/reveal", {})
    assert p.read() == {"event": "reveal", "path": saved["path"]}

    # 別の動画を開いても、終わっても、渡された元の動画とそのフォルダには触れない
    p.write(command="open", id=8, path=str(clip))
    assert p.read()["event"] == "opened"
    p.process.stdin.close()
    assert p.process.wait(10) == 0
    assert sorted(f.name for f in folder.iterdir()) == ["ほかの大事なファイル.txt", "クリップ.mp4"]


def test_bad_requests_do_not_stop_it(parent, tmp_path):
    p = parent()
    ready = p.read()
    p.process.stdin.write("こわれた行\n[]\n\n".encode())
    p.write(command="open", id=1, path=str(tmp_path / "無い.mp4"))
    failed = p.read()
    assert failed["event"] == "failed" and failed["id"] == 1 and "見つかりません" in failed["message"]
    p.write(command="未来の操作", id=2)
    assert p.read()["id"] == 2
    with pytest.raises(urllib.error.HTTPError) as error:
        call(ready["url"].split("/?")[0], "/api/status", Origin="https://example.com")
    assert error.value.code == 403
    p.write(command="quit")
    assert p.process.wait(10) == 0


def test_work_files_are_removed_when_the_parent_disappears(parent, clip, tmp_path, monkeypatch):
    work = tmp_path / "work"
    work.mkdir()
    monkeypatch.setenv("TEMP", str(work))
    monkeypatch.setenv("TMP", str(work))
    p = parent()
    base = p.read()["url"].split("/?")[0]
    p.write(command="open", id=1, path=str(clip))
    source_id = p.read()["url"].split("=")[-1]
    call(base, "/api/jobs", {
        "source_id": source_id, "start": 0, "end": 12, "fps": 30, "width": 1280, "loop": 0,
        "engine": "ffmpeg", "quality": 90,
    })
    time.sleep(0.5)
    assert list(work.iterdir())
    p.process.stdin.close()
    assert p.process.wait(10) == 0
    assert not list(work.iterdir())


def test_only_work_folders_can_be_discarded(tmp_path):
    workspace = Workspace(tmp_path / "out")
    try:
        with pytest.raises(ValueError):
            workspace.discard(tmp_path)
        with pytest.raises(InvalidInputError):
            workspace.open_file(Path("相対パス.mp4"))
    finally:
        workspace.close()


def test_versions_agree():
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    assert project["project"]["version"] == VERSION
    assert re.search(rf"^## {re.escape(VERSION)}\b", (ROOT / "CHANGELOG.md").read_text(encoding="utf-8"), re.M)


def test_douga_prompt_contains_the_current_code():
    spec = importlib.util.spec_from_file_location("douga_prompt", ROOT / "scripts" / "douga_prompt.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    current = (module.FOLDER / "PROMPT.md").read_text(encoding="utf-8")
    assert current == module.build(), "uv run python scripts/douga_prompt.py を実行してください"
