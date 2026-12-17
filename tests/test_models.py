"""組み立ての指定の確かめ方。

ここが緩むと、ffmpeg に渡してから落ちる。利用者には何が悪かったのか分からない。
"""

import pytest

from backend.core.errors import BadTimeline
from backend.core.models import MAX_CLIPS, timeline_from


def one(**over) -> dict:
    return {"clips": [{"source": "a.mp4", "start": 0, "end": 1} | over]}


def test_読み取れる():
    timeline = timeline_from({"clips": [{"source": "a.mp4", "start": 1.5, "end": 4}]})
    assert timeline.clips[0].seconds == 2.5
    assert (timeline.width, timeline.height, timeline.fps) == (1280, 720, 30)


def test_既定より細かい指定も通る():
    timeline = timeline_from({**one(), "width": 1920, "height": 1080, "fps": 60})
    assert (timeline.width, timeline.height, timeline.fps) == (1920, 1080, 60)


def test_大きさは偶数に倒す():
    # mp4 は幅も高さも偶数でないと書き出せない
    timeline = timeline_from({**one(), "width": 641, "height": 361})
    assert (timeline.width, timeline.height) == (640, 360)


@pytest.mark.parametrize(
    "data, 言葉",
    [
        ({}, "書き出すもの"),
        ({"clips": []}, "書き出すもの"),
        ({"clips": [{"start": 0, "end": 1}]}, "元の動画"),
        (one(start=2, end=1), "長さが 0"),
        (one(start=1, end=1), "長さが 0"),
        (one(start="あ"), "数字でない"),
        ({**one(), "width": 1}, "横幅"),
        ({**one(), "fps": 999}, "1 秒あたりの枚数"),
        (one(volume=99), "音量"),
    ],
)
def test_通らない指定は理由を言う(data, 言葉):
    with pytest.raises(BadTimeline) as e:
        timeline_from(data)
    assert 言葉 in str(e.value)


def test_並べすぎは断る():
    many = {"clips": [{"source": "a.mp4", "start": 0, "end": 1}] * (MAX_CLIPS + 1)}
    with pytest.raises(BadTimeline):
        timeline_from(many)


def test_全体の長さ():
    timeline = timeline_from({"clips": [
        {"source": "a.mp4", "start": 0, "end": 2},
        {"source": "b.mp4", "start": 5, "end": 8},
    ]})
    assert timeline.seconds == 5
