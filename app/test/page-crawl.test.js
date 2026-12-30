'use strict';

/**
 * 「次のページ」を辿って、続きも集める。
 *
 * ここで見るのは、辿り方の決まりと、相手を殴らないための歯止め。
 * 本当に辿れるかは、実物のサーバーを立てて test/renderer で見る。
 */

const { group, check, done } = require('./helper');
const crawl = require('../src/shared/page-crawl');

(() => {
  group('何ページ辿るか');
  check('既定は 5 ページ', crawl.pagesFrom({}) === 5);
  check('決めた数を使う', crawl.pagesFrom({ crawlPages: 3 }) === 3);
  check('0 なら辿らない', crawl.pagesFrom({ crawlPages: 0 }) === 0);
  check('負の数は 0 にする', crawl.pagesFrom({ crawlPages: -5 }) === 0);
  check('いくら何でも上限がある', crawl.pagesFrom({ crawlPages: 9999 }) === crawl.MAX_PAGES);
  check('数でなければ既定に戻す', crawl.pagesFrom({ crawlPages: 'たくさん' }) === 5);
  check('robots.txt には既定で従う', crawl.robotsFrom({}) === true);
  check('従わない選び方もある', crawl.robotsFrom({ crawlRobots: false }) === false);
})();

(() => {
  group('次のページの住所');
  check('page= を 1 つ進める', crawl.bumpPage('https://e.com/list?page=2') === 'https://e.com/list?page=3');
  check('他の指定は残す', crawl.bumpPage('https://e.com/l?q=猫&page=1').includes('q=%E7%8C%AB'));
  check('/page/2/ の形も進める', crawl.bumpPage('https://e.com/a/page/2/') === 'https://e.com/a/page/3/');
  check('番号が無ければ何もしない', crawl.bumpPage('https://e.com/list') === null);
  // 1 ページ分がいくつか分からないので、当てずっぽうで飛ばさない
  check('offset は触らない', crawl.bumpPage('https://e.com/l?offset=20') === null);
  check('start も触らない', crawl.bumpPage('https://e.com/l?start=40') === null);
  check('数でなければ触らない', crawl.bumpPage('https://e.com/l?page=next') === null);
  check('壊れた住所でも落ちない', crawl.bumpPage('なにか') === null);

  check('同じサイトなら辿る', crawl.sameSite('https://e.com/a', 'https://e.com/b') === true);
  check('別のサイトへは行かない', crawl.sameSite('https://e.com/a', 'https://other.com/b') === false);
  check('別の港も別とみなす', crawl.sameSite('https://e.com/a', 'https://e.com:8080/b') === false);
  check('壊れた住所でも落ちない', crawl.sameSite('なにか', 'https://e.com') === false);
})();

(() => {
  group('辿る処理');
  const code = crawl.crawlScript({ pages: 3 });
  check('文として組み立てられる', typeof new Function(code) === 'function');
  check('1 ページごとに間を空ける', code.includes('await wait(gap)'));
  check('ページ数に上限を置く', code.includes('i < 3'));
  check('同じ住所は二度見ない', code.includes('seen.has(key)'));
  check('別のサイトへは行かない', code.includes('same(next, location.href)'));
  check('robots.txt を読む', code.includes('robots.txt'));
  check('止められていれば行かない', code.includes('allowed(rules'));
  check('従わない指定も効く', !crawl.crawlScript({ pages: 1, robots: false }).includes('/robots.txt'));
  check('rel=next を見る', code.includes('link[rel~="next"]'));
  check('「次へ」らしい字も見る', crawl.NEXT_WORDS.includes('次へ') && code.includes('次へ'));
  check(
    '番号を進めた住所は、そのページに在るときだけ使う',
    code.includes('=== guess')
  );
  // 外の名前を見ていると、ページの中では動かない
  check('ページ番号の名前を持っていく', code.includes(JSON.stringify(crawl.PAGE_KEYS)));
  check('相手の名乗りも持っていく', !/[^"[]AGENT/.test(code), code.match(/.{0,40}AGENT.{0,20}/));
  check('ページは書き換えない', !/\.(innerHTML|remove|click)\s*[=(]/.test(code));
  check('辿ったページ数を言う', crawl.summaryOf(['a', 'b']).includes('2 ページ'));
  check('辿れなければそう言う', crawl.summaryOf([]).includes('見付かりませんでした'));
})();

done('page-crawl');
