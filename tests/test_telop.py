"""テロップ（ASS 字幕）の組み立てと、実際に描かれるか。

ASS は書き方を間違えても ffmpeg が黙って通す。字が出ないだけで
失敗にはならないので、引数の形だけ見ても確かめたことにならない。
本物の ffmpeg で書き出して、絵が変わったかで見る。
"""

import hashlib
import subprocess

import pytest

from backend.core.errors import BadTimeline
from backend.core.models import timeline_from
from backend.core.probe import probe
from backend.core.render import render
from backend.core.telop import Telop, ass_color, ass_time, build_ass, escape_text


def frame_at(path, seconds: float, out) -> bytes:
    """その時刻の 1 枚を取り出す。"""
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-ss", str(seconds), "-i", str(path),
         "-frames:v", "1", str(out)],
        check=True,
    )
    return hashlib.sha256(out.read_bytes()).digest()


class Test時刻:
    def test_先頭(self):
        assert ass_time(0) == "0:00:00.00"

    def test_1_100_秒まで出す(self):
        assert ass_time(1.5) == "0:00:01.50"

    def test_分と時に繰り上がる(self):
        assert ass_time(3661.25) == "1:01:01.25"

    def test_負の値は先頭にする(self):
        assert ass_time(-5) == "0:00:00.00"


class Test色:
    def test_並びが逆になる(self):
        # ASS は &HAABBGGRR。赤を入れると、末尾に FF が来る
        assert ass_color("#ff0000") == "&H000000FF"

    def test_青(self):
        assert ass_color("#0000ff") == "&H00FF0000"

    def test_白(self):
        assert ass_color("#ffffff") == "&H00FFFFFF"

    def test_読めない値は白にする(self):
        assert ass_color("まっか") == "&H00FFFFFF"
        assert ass_color(None) == "&H00FFFFFF"


class Test本文:
    def test_改行は_N_にする(self):
        assert escape_text("上\n下") == "上\\N下"

    def test_波かっこを逃がす(self):
        # { } は書式の指定。そのまま書くと、そこから先の文字が消える
        assert escape_text("{めも}") == "\\{めも\\}"

    def test_逆斜線を逃がす(self):
        assert escape_text("a\\b") == "a\\\\b"

    def test_制御文字は落とす(self):
        assert escape_text("あ\x00い\x07") == "あい"

    def test_改行コードの違いを吸収する(self):
        assert escape_text("a\r\nb\rc") == "a\\Nb\\Nc"


class Test組み立て:
    def test_画面の大きさに合わせる(self):
        ass = build_ass([Telop(text="あ", start=0, end=1)], 1920, 1080)
        assert "PlayResX: 1920" in ass and "PlayResY: 1080" in ass

    def test_件数ぶん並ぶ(self):
        items = [Telop(text=f"{n}", start=n, end=n + 1) for n in range(3)]
        assert build_ass(items, 640, 360).count("Dialogue:") == 3

    def test_1_件ごとの見た目が入る(self):
        ass = build_ass(
            [Telop(text="あ", start=0, end=1, size=72, color="#ff0000", align="top", outline=5)],
            640, 360,
        )
        assert "\\fs72" in ass and "\\c&H000000FF" in ass
        assert "\\an8" in ass, "top は上段"
        assert "\\bord5" in ass

    def test_時刻が入る(self):
        ass = build_ass([Telop(text="あ", start=1.5, end=2.25)], 640, 360)
        assert "0:00:01.50,0:00:02.25" in ass

    def test_空でも壊れない(self):
        assert "[Events]" in build_ass([], 640, 360)


class Test指定の確かめ:
    def one(self, **over):
        return {
            "clips": [{"source": "a.mp4", "start": 0, "end": 5}],
            "telops": [{"text": "あ", "start": 0, "end": 1} | over],
        }

    def test_読み取れる(self):
        timeline = timeline_from(self.one(size=60, color="#112233"))
        assert timeline.telops[0].size == 60
        assert timeline.telops[0].color == "#112233"

    def test_無くてもよい(self):
        assert timeline_from({"clips": [{"source": "a.mp4", "start": 0, "end": 1}]}).telops == []

    @pytest.mark.parametrize(
        "over, 言葉",
        [
            ({"text": "  "}, "文字が空"),
            ({"text": "あ" * 999}, "長すぎます"),
            ({"start": 2, "end": 1}, "長さが 0"),
            ({"align": "ななめ"}, "位置の指定"),
            ({"color": "まっか"}, "#rrggbb"),
            ({"size": 9999}, "文字の大きさ"),
            ({"outline": -1}, "縁の太さ"),
        ],
    )
    def test_通らない指定は理由を言う(self, over, 言葉):
        with pytest.raises(BadTimeline) as e:
            timeline_from(self.one(**over))
        assert 言葉 in str(e.value)


class Test実際に描かれるか:
    def test_出ている所と出ていない所で絵が変わる(self, samples, tmp_path):
        """ASS は書き方を間違えても ffmpeg は成功を返す。字が出たことまで見る。"""
        timeline = timeline_from({
            "clips": [{"source": str(samples["sound"]), "start": 0, "end": 3}],
            "telops": [{"text": "テロップの確認", "start": 0, "end": 1, "size": 40}],
            "width": 320, "height": 180, "fps": 10,
        })
        out = render(timeline, tmp_path / "telop.mp4")
        assert probe(out).duration > 2.5

        出ている = frame_at(out, 0.5, tmp_path / "a.png")
        出ていない = frame_at(out, 2.0, tmp_path / "b.png")
        assert 出ている != 出ていない, "指定した時間だけ出ている"

    def test_テロップの有無で絵が変わる(self, samples, tmp_path):
        base = {
            "clips": [{"source": str(samples["silent"]), "start": 0, "end": 2}],
            "width": 320, "height": 180, "fps": 10,
        }
        無し = render(timeline_from(base), tmp_path / "plain.mp4")
        有り = render(
            timeline_from({**base, "telops": [{"text": "あいうえお", "start": 0, "end": 2}]}),
            tmp_path / "with.mp4",
        )
        assert frame_at(無し, 1.0, tmp_path / "c.png") != frame_at(有り, 1.0, tmp_path / "d.png")

    def test_波かっこを含む文でも書き出せる(self, samples, tmp_path):
        """逃がし方を間違えると、そこから先が消えるか ffmpeg が止まる。"""
        timeline = timeline_from({
            "clips": [{"source": str(samples["silent"]), "start": 0, "end": 1}],
            "telops": [{"text": "{注意}\n2 行目", "start": 0, "end": 1}],
            "width": 320, "height": 180, "fps": 10,
        })
        assert render(timeline, tmp_path / "brace.mp4").is_file()
