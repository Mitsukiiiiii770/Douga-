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

module.exports = { SCRIPT, noticeFor };
