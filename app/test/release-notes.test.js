'use strict';

/**
 * 更新で変わった点の出し方を検証する。
 *
 * 一度読んだものが毎回並ぶと、読む気が失せて本当に新しい項目まで
 * 見落とす。増えた分だけが出ることを確かめる。
 */

const { group, check, done } = require('./helper');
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

  group('版の番号では決めない');
  check('番号で引ける', notes.notesFor('0.2.0').length > 0);
  check('知らない番号は空', notes.notesFor('9.9.9').length === 0);
  check(
    '版をまたいで数える',
    notes.allNotes().length >= notes.notesFor('0.2.0').length,
    '番号が動かない更新でも新しい項目を出せるように'
  );

  done('release-notes');
})();
