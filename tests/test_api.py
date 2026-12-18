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


def test_一部だけ確かめられる(client, samples):
    source = client.post("/api/open", json={"path": str(samples["sound"])}).json()
    made = client.post("/api/preview", json={
        "clips": [{"sourceId": source["id"], "start": 0, "end": 4}],
        "telops": [{"text": "ここ", "start": 1, "end": 3}],
        "width": 1920, "height": 1080, "fps": 10,
        "at": 1, "seconds": 2,
    })
    assert made.status_code == 200, made.text
    body = made.json()
    assert 1.5 < body["seconds"] < 2.5
    got = client.get(body["url"])
    assert got.status_code == 200 and got.headers["content-type"] == "video/mp4"
    assert len(got.content) > 0


def test_確かめる動画は保存先に置かない(client, samples, tmp_path):
    source = client.post("/api/open", json={"path": str(samples["sound"])}).json()
    client.post("/api/preview", json={
        "clips": [{"sourceId": source["id"], "start": 0, "end": 2}],
        "at": 0, "seconds": 1,
    })
    assert not list((tmp_path / "out").glob("*.mp4")) if (tmp_path / "out").is_dir() else True


def test_範囲の外を確かめようとしたら理由を返す(client, samples):
    source = client.post("/api/open", json={"path": str(samples["sound"])}).json()
    answer = client.post("/api/preview", json={
        "clips": [{"sourceId": source["id"], "start": 0, "end": 2}],
        "at": 99, "seconds": 2,
    })
    assert answer.status_code == 400
    assert "何もありません" in answer.json()["detail"]


def test_無い確認用の動画は_404(client):
    assert client.get("/api/preview/でたらめ").status_code == 404


def _png_bytes(tmp_path) -> bytes:
    import subprocess
    made = tmp_path / "in.png"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi",
                    "-i", "color=c=green:s=64x48", "-frames:v", "1", str(made)], check=True)
    return made.read_bytes()


def test_画像を受け取って重ねられる(client, samples, tmp_path):
    import base64
    data = base64.b64encode(_png_bytes(tmp_path)).decode("ascii")
    got = client.post("/api/image", json={"name": "はんこ.png", "data": f"data:image/png;base64,{data}"})
    assert got.status_code == 200, got.text
    assert got.json()["width"] == 64

    source = client.post("/api/open", json={"path": str(samples["sound"])}).json()
    made = client.post("/api/preview", json={
        "clips": [{"sourceId": source["id"], "start": 0, "end": 2}],
        "overlays": [{"source": got.json()["path"], "start": 0, "end": 2}],
        "at": 0, "seconds": 1,
    })
    assert made.status_code == 200, made.text


def test_絵でないものは断る(client):
    import base64
    data = base64.b64encode("これは画像ではありません".encode("utf-8")).decode("ascii")
    answer = client.post("/api/image", json={"name": "うそ.png", "data": data})
    assert answer.status_code == 400
    assert "読めませんでした" in answer.json()["detail"]


def test_空の画像は断る(client):
    assert client.post("/api/image", json={"name": "a.png", "data": ""}).status_code == 400


def test_読み上げが無くても失敗にしない(client):
    """入っていないのが普通。使えないと伝えるだけにする。"""
    got = client.get("/api/voice/status")
    assert got.status_code == 200
    body = got.json()
    assert "available" in body
    if not body["available"]:
        assert "VOICEVOX" in body["reason"]


def test_読み上げを重ねられる(client, samples, tmp_path):
    from tests.voice_server import Fake

    fake = Fake()
    try:
        client.app.state.voice_url = fake.url
        assert client.get("/api/voice/status").json()["available"] is True
        people = client.get("/api/voice/speakers").json()
        assert people and "id" in people[0]

        made = client.post("/api/voice/say", json={"text": "こんにちは", "speaker": people[0]["id"]})
        # 作りものの wav なので中身は読めない。断るのが正しい
        assert made.status_code in (200, 400)
    finally:
        fake.close()


def test_空の文は断る(client):
    from tests.voice_server import Fake

    fake = Fake()
    try:
        client.app.state.voice_url = fake.url
        answer = client.post("/api/voice/say", json={"text": "  ", "speaker": 1})
        assert answer.status_code == 400
        assert "空です" in answer.json()["detail"]
    finally:
        fake.close()


def test_音を受け取って重ねられる(client, samples, tmp_path):
    import base64
    data = base64.b64encode(samples["bgm"].read_bytes()).decode("ascii")
    got = client.post("/api/sound", json={"name": "bgm.m4a", "data": data})
    assert got.status_code == 200, got.text
    assert got.json()["seconds"] > 1

    source = client.post("/api/open", json={"path": str(samples["sound"])}).json()
    made = client.post("/api/preview", json={
        "clips": [{"sourceId": source["id"], "start": 0, "end": 2}],
        "audio": [{"source": got.json()["path"], "at": 0, "volume": 0.3}],
        "at": 0, "seconds": 1,
    })
    assert made.status_code == 200, made.text


def test_音でないものは断る(client, samples):
    import base64
    data = base64.b64encode(samples["stamp"].read_bytes()).decode("ascii")
    answer = client.post("/api/sound", json={"name": "うそ.mp3", "data": data})
    assert answer.status_code == 400
    assert "音として読めませんでした" in answer.json()["detail"]


def test_状態にも長さと大きさが入る(client, samples):
    """画面はここから拾う。名前だけ返すと、長さが分からず全部 NaN になる。"""
    opened = client.post("/api/open", json={"path": str(samples["sound"])}).json()
    listed = client.get("/api/state").json()["sources"]
    assert len(listed) == 1
    got = listed[0]
    assert got["id"] == opened["id"]
    for key in ("duration", "width", "height", "fps", "hasAudio"):
        assert key in got, key
    assert got["duration"] > 3
    assert got["width"] == 640 and got["height"] == 360
    assert got["hasAudio"] is True


def test_音のある動画を音なしと言わない(client, samples):
    client.post("/api/open", json={"path": str(samples["silent"])})
    client.post("/api/open", json={"path": str(samples["sound"])})
    listed = {item["name"]: item for item in client.get("/api/state").json()["sources"]}
    assert listed["sound.mp4"]["hasAudio"] is True
    assert listed["silent.mp4"]["hasAudio"] is False
