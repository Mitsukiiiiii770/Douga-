# ほかのアプリへの組み込み

editorは、Douga（Electronのアプリ）の「編集」タブの中で動く。Dougaは下の配布物を取り込み、新しい版が出たら更新する。
約束はgifmakerと同じ形にそろえてある。Douga側は `app/src/main/embedded.js` が両方を同じ仕組みで扱う。

## 置き場所

ソースは、Dougaのリポジトリ（`Mitsukiiiiii770/Douga-`）の `editor` ブランチに置く。Dougaのソースとは履歴が
つながっていない別物なので、`main` や `v1` に混ぜない。送るときは、必ず送り先のブランチ名を書く。

| もの | 名前 | 理由 |
|---|---|---|
| ブランチ | `editor` | Dougaの自動更新は `v1` だけを見るので、影響しない |
| 版ごとの印（タグ） | `editor-v0.1.0` | `v0.1.0` の形は、Dougaのインストーラの公開に使われている |
| 配布物のRelease | `editor-latest`（プレリリース） | 「最新のRelease」は、インストーラ版のDougaが自分の更新として読む。そこに入ってはいけない |

配布物はブランチに入れない。版を出すたびにリポジトリが重くなる。

## 新しい版を出す手順

1. `backend/version.py` の `VERSION` と `pyproject.toml` の `version` を上げ、`uv lock` を実行する
2. `CHANGELOG.md` に `## 0.1.1 - 日付` と、変わった点を `- ` で書く（Dougaの更新の案内にそのまま出る）
3. `uv run pytest` を通してcommitし、`git push origin HEAD:editor` で送る
4. `git tag editor-v0.1.1` → `git push origin editor-v0.1.1`

4を行うと、GitHub Actionsが配布物を作って `editor-latest` に載せる。Dougaは次の確認でそれを見つける。

印を送れない場所から出すときは、`git push origin HEAD:editor-release` でもよい。
印は GitHub Actions の中で作って押すので、3までは済ませておくこと。
（GitHubの画面の Actions → Run workflow でも始められるが、これは既定のブランチに
ワークフローを置いた場合しか画面に出ない）
手元で作るだけなら `uv run python scripts/release.py`（`release/` にできる）。そのフォルダを、Dougaの設定
「編集機能の取得元」に書けば、GitHubに載せる前に試せる。

## 約束（protocol 1）

**入れたままの古いDougaが、新しいeditorを取り込む。** だから、次を守る。

- 足すのは自由（項目・出来事・指示・起動の引数）。受け取る側は、知らないものを無視する
- 消す・名前を変える・意味を変えるときは、`backend/version.py` の `PROTOCOL` を上げる。上げた版は古いDougaには
  取り込まれず、「先にDougaを更新」と案内される。先にDouga側を新しい約束に対応させて配ってから出す
- 画面の中身・API・書き出しの作りは約束に含まれない。自由に変えてよい

### 配布物

| 場所 | 内容 |
|---|---|
| `latest.json` | `app`（`editor`） `version`（`数字.数字.数字`） `protocol` `platform`（`win32-x64`） `file` `size` `sha256` `notes`（文の配列） |
| `editor-<版>-win32-x64.zip` | 展開するだけで動く一式。形式は無圧縮かdeflateだけで、ZIP64は使わない |
| ZIPの中の `editor.json` | `app` `version` `protocol` `platform` `entry.file` `entry.args` |

起動は、展開したフォルダを作業フォルダにして `entry.file` を `entry.args` ＋ 次の引数で動かす。

| 引数 | 内容 |
|---|---|
| `--output-dir` | 保存先（必須） |
| `--tools-dir` | ffmpeg・ffprobeを先に探すフォルダ。何度でも書ける |
| `--theme` | `light` か `dark`。省くとWindowsの設定に合わせる |

### やり取り

標準入出力とも1行に1つのJSON（UTF-8）。標準エラーは記録用で、約束に含まれない。

| 出来事（標準出力） | 内容 |
|---|---|
| `ready` | `url` `version` `protocol`。起動した。`url` を画面の枠に出す |
| `opened` | `id` `url`。動画を開いた。`url` は `ready` のものと `#` から後ろだけが違う |
| `failed` | `id` `message`。できなかった。利用者に見せてよい日本語 |
| `saved` | `path` `name` `size`。利用者のファイルができた |
| `reveal` | `path`。「フォルダで見る」が押された |

| 指示（標準入力） | 内容 |
|---|---|
| `open` | `id` `path`。この動画を開く。写しは作らず、元のファイルは書き換えも削除もしない |
| `output_dir` | `path`。保存先を変える |
| `quit` | 終わる。標準入力を閉じるのと同じ |

標準入力が閉じたら、書き出しを止めて作業ファイルを消し、数秒以内に終わる。親が突然落ちたときも同じ。

やり取りが約束どおりかは `tests/test_embed.py` が見ている（実際に起動して確かめる）。
