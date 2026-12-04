'use strict';

/**
 * 「同じページか」の判断を検証する。
 *
 * 緩めすぎると別の動画を同じものと見なし、履歴をまとめて消すときに
 * 消すつもりの無いものまで消える。厳しすぎると、計測用の付け足しが
 * 違うだけで全部別物になり、まとめて消す設定を入れても何も起きない。
 * 実際そうなっていた。
 */

const { group, check, done } = require('./helper');
const { urlKey, samePage, isTracking } = require('../src/shared/url-key');

(() => {
  group('どこから来たかの付け足しは落とす');
  check(
    '検索結果の付け足しを落とす',
    urlKey('https://www.google.com/search?q=twitch&sca_esv=f4d&sxsrf=AK&source=hp&ei=uic&iflsig=AH') ===
      'https://www.google.com/search?q=twitch',
    urlKey('https://www.google.com/search?q=twitch&sca_esv=f4d&source=hp')
  );
  check(
    '付け足しだけ違えば同じページ',
    samePage(
      'https://www.google.com/search?q=twitch&ei=1&sca_esv=a',
      'https://www.google.com/search?q=twitch&ei=2&sca_esv=b'
    )
  );
  check('utm_ を落とす', samePage('https://a.example/p?utm_source=x', 'https://a.example/p'));
  check('広告の clid を落とす', samePage('https://a.example/p?gclid=x&fbclid=y', 'https://a.example/p'));
  check('見分けの付く名前だけ落とす', isTracking('utm_medium') && !isTracking('v') && !isTracking('q'));

  group('中身を決める値は残す');
  check('動画の id が違えば別物', !samePage('https://y.example/watch?v=1', 'https://y.example/watch?v=2'));
  check('検索語が違えば別物', !samePage('https://g.example/s?q=a', 'https://g.example/s?q=b'));
  check('ページ番号が違えば別物', !samePage('https://a.example/list?page=1', 'https://a.example/list?page=2'));
  check('サイトが違えば別物', !samePage('https://a.example/p', 'https://b.example/p'));
  check(
    '似せた名前は別物',
    !samePage('https://a.example/p', 'https://a.example.evil.test/p'),
    '同じ扱いにすると偽サイトの履歴に巻き込まれる'
  );
  check('http と https は別物', !samePage('http://a.example/p', 'https://a.example/p'));

  group('書き方の違いは吸収する');
  check('ページ内の位置は無視', samePage('https://a.example/p#x', 'https://a.example/p'));
  check('末尾の / は無視', samePage('https://a.example/p/', 'https://a.example/p'));
  check(
    '並び順が違っても同じ',
    samePage('https://a.example/p?b=2&a=1', 'https://a.example/p?a=1&b=2')
  );
  check('大文字小文字を揃える', samePage('https://A.Example/P', 'https://a.example/p'));

  group('壊れた入力');
  check('URL でなくても落ちない', urlKey('なにかの文字') === 'なにかの文字');
  check('空でも落ちない', urlKey('') === '');
  check('null でも落ちない', urlKey(null) === '');
  check('同じ文字なら同じ', samePage('あ', 'あ'));
})();

done('url-key');
