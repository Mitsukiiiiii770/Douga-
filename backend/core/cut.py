"""組み立ての一部分だけを取り出す。

画面に重ねて見せる当たり付けは、書体も縁取りの付き方もブラウザのもので、
書き出した絵とは必ずどこか違う。位置を数字で決める以上、「本当にここで
合っているか」は実物で見るしかない。

全部を書き出すと長い。見たい所の前後だけを切り出して書き出せば、
数秒で確かめられる。
"""

from dataclasses import replace

from backend.core.errors import BadTimeline
from backend.core.models import Timeline

# 確かめるために書き出せる長さの上限。長くすると待ち時間が増えるだけ
MAX_SECONDS = 15


def cut(timeline: Timeline, start: float, seconds: float) -> Timeline:
    """つないだ後の時刻で [start, start+seconds) を取り出す。

    切り抜きをまたいでいても、またいだぶんを拾う。テロップと画像の時刻は
    取り出した先頭が 0 になるようにずらし、はみ出す分は切り詰める。
    ずらさずに渡すと、確かめたい所に何も出ない。
    """
    window = max(0.0, min(float(seconds), MAX_SECONDS))
    begin = max(0.0, float(start))
    finish = begin + window
    if window <= 0:
        raise BadTimeline("確かめる長さが 0 です。")

    clips = []
    at = 0.0
    for clip in timeline.clips:
        length = clip.seconds
        head, tail = max(begin, at), min(finish, at + length)
        if tail > head:
            clips.append(
                replace(clip, start=clip.start + (head - at), end=clip.start + (tail - at))
            )
        at += length

    if not clips:
        raise BadTimeline("その位置には何もありません。並びの範囲で指定してください。")

    # 音は落ちるものがあるので、何番目だったかを覚えておく。
    # 覚えずに詰めると、口パクが別の音に付いてしまう
    kept_audio = []
    moved: dict[int, int] = {}
    for index, item in enumerate(timeline.audio):
        shifted = _shift_audio(item, begin, window)
        if shifted:
            moved[index] = len(kept_audio)
            kept_audio.append(shifted)

    return Timeline(
        clips=clips,
        telops=[item for item in (_shift(x, begin, window) for x in timeline.telops) if item],
        overlays=[item for item in (_shift(x, begin, window) for x in timeline.overlays) if item],
        audio=kept_audio,
        mouths=[
            replace(mouth, audio=moved[mouth.audio])
            for mouth in timeline.mouths
            if mouth.audio in moved
        ],
        width=timeline.width,
        height=timeline.height,
        fps=timeline.fps,
    )


def _shift_audio(item, begin: float, window: float):
    """音は「置く位置」と「長さ」で持つので、時刻の数え方が違う。"""
    length = item.seconds if item.seconds else window
    head = max(item.at, begin)
    tail = min(item.at + length, begin + window)
    if tail <= head:
        return None
    skipped = head - item.at
    return replace(
        item,
        at=head - begin,
        start=item.start + skipped,
        end=(item.start + skipped + (tail - head)) if item.seconds else 0.0,
        # 入りの演出は、途中から切り出したら付けない。切り出した所で急に小さくなる
        fade_in=item.fade_in if skipped <= 0 else 0.0,
    )


def _shift(item, begin: float, window: float):
    """取り出した先頭を 0 にして、はみ出す分を切り詰める。外れていれば None。"""
    start = max(item.start, begin) - begin
    end = min(item.end, begin + window) - begin
    if end <= start:
        return None
    return replace(item, start=start, end=end)
