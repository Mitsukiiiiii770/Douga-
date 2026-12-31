'use strict';

/**
 * 保存先をサイトごと・日付ごとに分ける。
 *
 * 1 つのフォルダに溜め続けると、数が増えてから整理するのは現実的でない。
 * 落とす時点で分けておけば、後から手で並べ替える必要がなくなる。
 *
 * ファイル名に使えない文字は環境で違うので、Windows の制限に合わせる。
 * 緩いほうに合わせると、Windows でだけフォルダが作れない事態になる。
 */

const path = require('path');

/** 分け方 */
const PATTERNS = [
  { id: '', label: '分けない' },
  { id: 'site', label: 'サイトごと' },
  { id: 'date', label: '日付ごと' },
  { id: 'site/date', label: 'サイトごと → 日付ごと' }
];

/** Windows で使えない文字と、末尾に置けない文字 */
function safeSegment(name) {
  const cleaned = String(name || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    // 末尾の . と空白は Windows が勝手に落とすので、先に落とす
    .replace(/[. ]+$/, '');
  // 予約名はそのままだと作れない
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(cleaned)) return `_${cleaned}`;
  return cleaned.slice(0, 80);
}

/** ページの URL から、分け先に使うサイト名を取る */
function siteOf(pageUrl) {
  try {
    const host = new URL(pageUrl).hostname.replace(/^www\./i, '');
    return safeSegment(host) || 'unknown';
  } catch {
    return 'unknown';
  }
}

function dateOf(at = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

/**
 * 設定に従って、保存先の下に作る相対パスを返す。
 * 分けない設定なら空文字。
 *
 * @param {{pattern?: string, pageUrl?: string, at?: Date}} input
 */
function subfolderFor({ pattern = '', pageUrl = '', at = new Date() } = {}) {
  if (!pattern) return '';
  const parts = [];
  for (const piece of String(pattern).split('/')) {
    if (piece === 'site') parts.push(siteOf(pageUrl));
    else if (piece === 'date') parts.push(dateOf(at));
  }
  // ここで返すのは「/ で区切った、下に作る道」。OS ごとの区切りに
  // 直すのは resolveOutDir の仕事。ここで path.sep を混ぜると、
  // 種類ごとの分け方（kinds）が付ける / と混ざって、Windows でだけ
  // 形の違う道ができてしまう
  return parts.filter(Boolean).join('/');
}

/** 保存先そのもの。分け先が無ければ元のまま */
function resolveOutDir(baseDir, input) {
  const sub = subfolderFor(input);
  return sub ? path.join(baseDir, ...sub.split('/')) : baseDir;
}

module.exports = { PATTERNS, subfolderFor, resolveOutDir, siteOf, dateOf, safeSegment };
