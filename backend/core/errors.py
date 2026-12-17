"""利用者にそのまま見せられる、日本語メッセージ付きの例外。"""


class GifmakerError(Exception):
    """「何が起きたか」と「次にどうするか」を日本語で持つ例外。"""


class ToolNotFoundError(GifmakerError):
    """外部ツールが見つからない。"""


class ToolFailedError(GifmakerError):
    """外部ツールが失敗した。detail はツールが出した文。"""

    def __init__(self, message: str, detail: str = "") -> None:
        super().__init__(f"{message}\n詳細: {detail}" if detail else message)
        self.detail = detail


class FetchError(GifmakerError):
    """URLから取り込めない。yt-dlpの更新で直る可能性がある。"""


class InvalidInputError(GifmakerError):
    """入力ファイルや設定に問題がある。"""
