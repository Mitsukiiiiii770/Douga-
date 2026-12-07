'use strict';

/**
 * ダウンロードタブに置く札の並びを検証する。
 *
 * 並びは設定ファイルに残り、手で書き換えられる。古い版が知らない種類を
 * 残していることもある。読めないものを抱えたまま画面を組むと、
 * 開いた瞬間に何も出ない形で壊れる。読めないものは黙って落とす。
 */

const { group, check, done } = require('./helper');
const w = require('../src/shared/widgets');

const types = (layout) => layout.map((c) => c.type).join(',');

(() => {
  group('種類');
  check('種類がある', w.TYPES.length > 0);
  check('印が重複していない', new Set(w.TYPES.map((t) => t.id)).size === w.TYPES.length);
  check(
    '全てに名前と説明がある',
    w.TYPES.every((t) => t.name && t.about),
    w.TYPES.filter((t) => !t.name || !t.about).map((t) => t.id)
  );
  check('知っている種類を見分ける', w.isKnown('recent') && !w.isKnown('nope'));
  check('説明を引ける', w.infoFor('note').name === 'メモ' && w.infoFor('nope') === null);

  group('並びの読み取り');
  check('何も無ければ既定', types(w.normalizeLayout(null)) === types(w.defaultLayout()));
  check('既定の種類は全て実在する', w.defaultLayout().every((c) => w.isKnown(c.type)));
  check(
    '知らない種類は落とす',
    types(w.normalizeLayout([{ type: 'nope' }, { type: 'note' }])) === 'note'
  );
  check('同じ種類は 1 枚だけ', w.normalizeLayout([{ type: 'note' }, { type: 'note' }]).length === 1);
  check(
    '空の配列は空のまま',
    w.normalizeLayout([]).length === 0,
    '全部外したのを「まだ決めていない」と取り違えない'
  );
  check('知らない幅は横いっぱいに倒す', w.normalizeLayout([{ type: 'note', width: 'ななめ' }])[0].width === 'full');
  check(
    '置ける枚数に上限がある',
    w.normalizeLayout(w.TYPES.concat(w.TYPES).map((t) => ({ type: t.id }))).length <= w.MAX_CARDS
  );

  group('出す・引っ込める');
  let layout = w.normalizeLayout([]);
  layout = w.toggleCard(layout, 'note');
  check('足せる', types(layout) === 'note');
  layout = w.toggleCard(layout, 'note');
  check('もう一度押すと外れる', layout.length === 0);
  check('知らない種類は足さない', w.toggleCard([], 'nope').length === 0);
  check('幅を指定して足せる', w.toggleCard([], 'note', 'half')[0].width === 'half');

  group('並べ替え');
  const four = w.defaultLayout();
  check('先頭へ動かせる', types(w.moveCard(four, 'sites', 0)).startsWith('sites,'));
  check('末尾へ動かせる', types(w.moveCard(four, 'running', 3)).endsWith(',running'));
  check('同じ位置なら変わらない', types(w.moveCard(four, 'running', 0)) === types(four));
  check('範囲外は端で止める', types(w.moveCard(four, 'running', 99)).endsWith(',running'));
  check('無い種類は動かさない', types(w.moveCard(four, 'note', 0)) === types(four));
  check('元の並びを書き換えない', types(four) === types(w.defaultLayout()));

  group('幅');
  check('変えられる', w.setWidth(four, 'running', 'half')[0].width === 'half');
  check('知らない幅は無視する', w.setWidth(four, 'running', 'ななめ')[0].width === 'full');

  group('まだ置いていない種類');
  check(
    '置いた分は出てこない',
    w.available(four).every((t) => !four.some((c) => c.type === t.id))
  );
  check('何も置いていなければ全部', w.available([]).length === w.TYPES.length);
  check('全部置けば空', w.available(w.TYPES.map((t) => ({ type: t.id }))).length === 0);
})();

(() => {
  group('後から切り離せる形になっているか');
  /*
   * うまくいかなかったときに、この機能だけ外せるようにしてある。
   * 印が片方だけ消えると、どこまでが対象か分からなくなる。
   */
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..');
  const marked = [
    ['src/main/index.js', 2],
    ['src/preload/index.js', 1],
    ['src/renderer/app.js', 1],
    ['src/renderer/style.css', 1],
    ['src/renderer/index.html', 2]
  ];
  for (const [file, count] of marked) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    const open = (text.match(/札 ここから/g) || []).length;
    const close = (text.match(/札 ここまで/g) || []).length;
    check(`${file} に印がある`, open === count, open);
    check(`${file} の印が対になっている`, open === close, [open, close]);
  }
  const doc = path.join(root, '..', 'docs', 'remove-home-cards.ja.md');
  check('外し方の手順が置いてある', fs.existsSync(doc));
})();

done('widgets');
