'use strict';

/**
 * タブに標準を合わせたときに出す小窓。
 *
 * 裏のタブは題が出ていても、何のページか思い出せないことがある。
 * まだ読み込んでいないタブは絵を持っていないので、そのことが分かる形で出す。
 */

const { group, check, done } = require('./helper');
const preview = require('../src/shared/tab-preview');

(() => {
  group('読み込み済みのタブ');
  const open = preview.cardFor({
    title: 'オーイシマサヨシと加藤純一',
    url: 'https://www.youtube.com/watch?v=abc',
    shot: 'data:image/png;base64,xx'
  });
  check('題をそのまま出す', open.title === 'オーイシマサヨシと加藤純一');
  check('行き先を読める形にする', open.place === 'youtube.com/watch?v=abc', open.place);
  check('絵を出す', open.shot.startsWith('data:'));
  check('ことわりは出さない', open.note === '');
  check('読み込ませない', open.load === false);

  group('まだ読み込んでいないタブ');
  const waiting = { waiting: 'https://www.youtube.com/watch?v=abc', title: 'youtube.com' };
  const held = preview.cardFor(waiting, {});
  check('絵は出さない', held.shot === '', '開いていないので絵が無い');
  check('まだ開いていないと伝える', held.note.includes('まだ開いていません'));
  check('読み込ませない', held.load === false);

  const loading = preview.cardFor(waiting, { loadWhileLooking: true });
  check('設定が入っていれば読み込む', loading.load === true);
  check('そのときはことわりを出さない', loading.note === '');

  group('題が無いとき');
  const bare = preview.cardFor({ url: 'https://example.com/a/b' });
  check('行き先で代える', bare.title === 'example.com/a/b', bare.title);
  check('空のタブでも何か出す', preview.cardFor({}).title === '新しいタブ');
  check('空白だけの題は使わない', preview.cardFor({ title: '   ', url: 'https://a.example/' }).title === 'a.example');

  group('長い行き先');
  const long = preview.place(`https://example.com/${'あ'.repeat(200)}`);
  check('切り詰める', long.length <= preview.MAX_URL, long.length);
  check('切ったことが分かる', long.endsWith('…'));
  check('www は落とす', preview.place('https://www.example.com/x') === 'example.com/x');
  check('読めない行き先でも落ちない', preview.place('これは URL ではない') === 'これは URL ではない');

  group('ページ自身に中身を聞いたとき');
  const told = preview.cardFor({
    title: '動画の題',
    url: 'https://www.youtube.com/watch?v=abc',
    ready: true,
    summary: { image: 'https://i.ytimg.com/vi/abc/hq.jpg', text: '  これは  説明です  ' }
  });
  check('ページの絵を出す', told.shot === 'https://i.ytimg.com/vi/abc/hq.jpg', told.shot);
  check('説明を出す', told.text === 'これは 説明です', told.text);
  check('もう聞きにいかない', told.ask === false);

  // ページそのものを映すなら絵は要らないので、聞きに行くのは映さないときだけ
  const still = { live: false };
  const blank = preview.cardFor({ title: 'あ', url: 'https://a.example/', ready: true }, still);
  check('控えが無ければ聞きにいく', blank.ask === true);
  check('聞く前は説明を出さない', blank.text === '');
  const shot = preview.cardFor(
    { url: 'https://a.example/', ready: true, shot: 'data:image/png;base64,x' },
    still
  );
  check('控えの絵があれば聞かない', shot.ask === false);
  check('準備前のタブには聞かない', preview.cardFor({ url: 'https://a.example/' }, still).ask === false);
  check(
    'まだ開いていないタブには聞かない',
    preview.cardFor({ waiting: 'https://a.example/', ready: true }, still).ask === false
  );

  group('ページそのものを映すとき');
  const open2 = preview.cardFor({ url: 'https://a.example/', ready: true }, {});
  check('読み込み済みなら映す', open2.live === true);
  check('映すなら中身は聞かない', open2.ask === false, '絵が要らないので、聞く必要もない');
  check(
    'まだ開いていないタブは映せない',
    preview.cardFor({ waiting: 'https://a.example/', ready: true }, {}).live === false
  );
  check('準備前のタブも映せない', preview.cardFor({ url: 'https://a.example/' }, {}).live === false);
  check('切ってあれば映さない', preview.cardFor({ url: 'https://a.example/', ready: true }, still).live === false);
  check(
    '控えの絵の方を先に出す',
    preview.cardFor({
      url: 'https://a.example/',
      ready: true,
      shot: 'data:image/png;base64,x',
      summary: { image: 'https://i.example/y.jpg' }
    }).shot === 'data:image/png;base64,x'
  );

  group('壊れた入力');
  check('null でも落ちない', preview.cardFor(null).title === '新しいタブ');
  check('設定が無くても落ちない', preview.cardFor({ waiting: 'https://a/' }).load === false);
})();

done('tab-preview');
