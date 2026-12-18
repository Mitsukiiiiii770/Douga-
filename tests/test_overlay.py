"""画像の重ね。

置き場所と大きさは割合で持つ。画素で持つと、書き出す大きさを変えた
とたんに全部ずれる。1280x720 で合わせたものが 1920x1080 で崩れるのでは
作り直しになるので、そこを確かめる。
"""

import hashlib
import subprocess

import pytest

from backend.core.errors import BadTimeline, EditorError
from backend.core.models import timeline_from
from backend.core.overlay import Overlay, position
from backend.core.probe import probe
from backend.core.render import build_args, render


def frame_at(path, seconds: float, out) -> bytes:
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-ss", str(seconds), "-i", str(path),
         "-frames:v", "1", str(out)],
        check=True,
    )
    return hashlib.sha256(out.read_bytes()).digest()


class Test置き場所:
    def test_真ん中は中心を合わせる(self):
        left, top = position("middle", 0.5, 0.5)
        assert left == "main_w*0.5-overlay_w/2"
        assert top == "main_h*0.5-overlay_h/2"

    def test_左上は角を合わせる(self):
        assert position("top-left", 0, 0) == ("main_w*0", "main_h*0")

    def test_右下は反対の角を合わせる(self):
        left, top = position("bottom-right", 1, 1)
        assert left == "main_w*1-overlay_w"
        assert top == "main_h*1-overlay_h"

    def test_画素ではなく式で書く(self):
        """書き出す大きさが変わっても、同じ割合の所に出るようにする。"""
        left, top = position("middle", 0.25, 0.75)
        assert "main_w" in left and "main_h" in top

    def test_知らない指定は真ん中にする(self):
        assert position("ななめ", 0.5, 0.5) == position("middle", 0.5, 0.5)


class Test組み立て:
    def one(self, samples, **over):
        return timeline_from({
            "clips": [{"source": str(samples["silent"]), "start": 0, "end": 2}],
            "overlays": [{"source": str(samples["stamp"]), "start": 0, "end": 2} | over],
            "width": 640, "height": 360, "fps": 10,
        })

    def graph(self, timeline, samples):
        from backend.core.probe import probe as look

        infos = {clip.source: look(clip.source) for clip in timeline.clips}
        # テロップのファイル名は render() が決める。ここでは同じものを渡す
        telop_file = "telop.ass" if timeline.telops else None
        args = build_args(timeline, "out.mp4", infos, telop_file=telop_file)
        return args, args[args.index("-filter_complex") + 1]

    def test_続けて出す(self, samples):
        args, _ = self.graph(self.one(samples), samples)
        assert "-loop" in args, "1 枚きりだと 1 コマで終わる"

    def test_出す時間を区切る(self, samples):
        _, graph = self.graph(self.one(samples, start=1, end=2), samples)
        assert "enable='between(t,1,2)'" in graph

    def test_大きさは書き出す幅の割合(self, samples):
        _, graph = self.graph(self.one(samples, width=0.5), samples)
        assert "scale=320:-2" in graph, "640 の半分"

    def test_高さは偶数にする(self, samples):
        """-1 だと奇数になることがあり、mp4 に書き出せなくなる。"""
        _, graph = self.graph(self.one(samples), samples)
        assert "scale=192:-2" in graph

    def test_透過を持てる形にしてから濃さを変える(self, samples):
        _, graph = self.graph(self.one(samples, opacity=0.4), samples)
        assert "format=rgba,colorchannelmixer=aa=0.4" in graph

    def test_画像の上にテロップが乗る(self, samples):
        timeline = timeline_from({
            "clips": [{"source": str(samples["silent"]), "start": 0, "end": 2}],
            "overlays": [{"source": str(samples["stamp"]), "start": 0, "end": 2}],
            "telops": [{"text": "上", "start": 0, "end": 2}],
            "width": 640, "height": 360, "fps": 10,
        })
        _, graph = self.graph(timeline, samples)
        assert graph.index("overlay=") < graph.index("ass="), "テロップが下に隠れると読めない"

    def test_重ねなければ何も足さない(self, samples):
        timeline = timeline_from({"clips": [{"source": str(samples["silent"]), "start": 0, "end": 1}]})
        args, graph = self.graph(timeline, samples)
        assert "overlay=" not in graph and "-loop" not in args


class Test指定の確かめ:
    def one(self, **over):
        return {
            "clips": [{"source": "a.mp4", "start": 0, "end": 5}],
            "overlays": [{"source": "x.png", "start": 0, "end": 1} | over],
        }

    def test_読み取れる(self):
        timeline = timeline_from(self.one(x=0.25, width=0.5, anchor="top-left"))
        assert timeline.overlays[0].x == 0.25
        assert timeline.overlays[0].anchor == "top-left"

    @pytest.mark.parametrize(
        "over, 言葉",
        [
            ({"source": ""}, "決まっていません"),
            ({"start": 2, "end": 1}, "長さが 0"),
            ({"x": 2}, "横の位置"),
            ({"y": -1}, "縦の位置"),
            ({"width": 0}, "大きさ"),
            ({"opacity": 5}, "濃さ"),
            ({"anchor": "ななめ"}, "置き方"),
        ],
    )
    def test_通らない指定は理由を言う(self, over, 言葉):
        with pytest.raises(BadTimeline) as e:
            timeline_from(self.one(**over))
        assert 言葉 in str(e.value)


class Test実際に重なるか:
    def test_出ている所と出ていない所で絵が変わる(self, samples, tmp_path):
        timeline = timeline_from({
            "clips": [{"source": str(samples["silent"]), "start": 0, "end": 3}],
            "overlays": [{"source": str(samples["stamp"]), "start": 0, "end": 1}],
            "width": 320, "height": 180, "fps": 10,
        })
        out = render(timeline, tmp_path / "ov.mp4")
        assert probe(out).duration > 2.5, "続けて出す入力があっても、本編の長さで終わる"
        assert frame_at(out, 0.5, tmp_path / "a.png") != frame_at(out, 2.0, tmp_path / "b.png")

    def test_置き場所を変えると絵が変わる(self, samples, tmp_path):
        base = {
            "clips": [{"source": str(samples["silent"]), "start": 0, "end": 1}],
            "width": 320, "height": 180, "fps": 10,
        }
        def at(anchor, x, y, name):
            return render(timeline_from({**base, "overlays": [
                {"source": str(samples["stamp"]), "start": 0, "end": 1,
                 "anchor": anchor, "x": x, "y": y},
            ]}), tmp_path / name)

        左上 = at("top-left", 0, 0, "lt.mp4")
        右下 = at("bottom-right", 1, 1, "rb.mp4")
        assert frame_at(左上, 0.5, tmp_path / "c.png") != frame_at(右下, 0.5, tmp_path / "d.png")

    def test_無い画像は書き出す前に断る(self, samples, tmp_path):
        timeline = timeline_from({
            "clips": [{"source": str(samples["silent"]), "start": 0, "end": 1}],
            "overlays": [{"source": "どこにも無い.png", "start": 0, "end": 1}],
        })
        with pytest.raises(EditorError) as e:
            render(timeline, tmp_path / "x.mp4")
        assert "見つかりません" in str(e.value)


class TestGIF:
    """GIF は続けて出す指定の名前が違う。

    `-loop` を渡すと gif の読み取りが「Option loop not found」で止まり、
    書き出しがまるごと失敗する。実際にそうなった。
    """

    def test_gif_には_loop_を渡さない(self, samples):
        from backend.core.overlay import Overlay, input_args

        args = input_args(Overlay(source=samples["animation"], start=0, end=1), 30, 2)
        assert "-loop" not in args
        assert "-ignore_loop" in args and args[args.index("-ignore_loop") + 1] == "0"

    def test_png_にはこれまでどおり(self, samples):
        from backend.core.overlay import Overlay, input_args

        args = input_args(Overlay(source=samples["stamp"], start=0, end=1), 30, 2)
        assert "-loop" in args and "-ignore_loop" not in args

    def test_gif_を重ねて書き出せる(self, samples, tmp_path):
        timeline = timeline_from({
            "clips": [{"source": str(samples["silent"]), "start": 0, "end": 2}],
            "overlays": [{"source": str(samples["animation"]), "start": 0, "end": 2}],
            "width": 320, "height": 180, "fps": 10,
        })
        out = render(timeline, tmp_path / "gif.mp4")
        assert out.is_file() and probe(out).duration > 1.5
