# gifmaker

動画ファイル・画像・URLから、範囲とサイズを指定してGIFを作る、自分専用のローカルWebアプリ。
変換はすべて自分のPC内で行い、ネット接続はURL取り込みとツール更新のときだけ使う。

- 対象: Windows 11、利用者は自分だけ（配布しない）
- 既定値: 幅480px・12fps・目標8MB以内（主な貼り付け先はチャットとSNS）
- 性能目標: 10秒・幅480pxのクリップを30秒以内に変換

## 構成

- バックエンド: Python 3.12 + FastAPI（uvで管理）
- フロント: Vite + React + TypeScript
- 変換: ffmpeg（切り出し・縮小・予備のGIF変換）、gifski（既定のGIF変換）、yt-dlp（URL取り込み）をsubprocessで呼ぶ。画像の読み込みと大きさの統一はPillow

処理の流れ: 取り込み → コマの切り出し（ffmpegで区間だけ。速さ・切り抜き・縮小・文字もここ） → 並べ替え（逆再生・往復） → 書き出し（gifskiまたはffmpeg） → 出力

## 制約（必ず守る）

- サーバーは127.0.0.1にだけバインドする
- subprocessは必ず引数リストで渡し、shell=Trueは使わない
- 作業ファイルはジョブごとの一時フォルダに置き、完了後に削除する
- 外部ツールが無い場合は起動時に分かりやすいエラーを出す

## 設計ルール

- 外部ツールは `tools/` の実行ファイルを優先し、無ければPATHから探す。探索は `backend/core/tools.py` だけで行う
- gifskiが無くてもffmpegだけで動くようにする（gifskiはAGPL-3.0。将来配布する場合に外せるように）
- 重い動画で止まらないよう、必ず区間の切り出しと縮小を先に行う。1回の変換は最長60秒、画像は200枚・合計300秒まで
- 変換方式の既定はgifski。計画書ではffmpegが「高速」だったが、実測ではgifskiの方が速く、容量も小さかった（下の表）
- gifskiは幅を省くと約800x600に縮めるので、必ず `--width` を渡す
- `backend/core` はFastAPIに依存させない。CLIとAPIは同じ関数を呼ぶ
- 出力GIFは作業ファイルとは別の `output/` に残す。「完了後に削除」の対象は作業ファイルだけ
- 容量見積もりは計算式ではなく、範囲の3か所を8コマずつ実際に変換して求める（映像の中身で何倍も変わるため）
- 変換ジョブは1つずつ実行する。中止は進捗の通知の中で例外を出して行い、中止後の失敗はすべて「中止」と扱う
- 素材は「動画1本」か「画像の集まり」のどちらか一方だけを持つ。もう一方を開くと、前の素材は消える
- 画像の表示秒数は、同じコマを秒数ぶん並べて表す（gifskiが1コマにまとめ、時間も合算する）。0.1秒きざみ
- 画像の縦横比は1枚目に合わせる。違う形の画像は、余白を足すか、はみ出しを切る
- ffmpegのpalettegenは `stats_mode=diff` を使わない（最後に切り替わった絵の色が抜ける）
- 動画も画像も、連番の `frame*.png` を作ってから `encode.py` で1つのファイルにする。GIF・WebP・MP4で編集の処理を分けない
- 文字はPillowで透明な画像に描いて重ねる。画面のプレビューも同じ関数の画像を使い、折り返しを出力と一致させる
- 切り抜く範囲は、元の動画の幅と高さを1とした割合で渡す（画面に見えている向きで数える）
- できたファイルの名前を変えるときは、ほかのファイルを上書きしない。使えない名前は勝手に直さず、理由を伝える
- 容量の上限（既定は8MB）は、見積もりで当たりをつけてから実際に変換し、超えたら幅とfpsを下げて作り直す。下げた内容は必ず利用者に伝える
- 再生の向きは画面のプレビューに出さず、その旨を書く。切り抜き・速さ・向き・文字は、別の素材を開いたら元に戻す
- MP4は幅と高さを偶数にし、音は入れない
- URLの動画は、題名と長さだけを先に調べ、利用者が決めた区間（最長120秒）だけを取る。yt-dlpは何も取れなくても成功を返すことがあるので、必ず中身を確かめる
- 外部ツールを止めるときは子プロセスごと止める（yt-dlpは中でffmpegを動かす）
- テストは外部サイトにつながない。URL取り込みは `tests/media_server.py` で試す
- 読み込んだ元動画は設定を変えて再変換できるよう保持し、別の素材を開いたときと終了時に消す
- ブラウザで再生できない形式は、画面側が再生に失敗したときだけ、プレビュー用の軽いmp4を作って表示する
- URLはhttp/httpsだけ受け付け、`--` の後ろに置いてツールに渡す（オプションとして解釈させない）
- URL画面には著作権・利用規約の注意書きを出し、保存するのは切り出した区間だけにする
- 127.0.0.1でも他サイトのページから叩かれ得るので、APIはHostとOriginを検証する
- ユーザーフォルダ名に日本語が含まれる。パスは `pathlib` で扱い、subprocessの出力はUTF-8と明示して読む。日本語パスでの変換をテストに入れる
- `start.bat` は英数字だけで書く（UTF-8の日本語が入ると、cmdが行を途中で切って誤実行する）。日本語の文は `backend/setup/*.txt` に置いて表示する
- 起動は `backend/launch.py` が受け持つ。8000〜8009番の空きを使い、すでに動いていればブラウザで開くだけにする。画面は、無いか元のコードより古いときだけビルドする
- 黒い画面を閉じたときは、約5秒以内に変換を止めて作業ファイルを消す（Windowsはその後に強制終了する）
- ffmpeg・ffprobeが無いときは画面全体で入れ方を案内し、gifski・yt-dlpが無いときは使える機能だけで動かす
- ツールが出した文は「改行＋`詳細: `」の後ろに付ける。画面はそこから先を折りたたむ
- エラー文は日本語で「何が起きたか」と「次にどうするか」を書く
- Dougaの中でも動く（`backend/embed.py`）。Dougaとの約束は `integration/README.md` にあり、入れたままの古いDougaが新しい版を
  取り込むので、足すのは自由、消す・変えるときは `PROTOCOL` を上げる。画面・API・変換の中身は約束に含まれない
- Dougaの中でも、単体のときと同じ入口（ファイル・画像・URL）を出す。機能を隠すときは、先に利用者に確かめる
- 素材の片付けで消してよいのは、作業フォルダの中だけ。渡された元の動画とそのフォルダには触れない
- 配布物にffmpegとgifskiは入れない。Pythonと部品は、手元のテスト済みのものをそのまま詰める
- 公開先は、Dougaのリポジトリの `gifmaker` ブランチ。`main` や `v1` には送らない。タグは `gifmaker-v…`、Releaseは「最新」にしない
- 利用者に見える変化を加えたら、版を上げて `CHANGELOG.md` に書く（手順は `integration/README.md`）

## フォルダ構成

```
gifmaker/
├─ CLAUDE.md
├─ README.md              # 使い方・初回の準備・困ったとき
├─ pyproject.toml
├─ start.bat              # ダブルクリック起動
├─ backend/
│  ├─ core/               # 変換の中身。画面なしで動く
│  │  ├─ tools.py         # 外部ツールの探索・実行・バージョン確認
│  │  ├─ probe.py         # 長さ・解像度の取得（ffprobe）
│  │  ├─ errors.py        # 日本語メッセージ付きの例外
│  │  ├─ models.py        # 変換設定の型と入力チェック
│  │  ├─ preview.py       # 再生できない形式のプレビュー用mp4
│  │  ├─ convert.py       # 動画の変換の入口
│  │  ├─ clip.py          # 動画の区間 → コマ → 1つのファイル（編集はここ）
│  │  ├─ encode.py        # コマ → GIF / WebP / MP4
│  │  ├─ text.py          # 文字入れの画像
│  │  ├─ estimate.py      # 容量の見積もり
│  │  ├─ target.py        # 容量の上限に収める
│  │  ├─ images.py        # 画像 → コマ送り
│  │  └─ fetch.py         # URL取り込み、yt-dlpの更新
│  ├─ api/
│  │  ├─ main.py          # FastAPI本体。frontend/dist も配信
│  │  ├─ routes.py
│  │  └─ jobs.py          # ジョブの進捗・一時フォルダの管理
│  ├─ cli.py
│  ├─ launch.py           # start.batの中身
│  ├─ embed.py            # Dougaの中で動くときの入口
│  ├─ version.py          # 版と、組み込みの約束の版
│  └─ setup/              # start.batが出す日本語の文
├─ frontend/
│  └─ src/
│     ├─ App.tsx
│     ├─ api.ts
│     └─ components/      # DropZone, RangePicker, SettingsPanel, ExportPanel, NumberField,
                          # VideoEditor, ImageEditor, UrlPanel, EditPanel, CropLayer, TextLayer,
                          # ToolsPanel, ErrorMessage, ErrorBoundary
├─ integration/           # 組み込みの約束、Douga側の見本コードと導入の依頼文
├─ scripts/               # release.py（配布物）、douga_prompt.py（依頼文）
├─ release/               # できた配布物（git管理外）
├─ samples/               # テスト用の短い動画・画像（ffmpegで生成）
├─ tests/
├─ tools/                 # 実行ファイル置き場（git管理外）
└─ output/                # できたGIF（git管理外）
```

## コマンド

使うときは `start.bat` を開く（必要なら画面のビルドもする）。
画面を直すときは、サーバーと `run dev` の両方を動かして http://127.0.0.1:5173 を開く。

| 用途 | コマンド |
|---|---|
| Python依存の準備 | `uv sync` |
| CLIで変換 | `uv run python -m backend.cli 入力.mp4 --start 1 --end 5 --width 480 --fps 12 -o out.gif` |
| テスト | `uv run pytest` |
| サーバー起動 | `uv run uvicorn backend.api.main:app --host 127.0.0.1 --port 8000` |
| 画面の開発 | `npm --prefix frontend run dev` |
| 画面のビルド | `npm --prefix frontend run build` |
| 配布物を作る | `uv run python scripts/release.py` |
| Douga用の依頼文を作り直す | `uv run python scripts/douga_prompt.py` |

## 環境メモ

- gifskiは `tools/gifski.exe`（1.34.0）。wingetの `ImageOptim.gifski` はGUI版でコマンドから呼べない。作り直すときは
  `cargo install gifski --locked --root tools` を実行し、`tools/bin/gifski.exe` を `tools/` に移す
- Claudeデスクトップアプリの中から `%APPDATA%` に書くと隔離領域に入り、`uv python install` が失敗する。通常のターミナルで実行する
- uv・yt-dlpはwingetで導入。導入前から開いていたターミナルは、開き直すまでPATHに出てこない（アプリ側は登録済みのPATHも見るので動く）

### 変換時間の実測（2026-12-17、10秒・幅480px・12fps、目標30秒以内）

| 素材（どちらも合成映像） | gifski | ffmpeg | WebP | MP4 |
|---|---|---|---|---|
| 720p30のテストパターン | 2.3秒 / 1.46MB | 3.3秒 / 1.93MB | 3.4秒 / 1.12MB | 1.4秒 / 0.27MB |
| 4K60の細かい模様＋ノイズ | 3.8秒 / 6.35MB | 9.6秒 / 8.26MB | 4.7秒 / 2.32MB | 1.8秒 / 0.64MB |

容量の上限を付けると、見積もりのぶん1〜2秒増える。超えて作り直すときは、その回数ぶん延びる。

## 進め方

1フェーズ＝1セッション。各フェーズではテストを書いて実行し、通ったらcommitして、下の進捗欄を更新する。

### フェーズ0 準備
- [x] ffmpeg / ffprobe（8.1.1）、Node.js（24.18.0）、git（2.56.0）
- [x] uv（0.13.17）、Python（3.12.16）、gifski（1.34.0）、yt-dlp（2026.12.12）
- [x] git init、`.gitignore`、`samples/` の素材

### フェーズ1 変換コア
- [x] 動画パス・開始・終了・幅・fpsからGIFを出す関数とCLI（gifski / ffmpeg切替、ループ回数）
- [x] pytestで出力の存在・サイズ・コマ数を検証
- [x] 性能目標を実測（達成）

### フェーズ2 APIと画面（MVP）
- [x] ドロップ → プレビュー → 範囲指定 → 変換 → 保存
- [x] 容量見積もり、進み具合の表示

### フェーズ3 URLと画像
- [x] yt-dlpの区間ダウンロード、画像の直リンク、更新ボタンと「更新して再試行」の案内
- [x] 画像の並べ替え、1枚ごとの表示秒数、サイズの統一

### フェーズ4 編集機能
- [x] 切り抜き、速度（0.5〜2倍）、逆再生、往復再生、文字入れ
- [x] 目標容量モード（幅とfpsを自動で下げる）
- [x] 同じ範囲のWebP・MP4書き出し

### フェーズ5 仕上げ
- [x] 起動スクリプト、外部ツールの有無チェック画面、エラー表示、README

### フェーズ6 Dougaへの組み込み
- [x] 組み込み用の入口、配布物と更新情報、Douga側の見本コードと依頼文（Dougaの写しで通しの確認ずみ）
- [x] Dougaのリポジトリの `gifmaker` ブランチへの公開と、最初のRelease（1.0.0、2026-12-17）
- [x] Douga側での導入（`v1` に反映、2026-12-17）

### 保留（フェーズ5の後に判断）
- 履歴・プリセット
- Webページの録画（Playwright）
