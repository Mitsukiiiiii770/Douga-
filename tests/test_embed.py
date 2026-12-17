"""Douga の中で動くときのやり取り。

約束（integration/README.md）どおりに喋れているかを、実際に起動して確かめる。
ここが崩れると、Douga 側は「起動の途中で止まりました」としか出せない。
"""

import json
import subprocess
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


class Embed:
    """Douga と同じやり方で動かす。標準入出力に 1 行 1 件の JSON。"""

    def __init__(self, output_dir: Path) -> None:
        self.process = subprocess.Popen(
            [sys.executable, "-X", "utf8", "-m", "backend.embed", "--output-dir", str(output_dir)],
            cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )

    def send(self, **message) -> None:
        assert self.process.stdin
        self.process.stdin.write((json.dumps(message) + "\n").encode("utf-8"))
        self.process.stdin.flush()

    def wait_for(self, event: str, timeout: float = 60) -> dict:
        limit = time.monotonic() + timeout
        assert self.process.stdout
        while time.monotonic() < limit:
            line = self.process.stdout.readline()
            if not line:
                break
            try:
                message = json.loads(line)
            except ValueError:
                continue
            if message.get("event") == event:
                return message
        raise AssertionError(f"{event} が来ませんでした: {self._stderr()}")

    def _stderr(self) -> str:
        assert self.process.stderr
        self.process.stderr.close()
        return ""

    def close(self) -> None:
        if self.process.poll() is None:
            assert self.process.stdin
            self.process.stdin.close()
        self.process.wait(timeout=20)


@pytest.fixture
def embed(tmp_path):
    running = Embed(tmp_path / "out")
    try:
        yield running
    finally:
        running.close()


def test_起動を知らせる(embed):
    from backend.version import PROTOCOL, VERSION

    ready = embed.wait_for("ready")
    assert ready["protocol"] == PROTOCOL
    assert ready["version"] == VERSION
    assert ready["url"].startswith("http://127.0.0.1:"), "この PC の中だけで待ち受ける"


def test_動画を開ける(embed, samples):
    embed.wait_for("ready")
    embed.send(command="open", id=1, path=str(samples["sound"]))
    opened = embed.wait_for("opened")
    assert opened["id"] == 1
    assert "#source=" in opened["url"]


def test_開けない理由が届く(embed):
    embed.wait_for("ready")
    embed.send(command="open", id=7, path="どこにも無い.mp4")
    failed = embed.wait_for("failed")
    assert failed["id"] == 7
    assert "見つかりません" in failed["message"]


def test_知らない指示は断るだけで止まらない(embed, samples):
    embed.wait_for("ready")
    embed.send(command="まだ無い操作", id=9)
    assert "ない操作" in embed.wait_for("failed")["message"]
    # 続けて使える
    embed.send(command="open", id=10, path=str(samples["sound"]))
    assert embed.wait_for("opened")["id"] == 10


def test_壊れた行では止まらない(embed, samples):
    embed.wait_for("ready")
    assert embed.process.stdin
    embed.process.stdin.write("{これは JSON ではない\n\n".encode("utf-8"))
    embed.process.stdin.flush()
    embed.send(command="open", id=11, path=str(samples["sound"]))
    assert embed.wait_for("opened")["id"] == 11


def test_標準入力を閉じたら終わる(tmp_path, samples):
    running = Embed(tmp_path / "out")
    running.wait_for("ready")
    assert running.process.stdin
    running.process.stdin.close()
    # Douga は数秒で終わることを当てにしている
    assert running.process.wait(timeout=20) == 0
