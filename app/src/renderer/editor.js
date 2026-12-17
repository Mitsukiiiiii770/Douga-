'use strict';

/* global createEmbeddedTab, api, window */

/* ===== 編集 ここから ===== */

/**
 * 編集タブ。embedded-tab.js の後に読み込む。
 *
 * 編集画面そのものは別プロジェクト（editor）が持ち、ここでは枠に出すだけ。
 * まだ配布物が無いので、開いても「まだ入っていません」から進まない。
 * 置き場と道筋を先に通しておけば、向こうができた時点で置くだけになる。
 */

const editorTab = createEmbeddedTab({
  tab: 'editor',
  api: api.editor,
  label: '編集機能',
  sourceKey: 'editorSource',
  firstRunText:
    'ダウンロードした動画を切ったり、つないだり、テロップを入れたりできます。' +
    '最初に一度だけ部品を取り込みます。\n' +
    '※ まだ配布を始めていません。取り込みは公開後に使えるようになります。',
  // 起動時の確認は GIF の分とずらす。同時に 2 つ問い合わせる必要はない
  firstCheckDelayMs: 12000
});

/** キューなどから、このファイルを編集画面で開く */
window.openInEditor = (filePath) => editorTab.open(filePath);

/* ===== 編集 ここまで ===== */
