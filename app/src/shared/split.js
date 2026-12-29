'use strict';

/**
 * 画面を分けて、配信を同時に見る。
 *
 * 配信は「始まるまで待つ」「同時に 2 つ走っている」という見方をする。
 * タブを行き来すると、見ていないほうが止まる・音が切れるので、
 * 並べて出せるほうがよい。
 *
 * サイトごとの決め事は持たない。映すのはタブそのものなので、
 * そのサイトの操作（画質・コメント欄・全画面）はそのまま使える。
 *
 * ここが受け持つのは「どの枠に何を入れるか」と「どれを鳴らすか」だけ。
 * 実際に並べるのは画面側（renderer/app.js）。
 */

/**
 * 分け方。
 *
 * 増やしすぎても、1 枚が小さくなって読めなくなるだけなので 4 つまで。
 */
const LAYOUTS = [
  { id: 'one', name: '分けない', panes: 1 },
  { id: 'two', name: '左右 2 つ', panes: 2 },
  { id: 'three', name: '3 つ（左が大きい）', panes: 3 },
  { id: 'four', name: '4 つ', panes: 4 }
];
const DEFAULT_LAYOUT = 'one';

/**
 * 音の扱い。
 *
 * 全部鳴らすと、何を言っているか分からなくなる。既定は「選んでいる
 * 1 つだけ」。ただし、音だけ 2 つ聞きたい人も居るので設定で選べる。
 */
const SOUNDS = [
  { id: 'focus', name: '選んでいる 1 つだけ鳴らす' },
  { id: 'all', name: '全部鳴らす' }
];
const DEFAULT_SOUND = 'focus';

/**
 * 枠の大きさ。
 *
 * 縦の境目（x）と横の境目（y）の 2 本だけで足りる。
 * - 左右 2 つ … x
 * - 3 つ     … x（左の大きさ）と y（右側の上下）
 * - 4 つ     … x と y
 *
 * 片方を潰しきれないよう、端は残す。0 にできると、戻し方が
 * 分からなくなる。
 */
const MIN_SIZE = 0.15;
const MAX_SIZE = 0.85;
const DEFAULT_SIZE = 0.5;
const KNOBS = { one: [], two: ['x'], three: ['x', 'y'], four: ['x', 'y'] };

/**
 * 枠を押したことを、画面側へ知らせる合図。
 *
 * ページの中から画面へ直に話す道は無いので、console に印の付いた
 * 一行を出し、画面側はそれだけを拾う（浮かせた窓と同じやり方）。
 * できるのは「この枠を選んだ」と伝えることだけ。
 */
const MARK = '[douga-pane]';

function layoutFor(id) {
  return LAYOUTS.find((one) => one.id === id) || LAYOUTS[0];
}

function layoutFrom(settings) {
  const raw = settings ? settings.splitLayout : undefined;
  return LAYOUTS.some((one) => one.id === raw) ? raw : DEFAULT_LAYOUT;
}

function panesOf(id) {
  return layoutFor(id).panes;
}

function soundFrom(settings) {
  const raw = settings ? settings.splitSound : undefined;
  return SOUNDS.some((one) => one.id === raw) ? raw : DEFAULT_SOUND;
}

/**
 * どの枠に何を入れるかを決める。
 *
 * 今の割り当てはできるだけ残す。枠の中身が押すたびに入れ替わると、
 * 目で追えなくなる。閉じられたタブは空きにして、空いた所に
 * まだ出ていないタブを順に入れる。
 *
 * @param {Array} panes  今の割り当て（タブの id。空きは null）
 * @param {Array} have   いま在るタブの id
 * @param {*} focus      選んでいるタブの id
 * @param {string} layout 分け方
 */
function fill(panes, have, focus, layout) {
  const room = panesOf(layout);
  const there = (have || []).filter((id) => id !== null && id !== undefined);
  const used = new Set();
  const next = [];

  for (let i = 0; i < room; i++) {
    const want = (panes || [])[i];
    if (want !== null && want !== undefined && there.includes(want) && !used.has(want)) {
      used.add(want);
      next.push(want);
    } else {
      next.push(null);
    }
  }

  // 選んでいるタブは必ず出す。見ているものが消えるのがいちばん困る
  if (focus !== null && focus !== undefined && there.includes(focus) && !used.has(focus)) {
    const empty = next.indexOf(null);
    const at = empty >= 0 ? empty : 0;
    if (next[at] !== null) used.delete(next[at]);
    next[at] = focus;
    used.add(focus);
  }

  for (let i = 0; i < room; i++) {
    if (next[i] !== null) continue;
    const spare = there.find((id) => !used.has(id));
    if (spare === undefined) break;
    used.add(spare);
    next[i] = spare;
  }
  return next;
}

/**
 * どれを鳴らすかを決める。
 *
 * 返すのは「消すもの」の一覧。出していないタブはここでは決めない
 * （裏のタブの決まりは今までどおり）。
 */
function mutedIn(panes, focus, sound) {
  const shown = (panes || []).filter((id) => id !== null && id !== undefined);
  if (sound === 'all') return [];
  // 選んでいるものが枠に無ければ、先頭を鳴らす。全部黙るよりはよい
  const loud = shown.includes(focus) ? focus : shown[0];
  return shown.filter((id) => id !== loud);
}

/** その分け方で動かせる境目 */
function knobsOf(layout) {
  return KNOBS[layout] || KNOBS.one;
}

function clampSize(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return DEFAULT_SIZE;
  return Math.min(MAX_SIZE, Math.max(MIN_SIZE, number));
}

/**
 * その分け方で、いまの境目の位置。
 *
 * 分け方ごとに覚える。左右 2 つで 7:3 にしたからといって、
 * 4 分割まで 7:3 になるのは、たぶん望まれていない。
 */
function sizesFrom(settings, layout) {
  const all = (settings && settings.splitSizes) || {};
  const mine = all[layout] || {};
  const out = {};
  for (const knob of knobsOf(layout)) out[knob] = clampSize(mine[knob]);
  return out;
}

/** 境目を動かした後の、覚えておく形。他の分け方の分は触らない */
function withSize(settings, layout, knob, value) {
  const all = { ...((settings && settings.splitSizes) || {}) };
  if (!knobsOf(layout).includes(knob)) return all;
  all[layout] = { ...(all[layout] || {}), [knob]: clampSize(value) };
  return all;
}

/** 枠を押したら、画面側へ知らせる。入れるのは分けている間だけ */
function focusScript() {
  return `(() => {
  if (window.__dougaPane) return 'ついた';
  window.__dougaPane = true;
  // 押した所がどこであれ、まずこの枠を選ぶ。中の操作は邪魔しない
  document.addEventListener('pointerdown', () => console.log('${MARK}'), true);
  window.addEventListener('focus', () => console.log('${MARK}'), true);
  return 'ついた';
})()`;
}

module.exports = {
  LAYOUTS,
  DEFAULT_LAYOUT,
  SOUNDS,
  DEFAULT_SOUND,
  MARK,
  MIN_SIZE,
  MAX_SIZE,
  DEFAULT_SIZE,
  layoutFor,
  layoutFrom,
  panesOf,
  soundFrom,
  fill,
  mutedIn,
  knobsOf,
  clampSize,
  sizesFrom,
  withSize,
  focusScript
};
