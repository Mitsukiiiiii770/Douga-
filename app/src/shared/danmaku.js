'use strict';

/**
 * 生配信のコメントを、映像の上に流す。
 *
 * コメント欄は映像の横にあるので、目を左右に往復させないと両方追えない。
 * 映像の上を流れていれば、見ながら読める。
 *
 * コメント欄の作りはサイトごとに違い、共通の形が無い。広告の印と同じで、
 * ここだけは目印を持つ。見付からなければ何も出さないだけで、
 * ページを壊すことはない。
 */

/** コメント 1 件を表す要素。サイトごとの目印 */
const CHAT_ITEMS = [
  // YouTube の生配信（コメント欄は別のフレームにある）
  'yt-live-chat-text-message-renderer',
  'yt-live-chat-paid-message-renderer',
  // Twitch
  '[data-a-target="chat-line-message"]',
  // ニコニコ系・その他で使われる作り
  '.chat-line__message',
  '.comment-item'
];

/** コメント 1 件の中で、本文にあたる部分 */
const CHAT_TEXT = [
  '#message',
  '[data-a-target="chat-message-text"]',
  '.text-fragment',
  '.message',
  '.comment-text'
];

/** 流す文字の長さの上限。長すぎると画面が埋まって映像が見えない */
const MAX_LENGTH = 80;

/** 同時に使える車線の数の上限 */
const MAX_LANES = 20;

/**
 * 設定から、流すときの値をそろえる。
 *
 * 画面を覆いすぎないことを優先する。見るのは映像で、コメントは添え物。
 */
function optionsFrom(settings) {
  const s = settings || {};
  const number = (value, fallback, min, max) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(Math.max(n, min), max);
  };
  return {
    enabled: s.danmaku === true,
    seconds: number(s.danmakuSeconds, 8, 3, 30),
    fontSize: number(s.danmakuFontSize, 24, 10, 64),
    opacity: number(s.danmakuOpacity, 0.85, 0.1, 1),
    lanes: Math.round(number(s.danmakuLanes, 10, 1, MAX_LANES))
  };
}

/**
 * 流す文字にする。流せない中身なら空を返す。
 *
 * 改行をそのまま流すと行がずれるので 1 行にする。
 */
function cleanText(raw) {
  const text = String(raw == null ? '' : raw)
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH - 1)}…` : text;
}

/**
 * どの車線に流すか。
 *
 * 空いている車線を上から順に使う。全部ふさがっていたら、いちばん早く
 * 空く車線に重ねる。捨ててしまうと、勢いのある配信ほどコメントが
 * 見えなくなる。重なって読みにくいほうがまだよい。
 *
 * @param {number[]} busyUntil 車線ごとの「空く時刻」
 * @param {number} now 今の時刻
 */
function pickLane(busyUntil, now) {
  const lanes = Array.isArray(busyUntil) ? busyUntil : [];
  if (!lanes.length) return 0;
  let soonest = 0;
  for (let i = 0; i < lanes.length; i++) {
    if (!(lanes[i] > now)) return i;
    if (lanes[i] < lanes[soonest]) soonest = i;
  }
  return soonest;
}

/**
 * その車線が次に使えるようになるまでの時間。
 *
 * 文字が完全に画面へ入りきるまでは、後ろに続けると重なる。
 * 右端から文字の幅ぶん進む時間を空ける。
 */
function laneBusyMs({ textWidth, viewWidth, durationMs } = {}) {
  const text = Math.max(Number(textWidth) || 0, 1);
  const view = Math.max(Number(viewWidth) || 0, 1);
  const total = Number(durationMs) || 0;
  if (total <= 0) return 0;
  // 文字は「画面の幅 + 文字の幅」を durationMs かけて進む
  return Math.ceil((text / (view + text)) * total);
}

/**
 * ページの中で動かす形にして返す。
 *
 * 判断の中身は上の関数をそのまま埋め込む。書き写すと、直したときに
 * 片方だけ古いまま残る。検査しているのと同じものが動く。
 *
 * 1 つの script が 2 つの役を兼ねる。コメント欄のあるフレームでは
 * 拾って上へ送り、映像のあるフレームでは受け取って流す。YouTube の
 * ように、コメント欄が別のフレームに入っている作りがあるため。
 */
function pageScript(options) {
  return `(() => {
  const OPTIONS = ${JSON.stringify(optionsFrom(options))};
  if (window.__dougaDanmaku) { window.__dougaDanmaku.update(OPTIONS); return; }

  const ITEMS = ${JSON.stringify(CHAT_ITEMS)};
  const TEXTS = ${JSON.stringify(CHAT_TEXT)};
  const MAX_LENGTH = ${MAX_LENGTH};
  const cleanText = ${cleanText.toString()};
  const pickLane = ${pickLane.toString()};
  const laneBusyMs = ${laneBusyMs.toString()};

  const state = { options: OPTIONS, lanes: [], layer: null };
  const isTop = window.top === window.self;

  window.__dougaDanmaku = {
    update(next) {
      state.options = next;
      if (!next.enabled && state.layer) {
        state.layer.remove();
        state.layer = null;
      }
    }
  };

  /* ---- コメントを拾う ---- */

  function textOf(node) {
    for (const sel of TEXTS) {
      const el = node.querySelector(sel);
      if (el) return cleanText(el.textContent);
    }
    return cleanText(node.textContent);
  }

  function send(text) {
    if (!text) return;
    if (isTop) show(text);
    else {
      try {
        window.top.postMessage({ type: 'douga-danmaku', text }, '*');
      } catch {
        /* 上のフレームへ届かないときは諦める */
      }
    }
  }

  let live = false;
  const seen = new WeakSet();

  function scan() {
    for (const sel of ITEMS) {
      for (const node of document.querySelectorAll(sel)) {
        if (seen.has(node)) continue;
        seen.add(node);
        // 開いた時点で溜まっている分は流さない。
        // 何十件も一度に流れると、映像が文字で埋まる
        if (live) send(textOf(node));
      }
    }
  }

  scan();
  live = true;
  new MutationObserver(scan).observe(document.documentElement, {
    childList: true,
    subtree: true
  });

  /* ---- 映像の上に流す ---- */

  function player() {
    return Array.from(document.querySelectorAll('video'))
      .filter((v) => v.clientWidth > 0 && v.clientHeight > 0)
      .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  }

  function layerFor() {
    const video = player();
    if (!video) return null;
    // 全画面にしても残るよう、再生器の入れ物に付ける
    const host = video.parentElement || document.body;
    if (state.layer && state.layer.parentElement === host) return state.layer;
    if (state.layer) state.layer.remove();
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    const layer = document.createElement('div');
    Object.assign(layer.style, {
      position: 'absolute',
      inset: '0',
      overflow: 'hidden',
      pointerEvents: 'none',
      zIndex: '2147483000'
    });
    host.appendChild(layer);
    state.layer = layer;
    return layer;
  }

  function show(text) {
    const o = state.options;
    if (!o.enabled || !text) return;
    const layer = layerFor();
    if (!layer) return;

    const item = document.createElement('span');
    item.textContent = text;
    Object.assign(item.style, {
      position: 'absolute',
      left: '100%',
      whiteSpace: 'nowrap',
      fontSize: o.fontSize + 'px',
      lineHeight: '1.25',
      fontWeight: '600',
      color: '#fff',
      opacity: String(o.opacity),
      // 明るい映像の上でも読めるように縁を付ける
      textShadow: '0 0 3px #000, 0 0 6px #000, 1px 1px 2px #000',
      willChange: 'transform'
    });
    layer.appendChild(item);

    const width = item.offsetWidth || text.length * o.fontSize * 0.6;
    const view = layer.clientWidth || 1;
    const now = Date.now();
    while (state.lanes.length < o.lanes) state.lanes.push(0);
    state.lanes.length = o.lanes;
    const lane = pickLane(state.lanes, now);
    const duration = o.seconds * 1000;
    state.lanes[lane] = now + laneBusyMs({ textWidth: width, viewWidth: view, durationMs: duration });
    item.style.top = Math.round(lane * o.fontSize * 1.35) + 'px';

    const run = item.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-' + (view + width) + 'px)' }],
      { duration, easing: 'linear' }
    );
    run.onfinish = () => item.remove();
    // 動かせない環境で残り続けないように
    setTimeout(() => item.remove(), duration + 2000);
  }

  if (isTop) {
    window.addEventListener('message', (event) => {
      const data = event.data;
      if (!data || data.type !== 'douga-danmaku') return;
      // 受け取った文字はページの中から来る。長さと改行をここでも整える
      show(cleanText(data.text));
    });
  }
})()`;
}

module.exports = {
  pageScript,
  CHAT_ITEMS,
  CHAT_TEXT,
  MAX_LENGTH,
  MAX_LANES,
  optionsFrom,
  cleanText,
  pickLane,
  laneBusyMs
};
