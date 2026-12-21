'use strict';

/**
 * 動画を小さく浮かせる（ピクチャインピクチャ）。
 *
 * 浮かせた窓は他のソフトの上に残るので、別のことをしながら見られる。
 * 作っているのは Chromium 側なので、こちらは「どの動画を渡すか」だけ決める。
 *
 * サイトごとの決め事は持たない。ページの中の video を見て、動いているもの、
 * 同じなら大きいものを選ぶ。見つからなければ何もしないだけ。
 *
 * 呼ぶときは「人が押した」印を付ける必要がある。印が無いと Chromium に
 * 断られる（executeJavaScript の第 2 引数）。
 */

/**
 * ページから画面側へ知らせるときの合図。
 *
 * ページの中から画面へ直に話す道は無いので、console に印の付いた一行を
 * 出し、画面側はそれだけを拾う。ページに窓口を開けるより狭くて済む
 * （できるのは、窓を前に出すことだけ）。
 */
const MARK = '[douga-pip]';
const BACK = MARK + 'back';
const LEFT = MARK + 'left';

/** 送り・戻しの秒数。既定は 10 秒 */
const DEFAULT_SKIP = 10;

/**
 * 「次へ」「前へ」に当たる押し場所の手掛かり。
 *
 * サイトごとの表は作らない方針だが、浮かせた窓のボタンは「押しても
 * 何も起きない」が最も困る。だから、よく使われている印と、押し場所に
 * 付いている説明の言葉の両方で探し、どちらにも当たらなければ
 * ボタンを出さない。見付からなければ何もしないだけ。
 */
const NEXT_HINTS = ['.ytp-next-button', '[data-testid=control-button-skip-forward]'];
const PREV_HINTS = ['.ytp-prev-button', '[data-testid=control-button-skip-back]'];

/** 押し場所に付いている説明の言葉。小文字で比べる */
const NEXT_WORDS = ['次の動画', '次の曲', '次へ', 'next video', 'next track', 'next item', 'skip forward'];
const PREV_WORDS = ['前の動画', '前の曲', '前へ', 'previous video', 'previous track', 'skip back'];

/** 広告を飛ばす押し場所。ad-skip と同じものを見る */
const AD_SKIP_HINTS = require('./ad-skip').SKIP_BUTTONS;

/** 浮かせた窓の左右のボタンを、何に使うか */
/**
 * 浮かせ方。
 *
 * small: Chromium が作る小窓。他のアプリの上に出るが、置けるボタンは
 *        Chromium が決めたものだけ（シークバーは無い）。
 * mini:  Douga 自体を小さくして、常に手前に出す。映しているのはページ
 *        そのものなので、そのサイトのシークバーも設定もそのまま使える。
 */
const MODES = [
  { id: 'small', name: '小窓（他のアプリの上に出る）' },
  { id: 'mini', name: 'ミニ窓（Douga を小さくして手前に）' }
];
const DEFAULT_MODE = 'small';

function modeFrom(settings) {
  const raw = settings ? settings.pipMode : undefined;
  return MODES.some((m) => m.id === raw) ? raw : DEFAULT_MODE;
}

const BUTTON_MODES = [
  { id: 'seek', name: '送り・戻し（n 秒）' },
  { id: 'track', name: '前の動画・次の動画' }
];
const DEFAULT_BUTTONS = 'seek';

function buttonsFrom(settings) {
  const raw = settings ? settings.pipButtons : undefined;
  return BUTTON_MODES.some((m) => m.id === raw) ? raw : DEFAULT_BUTTONS;
}

function skipFrom(settings) {
  // 「言われていない」と「0 と言われた」は別もの。
  // Number(null) は 0 になるので、先に分けておく
  const raw = settings ? settings.pipSkipSeconds : undefined;
  if (raw === undefined || raw === null || raw === '') return DEFAULT_SKIP;
  const value = Number(raw);
  if (!Number.isFinite(value)) return DEFAULT_SKIP;
  return Math.max(1, Math.min(300, Math.round(value)));
}

/**
 * 浮かせた窓に、送り・戻し・前後・シークバーを出す。
 *
 * 窓の操作はすべて Chromium が作るが、何を出すかはページが決める
 * （Media Session）。ページが用意していないものは、ボタンも出ない。
 * そこでこちらから用意する。
 *
 * 一度付けるだけでは足りない。動画サイトは再生を始めるときに自分の
 * 操作を付け直すので、こちらの操作が上書きされて消える。何も出ない、
 * という形で表に出る。だから付け直し続ける。
 *
 * シークバーは、操作を付けるだけでは出ない。いまどこを再生しているかを
 * 窓に伝えて（setPositionState）、はじめて帯が出る。
 *
 * 前後の動画は、サイトごとに意味が違う（次の回・次の曲・再生一覧の次）。
 * サイトの表は持たず、ページの中に「次へ」に当たる押し場所が在るときだけ
 * ボタンを出す。無ければ出さない。押しても何も起きないボタンは出さない。
 *
 * @param {number} seconds 送り・戻しの秒数
 */
function controlScript(seconds, buttons) {
  const step = skipFrom({ pipSkipSeconds: seconds });
  const asSeek = buttonsFrom({ pipButtons: buttons }) === 'seek';
  return `(() => {
  if (!navigator.mediaSession) return 'なし';
  const STEP = ${step};
  const AS_SEEK = ${asSeek};
  const NEXT = ${JSON.stringify(NEXT_HINTS)};
  const PREV = ${JSON.stringify(PREV_HINTS)};
  const WORDS_NEXT = ${JSON.stringify(NEXT_WORDS)};
  const WORDS_PREV = ${JSON.stringify(PREV_WORDS)};
  const SKIP_ADS = ${JSON.stringify(AD_SKIP_HINTS)};

  const pick = () => {
    const all = Array.prototype.slice.call(document.querySelectorAll('video'));
    const live = all.filter((v) => v.readyState > 0);
    // 浮かせている物が在れば、必ずそれ
    if (document.pictureInPictureElement) {
      const it = live.indexOf(document.pictureInPictureElement);
      if (it >= 0) return live[it];
    }
    live.sort((a, b) => (b.paused ? 0 : 1) - (a.paused ? 0 : 1));
    return live[0] || null;
  };
  const seek = (to) => {
    const v = pick();
    if (!v) return;
    const end = isFinite(v.duration) ? v.duration : to;
    v.currentTime = Math.max(0, Math.min(end, to));
  };
  const move = (by) => {
    const v = pick();
    if (v) seek(v.currentTime + by);
  };
  const shown = (el) => {
    if (!el || el.disabled) return false;
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  };
  // 言葉で探す。押し場所に付いている説明を見るだけで、サイトの表は持たない
  const byWord = (words) => {
    const all = Array.prototype.slice.call(
      document.querySelectorAll('button, a[href], [role=button]')
    );
    return all.find((el) => {
      if (!shown(el)) return false;
      const say = ((el.getAttribute('aria-label') || '') + ' ' + (el.title || '')).toLowerCase();
      if (!say.trim()) return false;
      return words.some((w) => say.indexOf(w) >= 0);
    }) || null;
  };
  const control = (hints, words) => {
    for (const sel of hints) {
      const el = document.querySelector(sel);
      if (shown(el)) return el;
    }
    return byWord(words);
  };
  const set = (name, fn) => {
    try { navigator.mediaSession.setActionHandler(name, fn); } catch (e) { /* 使えない種類は飛ばす */ }
  };

  const install = () => {
    const v = pick();
    // 窓から言われた秒数があればそれに従う。無ければこちらの秒数
    set('seekbackward', (d) => move(-((d && d.seekOffset) || STEP)));
    set('seekforward', (d) => move((d && d.seekOffset) || STEP));
    set('seekto', (d) => { if (d && typeof d.seekTime === 'number') seek(d.seekTime); });
    set('play', () => { const t = pick(); if (t) t.play().catch(() => {}); });
    set('pause', () => { const t = pick(); if (t) t.pause(); });

    // 広告を飛ばすボタン。浮かせた窓に専用の場所がある
    const canSkip = control(SKIP_ADS, []);
    if (canSkip) set('skipad', () => {
      const now = control(SKIP_ADS, []);
      if (now) now.click();
    });
    else set('skipad', null);

    /*
     * 窓の左右のボタン。
     *
     * Chromium の小窓には、前後の曲の場所しか無い（送り・戻しのボタンは
     * そもそも作られていない）。n 秒の送り・戻しを出すには、この場所を
     * 借りるしかない。どちらに使うかは設定で選べる。
     */
    if (AS_SEEK) {
      set('nexttrack', () => move(STEP));
      set('previoustrack', () => move(-STEP));
    } else {
      const next = control(NEXT, WORDS_NEXT);
      if (next) set('nexttrack', () => {
        const go = control(NEXT, WORDS_NEXT);
        if (go) go.click();
      });
      else set('nexttrack', null);

      const prev = control(PREV, WORDS_PREV);
      if (prev) set('previoustrack', () => {
        const go = control(PREV, WORDS_PREV);
        if (go) go.click();
      });
      else set('previoustrack', null);
    }

    // いま何秒目かを伝える。これが無いとシークバーが出ない
    if (v && isFinite(v.duration) && v.duration > 0) {
      try {
        navigator.mediaSession.setPositionState({
          duration: v.duration,
          playbackRate: v.playbackRate || 1,
          position: Math.max(0, Math.min(v.duration, v.currentTime || 0))
        });
      } catch (e) { /* 数が揃わないときは出さないだけ */ }
    }
  };

  if (!window.__dougaPipLeave) {
    window.__dougaPipLeave = true;
    // 小窓を閉じたとき、本体が最小になっていると行き場が無くなる。
    // 画面側に知らせて、最小なら元に戻してもらう
    document.addEventListener('leavepictureinpicture', () => console.log('${LEFT}'), true);
  }

  if (window.__dougaPip) {
    // すでに入っている。秒数だけ入れ替えて、すぐ付け直す
    window.__dougaPip.step = STEP;
    window.__dougaPip.install();
    return 'ついた';
  }
  window.__dougaPip = { step: STEP, install };
  install();
  // サイトが自分の操作を付け直すと、こちらのものは消える。付け直し続ける
  setInterval(() => {
    try { install(); } catch (e) { /* 作りが変わっただけ。再生の邪魔はしない */ }
  }, 1000);
  return 'ついた';
})()`;
}


/*
 * ここに在った「くわしい操作の付いた窓」（Document Picture-in-Picture）は
 * 外した。アプリ内ブラウザ（webview）の中で
 * documentPictureInPicture.requestWindow() を呼ぶと、そのページを動かして
 * いる処理ごと落ちる。Electron 33 で確かめた（render-process-gone /
 * reason: killed）。生配信に限った話ではなく、どのページでも落ちる。
 *
 * 窓の中身を自分で描けるのはこの道だけなので、シークバーや n 秒送りを
 * 浮かせた窓に置くことはできない。Chromium が作る小窓には、そもそも
 * その置き場所が無い（binary を見ても、送り・戻しのボタンは作られていない）。
 *
 * 代わりに、Douga そのものを小さくして手前に出す「ミニ窓」を用意した。
 * 中身はページそのものなので、そのサイトの操作がそのまま使える。
 */

/** 浮かせる・戻すを同じ操作で行き来する */
const SCRIPT = `(() => {
  const done = (value) => (value && typeof value.then === 'function' ? value : Promise.resolve(value));
  // もう浮いていれば戻す
  if (document.pictureInPictureElement) {
    return done(document.exitPictureInPicture()).then(() => 'closed', () => 'closed');
  }
  const all = Array.prototype.slice.call(document.querySelectorAll('video'));
  // 断られると分かっているものと、まだ中身の無いものは外す
  const usable = all.filter((v) => !v.disablePictureInPicture && v.readyState > 0);
  // 動いているものを先に。同じなら大きいものを選ぶ
  const size = (v) => (v.clientWidth || 0) * (v.clientHeight || 0);
  const score = (v) => (v.paused ? 0 : 1000000000) + size(v);
  usable.sort((a, b) => score(b) - score(a));
  const best = usable[0];
  if (!best) return Promise.resolve('none');
  return done(best.requestPictureInPicture()).then(
    () => 'ok',
    (e) => 'ng:' + ((e && e.message) || '')
  );
})()`;

/** 返ってきた答えを、人に見せる言葉にする。何も言わないときは空 */
function noticeFor(result) {
  const text = String(result || '');
  if (text === 'none') return 'このページに、浮かせられる動画が見当たりません';
  if (text.startsWith('ng:')) return '浮かせられませんでした。一度再生してから、もう一度試してください';
  return '';
}

module.exports = {
  SCRIPT,
  DEFAULT_SKIP,
  NEXT_HINTS,
  PREV_HINTS,
  NEXT_WORDS,
  PREV_WORDS,
  AD_SKIP_HINTS,
  MARK,
  BACK,
  LEFT,
  BUTTON_MODES,
  DEFAULT_BUTTONS,
  MODES,
  DEFAULT_MODE,
  modeFrom,
  buttonsFrom,
  skipFrom,
  controlScript,
  noticeFor
};
