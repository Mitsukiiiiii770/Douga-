'use strict';

/**
 * 窓の大きさと位置を覚える。
 *
 * 毎回まんなかに中くらいで開くのは、使うたびに直すことになる。
 * 前に閉じたときの形で開く。
 *
 * ただし、覚えた位置がいつも使えるとは限らない。画面を 1 枚外した、
 * 解像度を変えた、ノートPCを外付けから外した。そのまま使うと、窓が
 * 見えない所に出て、掴むことも閉じることもできなくなる。
 * 必ず、いま見えている画面の中に収め直してから使う。
 */

/** これより小さくはしない。操作できなくなる */
const MIN_WIDTH = 860;
const MIN_HEIGHT = 560;

/** 覚えが無いときの形 */
const DEFAULT = { width: 1080, height: 760 };

function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 覚えた形として使えるか */
function usable(saved) {
  return (
    !!saved &&
    typeof saved === 'object' &&
    isNumber(saved.width) &&
    isNumber(saved.height) &&
    saved.width > 0 &&
    saved.height > 0
  );
}

/**
 * 覚えた形を、いまの画面に収める。
 *
 * @param {object} saved 覚えた形 {x, y, width, height, maximized}
 * @param {Array<{x:number,y:number,width:number,height:number}>} areas
 *        いま使える画面の範囲（作業領域）
 * @returns {{width:number, height:number, x?:number, y?:number, maximized:boolean}}
 */
function fit(saved, areas) {
  const screens = Array.isArray(areas) ? areas.filter(usable) : [];
  if (!usable(saved)) return { ...DEFAULT, maximized: false };

  const maximized = saved.maximized === true;
  let width = Math.max(Math.round(saved.width), MIN_WIDTH);
  let height = Math.max(Math.round(saved.height), MIN_HEIGHT);
  if (!screens.length) return { width, height, maximized };

  // 覚えた位置がいちばん重なっている画面。どこにも無ければ 1 枚目
  const home = screens.reduce(
    (best, area) => (overlap(saved, area) > overlap(saved, best) ? area : best),
    screens[0],
  );

  width = Math.min(width, home.width);
  height = Math.min(height, home.height);

  if (!isNumber(saved.x) || !isNumber(saved.y)) return { width, height, maximized };

  // 画面からはみ出す分を押し戻す。端は掴めるように残す
  const x = Math.round(Math.min(Math.max(saved.x, home.x), home.x + home.width - width));
  const y = Math.round(Math.min(Math.max(saved.y, home.y), home.y + home.height - height));
  return { width, height, x, y, maximized };
}

/** 2 つの四角が重なっている面積 */
function overlap(a, b) {
  if (!isNumber(a.x) || !isNumber(a.y)) return 0;
  const wide = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const tall = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return wide > 0 && tall > 0 ? wide * tall : 0;
}

module.exports = { MIN_WIDTH, MIN_HEIGHT, DEFAULT, fit, usable, overlap };
