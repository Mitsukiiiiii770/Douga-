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
    notes.allNotes().length === notes.notesFor('0.2.0').length + notes.notesFor('0.3.0').length,
    '番号が動かない更新でも新しい項目を出せるように'
  );
  check('新しい版の項目がある', notes.notesFor('0.3.0').length > 0);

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
