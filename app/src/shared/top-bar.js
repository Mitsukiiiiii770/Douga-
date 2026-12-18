'use strict';

/**
 * 上の帯（題名・タブ・アドレス欄）の大きさと、タブの並び。
 *
 * 画面の縦は有限で、上に取られる分だけ中身が狭くなる。小さい画面では
 * 帯が邪魔になるので、縮められるようにする。
 *
 * タブの並びは人によって使う順が違う。よく使うものを左に置けるよう、
 * つまんで並べ替えられるようにして、選んだ並びを覚える。
 */

/** 上の帯の大きさ。既定は「ふつう」 */
const SIZES = [
  { id: 'normal', name: 'ふつう' },
  { id: 'small', name: '小さめ' },
  { id: 'tiny', name: 'とても小さい' }
];

const DEFAULT_SIZE = 'normal';

function sizeFrom(settings) {
  const value = settings && settings.topSize;
  return SIZES.some((size) => size.id === value) ? value : DEFAULT_SIZE;
}

/**
 * 覚えている並びを、いま在るタブに当てはめる。
 *
 * 覚えた後でタブが増えることも減ることもある。知らない名前は捨て、
 * 覚えていない新しいタブは後ろに付ける。並びが壊れて何も出ない、
 * ということが起きないようにする。
 *
 * @param {string[]} saved 覚えている並び
 * @param {string[]} known いま在るタブ
 * @returns {string[]}
 */
function order(saved, known) {
  const here = Array.isArray(known) ? known.filter(Boolean) : [];
  const want = [];
  for (const name of Array.isArray(saved) ? saved : []) {
    if (here.includes(name) && !want.includes(name)) want.push(name);
  }
  for (const name of here) {
    if (!want.includes(name)) want.push(name);
  }
  return want;
}

/** from 番目を抜いて、to 番目へ入れた並びを返す */
function moved(list, from, to) {
  const all = Array.isArray(list) ? [...list] : [];
  if (!Number.isInteger(from) || !Number.isInteger(to)) return all;
  if (from < 0 || from >= all.length) return all;
  const [item] = all.splice(from, 1);
  const at = Math.max(0, Math.min(all.length, to));
  all.splice(at, 0, item);
  return all;
}

module.exports = { SIZES, DEFAULT_SIZE, sizeFrom, order, moved };
