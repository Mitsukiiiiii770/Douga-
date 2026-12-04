'use strict';

/**
 * ログイン情報の持ち方を決める部分。
 *
 * ここは保存も暗号も扱わない。「どの鍵で覚えるか」「どれを出していいか」
 * だけを決める。判断を 1 か所にまとめておかないと、入力欄に入れる側と
 * 保存する側で食い違い、別のサイトのパスワードを渡してしまう。
 */

/** 覚えておく件数の上限。際限なく増やすと復号に時間がかかる */
const MAX_ENTRIES = 500;

/**
 * 覚えるときの鍵。
 *
 * ドメインだけでは足りない。http と https を同じ扱いにすると、
 * 通信を覗ける相手が http のページを出すだけで、https で入れた
 * パスワードを引き出せてしまう。scheme と port まで含める。
 */
function originKey(url) {
  let parsed;
  try {
    parsed = new URL(String(url || ''));
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
  if (!parsed.hostname) return '';
  return parsed.origin;
}

/** 見せてよい相手か。http は盗み見られるので localhost だけ認める */
function isSecure(url) {
  let parsed;
  try {
    parsed = new URL(String(url || ''));
  } catch {
    return false;
  }
  if (parsed.protocol === 'https:') return true;
  if (parsed.protocol !== 'http:') return false;
  return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]';
}

/** 画面に出す名前。利用者名が空のサイトもある */
function labelFor(entry) {
  const user = String((entry && entry.username) || '').trim();
  return user || '(利用者名なし)';
}

/**
 * このページに出してよいものを選ぶ。
 *
 * https で覚えたものを http のページに入れない。鍵の付いた扉の中で
 * 預かったものを、鍵の無い扉の向こうへ渡さないということ。
 */
function matchFor(entries, url) {
  const key = originKey(url);
  if (!key) return [];
  const secure = isSecure(url);
  return (entries || [])
    .filter((e) => e && e.origin === key)
    .filter((e) => secure || !e.secure)
    .sort((a, b) => (b.usedAt || 0) - (a.usedAt || 0));
}

/** 同じサイトの同じ利用者名は 1 件にまとめる。古いものから捨てる */
function mergeEntry(entries, entry) {
  const list = (entries || []).filter(
    (e) => !(e && e.origin === entry.origin && e.username === entry.username)
  );
  list.push(entry);
  list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  return list.slice(0, MAX_ENTRIES);
}

/**
 * 保存をすすめるかどうか。
 *
 * 同じものをもう一度聞かない。毎回尋ねると邪魔になって、
 * 結局いつも「保存しない」を押すようになる。
 */
function shouldOffer(entries, candidate) {
  if (!candidate || !candidate.origin || !candidate.password) return 'none';
  const same = (entries || []).find(
    (e) => e && e.origin === candidate.origin && e.username === candidate.username
  );
  if (!same) return 'new';
  if (same.password !== candidate.password) return 'update';
  return 'none';
}

module.exports = { MAX_ENTRIES, originKey, isSecure, labelFor, matchFor, mergeEntry, shouldOffer };
