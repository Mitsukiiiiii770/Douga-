'use strict';

/**
 * 裏で開いたタブをどう扱うか。
 *
 * 読み込まないと通信も CPU も使わないが、題が分からない。タブに出せるのが
 * 「youtube.com」だけでは、何のタブか見分けられない。
 *
 * 読み込めば題は出るが、そのまま置くと見てもいない動画が鳴り出す。
 * 音を消すだけでも流れ続けるので、通信も CPU も使い続け、いざ開くと
 * 途中から始まる。既定では、読み込んだうえで再生を止めておく。
 * 表に出したときに、止めたものだけ動かし、音を戻す。
 */

const MODES = [
  { id: 'hold', name: '読み込むが、再生は止めておく（おすすめ）' },
  { id: 'muted', name: '音を消して読み込む（動画は流れ続ける）' },
  { id: 'defer', name: '開くまで読み込まない（通信を使わない）' },
  { id: 'full', name: 'そのまま読み込む' }
];

const DEFAULT = 'hold';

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
 * hold は「読み込むが動かさない」。音を消すだけでは動画は流れ続けるので、
 * 再生そのものを押さえる。小窓を覗いている間と、表に出したときだけ動かす。
 *
 * @param {string} mode 設定
 * @param {boolean} focus そのタブを表に出すか
 * @returns {{load: boolean, muted: boolean, hold: boolean}}
 */
function planFor(mode, focus) {
  // 表に出すタブは、いつでもそのまま読み込んで鳴らす
  if (focus) return { load: true, muted: false, hold: false };
  if (mode === 'defer') return { load: false, muted: false, hold: false };
  if (mode === 'full') return { load: true, muted: false, hold: false };
  if (mode === 'muted') return { load: true, muted: true, hold: false };
  return { load: true, muted: true, hold: true };
}

module.exports = { MODES, DEFAULT, modeFrom, planFor };
