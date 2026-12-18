"""一部分だけ取り出す。

ここがずれると、確かめたい所に何も出ない、あるいは別の所が出る。
「確かめるための機能が当てにならない」のは、無いより悪い。
"""

import pytest

from backend.core.cut import MAX_SECONDS, cut
from backend.core.errors import BadTimeline
from backend.core.models import timeline_from


def built(**over):
    return timeline_from({
        "clips": [
            {"source": "a.mp4", "start": 10, "end": 14},   # 全体の 0〜4 秒
            {"source": "b.mp4", "start": 0, "end": 6},     # 全体の 4〜10 秒
        ],
        **over,
    })


class Test切り抜き:
    def test_1_つ目の中だけ(self):
        got = cut(built(), 1, 2)
        assert len(got.clips) == 1
        assert (got.clips[0].start, got.clips[0].end) == (11, 13), "元の動画の時刻に直す"

    def test_またぐと両方拾う(self):
        got = cut(built(), 3, 2)
        assert [(c.start, c.end) for c in got.clips] == [(13, 14), (0, 1)]

    def test_2_つ目の中だけ(self):
        got = cut(built(), 5, 2)
        assert len(got.clips) == 1 and (got.clips[0].start, got.clips[0].end) == (1, 3)

    def test_末尾を越えても残りだけ返す(self):
        got = cut(built(), 9, 5)
        assert len(got.clips) == 1 and got.seconds == 1

    def test_範囲の外は断る(self):
        with pytest.raises(BadTimeline) as e:
            cut(built(), 99, 2)
        assert "何もありません" in str(e.value)

    def test_長さ_0_は断る(self):
        with pytest.raises(BadTimeline):
            cut(built(), 0, 0)

    def test_長すぎる指定は上限で止める(self):
        assert cut(built(), 0, 999).seconds == min(MAX_SECONDS, 10)

    def test_書き出す形は引き継ぐ(self):
        got = cut(built(width=1920, height=1080, fps=60), 1, 1)
        assert (got.width, got.height, got.fps) == (1920, 1080, 60)

    def test_元の組み立ては変わらない(self):
        timeline = built()
        cut(timeline, 3, 2)
        assert (timeline.clips[0].start, timeline.clips[0].end) == (10, 14)


class Testテロップと画像:
    def telops(self, *ranges):
        return built(telops=[
            {"text": f"{n}", "start": s, "end": e} for n, (s, e) in enumerate(ranges)
        ])

    def test_先頭が_0_になるようにずらす(self):
        got = cut(self.telops((5, 7)), 4, 4)
        assert (got.telops[0].start, got.telops[0].end) == (1, 3)

    def test_はみ出す分は切り詰める(self):
        got = cut(self.telops((0, 10)), 4, 2)
        assert (got.telops[0].start, got.telops[0].end) == (0, 2)

    def test_範囲の外は落とす(self):
        got = cut(self.telops((0, 1), (8, 9)), 4, 2)
        assert got.telops == []

    def test_中身はそのまま持ち越す(self):
        got = cut(built(telops=[{"text": "あ", "start": 0, "end": 5, "size": 72}]), 1, 2)
        assert got.telops[0].text == "あ" and got.telops[0].size == 72

    def test_画像も同じようにずらす(self):
        got = cut(built(overlays=[{"source": "x.png", "start": 5, "end": 7}]), 4, 4)
        assert (got.overlays[0].start, got.overlays[0].end) == (1, 3)

    def test_端で接しているだけなら落とす(self):
        got = cut(self.telops((2, 4)), 4, 2)
        assert got.telops == [], "終わりと始まりが同じなら、出ていない"


class Test口パク:
    def built(self, **over):
        return timeline_from({
            "clips": [{"source": "a.mp4", "start": 0, "end": 10}],
            "audio": [
                {"source": "声1.wav", "at": 0, "start": 0, "end": 2},
                {"source": "声2.wav", "at": 6, "start": 0, "end": 2},
            ],
            "mouths": [
                {"images": ["閉.png", "開.png"], "audio": 0},
                {"images": ["閉2.png", "開2.png"], "audio": 1},
            ],
            **over,
        })

    def test_残った音に付いたまま(self):
        """音が落ちると番号がずれる。覚えずに詰めると、別の音に付いてしまう。"""
        got = cut(self.built(), 5, 4)
        assert len(got.audio) == 1, "1 つ目の声は範囲の外"
        assert len(got.mouths) == 1
        assert got.mouths[0].audio == 0, "詰めた後の番号を指す"
        assert got.mouths[0].images[0].name == "閉2.png", "2 人目の口パクが残る"

    def test_音が全部残れば番号も変わらない(self):
        got = cut(self.built(), 0, 10)
        assert [m.audio for m in got.mouths] == [0, 1]

    def test_音が落ちれば口パクも落ちる(self):
        got = cut(self.built(), 0, 3)
        assert len(got.mouths) == 1 and got.mouths[0].audio == 0
