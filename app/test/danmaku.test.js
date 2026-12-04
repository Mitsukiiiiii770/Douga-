'use strict';

/**
 * 弾幕コメントの扱いを検証する。
 *
 * 見るのは映像で、コメントは添え物。画面を覆いすぎないことと、
 * ページの中から来た文字をそのまま信じないことを確かめる。
 */

const vm = require('vm');
const { group, check, done } = require('./helper');
const d = require('../src/shared/danmaku');

(() => {
  group('設定の読み取り');
  const def = d.optionsFrom({});
  check('既定では流さない', def.enabled === false, '勝手に映像を覆わない');
  check('入れれば流す', d.optionsFrom({ danmaku: true }).enabled === true);
  check('既定の値が入る', def.seconds === 8 && def.fontSize === 24 && def.lanes === 10);
  check(
    '小さすぎる値は下限で止める',
    d.optionsFrom({ danmakuSeconds: 0, danmakuFontSize: 1, danmakuLanes: 0 }).seconds === 3
  );
  check(
    '大きすぎる値は上限で止める',
    d.optionsFrom({ danmakuLanes: 999 }).lanes === d.MAX_LANES,
    '行を増やしすぎると映像が文字で埋まる'
  );
  check('数でない値は既定に戻す', d.optionsFrom({ danmakuSeconds: 'あ' }).seconds === 8);
  check('濃さは 1 を超えない', d.optionsFrom({ danmakuOpacity: 5 }).opacity === 1);

  group('流す文字にする');
  check('前後の空白を落とす', d.cleanText('  こんにちは  ') === 'こんにちは');
  check('改行は 1 行にする', d.cleanText('あ\nい\nう') === 'あ い う', '行がずれないように');
  check('空なら空', d.cleanText('   ') === '');
  check('null でも落ちない', d.cleanText(null) === '');
  const long = 'あ'.repeat(200);
  check('長すぎる文字は切る', d.cleanText(long).length === d.MAX_LENGTH, d.cleanText(long).length);
  check('切ったことが分かる', d.cleanText(long).endsWith('…'));
  check('ちょうどの長さは切らない', d.cleanText('い'.repeat(d.MAX_LENGTH)).length === d.MAX_LENGTH);

  group('どの行に流すか');
  check('空いている行を上から使う', d.pickLane([0, 0, 0], 100) === 0);
  check('ふさがっている行は飛ばす', d.pickLane([200, 0, 0], 100) === 1);
  check(
    '全部ふさがっていたら、いちばん早く空く行',
    d.pickLane([500, 300, 400], 100) === 1,
    '捨てると勢いのある配信でコメントが見えなくなる'
  );
  check('ちょうど空いた行は使える', d.pickLane([100, 500], 100) === 0);
  check('行が無ければ 0', d.pickLane([], 100) === 0);
  check('配列でなくても落ちない', d.pickLane(null, 100) === 0);

  group('行が空くまでの時間');
  const busy = (textWidth, viewWidth, durationMs) => d.laneBusyMs({ textWidth, viewWidth, durationMs });
  check('文字が長いほど長く空ける', busy(400, 1000, 8000) > busy(100, 1000, 8000));
  check('画面が広いほど短くて済む', busy(200, 2000, 8000) < busy(200, 500, 8000));
  check('流れる時間より短い', busy(200, 1000, 8000) < 8000);
  check('時間が 0 なら 0', busy(200, 1000, 0) === 0);
  check('幅が 0 でも落ちない', Number.isFinite(busy(0, 0, 8000)));
})();

(() => {
  group('ページへ入れる形');
  const src = d.pageScript({ danmaku: true, danmakuLanes: 5 });
  check('構文として通る', (() => {
    try {
      new vm.Script(src);
      return true;
    } catch {
      return false;
    }
  })());
  check('判断の中身を書き写していない', src.includes('pickLane') && src.includes('laneBusyMs'));
  check('設定が埋まっている', src.includes('"lanes":5'), '開いたまま変えても効くように');
  check('二重に入れない', src.includes('__dougaDanmaku'));
  // 目印に " が含まれるため、埋め込まれた形（\\" になる）で照らす
  const embedded = (sel) => src.includes(JSON.stringify(sel).slice(1, -1));
  check('目印が全て入っている', d.CHAT_ITEMS.every(embedded), d.CHAT_ITEMS.filter((x) => !embedded(x)));
  check('本文の目印も入っている', d.CHAT_TEXT.every(embedded));
  check(
    '開いた時点の溜まりは流さない',
    src.includes('if (live) send'),
    '何十件も一度に流れると映像が文字で埋まる'
  );
  check(
    '他のフレームから来た文字も整えてから出す',
    /show\(cleanText\(data\.text\)\)/.test(src),
    'ページの中から来るので、長さと改行をこちらでも揃える'
  );
  check('操作の邪魔をしない', src.includes("pointerEvents: 'none'"));
  check('切ったら消す', src.includes('state.layer.remove()'));
})();

done('danmaku');
