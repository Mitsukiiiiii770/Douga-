'use strict';

/**
 * 開いているページから、落とせるものを全部数え上げる。
 *
 * ここでは並べ方・行き先の決め方・言い方を見る。
 * 本当に拾えるかは、実物のページを読ませて test/renderer/run.js で見る。
 */

const { group, check, done } = require('./helper');
const assets = require('../src/shared/page-assets');

(() => {
  group('数え上げの中身');
  const code = assets.collectScript();
  check('絵を見る', code.includes("querySelectorAll('img')"));
  check('音と動画も見る', code.includes("querySelectorAll('video, audio')"));
  check('リンクの拡張子も見る', code.includes("querySelectorAll('a[href]')"));
  check('背景の絵も見る', code.includes('backgroundImage'));
  check('埋め込みも見る', code.includes('object[data]'));
  check('srcset のいちばん大きいものを選ぶ', code.includes('biggest'));
  check('http(s) 以外は拾わない', code.includes('/^https?:/'));
  check('見て回る数に上限がある', code.includes(String(assets.MAX_SCAN)));
  check('拾う数にも上限がある', code.includes(String(assets.MAX_ITEMS)));
  check('文として組み立てられる', typeof new Function(code) === 'function');
  check('ページを書き換えない', !/\.(innerHTML|remove|click)\s*[=(]/.test(code));
  // 素のまま文に混ぜると \. が . に化けて、何にでも当たるようになる
  check(
    '拡張子の見分けを、化けない形で渡す',
    code.includes(JSON.stringify(assets.extPattern())),
    code.split('\n').find((line) => line.includes('fileLike'))
  );
  check('拡張子の見分けが効く', new RegExp(assets.extPattern(), 'i').test('/a/b.pdf'));
  check('拡張子が無ければ当たらない', !new RegExp(assets.extPattern(), 'i').test('/a/b'));
  check('配信の目次も落とせる', new RegExp(assets.extPattern(), 'i').test('/x/index.m3u8'));
})();

(() => {
  group('並べ方と行き先');
  const got = assets.clean([
    { url: 'https://example.com/a.mp4', how: 'media' },
    { url: 'https://example.com/b.jpg', how: 'image' },
    { url: 'https://example.com/c.pdf', how: 'link' },
    { url: 'https://example.com/d.zip', how: 'link' },
    { url: 'https://example.com/e.mp3', how: 'media' },
    { url: 'https://example.com/f.gif', how: 'image' },
    { url: 'https://example.com/g', how: 'link' }
  ]);
  const kindOf = (name) => (got.find((one) => one.url.endsWith(name)) || {}).kind;
  check('動画と分かる', kindOf('a.mp4') === 'video');
  check('画像と分かる', kindOf('b.jpg') === 'image');
  check('資料と分かる', kindOf('c.pdf') === 'doc');
  check('書庫と分かる', kindOf('d.zip') === 'archive');
  check('音声と分かる', kindOf('e.mp3') === 'audio');
  check('GIF と分かる', kindOf('f.gif') === 'gif');
  check('分からなければその他', kindOf('/g') === 'other');

  const where = (name) => (got.find((one) => one.url.endsWith(name)) || {}).where;
  check('動画はキューへ', where('a.mp4') === 'queue');
  check('音声もキューへ', where('e.mp3') === 'queue');
  check('画像はそのまま保存', where('b.jpg') === 'file');
  check('資料もそのまま保存', where('c.pdf') === 'file');
  check('GIF もそのまま保存', where('f.gif') === 'file');

  check('名前は住所の末尾から', assets.nameOf('https://example.com/a/b/猫.jpg') === '猫.jpg');
  check('末尾が無ければ相手の名前', assets.nameOf('https://example.com/') === 'example.com');
  check('壊れた値でも落ちない', assets.nameOf(null) === '');
})();

(() => {
  group('混ぜ方');
  const videos = [
    // 拡張子では分からない。動画探しが見つけたものは、解析を通す
    { url: 'https://example.com/watch/abc', title: 'ある動画', how: 'card' }
  ];
  const got = assets.merge(videos, [
    { url: 'https://example.com/t.jpg', how: 'image' },
    { url: 'https://example.com/watch/abc', how: 'link' }
  ]);
  check('動画探しの分が先に並ぶ', got[0].url.endsWith('/watch/abc'), got);
  check('拡張子で分からなくてもキューへ', got[0].where === 'queue', got[0]);
  check('名前を残す', got[0].title === 'ある動画', got[0]);
  check('「その他」ではなく動画として並べる', got[0].kind === 'video', got[0]);
  check('同じ住所は一度だけ', got.length === 2, got);
  check('壊れた値でも落ちない', assets.merge(null, null).length === 0);
  check(
    '落とせない行き先は入れない',
    assets.clean([{ url: 'blob:https://x/1' }, { url: 'data:image/png;base64,AA' }]).length === 0
  );
  check(
    '上限を超えない',
    assets.clean(Array.from({ length: 900 }, (_, i) => ({ url: `https://example.com/${i}.jpg` })))
      .length === assets.MAX_ITEMS
  );
})();

(() => {
  group('絞り込みと言い方');
  const list = assets.clean([
    { url: 'https://example.com/a.mp4' },
    { url: 'https://example.com/b.jpg' },
    { url: 'https://example.com/c.jpg' }
  ]);
  const counts = assets.countsOf(list);
  check('種類ごとに数える', counts.image === 2 && counts.video === 1, counts);
  check('選んだ種類だけ出す', assets.onlyKinds(list, ['image']).length === 2);
  check('何も選んでいなければ全部出す', assets.onlyKinds(list, []).length === 3);
  check('何も無ければそう言う', assets.summaryOf([], []).includes('見付かりませんでした'));
  check('選ぶ前は件数を出す', assets.summaryOf(list, []).includes('3 件'));
  check('行き先の内訳を出す', assets.summaryOf(list, list).includes('動画・音声 1 件はキューへ'));
  check('ファイルの分も出す', assets.summaryOf(list, list).includes('ファイル 2 件は保存先へ'));
})();

done('page-assets');
