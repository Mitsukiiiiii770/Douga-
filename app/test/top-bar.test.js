'use strict';

/**
 * 上の帯の大きさと、上のタブの並び。
 *
 * 覚えた後でタブが増えることも減ることもある。覚えている並びが
 * そのまま使えなくなっても、何も出なくなるようなことは避ける。
 */

const { group, check, done } = require('./helper');
const top = require('../src/shared/top-bar');

(() => {
  group('帯の大きさ');
  check('既定はふつう', top.sizeFrom({}) === 'normal');
  check('何も渡されなくても落ちない', top.sizeFrom(null) === 'normal');
  check('選んだものを使う', top.sizeFrom({ topSize: 'tiny' }) === 'tiny');
  check('知らない値は既定に戻す', top.sizeFrom({ topSize: 'なにか' }) === 'normal');
  check('全てに名前がある', top.SIZES.every((s) => s.id && s.name));
  check('既定が中にある', top.SIZES.some((s) => s.id === top.DEFAULT_SIZE));

  group('タブの並び');
  const here = ['download', 'browse', 'queue', 'gif', 'editor', 'settings'];
  check('覚えていなければ、そのまま', top.order([], here).join() === here.join());
  check('何も渡されなくても、そのまま', top.order(null, here).join() === here.join());
  check(
    '覚えた並びを使う',
    top.order(['settings', 'browse'], here).join() === ['settings', 'browse', 'download', 'queue', 'gif', 'editor'].join(),
    top.order(['settings', 'browse'], here)
  );
  check(
    '無くなったタブは捨てる',
    !top.order(['むかしのタブ', 'browse'], here).includes('むかしのタブ'),
    '覚えた後で消えたものが並びに残ると、何も出ない所ができる'
  );
  check(
    '増えたタブは後ろに付く',
    top.order(here, [...here, 'あたらしい']).slice(-1)[0] === 'あたらしい',
    '覚えていない新しいタブが、出てこないままにならないように'
  );
  check('同じ名前が 2 度入っていても 1 つ', top.order(['browse', 'browse'], here).filter((n) => n === 'browse').length === 1);
  check('全部そろう', top.order(['gif'], here).length === here.length);

  group('並べ替え');
  const list = ['a', 'b', 'c', 'd'];
  check('前へ動かす', top.moved(list, 2, 0).join() === 'c,a,b,d', top.moved(list, 2, 0));
  check('後ろへ動かす', top.moved(list, 0, 2).join() === 'b,c,a,d', top.moved(list, 0, 2));
  check('いちばん後ろへ', top.moved(list, 0, 3).join() === 'b,c,d,a', top.moved(list, 0, 3));
  check('元のものは変えない', list.join() === 'a,b,c,d');
  check('同じ所なら変わらない', top.moved(list, 1, 1).join() === 'a,b,c,d');
  check('外れた番号でも落ちない', top.moved(list, 9, 0).join() === 'a,b,c,d');
  check('行き先が外れていても収める', top.moved(list, 0, 99).join() === 'b,c,d,a');
  check('空でも落ちない', top.moved(null, 0, 1).length === 0);
})();

done('top-bar');
