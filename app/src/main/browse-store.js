'use strict';

/**
 * アプリ内ブラウザの履歴とブックマーク。
 *
 * 置き場所は userData。アプリのソースとは別の場所なので、
 * 更新でソースを入れ替えても消えない。
 *
 * 履歴は放っておくと際限なく増えるので上限を決め、古いものから捨てる。
 * ブックマークは利用者が明示的に足したものなので、勝手には消さない。
 */

const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { urlKey } = require('../shared/url-key');

/** 覚えておく履歴の上限 */
const MAX_HISTORY = 2000;

/** ブックマークの名前の長さ。これより長いものは切る */
const MAX_TITLE = 200;

/** 書き出しをまとめる間隔。1 ページ見るたびに書くと重い */
const SAVE_DELAY_MS = 1500;

let storePath = null;
let data = null;
let timer = null;

function file() {
  if (!storePath) storePath = path.join(app.getPath('userData'), 'browse-data.json');
  return storePath;
}

/** テスト用。保存先を差し替える */
function useFile(target) {
  storePath = target;
  data = null;
  return storePath;
}

function load() {
  if (data) return data;
  try {
    const parsed = JSON.parse(fs.readFileSync(file(), 'utf8'));
    data = {
      history: Array.isArray(parsed.history) ? parsed.history : [],
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
      session: parsed.session && Array.isArray(parsed.session.tabs) ? parsed.session : null,
      seenVideos: Array.isArray(parsed.seenVideos) ? parsed.seenVideos : []
    };
  } catch {
    data = { history: [], bookmarks: [], session: null, seenVideos: [] };
  }
  return data;
}

function saveNow() {
  if (!data) return;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(data), 'utf8');
  } catch {
    /* 書けなくても、その回の履歴が残らないだけ */
  }
}

function saveLater() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    saveNow();
  }, SAVE_DELAY_MS);
  if (timer.unref) timer.unref();
}

/* ---------------- 履歴 ---------------- */

/** 記録しても意味のない場所 */
function skip(url) {
  return !url || url === 'about:blank' || url.startsWith('data:') || url.startsWith('chrome-');
}

let idCounter = 0;

function nextId() {
  idCounter++;
  return `${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

function addHistory({ url, title = '' } = {}) {
  if (skip(url)) return null;
  const store = load();

  // 同じページを続けて開いたら、最後の 1 件を更新するだけにする。
  // 再読み込みや画面内の移動で同じ URL が並ぶのを防ぐ
  const last = store.history[0];
  if (last && last.url === url) {
    if (title) last.title = title;
    last.at = Date.now();
    saveLater();
    return last;
  }

  // 同じ URL を何度も開くので、1 件ずつ消せるように印を付ける。
  // 時刻だけだと、同じミリ秒に並んだ 2 件を見分けられない
  const entry = { id: nextId(), url, title: title || '', at: Date.now() };
  store.history.unshift(entry);
  if (store.history.length > MAX_HISTORY) store.history.length = MAX_HISTORY;
  saveLater();
  return entry;
}

/** 題が後から分かることがあるので、最新の 1 件に書き戻す */
function updateTitle(url, title) {
  if (!title || skip(url)) return;
  const store = load();
  const hit = store.history.find((item) => item.url === url);
  if (hit && hit.title !== title) {
    hit.title = title;
    saveLater();
  }
}

/**
 * @param {{query?: string, limit?: number}} [options]
 */
function history({ query = '', limit = 200 } = {}) {
  const store = load();
  const needle = String(query || '').trim().toLowerCase();
  const list = needle
    ? store.history.filter(
        (item) =>
          item.url.toLowerCase().includes(needle) ||
          (item.title || '').toLowerCase().includes(needle)
      )
    : store.history;
  return list.slice(0, Math.max(1, limit));
}

/**
 * 履歴から消す。
 *
 * 既定では押した 1 件だけ消す。消しすぎは戻せないので、狭いほうを
 * 既定にする。
 *
 * まとめて消すときは、文字として同じ URL ではなく「同じページ」で
 * 揃える。検索結果や広告から辿った先には計測用の付け足しが混ざり、
 * 文字としては全部別物になる。文字の一致で消すと、設定を入れても
 * 何も起きないように見える。
 *
 * @param {string|{url?:string, id?:string, at?:number}} target
 * @param {{allMatching?: boolean}} [options]
 * @returns 消した件数
 */
function removeHistory(target, { allMatching = false } = {}) {
  const store = load();
  const info = typeof target === 'string' ? { url: target } : target || {};
  const before = store.history.length;

  if (allMatching || (!info.id && info.at == null)) {
    // 印の無い古い履歴は URL でしか指せない
    const key = urlKey(info.url);
    store.history = store.history.filter((item) => urlKey(item.url) !== key);
  } else {
    let dropped = false;
    store.history = store.history.filter((item) => {
      if (dropped) return true;
      const hit = info.id ? item.id === info.id : item.url === info.url && item.at === info.at;
      if (!hit) return true;
      dropped = true;
      return false;
    });
  }

  if (store.history.length !== before) saveNow();
  return before - store.history.length;
}

function clearHistory() {
  const store = load();
  const count = store.history.length;
  store.history = [];
  saveNow();
  return count;
}

/* ---------------- 前回開いていたタブ ---------------- */

/**
 * 覚えておくタブの数の上限。
 * タブ自体は無制限に開けるが、控えは URL の並びなので、
 * ここだけは桁を切っておく（開き直すのに現実的な枚数）
 */
const MAX_SESSION_TABS = 200;

/** 控えておく位置の上限。桁違いの値を書かせない */
const MAX_POSITION = 1e7;

function position(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.round(n * 100) / 100, MAX_POSITION);
}

/**
 * 終了時に開いていたタブを控える。
 *
 * 持つのは URL・題と、ページのどこを見ていたか（縦の位置と動画の再生
 * 位置）だけ。フォームに入れた文字は持たない。書きかけの文章や
 * パスワードがそのままディスクに残ることになり、開き直しの便利さに
 * 見合わない。
 */
function saveSession(tabs, activeIndex = 0) {
  const list = (Array.isArray(tabs) ? tabs : [])
    .filter((t) => t && !skip(t.url))
    .slice(0, MAX_SESSION_TABS)
    .map((t) => ({
      url: t.url,
      title: String(t.title || ''),
      scrollY: position(t.scrollY),
      mediaTime: position(t.mediaTime)
    }));
  const store = load();
  store.session = list.length ? { tabs: list, activeIndex: Math.max(0, Math.min(activeIndex, list.length - 1)) } : null;
  saveLater();
  return store.session;
}

function lastSession() {
  const store = load();
  if (!store.session || !store.session.tabs.length) return null;
  return { tabs: [...store.session.tabs], activeIndex: store.session.activeIndex || 0 };
}

function clearSession() {
  const store = load();
  store.session = null;
  saveNow();
  return true;
}

/* ---------------- 見かけた動画 ---------------- */

/** 覚えておく件数。古いものから捨てる */
const MAX_SEEN_VIDEOS = 60;

/**
 * 動画が見付かったページを控える。
 *
 * 見ている最中に落とすとは限らない。後で落とそうと思って、そのページを
 * 二度と見付けられないことがある。取り込んだものは控えから外すので、
 * 残るのは「見付けたが落としていない」ものだけになる。
 *
 * 持つのは URL と題だけ。配信 URL は時間で切れるうえ、鍵が混ざることが
 * あるので残さない。
 */
function seeVideo({ url, title = '' } = {}) {
  if (skip(url)) return null;
  const store = load();
  const key = urlKey(url);
  const existing = store.seenVideos.find((item) => urlKey(item.url) === key);
  if (existing) {
    if (title) existing.title = title;
    existing.at = Date.now();
    saveLater();
    return existing;
  }
  const entry = { url, title: title || url, at: Date.now() };
  store.seenVideos.unshift(entry);
  if (store.seenVideos.length > MAX_SEEN_VIDEOS) store.seenVideos.length = MAX_SEEN_VIDEOS;
  saveLater();
  return entry;
}

function seenVideos() {
  return [...load().seenVideos];
}

/** 取り込んだ・要らないと言われたものを外す */
function forgetSeenVideo(url) {
  const store = load();
  const key = urlKey(url);
  const before = store.seenVideos.length;
  store.seenVideos = store.seenVideos.filter((item) => urlKey(item.url) !== key);
  if (store.seenVideos.length !== before) saveNow();
  return before !== store.seenVideos.length;
}

function clearSeenVideos() {
  const store = load();
  const count = store.seenVideos.length;
  store.seenVideos = [];
  saveNow();
  return count;
}

/* ---------------- ブックマーク ---------------- */

function bookmarks() {
  return [...load().bookmarks];
}

function isBookmarked(url) {
  return load().bookmarks.some((item) => item.url === url);
}

function addBookmark({ url, title = '' } = {}) {
  if (skip(url)) return null;
  const store = load();
  const existing = store.bookmarks.find((item) => item.url === url);
  if (existing) {
    if (title) existing.title = title;
    saveNow();
    return existing;
  }
  const entry = { url, title: title || url, at: Date.now() };
  store.bookmarks.unshift(entry);
  saveNow();
  return entry;
}

function removeBookmark(url) {
  const store = load();
  const before = store.bookmarks.length;
  store.bookmarks = store.bookmarks.filter((item) => item.url !== url);
  if (store.bookmarks.length !== before) saveNow();
  return before !== store.bookmarks.length;
}

/**
 * 名前を付け替える。
 *
 * ページの題は長かったり、何のページか分からなかったりする。
 * 自分の言葉で名前を付けられないと、増えたときに探せない。
 *
 * 並べ替えと同じく、位置ではなく URL で指す。
 * 空にしたときは、元のページの題に戻す代わりに URL を使う。
 *
 * @param {{url: string, title: string}} info
 * @returns {boolean} 付け替えられたか
 */
function renameBookmark({ url, title } = {}) {
  const store = load();
  const item = store.bookmarks.find((one) => one.url === url);
  if (!item) return false;
  const name = String(title == null ? '' : title).trim().slice(0, MAX_TITLE);
  const next = name || url;
  if (item.title === next) return false;
  item.title = next;
  saveNow();
  return true;
}

/**
 * 並べ替える。
 *
 * 位置ではなく URL で指す。一覧を出してから動かすまでの間に中身が
 * 変わっていると、位置で指した先は別のものになっている。
 *
 * @param {{url: string, toIndex: number}} info
 * @returns 動かせたか
 */
function moveBookmark({ url, toIndex } = {}) {
  const store = load();
  const from = store.bookmarks.findIndex((item) => item.url === url);
  if (from < 0) return false;
  const to = Math.max(0, Math.min(Number(toIndex), store.bookmarks.length - 1));
  if (!Number.isFinite(to) || to === from) return false;
  const [moved] = store.bookmarks.splice(from, 1);
  store.bookmarks.splice(to, 0, moved);
  saveNow();
  return true;
}

/** 開いているページを登録・解除する。@returns 登録後の状態 */
function toggleBookmark({ url, title = '' } = {}) {
  if (skip(url)) return false;
  if (isBookmarked(url)) {
    removeBookmark(url);
    return false;
  }
  addBookmark({ url, title });
  return true;
}

module.exports = {
  addHistory,
  updateTitle,
  history,
  removeHistory,
  clearHistory,
  saveSession,
  lastSession,
  clearSession,
  seeVideo,
  seenVideos,
  forgetSeenVideo,
  clearSeenVideos,
  bookmarks,
  isBookmarked,
  addBookmark,
  removeBookmark,
  renameBookmark,
  moveBookmark,
  toggleBookmark,
  saveNow,
  useFile,
  MAX_HISTORY,
  MAX_SESSION_TABS,
  MAX_SEEN_VIDEOS
};
