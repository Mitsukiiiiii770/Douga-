'use strict';

/**
 * ブラウザのタブ数の上限。
 *
 * 既定は無制限。昔は 5 枚で打ち止めにしていて、それが設定ファイルにも
 * 書かれてしまっていたので、一度だけ外す手当ても要る（settings.js）。
 */

const fs = require('fs');
const path = require('path');
const { group, check, done } = require('./helper');
const limit = require('../src/shared/tab-limit');
// helper が差し替えた偽の electron。設定ファイルの置き場を借りる
const { app } = require('electron');

(() => {
  group('設定の値を読む');
  check('書かれていなければ無制限', limit.limitFrom({}) === limit.NO_LIMIT);
  check('設定そのものが無くても落ちない', limit.limitFrom(null) === limit.NO_LIMIT);
  check('0 は無制限', limit.limitFrom({ maxBrowseTabs: 0 }) === limit.NO_LIMIT);
  check('数はそのまま', limit.limitFrom({ maxBrowseTabs: 7 }) === 7);
  check('文字で書かれていても読む', limit.limitFrom({ maxBrowseTabs: '7' }) === 7);
  check('小数は切り捨て', limit.limitFrom({ maxBrowseTabs: 7.9 }) === 7);
  check('負の数は無制限とみなす', limit.limitFrom({ maxBrowseTabs: -3 }) === limit.NO_LIMIT);
  check('数でなければ無制限', limit.limitFrom({ maxBrowseTabs: 'たくさん' }) === limit.NO_LIMIT);
  check('桁違いの値は切る', limit.limitFrom({ maxBrowseTabs: 99999 }) === limit.MAX_LIMIT);
  check('上限の上限は 1 桁や 2 桁ではない', limit.MAX_LIMIT >= 100);
})();

(() => {
  group('あと 1 枚開けるか');
  check('無制限なら何枚でも開く', limit.canOpen(1000, limit.NO_LIMIT));
  check('無制限の指定が無くても開く', limit.canOpen(1000));
  check('上限まではまだ開く', limit.canOpen(4, 5));
  check('上限に達したら開かない', !limit.canOpen(5, 5));
  check('上限を超えていても開かない', !limit.canOpen(9, 5));
  check('1 枚も無ければ必ず開く', limit.canOpen(0, 5));
  check('枚数が壊れていても落ちない', limit.canOpen(null, 5));
  check('上限 1 でも 1 枚目は開く', limit.canOpen(0, 1));
  check('上限 1 なら 2 枚目は開かない', !limit.canOpen(1, 1));
})();

(() => {
  group('設定の欄に出す言い方');
  check('0 は無制限', limit.limitWord(0) === '無制限');
  check('数は枚数で言う', limit.limitWord(6) === '6 枚');
  check('おかしな値も無制限', limit.limitWord('たくさん') === '無制限');
})();

(() => {
  group('昔の設定ファイルから読む');
  const file = path.join(app.getPath('userData'), 'settings.json');
  // 初期値もファイルに書かれていたので、上限 5 がそのまま残っている
  fs.writeFileSync(file, JSON.stringify({ maxBrowseTabs: 5 }));
  const freed = require('../src/main/settings').get();
  check('昔書かれた 5 枚の上限は外れる', limit.limitFrom(freed) === limit.NO_LIMIT, freed.maxBrowseTabs);
  check('外したことを覚える', freed.tabLimitFreed === true);

  // 一度外した後に、自分で付け直した上限まで消してはいけない
  delete require.cache[require.resolve('../src/main/settings')];
  fs.writeFileSync(file, JSON.stringify({ maxBrowseTabs: 3, tabLimitFreed: true }));
  const mine = require('../src/main/settings').get();
  check('自分で付けた上限は残る', limit.limitFrom(mine) === 3, mine.maxBrowseTabs);
})();

done();
