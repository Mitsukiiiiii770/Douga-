'use strict';

/**
 * 右クリックで出す品書き。
 *
 * Electron の webview は、何もしないと右クリックで何も出ない。ブラウザとして
 * 使う以上、戻る・コピー・貼り付けが無いのは不便を通り越して困る。
 * とくに貼り付けが無いと、ログイン画面でパスワードを手で打つことになる。
 *
 * ここは「何を出すか」を決めるだけ。実際に出す部分は main が受け持つ。
 * 出す中身を決める所だけ分けておくと、押していない場面で余計な項目が
 * 出ていないかを、画面を開かずに確かめられる。
 */

/** 選んだ文字が長いときは切り詰める。品書きが横に伸びて画面から出る */
const MAX_LABEL = 18;

function shorten(text) {
  const line = String(text || '').replace(/\s+/g, ' ').trim();
  return line.length > MAX_LABEL ? `${line.slice(0, MAX_LABEL)}…` : line;
}

/**
 * 出す項目を組み立てる。
 *
 * @param {object} params Electron の context-menu が渡すもの
 * @param {{canGoBack?: boolean, canGoForward?: boolean, inBrowser?: boolean}} state
 * @returns {Array<{id?: string, label?: string, role?: string, type?: string, value?: string}>}
 */
function build(rawParams, rawState) {
  // 既定値は undefined にしか効かない。Electron から null が来ることもある
  const params = rawParams || {};
  const state = rawState || {};
  const items = [];
  const add = (item) => items.push(item);
  const line = () => {
    // 区切りが続いたり、先頭末尾に来たりしないようにする
    if (items.length && items[items.length - 1].type !== 'separator') add({ type: 'separator' });
  };

  const { editFlags = {} } = params;

  if (params.isEditable) {
    add({ role: 'cut', label: '切り取り', enabled: editFlags.canCut !== false });
    add({ role: 'copy', label: 'コピー', enabled: editFlags.canCopy !== false });
    add({ role: 'paste', label: '貼り付け', enabled: editFlags.canPaste !== false });
    add({ role: 'selectAll', label: 'すべて選択' });
  } else if (params.selectionText) {
    add({ role: 'copy', label: 'コピー' });
    add({ id: 'search', label: `「${shorten(params.selectionText)}」を検索`, value: params.selectionText });
  }

  if (params.linkURL) {
    line();
    add({ id: 'open-tab', label: 'リンクを新しいタブで開く', value: params.linkURL });
    add({ id: 'copy-link', label: 'リンクの URL をコピー', value: params.linkURL });
  }

  if (params.mediaType === 'image' && params.srcURL) {
    line();
    add({ id: 'save-image', label: '画像を保存', value: params.srcURL });
    add({ id: 'copy-image-link', label: '画像の URL をコピー', value: params.srcURL });
  }

  if (state.inBrowser) {
    line();
    add({ id: 'capture', label: 'この動画を取り込む' });
    // サイトが右クリックを横取りしていても、ここからなら浮かせられる
    add({ id: 'pip', label: 'この動画を浮かせて見る（小窓）' });
    add({ id: 'bookmark', label: 'このページをブックマークに入れる' });
    add({ id: 'copy-page', label: 'ページの URL をコピー', value: params.pageURL });

    line();
    add({ id: 'back', label: '戻る', enabled: !!state.canGoBack });
    add({ id: 'forward', label: '進む', enabled: !!state.canGoForward });
    add({ id: 'reload', label: '再読み込み' });
  }

  line();
  add({ id: 'inspect', label: '検証（うまく取れないときに）' });

  // 先頭と末尾の区切りは落とす
  while (items.length && items[0].type === 'separator') items.shift();
  while (items.length && items[items.length - 1].type === 'separator') items.pop();
  return items;
}

module.exports = { build, shorten, MAX_LABEL };
