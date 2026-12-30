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
function openCase({ settings, session, then, extra, steps, bookmarks }) {
  const args = [
    CASE,
    '--no-sandbox',
    '--disable-gpu',
    `--settings=${JSON.stringify(settings)}`,
    `--session=${JSON.stringify(session)}`,
  ];
  if (bookmarks) args.push(`--bookmarks=${JSON.stringify(bookmarks)}`);
  if (then) args.push(`--then=${then}`);
  if (extra) args.push(`--extra=${extra}`);
  for (const step of steps || []) args.push(`--step=${step}`);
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
  const step = (steps || []).map((_, i) => pick(`STEP${i} `));
  return { tabs: pick('TABS '), after: pick('AFTER '), extra: pick('EXTRA '), step, out };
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

group('小窓にページを映さない設定のとき');
const hover = openCase({
  // 映さない設定では、代わりに題・行き先・ページの説明を出す
  settings: { restoreTabs: true, maxBrowseTabs: 5, tabPreviewLive: false },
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

/**
 * 動画が 1 つ載っているだけのページ。
 *
 * 言われた一度きりで諦めず、鳴らしにいき続ける。YouTube のような所は
 * これと同じで、止めてもまた動き出そうとする。一度きりのページで試すと、
 * こちらが止めたのか、そもそも始まっていないのか見分けられない。
 */
function videoPage() {
  const file = path.join(__dirname, '..', 'fixtures', 'tiny-video.mp4');
  const movie = `data:video/mp4;base64,${require('fs').readFileSync(file).toString('base64')}`;
  const html = [
    '<!doctype html><meta charset="utf-8"><title>動く絵</title>',
    `<video id="v" src="${movie}" loop muted playsinline></video>`,
    '<script>const v=document.getElementById("v");',
    'const go=()=>v.play().catch(()=>{});go();setInterval(go,300);</script>'
  ].join('');
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

/** そのタブの動画の様子を読む文 */
const watch = (i) =>
  '(async () => {' +
  `  const tab = browseTabs[${i}];` +
  '  let page = null;' +
  '  try {' +
  '    page = JSON.parse(await tab.view.executeJavaScript(' +
  '      \'JSON.stringify({paused: document.getElementById("v").paused,' +
  '        time: document.getElementById("v").currentTime,' +
  '        floating: document.pictureInPictureElement === document.getElementById("v")})\'));' +
  '  } catch (e) { page = null; }' +
  '  return JSON.stringify({ paused: page && page.paused, time: page && page.time,' +
  '    floating: page && page.floating,' +
  "    peek: tab.view.classList.contains('is-peek'), hidden: tab.view.hidden," +
  "    still: !document.getElementById('tab-card-shot').hidden," +
  '    muted: tab.view.isAudioMuted() });' +
  '})()';

group('裏のタブの動画');
const paused = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5 },
  session: { tabs: [{ url: 'https://example.com/one' }, { url: videoPage() }], activeIndex: 0 },
  extra: watch(1),
  steps: [
    "showTabCard(browseTabs[1], document.querySelectorAll('.browse-tab')[1])",
    'hideTabCard()',
    'activateTab(browseTabs[1])',
  ],
});
const [peeking, closed, shown] = paused.step || [];
check('裏にいる間は止めておく', paused.extra && paused.extra.paused === true, paused.extra);
// 鳴らしにいく隙に 1 コマだけ進むことはある。流れ続けていれば数秒進む
check('裏にいる間はほとんど進まない', paused.extra && paused.extra.time < 0.5, paused.extra);
check('裏にいる間は音も消す', paused.extra && paused.extra.muted === true, paused.extra);
check('小窓を覗いたら動く', peeking && peeking.paused === false, peeking);
check('覗いている間も音は消したまま', peeking && peeking.muted === true, peeking);
check('小窓にページそのものを映す', peeking && peeking.peek === true, peeking);
check('映している間は、止まった絵は出さない', peeking && peeking.still === false, peeking);
check('閉じたらまた止まる', closed && closed.paused === true, closed);
check('閉じたら元の置き方に戻す', closed && closed.peek === false && closed.hidden === true, closed);
check('表に出したら動く', shown && shown.paused === false, shown);
check('表に出したら音も戻す', shown && shown.muted === false, shown);

group('「音を消すだけ」を選んだとき');
// 止める仕掛けが本当に効いているかは、切ったときに流れることでしか分からない
const loud = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5, backgroundTabs: 'muted' },
  session: { tabs: [{ url: 'https://example.com/one' }, { url: videoPage() }], activeIndex: 0 },
  extra: watch(1),
  steps: ['null'],
});
check('裏でも流れ続ける', loud.extra && loud.extra.paused === false, loud.extra);
check(
  '放っておくと進んでいく',
  loud.extra && (loud.step[0] || {}).time > loud.extra.time,
  [loud.extra, (loud.step || [])[0]],
);
check('音は消えている', loud.extra && loud.extra.muted === true, loud.extra);

group('まだ読み込んでいないタブを、小窓で覗いたとき');
const woke = openCase({
  // 「開くまで読み込まない」＋「覗いている間に読み込む」を両方入れた場合
  settings: {
    restoreTabs: true,
    maxBrowseTabs: 5,
    backgroundTabs: 'defer',
    tabPreviewLoads: true,
  },
  session: { tabs: [{ url: 'https://example.com/one' }, { url: videoPage() }], activeIndex: 0 },
  extra: watch(1),
  steps: ["showTabCard(browseTabs[1], document.querySelectorAll('.browse-tab')[1])"],
});
const woken = (woke.step || [])[0];
check('覗く前は読み込まない', woke.extra && woke.extra.paused === null, woke.extra);
check('覗いたら読み込んで映す', woken && woken.peek === true, woken);
check('そのときも音は消したまま', woken && woken.muted === true, woken);

group('表で開いたタブを、裏へ回したとき');
// 作られ方に関わらず、裏にいるタブは止める。設定をそのつど見ているか
const sent = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5 },
  session: { tabs: [{ url: videoPage() }, { url: 'https://example.com/two' }], activeIndex: 0 },
  extra: watch(0),
  steps: ['activateTab(browseTabs[1])', 'null', 'activateTab(browseTabs[0])'],
});
const [behind, still, again] = sent.step || [];
check('表にいる間は動く', sent.extra && sent.extra.paused === false, sent.extra);
check('裏へ回したら止まる', behind && behind.paused === true, behind);
check(
  '裏にいる間はほとんど進まない',
  behind && still && still.time - behind.time < 0.5,
  [behind, still],
);
check('戻せばまた動く', again && again.paused === false, again);

group('動画を浮かせたとき');
const floated = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5 },
  session: { tabs: [{ url: videoPage() }, { url: 'https://example.com/two' }], activeIndex: 0 },
  extra: watch(0),
  steps: ["$('browse-pip').click()", 'activateTab(browseTabs[1])', 'null'],
});
const [floating, away, later] = floated.step || [];
check('浮かせる前は浮いていない', floated.extra && floated.extra.floating === false, floated.extra);
check('ボタンで浮く', floating && floating.floating === true, floating);
check('浮かせたら動いたまま', floating && floating.paused === false, floating);
check('裏へ回しても浮いたまま', away && away.floating === true, away);
check(
  '裏へ回しても止めない',
  away && away.paused === false,
  '浮かせたのに止まったら、浮かせた意味がない',
);
check('裏へ回しても進み続ける', away && later && later.time > away.time, [away, later]);
check('裏へ回しても音は消さない', away && away.muted === false, away);

/**
 * 生配信のページ。終わりが無い（duration が Infinity）映像を流す。
 * ツイッチのような配信と同じ形を、外へ出ずに作る
 */
function livePage() {
  return 'file://' + path.join(__dirname, '..', 'fixtures', 'live-page.html');
}

group('種類ごとの分け先を設定から変える');
const kindUi = openCase({
  settings: { restoreTabs: false, browseHomePage: 'about:blank', sortByKind: true },
  session: null,
  extra:
    "JSON.stringify({ on: document.getElementById('sort-by-kind').checked," +
    " shown: document.getElementById('kind-folders').hidden === false," +
    " names: [...document.querySelectorAll('#kind-folders input[data-kind]')]" +
    "   .map((f) => f.dataset.kind + ':' + f.value)," +
    " saved: dougaProbe.saved() })",
  steps: [
    "showTab('settings')",
    // 名前を付け替える
    "(() => { const f = document.querySelector('#kind-folders input[data-kind=\"doc\"]');" +
    " f.value = 'Documents'; f.dispatchEvent(new Event('change')); })()",
    // フォルダに使えない字は、その場で直される
    "(() => { const f = document.querySelector('#kind-folders input[data-kind=\"video\"]');" +
    " f.value = 'a/b'; f.dispatchEvent(new Event('change')); })()",
    // 切ると、名前の欄も引っ込む
    "(() => { const b = document.getElementById('sort-by-kind');" +
    " b.checked = false; b.dispatchEvent(new Event('change')); })()"
  ]
});
const [shownUi, renamedUi, cleanedUi, offUi] = kindUi.step || [];
check('種類ごとの欄が出る', shownUi && shownUi.shown === true, shownUi);
check('既定の名前が入っている', (shownUi && shownUi.names || []).includes('doc:資料'), shownUi);
check('GIF も別に並ぶ', (shownUi && shownUi.names || []).includes('gif:GIF'), shownUi);
check(
  '付け替えたら覚える',
  renamedUi && renamedUi.saved && renamedUi.saved.kindFolders &&
    renamedUi.saved.kindFolders.doc === 'Documents',
  renamedUi && renamedUi.saved,
);
check(
  'フォルダに使えない字は、その場で直す',
  cleanedUi && cleanedUi.saved.kindFolders.video === 'a_b',
  cleanedUi && cleanedUi.saved,
);
check(
  '付け替えていないものは覚えない',
  cleanedUi && cleanedUi.saved.kindFolders.image === undefined,
  cleanedUi && cleanedUi.saved,
);
check('切れる', offUi && offUi.saved.sortByKind === false, offUi && offUi.saved);
check('切ると名前の欄も引っ込む', offUi && offUi.shown === false, offUi);

group('画面を分けて、同時に見る');
/*
 * 配信は「同時に 2 つ走っている」見方をする。タブを行き来すると
 * 見ていないほうが止まるので、並べて出せるようにした。
 * 本当に 4 枚とも映っていて、音が 1 つだけ鳴っているかを見る。
 */
const splitLook =
  '(async () => {' +
  '  const wait = (ms) => new Promise((r) => setTimeout(r, ms));' +
  '  await wait(300);' +
  '  const panes = browseTabs.map((t) => ({' +
  '    shown: t.view.hidden === false,' +
  '    cell: t.view.style.gridArea || null,' +
  '    muted: t.view.isAudioMuted(),' +
  "    loud: t.view.classList.contains('is-loud')" +
  '  }));' +
  '  return JSON.stringify({ panes,' +
  "    split: browseHost().classList.contains('is-split')," +
  "    four: browseHost().classList.contains('split-four')," +
  "    tags: document.querySelectorAll('.pane-tag').length });" +
  '})()';
const fourUp = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 0, splitLayout: 'four', backgroundTabs: 'muted' },
  session: {
    tabs: [
      { url: 'about:blank#a' },
      { url: 'about:blank#b' },
      { url: 'about:blank#c' },
      { url: 'about:blank#d' }
    ],
    activeIndex: 0
  },
  extra: splitLook,
  steps: [
    'null',
    // 2 枚目を選ぶ。音がそちらへ移る
    'activateTab(browseTabs[1])',
    // 全部鳴らす設定に変える
    "(() => { const s = document.getElementById('split-sound');" +
    " s.value = 'all'; s.dispatchEvent(new Event('change')); })()",
    // 分けるのをやめる
    "(() => { const s = document.getElementById('split-layout');" +
    " s.value = 'one'; s.dispatchEvent(new Event('change')); })()"
  ]
});
const [four, moved, allLoud, backToOne] = fourUp.step || [];
const shownIn = (got) => ((got && got.panes) || []).filter((p) => p.shown).length;
const quietIn = (got) => ((got && got.panes) || []).filter((p) => p.shown && p.muted).length;
check('4 枚とも映る', shownIn(four) === 4, four);
check('枠に割り当てられる', (four && four.panes || []).every((p) => !!p.cell), four);
check('4 分割の形になる', four && four.four === true, four);
check('枠の見出しが 4 つ出る', four && four.tags === 4, four);
check('鳴るのは 1 つだけ', quietIn(four) === 3, four);
check('鳴っているのは選んでいる枠', four && four.panes[0].muted === false, four);
check('どれを聞いているかが見て分かる', four && four.panes[0].loud === true, four);
check('選び直すと音が移る', moved && moved.panes[1].muted === false, moved);
check('前のものは黙る', moved && moved.panes[0].muted === true, moved);
check('印も移る', moved && moved.panes[1].loud === true && moved.panes[0].loud === false, moved);
check('全部鳴らす設定にすると、全部鳴る', quietIn(allLoud) === 0, allLoud);
check('分けるのをやめたら 1 枚だけ', shownIn(backToOne) === 1, backToOne);
check('分けた形も外れる', backToOne && backToOne.split === false, backToOne);

group('次のページも辿って集める');
/*
 * 作り物の答えでは、fetch も DOMParser も robots.txt も通らない。
 * 小さなサーバーを立てて 3 ページ置き、本当に辿れるかを見る。
 * 相手を殴らないための歯止め（robots.txt）も、実物で確かめる。
 */
function runCrawl(robots) {
  const done = spawnSync(
    electron,
    [path.join(__dirname, 'crawl-case.js'), '--no-sandbox', '--disable-gpu', `--robots=${robots}`],
    { encoding: 'utf8', timeout: 120000 }
  );
  const line = `${done.stdout || ''}`.split('\n').find((l) => l.startsWith('CRAWLED '));
  try {
    return line ? JSON.parse(line.slice('CRAWLED '.length)) : null;
  } catch {
    return null;
  }
}
const crawled = runCrawl('on');
const pagesOf = (got) => ((got && got.pages) || []).map((u) => u.replace(/^https?:\/\/[^/]+/, ''));
const urlsOf2 = (got) => ((got && got.urls) || []).map((u) => u.replace(/^https?:\/\/[^/]+/, ''));
check('次のページを辿る', pagesOf(crawled).includes('/list/2'), pagesOf(crawled));
check('rel=next でも辿る', pagesOf(crawled).includes('/list/3'), pagesOf(crawled));
check('1 ページ目の分を拾う', urlsOf2(crawled).includes('/watch/1'), urlsOf2(crawled));
check('2 ページ目の分も拾う', urlsOf2(crawled).includes('/watch/2'), urlsOf2(crawled));
check('3 ページ目の分も拾う', urlsOf2(crawled).includes('/watch/3'), urlsOf2(crawled));
check('資料も一緒に拾う', urlsOf2(crawled).includes('/doc/3.pdf'), urlsOf2(crawled));
check('辿ったページ数を言う', (crawled && crawled.note || '').includes('2 ページ分'), crawled && crawled.note);
check(
  '次のページの動画も、解析に回す',
  (crawled && crawled.note || '').includes('動画・音声 3 件'),
  crawled && crawled.note
);
// ここが効かないと、相手に迷惑をかけるうえ IP ごと弾かれる
check(
  'robots.txt で止められた先へは行かない',
  !pagesOf(crawled).some((u) => u.startsWith('/secret/')),
  pagesOf(crawled)
);
const crawledAll = runCrawl('off');
check(
  '従わない指定にすれば、そこへも行く',
  pagesOf(crawledAll).some((u) => u.startsWith('/secret/')),
  pagesOf(crawledAll)
);
check('そのときは、その先の分も拾う', urlsOf2(crawledAll).includes('/watch/9'), urlsOf2(crawledAll));

group('DRM で守られているページ');
/*
 * Douga は DRM を外さない。できるのは「これは取り込めない」と
 * 押す前に伝えることだけ。本物のページで、本当に気付けるかを見る。
 */
const drmCase = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 0 },
  session: {
    tabs: [{ url: 'file://' + __dirname + '/../fixtures/drm-page.html' }],
    activeIndex: 0
  },
  extra:
    '(() => JSON.stringify({' +
    '  drm: activeTab ? activeTab.drm : null,' +
    "  said: document.getElementById('browse-status').textContent," +
    "  warn: document.getElementById('browse-status').classList.contains('is-warn')," +
    "  guard: document.getElementById('pick-guard').hidden === false," +
    "  rows: [...document.querySelectorAll('#pick-list li')].map((li) => ({" +
    "    tag: li.querySelector('.tag').textContent," +
    "    on: li.querySelector('input').checked }))" +
    '}))()',
  steps: [
    // 読み込みの少し後に鍵を尋ねに行く。そこで気付けるか
    '(async () => { await new Promise((r) => setTimeout(r, 1200)); })()',
    // 一覧を開いたときにも理由が出るか
    'lookForVideos()',
    // 「全部選ぶ」を押しても、落とせないものは選ばれないか
    "(() => document.getElementById('pick-all').click())()"
  ]
});
const [drmSaw, drmList, drmAll] = drmCase.step || [];
check('守られていることに気付く', drmSaw && drmSaw.drm && drmSaw.drm.name === 'Widevine', drmSaw);
check('尋ねに行った時点で分かる', drmSaw && drmSaw.drm && drmSaw.drm.how === 'ask', drmSaw);
check('下の案内で理由を伝える', (drmSaw && drmSaw.said || '').includes('取り込めません'), drmSaw && drmSaw.said);
check('何で守られているかも出す', (drmSaw && drmSaw.said || '').includes('Widevine'), drmSaw && drmSaw.said);
check('注意の見た目で出す', drmSaw && drmSaw.warn === true, drmSaw);
check('外す仕組みは入れていないと書く', (drmSaw && drmSaw.said || '').includes('鍵を外す仕組みは入れていません'), drmSaw && drmSaw.said);
check('一覧でも理由を出す', drmList && drmList.guard === true, drmList);
check('その 1 件に札を付ける', (drmList && drmList.rows || []).some((r) => r.tag.startsWith('DRM')), drmList && drmList.rows);
check('初めから選ばない', (drmList && drmList.rows || []).every((r) => !r.tag.startsWith('DRM') || !r.on), drmList && drmList.rows);
check('「全部選ぶ」でも選ばない', (drmAll && drmAll.rows || []).every((r) => !r.tag.startsWith('DRM') || !r.on), drmAll && drmAll.rows);

group('ページから集めて、まとめて落とす');
/*
 * 一覧ページで 1 本ずつ「取り込む」を押していては日が暮れる。
 * 実物のページを読ませて、何を拾い、何を拾わないかを見る。
 */
const pickLook =
  '(() => {' +
  "  const rows = [...document.querySelectorAll('#pick-list li')].map((li) => ({" +
  "    name: li.querySelector('.pick-name span').textContent," +
  "    url: li.querySelector('.pick-name span').title," +
  "    tag: li.querySelector('.tag').textContent," +
  "    on: li.querySelector('input').checked" +
  '  }));' +
  '  return JSON.stringify({ rows,' +
  "    open: document.getElementById('pick-sheet').hidden === false," +
  "    note: document.getElementById('pick-note').textContent," +
  "    added: window.dougaProbe.calls('job:add').map((c) => c.arg)," +
  "    fetched: window.dougaProbe.calls('browse:fetch').map((c) => c.arg)," +
  "    kinds: [...document.querySelectorAll('#pick-kinds button')]" +
  "      .map((b) => b.textContent.replace(/ \\d+$/, '')) });" +
  '})()';
/*
 * ページは about:blank に流し込み、base だけ https にする。
 * file:// のままだと、中のリンクも file:// になってしまう
 * （数え上げは http(s) しか拾わない。落とせない行き先を並べても仕方がない）。
 */
const listPage = require('fs').readFileSync(
  require('path').join(__dirname, '..', 'fixtures', 'list-page.html'),
  'utf8'
);
const picked = openCase({
  settings: { restoreTabs: false, maxBrowseTabs: 0, browseHomePage: 'about:blank' },
  session: null,
  extra: pickLook,
  steps: [
    // ページを流し込んでから数え上げる
    '(async () => {' +
    '  const page = ' + JSON.stringify(listPage.replace('<head>', '<head><base href="https://example.com/list">')) + ';' +
    '  await browseView().executeJavaScript(' +
    '    "document.open(); document.write(" + JSON.stringify(page) + "); document.close(); 1"' +
    '  );' +
    '  await new Promise((r) => setTimeout(r, 300));' +
    '  await lookForVideos(); })()',
    // 2 つめを外す
    "(() => { const box = document.querySelectorAll('#pick-list li input')[1];" +
    " box.checked = false; box.dispatchEvent(new Event('change')); })()",
    // 選んだ分を入れる
    'addPickedVideos()'
  ]
});
const [pickLookAt, pickDropped, queued] = picked.step || [];
const rowsOf = (got) => (got && got.rows) || [];
const urlsOf = (got) => rowsOf(got).map((r) => r.url);
check('札が開く', pickLookAt && pickLookAt.open === true, pickLookAt);
check('名乗っている動画を拾う', urlsOf(pickLookAt).some((u) => u.endsWith('/watch/named')), urlsOf(pickLookAt));
check('そこにある動画も拾う', urlsOf(pickLookAt).some((u) => u.endsWith('tiny-video-sound.mp4')), urlsOf(pickLookAt));
check('絵と長さの並んだリンクを拾う', urlsOf(pickLookAt).some((u) => u.endsWith('/watch/one')), urlsOf(pickLookAt));
check('長いものも拾う', urlsOf(pickLookAt).some((u) => u.endsWith('/watch/two')), urlsOf(pickLookAt));
check('長さを出す', rowsOf(pickLookAt).some((r) => r.tag === '12:34'), rowsOf(pickLookAt));
check('同じ行き先は一度だけ', urlsOf(pickLookAt).filter((u) => u.endsWith('/watch/one')).length === 1, urlsOf(pickLookAt));
check('ただの文字リンクは拾わない', !urlsOf(pickLookAt).some((u) => u.endsWith('/about')), urlsOf(pickLookAt));
check('長さの無い絵のリンクも拾わない', !urlsOf(pickLookAt).some((u) => u.endsWith('/help')), urlsOf(pickLookAt));
check('javascript: は拾わない', !urlsOf(pickLookAt).some((u) => u.startsWith('javascript')), urlsOf(pickLookAt));
check('初めは全部選んである', rowsOf(pickLookAt).every((r) => r.on), rowsOf(pickLookAt));
check('件数を出す', (pickLookAt && pickLookAt.note || '').includes('件'), pickLookAt);
check('外したものは選ばれない', rowsOf(pickDropped)[1] && rowsOf(pickDropped)[1].on === false, rowsOf(pickDropped));
check('外した分だけ数が減る', (pickDropped && pickDropped.note || '').includes('を選んでいます'), pickDropped);
check(
  '選んだ分だけ落とす',
  ((queued && queued.added) || []).length + ((queued && queued.fetched) || []).length ===
    rowsOf(pickLookAt).length - 1,
  [((queued && queued.added) || []).length, ((queued && queued.fetched) || []).length]
);
check(
  '外したものは入っていない',
  !(queued && queued.added || []).some((one) => one.url === rowsOf(pickLookAt)[1].url),
  queued && queued.added
);
check('どこから来たかを渡す', ((queued && queued.added || [])[0] || {}).headers !== undefined, queued && queued.added);
check('入れたら札を閉じる', queued && queued.open === false, queued);
check('絵も拾う', urlsOf(pickLookAt).some((u) => u.endsWith('/big.jpg')), urlsOf(pickLookAt));
check('srcset はいちばん大きいものを選ぶ', !urlsOf(pickLookAt).some((u) => u.endsWith('/small.jpg')), urlsOf(pickLookAt));
check('資料も拾う', urlsOf(pickLookAt).some((u) => u.endsWith('/doc/manual.pdf')), urlsOf(pickLookAt));
check('書庫も拾う', urlsOf(pickLookAt).some((u) => u.endsWith('/pack/all.zip')), urlsOf(pickLookAt));
check('音も拾う', urlsOf(pickLookAt).some((u) => u.endsWith('/song.mp3')), urlsOf(pickLookAt));
check('背景の絵も拾う', urlsOf(pickLookAt).some((u) => u.endsWith('/back.png')), urlsOf(pickLookAt));
check(
  '種類の札が出る',
  (pickLookAt && pickLookAt.kinds || []).includes('画像'),
  pickLookAt && pickLookAt.kinds
);
check(
  '行き先の内訳を出す',
  (pickLookAt && pickLookAt.note || '').includes('保存先へ'),
  pickLookAt && pickLookAt.note
);
check(
  '絵や資料はキューではなく、そのまま落とす',
  (queued && queued.fetched || []).some((one) => one.url.endsWith('/doc/manual.pdf')),
  queued && queued.fetched
);
check(
  '動画はキューへ入れる',
  (queued && queued.added || []).some((one) => one.url.endsWith('/watch/named')),
  queued && queued.added
);
check(
  '絵をキューに入れたりしない',
  !(queued && queued.added || []).some((one) => one.url.endsWith('/big.jpg')),
  queued && queued.added
);

group('枠の大きさを変える');
/*
 * 境目をつまんで引く。ページの上を指が通るので、透明な板を
 * 敷かないと動きがページへ吸われて、境目が置いていかれる。
 */
const sizeLook =
  '(() => {' +
  '  const host = browseHost();' +
  '  const now = getComputedStyle(host);' +
  '  return JSON.stringify({' +
  "    x: host.style.getPropertyValue('--split-x')," +
  "    cols: now.gridTemplateColumns," +
  "    grips: host.querySelectorAll('.pane-grip').length," +
  "    shields: host.querySelectorAll('.pane-shield').length," +
  '    kept: JSON.stringify(browseState.splitSizes),' +
  '    held: window.probeHeld === undefined ? null : window.probeHeld' +
  '  });' +
  '})()';
const pull = (to) =>
  '(() => {' +
  '  const host = browseHost();' +
  '  const at = host.getBoundingClientRect();' +
  "  const grip = host.querySelector('.pane-grip-x');" +
  '  const where = (f) => ({ clientX: at.left + at.width * f, clientY: at.top + 10,' +
  '    bubbles: true, cancelable: true });' +
  "  grip.dispatchEvent(new PointerEvent('pointerdown', where(0.5)));" +
  "  window.dispatchEvent(new PointerEvent('pointermove', where(" + to + ')));' +
  "  window.probeHeld = host.querySelectorAll('.pane-shield').length;" +
  "  window.dispatchEvent(new PointerEvent('pointerup', where(" + to + ')));' +
  '  return held;' +
  '})()';
const sized = openCase({
  settings: {
    restoreTabs: true,
    maxBrowseTabs: 0,
    splitLayout: 'four',
    splitSizes: { four: { x: 0.3, y: 0.5 } }
  },
  session: {
    tabs: [{ url: 'about:blank#a' }, { url: 'about:blank#b' }],
    activeIndex: 0
  },
  extra: sizeLook,
  steps: [
    'null',
    // 境目を右へ引く
    pull(0.75),
    // 端より先へは行かせない
    pull(0.99),
    // 分けるのをやめたら、つまみも消える
    "(() => { const s = document.getElementById('split-layout');" +
    " s.value = 'one'; s.dispatchEvent(new Event('change')); })()"
  ]
});
const [sizeFirst, pulled, far, sizeOff] = sized.step || [];
check('覚えている大きさで開く', sizeFirst && sizeFirst.x === '30.00%', sizeFirst);
check('その形で並ぶ', sizeFirst && /^\d/.test(sizeFirst.cols || '') && sizeFirst.cols.split(' ').length === 2, sizeFirst);
check('つまみが 2 本出る', sizeFirst && sizeFirst.grips === 2, sizeFirst);
check('ふだんは板を敷かない', sizeFirst && sizeFirst.shields === 0, sizeFirst);
check('引いた所まで動く', pulled && pulled.x === '75.00%', pulled);
check('引いている間は板を敷く', pulled && pulled.held === 1, pulled);
check('離したら板を外す', pulled && pulled.shields === 0, pulled);
check('動かした分を覚える', pulled && JSON.parse(pulled.kept).four.x === 0.75, pulled);
check('端まで引いても潰れない', far && far.x === '85.00%', far);
check('分けるのをやめたら、つまみも消える', sizeOff && sizeOff.grips === 0, sizeOff);

group('もう落としてあるファイルを、後から分ける');
/*
 * 人のファイルを動かすので、押したらすぐ動かす形にはしない。
 * 先に一覧を出し、それを見てからもう一度押してもらう。
 */
const laterSort = openCase({
  settings: { restoreTabs: false, browseHomePage: 'about:blank', sortByKind: true },
  session: null,
  extra:
    "JSON.stringify({ note: document.getElementById('organize-note').textContent," +
    " rows: [...document.querySelectorAll('#organize-list li')].map((li) => li.textContent)," +
    " listed: document.getElementById('organize-list').hidden === false," +
    " canRun: document.getElementById('organize-run').hidden === false," +
    " canUndo: document.getElementById('organize-undo').hidden === false," +
    " ran: dougaProbe.calls('organize:run').length })",
  steps: [
    "showTab('settings')",
    "document.getElementById('organize-look').click()",
    "document.getElementById('organize-run').click()",
    "document.getElementById('organize-undo').click()"
  ]
});
const [atFirst, looked, didRun, undone] = laterSort.step || [];
check('最初は一覧も出ていない', atFirst && atFirst.listed === false, atFirst);
check('押す前は動かさない', atFirst && atFirst.ran === 0, atFirst);
check('調べると一覧が出る', looked && looked.listed === true, looked);
check('どこへ行くかが書いてある', (looked && looked.rows || []).some((r) => r.includes('→ 動画/a.mp4')), looked);
check('調べただけでは動かさない', looked && looked.ran === 0, looked);
check('そこで初めて「分ける」が出る', looked && looked.canRun === true, looked);
check('そのままにする分も伝える', (looked && looked.note || '').includes('そのままにするもの'), looked);
check('押すと動かす', didRun && didRun.ran === 1, didRun);
check('結果を言う', (didRun && didRun.note || '').includes('2 件を分けました'), didRun);
check('元に戻せると出る', didRun && didRun.canUndo === true, didRun);
check('戻したと言う', (undone && undone.note || '').includes('元に戻しました'), undone);
check('戻したら、戻す場所も消える', undone && undone.canUndo === false, undone);

group('落としたものを種類ごとに分ける');
/*
 * 落とす仕掛け（will-download）は Electron の session が持つので、
 * 作り物では確かめられない。本物の session で本当に落として、
 * 出来上がった場所を見る。
 */
const DOWNLOAD_CASE = path.join(__dirname, 'download-case.js');
function downloadCase(args) {
  const done = spawnSync(electron, [DOWNLOAD_CASE, '--no-sandbox', ...(args || [])], {
    encoding: 'utf8',
    timeout: 120000
  });
  const line = `${done.stdout || ''}`.split('\n').find((l) => l.startsWith('LANDED '));
  try {
    return line ? JSON.parse(line.slice(7)) : null;
  } catch {
    return null;
  }
}
const sorted = downloadCase([]);
const whereIs = (list, tail) => {
  const found = (list || []).find((one) => one.path.endsWith(tail));
  return found ? found.path : null;
};
check('落ちきる', sorted && sorted.length === 7, sorted && sorted.length);
check('全部そこに在る', (sorted || []).every((one) => one.there === true), sorted);
check('PDF は資料へ', whereIs(sorted, 'shiryou.pdf') === '資料/shiryou.pdf', sorted);
check('画像は画像へ', whereIs(sorted, 'e.png') === '画像/e.png', sorted);
check('GIF は画像と分ける', whereIs(sorted, 'u.gif') === 'GIF/u.gif', sorted);
check('動画は動画へ', whereIs(sorted, 'm.mp4') === '動画/m.mp4', sorted);
check('zip は書庫へ', whereIs(sorted, 'z.zip') === '書庫/z.zip', sorted);
check(
  '中身を名乗らなくても、拡張子で分ける',
  whereIs(sorted, 'nanoru.xlsx') === '資料/nanoru.xlsx',
  sorted,
);
check('手掛かりが無ければ、その他へ', whereIs(sorted, 'nazo') === 'その他/nazo', sorted);

const flat = downloadCase(['--sort=off']);
check('分けない設定なら、今までどおり', whereIs(flat, 'shiryou.pdf') === 'shiryou.pdf', flat);

const renamed = downloadCase(['--names={"doc":"Documents"}', '--pattern=site']);
check(
  '名前を付け替えられる',
  whereIs(renamed, 'shiryou.pdf') === 'Documents/127.0.0.1/shiryou.pdf',
  renamed,
);
check(
  '付け替えていないものは既定のまま',
  whereIs(renamed, 'e.png') === '画像/127.0.0.1/e.png',
  renamed,
);

group('生配信を浮かせたとき');
/*
 * webview の中で documentPictureInPicture.requestWindow() を呼ぶと、
 * ページを動かしている処理ごと落ちる（Electron 33）。落ちると
 * 「浮かせるを押したら真っ白になった」という形で表に出る。
 * 押した後もページが生きていることを見る。
 */
const liveLook =
  '(async () => {' +
  '  const tab = browseTabs[0];' +
  '  let got = null;' +
  '  try {' +
  '    got = JSON.parse(await tab.view.executeJavaScript(' +
  '      \'JSON.stringify({ here: location.protocol,' +
  '        endless: document.getElementById("v").duration === Infinity,' +
  '        playing: !document.getElementById("v").paused,' +
  '        floating: !!document.pictureInPictureElement })\'));' +
  '  } catch (e) { got = { here: "落ちた:" + (e && e.message) }; }' +
  '  return JSON.stringify(got);' +
  '})()';
const liveFloat = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 0 },
  session: { tabs: [{ url: livePage() }], activeIndex: 0 },
  extra: liveLook,
  steps: ["$('browse-pip').click()", 'null'],
});
const beforeFloat = liveFloat.extra || {};
const [floatedLive, settledLive] = liveFloat.step || [];
check('終わりの無い映像が流れている', beforeFloat.endless === true, beforeFloat);
check('浮かせる前は動いている', beforeFloat.playing === true, beforeFloat);
check('押してもページは落ちない', floatedLive && floatedLive.here === 'file:', floatedLive);
check('押した後も動いている', floatedLive && floatedLive.playing === true, floatedLive);
check('浮いている', floatedLive && floatedLive.floating === true, floatedLive);
check('しばらく経っても落ちない', settledLive && settledLive.here === 'file:', settledLive);

group('ミニ窓にする');
/*
 * 小窓にはシークバーを置けず、置ける道（Document PiP）は落ちる。
 * 代わりに Douga 自体を小さくして手前に出す。映しているのはページ
 * そのものなので、そのサイトの操作がそのまま使える。
 */
const miniLook =
  "JSON.stringify({ mini: document.body.classList.contains('is-mini')," +
  " bar: document.getElementById('mini-bar').hidden === false," +
  " top: getComputedStyle(document.querySelector('.topbar')).display," +
  " title: document.getElementById('mini-title').textContent," +
  " asked: dougaProbe.calls('window:mini').map((one) => one.arg) })";
const miniCase = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 0, pipMode: 'mini' },
  session: { tabs: [{ url: videoPage() }], activeIndex: 0 },
  extra: miniLook,
  steps: [
    "$('browse-pip').click()",
    "document.getElementById('mini-exit').click()",
    "$('browse-pip').click()",
    "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"
  ]
});
const [small, backBig, small2, byEsc] = miniCase.step || [];
check('最初はミニ窓ではない', miniCase.extra && miniCase.extra.mini === false, miniCase.extra);
check('押すとミニ窓になる', small && small.mini === true, small);
check('上の帯は引っ込む', small && small.top === 'none', small);
check('戻す帯が出る', small && small.bar === true, small);
check('何を見ているかが分かる', small && !!small.title, small);
check('主処理にも頼む', small && small.asked && small.asked[0] === true, small);
check('「戻す」で元に戻る', backBig && backBig.mini === false, backBig);
check('戻したことも頼む', backBig && backBig.asked && backBig.asked[1] === false, backBig);
check('もう一度押せばまたミニ窓', small2 && small2.mini === true, small2);
check('Esc でも戻る', byEsc && byEsc.mini === false, byEsc);

group('浮かせた窓の送り・戻し');
// 窓のボタンは Chromium が出すので、ここでは「登録された動きが本当に
// 動画を動かすか」を直に呼んで確かめる。登録を見張ってから浮かせる
const seek = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5, pipSkipSeconds: 5 },
  session: { tabs: [{ url: videoPage() }, { url: 'https://example.com/two' }], activeIndex: 0 },
  extra:
    '(async () => {' +
    '  const view = browseTabs[0].view;' +
    '  const ask = (js) => view.executeJavaScript(js);' +
    '  const wait = (ms) => new Promise((r) => setTimeout(r, ms));' +
    // 何が登録されるかを控えておく
    '  await ask("(() => { window.__acts = {};" +' +
    '    " const real = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);" +' +
    '    " navigator.mediaSession.setActionHandler = (name, fn) => {" +' +
    '    "   window.__acts[name] = fn; return real(name, fn); }; })()");' +
    // 位置を伝えたかどうかも控える
    '  await ask("(() => { const ms = navigator.mediaSession;" +' +
    '    " const real = ms.setPositionState && ms.setPositionState.bind(ms);" +' +
    '    " ms.setPositionState = (state) => { window.__pos = state;" +' +
    '    "   return real ? real(state) : undefined; }; })()");' +
    '  document.getElementById("browse-pip").click();' +
    '  await wait(1500);' +
    '  const names = JSON.parse(await ask("JSON.stringify(Object.keys(window.__acts || {}))"));' +
    // 中身が関数かどうかも見る。null を入れた名前はボタンが出ない
    '  const live = JSON.parse(await ask("JSON.stringify(Object.keys(window.__acts || {})" +' +
    '    ".filter((k) => typeof window.__acts[k] === \'function\'))"));' +
    // シークバーは、いま何秒目かを伝えて、はじめて出る
    '  const told = JSON.parse(await ask("JSON.stringify(window.__pos || null)"));' +
    '  await ask("document.getElementById(\'v\').pause(); document.getElementById(\'v\').currentTime = 10");' +
    '  await ask("window.__acts.seekforward && window.__acts.seekforward({})");' +
    '  const ahead = await ask("document.getElementById(\'v\').currentTime");' +
    '  await ask("window.__acts.seekbackward && window.__acts.seekbackward({})");' +
    '  const back = await ask("document.getElementById(\'v\').currentTime");' +
    '  await ask("window.__acts.seekforward && window.__acts.seekforward({seekOffset: 1})");' +
    '  const little = await ask("document.getElementById(\'v\').currentTime");' +
    '  await ask("window.__acts.seekto && window.__acts.seekto({seekTime: 3})");' +
    '  const jumped = await ask("document.getElementById(\'v\').currentTime");' +
    // 小窓に出るのは左右 2 つのボタンだけ。既定ではここが送り・戻しになる
    '  await ask("window.__acts.nexttrack && window.__acts.nexttrack()");' +
    '  const sideNext = await ask("document.getElementById(\'v\').currentTime");' +
    '  await ask("window.__acts.previoustrack && window.__acts.previoustrack()");' +
    '  const sidePrev = await ask("document.getElementById(\'v\').currentTime");' +
    '  return JSON.stringify({ names, live, told, ahead, back, little, jumped, sideNext, sidePrev });' +
    '})()',
});
const acts = seek.extra || {};
check('送りを登録する', (acts.names || []).includes('seekforward'), acts.names);
check('戻しも登録する', (acts.names || []).includes('seekbackward'), acts.names);
check('シークバー用の手も登録する', (acts.live || []).includes('seekto'), acts.names);
check(
  'いま何秒目かを窓に伝える',
  acts.told && acts.told.duration > 0,
  'これが無いと、浮かせた窓にシークバーが出ない',
);
check(
  '小窓の左右のボタンも付ける',
  (acts.live || []).includes('nexttrack') && (acts.live || []).includes('previoustrack'),
  'Chromium の小窓には、ここにしかボタンを置けない',
);
check('広告が無ければ、飛ばすボタンは出さない', !(acts.live || []).includes('skipad'), acts.names);
check('送ると、その秒数だけ進む', acts.ahead === 15, acts);
check('戻すと、その秒数だけ戻る', acts.back === 10, acts);
check('窓から秒数を言われたら、そちらに従う', acts.little === 11, acts);
check('シークバーを掴んだ所へ飛ぶ', acts.jumped === 3, acts);
check('右のボタンで、その秒数だけ進む', acts.sideNext === 8, acts);
check('左のボタンで、その秒数だけ戻る', acts.sidePrev === 3, acts);


group('ページが自分で絵を出しているとき');
// og:image を出しているページ。一度も表に出していないタブでも絵が出るはず
const POSTER =
  'data:text/html;charset=utf-8,%3C%21doctype%20html%3E%3Cmeta%20charset%3D%22utf-8%22%3E%3Cmeta%20property%3D%22og%3Aimage%22%20content%3D%22https%3A//i.example/thumb.jpg%22%3E%3Cmeta%20property%3D%22og%3Adescription%22%20content%3D%22%E3%81%93%E3%81%AE%E3%83%9A%E3%83%BC%E3%82%B8%E3%81%AE%E8%AA%AC%E6%98%8E%22%3E%3Ctitle%3E%E8%A9%A6%E3%81%97%E3%81%AE%E3%83%9A%E3%83%BC%E3%82%B8%3C/title%3E%3Cp%3E%E6%9C%AC%E6%96%87';
const told = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5, tabPreviewLive: false },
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

group('ブックマークから新しいタブで開く');
const marks = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5, showBookmarkBar: true },
  session: { tabs: [{ url: 'https://example.com/one' }], activeIndex: 0 },
  bookmarks: [{ url: 'https://example.net/two', title: 'ふたつめ' }],
  then: "showTab('browse');openBrowsePanel('bookmarks')",
  steps: ["document.querySelector('#browse-panel-list .entry-newtab').click()"],
  extra:
    "JSON.stringify({ rows: document.querySelectorAll('#browse-panel-list li').length," +
    "  hasButton: !!document.querySelector('#browse-panel-list .entry-newtab')," +
    "  count: browseTabs.length," +
    "  last: browseTabs[browseTabs.length - 1].url })",
});
check('一覧に出る', marks.extra && marks.extra.rows === 1, marks.extra);
check('「別タブ」のボタンがある', marks.extra && marks.extra.hasButton === true, marks.extra);
const pressed = (marks.step || [])[0];
check('押すとタブが増える', pressed && pressed.count === 2, pressed);
check('そこが開く', pressed && pressed.last === 'https://example.net/two', pressed);

group('ブックマークの名前を付け替える');
/*
 * 題の所をそのまま書ける欄にして、Enter で決める。
 * 画面だけ変わって覚えていない、では次に開いたとき元に戻る。
 * 覚えようとした中身まで見る。
 */
const nameLook = (what) =>
  'JSON.stringify({' +
  "  title: (document.querySelector('#browse-panel-list .entry-title') || {}).textContent || ''," +
  "  editing: !!document.querySelector('#browse-panel-list .entry-rename-box')," +
  "  value: (document.querySelector('#browse-panel-list .entry-rename-box') || {}).value || ''," +
  "  drag: !!(document.querySelector('#browse-panel-list li') || {}).draggable," +
  `  what: '${what}'` +
  '})';
const typeIn = (text, key) =>
  '(() => {' +
  "const box = document.querySelector('#browse-panel-list .entry-rename-box');" +
  'if (!box) return;' +
  `box.value = ${JSON.stringify(text)};` +
  `box.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true }));` +
  '})()';
const named = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5 },
  session: { tabs: [{ url: 'https://example.com/one' }], activeIndex: 0 },
  bookmarks: [{ url: 'https://example.net/two', title: '長くて分かりにくい題' }],
  then: "showTab('browse');openBrowsePanel('bookmarks')",
  extra: nameLook('start'),
  steps: [
    "document.querySelector('#browse-panel-list .entry-rename').click()",
    typeIn('仕事', 'Enter'),
    "document.querySelector('#browse-panel-list .entry-rename').click()",
    typeIn('やめた名前', 'Escape'),
  ],
});
const first = named.extra || {};
const editing = named.step[0] || {};
const saved = named.step[1] || {};
const reopened = named.step[2] || {};
const gaveUp = named.step[3] || {};
check('画面が開く', !!named.extra, named.out.slice(-300));
check('はじめは元の題', first.title === '長くて分かりにくい題', first);
check('「名前」を押すと書ける欄になる', editing.editing === true, editing);
check('いまの名前が入っている', editing.value === '長くて分かりにくい題', editing);
check(
  '書いている間は、つまんで動かせない',
  editing.drag === false,
  'つまめると、文字を選ぼうとしただけで並びが変わる',
);
check('Enter で決まる', saved.title === '仕事', saved);
check('欄は閉じる', saved.editing === false, saved);
check('決めた後はまたつまめる', saved.drag === true, saved);
check('もう一度開ける', reopened.editing === true, reopened);
check('Esc なら元のまま', gaveUp.title === '仕事', gaveUp);
check('Esc でも欄は閉じる', gaveUp.editing === false, gaveUp);

group('浮かせた窓から本体を呼び戻す');
/*
 * 浮かせた窓を閉じたとき、本体が最小になっていると行き場が無くなる。
 * ページから印の付いた一行を出してもらい、画面側がそれを拾って
 * 本体を前に出す。「タブに戻る」は必ず、ただ閉じただけなら最小のときだけ。
 */
const callFront = "JSON.stringify(window.dougaProbe.calls('window:toFront'))";
const front = openCase({
  settings: { restoreTabs: true, maxBrowseTabs: 5 },
  session: { tabs: [{ url: 'https://example.com/one' }], activeIndex: 0 },
  extra: callFront,
  steps: [
    'browseTabs[0].view.executeJavaScript("console.log(\'[douga-pip]left\')")',
    'browseTabs[0].view.executeJavaScript("console.log(\'[douga-pip]back\')")',
    'browseTabs[0].view.executeJavaScript("console.log(\'ただの独り言\')")',
  ],
});
const none = front.extra || [];
const left = front.step[0] || [];
const toTab = front.step[1] || [];
const noise = front.step[2] || [];
check('はじめは呼んでいない', none.length === 0, none);
check('閉じた合図で呼ぶ', left.length === 1, left);
check(
  'ただ閉じただけなら、最小のときだけ',
  left[0] && left[0].arg && left[0].arg.always === false,
  left,
);
check('「タブに戻る」でも呼ぶ', toTab.length === 2, toTab);
check('そのときは必ず前に出す', toTab[1] && toTab[1].arg && toTab[1].arg.always === true, toTab);
check(
  '印の無い独り言では呼ばない',
  noise.length === 2,
  'ページが何か書くたびに窓が出てきては困る',
);

group('上の帯');
const top = openCase({
  settings: { topSize: 'tiny', tabOrder: ['settings', 'browse'] },
  session: null,
  extra:
    "JSON.stringify({" +
    "  size: document.body.dataset.topSize," +
    "  tabs: [...document.querySelectorAll('#tabs .tab')].map((t) => t.dataset.tab)," +
    "  draggable: [...document.querySelectorAll('#tabs .tab')].every((t) => t.draggable)," +
    "  high: document.querySelector('.topbar').getBoundingClientRect().height })",
});
check('選んだ大きさが入る', top.extra && top.extra.size === 'tiny', top.extra);
check('帯が低くなる', top.extra && top.extra.high < 40, top.extra);
check(
  '覚えた並びで出る',
  top.extra && top.extra.tabs.slice(0, 2).join() === 'settings,browse',
  top.extra,
);
check('残りも全部出る', top.extra && top.extra.tabs.length >= 5, top.extra);
check('つまんで動かせる', top.extra && top.extra.draggable === true, top.extra);

const plain = openCase({
  settings: {},
  session: null,
  extra:
    "JSON.stringify({ size: document.body.dataset.topSize," +
    "  first: document.querySelector('#tabs .tab').dataset.tab," +
    "  high: document.querySelector('.topbar').getBoundingClientRect().height })",
});
check('既定はふつうの高さ', plain.extra && plain.extra.high > 45, plain.extra);
check('覚えていなければ元の並び', plain.extra && plain.extra.first === 'download', plain.extra);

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

group('タブ数に上限が無いとき');
/*
 * 既定で 5 枚までにしていたせいで「6 枚しか開けない」と言われた。
 * 上限なし（0）なら、何枚でも開けることを見る。
 */
const many = openCase({
  settings: { restoreTabs: false, browseHomePage: 'about:blank', maxBrowseTabs: 0 },
  session: null,
  then: "for (let i = 0; i < 11; i++) createTab({ url: 'about:blank#' + i, focus: false }); 1",
  extra: "JSON.stringify({ add: document.getElementById('browse-newtab').disabled })",
});
const lots = many.after || [];
check('12 枚まで開く', lots.length === 12, lots.length);
check('足す + も押せるまま', many.extra && many.extra.add === false, many.extra);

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

group('ブラウザの画面の並び');
/*
 * かたまりを後ろへ付け足す形にしていたせいで、ブックマークバーと
 * 下の案内が、映している所より後ろ（画面のいちばん下）へ回っていた。
 * 元から在った場所の中だけで入れ替わることを見る。
 */
const browseOrder = openCase({
  settings: { restoreTabs: false, browseHomePage: 'https://example.org/', maxBrowseTabs: 5, showBookmarkBar: true },
  session: null,
  extra:
    "JSON.stringify([...document.querySelector('.panel[data-panel=\\'browse\\']').children]" +
    '.map((el) => el.id || el.tagName.toLowerCase()))',
});
const row = browseOrder.extra || [];
check('画面が開く', row.length > 0, browseOrder.out.slice(-300));
check('ブックマークバーはアドレス欄のすぐ下', row[1] === 'bookmark-bar', row);
check(
  '下の案内は、映している所より前',
  row.indexOf('browse-status') >= 0 && row.indexOf('browse-status') < row.indexOf('browse-host'),
  row,
);

group('タブの中身を並べ替える');
/*
 * 本当につまんで動かす。取っ手を押して隠し、閉じた後も隠れたままか見る。
 * 覚えた形まで確かめないと、「その場では動くが次に開くと元どおり」が
 * 通ってしまう。
 */
const look =
  '(() => { try {' +
  "const host = document.querySelector('.panel[data-panel=\\'settings\\']');" +
  "const got = [...host.querySelectorAll(':scope > [data-block]')];" +
  'const handleOf = (b) => {' +
  "const h = b && b.querySelector(':scope > .block-handle');" +
  "return h ? getComputedStyle(h).display : 'なし';" +
  '};' +
  "const titleOf = (b) => { const t = b && b.querySelector(':scope > .block-handle > .block-title');" +
  "return t ? t.textContent : ''; };" +
  'return JSON.stringify({' +
  'order: got.map((b) => b.dataset.block),' +
  "off: got.filter((b) => b.classList.contains('is-off')).map((b) => b.dataset.block)," +
  "shown: got.filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.dataset.block)," +
  "handle: handleOf(got[0])," +
  'name: titleOf(got[0]),' +
  "reset: !$('arrange-reset').hidden," +
  "ghost: [...document.querySelectorAll('.panel[data-panel=\\'download\\'] > [data-block][hidden]')]" +
  ".filter((b) => getComputedStyle(b).display !== 'none').length," +
  'drag: window.probeDrag || null,' +
  'saved: (window.dougaProbe.saved().panelLayout || {}).settings || null' +
  '});' +
  '} catch (err) { return JSON.stringify({ err: String((err && err.message) || err) }); } })()';
const drag =
  '(() => {' +
  "const host = document.querySelector('.panel[data-panel=\\'settings\\']');" +
  "const got = [...host.querySelectorAll(':scope > [data-block]')];" +
  'const from = got[got.length - 1];' +
  'const to = got[0];' +
  'const at = to.getBoundingClientRect();' +
  'const dt = new DataTransfer();' +
  'const make = (kind) => new DragEvent(kind, {' +
  'dataTransfer: dt, bubbles: true, cancelable: true,' +
  'clientX: at.left + 10, clientY: at.top + 2' +
  '});' +
  "from.dispatchEvent(make('dragstart'));" +
  "to.dispatchEvent(make('dragover'));" +
  "const line = to.classList.contains('drop-before');" +
  "to.dispatchEvent(make('drop'));" +
  // 答えは window に置く。場面ごとの答えは --extra= の分しか戻ってこない
  'window.probeDrag = { line, moved: from.dataset.block };' +
  '})()';
const arrange = openCase({
  settings: { restoreTabs: false, browseHomePage: 'https://example.org/', maxBrowseTabs: 5 },
  session: null,
  extra: look,
  steps: [
    "showTab('settings'); setArranging(true)",
    drag,
    "document.querySelector('.panel[data-panel=\\'settings\\'] > [data-block] > .block-handle > .block-off').click()",
    'setArranging(false)',
    "$('arrange-reset').hidden ? setArranging(true) : null; $('arrange-reset').click()",
  ],
});
const before = arrange.extra || {};
const on = arrange.step[0] || {};
const dragged = arrange.step[1] || {};
const hid = arrange.step[2] || {};
const offAgain = arrange.step[3] || {};
const reset = arrange.step[4] || {};
check('画面が開く', !!arrange.extra, arrange.out.slice(-300));
check('ふだんは取っ手を出さない', before.handle === 'none', before.handle);
check('ふだんは「元に戻す」も出さない', before.reset === false, before.reset);
check('並べ替えにすると取っ手が出る', on.handle === 'flex', on.handle);
check('取っ手に名前が入る', on.name && on.name.length > 1, on.name);
check('並べ替え中は「元に戻す」が出る', on.reset === true, on.reset);
check('まだ中身は出ていないかたまりも、並べ替え中は出す', on.ghost > 0, on.ghost);
const did = dragged.drag || {};
check('入る場所に線が出る', did.line === true, dragged);
check(
  '動かした先に入る',
  did.moved && dragged.order && dragged.order[0] === did.moved,
  [did.moved, dragged.order && dragged.order[0]],
);
check(
  '動かした並びを覚える',
  dragged.saved && dragged.saved.order && dragged.saved.order[0] === did.moved,
  dragged.saved,
);
check(
  '元の数は変わらない',
  dragged.order && dragged.order.length === (before.order || []).length,
  dragged.order,
);
check('取っ手の「隠す」で隠れる', (hid.off || []).length === 1, hid.off);
check('隠したものを覚える', hid.saved && (hid.saved.off || []).length === 1, hid.saved);
check(
  '並べ替え中は、隠したものも見える',
  hid.off && hid.off.length === 1 && (hid.shown || []).includes(hid.off[0]),
  [hid.off, hid.shown],
);
check(
  '閉じると、隠したものは消える',
  hid.off && !(offAgain.shown || []).includes(hid.off[0]),
  [hid.off, offAgain.shown],
);
check('閉じると取っ手も消える', offAgain.handle === 'none', offAgain.handle);
check('「元に戻す」で並びが戻る', (reset.order || []).join() === (before.order || []).join(), reset.order);
check('「元に戻す」で隠したものも出る', (reset.off || []).length === 0, reset.off);
check('「元に戻す」で覚えたことも消える', reset.saved === null, reset.saved);

group('配置を押していないとき');
/*
 * 配置を押していないのに、掴める見た目や光る線が出ると、ただの邪魔になる。
 * 文字を選んで引きずった、画像をブラウザへ持っていった、という場面でも
 * 出ていた。押していない間は、何もしないことを見る。
 */
const idleDrag =
  '(() => {' +
  "const host = [...document.querySelectorAll('.panel')].find((p) => p.dataset.panel === 'download');" +
  "const got = [...host.querySelectorAll(':scope > [data-block]')];" +
  'const to = got[0];' +
  'const at = to.getBoundingClientRect();' +
  'const dt = new DataTransfer();' +
  'const make = (kind) => new DragEvent(kind, {' +
  'dataTransfer: dt, bubbles: true, cancelable: true,' +
  'clientX: at.left + 10, clientY: at.bottom - 2' +
  '});' +
  // 何かを引きずって、かたまりの上を通る
  "got[got.length - 1].dispatchEvent(make('dragstart'));" +
  "to.dispatchEvent(make('dragover'));" +
  'window.probeIdle = {' +
  "  line: to.classList.contains('drop-before') || to.classList.contains('drop-after')," +
  '  canGrab: got.some((b) => b.draggable === true),' +
  "  cursor: getComputedStyle(to).cursor," +
  "  handle: getComputedStyle(to.querySelector(':scope > .block-handle') || to).display" +
  '};' +
  '})()';
const idleCase = openCase({
  settings: { restoreTabs: false, browseHomePage: 'https://example.org/', maxBrowseTabs: 5 },
  session: null,
  extra: 'JSON.stringify(window.probeIdle || null)',
  steps: ["showTab('download')", idleDrag, 'setArranging(true)', idleDrag]
});
const [, idle, , arranging] = idleCase.step || [];
check('ふだんは掴めない', idle && idle.canGrab === false, idle);
check('引きずっても線は出ない', idle && idle.line === false, idle);
check('掴める形のカーソルも出さない', idle && idle.cursor !== 'grab', idle);
check('取っ手も出さない', idle && idle.handle === 'none', idle);
check('配置を押せば掴める', arranging && arranging.canGrab === true, arranging);
check('そのときは線も出る', arranging && arranging.line === true, arranging);

group('落とす場所の見立て');
/*
 * 縦に積んである横長の札。札の形で向きを決めると左右で見てしまい、
 * 下半分に置いたのに手前へ入る。ダウンロードの画面の札は、
 * どれも横に長く背が低いので、ここで見る。
 */
const lowDrag =
  '(() => {' +
  "const host = document.querySelector('.panel[data-panel=\\'download\\']');" +
  "const got = [...host.querySelectorAll(':scope > [data-block]')];" +
  'const from = got[got.length - 1];' +
  'const to = got[0];' +
  'const at = to.getBoundingClientRect();' +
  'const dt = new DataTransfer();' +
  'const make = (kind) => new DragEvent(kind, {' +
  'dataTransfer: dt, bubbles: true, cancelable: true,' +
  // 左寄り・下寄り。左右で見ると「手前」、上下で見ると「後ろ」になる場所
  'clientX: at.left + 10, clientY: at.bottom - 2' +
  '});' +
  "from.dispatchEvent(make('dragstart'));" +
  "to.dispatchEvent(make('dragover'));" +
  "const line = to.classList.contains('drop-after');" +
  "const wide = at.width > at.height;" +
  "to.dispatchEvent(make('drop'));" +
  'window.probeDrag = { line, wide, moved: from.dataset.block };' +
  '})()';
const lowCase = openCase({
  settings: { restoreTabs: false, browseHomePage: 'https://example.org/', maxBrowseTabs: 5 },
  session: null,
  extra:
    '(() => {' +
    "const host = document.querySelector('.panel[data-panel=\\'download\\']');" +
    "const got = [...host.querySelectorAll(':scope > [data-block]')];" +
    'return JSON.stringify({' +
    'order: got.map((b) => b.dataset.block),' +
    'drag: window.probeDrag || null' +
    '});' +
    '})()',
  steps: ["showTab('download'); setArranging(true)", lowDrag],
});
const lowBefore = lowCase.extra || {};
const low = lowCase.step[1] || {};
const lowDid = low.drag || {};
check('画面が開く', !!lowCase.extra, lowCase.out.slice(-300));
check('その札は、横に長く背が低い', lowDid.wide === true, lowDid);
check('下半分に落とすと、その札の後ろに線が出る', lowDid.line === true, low);
check(
  '下半分に落とすと、その札の後ろに入る',
  lowDid.moved && (low.order || [])[1] === lowDid.moved,
  [lowDid.moved, low.order],
);
check('他の札はそのまま', (low.order || []).length === (lowBefore.order || []).length, low.order);

console.log(
  failures === 0 ? `\nrenderer: ${total} 件すべて成功` : `\nrenderer: ${failures} / ${total} 件 失敗`,
);
process.exit(failures === 0 ? 0 : 1);
