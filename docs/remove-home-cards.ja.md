# 札（ダウンロードタブに置くカード）の外し方

うまくいかなかったときに、この機能だけを切り離せるようにしてあります。
やり方は 2 段階です。まず止める、それでも邪魔なら消す。

## 1. 止める（コードは触らない）

設定 → ダウンロード動作 →「ダウンロードタブに札を置く」を切ります。

切ると画面から消え、中身を集める処理も走りません。並びとメモとリンクは
残るので、気が変わればそのまま戻せます。
配布するものの既定を切にしたいときは、`app/src/main/settings.js` の
`homeCards: true` を `false` にします。

## 2. 消す

コードには `札 ここから` / `札 ここまで` の印を入れてあります。
印から印までを消せば、それだけで外れます。

| 場所 | やること |
| --- | --- |
| `app/src/shared/widgets.js` | ファイルごと消す |
| `app/src/main/home.js` | ファイルごと消す |
| `app/test/widgets.test.js` / `app/test/home.test.js` | ファイルごと消す |
| `app/test/run.js` | 上の 2 つの行を消す |
| `app/src/main/index.js` | 印の区画 2 か所と、`widgets` / `home` の require を消す |
| `app/src/preload/index.js` | 印の区画と、`widgetsShared` の require を消す |
| `app/src/renderer/app.js` | 印の区画を消す（`initHome()` の呼び出しも消える） |
| `app/src/renderer/index.html` | 印の区画 2 か所を消す |
| `app/src/renderer/style.css` | 印の区画を消す |
| `app/src/main/settings.js` | `homeCards` / `homeLayout` / `homeLinks` / `homeNote` を消す |
| `app/src/main/browse-store.js` | （任意）「見かけた動画」の区画と `seenVideos` の読み込みを消す |

`browse-store.js` の分だけは任意です。残しても誰も呼ばなくなるだけで、
検査も通ります。すぐ戻すかもしれないなら残しておくほうが楽です。

消したら `node app/test/run.js` と `npx eslint .` を通します。
`preload.test.js` が、画面から参照している id と主処理の窓口の対応を見ているので、
消し残しがあればそこで止まります。

## 残るもの

`app/src/shared/url-key.js`（同じページかの判断）は、まとめて消す履歴と
「前に落とした動画です」の判定でも使っています。札を消しても残します。

## 実際に試した結果

この手順どおりに写しを作って消したところ、テスト（全スイート）と `eslint` が
そのまま通りました。印の付け忘れや、札の中からしか呼んでいない関数が
外に取り残される、といった消し残しはありません。

印が対になっているかは `app/test/widgets.test.js` が見ています。
片方だけ消えて、どこまでが対象か分からなくなることを防ぐためです。
