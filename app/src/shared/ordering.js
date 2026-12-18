'use strict';

/**
 * 「覚えた並び」を、いま在るものに当てはめる。
 *
 * 覚えた後で中身が増えることも減ることもある。知らない名前は捨て、
 * 覚えていないものは後ろに付ける。並びが壊れて何も出なくなる、
 * ということが起きないようにする。タブの並びにも、画面の中の
 * かたまりの並びにも、同じ考え方を使う。
 */

/**
 * @param {string[]} saved 覚えている並び
 * @param {string[]} known いま在るもの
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

/** from 番目を抜いて、to 番目へ入れた並びを返す。元のものは変えない */
function moved(list, from, to) {
  const all = Array.isArray(list) ? [...list] : [];
  if (!Number.isInteger(from) || !Number.isInteger(to)) return all;
  if (from < 0 || from >= all.length) return all;
  const [item] = all.splice(from, 1);
  const at = Math.max(0, Math.min(all.length, to));
  all.splice(at, 0, item);
  return all;
}

module.exports = { order, moved };
