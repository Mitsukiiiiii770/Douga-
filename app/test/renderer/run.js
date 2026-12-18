'use strict';

/**
 * 画面（renderer）を本物の Electron で動かして確かめる。
 *
 *   npm run test:renderer
 *   （Linux では xvfb-run -a npm run test:renderer）
 *
 * ふだんの検査は画面のコードを文字として見ているだけなので、「書いてあるか」
 * しか分からない。webview のように、呼ぶ時機を外すと黙って無視されるものは、
 * 実際に動かさないと分からない。
 *
 * 実際、前回のタブを開き直したとき 1 枚目だけ白紙になる不具合を、これで
 * 見つけた（読み込みの準備ができる前に行き先を入れていた）。
 */

const { spawnSync } = require('child_process');
const path = require('path');

const electron = require('electron');
const CASE = path.join(__dirname, 'case.js');

let failures = 0;
let total = 0;

function group(name) {
  console.log(`\n# ${name}`);
}

function check(name, condition, detail) {
  total++;
  console.log(`${condition ? '  ok  ' : ' FAIL '} ${name}`);
  if (!condition) {
    failures++;
    if (detail !== undefined) console.log('        →', JSON.stringify(detail));
  }
}

/** 画面を 1 つ開いて、タブの様子を読む */
function openCase({ settings, session, then, extra }) {
  const args = [
    CASE,
    '--no-sandbox',
    '--disable-gpu',
    `--settings=${JSON.stringify(settings)}`,
    `--session=${JSON.stringify(session)}`,
  ];
  if (then) args.push(`--then=${then}`);
  if (extra) args.push(`--extra=${extra}`);
  const done = spawnSync(electron, args, { encoding: 'utf8', timeout: 90000 });
  const out = `${done.stdout || ''}`;
  const pick = (head) => {
    const line = out.split('\n').find((l) => l.startsWith(head));
    try {
      return line ? JSON.parse(line.slice(head.length)) : null;
    } catch {
      return null;
    }
  };
  return { tabs: pick('TABS '), after: pick('AFTER '), extra: pick('EXTRA '), out };
}

group('前回のタブを開き直す');
const back = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5 },
  session: {
    tabs: [{ url: 'https://example.com/one' }, { url: 'https://example.net/two' }],
    activeIndex: 0,
  },
  then: 'activateTab(browseTabs[1])',
});
const tabs = back.tabs || [];
check('画面が開く', !!back.tabs, back.out.slice(-300));
check('2 枚とも並ぶ', tabs.length === 2, tabs);
check('1 枚目は本当に開く', tabs[0] && tabs[0].url === 'https://example.com/one', tabs[0]);
check(
  '1 枚目の題が入る',
  tabs[0] && tabs[0].title !== '新しいタブ',
  '準備ができる前に行き先を入れると、白紙のまま残る',
);
check(
  '2 枚目も読み込む（題を出すため）',
  tabs[1] && tabs[1].url === 'https://example.net/two',
  tabs[1],
);
check(
  '2 枚目の題が入る',
  tabs[1] && tabs[1].title !== '新しいタブ' && tabs[1].title !== 'example.net',
  '読み込まないと、タブに出せるのが行き先の名前だけになる',
);
check('2 枚目は音を消しておく', tabs[1] && tabs[1].muted === true, tabs[1]);
check('1 枚目は音を消さない', tabs[0] && tabs[0].muted === false, tabs[0]);

const after = back.after || [];
check('表に出したら音を戻す', after[1] && after[1].muted === false, after[1]);

group('「開くまで読み込まない」を選んだとき');
const lazy = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5, backgroundTabs: 'defer' },
  session: {
    tabs: [{ url: 'https://example.com/one' }, { url: 'https://example.net/two' }],
    activeIndex: 0,
  },
  then: 'activateTab(browseTabs[1])',
});
const held = lazy.tabs || [];
check('2 枚目は読み込まない', held[1] && held[1].waiting === 'https://example.net/two', held[1]);
check('行き先の名前を出す', held[1] && held[1].title === 'example.net', held[1]);
check(
  '開けば読み込む',
  (lazy.after || [])[1] && lazy.after[1].url === 'https://example.net/two',
  (lazy.after || [])[1],
);

group('タブに標準を合わせたときの小窓');
const hover = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5 },
  session: {
    tabs: [{ url: 'https://example.com/one' }, { url: 'https://example.net/two' }],
    activeIndex: 0,
  },
  then:
    "planTabCard(browseTabs[1], document.querySelectorAll('.browse-tab')[1]);" +
    "showTabCard(browseTabs[1], document.querySelectorAll('.browse-tab')[1]);",
  // 中身はページに聞きに行くので、答えが返って出し直されるまで待つ（--then の後の待ち）
  extra:
    "JSON.stringify({" +
    "  hidden: document.getElementById('tab-card').hidden," +
    "  title: document.getElementById('tab-card-title').textContent," +
    "  place: document.getElementById('tab-card-place').textContent," +
    "  text: document.getElementById('tab-card-text').textContent," +
    "  textShown: !document.getElementById('tab-card-text').hidden," +
    "  shown: !document.getElementById('tab-card-shot').hidden })",
});
const card = hover.extra;
check('小窓が出る', card && card.hidden === false, card);
check('題が入る', card && card.title && card.title !== '新しいタブ', card);
check('行き先が入る', card && card.place === 'example.net/two', card);
check('中身の説明が入る', card && card.text && card.text.length > 10, card);
check('説明の行が出る', card && card.textShown === true, card);

group('ページが自分で絵を出しているとき');
// og:image を出しているページ。一度も表に出していないタブでも絵が出るはず
const POSTER =
  'data:text/html;charset=utf-8,%3C%21doctype%20html%3E%3Cmeta%20charset%3D%22utf-8%22%3E%3Cmeta%20property%3D%22og%3Aimage%22%20content%3D%22https%3A//i.example/thumb.jpg%22%3E%3Cmeta%20property%3D%22og%3Adescription%22%20content%3D%22%E3%81%93%E3%81%AE%E3%83%9A%E3%83%BC%E3%82%B8%E3%81%AE%E8%AA%AC%E6%98%8E%22%3E%3Ctitle%3E%E8%A9%A6%E3%81%97%E3%81%AE%E3%83%9A%E3%83%BC%E3%82%B8%3C/title%3E%3Cp%3E%E6%9C%AC%E6%96%87';
const told = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5 },
  session: { tabs: [{ url: 'https://example.com/one' }, { url: POSTER }], activeIndex: 0 },
  then:
    "planTabCard(browseTabs[1], document.querySelectorAll('.browse-tab')[1]);" +
    "showTabCard(browseTabs[1], document.querySelectorAll('.browse-tab')[1]);",
  extra:
    "JSON.stringify({" +
    "  src: document.getElementById('tab-card-shot').getAttribute('src')," +
    "  text: document.getElementById('tab-card-text').textContent })",
});
check(
  'ページの絵を小窓に出す',
  told.extra && told.extra.src === 'https://i.example/thumb.jpg',
  told.extra,
);
check('ページの説明を出す', told.extra && told.extra.text === 'このページの説明', told.extra);

group('ホームの札を押したとき');
const tile = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5 },
  session: {
    tabs: [{ url: 'https://example.com/one' }, { url: 'https://example.net/two' }],
    activeIndex: 0,
  },
  then: "openInBrowse('https://example.org/')",
});
const opened = tile.after || [];
check('新しいタブが増える', opened.length === 3, opened);
check('そこが開く', opened[2] && opened[2].url === 'https://example.org/', opened[2]);
check(
  '見ていたページは残る',
  opened[0] && opened[0].url === 'https://example.com/one',
  opened[0],
);

group('ホームの札を押したが、タブが上限のとき');
const full = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 2 },
  session: {
    tabs: [{ url: 'https://example.com/one' }, { url: 'https://example.net/two' }],
    activeIndex: 0,
  },
  then: "openInBrowse('https://example.org/')",
});
const capped = full.after || [];
check('増やさない', capped.length === 2, capped);
check('今のタブで開く', capped[0] && capped[0].url === 'https://example.org/', capped[0]);

group('開き直さない設定のとき');
const fresh = openCase({
  settings: { restoreTabs: false, browseHomePage: 'https://example.org/', maxBrowseTabs: 5 },
  session: null,
});
check('1 枚だけ', (fresh.tabs || []).length === 1, fresh.tabs);
check(
  '最初のページへ行く',
  fresh.tabs && fresh.tabs[0] && fresh.tabs[0].url === 'https://example.org/',
  fresh.tabs,
);

console.log(
  failures === 0 ? `\nrenderer: ${total} 件すべて成功` : `\nrenderer: ${failures} / ${total} 件 失敗`,
);
process.exit(failures === 0 ? 0 : 1);
