'use strict';

/**
 * 裏で開いたタブをどう扱うか。
 *
 * 読み込まないと通信も CPU も使わないが、題が分からない。タブに出せるのが
 * 「youtube.com」だけでは見分けられない。読み込めば題は出るが、そのまま
 * 置くと見てもいない動画が鳴り出す。音を消しても流れ続けるので、
 * 既定は「読み込むが、再生は止めておく」。
 */

const { group, check, done } = require('./helper');
const tabs = require('../src/shared/background-tabs');

(() => {
  group('設定の読み取り');
  check('既定は読み込んで止めておく', tabs.modeFrom({}) === 'hold');
  check('何も渡されなくても落ちない', tabs.modeFrom(null) === 'hold');
  check('知らない値は既定に戻す', tabs.modeFrom({ backgroundTabs: 'なにか' }) === 'hold');
  check('選んだものを使う', tabs.modeFrom({ backgroundTabs: 'defer' }) === 'defer');
  check(
    '前の既定を選んでいた人はそのまま',
    tabs.modeFrom({ backgroundTabs: 'muted' }) === 'muted',
    '自分で選んだ設定を、こちらで勝手に変えない'
  );
  check(
    '古い設定を引き継ぐ',
    tabs.modeFrom({ loadTabsNow: true }) === 'full',
    '「すぐ読み込む」を入れていた人の設定を黙って変えない'
  );
  check('古い設定が切ってあれば既定', tabs.modeFrom({ loadTabsNow: false }) === 'hold');
  check('新しい設定のほうが強い', tabs.modeFrom({ loadTabsNow: true, backgroundTabs: 'defer' }) === 'defer');

  group('表に出すタブ');
  for (const mode of ['hold', 'muted', 'defer', 'full']) {
    const plan = tabs.planFor(mode, true);
    check(`${mode}：読み込む`, plan.load === true);
    check(`${mode}：音は消さない`, plan.muted === false, '見ているタブの音を消しても困るだけ');
    check(`${mode}：押さえない`, plan.hold === false, '見ているタブを止めても困るだけ');
  }

  group('裏のタブ');
  const plan = (mode) => JSON.stringify(tabs.planFor(mode, false));
  check('読み込んで、音を消して、止めておく', plan('hold') === '{"load":true,"muted":true,"hold":true}', plan('hold'));
  check('音を消すだけの指定', plan('muted') === '{"load":true,"muted":true,"hold":false}', plan('muted'));
  check('読み込まない指定', plan('defer') === '{"load":false,"muted":false,"hold":false}', plan('defer'));
  check('そのまま読み込む指定', plan('full') === '{"load":true,"muted":false,"hold":false}', plan('full'));
  check('知らない指定は既定と同じ', plan('なにか') === plan('hold'));

  group('選べる中身');
  check('4 通りある', tabs.MODES.length === 4, tabs.MODES.length);
  check('全てに名前がある', tabs.MODES.every((m) => m.id && m.name));
  check('既定が中にある', tabs.MODES.some((m) => m.id === tabs.DEFAULT));
  check('既定が先頭にある', tabs.MODES[0].id === tabs.DEFAULT, '選ぶときに最初に目に入る');
})();

done('background-tabs');
