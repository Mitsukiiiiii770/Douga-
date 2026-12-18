'use strict';

/**
 * 再生の途中に挟まる広告の飛ばし方を検証する。
 *
 * ここを誤ると、広告ではなく本編を終わりまで送ってしまう。
 * 見ている側からは動画が壊れたようにしか見えないので、
 * 「飛ばせること」より「本編に触らないこと」を先に確かめる。
 */

const vm = require('vm');
const { group, check, done } = require('./helper');
const adSkip = require('../src/shared/ad-skip');

const decide = (state) => adSkip.decide(state);

(() => {
  group('広告でなければ何もしない');
  check('印が無ければ触らない', decide({ adShowing: false, duration: 30, currentTime: 0 }) === 'none');
  check(
    '印が無ければボタンがあっても押さない',
    decide({ adShowing: false, hasSkipButton: true }) === 'none'
  );
  check('空でも落ちない', decide({}) === 'none');
  check('null でも落ちない', decide(null) === 'none');

  group('飛ばし方');
  check(
    'ボタンがあれば押す',
    decide({ adShowing: true, hasSkipButton: true, duration: 30, currentTime: 2 }) === 'skip',
    'ボタンがいちばん確実'
  );
  check(
    'ボタンが無ければ終わりまで送る',
    decide({ adShowing: true, hasSkipButton: false, duration: 15, currentTime: 2 }) === 'seek'
  );
  check(
    '既に終わり際なら送らない',
    decide({ adShowing: true, duration: 15, currentTime: 14.9 }) === 'none',
    '毎回送り直すと再生が止まる'
  );

  group('本編に触らない');
  check(
    '長すぎるものは送らない',
    decide({ adShowing: true, duration: adSkip.MAX_AD_SECONDS + 1, currentTime: 0 }) === 'none',
    '印の読み違いで本編を終わりまで送らないため'
  );
  check(
    '上限ちょうどまでは送る',
    decide({ adShowing: true, duration: adSkip.MAX_AD_SECONDS, currentTime: 0 }) === 'seek'
  );
  check('長さが分からなければ送らない', decide({ adShowing: true, duration: 0 }) === 'none');
  check(
    '長さが数でなければ送らない',
    decide({ adShowing: true, duration: Number.NaN }) === 'none'
  );
  check(
    '生放送（長さが無限）は送らない',
    decide({ adShowing: true, duration: Number.POSITIVE_INFINITY }) === 'none'
  );
  check(
    '長すぎてもボタンがあれば押してよい',
    decide({ adShowing: true, hasSkipButton: true, duration: 9999 }) === 'skip',
    'ボタンは広告にしか出ない'
  );
})();

(() => {
  group('ページへ入れる形');
  const src = adSkip.pageScript();
  check('構文として通る', (() => {
    try {
      new vm.Script(src);
      return true;
    } catch {
      return false;
    }
  })());
  check(
    '判断の中身を書き写していない',
    src.includes('hasSkipButton') && src.includes('MAX_AD_SECONDS'),
    '書き写すと直したとき片方だけ古いまま残る'
  );
  check('二重に入れない', src.includes('__dougaAdSkip'));
  check('入れ子のフレームでは動かさない', src.includes('window.top !== window.self'));
  check(
    '印が全て入っている',
    adSkip.PLAYING_MARKERS.every((sel) => src.includes(sel)),
    adSkip.PLAYING_MARKERS
  );
  check('消す覆いが全て入っている', adSkip.OVERLAYS.every((sel) => src.includes(sel)));
  check(
    '本編の配信元を止めていない',
    !src.includes('googlevideo'),
    '広告と本編が同じ配信元から来るため、止めると本編も止まる'
  );
})();

(() => {
  group('作り物のページで、実際に動かす');
  /*
   * 文の中に言葉が入っているかだけでは、動くかどうかは分からない。
   * とくに「広告の間だけ音を消す」は、戻し忘れると本編の音まで消える。
   * 本当に走らせて確かめる。
   */
  const fakePage = ({ marked, button, video }) => {
    const timers = [];
    const made = {
      pressed: 0,
      disabled: false,
      offsetParent: {},
      title: '',
      textContent: button && button.text ? button.text : '',
      click() { this.pressed += 1; },
      getBoundingClientRect: () => ({ width: 80, height: 30 }),
      getAttribute: () => (button && button.label) || null
    };
    const vid = { muted: false, duration: 20, currentTime: 3, ...(video || {}) };
    const player = {
      marked: marked !== false,
      querySelector: (sel) => (sel === 'video' ? vid : null),
      querySelectorAll: () => (button && button.byWord ? [made] : [])
    };
    const doc = {
      querySelector: (sel) => {
        if (adSkip.PLAYING_MARKERS.includes(sel)) return player.marked ? player : null;
        if (adSkip.SKIP_BUTTONS.includes(sel)) return button && !button.byWord ? made : null;
        return null;
      },
      querySelectorAll: () => []
    };
    const win = {};
    win.top = win;
    win.self = win;
    const timer = (fn) => { timers.push(fn); return timers.length; };
    new Function('window', 'document', 'setInterval', adSkip.pageScript())(win, doc, timer);
    return { timers, vid, made, player, tick: () => timers[0]() };
  };

  const seeking = fakePage({ button: null });
  seeking.tick();
  check('ボタンが無ければ、終わりまで送る', seeking.vid.currentTime === 20, seeking.vid.currentTime);
  check('送っている間は音を消す', seeking.vid.muted === true);
  // 広告が終わり、印が消えた
  seeking.player.marked = false;
  seeking.tick();
  check(
    '広告が終わったら、音を元に戻す',
    seeking.vid.muted === false,
    '消したままだと、本編の音まで出なくなる'
  );

  const wasMuted = fakePage({ button: null, video: { muted: true } });
  wasMuted.tick();
  wasMuted.player.marked = false;
  wasMuted.tick();
  check('元から消してあったなら、消したままにする', wasMuted.vid.muted === true);

  const pressing = fakePage({ button: {} });
  pressing.tick();
  check('ボタンが在れば押す', pressing.made.pressed === 1, pressing.made.pressed);
  check('押せたなら、送らない', pressing.vid.currentTime === 3, pressing.vid.currentTime);
  check('押せたなら、音も消さない', pressing.vid.muted === false);

  const worded = fakePage({ button: { byWord: true, label: '広告をスキップ' } });
  worded.tick();
  check('印が無くても、言葉で見付けて押す', worded.made.pressed === 1, worded.made.pressed);

  const notAd = fakePage({ marked: false, button: {} });
  notAd.tick();
  check('広告の印が無ければ、何も押さない', notAd.made.pressed === 0);
  check('広告の印が無ければ、送りもしない', notAd.vid.currentTime === 3);

  const longOne = fakePage({ button: null, video: { duration: 900, currentTime: 5 } });
  longOne.tick();
  check(
    '長すぎるものは広告とみなさない',
    longOne.vid.currentTime === 5,
    '印の読み違いで本編を終わりまで送ると、壊れたようにしか見えない'
  );
  check('そのときは音も消さない', longOne.vid.muted === false);
})();

done('ad-skip');
