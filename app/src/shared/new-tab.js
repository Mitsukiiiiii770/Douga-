'use strict';

/**
 * 新しいタブを開いたとき、そちらへ移るかどうか。
 *
 * 読んでいる途中で勝手に画面が変わるのは、いちばん邪魔な部類の動き。
 * 既定では裏で開き、タブの列に増えるだけにする。
 *
 * 中ボタンや Ctrl を押しながらの「裏で開く」は、設定に関わらず必ず裏。
 * 利用者が「裏で」と言って押したものを表に出すと、指示を無視したことになる。
 */

/** 押し方。Chromium が渡してくる名前 */
const BACKGROUND = 'background-tab';

/**
 * @param {string} disposition Chromium の disposition
 * @param {boolean} focusNewTab 設定「新しいタブをすぐ表示する」
 */
function shouldFocus(disposition, focusNewTab) {
  if (disposition === BACKGROUND) return false;
  return focusNewTab === true;
}

/** 画面へ渡す形にそろえる。昔の呼び方（URL だけ）も受ける */
function normalize(payload) {
  // 空の URL で呼ばれることがある。そのまま通すと白紙のタブが増える
  if (typeof payload === 'string') {
    return payload ? { url: payload, disposition: '' } : null;
  }
  if (!payload || typeof payload !== 'object' || !payload.url) return null;
  return { url: String(payload.url), disposition: String(payload.disposition || '') };
}

/**
 * その押し方は「新しいタブで開きたい」か。
 *
 * どのブラウザでも Ctrl（Mac なら ⌘）＋クリックと中ボタンが同じ意味なので、
 * ブックマークでも履歴でも同じ押し方で開けるようにする。
 *
 * @param {{ctrlKey?: boolean, metaKey?: boolean, button?: number, shiftKey?: boolean}} event
 */
function fromClick(event) {
  if (!event) return false;
  return !!event.ctrlKey || !!event.metaKey || event.button === 1;
}

module.exports = { BACKGROUND, shouldFocus, normalize, fromClick };
