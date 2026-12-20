'use strict';

/*
 * ブラウザのタブ数の上限。
 *
 * 以前は 5 枚で打ち止めにしていた。webview はタブ 1 枚ごとに
 * 丸ごと 1 つの画面なので、開けば開くほど重くなる。とはいえ、
 * 使う側からすれば「もう開けない」とだけ言われるのが一番困る。
 * 既定は無制限にして、気にする人だけが上限を付けられるようにする。
 */

/** 0 は「上限なし」の意。設定にはこの数をそのまま書く */
const NO_LIMIT = 0;

/**
 * 設定に書ける一番大きい数。
 * 無制限（0）とは別の話で、うっかり 99999 と書かれても困るので桁は切る。
 * 「それ以上は無制限と変わらない」という線
 */
const MAX_LIMIT = 200;

/** 設定の値を、使える形に直す。おかしな値や 0 以下は無制限とみなす */
function clamp(value) {
  const num = Math.floor(Number(value));
  if (!Number.isFinite(num) || num <= NO_LIMIT) return NO_LIMIT;
  return Math.min(num, MAX_LIMIT);
}

/** 設定から上限を読む。返すのは数で、0 なら無制限 */
function limitFrom(cfg) {
  return clamp(cfg && cfg.maxBrowseTabs);
}

/**
 * あと 1 枚開けるか。
 *
 * 1 枚も無いときは、上限がいくつでも開く。0 枚では何も映せないし、
 * 上限を小さくした人も「1 枚も出ない」ことは望んでいない
 */
function canOpen(count, limit) {
  const have = Math.floor(Number(count)) || 0;
  if (have <= 0) return true;
  const cap = clamp(limit);
  if (cap === NO_LIMIT) return true;
  return have < cap;
}

/** 設定の欄に出す言い方 */
function limitWord(limit) {
  const cap = clamp(limit);
  return cap === NO_LIMIT ? '無制限' : `${cap} 枚`;
}

module.exports = { NO_LIMIT, MAX_LIMIT, clamp, limitFrom, canOpen, limitWord };
