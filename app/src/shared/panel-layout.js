'use strict';

/**
 * 画面の中の「かたまり」の並びと、出し入れ。
 *
 * どの画面でも、要るものと要らないものは人によって違う。よく使うものを
 * 上に置けて、使わないものは引っ込められるようにする。
 *
 * 覚えるのはタブごと。覚えた後でかたまりが増えても減っても、
 * 知らない名前は捨て、覚えていないものは出したまま後ろに付ける。
 * 更新で新しいものが増えたとき、黙って消えているのがいちばん困る。
 */

const { order, moved } = require('./ordering');

/**
 * そのタブの並びと、隠してあるものを出す。
 *
 * @param {object} saved 覚えているもの（タブ名 → {order, off}）
 * @param {string} panel タブの名前
 * @param {string[]} known いま在るかたまりの名前
 * @returns {{order: string[], off: string[]}}
 */
function forPanel(saved, panel, known) {
  const got = (saved && saved[panel]) || {};
  const here = Array.isArray(known) ? known.filter(Boolean) : [];
  const off = [];
  for (const id of Array.isArray(got.off) ? got.off : []) {
    if (here.includes(id) && !off.includes(id)) off.push(id);
  }
  return { order: order(got.order, here), off };
}

/** そのタブのかたまりを動かした後の、覚えておくもの */
function withMove(saved, panel, known, from, to) {
  const now = forPanel(saved, panel, known);
  return put(saved, panel, { order: moved(now.order, from, to), off: now.off });
}

/** 隠す・出すを切り替えた後の、覚えておくもの */
function withToggle(saved, panel, known, id) {
  const now = forPanel(saved, panel, known);
  if (!now.order.includes(id)) return { ...(saved || {}) };
  const off = now.off.includes(id) ? now.off.filter((name) => name !== id) : [...now.off, id];
  return put(saved, panel, { order: now.order, off });
}

/** そのタブだけ、覚えていたことを忘れる */
function without(saved, panel) {
  const all = { ...(saved || {}) };
  delete all[panel];
  return all;
}

function put(saved, panel, value) {
  return { ...(saved || {}), [panel]: value };
}

module.exports = { forPanel, withMove, withToggle, without };
