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
