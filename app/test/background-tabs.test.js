'use strict';

/**
 * 裏で開いたタブをどう扱うか。
 *
 * 読み込まないと通信も CPU も使わないが、題が分からない。タブに出せるのが
 * 「youtube.com」だけでは見分けられない。読み込めば題は出るが、そのまま
 * 置くと見てもいない動画が鳴り出す。
 */

const { group, check, done } = require('./helper');
const tabs = require('../src/shared/background-tabs');

(() => {
  group('設定の読み取り');
  check('既定は音を消して読み込む', tabs.modeFrom({}) === 'muted');
  check('何も渡されなくても落ちない', tabs.modeFrom(null) === 'muted');
  check('知らない値は既定に戻す', tabs.modeFrom({ backgroundTabs: 'なにか' }) === 'muted');
  check('選んだものを使う', tabs.modeFrom({ backgroundTabs: 'defer' }) === 'defer');
  check(
    '古い設定を引き継ぐ',
    tabs.modeFrom({ loadTabsNow: true }) === 'full',
    '「すぐ読み込む」を入れていた人の設定を黙って変えない'
  );
  check('古い設定が切ってあれば既定', tabs.modeFrom({ loadTabsNow: false }) === 'muted');
  check('新しい設定のほうが強い', tabs.modeFrom({ loadTabsNow: true, backgroundTabs: 'defer' }) === 'defer');

  group('表に出すタブ');
  for (const mode of ['muted', 'defer', 'full']) {
    const plan = tabs.planFor(mode, true);
    check(`${mode}：読み込む`, plan.load === true);
    check(`${mode}：音は消さない`, plan.muted === false, '見ているタブの音を消しても困るだけ');
  }

  group('裏のタブ');
  check('音を消して読み込む', JSON.stringify(tabs.planFor('muted', false)) === '{"load":true,"muted":true}');
  check('読み込まない指定', JSON.stringify(tabs.planFor('defer', false)) === '{"load":false,"muted":false}');
  check('そのまま読み込む指定', JSON.stringify(tabs.planFor('full', false)) === '{"load":true,"muted":false}');
  check('知らない指定は音を消して読み込む', tabs.planFor('なにか', false).muted === true);

  group('選べる中身');
  check('3 通りある', tabs.MODES.length === 3);
  check('全てに名前がある', tabs.MODES.every((m) => m.id && m.name));
  check('既定が中にある', tabs.MODES.some((m) => m.id === tabs.DEFAULT));
})();

done('background-tabs');
