'use strict';

/* ===== 編集 ここから ===== */

/**
 * 動画編集（editor）の取り込み・更新・起動。
 *
 * 中身は embedded.js が持つ。ここはこの道具ぶんの決め事だけ。
 * 編集機能は別プロジェクトで作る。Douga の中に書くと、編集側の手直しの
 * たびに Douga を出し直すことになり、Douga 自身の更新も編集の都合に
 * 引きずられる。
 *
 * まだ配布物は無い。取り込みは「見つからない」で止まるが、置き場と
 * 道筋は先に通してある。向こうができた時点で、置くだけで動く。
 */

const embedded = require('./embedded');

module.exports = embedded.create({
  home: 'editor',
  appName: 'editor',
  manifestFile: 'editor.json',
  /** 配布物を載せる Release の印。GIF とは別にしておかないと取り違える */
  releaseTag: 'editor-latest',
  defaultSource: 'Mitsukiiiiii770/Douga-',
  sourceKey: 'editorSource',
  protocol: 1,
  label: '編集機能'
});

/* ===== 編集 ここまで ===== */
