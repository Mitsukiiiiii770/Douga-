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

```js
'use strict';

/**
 * GIF 作成（gifmaker）の取り込み・更新・起動。
 *
 * gifmaker は別のプロジェクトで作っている。ソースを写すと、向こうを直すたびに
 * こちらも直すことになるため、出来上がった配布物をそのまま取ってきて動かす。
 * 中身には触らず、決まった約束（PROTOCOL）だけでやり取りする。
 *
 *   取得元/latest.json   … 最新版の番号・大きさ・SHA-256・変更点
 *   取得元/gifmaker-*.zip … 展開するだけで動く一式（Python も入っている）
 *
 * 置き場は userData/gifmaker。ソースの更新（update.js）は app/src を入れ替えるので、
 * そこに置くと消える。版ごとに別のフォルダに展開し、使うものだけを切り替える。
 * 動いている最中でも取り込めて、起動に失敗したら前の版に戻せる。
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const { app } = require('electron');

const zip = require('./zip');
const settings = require('./settings');
const binaries = require('./binaries');
const trusted = require('../shared/trusted-hosts');

/**
 * 配布物を載せている Release の印。いつも同じ場所に最新版がある。
 * 「最新の Release」は使わない。そこは Douga 自身のインストーラの更新が使っている。
 */
const RELEASE_TAG = 'gifmaker-latest';

/** 公式の取得元。設定が空ならここを使う。設定に書き込まないので、場所が変わってもここを直せば全員に効く */
const DEFAULT_SOURCE = 'Mitsukiiiiii770/Douga-';

/** 話せる約束の版。配布物の protocol がこれと違えば取り込まない */
const PROTOCOL = 1;
const PLATFORM = 'win32-x64';

/** 配布物は 20MB ほど。桁違いに大きいものは、落とし切る前にやめる */
const MAX_PACKAGE_BYTES = 200 * 1024 * 1024;
const MAX_INDEX_BYTES = 1024 * 1024;

/** 取り込んだ直後は、ウイルス対策の検査で起動に時間がかかることがある */
const START_TIMEOUT_MS = 60 * 1000;
const REPLY_TIMEOUT_MS = 30 * 1000;
/** 変換を止めて作業ファイルを消すまで待つ時間 */
const STOP_TIMEOUT_MS = 6 * 1000;
const NETWORK_TIMEOUT_MS = 30 * 1000;

class GifmakerError extends Error {}

/** saved（保存した）/ reveal（フォルダで見せてほしい）/ stopped（止まった） */
const events = new EventEmitter();

/** テストで差し替える */
const io = { spawn, https, platform: `${process.platform}-${process.arch}` };

/* ---------------- 置き場と記録 ---------------- */

function homeDir() {
  return path.join(app.getPath('userData'), 'gifmaker');
}

function versionDir(version) {
  return path.join(homeDir(), 'versions', version);
}

function readState() {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(homeDir(), 'state.json'), 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function writeState(patch) {
  const next = { ...readState(), ...patch };
  fs.mkdirSync(homeDir(), { recursive: true });
  // 書いている途中で落ちても、前の記録が壊れないようにする
  const temp = path.join(homeDir(), 'state.json.part');
  fs.writeFileSync(temp, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(temp, path.join(homeDir(), 'state.json'));
  return next;
}

/** 版の番号はフォルダ名にもなる。数字と点以外は受け付けない */
function validVersion(version) {
  return typeof version === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version);
}

function isNewer(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/** 展開済みの版の説明書きを読む。使えないものは null */
function manifest(version) {
  if (!validVersion(version)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(path.join(versionDir(version), 'gifmaker.json'), 'utf8'));
    const file = zip.safePath(data.entry.file);
    if (data.protocol !== PROTOCOL || data.version !== version || !file) return null;
    if (!fs.existsSync(path.join(versionDir(version), file))) return null;
    return { file, args: (data.entry.args || []).map(String) };
  } catch {
    return null;
  }
}

function installedVersion() {
  const { current } = readState();
  return manifest(current) ? current : null;
}

/* ---------------- 取得元 ---------------- */

/**
 * 取得元。ふだんは DEFAULT_SOURCE。
 * 設定の gifmakerSource に「所有者/リポジトリ」か手元のフォルダを書くと、そちらを使う。
 * フォルダは GitHub に載せる前の確認用（パッチ置き場と同じ考え方）。
 */
function source() {
  const value = String(settings.get().gifmakerSource || '').trim() || DEFAULT_SOURCE;
  if (/^[\w.-]+\/[\w.-]+$/.test(value)) {
    // API ではなく配布用の URL を使う。API の回数制限（1 時間 60 回）を使わずに済む
    return { url: `https://github.com/${value}/releases/download/${RELEASE_TAG}/` };
  }
  if (value && path.isAbsolute(value)) return { dir: value };
  throw new GifmakerError('GIF 機能の取得元の書き方が正しくありません。設定の「GIF 機能の取得元」を空にすると、元に戻ります。');
}

async function load(name, { limit, onProgress } = {}) {
  const from = source();
  if (from.dir) {
    const file = path.join(from.dir, name);
    try {
      return await fs.promises.readFile(file);
    } catch {
      throw new GifmakerError(`取得元のフォルダに ${name} がありません: ${from.dir}`);
    }
  }
  return download(from.url + name, { limit, onProgress });
}

function download(url, { limit, onProgress }, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 8) return reject(new GifmakerError('リダイレクトが多すぎます'));
    // 落としたものを実行するので、飛び先が GitHub の持ち物かを毎回確かめる
    if (!trusted.isTrusted(url)) return reject(new GifmakerError(trusted.refusal(url)));
    const request = io.https.get(url, { headers: { 'User-Agent': 'Douga' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        return resolve(download(next, { limit, onProgress }, redirects + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(
          new GifmakerError(
            res.statusCode === 404
              ? 'GIF 機能の配布物が見つかりません。まだ公開されていないか、取得元の設定が違います。'
              : `GIF 機能を取得できませんでした (HTTP ${res.statusCode})`
          )
        );
      }
      const total = Number(res.headers['content-length'] || 0);
      const chunks = [];
      let received = 0;
      res.on('data', (chunk) => {
        received += chunk.length;
        if (received > limit) return request.destroy(new GifmakerError('配布物が大きすぎるため中止しました'));
        chunks.push(chunk);
        if (onProgress) onProgress({ received, total });
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      // 途中で切れると end が来ない
      res.on('error', reject);
      res.on('aborted', () => reject(new GifmakerError('取得の途中で接続が切れました')));
    });
    request.setTimeout(NETWORK_TIMEOUT_MS, () =>
      request.destroy(new GifmakerError('取得元から応答がありません。ネット接続を確認してください。'))
    );
    request.on('error', reject);
  });
}

/* ---------------- 確認と取り込み ---------------- */

async function latest() {
  let data;
  try {
    data = JSON.parse((await load('latest.json', { limit: MAX_INDEX_BYTES })).toString('utf8'));
  } catch (err) {
    if (err instanceof SyntaxError) throw new GifmakerError('最新版の案内を読めませんでした。時間をおいて試してください。');
    throw err;
  }
  const ok =
    data &&
    data.app === 'gifmaker' &&
    validVersion(data.version) &&
    Number.isInteger(data.protocol) &&
    /^[\w.-]+\.zip$/.test(data.file || '') &&
    /^[0-9a-f]{64}$/.test(data.sha256 || '');
  if (!ok) throw new GifmakerError('最新版の案内の形が正しくありません。');
  return { ...data, notes: Array.isArray(data.notes) ? data.notes.map(String) : [] };
}

/**
 * 新しい版があるか調べる。
 *
 * @returns {Promise<{installed: string|null, latest: string, notes: string[],
 *   available: boolean, needsDouga: boolean, failedBefore: boolean}>}
 *   needsDouga … 約束の版が違う。Douga 自体の更新が先に要る（今の版はそのまま使える）
 *   failedBefore … 前に取り込んで起動できなかった版。自動では入れ直さない
 */
async function check() {
  const found = await latest();
  const installed = installedVersion();
  const newer = !installed || isNewer(found.version, installed);
  const usable = found.protocol === PROTOCOL && (!found.platform || found.platform === PLATFORM);
  return {
    installed,
    latest: found.version,
    size: found.size || 0,
    notes: found.notes,
    available: newer && usable,
    needsDouga: newer && found.protocol !== PROTOCOL,
    failedBefore: readState().failed === found.version
  };
}

let installing = null;

/** 最新版を取り込む。二度押されても一度しか走らない */
function install(onProgress) {
  if (!installing) {
    installing = doInstall(onProgress).finally(() => {
      installing = null;
    });
  }
  return installing;
}

async function doInstall(onProgress) {
  if (io.platform !== PLATFORM) {
    throw new GifmakerError('GIF 機能は Windows（64 ビット）でだけ使えます。');
  }
  const found = await latest();
  if (found.protocol !== PROTOCOL) {
    throw new GifmakerError('この版の GIF 機能を使うには、先に Douga を更新してください。');
  }

  const buf = await load(found.file, { limit: MAX_PACKAGE_BYTES, onProgress });
  const sum = crypto.createHash('sha256').update(buf).digest('hex');
  if (sum !== found.sha256) {
    throw new GifmakerError('取得したファイルが壊れています。もう一度試してください。');
  }

  // 途中で落ちた展開を完成品と取り違えないよう、別名で展開し切ってから改名する
  const dest = versionDir(found.version);
  const temp = `${dest}.part`;
  await fs.promises.rm(temp, { recursive: true, force: true });
  for (const [name, body] of zip.extract(buf)) {
    const to = path.join(temp, name);
    await fs.promises.mkdir(path.dirname(to), { recursive: true });
    await fs.promises.writeFile(to, body);
  }
  if (running && running.version === found.version) await stop();
  await fs.promises.rm(dest, { recursive: true, force: true });
  await renameWhenFree(temp, dest);
  if (!manifest(found.version)) throw new GifmakerError('取り込んだ GIF 機能の中身が正しくありません。');

  const before = installedVersion();
  writeState({
    current: found.version,
    previous: before && before !== found.version ? before : readState().previous || null,
    failed: null
  });
  removeOldVersions();
  // 動いている版はそのまま。次に起動したときから新しい版になる
  return { version: found.version, notes: found.notes, restartNeeded: !!running };
}

/** 展開した直後は、ウイルス対策がファイルをつかんでいて改名を断られることがある */
async function renameWhenFree(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fs.promises.rename(from, to);
    } catch (err) {
      if (attempt >= 20) throw err;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

/** 今の版と 1 つ前だけ残す */
function removeOldVersions() {
  const { current, previous } = readState();
  const keep = new Set([current, previous, running && running.version]);
  let names = [];
  try {
    names = fs.readdirSync(path.join(homeDir(), 'versions'));
  } catch {
    return;
  }
  for (const name of names) {
    if (keep.has(name)) continue;
    try {
      fs.rmSync(path.join(homeDir(), 'versions', name), { recursive: true, force: true });
    } catch {
      /* 使用中なら、次に取り込んだときに消える */
    }
  }
}

/* ---------------- 起動とやり取り ---------------- */

/** @type {null | {version: string, child: object, url: string, waiting: Map}} */
let running = null;
let starting = null;

/** 起動する。動いていればそのまま使う。 @returns {Promise<{url: string, version: string}>} */
async function start() {
  if (running) return { url: running.url, version: running.version };
  if (!starting) {
    starting = startWithFallback().finally(() => {
      starting = null;
    });
  }
  return starting;
}

async function startWithFallback() {
  const version = installedVersion();
  if (!version) throw new GifmakerError('GIF 機能がまだ入っていません。');
  try {
    return await launch(version);
  } catch (err) {
    const { previous } = readState();
    if (!manifest(previous)) throw err;
    // 新しい版が動かないときは、黙って使えなくなるより前の版で動かす
    const result = await launch(previous);
    writeState({ current: previous, previous: null, failed: version });
    return { ...result, fellBackFrom: version };
  }
}

function launch(version) {
  const entry = manifest(version);
  const dir = versionDir(version);
  const cfg = settings.get();
  const ffmpeg = binaries.ffmpeg();
  const args = [...entry.args, '--output-dir', cfg.downloadDir, '--theme', 'dark'];
  // ffmpeg と同じ場所に ffprobe がある。gifski.exe も userData/bin に置けば使われる
  for (const toolDir of new Set([ffmpeg && path.dirname(ffmpeg), binaries.userBinDir()])) {
    if (toolDir) args.push('--tools-dir', toolDir);
  }

  return new Promise((resolve, reject) => {
    const child = io.spawn(path.join(dir, entry.file), args, {
      cwd: dir,
      windowsHide: true,
      // 付けないと、Douga が終わった瞬間に Windows が道連れで止め、作業ファイルが残る。
      // 取り残される心配は無い。標準入力が閉じると、自分で片付けて終わる
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    const self = { version, child, url: null, waiting: new Map() };
    let stderr = '';
    let rest = '';

    const timer = setTimeout(() => {
      fail('GIF 機能の起動に時間がかかりすぎたため中止しました。');
    }, START_TIMEOUT_MS);

    function fail(message) {
      clearTimeout(timer);
      kill(child);
      reject(new GifmakerError(stderr.trim() ? `${message}\n${stderr.trim().slice(-600)}` : message));
    }

    child.on('error', (err) => fail(`GIF 機能を起動できません: ${err.message}`));
    child.stdin.on('error', () => {
      /* 先に終わっていた。close で片付ける */
    });
    // 読み捨てでも受け取らないと、あふれて相手が止まる
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (text) => {
      stderr = (stderr + text).slice(-4000);
    });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (text) => {
      const lines = (rest + text).split('\n');
      rest = lines.pop();
      for (const line of lines) {
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (message && message.event) receive(message);
      }
    });
    child.on('close', () => {
      fail('GIF 機能が起動の途中で止まりました。');
      for (const { reject: give } of self.waiting.values()) give(new GifmakerError('GIF 機能が止まりました。'));
      self.waiting.clear();
      if (running === self) {
        running = null;
        events.emit('stopped');
      }
    });

    function receive(message) {
      if (message.event === 'ready') {
        // この PC の中だけで待ち受けているものしか、画面に出さない
        if (message.protocol !== PROTOCOL || !/^http:\/\/127\.0\.0\.1:\d+\//.test(message.url || '')) {
          return fail('GIF 機能の約束の版が合いません。');
        }
        clearTimeout(timer);
        self.url = message.url;
        running = self;
        resolve({ url: self.url, version });
      } else if (message.event === 'opened' || message.event === 'failed') {
        const wait = self.waiting.get(message.id);
        if (!wait) return;
        self.waiting.delete(message.id);
        if (message.event === 'opened') wait.resolve({ url: message.url });
        else wait.reject(new GifmakerError(message.message || '動画を開けませんでした。'));
      } else if (message.event === 'saved' || message.event === 'reveal') {
        events.emit(message.event, message);
      }
      // 知らない出来事は無視する。向こうが新しくなって増えることがある
    }
  });
}

let nextId = 1;

/**
 * 動画を渡して開かせる。写しは作られず、元のファイルは書き換えられない。
 * @returns {Promise<{url: string}>} 画面に出す URL
 */
async function open(filePath) {
  await start();
  const self = running;
  if (!self) throw new GifmakerError('GIF 機能が止まりました。もう一度試してください。');
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      self.waiting.delete(id);
      reject(new GifmakerError('動画を開くのに時間がかかりすぎています。もう一度試してください。'));
    }, REPLY_TIMEOUT_MS);
    const finish = (then) => (value) => {
      clearTimeout(timer);
      then(value);
    };
    self.waiting.set(id, { resolve: finish(resolve), reject: finish(reject) });
    send(self, { command: 'open', id, path: filePath });
  });
}

/** 保存先の設定が変わったときに伝える。動いていなければ、次の起動で渡る */
function setOutputDir(dir) {
  if (running) send(running, { command: 'output_dir', path: dir });
}

function send(self, message) {
  self.child.stdin.write(JSON.stringify(message) + '\n');
}

/** 止める。変換中でも、作業ファイルを片付けてから終わる */
function stop() {
  const self = running;
  if (!self) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => kill(self.child), STOP_TIMEOUT_MS);
    self.child.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
    // 標準入力を閉じると終わる約束。Douga が突然落ちたときも同じ道を通る
    self.child.stdin.end();
  });
}

/** 中で ffmpeg を動かすので、子まで止める */
function kill(child) {
  if (child.exitCode !== null || !child.pid) return;
  if (process.platform === 'win32') {
    execFile('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true }, () => {});
  } else {
    child.kill('SIGKILL');
  }
}

function status() {
  return {
    installed: installedVersion(),
    running: running ? running.version : null,
    url: running ? running.url : null,
    failed: readState().failed || null
  };
}

module.exports = {
  PROTOCOL,
  events,
  io,
  status,
  check,
  install,
  start,
  open,
  setOutputDir,
  stop,
  isNewer
};
```

### `app/src/renderer/gif.js`

```js
'use strict';

/* global $, api, showTab, note */

/**
 * GIF タブ。app.js の後に読み込む（上の 4 つは app.js のもの）。
 *
 * 編集画面そのものは gifmaker が持っていて、ここでは枠の中に出すだけ。
 * 画面の直しは gifmaker 側で済み、こちらは触らなくてよい。
 */

const gifFrame = $('gif-frame');

/** 枠に出すか、案内を出すか */
function showGifFrame(url) {
  // 同じ画面の中で #source=… だけが変わるときは、読み直しにならず動画だけが開く
  gifFrame.src = url;
  gifFrame.hidden = false;
  $('gif-setup').hidden = true;
}

function showGifSetup({ text, button = null, isError = false }) {
  gifFrame.hidden = true;
  gifFrame.removeAttribute('src');
  $('gif-setup').hidden = false;
  note('gif-setup-text', text, isError);
  const action = $('gif-action');
  action.hidden = !button;
  if (button) {
    action.textContent = button.label;
    action.onclick = button.run;
  }
}

async function openGifTab() {
  const state = await api.gif.status();
  if (state.running) {
    if (gifFrame.hidden) showGifFrame(state.url);
    return true;
  }
  if (!state.installed) {
    showGifSetup({
      text: 'ダウンロードした動画から GIF を作れます。最初に一度だけ、部品（約 21MB）を取り込みます。',
      button: { label: 'GIF 機能を入れる', run: installGif }
    });
    return false;
  }
  showGifSetup({ text: 'GIF 機能を起動しています…' });
  const result = await api.gif.start();
  if (!result.ok) {
    showGifSetup({ text: result.error, isError: true, button: { label: 'もう一度', run: openGifTab } });
    return false;
  }
  if (result.fellBackFrom) {
    note('gif-update-status', `${result.fellBackFrom} が起動できなかったため、${result.version} に戻しました。`, true);
  }
  showGifFrame(result.url);
  await renderGifVersion();
  return true;
}

async function installGif() {
  showGifSetup({ text: '取り込んでいます…' });
  const result = await api.gif.install();
  if (!result.ok) {
    showGifSetup({ text: result.error, isError: true, button: { label: 'もう一度', run: installGif } });
    return;
  }
  await openGifTab();
}

/** キューの「GIF にする」から呼ぶ */
async function makeGif(filePath) {
  showTab('gif');
  if (!(await openGifTab())) return;
  const result = await api.gif.open(filePath);
  if (result.ok) showGifFrame(result.url);
  else note('gif-notice', result.error, true);
}

// app.js から呼べるようにする
window.makeGif = makeGif;

document.querySelector('.tab[data-tab="gif"]').addEventListener('click', () => {
  note('gif-notice', '');
  openGifTab();
});

api.gif.onProgress(({ received, total }) => {
  if (total && !$('gif-setup').hidden) {
    note('gif-setup-text', `取り込んでいます… ${Math.floor((received / total) * 100)}%`);
  }
});

api.gif.onStopped(() => {
  if (gifFrame.hidden) return;
  showGifSetup({ text: 'GIF 機能が止まりました。', button: { label: 'もう一度開く', run: openGifTab } });
});

/* ---------------- 更新 ---------------- */

async function renderGifVersion() {
  const state = await api.gif.status();
  $('gif-version').textContent = state.installed ? `GIF 機能 ${state.installed}` : 'まだ入っていません';
}

/** @param {{quiet?: boolean}} options quiet: 起動時の確認。困っていないことは言わない */
async function checkGif({ quiet = false } = {}) {
  $('gif-update').hidden = true;
  const result = await api.gif.check({ auto: quiet });
  if (result.skipped) return;
  if (!result.ok) {
    if (!quiet) note('gif-update-status', result.error, true);
    return;
  }
  if (result.applied) {
    note('gif-update-status', `${result.version} に更新しました: ${result.notes.join(' / ')}`);
    // 確認の前に GIF タブを開いていると、まだ前の版が動いている
    $('gif-switch').hidden = !result.restartNeeded;
    await renderGifVersion();
    return;
  }
  if (result.needsDouga) {
    note('gif-update-status', `新しい版 ${result.latest} を使うには、先に Douga を更新してください。`);
  } else if (result.installed && result.available) {
    note('gif-update-status', `新しい版 ${result.latest} があります: ${result.notes.join(' / ')}`);
    $('gif-update').hidden = false;
  } else if (!quiet && result.installed) {
    note('gif-update-status', '最新版です');
  }
}

$('gif-update').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  note('gif-update-status', '更新しています…');
  const result = await api.gif.install();
  button.disabled = false;
  if (!result.ok) return note('gif-update-status', result.error, true);
  button.hidden = true;
  $('gif-switch').hidden = !result.restartNeeded;
  note(
    'gif-update-status',
    result.restartNeeded
      ? `${result.version} を取り込みました。切り替えると、編集中の内容は消えます。`
      : `${result.version} に更新しました。`
  );
  await renderGifVersion();
});

$('gif-switch').addEventListener('click', async () => {
  $('gif-switch').hidden = true;
  await api.gif.stop();
  note('gif-update-status', '切り替えました。');
});

// Douga の「更新を確認」で、GIF 機能も一緒に確認する
$('update-check').addEventListener('click', () => checkGif());

$('gif-source').addEventListener('change', async (event) => {
  await api.settings.set({ gifmakerSource: event.target.value.trim() });
  await checkGif();
});

api.settings.get().then((s) => {
  $('gif-source').value = s.gifmakerSource || '';
});
renderGifVersion();
// Douga 自身の確認（3 秒後）と重ならないよう、少し後にする
setTimeout(() => checkGif({ quiet: true }).catch(() => {}), 8000);
```

### `app/test/gifmaker.test.js`

```js
'use strict';

const { fakeElectron, tmpRoot, fixture, group, check, done } = require('./helper');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { Readable } = require('stream');
const { spawn } = require('child_process');
const settings = require('../src/main/settings');
const gifmaker = require('../src/main/gifmaker');

const feed = path.join(tmpRoot, '取得元');
const home = path.join(fakeElectron.app.getPath('userData'), 'gifmaker');

/** 無圧縮の ZIP を組み立てる */
function makeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name);
    const body = Buffer.from(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(body.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, body);
    centrals.push(central, n);
    offset += 30 + n.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/** 取得元に 1 つ版を置く */
function publish(version, { protocol = 1, mode = 'ok', extra = {}, sha256, index = {} } = {}) {
  const buf = makeZip({
    'gifmaker.json': JSON.stringify({
      app: 'gifmaker', version, protocol, mode,
      entry: { file: 'python/python.exe', args: ['-m', 'backend.embed'] }
    }),
    'python/python.exe': '代役',
    ...extra
  });
  const file = `gifmaker-${version}-win32-x64.zip`;
  fs.mkdirSync(feed, { recursive: true });
  fs.writeFileSync(path.join(feed, file), buf);
  fs.writeFileSync(path.join(feed, 'latest.json'), JSON.stringify({
    app: 'gifmaker', version, protocol, platform: 'win32-x64', file, size: buf.length,
    sha256: sha256 || crypto.createHash('sha256').update(buf).digest('hex'),
    notes: [`${version} の変更点`], ...index
  }));
}

const errorOf = async (promise) => {
  try {
    await promise;
    return '';
  } catch (err) {
    return err.message;
  }
};

(async () => {
  let spawned = null;
  gifmaker.io.platform = 'win32-x64';
  gifmaker.io.spawn = (file, args, options) => {
    spawned = { file, args, options };
    return spawn(process.execPath, [fixture('fake-gifmaker.js'), ...args], options);
  };

  group('取得元');
  settings.set({ gifmakerSource: '書き間違い' });
  check('書き方が違えば、どこを直すかを伝える', (await errorOf(gifmaker.check())).includes('取得元'));
  settings.set({ gifmakerSource: feed, downloadDir: path.join(tmpRoot, '保存先') });
  check('配布物が無ければ失敗する', (await errorOf(gifmaker.check())).includes('latest.json'));

  group('初めての取り込み');
  publish('1.0.0');
  let found = await gifmaker.check();
  check('入っていなければ取り込める', found.available && found.installed === null, found);
  check('入れる前は起動しない', (await errorOf(gifmaker.start())).includes('まだ入っていません'));
  let result = await gifmaker.install();
  check('取り込める', result.version === '1.0.0' && gifmaker.status().installed === '1.0.0', result);
  found = await gifmaker.check();
  check('同じ版なら更新なし', !found.available && !found.needsDouga, found);

  group('受け取りを断るもの');
  publish('1.1.0', { sha256: '0'.repeat(64) });
  check('SHA-256 が違う', (await errorOf(gifmaker.install())).includes('壊れています'));
  publish('1.1.0', { extra: { '../../外.txt': 'x' } });
  check('外へ出るパス', (await errorOf(gifmaker.install())).includes('不正なパス'));
  publish('1.1.0', { index: { version: '../1.1.0' } });
  check('番号ではない版', (await errorOf(gifmaker.check())).includes('正しくありません'));
  publish('2.0.0', { protocol: 2 });
  found = await gifmaker.check();
  check('約束の版が違えば Douga の更新を促す', found.needsDouga && !found.available, found);
  check('約束の版が違えば取り込まない', (await errorOf(gifmaker.install())).includes('先に Douga'));
  check('断っても今の版はそのまま', gifmaker.status().installed === '1.0.0');

  group('起動とやり取り');
  const started = await gifmaker.start();
  check('画面の URL が返る', started.url.startsWith('http://127.0.0.1:'), started);
  const outputAt = spawned.args.indexOf('--output-dir');
  check('保存先を渡す', spawned.args[outputAt + 1] === path.join(tmpRoot, '保存先'), spawned.args);
  check('shell を通さない', !spawned.options.shell);
  const opened = await gifmaker.open(path.join(tmpRoot, '日本語 の動画.mp4'));
  check('動画を渡せる', opened.url.endsWith('#source=abc'), opened);
  check('開けない理由が届く', (await errorOf(gifmaker.open('無い.mp4'))).includes('見つかりません'));
  const saved = new Promise((resolve) => gifmaker.events.once('saved', resolve));
  gifmaker.setOutputDir('新しい保存先');
  check('保存の知らせが届く', (await saved).path === '新しい保存先');

  group('更新');
  publish('1.2.0');
  found = await gifmaker.check();
  check('新しい版と変更点が分かる', found.available && found.notes[0] === '1.2.0 の変更点', found);
  result = await gifmaker.install();
  check('動かしたまま取り込める', result.restartNeeded && gifmaker.status().running === '1.0.0', result);
  await gifmaker.stop();
  check('止まる', gifmaker.status().running === null);
  await gifmaker.start();
  check('次の起動で新しい版になる', gifmaker.status().running === '1.2.0');
  await gifmaker.stop();

  group('動かない版が来たとき');
  publish('1.3.0', { mode: 'broken' });
  await gifmaker.install();
  result = await gifmaker.start();
  check('前の版で動く', result.version === '1.2.0' && result.fellBackFrom === '1.3.0', result);
  found = await gifmaker.check();
  check('動かなかった版だと分かる', found.failedBefore, found);
  await gifmaker.stop();
  publish('1.10.0');
  await gifmaker.install();
  check('1.10 は 1.3 より新しい', gifmaker.isNewer('1.10.0', '1.3.0') && !gifmaker.status().failed);
  const kept = fs.readdirSync(path.join(home, 'versions')).sort();
  check('今の版と 1 つ前だけ残る', kept.join() === '1.10.0,1.2.0', kept);

  group('GitHub からの取得');
  const replies = {};
  const asked = [];
  gifmaker.io.https = {
    get: (url, _options, callback) => {
      asked.push(url);
      const { status = 200, location, body = '' } = replies[url] || { status: 404 };
      const res = Object.assign(Readable.from([Buffer.from(body)]), {
        statusCode: status,
        headers: location ? { location } : {}
      });
      setImmediate(() => callback(res));
      return Object.assign(new EventEmitter(), { setTimeout() {}, destroy() {} });
    }
  };
  const base = 'https://github.com/someone/Douga-/releases/download/gifmaker-latest/latest.json';
  // 取得元を指定して試すだけだと、何も設定していない人が使う場所の誤りに気づけない
  check('初期値は空', settings.DEFAULTS.gifmakerSource === '', settings.DEFAULTS.gifmakerSource);
  settings.set({ gifmakerSource: '' });
  await errorOf(gifmaker.check());
  check(
    '何も設定していなければ、公式の場所を見る',
    asked.pop() === 'https://github.com/Mitsukiiiiii770/Douga-/releases/download/gifmaker-latest/latest.json',
    asked
  );
  settings.set({ gifmakerSource: 'someone/Douga-' });
  check('まだ公開されていない', (await errorOf(gifmaker.check())).includes('公開されていない'));
  replies[base] = { status: 302, location: 'https://example.com/latest.json' };
  check('GitHub の外へは飛ばない', (await errorOf(gifmaker.check())).includes('example.com'));
  check('GitHub の外へは問い合わせもしない', !asked.some((url) => url.includes('example.com')), asked);
  replies[base] = { status: 302, location: 'https://release-assets.githubusercontent.com/x' };
  replies['https://release-assets.githubusercontent.com/x'] = {
    body: fs.readFileSync(path.join(feed, 'latest.json'))
  };
  found = await gifmaker.check();
  check('GitHub の配布用の場所からは受け取れる', found.latest === '1.10.0', found);

  done('gifmaker');
})();
```

### `app/test/fixtures/fake-gifmaker.js`

```js
'use strict';

/** gifmaker の代役。配布物の約束どおりに、標準入出力でやり取りする */

const { mode, version } = JSON.parse(require('fs').readFileSync('gifmaker.json', 'utf8'));
const tell = (message) => process.stdout.write(JSON.stringify(message) + '\n');

if (mode === 'broken') {
  console.error('部品が足りません');
  process.exit(1);
}

const url = 'http://127.0.0.1:50000/?embed=1&theme=dark';
process.stdout.write('JSON ではない行\n');
tell({ event: '知らない出来事' });
tell({ event: 'ready', url, version, protocol: 1, args: process.argv.slice(2) });

let rest = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (text) => {
  const lines = (rest + text).split('\n');
  rest = lines.pop();
  for (const line of lines) {
    const message = JSON.parse(line);
    if (message.command === 'output_dir') tell({ event: 'saved', path: message.path, name: 'a.gif', size: 1 });
    if (message.command !== 'open') continue;
    if (message.path.includes('無い')) tell({ event: 'failed', id: message.id, message: '動画が見つかりません。' });
    else tell({ event: 'opened', id: message.id, url: `${url}#source=abc` });
  }
});
process.stdin.on('end', () => process.exit(0));
```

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
