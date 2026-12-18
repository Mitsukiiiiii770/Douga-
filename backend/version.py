"""配布物の版と、組み込みの約束の版。"""

VERSION = "0.6.0"  # pyproject.toml と CHANGELOG.md もそろえる（配布物を作るときに確かめる）

# 組み込み先のアプリ（Douga）との約束の版。integration/README.md に書いた約束を、
# 古い組み込み先が動かなくなる形で変えたときだけ上げる。項目を足すだけなら上げない
PROTOCOL = 1
