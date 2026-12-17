'use strict';

/**
 * ダウンロードタブの空いている場所に置く「札」。
 *
 * 何を置くべきかは人によって違う。落とした物をすぐ開きたい人、
 * よく行くサイトへ飛びたい人、後で落とす物を控えておきたい人がいる。
 * こちらで決め打ちにすると、半分の人には邪魔になる。
 *
 * だから種類を用意して、並べるのは利用者に任せる。
 * ここは「どんな種類があるか」と「並びをどう持つか」だけを決める。
 */

/** 置ける札の種類 */
const TYPES = [
  {
    id: 'running',
    name: '進行中',
    about: '落としている最中のものと進み具合。終われば自動で消えます'
  },
  {
    id: 'recent',
    name: '最近落としたもの',
    about: '直近の完了分。押すと再生、右のボタンで保存先を開きます'
  },
  {
    id: 'unfetched',
    name: '見たけど落としていない',
    about: 'アプリ内ブラウザで動画を見つけたのに取り込まなかったページ'
  },
  /* ===== GIF切り出し ここから ===== */
  {
    id: 'gifclips',
    name: '最近作った GIF',
    about: '押すと開きます。元の動画の隣に置いてあります'
  },
  /* ===== GIF切り出し ここまで ===== */
  {
    id: 'sites',
    name: 'よく見るサイト',
    about: '履歴から数えた上位。押すとブラウザタブがそこで開きます'
  },
  {
    id: 'bookmarks',
    name: 'ブックマーク',
    about: '登録したページ。ブラウザタブを開かずに飛べます'
  },
  {
    id: 'links',
    name: '自分で決めたリンク',
    about: '好きな名前と URL を並べます'
  },
  {
    id: 'note',
    name: 'メモ',
    about: '自由に書けます。閉じても残ります'
  },
  {
    id: 'disk',
    name: '保存先と空き',
    about: '今の保存先と、そのドライブの空き容量'
  }
];

/** 置ける札の数の上限。増やしすぎると空欄を埋める意味が無くなる */
const MAX_CARDS = 12;

/** 札の横幅。半分なら 2 枚が横に並ぶ */
const WIDTHS = ['half', 'full'];

function isKnown(type) {
  return TYPES.some((t) => t.id === type);
}

function infoFor(type) {
  return TYPES.find((t) => t.id === type) || null;
}

/**
 * 何も決めていないときの並び。
 *
 * 落とした直後にいちばん知りたいのは「どこへ行ったか」なので、
 * 進行中と最近の分を上に置く。
 */
function defaultLayout() {
  return [
    { type: 'running', width: 'full' },
    { type: 'recent', width: 'full' },
    { type: 'sites', width: 'half' },
    { type: 'unfetched', width: 'half' }
  ];
}

/**
 * 保存されている並びを、そのまま使える形に直す。
 *
 * 設定ファイルは手で書き換えられるし、古い版が知らない種類を
 * 残していることもある。読めないものは黙って落とす。
 */
function normalizeLayout(raw) {
  if (!Array.isArray(raw)) return defaultLayout();
  const seen = new Set();
  const list = [];
  for (const item of raw) {
    const type = item && typeof item === 'object' ? item.type : item;
    if (!isKnown(type) || seen.has(type)) continue;
    seen.add(type);
    const width = item && WIDTHS.includes(item.width) ? item.width : 'full';
    list.push({ type, width });
    if (list.length >= MAX_CARDS) break;
  }
  return list;
}

/** 並べ替える。位置ではなく種類で指すので、途中で中身が変わっても狂わない */
function moveCard(layout, type, toIndex) {
  const list = normalizeLayout(layout);
  const from = list.findIndex((c) => c.type === type);
  if (from < 0) return list;
  const to = Math.max(0, Math.min(Number(toIndex), list.length - 1));
  if (!Number.isFinite(to) || to === from) return list;
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
  return list;
}

/** 出す・引っ込める */
function toggleCard(layout, type, width = 'full') {
  const list = normalizeLayout(layout);
  if (!isKnown(type)) return list;
  const at = list.findIndex((c) => c.type === type);
  if (at >= 0) {
    list.splice(at, 1);
    return list;
  }
  if (list.length >= MAX_CARDS) return list;
  list.push({ type, width: WIDTHS.includes(width) ? width : 'full' });
  return list;
}

/** 横幅を変える */
function setWidth(layout, type, width) {
  return normalizeLayout(layout).map((card) =>
    card.type === type && WIDTHS.includes(width) ? { ...card, width } : card
  );
}

/** まだ置いていない種類 */
function available(layout) {
  const used = new Set(normalizeLayout(layout).map((c) => c.type));
  return TYPES.filter((t) => !used.has(t.id));
}

module.exports = {
  TYPES,
  WIDTHS,
  MAX_CARDS,
  isKnown,
  infoFor,
  defaultLayout,
  normalizeLayout,
  moveCard,
  toggleCard,
  setWidth,
  available
};
