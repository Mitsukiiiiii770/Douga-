'use strict';

/**
 * ログイン情報の扱いを検証する。
 *
 * ここが緩むと、他人のパスワードを別のサイトに渡す・平文で置く、といった
 * 取り返しのつかない形の失敗になる。機能が動くことより、渡してはいけない
 * 相手に渡らないことを先に確かめる。
 */

const fs = require('fs');
const path = require('path');
const { group, check, done, tmpRoot } = require('./helper');
const c = require('../src/shared/credentials');

(() => {
  group('どの鍵で覚えるか');
  check('scheme とホストで決まる', c.originKey('https://a.example/login?x=1') === 'https://a.example');
  check('http と https は別物', c.originKey('http://a.example/') !== c.originKey('https://a.example/'));
  check('ポートが違えば別物', c.originKey('https://a.example:8443/') === 'https://a.example:8443');
  check('file: は対象外', c.originKey('file:///C:/x.html') === '');
  check('壊れた URL は空', c.originKey('???') === '');

  group('出してよい相手か');
  check('https は安全', c.isSecure('https://a.example/') === true);
  check('ただの http は安全でない', c.isSecure('http://a.example/') === false);
  check('localhost の http は認める', c.isSecure('http://localhost:3000/') === true);
})();

(() => {
  group('ページに出すものを選ぶ');
  const saved = [
    { origin: 'https://a.example', username: 'me', password: 'p1', secure: true, usedAt: 2 },
    { origin: 'https://a.example', username: 'sub', password: 'p2', secure: true, usedAt: 9 },
    { origin: 'https://b.example', username: 'me', password: 'p3', secure: true, usedAt: 1 },
    { origin: 'http://c.example', username: 'me', password: 'p4', secure: false, usedAt: 1 }
  ];
  const a = c.matchFor(saved, 'https://a.example/login');
  check('同じサイトのものだけ', a.length === 2 && a.every((e) => e.origin === 'https://a.example'));
  check('よく使うものが先', a[0].username === 'sub');
  check('別サイトには渡さない', c.matchFor(saved, 'https://evil.example/').length === 0);
  check(
    '似せた名前にも渡さない',
    c.matchFor(saved, 'https://a.example.evil.test/').length === 0
  );
  check(
    'https で覚えたものを http のページに渡さない',
    c.matchFor(saved, 'http://a.example/login').length === 0
  );
  check(
    'http で覚えたものは http に出してよい',
    c.matchFor(saved, 'http://c.example/login').length === 1
  );
})();

(() => {
  group('覚え直すか尋ねるか');
  const saved = [{ origin: 'https://a.example', username: 'me', password: 'p1' }];
  check('初めてなら尋ねる', c.shouldOffer(saved, { origin: 'https://b.example', username: 'me', password: 'x' }) === 'new');
  check('同じなら尋ねない', c.shouldOffer(saved, { origin: 'https://a.example', username: 'me', password: 'p1' }) === 'none');
  check('変わっていれば尋ねる', c.shouldOffer(saved, { origin: 'https://a.example', username: 'me', password: 'p9' }) === 'update');
  check('空のパスワードは尋ねない', c.shouldOffer(saved, { origin: 'https://a.example', username: 'me', password: '' }) === 'none');

  group('まとめ方');
  const merged = c.mergeEntry(saved, { origin: 'https://a.example', username: 'me', password: 'p9', savedAt: 5 });
  check('同じサイトの同じ名前は 1 件', merged.filter((e) => e.username === 'me').length === 1);
  check('新しいほうが残る', merged[0].password === 'p9');

  let many = [];
  for (let i = 0; i < c.MAX_ENTRIES + 20; i++) {
    many = c.mergeEntry(many, { origin: `https://s${i}.example`, username: 'u', password: 'p', savedAt: i });
  }
  check('上限で頭打ちになる', many.length === c.MAX_ENTRIES, many.length);
})();

(() => {
  group('保管庫');
  const passwords = require('../src/main/passwords');
  const file = path.join(tmpRoot, 'passwords.json');

  // 暗号が使えない環境のふり
  passwords.useCrypto(null);
  passwords.useFile(file);
  check('暗号が無ければ使えないと答える', passwords.available() === false);
  check('暗号が無ければ保存しない', passwords.put({ origin: 'https://a.example', username: 'me', password: 'p' }) === false);
  check('暗号が無ければファイルも作らない', fs.existsSync(file) === false);

  // OS の暗号の代わり。中身が読めないことだけ真似る
  const fake = {
    available: () => true,
    encrypt: (text) => Buffer.from(Buffer.from(text, 'utf8').map((b) => b ^ 0x5a)),
    decrypt: (buf) => Buffer.from(Buffer.from(buf).map((b) => b ^ 0x5a)).toString('utf8')
  };
  passwords.useCrypto(fake);
  passwords.useFile(file);

  check('使えると答える', passwords.available() === true);
  check('保存できる', passwords.put({ origin: 'https://a.example', username: 'me', password: 'hunter2' }) === true);

  const raw = fs.readFileSync(file, 'utf8');
  check('ファイルに平文のパスワードが出ない', !raw.includes('hunter2'), raw.slice(0, 80));
  check('利用者名も平文で出ない', !raw.includes('me"'), raw.slice(0, 80));

  passwords.useFile(file); // 読み直し
  const got = passwords.forPage('https://a.example/login');
  check('読み戻せる', got.length === 1 && got[0].password === 'hunter2');
  check('一覧にパスワードは含めない', JSON.stringify(passwords.list()).includes('hunter2') === false);

  check('同じ中身なら尋ねない', passwords.offerFor({ origin: 'https://a.example', username: 'me', password: 'hunter2' }) === 'none');
  check('違う中身なら尋ねる', passwords.offerFor({ origin: 'https://a.example', username: 'me', password: 'x' }) === 'update');

  check('消せる', passwords.remove({ origin: 'https://a.example', username: 'me' }) === true);
  check('消えている', passwords.forPage('https://a.example/login').length === 0);

  // 別の PC に持ち込まれた場合（鍵が合わない）
  passwords.put({ origin: 'https://b.example', username: 'you', password: 'zzz' });
  passwords.useCrypto({
    available: () => true,
    encrypt: fake.encrypt,
    decrypt: () => {
      throw new Error('鍵が違う');
    }
  });
  passwords.useFile(file);
  check('読めない場合は何も出さない', passwords.forPage('https://b.example/').length === 0);
  check('読めなくてもファイルは残す', fs.existsSync(file) === true);
})();

done('credentials');
