'use strict';

/**
 * タブに標準を合わせたときに出す小窓の中身。
 *
 * 裏のタブは、題が出ていても何のページか思い出せないことがある。
 * 小窓に題・行き先・見た目を出す。
 *
 * まだ読み込んでいないタブは、見た目を持っていない。読み込ませれば出せるが、
 * 標準を合わせただけで通信が始まるのを嫌う人もいる。設定で選べるようにする。
 */

/** 標準を合わせてから小窓を出すまでの間。すっと通り過ぎただけでは出さない */
const DELAY_MS = 450;

/** 小窓の横幅（画素） */
const WIDTH = 260;

/** 行き先は長い。見える範囲に切る */
const MAX_URL = 60;

function shorten(url) {
  const text = String(url || '');
  if (text.length <= MAX_URL) return text;
  return `${text.slice(0, MAX_URL - 1)}…`;
}

/** 行き先から、人が読める形を作る */
function place(url) {
  try {
    const parsed = new URL(url);
    // 根っこだけの「/」は落とす。あっても何も伝えない
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return shorten(parsed.hostname.replace(/^www\./, '') + path + parsed.search);
  } catch {
    return shorten(url);
  }
}

/**
 * 小窓に出す中身を決める。
 *
 * @param {{title?: string, url?: string, shot?: string, waiting?: string}} tab
 * @param {{loadWhileLooking?: boolean}} options
 * @returns {{title: string, place: string, shot: string, note: string, load: boolean}}
 */
function cardFor(tab, options = {}) {
  const info = tab || {};
  const url = info.waiting || info.url || '';
  const waiting = !!info.waiting;
  const load = waiting && options.loadWhileLooking === true;
  return {
    title: String(info.title || '').trim() || place(url) || '新しいタブ',
    place: place(url),
    shot: waiting ? '' : String(info.shot || ''),
    note: waiting && !load ? 'まだ開いていません' : '',
    load
  };
}

module.exports = { DELAY_MS, WIDTH, MAX_URL, shorten, place, cardFor };
