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
function openCase({ settings, session, then }) {
  const args = [
    CASE,
    '--no-sandbox',
    '--disable-gpu',
    `--settings=${JSON.stringify(settings)}`,
    `--session=${JSON.stringify(session)}`,
  ];
  if (then) args.push(`--then=${then}`);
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
  return { tabs: pick('TABS '), after: pick('AFTER '), out };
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
check('2 枚目は開くまで読み込まない', tabs[1] && tabs[1].waiting === 'https://example.net/two', tabs[1]);
check('2 枚目にも行き先の名前が出る', tabs[1] && tabs[1].title === 'example.net', tabs[1]);

const after = back.after || [];
check('開けば読み込む', after[1] && after[1].url === 'https://example.net/two', after[1]);
check('待ちが残らない', after[1] && after[1].waiting === null, after[1]);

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
