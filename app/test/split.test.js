'use strict';

/**
 * 画面を分けて、配信を同時に見る。
 *
 * 枠の中身が押すたびに入れ替わると目で追えなくなるので、今の割り当ては
 * できるだけ残す。音は既定で 1 つだけ鳴らす。全部鳴ると何を言っているか
 * 分からなくなる。
 */

const { group, check, done } = require('./helper');
const split = require('../src/shared/split');

(() => {
  group('分け方');
  check('既定は分けない', split.layoutFrom({}) === 'one');
  check('何も渡されなくても落ちない', split.layoutFrom(null) === 'one');
  check('選んだものを使う', split.layoutFrom({ splitLayout: 'four' }) === 'four');
  check('知らない値は既定に戻す', split.layoutFrom({ splitLayout: 'なにか' }) === 'one');
  check('分けないときの枠は 1 つ', split.panesOf('one') === 1);
  check('左右は 2 つ', split.panesOf('two') === 2);
  check('3 つ', split.panesOf('three') === 3);
  check('4 つ', split.panesOf('four') === 4);
  check('知らない分け方でも落ちない', split.panesOf('なにか') === 1);
  check('全てに名前がある', split.LAYOUTS.every((one) => one.id && one.name && one.panes >= 1));
})();

(() => {
  group('音');
  check('既定は 1 つだけ', split.soundFrom({}) === 'focus');
  check('全部も選べる', split.soundFrom({ splitSound: 'all' }) === 'all');
  check('知らない値は既定に戻す', split.soundFrom({ splitSound: 'なにか' }) === 'focus');
  check(
    '選んでいるもの以外を消す',
    split.mutedIn([1, 2, 3], 2, 'focus').join() === '1,3',
    split.mutedIn([1, 2, 3], 2, 'focus')
  );
  check('全部鳴らす設定では消さない', split.mutedIn([1, 2, 3], 2, 'all').length === 0);
  check(
    '選んでいるものが枠に無ければ、先頭を鳴らす',
    split.mutedIn([1, 2, 3], 9, 'focus').join() === '2,3',
    split.mutedIn([1, 2, 3], 9, 'focus')
  );
  check('空きは数に入れない', split.mutedIn([1, null, null], 1, 'focus').length === 0);
  check('何も無くても落ちない', split.mutedIn(null, 1, 'focus').length === 0);
})();

(() => {
  group('どの枠に何を入れるか');
  const fill = (panes, have, focus, layout) => split.fill(panes, have, focus, layout).join();

  check('何も決まっていなければ、順に入れる', fill([], [1, 2, 3], 1, 'two') === '1,2');
  check('枠の数だけ入る', fill([], [1, 2, 3, 4, 5], 1, 'four') === '1,2,3,4');
  check('タブが足りなければ空きのまま', fill([], [1], 1, 'four') === '1,,,');
  check('今の割り当ては残す', fill([3, 1], [1, 2, 3], 3, 'two') === '3,1');
  check(
    '閉じられたタブの枠に、別のものが入る',
    fill([3, 1], [1, 2], 1, 'two') === '2,1',
    split.fill([3, 1], [1, 2], 1, 'two')
  );
  check(
    '残っているほうは動かさない',
    split.fill([3, 1], [1, 2], 1, 'two')[1] === 1,
    split.fill([3, 1], [1, 2], 1, 'two')
  );
  check(
    '選んでいるタブは必ず出す',
    split.fill([1, 2], [1, 2, 3], 3, 'two').includes(3),
    split.fill([1, 2], [1, 2, 3], 3, 'two')
  );
  check(
    '空きがあれば、そこへ入れる',
    fill([1, null], [1, 2, 3], 3, 'two') === '1,3',
    split.fill([1, null], [1, 2, 3], 3, 'two')
  );
  check(
    '空きが無ければ、先頭を入れ替える',
    fill([1, 2], [1, 2, 3], 3, 'two') === '3,2',
    split.fill([1, 2], [1, 2, 3], 3, 'two')
  );
  check('同じものを 2 つの枠に入れない', fill([1, 1], [1, 2], 1, 'two') === '1,2');
  check('枠を減らしたら、はみ出た分は落とす', fill([1, 2, 3, 4], [1, 2, 3, 4], 1, 'two') === '1,2');
  check(
    '枠を増やしたら、今の並びのまま足す',
    fill([1, 2], [1, 2, 3, 4], 1, 'four') === '1,2,3,4'
  );
  check('何も渡されなくても落ちない', split.fill(null, null, null, 'two').join() === ',');
})();

(() => {
  group('枠を押したときの合図');
  const code = split.focusScript();
  check('印を出す', code.includes(split.MARK));
  check('押した所で出す', code.includes('pointerdown'));
  check('一度だけ入れる', code.includes('__dougaPane'));
  check('文として組み立てられる', typeof new Function(code) === 'function');
})();

done('split');
