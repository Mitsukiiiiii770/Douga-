"""書き出しの組み立てと、実際の書き出し。

引数の形だけ見ても「通る」ことは分からないので、本物の ffmpeg で
1 本に書き出すところまで確かめる。
"""

from pathlib import Path

import pytest

from backend.core.models import timeline_from
from backend.core.probe import probe
from backend.core.render import build_args, render


def infos_for(timeline):
    return {clip.source: probe(clip.source) for clip in timeline.clips}


def test_切り出しは_i_より前に置かない(samples):
    """trim で切る。-ss を使うと切り抜きごとの入力が増やせない。"""
    timeline = timeline_from({"clips": [{"source": str(samples["sound"]), "start": 1, "end": 2}]})
    args = build_args(timeline, Path("out.mp4"), infos_for(timeline))
    graph = args[args.index("-filter_complex") + 1]
    assert "trim=start=1:end=2" in graph
    assert "setpts=PTS-STARTPTS" in graph


def test_同じ動画は一度しか読み込まない(samples):
    timeline = timeline_from({"clips": [
        {"source": str(samples["sound"]), "start": 0, "end": 1},
        {"source": str(samples["sound"]), "start": 2, "end": 3},
    ]})
    args = build_args(timeline, Path("out.mp4"), infos_for(timeline))
    assert args.count(str(samples["sound"])) == 1


def test_音の無い動画には無音を当てる(samples):
    timeline = timeline_from({"clips": [{"source": str(samples["silent"]), "start": 0, "end": 1}]})
    args = build_args(timeline, Path("out.mp4"), infos_for(timeline))
    assert "anullsrc" in " ".join(args)
    graph = args[args.index("-filter_complex") + 1]
    # 無音は元の動画ではなく、最後に足した入力から取る
    assert "[1:a]atrim=duration=1" in graph


def test_端は切らずに余白で揃える(samples):
    """勝手に切ると、縦の動画をつないだときに人の顔が切れる。"""
    timeline = timeline_from({"clips": [{"source": str(samples["portrait"]), "start": 0, "end": 1}]})
    graph = build_args(timeline, Path("out.mp4"), infos_for(timeline))[
        build_args(timeline, Path("out.mp4"), infos_for(timeline)).index("-filter_complex") + 1
    ]
    assert "force_original_aspect_ratio=decrease" in graph
    assert "pad=" in graph
    assert "crop=" not in graph


def test_つなぐ数が合っている(samples):
    timeline = timeline_from({"clips": [
        {"source": str(samples["sound"]), "start": 0, "end": 1},
        {"source": str(samples["silent"]), "start": 0, "end": 1},
        {"source": str(samples["portrait"]), "start": 0, "end": 1},
    ]})
    args = build_args(timeline, Path("out.mp4"), infos_for(timeline))
    graph = args[args.index("-filter_complex") + 1]
    assert "concat=n=3:v=1:a=1[v][a]" in graph


def test_音量を変えられる(samples):
    timeline = timeline_from({"clips": [
        {"source": str(samples["sound"]), "start": 0, "end": 1, "volume": 0.25},
    ]})
    graph = build_args(timeline, Path("out.mp4"), infos_for(timeline))[
        build_args(timeline, Path("out.mp4"), infos_for(timeline)).index("-filter_complex") + 1
    ]
    assert "volume=0.25" in graph


def test_本当に書き出せる(samples, tmp_path):
    """音のある動画・無い動画・縦の動画を混ぜてつなぐ。"""
    timeline = timeline_from({
        "clips": [
            {"source": str(samples["sound"]), "start": 0.5, "end": 1.5},
            {"source": str(samples["silent"]), "start": 0, "end": 1},
            {"source": str(samples["portrait"]), "start": 0, "end": 1},
        ],
        "width": 640,
        "height": 360,
        "fps": 30,
    })
    seen: list[float] = []
    out = render(timeline, tmp_path / "out.mp4", on_progress=seen.append)

    assert out.is_file() and out.stat().st_size > 0
    made = probe(out)
    assert (made.width, made.height) == (640, 360)
    assert made.has_audio, "音の無い動画が混ざっていても、音のある 1 本になる"
    assert 2.5 < made.duration < 3.5, made.duration
    assert seen and max(seen) > 50, "進み具合が届く"


def test_長さを超える開始位置は断る(samples, tmp_path):
    timeline = timeline_from({"clips": [
        {"source": str(samples["sound"]), "start": 99, "end": 100},
    ]})
    with pytest.raises(Exception) as e:
        render(timeline, tmp_path / "out.mp4")
    assert "超えています" in str(e.value)


def test_中身が壊れた画像は断る(tmp_path):
    """ffprobe は拡張子から推測するので、中身が壊れていても成功を返すことがある。"""
    broken = tmp_path / "こわれた.png"
    broken.write_text("これは画像ではありません", encoding="utf-8")
    with pytest.raises(Exception) as e:
        probe(broken)
    assert "読み取れませんでした" in str(e.value)
