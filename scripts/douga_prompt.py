"""Dougaのプロジェクトに渡す依頼文（integration/douga/PROMPT.md）を、見本コードを埋め込んで作る。"""

import re
from pathlib import Path

FOLDER = Path(__file__).resolve().parents[1] / "integration" / "douga"


def build() -> str:
    template = (FOLDER / "prompt.template.md").read_text(encoding="utf-8")
    return re.sub(
        r"\{\{([\w.-]+)\}\}",
        lambda m: f"```js\n{(FOLDER / m[1]).read_text(encoding='utf-8').rstrip()}\n```",
        template,
    )


if __name__ == "__main__":
    (FOLDER / "PROMPT.md").write_text(build(), encoding="utf-8", newline="\n")
