'use strict';

/* global createEmbeddedTab, api, window */

/**
 * GIF タブ。embedded-tab.js の後に読み込む。
 *
 * 編集画面そのものは gifmaker が持っていて、ここでは枠の中に出すだけ。
 * 画面の直しは gifmaker 側で済み、こちらは触らなくてよい。
 */

const gifTab = createEmbeddedTab({
  tab: 'gif',
  api: api.gif,
  label: 'GIF 機能',
  sourceKey: 'gifmakerSource',
  firstRunText:
    'ダウンロードした動画から GIF を作れます。最初に一度だけ、部品（約 21MB）を取り込みます。',
  /* ===== GIF切り出し ここから ===== */
  /**
   * 取り込みが使えないときの逃げ道を添える。
   *
   * ここで止まると GIF が一切作れないように見えるが、キューからなら
   * ffmpeg だけで切り出せる。取得元が壊れていた前例があるので、
   * 行き止まりに見せない。
   */
  decorate: (text, isError) =>
    isError
      ? `${text}\n\nうまくいかないときは、キュータブの完了済みにある「GIF切り出し」からでも作れます（こちらは取り込み不要です）。`
      : text
  /* ===== GIF切り出し ここまで ===== */
});

/** キューの「GIF にする」から呼ぶ */
window.makeGif = (filePath) => gifTab.open(filePath);
