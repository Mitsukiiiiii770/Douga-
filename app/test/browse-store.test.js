'use strict';

/**
 * 履歴とブックマークを検証する。
 *
 * 置き場所は userData。アプリのソースとは別なので、更新で
 * ソースを入れ替えても消えない。ここで見るのは中身の扱い方:
 *   - 履歴は際限なく増やさない
 *   - 同じページを続けて開いても並べない
 *   - ブックマークは勝手に消さない
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { group, check, done } = require('./helper');

const store = require('../src/main/browse-store');
const shortcuts = require('../src/shared/shortcuts');

function freshStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'douga-browse-'));
  store.useFile(path.join(dir, 'browse-data.json'));
  return dir;
}

(() => {
  group('履歴');
  let dir = freshStore();
  store.addHistory({ url: 'https://a.example/1', title: 'ページ A' });
  store.addHistory({ url: 'https://b.example/2', title: 'ページ B' });
  check('新しいものが先頭', store.history()[0].url === 'https://b.example/2');
  check('両方残る', store.history().length === 2);

  store.addHistory({ url: 'https://b.example/2', title: 'ページ B' });
  check(
    '同じページを続けて開いても並べない',
    store.history().length === 2,
    '再読み込みや画面内の移動で埋まらないように'
  );

  store.addHistory({ url: 'https://a.example/1' });
  check('間に別のページを挟めば並ぶ', store.history().length === 3);

  check('題は後から書き戻せる', (() => {
    store.addHistory({ url: 'https://c.example/3' });
    store.updateTitle('https://c.example/3', 'あとで分かった題');
    return store.history()[0].title === 'あとで分かった題';
  })());

  check('about:blank は記録しない', (() => {
    const before = store.history().length;
    store.addHistory({ url: 'about:blank' });
    return store.history().length === before;
  })());
  check('空の URL も記録しない', (() => {
    const before = store.history().length;
    store.addHistory({ url: '' });
    return store.history().length === before;
  })());

  group('履歴の絞り込みと削除');
  check('題で絞り込める', store.history({ query: 'ページ A' }).length === 1);
  check('URL でも絞り込める', store.history({ query: 'b.example' }).length === 1);
  check('大文字小文字は区別しない', store.history({ query: 'B.EXAMPLE' }).length === 1);
  check('件数を制限できる', store.history({ limit: 2 }).length === 2);
  check('1 件消せる', (() => {
    const before = store.history().length;
    store.removeHistory('https://a.example/1');
    return store.history().length < before;
  })());
  check('まとめて消せる', (() => {
    store.clearHistory();
    return store.history().length === 0;
  })());
  fs.rmSync(dir, { recursive: true, force: true });

  group('履歴の上限');
  dir = freshStore();
  for (let i = 0; i < store.MAX_HISTORY + 50; i++) {
    store.addHistory({ url: `https://x.example/${i}` });
  }
  check('上限を超えない', store.history({ limit: 99999 }).length === store.MAX_HISTORY);
  check(
    '新しいものが残る',
    store.history()[0].url === `https://x.example/${store.MAX_HISTORY + 49}`
  );
  fs.rmSync(dir, { recursive: true, force: true });

  group('ブックマーク');
  dir = freshStore();
  check('最初は空', store.bookmarks().length === 0);
  check('入れられる', store.toggleBookmark({ url: 'https://a.example/', title: 'A' }) === true);
  check('入っていると分かる', store.isBookmarked('https://a.example/'));
  check('同じものは重複しない', (() => {
    store.addBookmark({ url: 'https://a.example/', title: 'A' });
    return store.bookmarks().length === 1;
  })());
  check('もう一度押すと外れる', store.toggleBookmark({ url: 'https://a.example/' }) === false);
  check('外れたことが分かる', !store.isBookmarked('https://a.example/'));
  check('題が無ければ URL を使う', (() => {
    store.addBookmark({ url: 'https://b.example/' });
    return store.bookmarks()[0].title === 'https://b.example/';
  })());
  check('履歴を全部消してもブックマークは残る', (() => {
    store.addHistory({ url: 'https://b.example/' });
    store.clearHistory();
    return store.bookmarks().length === 1;
  })());
  fs.rmSync(dir, { recursive: true, force: true });

  group('保存と読み直し');
  dir = freshStore();
  store.addHistory({ url: 'https://keep.example/', title: '残るはず' });
  store.addBookmark({ url: 'https://mark.example/', title: '印' });
  store.saveNow();
  const file = path.join(dir, 'browse-data.json');
  check('ファイルに書かれる', fs.existsSync(file));
  store.useFile(file);
  check('読み直せる', store.history()[0].url === 'https://keep.example/');
  check('ブックマークも読み直せる', store.bookmarks()[0].url === 'https://mark.example/');

  fs.writeFileSync(file, 'これは JSON ではない');
  store.useFile(file);
  check('壊れていても落ちない', store.history().length === 0 && store.bookmarks().length === 0);
  fs.rmSync(dir, { recursive: true, force: true });

  group('キーボード操作');
  const press = (key, mods = {}) => shortcuts.shortcutFor({ key, ...mods });
  check('Ctrl+T で新しいタブ', press('t', { control: true }) === 'new-tab');
  check('Ctrl+W で閉じる', press('w', { control: true }) === 'close-tab');
  check('Ctrl+L でアドレス欄', press('l', { control: true }) === 'focus-url');
  check('Ctrl+D でブックマーク', press('d', { control: true }) === 'bookmark');
  check('Ctrl+H で履歴', press('h', { control: true }) === 'history');
  check('Ctrl+R で再読み込み', press('r', { control: true }) === 'reload');
  check('F5 でも再読み込み', press('F5') === 'reload');
  check('Ctrl+Tab で次のタブ', press('Tab', { control: true }) === 'next-tab');
  check('Ctrl+Shift+Tab で前のタブ', press('Tab', { control: true, shift: true }) === 'prev-tab');
  check('Alt+← で戻る', press('ArrowLeft', { alt: true }) === 'back');
  check('Alt+→ で進む', press('ArrowRight', { alt: true }) === 'forward');
  check('Ctrl+1 で 1 番目のタブ', press('1', { control: true }) === 'tab-1');
  check('Ctrl+9 まで', press('9', { control: true }) === 'tab-9');
  check('Ctrl+0 は割り当てない', press('0', { control: true }) === null);
  check('mac の Command でも効く', press('t', { meta: true }) === 'new-tab');

  check('修飾無しの文字は拾わない', press('t') === null, 'ページへの入力を奪わないため');
  check('Ctrl+Shift+T は割り当てていない', press('t', { control: true, shift: true }) === null);
  check('Ctrl+Shift+B でブックマークバー', press('b', { control: true, shift: true }) === 'bookmark-bar');
  check('Ctrl+B 単独は割り当てない', press('b', { control: true }) === null);
  check('空でも落ちない', shortcuts.shortcutFor({}) === null);
  check('null でも落ちない', shortcuts.shortcutFor(null) === null);

  group('ブックマークの並べ替え');
  freshStore();
  for (const url of ['https://1.example/', 'https://2.example/', 'https://3.example/']) {
    store.addBookmark({ url, title: url });
  }
  // addBookmark は先頭に積むので 3,2,1 の順
  check('入れた順の逆に並ぶ', store.bookmarks().map((b) => b.url[8]).join('') === '321');
  check('末尾へ動かせる', store.moveBookmark({ url: 'https://3.example/', toIndex: 2 }) === true);
  check('並びが変わる', store.bookmarks().map((b) => b.url[8]).join('') === '213');
  check('先頭へ戻せる', store.moveBookmark({ url: 'https://3.example/', toIndex: 0 }) === true);
  check('元に戻る', store.bookmarks().map((b) => b.url[8]).join('') === '321');
  check('同じ位置へは動かさない', store.moveBookmark({ url: 'https://3.example/', toIndex: 0 }) === false);
  check('範囲外は端で止める', store.moveBookmark({ url: 'https://3.example/', toIndex: 99 }) === true);
  check('端に収まる', store.bookmarks().map((b) => b.url[8]).join('') === '213');
  check('無い URL は動かさない', store.moveBookmark({ url: 'https://none.example/', toIndex: 0 }) === false);
  check('数でない指定は動かさない', store.moveBookmark({ url: 'https://2.example/', toIndex: 'あ' }) === false);
  check('件数は変わらない', store.bookmarks().length === 3);

  group('ブックマークの名前を付け替える');
  const nameDir = freshStore();
  store.addBookmark({ url: 'https://one.example/', title: '長くて分かりにくい題' });
  check('付け替えられる', store.renameBookmark({ url: 'https://one.example/', title: '仕事' }) === true);
  check('名前が変わる', store.bookmarks()[0].title === '仕事');
  check('URL は変わらない', store.bookmarks()[0].url === 'https://one.example/');
  check('同じ名前なら何もしない', store.renameBookmark({ url: 'https://one.example/', title: '仕事' }) === false);
  check('前後の空きは落とす', (() => {
    store.renameBookmark({ url: 'https://one.example/', title: '  あとで見る  ' });
    return store.bookmarks()[0].title === 'あとで見る';
  })());
  check('空にしたら URL を名前にする', (() => {
    store.renameBookmark({ url: 'https://one.example/', title: '   ' });
    return store.bookmarks()[0].title === 'https://one.example/';
  })());
  check('長すぎる名前は切る', (() => {
    store.renameBookmark({ url: 'https://one.example/', title: 'あ'.repeat(500) });
    return store.bookmarks()[0].title.length === 200;
  })());
  check('無い URL は付け替えない', store.renameBookmark({ url: 'https://none.example/', title: '何か' }) === false);
  check('何も渡されなくても落ちない', store.renameBookmark() === false);
  check(
    '付け替えても件数は変わらない',
    store.bookmarks().length === 1,
    '新しく作ってしまうと、同じページが二重に並ぶ'
  );
  check('付け替えた後も残っている', (() => {
    store.renameBookmark({ url: 'https://one.example/', title: '仕事' });
    // 同じ入れ物を開き直す。書き出していなければ元に戻っている
    store.useFile(path.join(nameDir, 'browse-data.json'));
    return store.bookmarks()[0].title === '仕事';
  })(), '書き出していないと、次に開いたとき元に戻る');

  group('履歴を 1 件だけ消す');
  freshStore();
  store.addHistory({ url: 'https://a.example/x', title: '1 回目' });
  store.addHistory({ url: 'https://b.example/other', title: '間に挟まるページ' });
  store.addHistory({ url: 'https://a.example/x', title: '2 回目' });
  check('同じ URL が 2 件ある', store.history().filter((h) => h.url === 'https://a.example/x').length === 2);

  const target = store.history().find((h) => h.url === 'https://a.example/x');
  check(
    '既定では押した 1 件だけ消える',
    store.removeHistory({ url: target.url, id: target.id, at: target.at }) === 1
  );
  check(
    'もう片方は残る',
    store.history().filter((h) => h.url === 'https://a.example/x').length === 1,
    '消しすぎは戻せないので、狭いほうを既定にする'
  );

  const rest = store.history().find((h) => h.url === 'https://a.example/x');
  store.addHistory({ url: 'https://c.example/z' });
  store.addHistory({ url: 'https://a.example/x', title: '3 回目' });
  check(
    'まとめて消す指定なら全部消える',
    store.removeHistory({ url: rest.url, id: rest.id, at: rest.at }, { allMatching: true }) === 2
  );
  check('同じ URL が残っていない', store.history().some((h) => h.url === 'https://a.example/x') === false);

  group('まとめて消すときは「同じページ」で揃える');
  freshStore();
  store.addHistory({ url: 'https://www.google.com/search?q=twitch&ei=1&sca_esv=a' });
  store.addHistory({ url: 'https://www.twitch.tv/?lang=ja' });
  store.addHistory({ url: 'https://www.google.com/search?q=twitch&ei=2&sca_esv=b' });
  const search = store.history().find((h) => h.url.includes('search'));
  check(
    '計測用の付け足しが違っても消える',
    store.removeHistory({ url: search.url, id: search.id, at: search.at }, { allMatching: true }) === 2,
    '文字の一致だけで消すと、設定を入れても何も起きないように見える'
  );
  check('関係ないページは残る', store.history().length === 1 && store.history()[0].url.includes('twitch.tv'));

  freshStore();
  store.addHistory({ url: 'https://y.example/watch?v=1' });
  store.addHistory({ url: 'https://y.example/watch?v=2' });
  const one = store.history().find((h) => h.url.endsWith('v=1'));
  store.removeHistory({ url: one.url, id: one.id, at: one.at }, { allMatching: true });
  check('中身が違うものは巻き込まない', store.history().length === 1, store.history().map((h) => h.url));

  freshStore();
  store.addHistory({ url: 'https://old.example/1' });
  check('URL だけ渡す古い呼び方でも消える', store.removeHistory('https://old.example/1') === 1);
  check('無い URL を消しても 0', store.removeHistory({ url: 'https://none.example/' }) === 0);

  group('前回のタブ');
  freshStore();
  check('最初は何も無い', store.lastSession() === null);
  store.saveSession(
    [
      { url: 'https://a.example/', title: 'A', scrollY: 820.456, mediaTime: 93.7 },
      { url: 'about:blank', title: '' },
      { url: 'https://b.example/', title: 'B' }
    ],
    1
  );
  const back = store.lastSession();
  check('白紙のタブは覚えない', back.tabs.length === 2, back.tabs);
  check('順番どおり', back.tabs[0].url === 'https://a.example/' && back.tabs[1].url === 'https://b.example/');
  check('選んでいたタブが範囲内に収まる', back.activeIndex === 1);
  check('見ていた縦の位置を覚える', back.tabs[0].scrollY === 820.46, back.tabs[0].scrollY);
  check('動画の再生位置を覚える', back.tabs[0].mediaTime === 93.7, back.tabs[0].mediaTime);
  check('位置が無ければ 0', back.tabs[1].scrollY === 0 && back.tabs[1].mediaTime === 0);
  check(
    '持つのは URL・題と見ていた位置だけ',
    Object.keys(back.tabs[0]).sort().join(',') === 'mediaTime,scrollY,title,url',
    'フォームに入れた文字は持たない'
  );

  store.saveSession([
    { url: 'https://c.example/', scrollY: -5, mediaTime: Number.POSITIVE_INFINITY },
    { url: 'https://d.example/', scrollY: 'あ', mediaTime: 1e99 }
  ]);
  const odd = store.lastSession();
  check('負の位置は 0 にする', odd.tabs[0].scrollY === 0);
  check('数でない値は 0 にする', odd.tabs[1].scrollY === 0);
  check('桁違いの値は丸める', odd.tabs[0].mediaTime === 0 && odd.tabs[1].mediaTime === 1e7, [
    odd.tabs[0].mediaTime,
    odd.tabs[1].mediaTime
  ]);

  store.saveSession(
    Array.from({ length: store.MAX_SESSION_TABS + 5 }, (_, i) => ({ url: `https://s${i}.example/` })),
    // 上限より後ろ（在り得ない位置）を渡す
    store.MAX_SESSION_TABS + 50
  );
  const many = store.lastSession();
  check('上限で頭打ちになる', many.tabs.length === store.MAX_SESSION_TABS, many.tabs.length);
  check('範囲外の指定でも最後のタブに収まる', many.activeIndex === store.MAX_SESSION_TABS - 1);

  store.saveSession([]);
  check('空にすると控えも消える', store.lastSession() === null);

  done('browse-store');
})();
