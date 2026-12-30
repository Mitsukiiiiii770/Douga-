'use strict';

const kinds = require('./kinds');

/**
 * 開いているページから、落とせるものを全部数え上げる。
 *
 * 動画だけを探すのが page-videos.js、こちらは絵・音・資料・書庫まで
 * 含めた「ページにあるもの」全部。見分け方はどのサイトでも同じで、
 * サイトごとの表は持たない。
 *
 * - img（srcset があれば、いちばん大きいもの）
 * - video / audio と、その中の source
 * - 拡張子でそれと分かるリンク（.pdf .zip .mp3 …）
 * - CSS の背景の絵
 * - object / embed / iframe が指すファイル
 *
 * 落とせない行き先は拾わない。blob: は中からしか開けず、data: は
 * 既にページの中にあるもの。http(s) だけを相手にする。
 */

/** 一度に数え上げる上限。ページによっては絵だけで数百ある */
const MAX_ITEMS = 500;

/** 背景の絵を探して回る数の上限。全部見ると重いページで固まる */
const MAX_SCAN = 4000;

/** どこへ行くか。動画と音声は解析を通す（yt-dlp）、他はそのまま保存 */
const QUEUE_KINDS = ['video', 'audio'];

/** 拡張子でそれと分かるリンクを見分けるための形 */
function extPattern() {
  const all = [];
  for (const kind of kinds.KINDS) for (const ext of kind.ext) all.push(ext);
  // 配信の目次も落とせる（中身は解析側がつなぐ）
  all.push('m3u8', 'mpd');
  return `\\.(${all.join('|')})$`;
}

/**
 * 数え上げそのもの。
 *
 * 今開いているページだけでなく、取ってきた別のページ（次のページ）にも
 * 同じ見分け方を当てられるよう、文書を受け取る形にしておく。
 * 背景の絵は、画面に出ていない文書では分からないので見ない。
 */
function collectFunction(limit = MAX_ITEMS, scan = MAX_SCAN) {
  return `((doc, base, withStyles) => {
  const out = [];
  const seen = new Set();
  const fileLike = new RegExp(${JSON.stringify(extPattern())}, 'i');
  const put = (url, how) => {
    if (!url || out.length >= ${limit}) return;
    let full;
    try { full = new URL(url, base).href; } catch { return; }
    // blob: は中からしか開けない。data: は既にここにある
    if (!/^https?:/.test(full)) return;
    const key = full.split('#')[0];
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ url: full, how });
  };
  // srcset のうち、いちばん大きいもの。小さい見本を落としても仕方がない
  const biggest = (srcset) => {
    let best = null;
    let size = -1;
    for (const part of String(srcset || '').split(',')) {
      const bits = part.trim().split(/\\s+/);
      if (!bits[0]) continue;
      const w = parseFloat(bits[1] || '') || 0;
      if (w >= size) { size = w; best = bits[0]; }
    }
    return best;
  };

  for (const img of doc.querySelectorAll('img')) {
    put(biggest(img.getAttribute('srcset')) || img.currentSrc || img.getAttribute('src'), 'image');
  }
  for (const source of doc.querySelectorAll('source[srcset]')) {
    put(biggest(source.getAttribute('srcset')), 'image');
  }
  for (const media of doc.querySelectorAll('video, audio')) {
    put(media.currentSrc || media.getAttribute('src'), 'media');
    put(media.getAttribute('poster'), 'image');
    for (const source of media.querySelectorAll('source[src]')) {
      put(source.getAttribute('src'), 'media');
    }
  }
  for (const link of doc.querySelectorAll('a[href]')) {
    const href = link.getAttribute('href') || '';
    let path = href;
    try { path = new URL(href, base).pathname; } catch { /* そのまま見る */ }
    if (fileLike.test(path)) put(href, 'link');
  }
  for (const box of doc.querySelectorAll('object[data], embed[src], iframe[src]')) {
    const src = box.getAttribute('data') || box.getAttribute('src') || '';
    let path = src;
    try { path = new URL(src, base).pathname; } catch { /* そのまま見る */ }
    if (fileLike.test(path)) put(src, 'link');
  }
  // 背景の絵。画面に出ている文書でしか分からない。
  // 全部見ると重いページで固まるので、頭から決めた数だけ
  const all = withStyles ? doc.querySelectorAll('*') : [];
  const end = Math.min(all.length, ${scan});
  for (let i = 0; i < end; i++) {
    if (out.length >= ${limit}) break;
    let bg = '';
    try { bg = getComputedStyle(all[i]).backgroundImage || ''; } catch { continue; }
    if (!bg || bg === 'none') continue;
    for (const hit of bg.matchAll(/url\\((['"]?)(.*?)\\1\\)/g)) put(hit[2], 'background');
  }
  return { items: out, more: out.length >= ${limit} };
})`;
}

/** 今開いているページを数え上げる */
function collectScript(limit = MAX_ITEMS, scan = MAX_SCAN) {
  return `(${collectFunction(limit, scan)})(document, document.baseURI || location.href, true)`;
}

/** 住所の末尾。名前が無いときの呼び名に使う */
function nameOf(url) {
  try {
    const parsed = new URL(url);
    const last = parsed.pathname.split('/').filter(Boolean).pop();
    return decodeURIComponent(last || parsed.hostname);
  } catch {
    return String(url || '');
  }
}

/** 解析を通すもの（動画・音声）か、そのまま保存するものか */
function goesToQueue(item) {
  if (!item) return false;
  if (item.where === 'queue') return true;
  return QUEUE_KINDS.includes(item.kind);
}

/**
 * 数え上げたものを、選べる形に直す。
 *
 * 種類は「相手が名乗った種類」ではなく、ここでは住所の拡張子だけで
 * 見分ける（落としてみるまで名乗りは分からない）。分からなければ
 * 「その他」。落とすこと自体はできる。
 */
function clean(found, limit = MAX_ITEMS) {
  const out = [];
  const seen = new Set();
  for (const one of found || []) {
    if (!one || typeof one.url !== 'string') continue;
    if (!/^https?:/i.test(one.url)) continue;
    const key = one.url.split('#')[0];
    if (seen.has(key)) continue;
    seen.add(key);
    const name = nameOf(one.url);
    let kind = kinds.kindOf({ name, url: one.url });
    // 動画ページへのリンクは拡張子が無い。「その他」と出すと何だか
    // 分からないので、解析を通すものは動画として並べる
    if (one.where === 'queue' && kind === 'other') kind = 'video';
    out.push({
      url: one.url,
      title: one.title ? String(one.title).slice(0, 300) : name,
      kind,
      how: one.how || 'link',
      // 動画探しが見つけたものは、拡張子では分からなくても解析を通す
      where: one.where === 'queue' || QUEUE_KINDS.includes(kind) ? 'queue' : 'file',
      time: typeof one.time === 'string' ? one.time : '',
      thumb: typeof one.thumb === 'string' ? one.thumb : ''
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 動画探しの結果と、ページにあるもの全部を 1 つに並べる。
 *
 * 動画探しで見つけたもの（ページが動画だと名乗っているもの、
 * 再生して初めて出てきた配信 URL）は、拡張子では分からないので
 * 「解析を通す」と決め打ちにして先に並べる。
 */
function merge(videos, assets, limit = MAX_ITEMS) {
  const first = (videos || []).map((one) => ({ ...one, where: 'queue' }));
  const list = clean([...first, ...(assets || [])], limit);
  return list.map((one) => ({ ...one, where: goesToQueue(one) ? 'queue' : 'file' }));
}

/** 種類ごとの数。絞り込みの札に出す */
function countsOf(list) {
  const out = {};
  for (const one of list || []) out[one.kind] = (out[one.kind] || 0) + 1;
  return out;
}

/** 選ばれている種類だけ残す。空（どれも選んでいない）なら全部出す */
function onlyKinds(list, show) {
  if (!show || !show.length) return list || [];
  return (list || []).filter((one) => show.includes(one.kind));
}

/** 何件を、どこへ入れるのか */
function summaryOf(list, picked) {
  const all = (list || []).length;
  if (!all) return 'このページでは落とせるものが見付かりませんでした。';
  const chosen = picked || [];
  if (!chosen.length) return `${all} 件見付かりました。落とすものを選んでください。`;
  const toQueue = chosen.filter((one) => goesToQueue(one)).length;
  const toFile = chosen.length - toQueue;
  const parts = [];
  if (toQueue) parts.push(`動画・音声 ${toQueue} 件はキューへ`);
  if (toFile) parts.push(`ファイル ${toFile} 件は保存先へ`);
  return `${all} 件のうち ${chosen.length} 件を選んでいます（${parts.join('、')}）。`;
}

module.exports = {
  MAX_ITEMS,
  collectFunction,
  MAX_SCAN,
  QUEUE_KINDS,
  extPattern,
  collectScript,
  nameOf,
  goesToQueue,
  clean,
  merge,
  countsOf,
  onlyKinds,
  summaryOf
};
