"""画面からの呼び出し。

127.0.0.1 でも、ほかのサイトのページから叩かれ得る。断ることまで確かめる。
"""

import time

import pytest
from fastapi.testclient import TestClient

from backend.api.main import create_app


@pytest.fixture
def client(tmp_path):
    app = create_app(tmp_path / "out")
    # 本番と同じ名前で叩く。testserver のままだと、Host の検査に弾かれる
    with TestClient(app, base_url="http://127.0.0.1") as running:
        yield running


def test_開いて状態に出る(client, samples):
    opened = client.post("/api/open", json={"path": str(samples["sound"])}).json()
    assert opened["name"] == "sound.mp4"
    assert opened["duration"] > 3
    assert opened["hasAudio"] is True
    assert client.get("/api/state").json()["sources"][0]["id"] == opened["id"]


def test_同じ動画を二度開いても増えない(client, samples):
    first = client.post("/api/open", json={"path": str(samples["sound"])}).json()
    second = client.post("/api/open", json={"path": str(samples["sound"])}).json()
    assert first["id"] == second["id"]
    assert len(client.get("/api/state").json()["sources"]) == 1


def test_無い動画は理由を返す(client):
    answer = client.post("/api/open", json={"path": "どこにも無い.mp4"})
    assert answer.status_code == 400
    assert "見つかりません" in answer.json()["detail"]


def test_開いていない動画は指せない(client, samples):
    answer = client.post("/api/render", json={"clips": [{"sourceId": "でたらめ", "start": 0, "end": 1}]})
    assert answer.status_code == 400


def test_書き出せる(client, samples, tmp_path):
    source = client.post("/api/open", json={"path": str(samples["sound"])}).json()
    started = client.post("/api/render", json={
        "clips": [{"sourceId": source["id"], "start": 0, "end": 1}],
        "width": 320, "height": 180, "fps": 15, "name": "試し",
    }).json()
    assert started["state"] == "running"

    for _ in range(120):
        job = client.get("/api/state").json()["job"]
        if job["state"] != "running":
            break
        time.sleep(0.25)
    assert job["state"] == "done", job
    assert job["output"].endswith("試し.mp4")


def test_同じ名前は上書きしない(client, samples):
    source = client.post("/api/open", json={"path": str(samples["sound"])}).json()
    made = []
    for _ in range(2):
        client.post("/api/render", json={
            "clips": [{"sourceId": source["id"], "start": 0, "end": 0.5}],
            "width": 320, "height": 180, "fps": 15, "name": "同じ名前",
        })
        for _ in range(120):
            job = client.get("/api/state").json()["job"]
            if job["state"] != "running":
                break
            time.sleep(0.25)
        assert job["state"] == "done", job
        made.append(job["output"])
    assert made[0] != made[1], "前に作った分が消えない"


def test_ほかのサイトからは断る(client, samples):
    answer = client.post(
        "/api/open",
        json={"path": str(samples["sound"])},
        headers={"Origin": "https://evil.example"},
    )
    assert answer.status_code == 403


def test_別のホスト名でも断る(client):
    assert client.get("/api/state", headers={"Host": "evil.example"}).status_code == 403


def test_テロップ付きで書き出せる(client, samples):
    """画面から来た形のまま通るか。clips と違い、テロップは置き換えずにそのまま渡る。"""
    source = client.post("/api/open", json={"path": str(samples["sound"])}).json()
    client.post("/api/render", json={
        "clips": [{"sourceId": source["id"], "start": 0, "end": 1}],
        "telops": [{"text": "確認", "start": 0, "end": 1, "size": 32}],
        "width": 320, "height": 180, "fps": 10, "name": "テロップ付き",
    })
    for _ in range(160):
        job = client.get("/api/state").json()["job"]
        if job["state"] != "running":
            break
        time.sleep(0.25)
    assert job["state"] == "done", job


def test_テロップの指定が通らなければ書き出さない(client, samples):
    source = client.post("/api/open", json={"path": str(samples["sound"])}).json()
    answer = client.post("/api/render", json={
        "clips": [{"sourceId": source["id"], "start": 0, "end": 1}],
        "telops": [{"text": "", "start": 0, "end": 1}],
    })
    assert answer.status_code == 400
    assert "文字が空" in answer.json()["detail"]
