'use strict';

/**
 * インストーラ版の更新を検証する。
 *
 * パッケージ化するとソースは読み取り専用の書庫に入るため、
 * ファイルを入れ替える手は使えない。新しいインストーラを落として
 * 差し替えることになるが、その経路はソース配布では一度も通らない。
 * 本物の electron-updater は差し替えて、順序と扱いだけ確かめる。
 */

const { group, check, done } = require('./helper');
const { EventEmitter } = require('events');

const mod = require('../src/main/updater-packaged');
const { PackagedUpdater } = mod;

/** electron-updater の代わり */
function fakeAuto({ version = '9.9.9', available = true, fail = null } = {}) {
  const auto = new EventEmitter();
  auto.autoDownload = true;
  auto.autoInstallOnAppQuit = true;
  auto.installed = null;

  auto.checkForUpdates = async () => {
    if (fail) throw new Error(fail);
    if (available) auto.emit('update-available', { version });
    else auto.emit('update-not-available', {});
    return { updateInfo: { version } };
  };
  auto.downloadUpdate = async () => {
    if (fail) throw new Error(fail);
    auto.emit('download-progress', { percent: 42.7 });
    auto.emit('update-downloaded', { version });
    return [];
  };
  auto.quitAndInstall = (silent, forceRunAfter) => {
    auto.installed = { silent, forceRunAfter };
  };
  return auto;
}

(async () => {
  group('部品が無い環境');
  const bare = new PackagedUpdater();
  // この環境には electron-updater が入っていないので、実際に読み込ませる
  const missing = await bare.check();
  check('落ちずに断る', missing.ok === false, missing.error);
  check('理由が分かる', /入っていません/.test(missing.error || ''), missing.error);
  check('入れ替えも断る', bare.install() === false);

  group('新しい版がある場合');
  const updater = new PackagedUpdater();
  const auto = fakeAuto({ version: '1.2.3' });
  updater.load(auto);

  const states = [];
  updater.on('state', (s) => states.push(s));

  const found = await updater.check();
  check('版を返す', found.ok && found.version === '1.2.3', found);
  check('あることが分かる', found.available === true);
  check('画面へ知らせる', states.some((s) => s.state === 'available'), states);

  const got = await updater.download();
  check('落とせる', got.ok === true);
  check(
    '進み具合を知らせる',
    states.some((s) => s.state === 'downloading' && s.percent === 43),
    states
  );
  check('準備できたことを知らせる', states.some((s) => s.state === 'ready'));

  group('入れ替え');
  check('押されたら入れ替える', updater.install() === true);
  check('黙って閉じない', auto.installed && auto.installed.silent === false, auto.installed);
  check('入れ替え後に開き直す', auto.installed && auto.installed.forceRunAfter === true);

  group('勝手に動かさない');
  check(
    '確認しただけでは落とさない',
    auto.autoDownload === false,
    '落とすのは押されたときだけ'
  );
  check(
    '終了時に勝手に入れ替えない',
    auto.autoInstallOnAppQuit === false,
    '作業中に閉じると困る'
  );

  group('最新だった場合');
  const latest = new PackagedUpdater();
  latest.load(fakeAuto({ available: false }));
  const none = await latest.check();
  check('あると言わない', none.ok && none.available === false, none);

  group('失敗した場合');
  const broken = new PackagedUpdater();
  broken.load(fakeAuto({ fail: '繋がりません' }));
  const failed = await broken.check();
  check('落ちずに返す', failed.ok === false);
  check('理由を渡す', /繋がりません/.test(failed.error || ''), failed.error);
  const failedDownload = await broken.download();
  check('落とす側も同じ', failedDownload.ok === false, failedDownload.error);

  done('updater-packaged');
})();
