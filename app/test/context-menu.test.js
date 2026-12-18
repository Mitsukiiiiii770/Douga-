'use strict';

/**
 * 右クリックの品書き。
 *
 * 押していない場面で余計な項目が出ていないか、必要な場面で抜けていないかを
 * 見る。画面を開かずに確かめられるよう、何を出すかだけを切り出してある。
 */

const { group, check, done } = require('./helper');
const menu = require('../src/shared/context-menu');

const labels = (params, state) =>
  menu.build(params, state).map((item) => (item.type === 'separator' ? '―' : item.label));
const has = (params, state, text) => labels(params, state).some((l) => l && l.includes(text));

(() => {
  group('入力欄');
  const editable = { isEditable: true, editFlags: { canCut: true, canCopy: true, canPaste: true } };
  check('貼り付けが出る', has(editable, {}, '貼り付け'), 'これが無いとパスワードを手で打つことになる');
  check('切り取りとコピーも出る', has(editable, {}, '切り取り') && has(editable, {}, 'コピー'));
  check('すべて選択が出る', has(editable, {}, 'すべて選択'));
  check(
    '選べないものは押せなくする',
    menu.build({ isEditable: true, editFlags: { canPaste: false } }, {})
      .find((i) => i.label === '貼り付け').enabled === false
  );
  check('入力欄ではリンクの項目を出さない', !has(editable, {}, 'リンク'));

  group('文字を選んでいるとき');
  const picked = { selectionText: 'ふわふわ' };
  check('コピーが出る', has(picked, {}, 'コピー'));
  check('その言葉で検索できる', has(picked, {}, '「ふわふわ」を検索'));
  check(
    '長い文は切り詰める',
    menu.build({ selectionText: 'あ'.repeat(80) }, {}).some(
      (i) => i.label && i.label.length < 30 && i.label.includes('…')
    ),
    '品書きが横に伸びて画面から出る'
  );
  check('改行や空白を畳む', menu.shorten(' あ\n\nい  ') === 'あ い');

  group('リンクの上');
  const link = { linkURL: 'https://a.example/x' };
  check('新しいタブで開け">', has(link, {}, '新しいタブ'));
  check('URL をコピーできる', has(link, {}, 'リンクの URL'));
  check('値を持っている', menu.build(link, {}).find((i) => i.id === 'open-tab').value === link.linkURL);

  group('画像の上');
  const image = { mediaType: 'image', srcURL: 'https://a.example/p.png' };
  check('保存できる', has(image, {}, '画像を保存'));
  check('URL をコピーできる', has(image, {}, '画像の URL'));
  check('画像でなければ出さない', !has({ mediaType: 'none' }, {}, '画像を保存'));

  group('ブラウザの中');
  const page = { pageURL: 'https://a.example/' };
  check('取り込みが出る', has(page, { inBrowser: true }, 'この動画を取り込む'));
  check('ブックマークが出る', has(page, { inBrowser: true }, 'ブックマーク'));
  check(
    '浮かせるが出る',
    has(page, { inBrowser: true }, '浮かせて見る'),
    'サイトが右クリックを横取りしていても、ここからなら浮かせられる'
  );
  check('ブラウザの外では出さない', !has(page, {}, '浮かせて見る'));
  check('戻る・進む・再読み込みが出る',
    has(page, { inBrowser: true }, '戻る') &&
    has(page, { inBrowser: true }, '進む') &&
    has(page, { inBrowser: true }, '再読み込み'));
  check(
    '行けない方向は押せなくする',
    menu.build(page, { inBrowser: true, canGoBack: false }).find((i) => i.id === 'back').enabled === false
  );
  check(
    '行ける方向は押せる',
    menu.build(page, { inBrowser: true, canGoBack: true }).find((i) => i.id === 'back').enabled === true
  );

  group('本体の画面');
  check('取り込みは出さない', !has({}, {}, 'この動画を取り込む'), 'ブラウザの中だけの話');
  check('戻るも出さない', !has({}, {}, '戻る'));
  check('検証はどこでも出す', has({}, {}, '検証'), 'うまく取れないときの手掛かり');

  group('区切り');
  const lines = labels({ linkURL: 'https://a/', pageURL: 'https://a/' }, { inBrowser: true });
  check('先頭が区切りではない', lines[0] !== '―');
  check('末尾が区切りではない', lines[lines.length - 1] !== '―');
  check('区切りが続かない', !lines.some((l, n) => l === '―' && lines[n + 1] === '―'));

  group('何も無い場面');
  check('空でも落ちない', menu.build().length > 0);
  check('null でも落ちない', menu.build(null, null).length > 0);
})();

done('context-menu');
