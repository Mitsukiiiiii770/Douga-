'use strict';

/* global $, api, showTab, note */

/**
 * GIF タブ。app.js の後に読み込む（上の 4 つは app.js のもの）。
 *
 * 編集画面そのものは gifmaker が持っていて、ここでは枠の中に出すだけ。
 * 画面の直しは gifmaker 側で済み、こちらは触らなくてよい。
 */

const gifFrame = $('gif-frame');

/** 枠に出すか、案内を出すか */
function showGifFrame(url) {
  // 同じ画面の中で #source=… だけが変わるときは、読み直しにならず動画だけが開く
  gifFrame.src = url;
  gifFrame.hidden = false;
  $('gif-setup').hidden = true;
}

/* ===== GIF切り出し ここから ===== */
/**
 * 取り込みが使えないときの逃げ道を添える。
 *
 * ここで止まると GIF が一切作れないように見えるが、キューからなら
 * ffmpeg だけで切り出せる。取得元が壊れていた前例があるので、
 * 行き止まりに見せない。
 */
function withClipFallback(text) {
  return `${text}\n\nうまくいかないときは、キュータブの完了済みにある「GIF切り出し」からでも作れます（こちらは取り込み不要です）。`;
}
/* ===== GIF切り出し ここまで ===== */

function showGifSetup({ text, button = null, isError = false }) {
  gifFrame.hidden = true;
  gifFrame.removeAttribute('src');
  $('gif-setup').hidden = false;
  /* ===== GIF切り出し ここから ===== */
  note('gif-setup-text', isError ? withClipFallback(text) : text, isError);
  /* ===== GIF切り出し ここまで ===== */
  const action = $('gif-action');
  action.hidden = !button;
  if (button) {
    action.textContent = button.label;
    action.onclick = button.run;
  }
}

async function openGifTab() {
  const state = await api.gif.status();
  if (state.running) {
    if (gifFrame.hidden) showGifFrame(state.url);
    return true;
  }
  if (!state.installed) {
    showGifSetup({
      text: 'ダウンロードした動画から GIF を作れます。最初に一度だけ、部品（約 21MB）を取り込みます。',
      button: { label: 'GIF 機能を入れる', run: installGif }
    });
    return false;
  }
  showGifSetup({ text: 'GIF 機能を起動しています…' });
  const result = await api.gif.start();
  if (!result.ok) {
    showGifSetup({ text: result.error, isError: true, button: { label: 'もう一度', run: openGifTab } });
    return false;
  }
  if (result.fellBackFrom) {
    note('gif-update-status', `${result.fellBackFrom} が起動できなかったため、${result.version} に戻しました。`, true);
  }
  showGifFrame(result.url);
  await renderGifVersion();
  return true;
}

async function installGif() {
  showGifSetup({ text: '取り込んでいます…' });
  const result = await api.gif.install();
  if (!result.ok) {
    showGifSetup({ text: result.error, isError: true, button: { label: 'もう一度', run: installGif } });
    return;
  }
  await openGifTab();
}

/** キューの「GIF にする」から呼ぶ */
async function makeGif(filePath) {
  showTab('gif');
  if (!(await openGifTab())) return;
  const result = await api.gif.open(filePath);
  if (result.ok) showGifFrame(result.url);
  else note('gif-notice', result.error, true);
}

// app.js から呼べるようにする
window.makeGif = makeGif;

document.querySelector('.tab[data-tab="gif"]').addEventListener('click', () => {
  note('gif-notice', '');
  openGifTab();
});

api.gif.onProgress(({ received, total }) => {
  if (total && !$('gif-setup').hidden) {
    note('gif-setup-text', `取り込んでいます… ${Math.floor((received / total) * 100)}%`);
  }
});

api.gif.onStopped(() => {
  if (gifFrame.hidden) return;
  showGifSetup({ text: 'GIF 機能が止まりました。', button: { label: 'もう一度開く', run: openGifTab } });
});

/* ---------------- 更新 ---------------- */

async function renderGifVersion() {
  const state = await api.gif.status();
  $('gif-version').textContent = state.installed ? `GIF 機能 ${state.installed}` : 'まだ入っていません';
}

/** @param {{quiet?: boolean}} options quiet: 起動時の確認。困っていないことは言わない */
async function checkGif({ quiet = false } = {}) {
  $('gif-update').hidden = true;
  const result = await api.gif.check({ auto: quiet });
  if (result.skipped) return;
  if (!result.ok) {
    if (!quiet) note('gif-update-status', result.error, true);
    return;
  }
  if (result.applied) {
    note('gif-update-status', `${result.version} に更新しました: ${result.notes.join(' / ')}`);
    // 確認の前に GIF タブを開いていると、まだ前の版が動いている
    $('gif-switch').hidden = !result.restartNeeded;
    await renderGifVersion();
    return;
  }
  if (result.needsDouga) {
    note('gif-update-status', `新しい版 ${result.latest} を使うには、先に Douga を更新してください。`);
  } else if (result.installed && result.available) {
    note('gif-update-status', `新しい版 ${result.latest} があります: ${result.notes.join(' / ')}`);
    $('gif-update').hidden = false;
  } else if (!quiet && result.installed) {
    note('gif-update-status', '最新版です');
  }
}

$('gif-update').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  note('gif-update-status', '更新しています…');
  const result = await api.gif.install();
  button.disabled = false;
  if (!result.ok) return note('gif-update-status', result.error, true);
  button.hidden = true;
  $('gif-switch').hidden = !result.restartNeeded;
  note(
    'gif-update-status',
    result.restartNeeded
      ? `${result.version} を取り込みました。切り替えると、編集中の内容は消えます。`
      : `${result.version} に更新しました。`
  );
  await renderGifVersion();
});

$('gif-switch').addEventListener('click', async () => {
  $('gif-switch').hidden = true;
  await api.gif.stop();
  note('gif-update-status', '切り替えました。');
});

// Douga の「更新を確認」で、GIF 機能も一緒に確認する
$('update-check').addEventListener('click', () => checkGif());

$('gif-source').addEventListener('change', async (event) => {
  await api.settings.set({ gifmakerSource: event.target.value.trim() });
  await checkGif();
});

api.settings.get().then((s) => {
  $('gif-source').value = s.gifmakerSource || '';
});
renderGifVersion();
// Douga 自身の確認（3 秒後）と重ならないよう、少し後にする
setTimeout(() => checkGif({ quiet: true }).catch(() => {}), 8000);
