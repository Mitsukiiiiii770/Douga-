'use strict';

/**
 * ページの中の動画を数え上げて、選んでまとめて入れる。
 *
 * ここでは並べ方・重なりの落とし方・言い方だけを見る。
 * 本当に拾えるかは、実物のページを読ませて test/renderer/run.js で見る。
 */

const { group, check, done } = require('./helper');
const videos = require('../src/shared/page-videos');

(() => {
  group('数え上げの中身');
  const code = videos.collectScript();
  check('名乗っているものを探す', code.includes('VideoObject'));
  check('そこにある video も見る', code.includes("querySelectorAll('video')"));
  check('絵と長さの並んだリンクも見る', code.includes("querySelectorAll('a[href]')"));
  check('http(s) 以外は拾わない', code.includes('/^https?:/'));
  check('blob は拾わない', code.includes('blob:'));
  check('上限がある', code.includes(String(videos.MAX_ITEMS)));
  check('文として組み立てられる', typeof new Function(code) === 'function');
  // 素のまま文に混ぜると \d が d に化けて、何にも当たらなくなる
  check('長さの見分けが効く', new RegExp(videos.TIME_TEXT).test('12:34'));
  check('1 時間を超える長さも見分ける', new RegExp(videos.TIME_TEXT).test('1:02:03'));
  check(
    '長さの見分けを、化けない形で渡す',
    code.includes(JSON.stringify(videos.TIME_TEXT)),
    code.split('\n').find((line) => line.includes('new RegExp'))
  );
  check('ページを書き換えない', !/\.(innerHTML|remove|click)\s*[=(]/.test(code), code.slice(0, 0));
})();

(() => {
  group('並べ方');
  const found = [
    { url: 'https://example.com/a', title: 'あ', how: 'card', time: '12:34', thumb: '' },
    { url: 'https://example.com/b', title: 'い', how: 'mark' }
  ];
  const got = videos.merge(found, [{ url: 'https://example.com/m.mp4', label: '鳴っていたもの' }]);
  check('見つけた配信 URL が先に並ぶ', got[0].url === 'https://example.com/m.mp4', got);
  check('ページから拾った分も並ぶ', got.length === 3, got);
  check('長さを残す', got[1].time === '12:34', got);
  check(
    '重なりは落とす',
    videos.merge(
      [
        { url: 'https://example.com/a', title: 'あ' },
        { url: 'https://example.com/a#x', title: 'あ（印つき）' }
      ],
      []
    ).length === 1
  );
  check(
    '同じものが候補にもあれば、片方だけ',
    videos.merge([{ url: 'https://example.com/m.mp4' }], [{ url: 'https://example.com/m.mp4' }])
      .length === 1
  );
  check(
    '雑音とされたものは入れない',
    videos.fromCandidates([{ url: 'https://example.com/n.ts', noise: true }]).length === 0
  );
  check(
    'http(s) でないものは入れない',
    videos.merge([{ url: 'file:///etc/passwd' }, { url: 'javascript:1' }], []).length === 0
  );
  check('壊れた値でも落ちない', videos.merge(null, null).length === 0);
  check('上限を超えない', videos.merge(
    Array.from({ length: 500 }, (_, i) => ({ url: `https://example.com/${i}` })),
    []
  ).length === videos.MAX_ITEMS);
})();

(() => {
  group('名前');
  check('名前があればそれを使う', videos.titleOf({ url: 'https://example.com/a', title: 'あ' }) === 'あ');
  check(
    '無ければ URL の末尾で呼ぶ',
    videos.titleOf({ url: 'https://example.com/watch/koko' }) === 'koko'
  );
  check('末尾も無ければ相手の名前', videos.titleOf({ url: 'https://example.com/' }) === 'example.com');
  check('壊れた値でも落ちない', videos.titleOf(null) === '');
  check('数え上げ方に名前がある', videos.howName('card') === 'リンク' && videos.howName('video') === 'この動画');
  check('知らない数え上げ方でも何か返す', !!videos.howName('なにか'));
})();

(() => {
  group('言い方');
  check('何も無ければそう言う', videos.summaryOf([], []).includes('見付かりませんでした'));
  check('選ぶ前は件数を出す', videos.summaryOf([1, 2], []).includes('2 件'));
  check('選んだ数を出す', videos.summaryOf([1, 2, 3], [1, 2]) === '3 件のうち 2 件を選んでいます。');
})();

done('page-videos');
