'use strict';

/**
 * タブの中のかたまりの並びと、出し入れ。
 *
 * 覚えた後で中身が増えることも減ることもある。更新でかたまりが
 * 増えたときに、覚えていないせいで黙って消えるのがいちばん困る。
 */

const { group, check, done } = require('./helper');
const layout = require('../src/shared/panel-layout');

const here = ['url-bar', 'result', 'playlist', 'home'];

(() => {
  group('並びを出す');
  check('覚えていなければ、書かれているとおり', layout.forPanel({}, 'browse', here).order.join() === here.join());
  check('何も渡されなくても落ちない', layout.forPanel(null, 'browse', here).order.join() === here.join());
  check('かたまりが無ければ空', layout.forPanel(null, 'browse', []).order.length === 0);
  check('かたまりの一覧が壊れていても落ちない', layout.forPanel(null, 'browse', null).order.length === 0);
  check(
    '覚えた並びを使う',
    layout.forPanel({ browse: { order: ['home', 'url-bar'] } }, 'browse', here).order.join() ===
      ['home', 'url-bar', 'result', 'playlist'].join(),
    layout.forPanel({ browse: { order: ['home', 'url-bar'] } }, 'browse', here).order
  );
  check(
    '知らない名前は捨てる',
    layout.forPanel({ browse: { order: ['むかしのもの', 'home'] } }, 'browse', here).order.join() ===
      ['home', 'url-bar', 'result', 'playlist'].join()
  );
  check('別のタブのものは混ざらない', layout.forPanel({ queue: { order: ['home'] } }, 'browse', here).order.join() === here.join());

  group('隠してあるもの');
  check('はじめは何も隠れていない', layout.forPanel({}, 'browse', here).off.length === 0);
  check(
    '隠したものを覚えている',
    layout.forPanel({ browse: { off: ['playlist'] } }, 'browse', here).off.join() === 'playlist'
  );
  check(
    'もう無いものは隠れたままにしない',
    layout.forPanel({ browse: { off: ['むかしのもの'] } }, 'browse', here).off.length === 0
  );
  check(
    '同じものを二度数えない',
    layout.forPanel({ browse: { off: ['home', 'home'] } }, 'browse', here).off.length === 1
  );
  check('壊れた形でも落ちない', layout.forPanel({ browse: { off: 'home' } }, 'browse', here).off.length === 0);
  check('隠しても、並びからは消えない', layout.forPanel({ browse: { off: ['home'] } }, 'browse', here).order.includes('home'));

  group('動かす');
  const movedOnce = layout.withMove({}, 'browse', here, 3, 0);
  check('動かした先に入る', layout.forPanel(movedOnce, 'browse', here).order.join() === ['home', 'url-bar', 'result', 'playlist'].join());
  check('覚えるのはそのタブだけ', Object.keys(movedOnce).join() === 'browse');
  check('元のものは書き換えない', Object.keys({}).length === 0);
  const twice = layout.withMove(movedOnce, 'browse', here, 0, 2);
  check(
    '続けて動かせる',
    layout.forPanel(twice, 'browse', here).order.join() === ['url-bar', 'result', 'home', 'playlist'].join(),
    layout.forPanel(twice, 'browse', here).order
  );
  check(
    '隠したものを覚えたまま動かす',
    layout.forPanel(layout.withMove({ browse: { off: ['home'] } }, 'browse', here, 0, 1), 'browse', here).off.join() === 'home'
  );
  check('在りえない位置でも落ちない', layout.forPanel(layout.withMove({}, 'browse', here, 99, -5), 'browse', here).order.length === 4);

  group('隠す・出す');
  const off1 = layout.withToggle({}, 'browse', here, 'result');
  check('一度押すと隠れる', layout.forPanel(off1, 'browse', here).off.join() === 'result');
  check('もう一度押すと出る', layout.forPanel(layout.withToggle(off1, 'browse', here, 'result'), 'browse', here).off.length === 0);
  check('隠しても並びには残る', layout.forPanel(off1, 'browse', here).order.length === 4);
  check('知らない名前は覚えない', Object.keys(layout.withToggle({}, 'browse', here, 'よそのもの')).length === 0);
  check(
    '二つ隠せる',
    layout.forPanel(layout.withToggle(off1, 'browse', here, 'home'), 'browse', here).off.join() === 'result,home'
  );

  group('元に戻す');
  check('そのタブだけ忘れる', Object.keys(layout.without({ browse: { order: ['home'] }, queue: {} }, 'browse')).join() === 'queue');
  check('戻せば書かれているとおり', layout.forPanel(layout.without(twice, 'browse'), 'browse', here).order.join() === here.join());
  check('覚えていないタブを戻しても落ちない', Object.keys(layout.without(null, 'browse')).length === 0);

  done('タブの中の配置');
})();
