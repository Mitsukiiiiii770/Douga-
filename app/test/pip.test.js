'use strict';

/**
 * 動画を小さく浮かせる（ピクチャインピクチャ）。
 *
 * 窓そのものは Chromium が作る。こちらが決めるのは「どの動画を渡すか」だけ。
 * サイトごとの決め事は持たず、ページの中の video を見て選ぶ。
 */

const { group, check, done } = require('./helper');
const pip = require('../src/shared/pip');

/** 動画が何本かあるページの代わり。必要な形だけ答える */
function fakeDocument(videos, inPip = null) {
  const doc = {
    pictureInPictureElement: inPip,
    exitPictureInPicture() {
      doc.pictureInPictureElement = null;
      return Promise.resolve();
    },
    querySelectorAll(selector) {
      return selector === 'video' ? videos : [];
    }
  };
  return doc;
}

/** 1 本の動画。押されたら自分を控える */
function fakeVideo(options = {}) {
  const video = {
    paused: options.paused !== false,
    readyState: options.readyState === undefined ? 4 : options.readyState,
    disablePictureInPicture: options.disablePictureInPicture === true,
    clientWidth: options.width || 0,
    clientHeight: options.height || 0,
    name: options.name || '',
    asked: false,
    requestPictureInPicture() {
      video.asked = true;
      if (options.refuse) return Promise.reject(new Error('だめ'));
      return Promise.resolve({});
    }
  };
  return video;
}

const run = (doc) => new Function('document', `return ${pip.SCRIPT};`)(doc);

(async () => {
  group('どの動画を選ぶか');

  const small = fakeVideo({ name: '小', width: 100, height: 100 });
  const big = fakeVideo({ name: '大', width: 800, height: 450 });
  check('大きいほうを選ぶ', (await run(fakeDocument([small, big]))) === 'ok' && big.asked && !small.asked);

  const stopped = fakeVideo({ name: '止', width: 900, height: 600 });
  const playing = fakeVideo({ name: '動', width: 200, height: 120, paused: false });
  check(
    '動いているほうが先',
    (await run(fakeDocument([stopped, playing]))) === 'ok' && playing.asked && !stopped.asked,
    '大きくても、止まっているものは見たい動画ではないことが多い'
  );

  const blocked = fakeVideo({ name: '断', width: 900, height: 600, disablePictureInPicture: true });
  const ok = fakeVideo({ name: '可', width: 100, height: 100 });
  check('断られると分かっているものは外す', (await run(fakeDocument([blocked, ok]))) === 'ok' && ok.asked);

  const empty = fakeVideo({ name: '空', width: 900, height: 600, readyState: 0 });
  const loaded = fakeVideo({ name: '有', width: 100, height: 100 });
  check('まだ中身の無いものは外す', (await run(fakeDocument([empty, loaded]))) === 'ok' && loaded.asked);

  group('浮かせられないとき');
  check('動画が無ければ、何もしない', (await run(fakeDocument([]))) === 'none');
  check(
    '全部が対象外でも、何もしない',
    (await run(fakeDocument([fakeVideo({ disablePictureInPicture: true })]))) === 'none'
  );
  const refused = fakeVideo({ width: 800, height: 450, refuse: true });
  check('断られたら、そう返す', (await run(fakeDocument([refused]))).startsWith('ng:'));

  group('もう浮いているとき');
  const floating = fakeVideo({ width: 800, height: 450, paused: false });
  const doc = fakeDocument([floating], floating);
  check('同じ操作で戻す', (await run(doc)) === 'closed');
  check('戻したら、浮いていない', doc.pictureInPictureElement === null);
  check('戻すときは、浮かせ直さない', floating.asked === false);

  group('送り・戻しの秒数');
  check('既定は 10 秒', pip.skipFrom({}) === 10);
  check('何も渡されなくても落ちない', pip.skipFrom(null) === 10);
  check('選んだ秒数を使う', pip.skipFrom({ pipSkipSeconds: 30 }) === 30);
  check('文字で来ても数にする', pip.skipFrom({ pipSkipSeconds: '15' }) === 15);
  check('0 以下は 1 秒まで', pip.skipFrom({ pipSkipSeconds: 0 }) === 1);
  check('長すぎる指定は 300 秒まで', pip.skipFrom({ pipSkipSeconds: 99999 }) === 300);
  check('数でなければ既定', pip.skipFrom({ pipSkipSeconds: 'あ' }) === 10);
  check('小数は丸める', pip.skipFrom({ pipSkipSeconds: 7.6 }) === 8);

  group('浮かせた窓に出すボタン');
  const control = pip.controlScript(20);
  check('選んだ秒数が入る', control.includes('20'), '窓から秒数を言われなければ、この秒数で動く');
  check('送りと戻しを付ける', control.includes('seekbackward') && control.includes('seekforward'));
  check('おかしな秒数でも文は作れる', pip.controlScript('あ').includes('10'));

  group('浮かせた窓の操作を、実際に動かす');
  /*
   * 文の中に言葉が入っているかだけ見ても、動くかどうかは分からない。
   * 作り物のページで本当に走らせて、手が付いたか・押したら動くかを見る。
   */
  const fakePage = ({ video, controls }) => {
    const handlers = {};
    const timers = [];
    const shownBox = { width: 60, height: 30 };
    const vid = {
      readyState: 2,
      paused: false,
      duration: 300,
      currentTime: 100,
      playbackRate: 1,
      play: () => Promise.resolve(),
      pause: () => { vid.paused = true; },
      ...(video || {})
    };
    const made = (controls || []).map((c) => ({
      pressed: 0,
      disabled: false,
      sel: c.sel,
      label: c.label || '',
      click() { this.pressed += 1; },
      getBoundingClientRect: () => shownBox,
      getAttribute: (name) => (name === 'aria-label' ? c.label || '' : null),
      title: ''
    }));
    const heard = {};
    const doc = {
      pictureInPictureElement: null,
      addEventListener: (name, fn) => { heard[name] = fn; },
      querySelectorAll: (sel) => {
        if (sel === 'video') return [vid];
        return made.filter((el) => el.sel === 'any');
      },
      querySelector: (sel) => made.find((el) => el.sel === sel) || null
    };
    const nav = {
      mediaSession: {
        position: null,
        setActionHandler: (name, fn) => { handlers[name] = fn; },
        setPositionState: (state) => { nav.mediaSession.position = state; }
      }
    };
    const win = {};
    const timer = (fn) => { timers.push(fn); return timers.length; };
    const spoken = [];
    const fakeConsole = { log: (text) => spoken.push(String(text)) };
    const run = (code) =>
      new Function('navigator', 'document', 'window', 'setInterval', 'console', `return ${code}`)(
        nav, doc, win, timer, fakeConsole
      );
    return { handlers, timers, vid, made, doc, nav, win, run, heard, spoken };
  };

  const plain = fakePage({ controls: [] });
  const said = plain.run(pip.controlScript(15));
  check('入れられたと答える', said === 'ついた', said);
  check('送り・戻しが付く', !!plain.handlers.seekforward && !!plain.handlers.seekbackward);
  check('シークバー用の手も付く', typeof plain.handlers.seekto === 'function');
  check('いま何秒目かを窓に伝える', plain.nav.mediaSession.position !== null, plain.nav.mediaSession.position);
  check(
    '伝える中身が揃っている',
    plain.nav.mediaSession.position &&
      plain.nav.mediaSession.position.duration === 300 &&
      plain.nav.mediaSession.position.position === 100,
    plain.nav.mediaSession.position
  );
  plain.handlers.seekforward();
  check('送りで、選んだ秒数だけ進む', plain.vid.currentTime === 115, plain.vid.currentTime);
  plain.handlers.seekbackward({ seekOffset: 5 });
  check('窓から秒数を言われたら、それに従う', plain.vid.currentTime === 110, plain.vid.currentTime);
  plain.handlers.seekto({ seekTime: 42 });
  check('シークバーを掴んだ所へ飛ぶ', plain.vid.currentTime === 42, plain.vid.currentTime);
  plain.handlers.seekbackward({ seekOffset: 999 });
  check('はじめより前へは行かない', plain.vid.currentTime === 0, plain.vid.currentTime);
  plain.handlers.seekforward({ seekOffset: 9999 });
  check('終わりより先へも行かない', plain.vid.currentTime === 300, plain.vid.currentTime);
  check(
    '左右のボタンは、既定では送り・戻しに使う',
    typeof plain.handlers.nexttrack === 'function',
    'Chromium の小窓には送り・戻しのボタンが無いので、この場所を借りる'
  );
  plain.vid.currentTime = 50;
  plain.handlers.nexttrack();
  check('右のボタンで、その秒数だけ進む', plain.vid.currentTime === 65, plain.vid.currentTime);
  plain.handlers.previoustrack();
  check('左のボタンで、その秒数だけ戻る', plain.vid.currentTime === 50, plain.vid.currentTime);
  check('付け直し続ける', plain.timers.length === 1, plain.timers.length);

  // サイトが自分の操作を付け直して、こちらのものを消した場面
  plain.handlers.seekforward = null;
  plain.handlers.seekto = null;
  plain.timers[0]();
  check(
    'サイトに消されても、付け直す',
    typeof plain.handlers.seekforward === 'function' && typeof plain.handlers.seekto === 'function'
  );

  group('小窓を閉じたときの知らせ');
  check('抜けたときの合図を付ける', typeof plain.heard.leavepictureinpicture === 'function');
  plain.heard.leavepictureinpicture();
  check('閉じたことを一行で伝える', plain.spoken.includes(pip.LEFT), plain.spoken);
  check('合図は印で始まる', pip.LEFT.startsWith(pip.MARK) && pip.BACK.startsWith(pip.MARK));
  check('戻ると閉じたは別の言葉', pip.BACK !== pip.LEFT);

  group('左右のボタンを、前後の動画に使うとき');
  const withNext = fakePage({ controls: [{ sel: pip.NEXT_HINTS[0] }] });
  withNext.run(pip.controlScript(10, 'track'));
  check('次の動画が在れば、ボタンを出す', typeof withNext.handlers.nexttrack === 'function');
  withNext.handlers.nexttrack();
  check('押すと、そのページの「次へ」が押される', withNext.made[0].pressed === 1, withNext.made[0].pressed);

  const noNext = fakePage({ controls: [] });
  noNext.run(pip.controlScript(10, 'track'));
  check(
    '次の動画が無ければ、ボタンを出さない',
    noNext.handlers.nexttrack === null || noNext.handlers.nexttrack === undefined,
    '押しても何も起きないボタンは出さない'
  );

  const byWord = fakePage({ controls: [{ sel: 'any', label: '次の動画' }] });
  byWord.run(pip.controlScript(10, 'track'));
  check('印が無くても、説明の言葉から探す', typeof byWord.handlers.nexttrack === 'function');

  group('広告を飛ばすボタン');
  const withAd = fakePage({ controls: [{ sel: pip.AD_SKIP_HINTS[0] }] });
  withAd.run(pip.controlScript(10));
  check('広告を飛ばせるなら、その手を付ける', typeof withAd.handlers.skipad === 'function');
  withAd.handlers.skipad();
  check('押すと、そのページの飛ばすボタンが押される', withAd.made[0].pressed === 1, withAd.made[0].pressed);
  check(
    '広告が無ければ、ボタンを出さない',
    plain.handlers.skipad === null || plain.handlers.skipad === undefined
  );

  group('左右のボタンの使い道');
  check('既定は送り・戻し', pip.buttonsFrom({}) === 'seek');
  check('何も渡されなくても落ちない', pip.buttonsFrom(null) === 'seek');
  check('選んだものを使う', pip.buttonsFrom({ pipButtons: 'track' }) === 'track');
  check('知らない値は既定に戻す', pip.buttonsFrom({ pipButtons: 'なにか' }) === 'seek');
  check('全てに名前がある', pip.BUTTON_MODES.every((m) => m.id && m.name));

  group('浮かせ方');
  check('既定は Chromium の小窓', pip.modeFrom({}) === 'small');
  check('何も渡されなくても落ちない', pip.modeFrom(null) === 'small');
  check('ミニ窓を選べる', pip.modeFrom({ pipMode: 'mini' }) === 'mini');
  check('知らない値は既定に戻す', pip.modeFrom({ pipMode: 'なにか' }) === 'small');
  check('全てに名前がある', pip.MODES.every((m) => m.id && m.name));
  /*
   * アプリ内ブラウザ（webview）の中で documentPictureInPicture.requestWindow()
   * を呼ぶと、そのページを動かしている処理ごと落ちる（Electron 33 で確認）。
   * 生配信に限らずどのページでも落ちるので、この道は使わない。
   * 入れ直してしまわないよう、ここで見張る。
   */
  check('窓を作り替える道は持たない', typeof pip.docScript !== 'function');
  check('そのための言葉も残っていない', !pip.SCRIPT.includes('documentPictureInPicture'));
  check(
    '付け足す操作にも入っていない',
    !pip.controlScript(10, 'seek').includes('documentPictureInPicture')
  );

  const live = fakePage({ video: { duration: Infinity, currentTime: 0 } });
  live.run(pip.controlScript(10));
  check('終わりの無い配信では、シークバーを出さない', live.nav.mediaSession.position === null);
  live.handlers.seekforward();
  check('それでも送りは効く', live.vid.currentTime === 10, live.vid.currentTime);

  group('人に見せる言葉');
  check('うまくいったら何も言わない', pip.noticeFor('ok') === '');
  check('戻したときも何も言わない', pip.noticeFor('closed') === '');
  check('動画が無ければ、そう伝える', pip.noticeFor('none').includes('見当たりません'));
  check('断られたら、次にすることを伝える', pip.noticeFor('ng:なにか').includes('再生してから'));
  check('知らない答えでも落ちない', pip.noticeFor(null) === '');

  done('pip');
})();
