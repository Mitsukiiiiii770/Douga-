'use strict';

/**
 * つまんだ札を、どこへ落とすか。
 *
 * 札の形で向きを決めていたが、それでは横に長い札（タブの中のかたまりや
 * ブックマークの行）を縦に積んであるとき、左右で見てしまう。
 * 上半分に置いたつもりが下に入る、という形で表に出る。
 *
 * 向きは、隣の札がどこに在るかで決める。右隣に在れば横並び、
 * 下に在れば縦並び。隣が居ないときだけ、札の形で決める。
 */

/** 隣とのずれが、この幅までなら「同じ所」とみなす */
const SAME = 2;

/**
 * 並んでいる向き。'x' なら左右、'y' なら上下
 *
 * @param {{top:number,left:number,width:number,height:number}} me つまんでいる札
 * @param {object[]} others 隣の札（手前・次の順。無ければ null）
 */
function axisOf(me, others) {
  if (!me) return 'y';
  for (const other of others || []) {
    if (!other) continue;
    // 出していない札は大きさが 0 になる。場所の手掛かりにならない
    if (!other.width && !other.height) continue;
    const dy = Math.abs(other.top - me.top);
    const dx = Math.abs(other.left - me.left);
    if (dy <= SAME && dx <= SAME) continue;
    return dy > dx ? 'y' : 'x';
  }
  // 隣が居ないなら形で決める。横に長ければ横並びとみる
  return me.width >= me.height ? 'x' : 'y';
}

/** その札の真ん中より先に来ているか */
function pastHalf(axis, me, point) {
  if (!me || !point) return false;
  if (axis === 'x') return point.x > me.left + me.width / 2;
  return point.y > me.top + me.height / 2;
}

/**
 * 札そのものを外して落としたとき、いちばん近い札。
 *
 * 札と札の隙間や、並びの下の余白に落とされることがある。そこで何も
 * しないと「掴んで放したのに動かない」になる。近い札の手前か後ろに入れる。
 *
 * @returns {{index:number, after:boolean}|null} 札が無ければ null
 */
function nearest(rects, point, axis) {
  const list = (rects || []).filter(Boolean);
  if (!list.length) return null;
  const mid = (r) => (axis === 'x' ? r.left + r.width / 2 : r.top + r.height / 2);
  const at = axis === 'x' ? point.x : point.y;
  let best = 0;
  let gap = Infinity;
  list.forEach((r, i) => {
    const d = Math.abs(mid(r) - at);
    if (d < gap) {
      gap = d;
      best = i;
    }
  });
  return { index: best, after: at > mid(list[best]) };
}

/**
 * 抜いた後の並びで、どこへ入れるか。
 *
 * @param {number} from つまんだ札の、いまの位置
 * @param {number} index 落とした先の札の、いまの位置
 * @param {boolean} after その札の後ろに入れるなら true
 */
function indexFor(from, index, after) {
  const target = index + (after ? 1 : 0);
  return from < target ? target - 1 : target;
}

module.exports = { SAME, axisOf, pastHalf, nearest, indexFor };
