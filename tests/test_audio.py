"""BGM・効果音・読み上げの重ね。

混ぜるときの落とし穴が 2 つある。amix は既定で音量を入力の数で割るので、
BGM を 1 つ足しただけで本編の音が半分になる。長さの指定が無いと、重ねた
音のほうが長い場合に動画が伸びる。どちらも「壊れた」とは言われないまま
作品が変わるので、ここで押さえる。
"""

import re
import subprocess

import pytest

from backend.core.audio import AudioItem, mix_step, step
from backend.core.cut import cut
from backend.core.errors import BadTimeline, EditorError
from backend.core.models import timeline_from
from backend.core.probe import probe
from backend.core.render import build_args, render


def loudness(path) -> float:
    """平均の音量（dB）。混ざったかを数で見る。"""
    done = subprocess.run(
        ["ffmpeg", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True,
    )
    found = re.search(r"mean_volume:\s*(-?[\d.]+) dB", done.stderr.decode("utf-8", "replace"))
    assert found, done.stderr.decode("utf-8", "replace")[-800:]
    return float(found[1])


class Test混ぜ方:
    def test_音量を入力の数で割らない(self):
        """既定のままだと、BGM を足しただけで本編の声が半分になる。"""
        assert "normalize=0" in mix_step(["[a]", "[s0]"], "[out]")

    def test_本編の長さに合わせる(self):
        assert "duration=first" in mix_step(["[a]", "[s0]"], "[out]")

    def test_入力の数を数える(self):
        assert "inputs=3" in mix_step(["[a]", "[s0]", "[s1]"], "[out]")


class Test1_つぶんの組み立て:
    def one(self, **over):
        return step(AudioItem(source="b.m4a", **over), 0, 5, 10)

    def test_置く位置までずらす(self):
        assert "adelay=2500:all=1" in self.one(at=2.5), "左右そろって遅れるように"

    def test_先頭に置くならずらさない(self):
        assert "adelay" not in self.one(at=0)

    def test_切り出す(self):
        assert "atrim=start=1:end=3" in self.one(start=1, end=3)

    def test_音量(self):
        assert "volume=0.3" in self.one(volume=0.3)

    def test_入りと終わりを和らげる(self):
        made = self.one(end=4, fade_in=1, fade_out=2)
        assert "afade=t=in:st=0:d=1" in made
        assert "afade=t=out:st=2:d=2" in made, "終わりから数えた所から始める"

    def test_指定しなければ付けない(self):
        assert "afade" not in self.one()

    def test_形をそろえる(self):
        assert "aformat=sample_rates=48000" in self.one(), "そろえないと混ぜる時点で止まる"

    def test_繰り返すものは本編の終わりで切る(self):
        assert "atrim=start=0:end=10" in self.one(loop=True)


class Test指定の確かめ:
    def one(self, **over):
        return {
            "clips": [{"source": "a.mp4", "start": 0, "end": 5}],
            "audio": [{"source": "b.m4a", "at": 0} | over],
        }

    def test_読み取れる(self):
        timeline = timeline_from(self.one(at=2, volume=0.5, fadeIn=1, loop=True))
        assert timeline.audio[0].at == 2
        assert timeline.audio[0].loop is True

    @pytest.mark.parametrize(
        "over, 言葉",
        [
            ({"source": ""}, "決まっていません"),
            ({"start": 3, "end": 1}, "長さが 0"),
            ({"volume": 99}, "音量"),
            ({"at": -1}, "置く位置"),
            ({"fadeIn": 999}, "入りの長さ"),
        ],
    )
    def test_通らない指定は理由を言う(self, over, 言葉):
        with pytest.raises(BadTimeline) as e:
            timeline_from(self.one(**over))
        assert 言葉 in str(e.value)


class Test実際に混ざるか:
    def base(self, samples):
        return {
            "clips": [{"source": str(samples["sound"]), "start": 0, "end": 2}],
            "width": 320, "height": 180, "fps": 10,
        }

    def test_重ねると音が変わる(self, samples, tmp_path):
        無し = render(timeline_from(self.base(samples)), tmp_path / "plain.mp4")
        有り = render(
            timeline_from({**self.base(samples), "audio": [
                {"source": str(samples["bgm"]), "at": 0, "volume": 1},
            ]}),
            tmp_path / "bgm.mp4",
        )
        assert loudness(有り) > loudness(無し), "混ぜたぶん大きくなる"

    def test_本編の音が小さくならない(self, samples, tmp_path):
        """amix の既定（normalize=1）のままだと、ここで半分になる。"""
        無し = render(timeline_from(self.base(samples)), tmp_path / "plain2.mp4")
        静かなBGM = render(
            timeline_from({**self.base(samples), "audio": [
                {"source": str(samples["bgm"]), "at": 0, "volume": 0.01},
            ]}),
            tmp_path / "quiet.mp4",
        )
        assert loudness(静かなBGM) > loudness(無し) - 1.0, "ほぼ無音を足しただけで小さくなってはいけない"

    def test_長さは本編のまま(self, samples, tmp_path):
        """重ねた音のほうが長くても、動画は伸びない。"""
        out = render(
            timeline_from({
                "clips": [{"source": str(samples["sound"]), "start": 0, "end": 1}],
                "audio": [{"source": str(samples["bgm"]), "at": 0}],
                "width": 320, "height": 180, "fps": 10,
            }),
            tmp_path / "short.mp4",
        )
        assert probe(out).duration < 1.6, probe(out).duration

    def test_繰り返しても終わる(self, samples, tmp_path):
        """終わりの無い入力にすると、ffmpeg が書き出しを終えられない。"""
        out = render(
            timeline_from({
                **self.base(samples),
                "audio": [{"source": str(samples["bgm"]), "at": 0, "loop": True}],
            }),
            tmp_path / "loop.mp4",
        )
        assert probe(out).duration < 2.6

    def test_無い音は書き出す前に断る(self, samples, tmp_path):
        timeline = timeline_from({**self.base(samples), "audio": [
            {"source": "どこにも無い.m4a", "at": 0},
        ]})
        with pytest.raises(EditorError) as e:
            render(timeline, tmp_path / "x.mp4")
        assert "見つかりません" in str(e.value)


class Test一部だけ取り出すとき:
    def built(self, **over):
        return timeline_from({
            "clips": [{"source": "a.mp4", "start": 0, "end": 10}],
            **over,
        })

    def test_置く位置をずらす(self):
        got = cut(self.built(audio=[{"source": "b.m4a", "at": 5, "start": 0, "end": 3}]), 4, 4)
        assert got.audio[0].at == 1

    def test_途中から切り出したら中身も進める(self):
        got = cut(self.built(audio=[{"source": "b.m4a", "at": 0, "start": 0, "end": 10}]), 4, 2)
        assert got.audio[0].at == 0
        assert got.audio[0].start == 4, "音の中身も同じだけ進める"

    def test_途中からなら入りの演出を付けない(self):
        got = cut(
            self.built(audio=[{"source": "b.m4a", "at": 0, "start": 0, "end": 10, "fadeIn": 2}]),
            4, 2,
        )
        assert got.audio[0].fade_in == 0, "切り出した所で急に小さくなる"

    def test_先頭からなら入りの演出を残す(self):
        got = cut(
            self.built(audio=[{"source": "b.m4a", "at": 0, "start": 0, "end": 10, "fadeIn": 2}]),
            0, 3,
        )
        assert got.audio[0].fade_in == 2

    def test_範囲の外は落とす(self):
        got = cut(self.built(audio=[{"source": "b.m4a", "at": 0, "start": 0, "end": 1}]), 5, 2)
        assert got.audio == []
