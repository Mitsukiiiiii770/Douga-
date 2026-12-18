"""読み上げ（VOICEVOX）につなぐ。

**同梱はしない。** 音声合成は、エンジンにもキャラクターにもそれぞれの
利用規約がある（表記が要る、使える範囲が決まっている、など）。配布物に
抱え込むと、その条件を配る側が引き受けることになる。

そこで「利用者が自分で入れて動かしている VOICEVOX があれば、そこへ
つなぐ」形にする。規約の相手は利用者自身になり、こちらは何も抱えない。
動いていなければ、その旨を伝えて何もしない。

つなぎ先は自分の PC の中だけ。外には出さない（読み上げる文が外へ出る）。
"""

import json
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

from backend.core.errors import EditorError

# VOICEVOX が既定で待ち受ける場所
DEFAULT_URL = "http://127.0.0.1:50021"

# 動いているかを見るだけなら、待つ意味がない
PROBE_TIMEOUT = 2.0
SPEAK_TIMEOUT = 60.0

# 一度に読み上げる長さの上限
MAX_TEXT = 400

LOCAL_HOSTS = ("127.0.0.1", "localhost", "::1")


def check_local(base: str) -> str:
    """自分の PC の中だけにつなぐ。

    読み上げる文をそのまま送るので、外のどこかへ向けられると中身が漏れる。
    """
    parsed = urlparse(str(base or ""))
    if parsed.scheme not in ("http", "https") or parsed.hostname not in LOCAL_HOSTS:
        raise EditorError(
            "読み上げのつなぎ先は、自分の PC の中（127.0.0.1）だけです。"
            "外のサーバーには送りません。"
        )
    return str(base).rstrip("/")


def status(base: str = DEFAULT_URL) -> dict:
    """使えるかどうか。動いていなくても失敗にはしない。"""
    try:
        root = check_local(base)
    except EditorError as e:
        return {"available": False, "reason": str(e)}
    try:
        version = _get(f"{root}/version", PROBE_TIMEOUT).decode("utf-8", "replace").strip('"\n ')
    except EditorError as e:
        return {
            "available": False,
            "reason": (
                "VOICEVOX が見つかりません。読み上げを使うときは、VOICEVOX を"
                "自分で入れて起動しておいてください（このアプリには入っていません）。"
            ),
            "detail": str(e),
        }
    return {"available": True, "version": version, "url": root}


def speakers(base: str = DEFAULT_URL) -> list[dict]:
    """話し手の一覧。"""
    root = check_local(base)
    raw = json.loads(_get(f"{root}/speakers", PROBE_TIMEOUT))
    found = []
    for person in raw if isinstance(raw, list) else []:
        for style in person.get("styles") or []:
            found.append({
                "id": style.get("id"),
                "name": f"{person.get('name', '')}（{style.get('name', '')}）",
            })
    return [item for item in found if isinstance(item["id"], int)]


def say(text: str, speaker: int, out: Path, base: str = DEFAULT_URL, speed: float = 1.0) -> Path:
    """読み上げて wav にする。

    VOICEVOX は 2 段構え。先に読み方を組み立て（audio_query）、それを
    送り返して音にする（synthesis）。間に速さなどの手直しを挟める。
    """
    root = check_local(base)
    line = str(text or "").strip()
    if not line:
        raise EditorError("読み上げる文が空です。")
    if len(line) > MAX_TEXT:
        raise EditorError(f"読み上げる文が長すぎます（{MAX_TEXT} 文字まで）。分けてください。")

    query = urllib.parse.urlencode({"text": line, "speaker": int(speaker)})
    recipe = json.loads(_post(f"{root}/audio_query?{query}", b"", SPEAK_TIMEOUT))
    if speed and speed != 1.0:
        recipe["speedScale"] = float(speed)

    sound = _post(
        f"{root}/synthesis?{urllib.parse.urlencode({'speaker': int(speaker)})}",
        json.dumps(recipe).encode("utf-8"),
        SPEAK_TIMEOUT,
        content_type="application/json",
    )
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(sound)
    return out


def _get(url: str, timeout: float) -> bytes:
    return _send(urllib.request.Request(url, method="GET"), timeout)


def _post(url: str, body: bytes, timeout: float, content_type: str | None = None) -> bytes:
    headers = {"Content-Type": content_type} if content_type else {}
    return _send(urllib.request.Request(url, data=body, headers=headers, method="POST"), timeout)


def _send(request, timeout: float) -> bytes:
    try:
        with urllib.request.urlopen(request, timeout=timeout) as answer:
            return answer.read()
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:400]
        raise EditorError("VOICEVOX が受け付けませんでした。", detail) from e
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise EditorError("VOICEVOX につながりません。起動しているか確認してください。", str(e)) from e
