"""読み上げ（VOICEVOX）につなぐ所。

同梱はしない。利用者が自分で入れて動かしているものにつなぐだけなので、
「動いていないとき」の振る舞いがいちばん大事になる。
"""

import pytest

from backend.core.errors import EditorError
from backend.core.voice import MAX_TEXT, say, speakers, status
from tests.voice_server import Fake


@pytest.fixture
def fake():
    running = Fake()
    try:
        yield running
    finally:
        running.close()


class Test動いていないとき:
    def test_失敗ではなく_使えないと答える(self):
        # 誰も居ない番号。つながらないのが正しい
        got = status("http://127.0.0.1:1")
        assert got["available"] is False
        assert "VOICEVOX" in got["reason"]
        assert "入れて" in got["reason"], "入っていないことと、入れ方を伝える"

    def test_読み上げようとしたら理由を言う(self, tmp_path):
        with pytest.raises(EditorError) as e:
            say("あ", 1, tmp_path / "a.wav", base="http://127.0.0.1:1")
        assert "つながりません" in str(e.value)


class Test外へは出さない:
    @pytest.mark.parametrize("url", [
        "http://example.com:50021",
        "https://voicevox.example/",
        "ftp://127.0.0.1/",
        "",
    ])
    def test_自分の_PC_の外は断る(self, url):
        """読み上げる文をそのまま送るので、外へ向けられると中身が漏れる。"""
        assert status(url)["available"] is False
        with pytest.raises(EditorError) as e:
            speakers(url)
        assert "自分の PC の中" in str(e.value)

    def test_localhost_は通す(self, fake):
        assert status(fake.url.replace("127.0.0.1", "localhost"))["available"] is True


class Test動いているとき:
    def test_使えると答える(self, fake):
        got = status(fake.url)
        assert got["available"] is True and got["version"] == "0.0.0-test"

    def test_話し手を一覧にする(self, fake):
        found = speakers(fake.url)
        assert len(found) == 3, "人ごとではなく、話し方ごとに並べる"
        assert found[0]["name"] == "だれか（ふつう）"
        assert {item["id"] for item in found} == {1, 2, 3}

    def test_読み上げて_wav_にする(self, fake, tmp_path):
        made = say("こんにちは", 2, tmp_path / "voice.wav", base=fake.url)
        assert made.is_file() and made.read_bytes().startswith(b"RIFF")
        assert fake.asked[-1] == {"text": "こんにちは", "speaker": "2"}

    def test_速さを変えられる(self, fake, tmp_path):
        say("あ", 1, tmp_path / "a.wav", base=fake.url, speed=1.4)
        assert fake.recipes[-1]["speedScale"] == 1.4

    def test_速さを変えないなら触らない(self, fake, tmp_path):
        say("あ", 1, tmp_path / "a.wav", base=fake.url)
        assert fake.recipes[-1]["speedScale"] == 1.0

    def test_空の文は送る前に断る(self, fake, tmp_path):
        with pytest.raises(EditorError) as e:
            say("   ", 1, tmp_path / "a.wav", base=fake.url)
        assert "空です" in str(e.value)
        assert fake.asked == []

    def test_長すぎる文は送る前に断る(self, fake, tmp_path):
        with pytest.raises(EditorError) as e:
            say("あ" * (MAX_TEXT + 1), 1, tmp_path / "a.wav", base=fake.url)
        assert "長すぎます" in str(e.value)
        assert fake.asked == []
