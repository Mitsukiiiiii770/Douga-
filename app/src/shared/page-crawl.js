'use strict';

const videos = require('./page-videos');
const assets = require('./page-assets');

/**
 * 「次のページ」を辿って、続きも集める。
 *
 * 一覧ページは何ページにも分かれている。1 ページずつ開いて集めるのは
 * 手間なので、次のページを辿って続きも数え上げる。
 *
 * サイトごとの表は持たない。見分けるのはどのサイトでも同じ形だけ。
 *   - <link rel="next"> / <a rel="next">（そう名乗っているもの）
 *   - 「次へ」「次のページ」「Next」「›」などの字が入ったリンク
 *   - 今の住所の page=2 のような番号を 1 つ進めた住所が、
 *     そのページの中にリンクとして在るとき
 *
 * 相手のサーバーを殴らないことを作りで担保する。
 *   - ページ数に上限を置く（既定 5、最大 20）
 *   - 1 ページごとに間を空ける（既定 1 秒。robots.txt の指定が
 *     長ければそちらに従う）
 *   - robots.txt で止められている場所へは行かない（既定）
 *   - 同じ住所は二度取りに行かない
 *   - 取りに行くのは同じサイトの中だけ
 *
 * 乱暴に取りに行くと、相手に迷惑なだけでなく、こちらの IP ごと
 * 弾かれて普通に見ることもできなくなる。
 */

/** 既定で辿るページ数。0 なら辿らない */
const DEFAULT_PAGES = 5;

/** いくら何でもこれ以上は辿らない */
const MAX_PAGES = 20;

/** 1 ページごとに空ける時間 */
const WAIT_MS = 1000;

/** 「次へ」らしい字。どの言語でもよくあるものだけ */
const NEXT_WORDS = [
  '次へ',
  '次の',
  '次ページ',
  'つぎへ',
  'もっと見る',
  'next',
  'older',
  'more',
  '下一页',
  '다음',
  '›',
  '»',
  '→'
];

/** 住所の中の「ページ番号」らしい名前 */
const PAGE_KEYS = ['page', 'p', 'pg', 'paged', 'pagenum', 'offset', 'start', 'from'];

function pagesFrom(settings) {
  const raw = settings ? Number(settings.crawlPages) : NaN;
  if (!Number.isFinite(raw)) return DEFAULT_PAGES;
  return Math.max(0, Math.min(MAX_PAGES, Math.floor(raw)));
}

function robotsFrom(settings) {
  // 既定は従う。従わない選び方も出すが、押して選んだときだけ
  return !settings || settings.crawlRobots !== false;
}

/**
 * 住所のページ番号を 1 つ進める。
 *
 * offset / start は飛び幅が分からないので、今の値をそのまま足す
 * （0→1 ではなく、20→40 のように倍にはしない。1 ページ分が
 * 分からないので、ここは触らず null を返す）。
 */
function bumpPage(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  for (const key of PAGE_KEYS) {
    const got = parsed.searchParams.get(key);
    if (got === null) continue;
    const now = Number(got);
    if (!Number.isFinite(now)) continue;
    // 飛び幅の分からないものは触らない
    if (key === 'offset' || key === 'start' || key === 'from') return null;
    parsed.searchParams.set(key, String(now + 1));
    return parsed.href;
  }
  // /page/2/ のような形
  const path = parsed.pathname.match(/^(.*\/(?:page|p)\/)(\d+)(\/?)$/i);
  if (path) {
    parsed.pathname = `${path[1]}${Number(path[2]) + 1}${path[3]}`;
    return parsed.href;
  }
  return null;
}

/** 同じサイトか。別のサイトまで辿らない */
function sameSite(a, b) {
  try {
    return new URL(a).host === new URL(b).host;
  } catch {
    return false;
  }
}

/**
 * ページの中で走らせる、辿って集める処理。
 *
 * 取りに行くのはページ自身（fetch）。そのほうがログイン状態も
 * そのまま使え、画面も動かない。見ているページは変えない。
 */
function crawlScript({ pages = DEFAULT_PAGES, wait = WAIT_MS, robots = true } = {}) {
  return `(async () => {
  const pick = ${videos.collectFunction()};
  const grab = ${assets.collectFunction()};
  const words = ${JSON.stringify(NEXT_WORDS)};
  // 住所の中のページ番号の名前も、一緒に持っていく
  const bump = ${bumpPage.toString().replace(/PAGE_KEYS/g, JSON.stringify(PAGE_KEYS))};
  const same = ${sameSite.toString()};
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const seen = new Set([location.href.split('#')[0]]);
  const walked = [];
  const items = [];
  let rules = null;
  let gap = ${Number(wait) || WAIT_MS};

  // 相手が「ここは見ないでくれ」と書いていれば、そこへは行かない
${robots ? robotsBlock() : '  // robots.txt には従わない指定。読みにも行かない'}
  const allowed = ${allowsInPage()};

  const nextFrom = (doc, from) => {
    const link = doc.querySelector('link[rel~="next"], a[rel~="next"]');
    if (link) {
      const href = link.getAttribute('href');
      if (href) {
        try { return new URL(href, from).href; } catch { /* 読めない住所は捨てる */ }
      }
    }
    for (const a of doc.querySelectorAll('a[href]')) {
      const said = ((a.textContent || '') + ' ' + (a.getAttribute('aria-label') || ''))
        .trim()
        .toLowerCase();
      if (!said || said.length > 20) continue;
      if (!words.some((w) => said.includes(w))) continue;
      try {
        const href = new URL(a.getAttribute('href'), from).href;
        if (same(href, from)) return href;
      } catch {
        /* 読めない住所は捨てる */
      }
    }
    // 番号を 1 つ進めた住所が、そのページの中に在るときだけ使う。
    // 無い番号を勝手に叩くと、存在しないページを取りに行くことになる
    const guess = bump(from);
    if (guess) {
      for (const a of doc.querySelectorAll('a[href]')) {
        try {
          if (new URL(a.getAttribute('href'), from).href === guess) return guess;
        } catch {
          /* 読めない住所は捨てる */
        }
      }
    }
    return null;
  };

  let doc = document;
  let from = location.href;
  for (let i = 0; i < ${Math.max(0, Math.min(MAX_PAGES, Number(pages) || 0))}; i++) {
    const next = nextFrom(doc, from);
    if (!next) break;
    const key = next.split('#')[0];
    if (seen.has(key) || !same(next, location.href)) break;
    if (rules && !allowed(rules, new URL(next).pathname)) break;
    seen.add(key);
    // 続けて叩かない。1 ページごとに間を空ける
    await wait(gap);
    let text = '';
    try {
      const got = await fetch(next, { credentials: 'include' });
      if (!got.ok) break;
      text = await got.text();
    } catch {
      break;
    }
    const parsed = new DOMParser().parseFromString(text, 'text/html');
    walked.push(next);
    // 動画探しが見つけた分は、拡張子では分からないので解析に回す印を付ける
    items.push(
      ...(pick(parsed, next, next).items || []).map((one) => ({ ...one, where: 'queue' }))
    );
    items.push(...(grab(parsed, next, false).items || []));
    doc = parsed;
    from = next;
  }
  return { items, pages: walked };
})()`;
}

/** robots.txt を読みに行くところ。従わない指定のときは、丸ごと入れない */
function robotsBlock() {
  return `  try {
    const got = await fetch(new URL('/robots.txt', location.href).href, { credentials: 'omit' });
    if (got.ok) {
      const read = ${parseInPage()};
      rules = read(await got.text());
      if (rules.delay) gap = Math.max(gap, rules.delay * 1000);
    }
  } catch {
    // 置いていないサイトも多い。読めなければ決まりは無いものとして進む
  }`;
}

/** robots.txt の読み取りを、ページの中へ持っていく形にする */
function parseInPage() {
  const robots = require('./robots');
  return robots.parse.toString().replace(/AGENT/g, JSON.stringify(robots.AGENT));
}

/** 行ってよいかの判断も、同じく持っていく */
function allowsInPage() {
  const robots = require('./robots');
  return `((rules, path) => {
    const matches = ${robots.matches.toString()};
    const allows = ${robots.allows.toString()};
    return allows(rules, path);
  })`;
}

/** 何ページ分を見たか */
function summaryOf(walked) {
  const got = (walked || []).length;
  if (!got) return '次のページは見付かりませんでした。';
  return `次のページを ${got} ページ分たどりました。`;
}

module.exports = {
  DEFAULT_PAGES,
  MAX_PAGES,
  WAIT_MS,
  NEXT_WORDS,
  PAGE_KEYS,
  pagesFrom,
  robotsFrom,
  bumpPage,
  sameSite,
  crawlScript,
  summaryOf
};
