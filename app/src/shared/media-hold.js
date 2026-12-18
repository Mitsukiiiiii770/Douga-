'use strict';

/**
 * 裏のタブで、動画を動かさないでおく。
 *
 * 音を消すだけでは流れ続ける。通信も CPU も使い続けるし、いざ開くと
 * 途中から始まる。そこで、裏にいる間は再生そのものを押さえる。
 *
 * 押さえ方はサイトごとに変えない。「動き出そうとしたら止める」を
 * どのページにも同じようにかけるだけ。止められないページがあっても、
 * 今までと同じ（流れたまま）になるだけで、悪くはならない。
 *
 * 止めたものは覚えておき、放すときに同じものだけ動かす。
 * 利用者が自分で止めたものを、こちらで動かし始めないため。
 */

/** ページの中に置く見張り。何度入れても 1 つだけになる */
const SETUP = `(() => {
  if (!window.__dougaHold) {
    const hold = { on: false, ours: new Set() };
    // 動き出そうとしたら、その場で止める。捕まえ損ねないよう、潜る前に受ける
    document.addEventListener(
      'play',
      (event) => {
        const media = event.target;
        if (!hold.on || !media || typeof media.pause !== 'function') return;
        // 浮かせて見ている動画は止めない。それが浮かせた目的なので
        if (document.pictureInPictureElement === media) return;
        hold.ours.add(media);
        media.pause();
      },
      true
    );
    window.__dougaHold = hold;
  }
  return window.__dougaHold;
})()`;

/** 止める */
const HOLD = `(() => {
  const hold = ${SETUP};
  hold.on = true;
  const all = document.querySelectorAll('video, audio');
  for (let i = 0; i < all.length; i++) {
    const media = all[i];
    if (media.paused) continue;
    // 浮かせて見ている動画は止めない
    if (document.pictureInPictureElement === media) continue;
    hold.ours.add(media);
    try { media.pause(); } catch (e) { /* 止められないものはそのまま */ }
  }
  return hold.ours.size;
})()`;

/** 放す。こちらで止めたものだけ動かす */
const RELEASE = `(() => {
  const hold = ${SETUP};
  hold.on = false;
  let back = 0;
  hold.ours.forEach((media) => {
    try {
      // 取り外された後のものは動かさない
      if (media.isConnected === false) return;
      const started = media.play();
      if (started && typeof started.catch === 'function') started.catch(() => {});
      back++;
    } catch (e) { /* 動かせなければそのまま */ }
  });
  hold.ours.clear();
  return back;
})()`;

module.exports = { HOLD, RELEASE };
