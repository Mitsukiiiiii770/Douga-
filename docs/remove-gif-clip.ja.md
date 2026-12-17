# GIF 切り出しの外し方

うまくいかなかったときに、この機能だけを切り離せるようにしてあります。
やり方は 2 段階です。まず止める、それでも邪魔なら消す。

## 1. 止める（コードは触らない）

設定 → ダウンロード動作 →「完了したものから GIF を作れるようにする」を切ります。

キューの「GIF」ボタンが消え、作る窓も開かなくなります。作った GIF の
ファイルはそのまま残ります。
配布するものの既定を切にしたいときは、`app/src/main/settings.js` の
`gifClip: true` を `false` にします。

## 2. 消す

コードには `GIF切り出し ここから` / `GIF切り出し ここまで` の印を入れてあります。
印から印までを消せば、それだけで外れます。

| 場所 | やること |
| --- | --- |
| `app/src/shared/gif-clip.js` | ファイルごと消す |
| `app/src/main/gif-clip.js` | ファイルごと消す |
| `app/test/gif-clip.test.js` | ファイルごと消す |
| `app/test/run.js` | 上の行を消す |
| `app/src/main/index.js` | 印の区画 2 か所を消す |
| `app/src/main/home.js` | 印の区画 2 か所を消す |
| `app/src/main/settings.js` | 印の区画を消す |
| `app/src/preload/index.js` | 印の区画 2 か所を消す |
| `app/src/renderer/app.js` | 印の区画 4 か所を消す |
| `app/src/renderer/index.html` | 印の区画 2 か所を消す |
| `app/src/renderer/style.css` | 印の区画を消す |
| `app/src/renderer/gif.js` | 印の区画を消す（decorate の行ごと） |
| `app/src/shared/widgets.js` | 印の区画（札の種類「最近作った GIF」）を消す |
| `app/src/main/postprocess.js` | （任意）`runFfmpeg` の export を戻す |

`postprocess.js` の分は任意です。`runFfmpeg` は GIF づくりのために外へ
出しただけなので、残しても誰も呼ばなくなるだけです。

消したら `node app/test/run.js` と `npx eslint .` を通します。
`preload.test.js` が、画面から参照している id と主処理の窓口の対応を見ているので、
消し残しがあればそこで止まります。

## 実際に試した結果

この手順どおりに写しを作って消したところ、テスト（全スイート）と `eslint` が
そのまま通りました。

印が対になっているかは `app/test/gif-clip.test.js` が見ています。
片方だけ消えて、どこまでが対象か分からなくなることを防ぐためです。

## GIF タブとの関係

GIF タブ（別で作っている gifmaker を取り込むほう）とは別の機能です。
こちらは「取得元が使えないときの控え」と「編集画面を開かずに 1 か所だけ
切り出したいときの近道」です。こちらを消しても GIF タブは残ります。
逆に GIF タブを消しても、こちらは ffmpeg だけで動くので残せます。

## 札との関係

札（ダウンロードタブのカード）とは別の機能です。片方だけ消せます。
GIF を消すと札の種類から「最近作った GIF」が減るだけで、他の札は残ります。
札のほうの手順は `docs/remove-home-cards.ja.md` にあります。
