"""利用者に見せる例外。

メッセージは日本語で、「何が起きたか」と「次にどうするか」を書く。
外部ツールが出した文は、改行と「詳細: 」の後ろに付ける（画面はそこから先を折りたたむ）。
"""


class EditorError(Exception):
    """利用者に見せてよい失敗。"""

    def __init__(self, message: str, detail: str = "") -> None:
        super().__init__(message)
        self.message = message
        self.detail = detail.strip()

    def __str__(self) -> str:
        return f"{self.message}\n詳細: {self.detail}" if self.detail else self.message


class ToolMissing(EditorError):
    """ffmpeg などが見つからない。"""


class BadTimeline(EditorError):
    """組み立ての指定が通らない。"""
