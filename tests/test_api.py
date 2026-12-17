import tempfile
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.api import jobs
from backend.api.main import create_app

SETTINGS = {"start": 0, "end": 1, "width": 64, "fps": 12, "loop": 0, "engine": "gifski", "quality": 90}


@pytest.fixture
def temp(tmp_path, monkeypatch) -> Path:
    folder = tmp_path / "temp"
    folder.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(folder))
    return folder


@pytest.fixture
def client(tmp_path, temp):
    app = create_app(tmp_path / "output", tmp_path / "no-dist")
    with TestClient(app, base_url="http://127.0.0.1:8000") as client:
        yield client


def upload(client, path, name=None):
    return client.post("/api/sources", params={"name": name or path.name}, content=path.read_bytes())


def wait(client, job):
    deadline = time.monotonic() + 60
    while job["status"] in ("queued", "running"):
        assert time.monotonic() < deadline
        time.sleep(0.05)
        job = client.get(f"/api/jobs/{job['id']}").json()
    return job


def wait_until(condition):
    deadline = time.monotonic() + 15
    while not condition():
        assert time.monotonic() < deadline
        time.sleep(0.1)


def test_upload_convert_and_download(client, clip, tmp_path):
    source = upload(client, clip, "旅行 の:動画.mp4").json()
    assert (source["width"], source["height"], source["name"]) == (1280, 720, "旅行 の:動画.mp4")

    request = {"source_id": source["id"], **SETTINGS}
    job = wait(client, client.post("/api/jobs", json=request).json())
    assert (job["status"], job["progress"], job["name"]) == ("done", 1.0, "旅行 の_動画.gif")
    saved = tmp_path / "output" / "旅行 の_動画.gif"
    assert Path(job["path"]) == saved

    response = client.get(f"/api/jobs/{job['id']}/file", params={"download": True})
    assert response.headers["content-type"] == "image/gif"
    assert response.headers["content-disposition"].startswith("attachment")
    assert response.content == saved.read_bytes()

    again = wait(client, client.post("/api/jobs", json=request).json())
    assert again["name"] == "旅行 の_動画-2.gif"


def test_video_can_be_read_in_parts(client, clip):
    """ブラウザで頭出しするには、途中からの読み出しが要る。"""
    source = upload(client, clip).json()
    response = client.get(f"/api/sources/{source['id']}/video", headers={"Range": "bytes=100-199"})
    assert response.status_code == 206
    assert response.content == clip.read_bytes()[100:200]


def test_preview(client, clip):
    source = upload(client, clip).json()
    url = f"/api/sources/{source['id']}/preview"
    assert client.get(url).status_code == 404
    assert wait(client, client.post(url).json())["status"] == "done"
    assert client.get(url).headers["content-type"] == "video/mp4"


def test_estimate(client, clip):
    source = upload(client, clip).json()
    size = client.post("/api/estimate", json={"source_id": source["id"], **SETTINGS}).json()["size"]
    assert size > 1000


def test_cancel(client, clip, tmp_path):
    source = upload(client, clip).json()
    request = {"source_id": source["id"], **SETTINGS, "end": 12, "width": 1280, "fps": 30}
    job = client.post("/api/jobs", json=request).json()
    time.sleep(0.5)
    client.delete(f"/api/jobs/{job['id']}")
    assert wait(client, job)["status"] == "cancelled"
    assert not list((tmp_path / "output").glob("*"))


def test_new_source_replaces_old_one(client, clip, temp):
    old = upload(client, clip).json()
    request = {"source_id": old["id"], **SETTINGS, "end": 12, "width": 1280, "fps": 30}
    job = client.post("/api/jobs", json=request).json()
    new = upload(client, clip).json()
    assert wait(client, job)["status"] == "cancelled"
    assert client.get(f"/api/sources/{old['id']}/video").status_code == 404
    assert client.get(f"/api/sources/{new['id']}/video").status_code == 200
    wait_until(lambda: len(list(temp.rglob("source.mp4"))) == 1)


def test_bad_file_keeps_current_source(client, clip, tmp_path, temp):
    current = upload(client, clip).json()
    bad = tmp_path / "メモ.txt"
    bad.write_text("動画ではない", encoding="utf-8")
    response = upload(client, bad)
    assert response.status_code == 400
    assert "メモ.txt" in response.json()["message"]
    assert client.get(f"/api/sources/{current['id']}/video").status_code == 200
    wait_until(lambda: not list(temp.rglob("source.txt")))


@pytest.mark.parametrize(("change", "status"), [
    ({"end": 0}, 400), ({"width": 1}, 400), ({"engine": "x"}, 400), ({"fps": "abc"}, 422),
    ({"source_id": "none"}, 404),
])
def test_bad_settings(client, clip, change, status):
    source = upload(client, clip).json()
    response = client.post("/api/jobs", json={"source_id": source["id"], **SETTINGS, **change})
    assert response.status_code == status
    assert response.json()["message"]


@pytest.mark.parametrize("headers", [
    {"Origin": "https://evil.example"}, {"Origin": "null"}, {"Origin": "http://127.0.0.1:9999"},
    {"Host": "evil.example"},
])
def test_other_sites_are_refused(client, headers):
    assert client.get("/api/status", headers=headers).status_code == 403


def test_own_page_is_accepted(client):
    response = client.get("/api/status", headers={"Origin": "http://127.0.0.1:8000"})
    assert response.status_code == 200
    assert response.json()["missing_tools"] == {}


def test_work_folder_is_removed_on_exit_and_after_a_crash(temp, tmp_path, clip):
    crashed = temp / f"{jobs.SESSION_PREFIX}old"
    crashed.mkdir()
    (crashed / "in-use").touch()
    running = jobs.Workspace(tmp_path / "output")
    with TestClient(create_app(tmp_path / "output"), base_url="http://127.0.0.1") as client:
        upload(client, clip)
        assert not crashed.exists()
        assert len(list(temp.iterdir())) == 2  # 動作中の2つは残る
    running.close()
    assert list(temp.iterdir()) == []
