import io
import tempfile
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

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


IMAGE_SETTINGS = {"width": 64, "loop": 0, "engine": "gifski", "quality": 90,
                  "fit": "contain", "background": "white"}


def add_image(client, path, name=None):
    return client.post("/api/images", params={"name": name or path.name}, content=path.read_bytes())


def test_images_to_gif(client, clip, tmp_path):
    images = [add_image(client, clip.parent / f"image{i}.png", f"写真{i}.png").json() for i in (1, 2, 3)]
    assert (images[0]["name"], images[0]["width"], images[0]["height"]) == ("写真1.png", 640, 480)
    preview = client.get(f"/api/images/{images[0]['id']}/preview")
    assert preview.headers["content-type"] == "image/webp"

    body = {"images": [{"id": i["id"], "seconds": 0.5} for i in reversed(images)], **IMAGE_SETTINGS}
    assert client.post("/api/images/estimate", json=body).json()["size"] > 100
    job = wait(client, client.post("/api/images/jobs", json=body).json())
    assert (job["status"], job["name"]) == ("done", "写真3.gif")

    client.delete(f"/api/images/{images[0]['id']}")
    response = client.post("/api/images/jobs", json=body)
    assert response.status_code == 404


def test_only_one_kind_of_material_is_kept(client, clip, temp):
    image = add_image(client, clip.parent / "image1.png").json()
    source = upload(client, clip).json()
    assert client.get(f"/api/images/{image['id']}/preview").status_code == 404
    add_image(client, clip.parent / "image1.png")
    assert client.get(f"/api/sources/{source['id']}/video").status_code == 404
    wait_until(lambda: len(list(temp.rglob("source.*"))) == 1)


def test_bad_image_keeps_current_video(client, clip):
    source = upload(client, clip).json()
    response = add_image(client, clip, "動画.mp4")
    assert response.status_code == 400
    assert "動画.mp4" in response.json()["message"]
    assert client.get(f"/api/sources/{source['id']}/video").status_code == 200


def test_fetch_video_by_url(client, clip, media_url, temp):
    old = upload(client, clip).json()
    url = f"{media_url}/clip.mp4"
    page = client.post("/api/url", json={"url": url}).json()
    assert (page["kind"], page["title"], round(page["duration"])) == ("video", "clip", 12)

    body = {"url": url, "title": "v1.2 の紹介", "start": 3, "end": 5}
    job = wait(client, client.post("/api/url/fetch", json=body).json())
    assert job["status"] == "done", job["message"]
    source = job["source"]
    assert source["name"] == "v1.2 の紹介.mp4"
    assert source["duration"] == pytest.approx(2, abs=0.1)
    assert client.get(f"/api/sources/{old['id']}/video").status_code == 404

    request = {"source_id": source["id"], **SETTINGS}
    assert wait(client, client.post("/api/jobs", json=request).json())["name"] == "v1.2 の紹介.gif"
    wait_until(lambda: len(list(temp.rglob("source.*"))) == 1)


def test_fetch_image_by_url(client, media_url):
    found = client.post("/api/url", json={"url": f"{media_url}/image2.png"}).json()
    assert (found["kind"], found["image"]["name"], found["image"]["width"]) == ("image", "image2.png", 800)
    assert client.get(f"/api/images/{found['image']['id']}/preview").status_code == 200


def test_url_failures(client, clip, media_url):
    current = upload(client, clip).json()
    response = client.post("/api/url", json={"url": f"{media_url}/none.mp4"})
    assert (response.status_code, response.json()["update_may_help"]) == (400, True)
    response = client.post("/api/url", json={"url": "file:///C:/secret.mp4"})
    assert (response.status_code, response.json()["update_may_help"]) == (400, False)
    body = {"url": f"{media_url}/clip.mp4", "title": "x", "start": 50, "end": 52}
    job = wait(client, client.post("/api/url/fetch", json=body).json())
    assert (job["status"], job["update_may_help"]) == ("error", True)
    assert client.get(f"/api/sources/{current['id']}/video").status_code == 200


def test_screen_is_always_up_to_date(tmp_path, temp):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("画面", encoding="utf-8")
    with TestClient(create_app(tmp_path / "output", dist), base_url="http://127.0.0.1") as client:
        response = client.get("/")
        assert (response.text, response.headers["cache-control"]) == ("画面", "no-cache")


TEXT = {"text": "やあ", "position": "bottom", "size": 20, "color": "yellow"}


@pytest.mark.parametrize(("format", "media_type"), [
    ("gif", "image/gif"), ("webp", "image/webp"), ("mp4", "video/mp4"),
])
def test_edits_and_formats(client, clip, format, media_type):
    source = upload(client, clip).json()
    request = {
        "source_id": source["id"], **SETTINGS, "format": format, "speed": 2, "direction": "boomerang",
        "crop": {"x": 0.25, "y": 0, "width": 0.5, "height": 1}, "text": TEXT, "target_mb": 8,
    }
    assert client.post("/api/estimate", json=request).json()["size"] > 500
    job = wait(client, client.post("/api/jobs", json=request).json())
    assert (job["status"], job["name"], job["note"]) == ("done", f"clip.{format}", None)
    response = client.get(f"/api/jobs/{job['id']}/file")
    assert response.headers["content-type"] == media_type


def test_target_size_is_explained(client, clip):
    source = upload(client, clip).json()
    request = {"source_id": source["id"], **SETTINGS, "end": 4, "width": 640, "target_mb": 0.4}
    job = wait(client, client.post("/api/jobs", json=request).json())
    assert job["size"] <= 400_000
    assert "幅を640→" in job["note"]


def test_text_preview(client):
    response = client.get("/api/text", params={**TEXT, "width": 320, "height": 180})
    assert response.headers["content-type"] == "image/png"
    with Image.open(io.BytesIO(response.content)) as image:
        assert image.size == (320, 180)
        assert image.getbbox()[1] > 90
    for change in ({"width": 99999}, {"text": "あ" * 201}, {"position": "x"}):
        response = client.get("/api/text", params={**TEXT, "width": 320, "height": 180, **change})
        assert response.status_code in (400, 422)


def test_bad_crop(client, clip):
    source = upload(client, clip).json()
    crop = {"x": 0.9, "y": 0, "width": 0.5, "height": 1}
    response = client.post("/api/jobs", json={"source_id": source["id"], **SETTINGS, "crop": crop})
    assert response.status_code == 400
    assert "切り抜く範囲" in response.json()["message"]


def test_tools(client):
    tools = {tool["name"]: tool for tool in client.get("/api/tools").json()}
    assert tools["ffmpeg"]["required"] and tools["ffmpeg"]["version"]


def test_unexpected_error_is_explained(tmp_path, temp, monkeypatch):
    def fail(*_):
        raise RuntimeError("想定外")

    monkeypatch.setattr(jobs, "estimate_size", fail)
    app = create_app(tmp_path / "output", tmp_path / "no-dist")
    with TestClient(app, base_url="http://127.0.0.1", raise_server_exceptions=False) as client:
        client.app.state.workspace.source = jobs.Source("a", "a.mp4", tmp_path / "a" / "a.mp4", None, tmp_path / "a")
        response = client.post("/api/estimate", json={"source_id": "a", **SETTINGS})
        assert response.status_code == 500
        assert "もう一度試し" in response.json()["message"]


@pytest.fixture
def finished(client, clip):
    source = upload(client, clip, "旅行.mp4").json()
    return wait(client, client.post("/api/jobs", json={"source_id": source["id"], **SETTINGS}).json())


def test_rename_result(client, finished, tmp_path):
    def rename(name):
        return client.post(f"/api/jobs/{finished['id']}/rename", json={"name": name})

    folder = tmp_path / "output"
    renamed = rename("  海の 写真 v1.5 ").json()
    assert (renamed["name"], renamed["size"]) == ("海の 写真 v1.5.gif", finished["size"])
    assert [f.name for f in folder.iterdir()] == ["海の 写真 v1.5.gif"]
    # 変えた後も、表示とダウンロードが続けてできる
    assert len(client.get(f"/api/jobs/{finished['id']}/file").content) == finished["size"]
    assert client.get(f"/api/jobs/{finished['id']}").json()["path"] == str(folder / "海の 写真 v1.5.gif")

    assert rename("Sea.GIF").json()["name"] == "Sea.gif"  # 拡張子まで書いても二重にならない
    assert rename("sea").json()["name"] == "sea.gif"
    assert [f.name for f in folder.iterdir()] == ["sea.gif"]
    assert rename("sea").status_code == 200


@pytest.mark.parametrize("name", ["", " . ", ".gif", "a/b", "..\\外", "C:名前", "だめ?", "改\n行", "CON", "nul.txt", "あ" * 101])
def test_bad_names(client, finished, tmp_path, name):
    response = client.post(f"/api/jobs/{finished['id']}/rename", json={"name": name})
    assert response.status_code == 400 and response.json()["message"]
    assert [f.name for f in (tmp_path / "output").iterdir()] == ["旅行.gif"]
    assert len(list(tmp_path.glob("*.gif"))) == 0


def test_rename_never_overwrites(client, finished, tmp_path):
    other = tmp_path / "output" / "大事.gif"
    other.write_bytes(b"keep")
    response = client.post(f"/api/jobs/{finished['id']}/rename", json={"name": "大事"})
    assert response.status_code == 400 and "すでにあります" in response.json()["message"]
    assert other.read_bytes() == b"keep" and Path(finished["path"]).is_file()


def test_rename_while_in_use_or_gone(client, finished, monkeypatch):
    monkeypatch.setattr(jobs, "RENAME_WAIT_SECONDS", 0.2)
    url = f"/api/jobs/{finished['id']}/rename"
    with Path(finished["path"]).open("rb"):
        assert "使用中" in client.post(url, json={"name": "別名"}).json()["message"]
    assert client.post(url, json={"name": "別名"}).json()["name"] == "別名.gif"
    Path(finished["path"]).with_name("別名.gif").unlink()
    assert client.post(url, json={"name": "もう一度"}).status_code == 404


def test_preview_cannot_be_renamed(client, clip):
    source = upload(client, clip).json()
    job = wait(client, client.post(f"/api/sources/{source['id']}/preview").json())
    assert client.post(f"/api/jobs/{job['id']}/rename", json={"name": "x"}).status_code == 404
