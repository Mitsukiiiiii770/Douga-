'use strict';

/**
 * ページ自身に中身を聞く仕掛け。
 *
 * 聞いた相手は他所のページなので、返ってきたものは信用しない。
 * 画面側（file://）から読みに行く住所なので、https 以外は受け取らない。
 */

const { group, check, done } = require('./helper');
const summary = require('../src/shared/page-summary');

(() => {
  group('返事を受け取る');
  const got = summary.clean({ image: 'https://i.example/a.jpg', text: '  これは  説明  です ' });
  check('絵を受け取る', got.image === 'https://i.example/a.jpg', got.image);
  check('空白をまとめる', got.text === 'これは 説明 です', got.text);

  group('受け取らない住所');
  check('javascript: は断る', summary.safeImage('javascript:alert(1)') === '');
  check('file: は断る', summary.safeImage('file:///etc/passwd') === '');
  check('data: は断る', summary.safeImage('data:image/png;base64,AAAA') === '');
  check('http: も断る', summary.safeImage('http://i.example/a.jpg') === '', '画面側の決まりで読めない');
  check('https は通す', summary.safeImage('https://i.example/a.jpg') === 'https://i.example/a.jpg');
  check('長すぎる住所は断る', summary.safeImage(`https://i.example/${'a'.repeat(3000)}`) === '');
  check('住所に見えないものは断る', summary.safeImage('これは住所ではない') === '');

  group('長い説明');
  const long = summary.shortText('あ'.repeat(500));
  check('小窓に収まる長さに切る', long.length <= summary.MAX_TEXT, long.length);
  check('切ったことが分かる', long.endsWith('…'));
  check('短い説明はそのまま', summary.shortText('みじかい') === 'みじかい');

  group('壊れた返事');
  check('null でも落ちない', summary.clean(null).image === '');
  check('文字列でも落ちない', summary.clean('なにか').text === '');
  check('数でも落ちない', summary.clean({ image: 5, text: 5 }).image === '');

  group('ページの中で動かす');
  // 本物のページの代わりに、最小限の DOM を作って同じ文を動かす
  const run = (html, href = 'https://site.example/page') => {
    const doc = fakeDocument(html);
    const fn = new Function('document', 'location', `return ${summary.SCRIPT};`);
    return fn(doc, { href });
  };

  const og = run([
    '<meta property="og:image" content="/thumb.jpg">',
    '<meta property="og:description" content="動画の説明">'
  ]);
  check('og:image を拾う', og.image === 'https://site.example/thumb.jpg', og.image);
  check('相対の住所を直す', og.image.startsWith('https://site.example/'));
  check('og:description を拾う', og.text === '動画の説明', og.text);

  const twitter = run(['<meta name="twitter:image" content="https://i.example/t.jpg">']);
  check('twitter:image でもよい', twitter.image === 'https://i.example/t.jpg', twitter.image);

  const none = run(['<meta name="keywords" content="なにか">']);
  check('何も出していなければ空', none.image === '', none.image);

  const poster = run(['<video poster="https://i.example/p.jpg"></video>']);
  check('動画の表紙も使う', poster.image === 'https://i.example/p.jpg', poster.image);

  check('説明が無ければ本文から取る', run([], 'https://site.example/').text === '本文です');
})();

/**
 * 本物のページの代わり。
 *
 * querySelector を自前で作るのは割に合わないので、必要な形だけ答える。
 * 作りを変えたら、ここも合わせる。
 */
function fakeDocument(lines) {
  const tags = lines.map(parse).filter(Boolean);
  return {
    images: [],
    body: { innerText: '本文です' },
    querySelector(selector) {
      const want = read(selector);
      const hit = tags.find((tag) => {
        if (tag.name !== want.name) return false;
        if (!want.key) return true;
        const has = tag.attrs[want.key];
        // `video[poster]` のように、値を言わずに「あるか」だけ聞く形もある
        if (want.value === null) return has !== undefined;
        return (has || '').toLowerCase() === want.value.toLowerCase();
      });
      return hit ? { getAttribute: (name) => hit.attrs[name] || null } : null;
    }
  };
}

/** `<meta property="og:image" content="…">` を分解する */
function parse(line) {
  const open = /^<([a-z]+)([^>]*)>/i.exec(String(line).trim());
  if (!open) return null;
  const attrs = {};
  const re = /([a-z-]+)="([^"]*)"/gi;
  let found = re.exec(open[2]);
  while (found) {
    attrs[found[1].toLowerCase()] = found[2];
    found = re.exec(open[2]);
  }
  return { name: open[1].toLowerCase(), attrs };
}

/** `meta[property="og:image"]` や `video[poster]` を分解する */
function read(selector) {
  const found = /^([a-z]+)(?:\[([a-z-]+)(?:="([^"]*)")?\])?$/i.exec(String(selector).trim());
  if (!found) return { name: '' };
  return {
    name: found[1].toLowerCase(),
    key: found[2] || '',
    value: found[3] === undefined ? null : found[3]
  };
}

done('page-summary');
