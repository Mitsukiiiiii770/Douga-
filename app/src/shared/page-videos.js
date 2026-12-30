'use strict';

/**
 * ページの中にある動画を数え上げて、選んでまとめてキューに入れる。
 *
 * サイトごとの表は持たない。どのサイトでも同じ見分け方しかしない。
 *
 * - schema.org の VideoObject（動画だと、ページ自身が名乗っている）
 * - video 要素（鳴っているものがそこにある）
 * - video を抱えたリンク
 * - 絵と「12:34」の並んだリンク（一覧ページの札は、だいたいこの形）
 *
 * 見付からなければ何もしない。当てずっぽうで全部のリンクを並べると、
 * 選ぶほうが大変になる。
 */

/** 一度に数え上げる上限。多すぎると選ぶのも入れるのも現実的でない */
const MAX_ITEMS = 300;

/**
 * 長さらしい文字（12:34 / 1:02:03）。
 *
 * ページの中へ渡すときは JSON.stringify で包む。素のまま文に混ぜると
 * 「\\d」が「d」に化けて、何にも当たらなくなる。
 */
const TIME_TEXT = '(?:\\d{1,2}:)?\\d{1,2}:\\d{2}';

/**
 * 数え上げそのもの。
 *
 * 取ってきた別のページ（次のページ）にも同じ見分け方を当てられるよう、
 * 文書を受け取る形にしておく。ページの書いたものを読むだけで、
 * 何も変えない。
 */
function collectFunction(limit = MAX_ITEMS) {
  return `((doc, base, here) => {
  const out = [];
  const seen = new Set();
  const time = new RegExp(${JSON.stringify(TIME_TEXT)});
  const put = (url, title, how, extra) => {
    if (!url || out.length >= ${limit}) return;
    let full;
    // base が書いてあるページもあるので、そこを起点にする
    try { full = new URL(url, base).href; } catch { return; }
    if (!/^https?:/.test(full)) return;
    const key = full.split('#')[0];
    if (key === here && how !== 'video') return;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      url: full,
      title: (title || '').replace(/\\s+/g, ' ').trim().slice(0, 300),
      how,
      time: (extra && extra.time) || '',
      thumb: (extra && extra.thumb) || ''
    });
  };
  const nameOf = (node) => {
    const label = node.getAttribute && (node.getAttribute('aria-label') || node.getAttribute('title'));
    if (label) return label;
    const img = node.querySelector && node.querySelector('img[alt]');
    if (img && img.alt) return img.alt;
    return (node.textContent || '').trim();
  };
  const thumbOf = (node) => {
    const img = node.querySelector && node.querySelector('img');
    return img && img.currentSrc ? img.currentSrc : img && img.src ? img.src : '';
  };

  // 1. ページ自身が「これは動画です」と名乗っているもの
  for (const box of doc.querySelectorAll('[itemtype*="VideoObject"]')) {
    const link = box.querySelector('[itemprop="url"], [itemprop="contentUrl"], [itemprop="embedUrl"], a[href]');
    const named = box.querySelector('[itemprop="name"], [itemprop="headline"]');
    const url = link ? link.getAttribute('href') || link.getAttribute('content') || link.content : null;
    put(url, named ? nameOf(named) : nameOf(box), 'mark', { thumb: thumbOf(box) });
  }

  // 2. いまそこで鳴っているもの
  for (const video of doc.querySelectorAll('video')) {
    const src = video.currentSrc || video.src || '';
    // blob: は中からしか開けない。URL を渡しても何も落とせない
    if (src && !src.startsWith('blob:')) {
      const length = Number.isFinite(video.duration) && video.duration > 0
        ? Math.round(video.duration)
        : 0;
      put(src, nameOf(video) || doc.title, 'video', {
        thumb: video.poster || '',
        time: length ? String(length) : ''
      });
    }
    // 3. 動画を抱えたリンク
    const link = video.closest('a[href]');
    if (link) put(link.getAttribute('href'), nameOf(link) || doc.title, 'card', { thumb: video.poster || thumbOf(link) });
  }

  // 4. 絵と長さの並んだリンク。一覧ページの札は、だいたいこの形
  for (const link of doc.querySelectorAll('a[href]')) {
    if (out.length >= ${limit}) break;
    if (!link.querySelector('img')) continue;
    const said = (link.textContent || '') + ' ' + (link.getAttribute('aria-label') || '');
    const hit = said.match(time);
    if (!hit) continue;
    put(link.getAttribute('href'), nameOf(link), 'card', { thumb: thumbOf(link), time: hit[0] });
  }
  return { items: out, more: out.length >= ${limit} };
})`;
}

/** 今開いているページを数え上げる */
function collectScript(limit = MAX_ITEMS) {
  return (
    `(${collectFunction(limit)})` +
    "(document, document.baseURI || location.href, location.href.split('#')[0])"
  );
}

/** 数え上げ方の見出し。画面に出して、何を拾ったのか分かるようにする */
const HOWS = {
  mark: '動画',
  video: 'この動画',
  card: 'リンク'
};

function howName(how) {
  return HOWS[how] || 'リンク';
}

/** 名前が無いものは、URL の末尾で呼ぶ。「無題」が並ぶよりは探しやすい */
function titleOf(item) {
  const said = (item && item.title ? String(item.title) : '').trim();
  if (said) return said.slice(0, 300);
  try {
    const url = new URL(item.url);
    const last = url.pathname.split('/').filter(Boolean).pop();
    return (last || url.hostname).slice(0, 300);
  } catch {
    return String((item && item.url) || '').slice(0, 300);
  }
}

/**
 * 今あるタブで既に見つけている動画 URL も、選べる形にして混ぜる。
 *
 * ページを読んだだけでは出てこない（再生して初めて出る）ものがあるので、
 * 両方を並べる。
 */
function fromCandidates(candidates) {
  return (candidates || [])
    .filter((one) => one && typeof one.url === 'string' && !one.noise)
    .map((one) => ({
      url: one.url,
      title: one.label || '',
      how: 'video',
      time: '',
      thumb: ''
    }));
}

/** 重なりを落として、並べる順を決める */
function merge(found, candidates, limit = MAX_ITEMS) {
  const all = [...fromCandidates(candidates), ...(found || [])];
  const seen = new Set();
  const out = [];
  for (const one of all) {
    if (!one || typeof one.url !== 'string') continue;
    if (!/^https?:/i.test(one.url)) continue;
    const key = one.url.split('#')[0];
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      url: one.url,
      title: titleOf(one),
      how: one.how === 'video' || one.how === 'mark' ? one.how : 'card',
      time: typeof one.time === 'string' ? one.time : '',
      thumb: typeof one.thumb === 'string' ? one.thumb : ''
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** 選んだ数の言い方 */
function summaryOf(list, picked) {
  const all = (list || []).length;
  const got = (picked || []).length;
  if (!all) return 'このページでは動画が見付かりませんでした。';
  if (!got) return `${all} 件見付かりました。入れるものを選んでください。`;
  return `${all} 件のうち ${got} 件を選んでいます。`;
}

module.exports = {
  MAX_ITEMS,
  collectFunction,
  TIME_TEXT,
  HOWS,
  collectScript,
  howName,
  titleOf,
  fromCandidates,
  merge,
  summaryOf
};
