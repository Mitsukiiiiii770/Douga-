'use strict';

/**
 * 再生の途中に挟まる広告を飛ばす。
 *
 * 配信元で止める方法が効かない相手がある。動画サイトの中には、広告の
 * 映像を本編と同じ配信元から流すものがあり、その配信元を止めると本編も
 * 止まる。だから「どこから来たか」ではなく「今これは広告か」で判断する。
 *
 * ここだけは、再生器の作りに合わせた目印を持つ。動画の取り出しは
 * サイトごとの表を作らない方針だが、広告の印は共通の形が無く、
 * 他に判断の手掛かりが無い。見付からなければ何もしないだけなので、
 * 知らないサイトを壊すことはない。
 */

/** 広告が流れている間だけ付く印。再生器を包む要素に付く */
const PLAYING_MARKERS = ['.ad-showing', '.ad-interrupting'];

/** 押せば飛ばせるボタン */
const SKIP_BUTTONS = [
  '.ytp-skip-ad-button',
  '.ytp-ad-skip-button',
  '.ytp-ad-skip-button-modern',
  '.ytp-ad-skip-button-slot button',
  '.ytp-ad-skip-button-container button',
  '.videoAdUiSkipButton'
];

/**
 * ボタンに付いている説明の言葉。
 *
 * 印は作り替えられるたびに外れる。言葉のほうが長持ちするので、
 * 印で見付からなかったときだけ、こちらでも探す。広告の印が付いている
 * 間しか見ないので、関係のないボタンを押すことはない。
 */
const SKIP_WORDS = ['広告をスキップ', 'スキップ', 'skip ad', 'skip ads', 'skip'];

/** 本編の邪魔をする覆い・枠。消しても再生には関わらない */
const OVERLAYS = [
  '.ytp-ad-overlay-slot',
  '.ytp-ad-player-overlay',
  '.ytp-ad-player-overlay-layout',
  '.ytp-featured-product',
  '#player-ads',
  '#masthead-ad',
  'ytd-ad-slot-renderer',
  'ytd-in-feed-ad-layout-renderer',
  'ytd-banner-promo-renderer',
  'ytd-statement-banner-renderer'
];

/**
 * 広告として飛ばしてよい長さの上限。
 *
 * 印の読み違いで本編を終わりまで送ってしまうと、見ている側からは
 * 動画が壊れたようにしか見えない。広告がこれより長いことはまず無いので、
 * 長いものには触らない。印と長さの両方が揃ったときだけ動く。
 */
const MAX_AD_SECONDS = 185;

/**
 * 今どうするかを決める。
 *
 * @param {{adShowing:boolean, hasSkipButton:boolean, duration:number, currentTime:number}} state
 * @returns {'skip'|'seek'|'none'} skip=ボタンを押す / seek=終わりまで送る
 */
function decide(state) {
  const s = state || {};
  if (!s.adShowing) return 'none';
  // 押せるボタンがあるなら、それがいちばん確実
  if (s.hasSkipButton) return 'skip';
  const duration = Number(s.duration);
  if (!Number.isFinite(duration) || duration <= 0) return 'none';
  if (duration > MAX_AD_SECONDS) return 'none';
  const at = Number(s.currentTime);
  if (Number.isFinite(at) && at >= duration - 0.2) return 'none';
  return 'seek';
}

/**
 * ページの中で動かす形にして返す。
 *
 * 判断の中身は上の decide をそのまま埋め込む。書き写すと、直したときに
 * 片方だけ古いまま残る。検査しているのと同じものが動くようにする。
 *
 * 入れ子のフレームでは動かさない。広告枠の中の動画を本編と取り違えない。
 */
function pageScript() {
  return `(() => {
  if (window.top !== window.self) return;
  if (window.__dougaAdSkip) return;
  window.__dougaAdSkip = true;

  const MARKERS = ${JSON.stringify(PLAYING_MARKERS)};
  const BUTTONS = ${JSON.stringify(SKIP_BUTTONS)};
  const WORDS = ${JSON.stringify(SKIP_WORDS)};
  const OVERLAYS = ${JSON.stringify(OVERLAYS)};
  const MAX_AD_SECONDS = ${MAX_AD_SECONDS};
  const decide = ${decide.toString()};

  const shown = (el) => {
    if (!el || el.disabled) return false;
    if (el.offsetParent === null) return false;
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  };
  // 印で見付からないときは、ボタンに付いている説明の言葉で探す
  const byWord = (where) => {
    const all = Array.prototype.slice.call(
      (where || document).querySelectorAll('button, [role=button]')
    );
    return all.find((el) => {
      if (!shown(el)) return false;
      const say = (
        (el.getAttribute('aria-label') || '') + ' ' + (el.title || '') + ' ' + (el.textContent || '')
      ).trim().toLowerCase();
      if (!say) return false;
      return WORDS.some((w) => say.indexOf(w) >= 0);
    }) || null;
  };

  /*
   * 音を消して送るときは、元がどうだったかを覚えておく。
   *
   * 広告と本編が同じ映像の入れ物を使うサイトがある。消したままにすると、
   * 広告が終わった後の本編まで音が出ない。「急に音が出なくなった」は
   * 広告のせいだと分かりにくく、いちばん困る形で表に出る。
   */
  let held = null;
  const restore = () => {
    if (!held) return;
    try { held.video.muted = held.muted; } catch (e) { /* もう無い */ }
    held = null;
  };

  const tick = () => {
    const marked = MARKERS.map((sel) => document.querySelector(sel)).find(Boolean);
    if (!marked) restore();
    const button =
      BUTTONS.map((sel) => document.querySelector(sel)).find(shown) ||
      (marked ? byWord(marked) : null);
    // 印の付いた入れ物の中の映像だけを触る。別の場所の動画を送らない
    const video = marked ? marked.querySelector('video') : null;
    const action = decide({
      adShowing: !!marked,
      hasSkipButton: !!button,
      duration: video ? video.duration : 0,
      currentTime: video ? video.currentTime : 0
    });
    if (action === 'skip') {
      button.click();
      // 押せたなら、もう送る必要はない。音は元に戻す
      restore();
    } else if (action === 'seek' && video) {
      // 終わりまで送れば次（本編）に移る。送っている間は音を出さない
      if (!held) held = { video, muted: video.muted };
      video.muted = true;
      video.currentTime = video.duration;
    }
    for (const sel of OVERLAYS) {
      for (const el of document.querySelectorAll(sel)) el.remove();
    }
  };

  // 広告は再生の途中で急に始まる。間隔を空けすぎると数秒ぶん見せてしまう
  setInterval(() => {
    try {
      tick();
    } catch {
      /* 作りが変わって見付からないだけ。再生の邪魔はしない */
    }
  }, 300);
})()`;
}

module.exports = {
  PLAYING_MARKERS,
  SKIP_BUTTONS,
  SKIP_WORDS,
  OVERLAYS,
  MAX_AD_SECONDS,
  decide,
  pageScript
};
