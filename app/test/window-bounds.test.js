'use strict';

/**
 * 窓の大きさと位置を覚える。
 *
 * ここを雑にすると、窓が見えない所に出て、掴むことも閉じることもできなく
 * なる。画面を 1 枚外した・解像度を変えた、といった後でも必ず見える所に
 * 収まることを確かめる。
 */

const { group, check, done } = require('./helper');
const w = require('../src/shared/window-bounds');

const ONE = [{ x: 0, y: 0, width: 1920, height: 1040 }];
// 左にもう 1 枚ある形（座標が負になる）
const TWO = [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: -1280, y: 0, width: 1280, height: 1000 }];

(() => {
  group('覚えが無いとき');
  check('既定の形になる', w.fit(null, ONE).width === w.DEFAULT.width);
  check('最大化はしない', w.fit(null, ONE).maximized === false);
  check('画面が分からなくても落ちない', w.fit(null, null).height === w.DEFAULT.height);
  check('壊れた覚えは使わない', w.fit({ width: 'おおきい' }, ONE).width === w.DEFAULT.width);
  check('0 の大きさは使わない', w.fit({ width: 0, height: 0 }, ONE).width === w.DEFAULT.width);

  group('そのまま使えるとき');
  const same = w.fit({ x: 100, y: 50, width: 1200, height: 800 }, ONE);
  check('大きさはそのまま', same.width === 1200 && same.height === 800);
  check('位置もそのまま', same.x === 100 && same.y === 50);
  check('最大化を覚える', w.fit({ width: 1200, height: 800, maximized: true }, ONE).maximized === true);

  group('画面に収め直す');
  const away = w.fit({ x: 5000, y: 3000, width: 1200, height: 800 }, ONE);
  check('見える所へ戻す', away.x + away.width <= 1920 && away.y + away.height <= 1040, away);
  check('左上より外へは出さない', away.x >= 0 && away.y >= 0);
  const huge = w.fit({ x: 0, y: 0, width: 5000, height: 4000 }, ONE);
  check('画面より大きくしない', huge.width <= 1920 && huge.height <= 1040, huge);
  check(
    '小さすぎる形は広げる',
    w.fit({ x: 0, y: 0, width: 100, height: 100 }, ONE).width === w.MIN_WIDTH,
    '操作できなくなる'
  );

  group('画面が複数あるとき');
  const left = w.fit({ x: -1200, y: 100, width: 1000, height: 700 }, TWO);
  check('そのまま左の画面に残る', left.x === -1200 && left.y === 100, left);
  check(
    '外した画面にあったものは戻す',
    (() => {
      const got = w.fit({ x: -1200, y: 100, width: 1000, height: 700 }, ONE);
      return got.x >= 0 && got.x + got.width <= 1920;
    })(),
    '画面を外した後、掴めない所に出る'
  );

  group('位置が分からないとき');
  const noPlace = w.fit({ width: 1200, height: 800 }, ONE);
  check('大きさだけ使う', noPlace.width === 1200 && noPlace.x === undefined, noPlace);

  group('重なりの計算');
  check('重なっていれば面積', w.overlap({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5, width: 10, height: 10 }) === 25);
  check('離れていれば 0', w.overlap({ x: 0, y: 0, width: 5, height: 5 }, { x: 100, y: 100, width: 5, height: 5 }) === 0);
  check('位置が無ければ 0', w.overlap({ width: 5, height: 5 }, { x: 0, y: 0, width: 5, height: 5 }) === 0);
})();

done('window-bounds');
