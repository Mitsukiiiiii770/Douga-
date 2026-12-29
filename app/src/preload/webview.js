'use strict';

/**
 * アプリ内ブラウザで開いたページの中で動く係。
 *
 * やることは 2 つだけ。
 *   1. 保存済みのログイン情報を入力欄に入れる
 *   2. 送信された内容を見て、覚えるかどうかを本体に尋ねさせる
 *
 * ページ自身の JavaScript からは、ここは見えない（別世界で動く）。
 * なのでページ側がここを呼んで、他サイトのパスワードを引き出すことはできない。
 * どのサイトとして扱うかも、ここで名乗った値ではなく本体が実際の URL から
 * 判断する。名乗りを信じると、偽サイトが他サイトのふりをできてしまう。
 */

const { ipcRenderer } = require('electron');
const drm = require('../shared/drm');

/** 入れ子のフレームでは何もしない。広告枠の中の偽ログイン欄を埋めないため */
const isTop = (() => {
  try {
    return window.top === window.self;
  } catch {
    return false;
  }
})();

function visible(el) {
  if (!el || el.disabled || el.readOnly) return false;
  if (el.type === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * 画面の枠組みは React などで作られていることが多い。
 * value を直接書き換えても気付かれないので、本来の setter を呼んでから
 * 入力イベントを出す。これをしないと、見た目は入っているのに
 * 送信すると空、ということになる。
 */
function setValue(el, value) {
  const proto = Object.getPrototypeOf(el);
  const desc = Object.getOwnPropertyDescriptor(proto, 'value');
  if (desc && desc.set) desc.set.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function passwordFields(root) {
  return Array.from(root.querySelectorAll('input[type="password"]')).filter(visible);
}

/**
 * 利用者名の欄を探す。
 * パスワード欄より前にある文字入力のうち、いちばん近いものを選ぶ。
 * 「新しいパスワード」欄の後ろにある確認欄を拾わないようにするため、
 * 後ろ側は見ない。
 */
function userFieldFor(pw) {
  const scope = pw.form || document;
  const inputs = Array.from(scope.querySelectorAll('input')).filter(visible);
  const at = inputs.indexOf(pw);
  if (at < 0) return null;
  const kinds = ['text', 'email', 'tel', ''];
  for (let i = at - 1; i >= 0; i--) {
    const el = inputs[i];
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (kinds.includes(type)) return el;
  }
  return null;
}

/* ---------------- 入力に入れる ---------------- */

let filled = false;

async function autofill() {
  if (!isTop || filled) return;
  const pws = passwordFields(document);
  if (!pws.length) return;

  let matches;
  try {
    matches = await ipcRenderer.invoke('password:forPage');
  } catch {
    return;
  }
  // 候補が複数あるときは勝手に選ばない。別の人のアカウントで入ってしまう
  if (!Array.isArray(matches) || matches.length !== 1) return;

  const pw = pws[0];
  const user = userFieldFor(pw);
  // すでに何か入っているなら触らない。利用者の入力を上書きしない
  if (pw.value) return;
  if (user && !user.value) setValue(user, matches[0].username);
  setValue(pw, matches[0].password);
  filled = true;
  ipcRenderer.send('password:used', { username: matches[0].username });
}

/* ---------------- 送信を見て覚える ---------------- */

let lastSent = '';

function capture(root) {
  if (!isTop) return;
  const pws = passwordFields(root || document);
  if (!pws.length) return;
  const pw = pws[0];
  if (!pw.value) return;
  // 新規登録の「確認用」まで含む画面は、どれが本物か決められないので見送る
  if (pws.length > 2) return;
  const user = userFieldFor(pw);
  const payload = { username: user ? user.value : '', password: pw.value };
  const stamp = `${payload.username}\u0000${payload.password}`;
  if (stamp === lastSent) return;
  lastSent = stamp;
  ipcRenderer.send('password:captured', payload);
}

function watch() {
  document.addEventListener('submit', (e) => capture(e.target), true);
  // 近ごろのログイン画面は form を使わず、ボタンの click だけで送ることが多い。
  // submit だけ見ていると、そういう画面で一度も保存を聞けない
  document.addEventListener(
    'click',
    (e) => {
      const el = e.target;
      if (!el || !el.closest) return;
      if (el.closest('button, input[type="submit"], [role="button"]')) {
        setTimeout(() => capture(document), 0);
      }
    },
    true
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter') setTimeout(() => capture(document), 0);
    },
    true
  );
}

/**
 * DRM で守られた映像が流れ始めたことを、本体へ知らせる。
 *
 * ページ側の見張り（main が入れるもの）は読み込みが終わってから
 * 入るので、それより早く始まる作りだと取り逃す。こちらは最初から
 * 居るので、流れ始めたことだけは必ず拾える。
 *
 * 鍵には触れない。中身を読むことも、どこかへ送ることもしない。
 * encrypted は上へ上がってこないので、捕まえる側（capture）で待つ。
 */
function watchDrm() {
  document.addEventListener(
    'encrypted',
    (event) => {
      let system = '';
      try {
        const keys = event.target && event.target.mediaKeys;
        system = (keys && keys.keySystem) || '';
      } catch {
        /* 読めなければ方式不明のまま伝える */
      }
      console.log(drm.MARK + JSON.stringify({ system, how: 'play' }));
    },
    true
  );
}

function start() {
  watchDrm();
  watch();
  autofill().catch(() => {});
  // 画面を切り替えても再読み込みしない作りのサイトがある。
  // 一度しか見ないと、後から出てきたログイン欄に入れられない
  const observer = new MutationObserver(() => {
    autofill().catch(() => {});
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  // 開いている間ずっと見張ると重い。ログイン欄は早い段階で出る
  setTimeout(() => observer.disconnect(), 20000);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start, { once: true });
} else {
  start();
}
