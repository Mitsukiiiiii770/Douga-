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

  group('壊れた入力');
  check('null でも落ちない', preview.cardFor(null).title === '新しいタブ');
  check('設定が無くても落ちない', preview.cardFor({ waiting: 'https://a/' }).load === false);
})();

done('tab-preview');
