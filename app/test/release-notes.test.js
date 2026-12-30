'use strict';

/**
 * 更新で変わった点の出し方を検証する。
 *
 * 一度読んだものが毎回並ぶと、読む気が失せて本当に新しい項目まで
 * 見落とす。増えた分だけが出ることを確かめる。
 */

const { group, check, done } = require('./helper');
const fs = require('fs');
const path = require('path');
const notes = require('../src/shared/release-notes');

(() => {
  group('項目の印');
  const all = notes.allNotes();
  check('項目がある', all.length > 0, all.length);
  check('全てに印がある', all.every((e) => typeof e.id === 'string' && e.id), all.filter((e) => !e.id));
  const ids = notes.idsOf(all);
  check('印が重複していない', new Set(ids).size === ids.length, ids.length - new Set(ids).size);
  check(
    '全てに何と どう使うかが書いてある',
    all.every((e) => e.what && e.how),
    all.filter((e) => !e.what || !e.how).map((e) => e.id)
  );

  group('前回から増えた分だけ出す');
  check('何も見ていなければ全部', notes.unseen(all, []).length === all.length);
  check('全部見ていれば何も出ない', notes.unseen(all, ids).length === 0);
  check(
    '増えた分だけ出る',
    notes.unseen(all, ids.slice(0, ids.length - 2)).length === 2,
    '前に読んだ分は並べない'
  );
  check('印が配列でなければ全部出す', notes.unseen(all, null).length === all.length);
  check(
    '知らない印が混じっていても落ちない',
    notes.unseen(all, [...ids, 'どこにも無い印']).length === 0
  );

  group('版ごとにまとめる');
  const groups = notes.groupByVersion(all);
  check('版の数だけまとまる', groups.length === Object.keys(notes.NOTES).length, groups.map((g) => g.version));
  check('新しい版が先', notes.compareVersion(groups[0].version, groups[groups.length - 1].version) > 0, groups[0].version);
  check(
    '件数が合う',
    groups.reduce((n, g) => n + g.entries.length, 0) === all.length
  );
  check('全ての項目が版を持つ', all.every((e) => e.version), all.filter((e) => !e.version).map((e) => e.id));
  check('1 件だけでもまとまる', notes.groupByVersion([all[0]]).length === 1);
  check('空なら空', notes.groupByVersion([]).length === 0);

  group('版の新旧を数で比べる');
  check('0.10.0 は 0.9.0 より新しい', notes.compareVersion('0.10.0', '0.9.0') > 0, '文字の並びでは逆になる');
  check('同じなら 0', notes.compareVersion('1.2.3', '1.2.3') === 0);
  check('桁数が違っても比べられる', notes.compareVersion('1.2', '1.2.1') < 0);

  group('黙って既読にしない');
  check(
    '記録が無ければ全部出す',
    notes.unseen(all, undefined).length === all.length,
    '「初回だから」と黙って印を付けると、何も出ないまま二度と出なくなる'
  );

  group('版の番号では決めない');
  check('番号で引ける', notes.notesFor('0.2.0').length > 0);
  check('知らない番号は空', notes.notesFor('9.9.9').length === 0);
  check(
    '版をまたいで数える',
    notes.allNotes().length ===
      Object.keys(notes.NOTES).reduce((sum, v) => sum + notes.notesFor(v).length, 0),
    '番号が動かない更新でも新しい項目を出せるように'
  );
  check('版はいくつあってもよい', Object.keys(notes.NOTES).length >= 2);
  check(
    'どの版にも項目がある',
    Object.keys(notes.NOTES).every((v) => notes.notesFor(v).length > 0)
  );

  group('今の版の覚書がある');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  check(
    `今の版 ${pkg.version} の覚書が書いてある`,
    notes.notesFor(pkg.version).length > 0,
    '番号を上げたのに覚書が無いと、何が変わったか伝わらない'
  );
  const root = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8'));
  check('入れ物側の番号と揃っている', root.version === pkg.version, [root.version, pkg.version]);

  done('release-notes');
})();
