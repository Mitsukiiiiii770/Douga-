'use strict';

/**
 * 保存先の分け方を検証する。
 *
 * ここで作った名前はそのままフォルダ名になる。Windows で作れない名前を
 * 返すと、保存の段階で失敗する。緩いほうに合わせると Windows でだけ
 * 落ちるので、制限の厳しいほうに揃える。
 */

const path = require('path');
const { group, check, done } = require('./helper');
const f = require('../src/shared/foldering');

const at = new Date(2026, 11, 4);
const sub = (pattern, pageUrl) => f.subfolderFor({ pattern, pageUrl, at });

(() => {
  group('分け方');
  check('分けない設定では空', sub('', 'https://a.example/v') === '');
  check('サイトごと', sub('site', 'https://www.hanime.tv/videos/x') === 'hanime.tv');
  check('日付ごと', sub('date', 'https://a.example/v') === '2026-12-04');
  // どの OS でも同じ形で返す。OS ごとの区切りに直すのは resolveOutDir。
  // ここで path.sep を混ぜると、種類ごとの分け方が付ける / と混ざる
  check(
    'サイトと日付',
    sub('site/date', 'https://a.example/v') === 'a.example/2026-12-04',
    sub('site/date', 'https://a.example/v')
  );
  check(
    'どの OS でも同じ形で返す',
    !sub('site/date', 'https://a.example/v').includes('\\'),
    sub('site/date', 'https://a.example/v')
  );
  check(
    '本当の道にするときに OS の区切りへ直す',
    f.resolveOutDir(path.join('C:', 'out'), { pattern: 'site/date', pageUrl: 'https://a.example/v', at }) ===
      path.join('C:', 'out', 'a.example', '2026-12-04')
  );
  check('www は落とす', sub('site', 'https://www.a.example/v') === 'a.example');
  check('知らない指定は無視する', sub('nonsense', 'https://a.example/v') === '');

  group('フォルダ名として安全にする');
  check('使えない文字を置き換える', f.safeSegment('a<b>:c"d/e\\f|g?h*i') === 'a_b__c_d_e_f_g_h_i');
  check(
    '末尾の点と空白を落とす',
    f.safeSegment('名前...  ') === '名前',
    'Windows が勝手に落とすので、先に落として食い違いを防ぐ'
  );
  check('予約名を避ける', f.safeSegment('CON') === '_CON', 'そのままでは作れない');
  check('小文字の予約名も', f.safeSegment('nul') === '_nul');
  check('長すぎる名前を切る', f.safeSegment('あ'.repeat(200)).length <= 80);
  check('日本語はそのまま', f.safeSegment('動画サイト') === '動画サイト');
  check('空でも落ちない', f.safeSegment('') === '');
  check('null でも落ちない', f.safeSegment(null) === '');

  group('URL が読めない場合');
  check('壊れていても分けられる', sub('site', 'これは URL ではない') === 'unknown');
  check('空でも落ちない', sub('site', '') === 'unknown');
  check('日付だけなら URL は要らない', sub('date', '') === '2026-12-04');

  group('保存先の組み立て');
  const base = path.join('C:', 'out');
  check('分けない設定では元のまま', f.resolveOutDir(base, { pattern: '' }) === base);
  check(
    '分ける設定では下に作る',
    f.resolveOutDir(base, { pattern: 'site', pageUrl: 'https://a.example/v', at }) ===
      path.join(base, 'a.example')
  );
  check(
    '指定が無ければ元のまま',
    f.resolveOutDir(base, {}) === base,
    '設定を読めなくても保存できなくならないように'
  );

  group('選択肢');
  check('4 つ用意している', f.PATTERNS.length === 4);
  check('先頭は分けない', f.PATTERNS[0].id === '');
  check('全てに表示名がある', f.PATTERNS.every((p) => !!p.label));

  done('foldering');
})();
