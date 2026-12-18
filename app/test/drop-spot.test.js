'use strict';

/**
 * つまんだ札を、どこへ落とすか。
 *
 * 札の形で向きを決めると、横に長い札を縦に積んである所（タブの中の
 * かたまり、ブックマークの行）で左右を見てしまう。上半分に置いたのに
 * 下に入る、という形で表に出る。向きは隣の札の在り場所で決める。
 */

const { group, check, done } = require('./helper');
const drop = require('../src/shared/drop-spot');

const box = (left, top, width, height) => ({ left, top, width, height });

(() => {
  group('並んでいる向き');
  // 横に長い札を、縦に積んである形
  const wide = box(0, 100, 600, 40);
  const under = box(0, 150, 600, 40);
  const over = box(0, 50, 600, 40);
  check('下に隣が居れば縦並び', drop.axisOf(wide, [under]) === 'y');
  check('上に隣が居ても縦並び', drop.axisOf(wide, [over]) === 'y');
  check('右に隣が居れば横並び', drop.axisOf(wide, [box(620, 100, 600, 40)]) === 'x');
  check('手前が居なくても、次を見る', drop.axisOf(wide, [null, under]) === 'y');
  check('隣が重なっていたら、その次を見る', drop.axisOf(wide, [box(0, 100, 600, 40), under]) === 'y');
  check('出していない隣（大きさ 0）は当てにしない', drop.axisOf(wide, [box(0, 0, 0, 0), under]) === 'y');
  check('隣が居なければ、形で決める', drop.axisOf(wide, []) === 'x');
  check('縦に長い札で、隣が居なければ縦並び', drop.axisOf(box(0, 0, 40, 600), []) === 'y');
  check('何も渡されなくても落ちない', drop.axisOf(null, null) === 'y');

  group('真ん中より先か');
  check('縦並びは上下で見る', drop.pastHalf('y', wide, { x: 590, y: 105 }) === false);
  check('縦並びの下半分', drop.pastHalf('y', wide, { x: 10, y: 135 }) === true);
  check('横並びは左右で見る', drop.pastHalf('x', wide, { x: 10, y: 135 }) === false);
  check('横並びの右半分', drop.pastHalf('x', wide, { x: 590, y: 105 }) === true);
  check('ちょうど真ん中は手前', drop.pastHalf('y', wide, { x: 0, y: 120 }) === false);
  check('何も渡されなくても落ちない', drop.pastHalf('y', null, null) === false);

  group('隙間に落としたとき');
  const rows = [box(0, 0, 600, 40), box(0, 50, 600, 40), box(0, 100, 600, 40)];
  check('いちばん近い札を選ぶ', drop.nearest(rows, { x: 10, y: 55 }, 'y').index === 1);
  check('その札の手前か後ろかも返す', drop.nearest(rows, { x: 10, y: 75 }, 'y').after === true);
  check('上の余白なら 1 枚目の手前', (() => {
    const got = drop.nearest(rows, { x: 10, y: -40 }, 'y');
    return got.index === 0 && got.after === false;
  })());
  check('下の余白なら最後の後ろ', (() => {
    const got = drop.nearest(rows, { x: 10, y: 400 }, 'y');
    return got.index === 2 && got.after === true;
  })());
  check('札が無ければ何も返さない', drop.nearest([], { x: 0, y: 0 }, 'y') === null);
  check('何も渡されなくても落ちない', drop.nearest(null, { x: 0, y: 0 }, 'y') === null);
  check('横並びでも同じように選ぶ', drop.nearest(
    [box(0, 0, 100, 40), box(110, 0, 100, 40)],
    { x: 200, y: 20 },
    'x'
  ).index === 1);

  group('抜いた後の行き先');
  check('手前へ動かす', drop.indexFor(3, 1, false) === 1);
  check('後ろへ動かす', drop.indexFor(0, 2, true) === 2);
  check('抜いた分だけずらす', drop.indexFor(0, 2, false) === 1);
  check('同じ場所なら動かない', drop.indexFor(2, 2, false) === 2);

  done('落とす場所');
})();
