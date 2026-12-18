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

// 並びの当てはめ方は、画面の中のかたまりと同じなので一つにまとめてある
const { order, moved } = require('./ordering');

module.exports = { SIZES, DEFAULT_SIZE, sizeFrom, order, moved };
