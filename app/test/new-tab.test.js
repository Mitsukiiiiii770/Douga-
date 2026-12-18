'use strict';

/**
 * 新しいタブを開いたとき、そちらへ移るかどうか。
 *
 * 読んでいる途中で勝手に画面が変わるのは、いちばん邪魔な部類の動き。
 * 既定では裏で開く。中ボタンや Ctrl を押しながらの「裏で開く」は、
 * 設定に関わらず必ず裏にする。
 */

const { group, check, done } = require('./helper');
const tab = require('../src/shared/new-tab');

(() => {
  group('既定は裏で開く');
  check('ふつうのリンクでも移らない', tab.shouldFocus('foreground-tab', false) === false);
  check('押し方が分からなくても移らない', tab.shouldFocus('', false) === false);
  check('押し方が無くても移らない', tab.shouldFocus(undefined, false) === false);

  group('すぐ表示する設定');
  check('ふつうのリンクなら移る', tab.shouldFocus('foreground-tab', true) === true);
  check('別窓の指定でも移る', tab.shouldFocus('new-window', true) === true);
  check(
    '「裏で開く」は設定より優先する',
    tab.shouldFocus('background-tab', true) === false,
    '利用者が裏でと言って押したものを表に出すと、指示を無視したことになる'
  );

  group('押し方');
  check('Ctrl＋クリックは新しいタブ', tab.fromClick({ ctrlKey: true }) === true);
  check('Mac の ⌘ も同じ', tab.fromClick({ metaKey: true }) === true);
  check('中ボタンも同じ', tab.fromClick({ button: 1 }) === true);
  check('ふつうのクリックは今のタブ', tab.fromClick({ button: 0 }) === false);
  check('右ボタンは新しいタブにしない', tab.fromClick({ button: 2 }) === false);
  check('Shift だけでは変えない', tab.fromClick({ shiftKey: true }) === false, '別窓の意味で使う人もいる');
  check('null でも落ちない', tab.fromClick(null) === false);

  group('画面へ渡す形');
  check('URL と押し方を取り出す', (() => {
    const got = tab.normalize({ url: 'https://a.example/', disposition: 'background-tab' });
    return got.url === 'https://a.example/' && got.disposition === 'background-tab';
  })());
  check('URL だけの古い呼び方も受ける', tab.normalize('https://a.example/').url === 'https://a.example/');
  check('URL が無ければ何もしない', tab.normalize({ disposition: 'x' }) === null);
  check('空なら何もしない', tab.normalize('') === null);
  check('null でも落ちない', tab.normalize(null) === null);
  check('数が来ても落ちない', tab.normalize(42) === null);
  check(
    '押し方が無ければ空にする',
    tab.normalize({ url: 'https://a/' }).disposition === '',
    'undefined を後ろへ流さない'
  );
})();

done('new-tab');
