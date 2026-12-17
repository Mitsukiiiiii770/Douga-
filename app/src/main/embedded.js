'use strict';

/**
 * 別プロジェクトで作っている道具を、取り込んで動かす仕組み。
 *
 * ソースを写すと、向こうを直すたびにこちらも直すことになる。出来上がった
 * 配布物をそのまま取ってきて動かし、中身には触らず、決まった約束
 * （protocol）だけでやり取りする。
 *
 *   取得元/latest.json  … 最新版の番号・大きさ・SHA-256・変更点
 *   取得元/<名前>-*.zip … 展開するだけで動く一式
 *
 * 置き場は userData の下。ソースの更新（update.js）は app/src を入れ替える
 * ので、そこに置くと消える。版ごとに別のフォルダに展開し、使うものだけを
 * 切り替える。動いている最中でも取り込めて、起動に失敗したら前の版に戻せる。
 *
 * 道具ごとの違いは受け取るだけにしてある。2 つ目を足すときにこの 500 行を
 * 写すことになると、片方だけ直されて、もう片方に穴が残る。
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

class EmbeddedError extends Error {}

/** 動く場所。配布物はこの組み合わせ向けに作られている */
const PLATFORM = 'win32-x64';

/**
 * 道具 1 つ分を組み立てる。
 *
 * @param {{
 *   home: string,          置き場のフォルダ名（userData の下）
 *   appName: string,       latest.json の app に書かれている名前
 *   manifestFile: string,  配布物の中の説明書きの名前
 *   releaseTag: string,    配布物を載せている Release の印
 *   defaultSource: string, 公式の取得元「所有者/リポジトリ」
 *   sourceKey: string,     取得元を上書きする設定の鍵
 *   protocol: number,      話せる約束の版
 *   label: string          画面に出す呼び名
 * }} options
 */
function create(options) {
  const cfg = { platform: PLATFORM, ...options };

  /** 配布物は 20MB ほど。桁違いに大きいものは、落とし切る前にやめる */
  const MAX_PACKAGE_BYTES = 200 * 1024 * 1024;
  const MAX_INDEX_BYTES = 1024 * 1024;

  /** 取り込んだ直後は、ウイルス対策の検査で起動に時間がかかることがある */
  const START_TIMEOUT_MS = 60 * 1000;
  const REPLY_TIMEOUT_MS = 30 * 1000;
  /** 変換を止めて作業ファイルを消すまで待つ時間 */
  const STOP_TIMEOUT_MS = 6 * 1000;
  const NETWORK_TIMEOUT_MS = 30 * 1000;

  /** saved（保存した）/ reveal（フォルダで見せてほしい）/ stopped（止まった） */
  const events = new EventEmitter();

  /** テストで差し替える */
  const io = { spawn, https, platform: `${process.platform}-${process.arch}` };

  /* ---------------- 置き場と記録 ---------------- */

  function homeDir() {
    return path.join(app.getPath('userData'), cfg.home);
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
      const data = JSON.parse(fs.readFileSync(path.join(versionDir(version), cfg.manifestFile), 'utf8'));
      const file = zip.safePath(data.entry.file);
      if (data.protocol !== cfg.protocol || data.version !== version || !file) return null;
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
   * 取得元。ふだんは cfg.defaultSource。
   * 設定（cfg.sourceKey）に「所有者/リポジトリ」か手元のフォルダを書くと、そちらを使う。
   * フォルダは GitHub に載せる前の確認用（パッチ置き場と同じ考え方）。
   */
  function source() {
    const value = String(settings.get()[cfg.sourceKey] || '').trim() || cfg.defaultSource;
    if (/^[\w.-]+\/[\w.-]+$/.test(value)) {
      // API ではなく配布用の URL を使う。API の回数制限（1 時間 60 回）を使わずに済む
      return { url: `https://github.com/${value}/releases/download/${cfg.releaseTag}/` };
    }
    if (value && path.isAbsolute(value)) return { dir: value };
    throw new EmbeddedError(`${cfg.label}の取得元の書き方が正しくありません。設定の「${cfg.label}の取得元」を空にすると、元に戻ります。`);
  }

  async function load(name, { limit, onProgress } = {}) {
    const from = source();
    if (from.dir) {
      const file = path.join(from.dir, name);
      try {
        return await fs.promises.readFile(file);
      } catch {
        throw new EmbeddedError(`取得元のフォルダに ${name} がありません: ${from.dir}`);
      }
    }
    return download(from.url + name, { limit, onProgress });
  }

  function download(url, { limit, onProgress }, redirects = 0) {
    return new Promise((resolve, reject) => {
      if (redirects > 8) return reject(new EmbeddedError('リダイレクトが多すぎます'));
      // 落としたものを実行するので、飛び先が GitHub の持ち物かを毎回確かめる
      if (!trusted.isTrusted(url)) return reject(new EmbeddedError(trusted.refusal(url)));
      const request = io.https.get(url, { headers: { 'User-Agent': 'Douga' } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          return resolve(download(next, { limit, onProgress }, redirects + 1));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(
            new EmbeddedError(
              res.statusCode === 404
                ? `${cfg.label}の配布物が見つかりません。まだ公開されていないか、取得元の設定が違います。`
                : `${cfg.label}を取得できませんでした (HTTP ${res.statusCode})`
            )
          );
        }
        const total = Number(res.headers['content-length'] || 0);
        const chunks = [];
        let received = 0;
        res.on('data', (chunk) => {
          received += chunk.length;
          if (received > limit) return request.destroy(new EmbeddedError('配布物が大きすぎるため中止しました'));
          chunks.push(chunk);
          if (onProgress) onProgress({ received, total });
        });
        res.on('end', () => resolve(Buffer.concat(chunks)));
        // 途中で切れると end が来ない
        res.on('error', reject);
        res.on('aborted', () => reject(new EmbeddedError('取得の途中で接続が切れました')));
      });
      request.setTimeout(NETWORK_TIMEOUT_MS, () =>
        request.destroy(new EmbeddedError('取得元から応答がありません。ネット接続を確認してください。'))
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
      if (err instanceof SyntaxError) throw new EmbeddedError('最新版の案内を読めませんでした。時間をおいて試してください。');
      throw err;
    }
    const ok =
      data &&
      data.app === cfg.appName &&
      validVersion(data.version) &&
      Number.isInteger(data.protocol) &&
      /^[\w.-]+\.zip$/.test(data.file || '') &&
      /^[0-9a-f]{64}$/.test(data.sha256 || '');
    if (!ok) throw new EmbeddedError('最新版の案内の形が正しくありません。');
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
    const usable = found.protocol === cfg.protocol && (!found.platform || found.platform === cfg.platform);
    return {
      installed,
      latest: found.version,
      size: found.size || 0,
      notes: found.notes,
      available: newer && usable,
      needsDouga: newer && found.protocol !== cfg.protocol,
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
    if (io.platform !== cfg.platform) {
      throw new EmbeddedError(`${cfg.label}は Windows（64 ビット）でだけ使えます。`);
    }
    const found = await latest();
    if (found.protocol !== cfg.protocol) {
      throw new EmbeddedError(`この版の${cfg.label}を使うには、先に Douga を更新してください。`);
    }

    const buf = await load(found.file, { limit: MAX_PACKAGE_BYTES, onProgress });
    const sum = crypto.createHash('sha256').update(buf).digest('hex');
    if (sum !== found.sha256) {
      throw new EmbeddedError('取得したファイルが壊れています。もう一度試してください。');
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
    if (!manifest(found.version)) throw new EmbeddedError(`取り込んだ${cfg.label}の中身が正しくありません。`);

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
    if (!version) throw new EmbeddedError(`${cfg.label}がまだ入っていません。`);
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
    // 名前は cfg と分ける。外側にある道具の決め事を覆い隠すと、
    // 呼び名が undefined になった文言がそのまま画面に出る
    const prefs = settings.get();
    const ffmpeg = binaries.ffmpeg();
    const args = [...entry.args, '--output-dir', prefs.downloadDir, '--theme', 'dark'];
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
        fail(`${cfg.label}の起動に時間がかかりすぎたため中止しました。`);
      }, START_TIMEOUT_MS);

      function fail(message) {
        clearTimeout(timer);
        kill(child);
        reject(new EmbeddedError(stderr.trim() ? `${message}\n${stderr.trim().slice(-600)}` : message));
      }

      child.on('error', (err) => fail(`${cfg.label}を起動できません: ${err.message}`));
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
        fail(`${cfg.label}が起動の途中で止まりました。`);
        for (const { reject: give } of self.waiting.values()) give(new EmbeddedError(`${cfg.label}が止まりました。`));
        self.waiting.clear();
        if (running === self) {
          running = null;
          events.emit('stopped');
        }
      });

      function receive(message) {
        if (message.event === 'ready') {
          // この PC の中だけで待ち受けているものしか、画面に出さない
          if (message.protocol !== cfg.protocol || !/^http:\/\/127\.0\.0\.1:\d+\//.test(message.url || '')) {
            return fail(`${cfg.label}の約束の版が合いません。`);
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
          else wait.reject(new EmbeddedError(message.message || '動画を開けませんでした。'));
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
    if (!self) throw new EmbeddedError(`${cfg.label}が止まりました。もう一度試してください。`);
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        self.waiting.delete(id);
        reject(new EmbeddedError('動画を開くのに時間がかかりすぎています。もう一度試してください。'));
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


  return {
    PROTOCOL: cfg.protocol,
    label: cfg.label,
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
}

module.exports = { create, PLATFORM, EmbeddedError };
