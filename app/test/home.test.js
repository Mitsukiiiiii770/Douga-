'use strict';

/**
 * 札に出す中身の集め方を検証する。
 *
 * 見えていない札のために履歴を数えたりディスクを読んだりすると、
 * 置いていないものの分だけ画面が重くなる。頼まれた分しか集めないこと、
 * 落とし済みのものを「まだ落としていない」側に残さないことを見る。
 */

const { group, check, done } = require('./helper');
const home = require('../src/main/home');
const store = require('../src/main/browse-store');

const fs = require('fs');
const os = require('os');
const path = require('path');

function freshStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'douga-home-'));
  store.useFile(path.join(dir, 'browse-data.json'));
  return dir;
}

const job = (over) => ({
  id: 'j1',
  title: '題',
  url: 'https://a.example/v',
  status: 'completed',
  progress: 0,
  addedAt: 1,
  ...over
});

(() => {
  group('頼まれた分だけ集める');
  freshStore();
  const only = home.collect(['recent'], [job()]);
  check('頼んだものは入る', Array.isArray(only.recent));
  check('頼んでいないものは入らない', only.sites === undefined && only.disk === undefined);
  check('何も頼まなければ空', Object.keys(home.collect([], [job()])).length === 0);
  check('配列でなくても落ちない', Object.keys(home.collect(null, null)).length === 0);

  group('最近落としたもの');
  const recent = home.recent([
    job({ id: 'a', status: 'completed' }),
    job({ id: 'b', status: 'downloading' }),
    job({ id: 'c', status: 'error' })
  ]);
  check('完了したものだけ', recent.length === 1 && recent[0].id === 'a');
  check('保存先を持つ', 'filePath' in recent[0], '押して開けるように');
  check(
    '件数に上限がある',
    home.recent(Array.from({ length: 50 }, (_, i) => job({ id: `x${i}` }))).length === home.PER_CARD
  );

  group('進行中');
  const running = home.running([
    job({ id: 'a', status: 'completed' }),
    job({ id: 'b', status: 'downloading', progress: 42 }),
    job({ id: 'c', status: 'interrupted' })
  ]);
  check('動いているものだけ', running.length === 2);
  check('完了は出さない', !running.some((j) => j.id === 'a'), '終われば自動で消える');
  check('進み具合を持つ', running.find((j) => j.id === 'b').percent === 42);

  group('見たけど落としていない');
  freshStore();
  store.seeVideo({ url: 'https://a.example/v', title: '落とした方' });
  store.seeVideo({ url: 'https://b.example/w', title: 'まだの方' });
  const left = home.unfetched([job({ url: 'https://a.example/v' })]);
  check('落としたものは消える', left.length === 1 && left[0].url === 'https://b.example/w');
  check(
    '計測用の付け足しが違っても同じ動画とみなす',
    home.unfetched([job({ url: 'https://b.example/w?utm_source=x' })]).length === 1,
    '付け足し違いで二重に残らないように'
  );

  group('見かけた動画の控え');
  freshStore();
  store.seeVideo({ url: 'https://a.example/v', title: '一度目' });
  store.seeVideo({ url: 'https://a.example/v?utm_source=x', title: '二度目' });
  check('同じページは 1 件にまとまる', store.seenVideos().length === 1);
  check('題は新しいほうで上書きする', store.seenVideos()[0].title === '二度目');
  check('白紙は控えない', store.seeVideo({ url: 'about:blank' }) === null);
  check(
    '持つのは URL と題と時刻だけ',
    Object.keys(store.seenVideos()[0]).sort().join(',') === 'at,title,url',
    '配信 URL は時間で切れるうえ鍵が混ざるので残さない'
  );
  check('外せる', store.forgetSeenVideo('https://a.example/v') === true);
  check('外れている', store.seenVideos().length === 0);
  check('無いものを外しても落ちない', store.forgetSeenVideo('https://none.example/') === false);

  freshStore();
  for (let i = 0; i < store.MAX_SEEN_VIDEOS + 10; i++) {
    store.seeVideo({ url: `https://s${i}.example/v` });
  }
  check('上限で頭打ちになる', store.seenVideos().length === store.MAX_SEEN_VIDEOS);

  group('よく見るサイト');
  freshStore();
  store.addHistory({ url: 'https://www.a.example/1' });
  store.addHistory({ url: 'https://b.example/1' });
  store.addHistory({ url: 'https://www.a.example/2' });
  const sites = home.sites();
  check('多く見たサイトが先', sites[0].host === 'a.example' && sites[0].count === 2);
  check('www は落とす', !sites.some((s) => s.host.startsWith('www.')));
  check(
    'ページではなくサイトで数える',
    sites.length === 2,
    '同じサイトの別ページで票が割れると、よく使う場所が上に来ない'
  );
})();

done('home');
