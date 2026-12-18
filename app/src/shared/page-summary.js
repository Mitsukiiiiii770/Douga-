'use strict';

/**
 * ページ自身に「何が載っているか」を聞く。
 *
 * 一度も表に出していないタブには絵が無い。隠れている間は描かれていないので、
 * 撮ろうにも撮れない。代わりに、ページが外向けに出している絵と説明をもらう。
 * これは SNS などに貼ったときの見た目を作るためのもので、どのサイトもだいたい
 * 同じ書き方で出している。サイトごとの表は持たない。出していなければ、
 * 大きく出ている絵を 1 枚だけ借りる。それも無ければ、何も出さないだけ。
 */

/** 説明は長い。小窓に収まる分だけ */
const MAX_TEXT = 150;

/**
 * ページの中で動かす。戻り値は {image, text}。
 * 中身は相手のページが書いたものなので、受け取った側で必ず確かめる。
 */
const SCRIPT = `(() => {
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const attr = (sel, name) => {
    const el = document.querySelector(sel);
    return el ? str(el.getAttribute(name)) : '';
  };
  const full = (raw) => {
    if (!raw) return '';
    try { return new URL(raw, location.href).href; } catch (e) { return ''; }
  };

  let image = '';
  const heads = [
    ['meta[property="og:image:secure_url"]', 'content'],
    ['meta[property="og:image"]', 'content'],
    ['meta[name="og:image"]', 'content'],
    ['meta[property="twitter:image"]', 'content'],
    ['meta[name="twitter:image"]', 'content'],
    ['link[rel="image_src"]', 'href']
  ];
  for (let i = 0; i < heads.length && !image; i++) {
    image = full(attr(heads[i][0], heads[i][1]));
  }
  if (!image) {
    const video = document.querySelector('video[poster]');
    image = video ? full(video.getAttribute('poster')) : '';
  }
  if (!image) {
    let best = null;
    let widest = 0;
    const all = document.images || [];
    for (let i = 0; i < all.length; i++) {
      const img = all[i];
      const w = img.naturalWidth || img.width || 0;
      if (w < 240 || !img.currentSrc) continue;
      if (w > widest) { widest = w; best = img; }
    }
    image = best ? full(best.currentSrc) : '';
  }

  let text = attr('meta[property="og:description"]', 'content');
  if (!text) text = attr('meta[name="description"]', 'content');
  if (!text) text = str(document.body ? document.body.innerText : '');
  return { image: image, text: text.replace(/\\s+/g, ' ').slice(0, 400) };
})()`;

/** 長い説明を、小窓に収まる長さに切る */
function shortText(value) {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= MAX_TEXT) return text;
  return `${text.slice(0, MAX_TEXT - 1)}…`;
}

/**
 * ページが書いた住所を、そのまま読みに行ってよいか確かめる。
 *
 * これは画面側（file://）から取りに行くので、相手の書いたとおりに
 * 読み込むと javascript: や file: を渡されかねない。https だけ受ける。
 */
function safeImage(url) {
  const text = String(url || '');
  if (!text || text.length > 2048) return '';
  try {
    const parsed = new URL(text);
    return parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
}

/** ページから返ってきたものを、使える形に直す */
function clean(raw) {
  const got = raw && typeof raw === 'object' ? raw : {};
  return { image: safeImage(got.image), text: shortText(got.text) };
}

module.exports = { SCRIPT, MAX_TEXT, shortText, safeImage, clean };
