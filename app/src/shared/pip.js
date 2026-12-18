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

/** 送り・戻しの秒数。既定は 10 秒 */
const DEFAULT_SKIP = 10;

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
 * 浮かせた窓に、送り・戻しのボタンを出す。
 *
 * 窓のボタンは Chromium が作るが、何を出すかはページが決める。ページが
 * 「送り」を用意していなければボタンも出ない。そこでこちらから用意する。
 *
 * 前後の動画は、サイトごとに意味が違う（次の回・次の曲・再生一覧の次）ので
 * こちらでは決めない。サイトが用意していればそのまま出るので触らない。
 *
 * @param {number} seconds 送り・戻しの秒数
 */
function controlScript(seconds) {
  const step = skipFrom({ pipSkipSeconds: seconds });
  return `(() => {
  if (!navigator.mediaSession) return 'なし';
  const pick = () => {
    const all = Array.prototype.slice.call(document.querySelectorAll('video'));
    const live = all.filter((v) => v.readyState > 0);
    live.sort((a, b) => (b.paused ? 0 : 1) - (a.paused ? 0 : 1));
    return live[0] || null;
  };
  const move = (by) => {
    const v = pick();
    if (!v) return;
    const to = v.currentTime + by;
    const end = isFinite(v.duration) ? v.duration : to;
    v.currentTime = Math.max(0, Math.min(end, to));
  };
  const set = (name, fn) => {
    try { navigator.mediaSession.setActionHandler(name, fn); } catch (e) { /* 使えない種類は飛ばす */ }
  };
  // 窓から言われた秒数があればそれに従う。無ければこちらの秒数
  set('seekbackward', (d) => move(-((d && d.seekOffset) || ${step})));
  set('seekforward', (d) => move((d && d.seekOffset) || ${step}));
  set('play', () => { const v = pick(); if (v) v.play().catch(() => {}); });
  set('pause', () => { const v = pick(); if (v) v.pause(); });
  return 'ついた';
})()`;
}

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

module.exports = { SCRIPT, DEFAULT_SKIP, skipFrom, controlScript, noticeFor };
