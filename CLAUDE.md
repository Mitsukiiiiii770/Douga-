# editor

ダウンロードした動画を、切って・つないで・テロップを入れる、自分専用のローカルWebアプリ。
Dougaの「編集」タブの中で動く。処理はすべて自分のPC内で行う。

- 対象: Windows 11、利用者は自分だけ（配布しない）
- 置き場: Dougaのリポジトリの `editor` ブランチ。`main` や `v1` には送らない
- 作りはgifmakerに合わせる。Douga側は同じ仕組み（`embedded.js`）で両方を扱う

## 構成

- バックエンド: Python 3.12 + FastAPI（uvで管理）
- フロント: Vite + React + TypeScript
- 書き出し: ffmpeg（`filter_complex`）とffprobeをsubprocessで呼ぶ

処理の流れ: 動画を開く → 範囲を決めて並べる → 書き出し（切り抜きごとに形を揃えてからつなぐ） → 出力

## 制約（必ず守る）

- サーバーは127.0.0.1にだけバインドし、HostとOriginを確かめる
- subprocessは必ず引数リストで渡し、shell=Trueは使わない
- 渡された元の動画は書き換えも削除もしない。写しも作らない
- 外部ツールが無い場合は分かりやすいエラーを出す

## 設計ルール

- `backend/core` はFastAPIに依存させない。CLIとAPIは同じ関数を呼ぶ
- 外部ツールの探索は `backend/core/tools.py` だけで行う。`--tools-dir` を先に見る
- テロップはASS字幕にする。drawtextは文字そのものを引数に埋め込むため、`:` や `'` の
  扱いが難しい。縁取り・影・位置・折り返しもASSならまとめて書ける
- ASSのファイルは作業フォルダに置き、ffmpegをそのフォルダで動かして名前だけを渡す。
  filterの中にWindowsのパスを書くと、ドライブ名の `:` と区切りの `\` がフィルタの
  区切りと取られ、逃がし方を間違えると黙って出なくなる
- テロップはつないだ後に乗せる。切り抜きごとに乗せると、並べ替えたとたんにずれる
- ASSは書き方を間違えてもffmpegは成功を返す。字が出たことまで検証する（絵が変わるかで見る）
- 本文の `{` `}` は書式の指定。逃がさないと、そこから先の文字が消える
- 書き出しは「切り抜きごとに同じ形へ揃えてから、つなぐ」。揃えずにつなぐと、大きさ・縦横比・
  枚数の違うものが混ざった時点で止まるか、途中から絵が崩れる
- 端は切らずに余白で揃える（`force_original_aspect_ratio=decrease` + `pad`）。勝手に切ると、
  縦の動画をつないだときに人の顔が切れる
- 音の無い動画には `anullsrc` から無音を当てる。片方だけ音が無いまま `concat` に渡すと
  「ストリームの数が合わない」で止まる
- 切り出しは `trim` で行う。`-ss` だと切り抜きごとに入力を増やせない
- mp4は幅と高さを偶数にする。`models.py` で偶数に倒す
- 画面から来る値は必ず `timeline_from()` を通してからffmpegへ渡す。渡してから落ちると、
  利用者には何が悪かったのか分からない
- 書き出しは1つずつ走らせる。中止は進捗の通知の中で例外を出して行う
- できたファイルの名前が既にあれば番号を足す。黙って上書きすると、前に作った分が消える
- エラー文は日本語で「何が起きたか」と「次にどうするか」を書く。ツールが出した文は
  「改行＋`詳細: `」の後ろに付ける
- ユーザーフォルダ名に日本語が含まれる。パスは `pathlib` で扱い、subprocessの出力はUTF-8と明示して読む
- `start.bat` は英数字だけで書く（UTF-8の日本語が入ると、cmdが行を途中で切って誤実行する）。
  日本語の文は `backend/setup/*.txt` に置いて表示する
- テストは外部サイトにつながない。素材は `tests/conftest.py` がffmpegで作る
- Dougaとの約束は `integration/README.md`。足すのは自由、消す・変えるときは `PROTOCOL` を上げる
- 配布物にffmpegは入れない（Dougaが持っているものを使う）
- 利用者に見える変化を加えたら、版を上げて `CHANGELOG.md` に書く

## フォルダ構成

```
editor/
├─ CLAUDE.md / README.md / CHANGELOG.md
├─ pyproject.toml
├─ start.bat              # ダブルクリック起動
├─ backend/
│  ├─ core/               # 書き出しの中身。画面なしで動く
│  │  ├─ errors.py        # 日本語メッセージ付きの例外
│  │  ├─ tools.py         # 外部ツールの探索・実行
│  │  ├─ probe.py         # 長さ・大きさ・音の有無（ffprobe）
│  │  ├─ models.py        # 組み立ての型と入力チェック
│  │  ├─ telop.py         # テロップ → ASS字幕
│  │  └─ render.py        # 組み立て → ffmpegの引数 → mp4
│  ├─ api/
│  │  ├─ main.py          # FastAPI本体。frontend/dist も配信
│  │  ├─ routes.py
│  │  └─ jobs.py          # 進み具合・開いた動画・中止
│  ├─ cli.py
│  ├─ launch.py           # start.batの中身
│  ├─ embed.py            # Dougaの中で動くときの入口
│  ├─ version.py
│  └─ setup/              # start.batが出す日本語の文
├─ frontend/src/          # App.tsx, api.ts, components/（Timeline, TelopPanel, ExportPanel）
├─ integration/           # 組み込みの約束
├─ scripts/release.py     # 配布物
├─ tests/
├─ samples/               # テスト用の短い動画（ffmpegで生成、git管理外）
└─ output/                # 書き出し先（git管理外）
```

## コマンド

| 用途 | コマンド |
|---|---|
| Python依存の準備 | `uv sync` |
| テスト | `uv run pytest` |
| CLIで書き出し | `uv run python -m backend.cli 組み立て.json -o out.mp4` |
| サーバー起動 | `uv run python -m backend.launch` |
| 画面の開発 | `npm --prefix frontend run dev` |
| 画面のビルド | `npm --prefix frontend run build` |
| 配布物を作る | `uv run python scripts/release.py` |

## 進め方

1フェーズ＝1セッション。各フェーズではテストを書いて実行し、通ったらcommitして、下の進捗欄を更新する。

### フェーズ1 タイムラインと書き出し
- [x] 組み立ての型と入力チェック、ffmpegの引数の組み立て、mp4への書き出し
- [x] 音のある動画・無い動画・縦の動画を混ぜてつなぐ検証（本物のffmpeg）
- [x] API（開く・書き出す・進み具合・中止）とHost/Originの検査
- [x] Dougaとのやり取り（embed）を、実際に起動して検証
- [x] 画面（範囲を決めて並べる・順番の入れ替え・音量・書き出し）
- [ ] Dougaの中での通しの確認（Windows）と、最初のRelease

### フェーズ2 テロップ
- [x] ASS字幕で文字・縁取り・色・位置・余白・表示時間
- [x] 本物のffmpegで、出ている所と出ていない所の絵が変わることを検証
- [x] 画面でのテロップの編集
- [ ] 画面に重ねたプレビュー（フェーズ4で、書き出しと同じ絵を出す）

### フェーズ3 画像と立ち絵
- [ ] `overlay` で画像を重ねる、表示区間

### フェーズ4 プレビュー
- [ ] canvasでの当たり付け、区間だけ書き出して確かめる

### フェーズ5 音声合成の接続
- [ ] 利用者が自分で入れたVOICEVOXがあれば使う（同梱はしない。規約の相手を利用者自身にする）

## 環境メモ

- ffmpegはDougaが持っているものを `--tools-dir` で渡される。単体で動かすときはPATHから探す
- 書き出しの検証はLinuxのffmpeg 6.1でも通る。配布はWindows向け
