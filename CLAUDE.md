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

処理の流れ: 取り込み → 前処理（ffmpegで区間だけ切り出して縮小） → 変換（gifskiまたはffmpeg） → 出力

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
- URLの動画は、題名と長さだけを先に調べ、利用者が決めた区間（最長120秒）だけを取る。yt-dlpは何も取れなくても成功を返すことがあるので、必ず中身を確かめる
- 外部ツールを止めるときは子プロセスごと止める（yt-dlpは中でffmpegを動かす）
- テストは外部サイトにつながない。URL取り込みは `tests/media_server.py` で試す
- 読み込んだ元動画は設定を変えて再変換できるよう保持し、別の素材を開いたときと終了時に消す
- ブラウザで再生できない形式は、画面側が再生に失敗したときだけ、プレビュー用の軽いmp4を作って表示する
- URLはhttp/httpsだけ受け付け、`--` の後ろに置いてツールに渡す（オプションとして解釈させない）
- URL画面には著作権・利用規約の注意書きを出し、保存するのは切り出した区間だけにする
- 127.0.0.1でも他サイトのページから叩かれ得るので、APIはHostとOriginを検証する
- ユーザーフォルダ名に日本語が含まれる。パスは `pathlib` で扱い、subprocessの出力はUTF-8と明示して読む。日本語パスでの変換をテストに入れる
- エラー文は日本語で「何が起きたか」と「次にどうするか」を書く

## フォルダ構成

```
gifmaker/
├─ CLAUDE.md
├─ README.md              # フェーズ5
├─ pyproject.toml
├─ start.bat              # ダブルクリック起動（フェーズ5）
├─ backend/
│  ├─ core/               # 変換の中身。画面なしで動く
│  │  ├─ tools.py         # 外部ツールの探索・実行・バージョン確認
│  │  ├─ probe.py         # 長さ・解像度の取得（ffprobe）
│  │  ├─ errors.py        # 日本語メッセージ付きの例外
│  │  ├─ models.py        # 変換設定の型と入力チェック
│  │  ├─ preview.py       # 再生できない形式のプレビュー用mp4
│  │  ├─ convert.py       # 前処理 → gifski / ffmpeg
│  │  ├─ estimate.py      # 容量の見積もり（フェーズ2）、目標容量モード（フェーズ4）
│  │  ├─ images.py        # 画像 → コマ送り
│  │  └─ fetch.py         # URL取り込み、yt-dlpの更新
│  ├─ api/
│  │  ├─ main.py          # FastAPI本体。frontend/dist も配信
│  │  ├─ routes.py
│  │  └─ jobs.py          # ジョブの進捗・一時フォルダの管理
│  └─ cli.py
├─ frontend/
│  └─ src/
│     ├─ App.tsx
│     ├─ api.ts
│     └─ components/      # DropZone, RangePicker, SettingsPanel, ExportPanel, NumberField,
                          # VideoEditor, ImageEditor, UrlPanel
├─ samples/               # テスト用の短い動画・画像（ffmpegで生成）
├─ tests/
├─ tools/                 # 実行ファイル置き場（git管理外）
└─ output/                # できたGIF（git管理外）
```

## コマンド

使うときは、画面をビルドしてからサーバーを起動し、http://127.0.0.1:8000 を開く。
画面を直すときは、サーバーと `run dev` の両方を動かして http://127.0.0.1:5173 を開く。

| 用途 | コマンド |
|---|---|
| Python依存の準備 | `uv sync` |
| CLIで変換 | `uv run python -m backend.cli 入力.mp4 --start 1 --end 5 --width 480 --fps 12 -o out.gif` |
| テスト | `uv run pytest` |
| サーバー起動 | `uv run uvicorn backend.api.main:app --host 127.0.0.1 --port 8000` |
| 画面の開発 | `npm --prefix frontend run dev` |
| 画面のビルド | `npm --prefix frontend run build` |

## 環境メモ

- gifskiは `tools/gifski.exe`（1.34.0）。wingetの `ImageOptim.gifski` はGUI版でコマンドから呼べない。作り直すときは
  `cargo install gifski --locked --root tools` を実行し、`tools/bin/gifski.exe` を `tools/` に移す
- Claudeデスクトップアプリの中から `%APPDATA%` に書くと隔離領域に入り、`uv python install` が失敗する。通常のターミナルで実行する
- uv・yt-dlpはwingetで導入。導入前から開いていたターミナルは、開き直すまでPATHに出てこない（アプリ側は登録済みのPATHも見るので動く）

### 変換時間の実測（2026-12-17、10秒・幅480px・12fps、目標30秒以内）

| 素材（どちらも合成映像） | gifski | ffmpeg |
|---|---|---|
| 720p30のテストパターン | 2.3秒 / 1.47MB | 3.1秒 / 1.89MB |
| 4K60の細かい模様＋ノイズ | 6.6秒 / 6.66MB | 12.9秒 / 9.03MB |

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
- [ ] 切り抜き、速度（0.5〜2倍）、逆再生、往復再生、文字入れ
- [ ] 目標容量モード（幅とfpsを自動で下げる）
- [ ] 同じ範囲のWebP・MP4書き出し

### フェーズ5 仕上げ
- [ ] 起動スクリプト、外部ツールの有無チェック画面、エラー表示、README

### 保留（フェーズ5の後に判断）
- 履歴・プリセット
- Webページの録画（Playwright）
