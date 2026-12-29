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
  layoutFor,
  layoutFrom,
  panesOf,
  soundFrom,
  fill,
  mutedIn,
  focusScript
};
