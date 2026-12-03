'use strict';

/**
 * インストーラ版の更新。
 *
 * ソースのまま動かしている場合は update.js がファイルを入れ替えるが、
 * パッケージ化するとソースは app.asar という読み取り専用の書庫に入るため
 * その手は使えない。代わりに GitHub Releases に置いた新しいインストーラを
 * 落として差し替える。
 *
 * electron-updater は require した時点で動き出す類のものではないが、
 * ソース配布では不要な依存なので、使うときだけ読み込む。
 * 入っていなくてもアプリは動く（更新だけができない）。
 */

const { EventEmitter } = require('events');

class PackagedUpdater extends EventEmitter {
  constructor() {
    super();
    this.loaded = null;
    this.available = null;
  }

  /**
   * electron-updater を読み込む。入っていなければ null。
   * @param {object} [injected] テスト用の差し替え口
   */
  load(injected) {
    if (injected) {
      this.loaded = injected;
      this.harden();
      this.wire();
      return this.loaded;
    }
    if (this.loaded) return this.loaded;
    try {
      const { autoUpdater } = require('electron-updater');
      this.loaded = autoUpdater;
      this.harden();
      this.wire();
    } catch {
      this.loaded = null;
    }
    return this.loaded;
  }

  /**
   * 勝手に動く設定を切る。
   *
   * 読み込み方に関わらず効かせる。実物を読む経路にだけ書いていると、
   * 差し替えたときに素通りしてしまう。
   */
  harden() {
    const u = this.loaded;
    if (!u) return;
    // 落とすのは利用者が押したときだけ。確認しただけで回線を使わない
    u.autoDownload = false;
    // 終了時に勝手に入れ替えない。作業中に閉じると困る
    u.autoInstallOnAppQuit = false;
  }

  wire() {
    const u = this.loaded;
    if (!u || u.__dougaWired) return;
    u.__dougaWired = true;

    u.on('update-available', (info) => {
      this.available = info;
      this.emit('state', { state: 'available', version: info && info.version });
    });
    u.on('update-not-available', () => {
      this.available = null;
      this.emit('state', { state: 'up-to-date' });
    });
    u.on('download-progress', (p) => {
      this.emit('state', { state: 'downloading', percent: Math.round(p.percent || 0) });
    });
    u.on('update-downloaded', (info) => {
      this.emit('state', { state: 'ready', version: info && info.version });
    });
    u.on('error', (err) => {
      this.emit('state', { state: 'error', error: err ? err.message : '不明な問題' });
    });
  }

  /** 新しい版があるか聞く */
  async check() {
    const u = this.load();
    if (!u) {
      return { ok: false, error: '更新の部品が入っていません。入れ直してください。' };
    }
    try {
      const result = await u.checkForUpdates();
      const version = result && result.updateInfo && result.updateInfo.version;
      return { ok: true, version: version || null, available: !!this.available };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  /** 落としてくる。終わると state:'ready' が飛ぶ */
  async download() {
    const u = this.load();
    if (!u) return { ok: false, error: '更新の部品が入っていません。' };
    try {
      await u.downloadUpdate();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  /** 入れ替えて起動し直す */
  install() {
    const u = this.load();
    if (!u) return false;
    // 勝手に閉じると作業中のものが消えるので、呼ばれたときだけ
    u.quitAndInstall(false, true);
    return true;
  }
}

module.exports = new PackagedUpdater();
module.exports.PackagedUpdater = PackagedUpdater;
