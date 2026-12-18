'use strict';

/**
 * 裏で開いたタブをどう扱うか。
 *
 * 読み込まないと通信も CPU も使わないが、題が分からない。タブに出せるのが
 * 「youtube.com」だけでは、何のタブか見分けられない。
 *
 * 読み込めば題は出るが、そのまま置くと見てもいない動画が鳴り出す。
 * 音だけ消して読み込むのが、ふつうのブラウザに近く、困りごとも少ない。
 * 表に出したときに音を戻す。
 */

const MODES = [
  { id: 'muted', name: '音を消して読み込む（おすすめ）' },
  { id: 'defer', name: '開くまで読み込まない（通信を使わない）' },
  { id: 'full', name: 'そのまま読み込む' }
];

const DEFAULT = 'muted';

function modeFrom(settings) {
  const value = settings && settings.backgroundTabs;
  if (MODES.some((mode) => mode.id === value)) return value;
  // 古い設定からの引き継ぎ。「すぐ読み込む」を入れていた人はそのまま
  if (settings && settings.loadTabsNow === true) return 'full';
  return DEFAULT;
}

/**
 * そのタブをどうするか。
 *
 * @param {string} mode 設定
 * @param {boolean} focus そのタブを表に出すか
 * @returns {{load: boolean, muted: boolean}}
 */
function planFor(mode, focus) {
  // 表に出すタブは、いつでもそのまま読み込んで鳴らす
  if (focus) return { load: true, muted: false };
  if (mode === 'defer') return { load: false, muted: false };
  if (mode === 'full') return { load: true, muted: false };
  return { load: true, muted: true };
}

module.exports = { MODES, DEFAULT, modeFrom, planFor };
