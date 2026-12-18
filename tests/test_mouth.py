"""読み上げに合わせた口パク。

1 コマずつ出し分けると、filter の指定が数千個になって ffmpeg が組み立て
られない。まとめ方が肝なので、そこを厚く見る。
"""

import hashlib
import subprocess

import pytest

from backend.core.errors import BadTimeline, EditorError
from backend.core.models import timeline_from
from backend.core.mouth import (
    FLOOR_DB, MAX_SEGMENTS, MIN_SEGMENT, RATE, MouthSet, levels, pick, segments, to_overlays,
)
from backend.core.render import render


def frame_at(path, seconds, out) -> bytes:
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-ss", str(seconds),
                    "-i", str(path), "-frames:v", "1", str(out)], check=True)
    return hashlib.sha256(out.read_bytes()).digest()


class Test何枚目を選ぶか:
    def test_静かなら閉じ(self):
        assert pick(-60, 3, -50, -10) == 0

    def test_床ちょうども閉じ(self):
        assert pick(-50, 3, -50, -10) == 0

    def test_少しでも鳴れば開く(self):
        assert pick(-49, 3, -50, -10) >= 1, "0 は閉じに取っておく"

    def test_大きいほど開く(self):
        assert pick(-12, 5, -50, -10) > pick(-40, 5, -50, -10)

    def test_上限を超えても外に出ない(self):
        assert pick(999, 3, -50, -10) == 2

    def test_1_枚しかなければ常に_0(self):
        assert pick(0, 1, -50, -10) == 0


class Testまとめ方:
    def test_同じ絵が続くところはまとめる(self):
        made = segments([-60] * 30, 2, rate=RATE)
        assert made == [(0.0, 1.0, 0)]

    def test_変わるところで切る(self):
        made = segments([-60] * 15 + [-5] * 15, 2, rate=RATE)
        assert len(made) == 2
        assert made[0][2] == 0 and made[1][2] == 1

    def test_短すぎるものは隣に吸収する(self):
        """1 コマだけ口が開くと、ばたついて見える。"""
        values = [-60] * 15 + [-5] + [-60] * 15
        made = segments(values, 2, rate=RATE)
        assert all(end - start >= MIN_SEGMENT - 0.001 for start, end, _ in made), made

    def test_数が増えすぎない(self):
        """1 コマずつ出し分けると filter が組み立てられない。"""
        values = [-60 if n % 2 else -5 for n in range(4000)]
        assert len(segments(values, 2, rate=RATE)) <= MAX_SEGMENTS

    def test_時刻が続いている(self):
        made = segments([-60] * 10 + [-5] * 10 + [-60] * 10, 2, rate=RATE)
        for before, after in zip(made, made[1:]):
            assert before[1] == pytest.approx(after[0]), made

    def test_空なら空(self):
        assert segments([], 2) == []

    def test_小さい声でも口が動く(self):
        """小さく録れた声でも、静かな所では口が閉じる。"""
        静か = [-45] * 10 + [-36] * 10
        assert {shape for _, _, shape in segments(静か, 2, rate=RATE)} == {0, 1}

    def test_一定の音なら開いたまま(self):
        """その音に合わせて床を取り直すと、一定の音で閉じたままになってしまう。"""
        assert {shape for _, _, shape in segments([-21] * 30, 2, rate=RATE)} == {1}

    def test_ずっと無音なら開かない(self):
        assert {shape for _, _, shape in segments([FLOOR_DB - 5] * 30, 3, rate=RATE)} == {0}


class Test重ねる画像に変える:
    def test_置く位置のぶんだけずらす(self):
        mouth = MouthSet(images=["a.png", "b.png"])
        made = to_overlays(mouth, 5.0, [(0.0, 1.0, 1)])
        assert (made[0].start, made[0].end) == (5.0, 6.0)

    def test_絵を選ぶ(self):
        mouth = MouthSet(images=["閉.png", "開.png"])
        made = to_overlays(mouth, 0, [(0, 1, 0), (1, 2, 1)])
        assert [x.source.name for x in made] == ["閉.png", "開.png"]

    def test_足りない番号は最後の絵にする(self):
        mouth = MouthSet(images=["a.png", "b.png"])
        assert to_overlays(mouth, 0, [(0, 1, 9)])[0].source.name == "b.png"

    def test_置き方を引き継ぐ(self):
        mouth = MouthSet(images=["a.png", "b.png"], x=0.2, width=0.4, anchor="bottom-left")
        made = to_overlays(mouth, 0, [(0, 1, 1)])[0]
        assert (made.x, made.width, made.anchor) == (0.2, 0.4, "bottom-left")


class Test指定の確かめ:
    def one(self, **over):
        return {
            "clips": [{"source": "a.mp4", "start": 0, "end": 5}],
            "audio": [{"source": "v.wav", "at": 0}],
            "mouths": [{"images": ["a.png", "b.png"], "audio": 0} | over],
        }

    def test_読み取れる(self):
        timeline = timeline_from(self.one(width=0.5))
        assert len(timeline.mouths[0].images) == 2
        assert timeline.mouths[0].width == 0.5

    @pytest.mark.parametrize(
        "over, 言葉",
        [
            ({"images": ["a.png"]}, "絵が足りません"),
            ({"images": []}, "絵が足りません"),
            ({"images": ["a.png"] * 11}, "多すぎます"),
            ({"audio": 9}, "合わせる音が見つかりません"),
            ({"anchor": "ななめ"}, "置き方"),
            ({"width": 0}, "大きさ"),
        ],
    )
    def test_通らない指定は理由を言う(self, over, 言葉):
        with pytest.raises(BadTimeline) as e:
            timeline_from(self.one(**over))
        assert 言葉 in str(e.value)


class Test本物の音で:
    def test_大きさを取り出せる(self, samples):
        values = levels(samples["talk"])
        assert len(values) > 50, "3 秒ぶん取れる"
        # 1〜2 秒の間だけ静かにしてある
        静か = values[int(1.2 * RATE)]
        にぎやか = values[int(0.3 * RATE)]
        assert にぎやか > 静か + 10, (にぎやか, 静か)

    def test_しゃべっている間だけ口が開く(self, samples):
        made = segments(levels(samples["talk"]), 2)
        開き = [(s, e) for s, e, shape in made if shape == 1]
        assert 開き, made
        # 1〜2 秒の静かな所は閉じている
        assert not any(s < 1.6 < e for s, e in 開き), made

    def test_書き出すと絵が変わる(self, samples, tmp_path):
        out = render(timeline_from({
            "clips": [{"source": str(samples["silent"]), "start": 0, "end": 3}],
            "audio": [{"source": str(samples["talk"]), "at": 0}],
            "mouths": [{
                "images": [str(samples["mouth0"]), str(samples["mouth1"])],
                "audio": 0, "x": 0.5, "y": 0.5, "anchor": "middle",
            }],
            "width": 320, "height": 180, "fps": 10,
        }), tmp_path / "lip.mp4")
        しゃべり = frame_at(out, 0.4, tmp_path / "a.png")
        静か = frame_at(out, 1.5, tmp_path / "b.png")
        assert しゃべり != 静か, "口が差し替わっている"

    def test_絵が無ければ書き出す前に断る(self, samples, tmp_path):
        timeline = timeline_from({
            "clips": [{"source": str(samples["silent"]), "start": 0, "end": 1}],
            "audio": [{"source": str(samples["talk"]), "at": 0}],
            "mouths": [{"images": ["無い1.png", "無い2.png"], "audio": 0}],
        })
        with pytest.raises(EditorError) as e:
            render(timeline, tmp_path / "x.mp4")
        assert "口の絵が見つかりません" in str(e.value)
