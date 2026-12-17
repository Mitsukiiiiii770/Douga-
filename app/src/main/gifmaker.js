'use strict';

/**
 * GIF 作成（gifmaker）の取り込み・更新・起動。
 *
 * 中身は embedded.js が持つ。ここはこの道具ぶんの決め事だけを書く。
 * 2 つ目（編集機能）を足したときに 500 行を写すと、片方だけ直されて
 * もう片方に穴が残るため、仕組みは 1 つにまとめてある。
 */

const embedded = require('./embedded');

module.exports = embedded.create({
  /** 置き場。userData/gifmaker */
  home: 'gifmaker',
  /** latest.json の app に書かれている名前 */
  appName: 'gifmaker',
  /** 配布物の中の説明書き */
  manifestFile: 'gifmaker.json',
  /**
   * 配布物を載せている Release の印。いつも同じ場所に最新版がある。
   * 「最新の Release」は使わない。そこは Douga 自身のインストーラの更新が使っている。
   */
  releaseTag: 'gifmaker-latest',
  /** 公式の取得元。設定が空ならここを使う。場所が変わってもここを直せば全員に効く */
  defaultSource: 'Mitsukiiiiii770/Douga-',
  /** 取得元を上書きする設定の鍵 */
  sourceKey: 'gifmakerSource',
  /** 話せる約束の版。配布物の protocol がこれと違えば取り込まない */
  protocol: 1,
  label: 'GIF 機能'
});
