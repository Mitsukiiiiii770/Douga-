# 依頼: Douga に「GIF」タブを追加する

Douga に、ダウンロードした動画から GIF を作る機能を足してください。
編集画面と変換の中身は、別プロジェクトの **gifmaker** が持っています（ソースは、このリポジトリの `gifmaker` ブランチに置きます。履歴は Douga とつながっていません）。Douga はその配布物を取り込んで動かし、新しい版が出たら更新します。**gifmaker の機能を Douga 側に書き直さないでください**（書き直すと、gifmaker の更新が届かなくなります）。

下のコードは、Douga の写し（コミット `0a5ded2`、Electron 33）に組み込んで、取り込み・変換・更新・終了まで動くことを確かめたものです。今のコードと違うところがあれば、今のコードに合わせてください。

## できあがりの姿

- 「キュー」と「設定」の間に「GIF」タブがある。最初は「GIF 機能を入れる」ボタンだけがあり、押すと約 21MB を取り込んで編集画面が出る
- キューの完了した動画に「GIF にする」ボタンがあり、押すとその動画が GIF タブで開く（写しは作らない）
- できたファイルは Douga の保存先に入る。「フォルダで見る」で開ける
- 設定 →「更新を確認」で、Douga と一緒に GIF 機能の新しい版も確認し、変更点を見てから更新できる
- 「起動時に更新を確認する」「見つかった更新を自動で適用する」の設定に、GIF 機能も従う

## 仕組み

```
取得元（このリポジトリの Release          Douga
  「gifmaker-latest」）
  latest.json  ── 版・SHA-256・変更点 ──▶ gifmaker.js が確認
  gifmaker-x.y.z-win32-x64.zip ─────────▶ userData/gifmaker/versions/x.y.z に展開
                                           │ 起動（標準入出力で JSON をやり取り）
                                           ▼
                        GIF タブの <iframe> に http://127.0.0.1:<空きポート>/ を表示
```

- 配布物には Python も入っているので、利用者の準備は要りません。ffmpeg は Douga が持っているものを渡します
- `protocol` は約束の版です。違う番号の配布物は取り込まず、「先に Douga を更新」と案内します。同じ番号の間は、gifmaker が新しくなっても Douga を直す必要はありません
- 知らない出来事（event）や項目は無視してください。gifmaker 側で増えることがあります

### やり取りの約束（protocol 1）

標準出力・標準入力とも、1 行に 1 つの JSON です。

| 向き | 内容 |
|---|---|
| → Douga | `{"event":"ready","url","version","protocol"}` 起動した |
| → Douga | `{"event":"opened","id","url"}` 動画を開いた。`url` を枠に出す |
| → Douga | `{"event":"failed","id","message"}` 開けなかった。`message` はそのまま利用者に見せてよい日本語 |
| → Douga | `{"event":"saved","path","name","size"}` ファイルができた |
| → Douga | `{"event":"reveal","path"}` 「フォルダで見る」が押された |
| gifmaker → | `{"command":"open","id","path"}` この動画を開く |
| gifmaker → | `{"command":"output_dir","path"}` 保存先が変わった |
| gifmaker → | 標準入力を閉じる: 変換を止め、作業ファイルを片付けて終わる |

## 手順

1. 今の Douga のコードと `CONTRIBUTING.md` を読み、下のコードが当てはまるか確かめる
2. 新しいファイルを 4 つ置く
3. 既存のファイルにつなぐ
4. `app/test/run.js` の一覧に `'gifmaker.test.js'` を足し、`npm test` と `npm run lint` を通す
5. `CHANGELOG.md`・`README.ja.md`・`README.md` と、更新後のお知らせ（`app/src/shared/release-notes.js`）に書き足す
6. アプリを起動して「確かめること」を試し、結果を報告する。GitHub への push は、私の確認を取ってから

## 守ること

- **自動更新に注意。** 手元のフォルダを直しただけでは、次の自動更新で `app/src` ごと元に戻ります。変更は配布用のブランチ（`v1`）に入る必要があります
- **`gifmaker` ブランチを `v1` や `main` に混ぜない。** 中身は別のアプリです。Douga 側の変更は、いつもどおり Douga のブランチに入れてください
- **`gifmaker-latest` の Release と `gifmaker-v…` のタグを消さない・「最新」にしない。** インストーラ版の Douga は「最新の Release」を自分の更新として読むので、入れ替わると Douga の更新が止まります
- 取り込んだ物は `userData/gifmaker` に置く。`app/` の下に置くと、ソースの更新で消えたり、控え（`versions/`）に入ったりします
- 落としたものをそのまま実行するので、`trusted-hosts.js` の確認・SHA-256 の照合・`zip.js` の不正なパスの確認を外さない
- 起動は引数の配列で渡し、`shell: true` は使わない。`detached: true` も外さない（外すと、Douga を閉じた瞬間に Windows が道連れで止め、作業ファイルが残ります）
- 画面は `<webview>` ではなく `<iframe>` に出す。`<webview>` だと、内蔵ブラウザ用の処理（広告よけ・弾幕・ショートカット）が GIF の画面にもかかります
- GIF タブの URL 欄は gifmaker の画面が出すもので、Douga 側には作らない。`userData/bin` の yt-dlp と ffmpeg を共用し、内蔵ブラウザのログイン（Cookie）は渡さない

## 気をつけるところ

- `app.js` には、起動時の更新確認（`setTimeout(…, 3000)`）と `announceUpdate` が同じ内容で 3 回書かれています（上のコミットの時点）。GIF の確認はそこに混ぜず、`gif.js` の側で行います。重複そのものを直すかは、この依頼とは分けて私に聞いてください
- Windows では、`engine`・`fallback`・`queue` のテストが元から失敗します（テスト用の `.py` を直接起動できないため）。今回の変更のせいかどうかは、変更前の結果と比べて判断してください
- `gifmaker-latest` の Release がまだ無いと、確認は「配布物が見つかりません」になります。その場合は、`latest.json` と ZIP を入れた手元のフォルダを「GIF 機能の取得元」に書けば試せます

---

## 新しいファイル

### `app/src/main/gifmaker.js`

{{gifmaker.js}}

### `app/src/renderer/gif.js`

{{gif.js}}

### `app/test/gifmaker.test.js`

{{gifmaker.test.js}}

### `app/test/fixtures/fake-gifmaker.js`

{{fake-gifmaker.js}}

---

## 既存のファイルへのつなぎ込み

### `app/src/main/index.js`

1. 冒頭に `const gifmaker = require('./gifmaker');`
2. `settings:set` の `return after;` の前に

   ```js
   if (before.downloadDir !== after.downloadDir) gifmaker.setOutputDir(after.downloadDir);
   ```
3. `settings:chooseDir` で `downloadDir` を保存した直後に `gifmaker.setOutputDir(result.filePaths[0]);`
4. `before-quit` の先頭に `gifmaker.stop();`（待たなくてよい）
5. IPC を足す

```js
/* ---------------- GIF 作成 ---------------- */

const gifCall = (work) => async (_event, value) => {
  try {
    return { ok: true, ...(await work(value)) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
};

ipcMain.handle('gif:status', () => gifmaker.status());
ipcMain.handle('gif:start', gifCall(() => gifmaker.start()));
ipcMain.handle('gif:open', gifCall((filePath) => gifmaker.open(filePath)));
ipcMain.handle('gif:stop', gifCall(() => gifmaker.stop()));
ipcMain.handle('gif:install', gifCall(() => gifmaker.install((p) => send('gif:progress', p))));
ipcMain.handle('gif:check', gifCall(async ({ auto = false } = {}) => {
  const cfg = settings.get();
  // 入れていない人のために、起動のたびに通信しない
  if (auto && (!cfg.autoUpdateCheck || !gifmaker.status().installed)) return { skipped: true };
  const found = await gifmaker.check();
  if (auto && cfg.autoUpdateApply && found.installed && found.available && !found.failedBefore) {
    return { applied: true, ...(await gifmaker.install()) };
  }
  return found;
}));

gifmaker.events.on('reveal', ({ path: filePath }) => shell.showItemInFolder(filePath));
gifmaker.events.on('stopped', () => send('gif:stopped'));
gifmaker.events.on('saved', ({ name }) => {
  // 別のことをしている間に終わったときだけ知らせる
  if (!settings.get().notifyOnComplete || !Notification.isSupported()) return;
  if (mainWindow && mainWindow.isFocused()) return;
  new Notification({ title: 'GIF ができました', body: name }).show();
});
```

### `app/src/main/settings.js`（`DEFAULTS` に足す）

```js
  // GIF 機能の取得元。空なら公式の場所。「所有者/リポジトリ」か、手元のフォルダを書くと変えられる
  gifmakerSource: '',
```

### `app/src/preload/index.js`（`douga` に足す）

```js
  gif: {
    status: () => ipcRenderer.invoke('gif:status'),
    check: (options) => ipcRenderer.invoke('gif:check', options),
    install: () => ipcRenderer.invoke('gif:install'),
    start: () => ipcRenderer.invoke('gif:start'),
    stop: () => ipcRenderer.invoke('gif:stop'),
    open: (filePath) => ipcRenderer.invoke('gif:open', filePath),
    onProgress: listen('gif:progress'),
    onStopped: listen('gif:stopped')
  },
```

### `app/src/renderer/index.html`

1. CSP の `frame-src` に `http://127.0.0.1:*` を足す（ほかの項目は変えない）
2. 「設定」の前にタブ `<button class="tab" data-tab="gif">GIF</button>`
3. `app.js` の後に `<script src="gif.js"></script>`
4. 設定タブの前に

```html
      <!-- GIF タブ。編集画面は gifmaker のものを枠の中に出す -->
      <section class="panel" data-panel="gif">
        <p class="notice" id="gif-notice" hidden></p>
        <div class="gif-setup" id="gif-setup">
          <p id="gif-setup-text">GIF 機能を確認しています…</p>
          <button id="gif-action" class="primary" hidden></button>
        </div>
        <iframe id="gif-frame" title="GIF 作成" hidden></iframe>
      </section>
```

5. 設定の「更新」の中、`update-token-box` の前に

```html
          <div class="row">
            <span class="muted" id="gif-version"></span>
            <button id="gif-update" class="ghost" hidden>GIF 機能を更新する</button>
            <button id="gif-switch" class="ghost" hidden>新しい版に切り替える</button>
          </div>
          <p class="notice" id="gif-update-status" hidden></p>
          <label class="field">
            <span>GIF 機能の取得元</span>
            <input type="text" id="gif-source" spellcheck="false" />
          </label>
```

### `app/src/renderer/app.js`（`renderJob` の、完了した動画のボタンに足す）

```js
    // 音声だけのものからは作れない
    if (!/\.(m4a|mp3|aac|opus|ogg|flac|wav)$/i.test(job.filePath)) {
      addButton('GIF にする', () => window.makeGif(job.filePath));
    }
```

### `app/src/renderer/style.css`

```css
.panel[data-panel='gif'] {
  padding: 0;
  flex-direction: column;
  overflow: hidden;
}

.panel[data-panel='gif'].is-active {
  display: flex;
}

#gif-frame {
  flex: 1;
  width: 100%;
  border: 0;
}

.gif-setup {
  margin: auto;
  max-width: 460px;
  padding: 20px;
  text-align: center;
  white-space: pre-line;
}
```

---

## 確かめること

1. GIF タブ →「GIF 機能を入れる」→ 編集画面が出る
2. キューの動画で「GIF にする」→ その動画が開く → 変換 → 保存先にファイルができる →「フォルダで見る」で開く
3. 続けて別の動画で「GIF にする」→ 開き直さずに切り替わる
4. **元の動画と、同じフォルダのほかのファイルが残っている**
5. 設定 →「更新を確認」で GIF 機能の版も確認される
6. 変換中に Douga を閉じる → 数秒後に `python.exe` が残らず、一時フォルダに `gifmaker-` で始まるものが残らない
7. 既存の機能（ダウンロード・内蔵ブラウザ・Douga 自身の更新）が変わらず動く
