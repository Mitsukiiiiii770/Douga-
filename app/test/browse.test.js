'use strict';

/**
 * アプリ内ブラウザの区画（partition）を検証する。
 *
 * なぜテストするか:
 *   webview は DOM に入った時点で読み込みを始めるため、partition は
 *   HTML の属性として最初から書いておかないと効かない。
 *   後から JavaScript で代入しても無視される。
 *
 *   これを間違えると、盗聴用の session（persist:douga-browse）と
 *   ブラウザが実際に使う session が別物になり、
 *     - 動画の配信 URL を検出できない
 *     - ログイン状態が保存されない
 *     - 取得した Cookie を yt-dlp に渡せない
 *   が同時に起きる。しかも画面上はブラウザとして普通に動くので、
 *   原因が非常に分かりにくい。
 */

const fs = require('fs');
const path = require('path');
const { group, check, done } = require('./helper');

const browse = require('../src/main/browse');

const RENDERER = path.resolve(__dirname, '..', 'src', 'renderer');
const html = fs.readFileSync(path.join(RENDERER, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(RENDERER, 'app.js'), 'utf8');

(() => {
  group('区画の指定');
  const tag = html.match(/<webview[\s\S]*?>/);
  check('webview がある', !!tag, tag && tag[0].slice(0, 40));

  const attr = tag && tag[0].match(/partition="([^"]+)"/);
  check('HTML に partition を書いている', !!attr, '後から代入しても効かないため');
  check(
    'アプリ側の区画と一致する',
    attr && attr[1] === browse.PARTITION,
    attr ? `HTML: ${attr[1]} / アプリ: ${browse.PARTITION}` : ''
  );
  check(
    'persist: で始まる',
    browse.PARTITION.startsWith('persist:'),
    'これが無いとメモリ上だけの session になり、閉じるとログインが消える'
  );

  group('JavaScript から代入していない');
  check(
    'partition を後から代入していない',
    !/\bview\.partition\s*=/.test(appJs) && !/browse-view'\)\.partition\s*=/.test(appJs),
    '代入しても無視されるうえ、効いているように見えてしまう'
  );
  check(
    '食い違いを検出する仕組みがある',
    /区画が一致しません/.test(appJs),
    '取り違えても画面上は普通に動くため、気づける必要がある'
  );

  group('盗聴とブラウザが同じ区画を見る');
  check('アプリ側が区画名を公開している', typeof browse.partition === 'function');
  check('公開している値が定数と一致する', browse.partition() === browse.PARTITION);

  group('最初のページ');
  const settings = require('../src/main/settings');
  check(
    '既定は Google',
    settings.DEFAULTS.browseHomePage === 'https://www.google.com',
    settings.DEFAULTS.browseHomePage
  );
  check('設定で変えられる', 'browseHomePage' in settings.DEFAULTS);
  check('新しいタブでも開く', /const target = url === null \? browseState\.homePage/.test(appJs));
  check(
    '空にすれば白紙のまま',
    /url \|\| 'about:blank'/.test(appJs),
    '最初のページを出したくない人もいる'
  );

  group('新しいタブが白紙にならない');
  // DOM に入れた直後の webview はまだ読み込みの準備ができておらず、
  // loadURL() を呼んでも黙って無視される。実際、新しいタブも
  // 中クリックで開いたタブも白紙のままになっていた
  check(
    '最初の移動先は src で渡す',
    /function makeWebview\(partition, url\)/.test(appJs),
    'loadURL では間に合わない'
  );
  check(
    '作ってすぐ loadURL を呼ばない',
    !/appendChild\(element\);\s*\n\s*navigateBrowse/.test(appJs),
    'loadURL では間に合わない'
  );
  // 「貼り付け済みの webview なら、いつ src を入れても移動できる」と
  // 思っていたが、本物の Electron で動かすと違った。about:blank を
  // 読み込んでいる最中に入れた行き先は黙って捨てられ、1 枚目だけ
  // 白紙のまま残る。test/renderer がそれを捕まえた
  check(
    'すぐには src を入れない',
    !/else if \(target\) element\.src = target/.test(appJs),
    '準備ができる前に入れても効かない'
  );
  check(
    'アドレス欄からの移動にも逃げ道がある',
    /catch \{[\s\S]{0,120}view\.src = target/.test(appJs),
    '準備前に押されても白紙にしないため'
  );
  check(
    'リンクから開くタブも同じ経路',
    /onOpenTab\(\(\w+\) => \{[\s\S]{0,400}createTab\(\{ url: /.test(appJs),
    '中クリックで開いたタブも白紙になっていた'
  );
  check(
    '貼り付け済みの webview にも、準備ができてから行き先を入れる',
    /waiting: later \|\| view \? target : null/.test(appJs),
    '準備前に src を入れると黙って捨てられ、1 枚目が白紙のまま残る'
  );
  check(
    '準備ができたら待っていた行き先へ行く',
    /tab\.ready = true;[\s\S]{0,240}goWaiting\(tab\)/.test(appJs)
  );
  check(
    '裏のタブの扱いは設定で決める',
    /const plan = api\.browse\.tabPlan\(browseState\.tabMode, focus\)/.test(appJs),
    '読み込まないと題が分からず、そのまま読み込むと鳴り出す'
  );
  check(
    '裏で読み込むタブは音を消す',
    /if \(tab\.autoMuted\) setMuted\(tab, true\)/.test(appJs)
  );
  check(
    '表に出したら音を戻す',
    /tab\.autoMuted = false;[\s\S]{0,40}setMuted\(tab, false\)/.test(appJs),
    '利用者が自分で消した音は戻さない'
  );
  check(
    '開いたときに初めて行く',
    /function goWaiting\(tab\)[\s\S]{0,260}tab\.view\.src = target/.test(appJs)
  );
  check(
    '前回のタブも 2 枚目から裏',
    /previous\.tabs\.slice\(1[\s\S]{0,160}focus: false/.test(appJs),
    '起動のたびに全部のページへ行かない'
  );
  check(
    '裏で開くときは画面を切り替えない',
    /if \(focus\) showTab\('browse'\)/.test(appJs),
    '読んでいる途中で勝手に画面が変わるのが、いちばん邪魔'
  );
  check('ホームへ戻るボタンがある', /browse-home'\)\.addEventListener/.test(appJs));
  check(
    'HTML の webview は about:blank のまま',
    /src="about:blank"/.test(html),
    '区画を確実に効かせるため、移動は読み込み後に行う'
  );

  group('タブごとに仕分ける');
  // 同じ区画の webview は通信の監視を共有するため、webContents の id で
  // 分けないと、別のタブで再生した動画が混ざって取り込まれる
  browse.reset(11, 'https://a.example/watch');
  browse.reset(22, 'https://b.example/watch');
  browse.record(11, 'https://a.example/a.mp4', 'file', 9e6);
  browse.record(22, 'https://b.example/b.mp4', 'file', 8e6);
  browse.record(22, 'https://b.example/c.m3u8', 'hls', null);

  check('タブ A は自分の分だけ', browse.state(11).candidates.length === 1, browse.state(11).candidates.length);
  check('タブ B も自分の分だけ', browse.state(22).candidates.length === 2);
  check(
    '別のタブの動画が混ざらない',
    !browse.state(11).candidates.some((c) => c.url.includes('b.example')),
    '混ざると関係ない動画を取り込んでしまう'
  );
  check('ページ URL もタブごと', browse.state(11).pageUrl === 'https://a.example/watch');
  check('知らないタブは空', browse.state(999).candidates.length === 0);

  browse.reset(11, 'https://a.example/next');
  check('片方を消しても他方は残る', browse.state(22).candidates.length === 2);
  check('消した側は空になる', browse.state(11).candidates.length === 0);

  browse.forget(22);
  check('閉じたタブは忘れる', browse.state(22).candidates.length === 0);

  check('同じ URL は重複しない', (() => {
    browse.record(33, 'https://x.example/v.mp4', 'file', 1e6);
    browse.record(33, 'https://x.example/v.mp4', 'file', 2e6);
    return browse.state(33).candidates.length === 1;
  })());
  check(
    '後から分かった大きさを拾う',
    (() => {
      browse.record(44, 'https://y.example/v.mp4', 'file', null);
      browse.record(44, 'https://y.example/v.mp4', 'file', 5e6);
      return browse.state(44).candidates[0].size === 5e6;
    })()
  );
  check(
    'マニフェストを先に並べる',
    browse.state(22).candidates.length === 0 ||
      browse.state(22).candidates[0].kind === 'hls'
  );

  group('ログインを拒否されるサイトの案内');
  // Google は 2019 年以降、埋め込みブラウザからのログインを
  // フィッシング対策として拒否する。理由が出ないとアプリの不具合に見える
  const { loginBlock } = require('../src/shared/login-blocks');

  const google = loginBlock('https://accounts.google.com/v3/signin/challenge/dp?TL=xxx');
  check('Google のログイン画面を見分ける', google && google.name === 'Google');
  check('理由を説明する', google && /拒否/.test(google.note), google && google.note);
  check(
    '代わりの手段を案内する',
    google && /拡張機能/.test(google.note),
    '案内だけして行き止まりにしない'
  );
  check(
    'ログイン不要で足りることも伝える',
    google && /ログインしなくても/.test(google.note),
    'YouTube は多くの場合ログイン不要'
  );

  check('Apple も対象', loginBlock('https://appleid.apple.com/auth/authorize') !== null);
  check('Microsoft も対象', loginBlock('https://login.microsoftonline.com/common') !== null);

  check('YouTube 本体は対象外', loginBlock('https://www.youtube.com/watch?v=1') === null);
  check(
    'google.com でも検索は対象外',
    loginBlock('https://www.google.com/search?q=x') === null,
    'ログイン画面だけを対象にする'
  );
  check('他のサイトは対象外', loginBlock('https://hanime.tv/videos/1') === null);
  check('壊れた URL でも落ちない', loginBlock('これは URL ではない') === null);
  check('空でも落ちない', loginBlock('') === null);

  check(
    '似た名前のドメインに釣られない',
    loginBlock('https://accounts.google.com.evil.example/signin') === null,
    '偽サイトを本物として案内しないため'
  );

  group('画面に出す経路');
  check('タブごとに覚える', /tab\.loginBlock\s*=/.test(appJs), '別のタブの案内が残らないように');
  check('案内を表示する分岐がある', /\.loginBlock\b/.test(appJs));
  check('移動のたびに判定する', /api\.browse\.loginBlock\(/.test(appJs));

  group('ログインしなくても使えるように');
  // 年齢確認だけで見られるサイトは多い。一度ブラウザで通せば
  // その印が Cookie に残るので、次からは URL を貼るだけで足りる
  check(
    'URL を貼った場合もブラウザの Cookie を使う',
    /cookieList = await api\.browse\.cookies\(\[url\]\)/.test(appJs),
    '取り込み経路を通らなくても、同じ状態で解析できるように'
  );
  check(
    '取り込み経路から渡された分はそちらを優先する',
    /let cookieList = extra\.cookies;/.test(appJs)
  );
  check(
    '自前のブラウザの分として扱う',
    /cookieSource = 'browser';/.test(appJs),
    '外部からの受け取り設定で止めないため'
  );
  check(
    '失敗したらブラウザで開く道を出す',
    /\$\('open-in-browser'\)\.hidden = false/.test(appJs)
  );
  check(
    '押せばブラウザタブへ移ってそのページを開く',
    /showTab\('browse'\)/.test(appJs) && /navigateBrowse\(target\)/.test(appJs)
  );
  check(
    '次の解析では隠す',
    /\$\('open-in-browser'\)\.hidden = true/.test(appJs),
    '前回の失敗が残り続けないように'
  );

  group('見つかり次第そのまま進める');
  // hanime のように、再生するまで配信 URL が現れないサイトがある。
  // 手で「取り込む」を押させると、せっかく見つけても取りこぼす
  check(
    '取り込みを関数に出している',
    /async function captureCurrentTab\(\)/.test(appJs),
    'ボタンと自動取り込みの両方から使うため'
  );
  check('ボタンからも呼ぶ', /browse-capture'\)\.addEventListener\('click', captureCurrentTab\)/.test(appJs));
  check(
    '失敗したページは自動取り込みの印を付ける',
    /tab\.autoCapture = true/.test(appJs)
  );
  check(
    '使える候補が出たら進める',
    /autoCapture && activeTab\.candidates\.some\(\(c\) => !c\.noise\)/.test(appJs),
    '広告だけで進めてしまわないように'
  );
  check(
    '一度進めたら印を消す',
    /activeTab\.autoCapture = false/.test(appJs),
    '何度も取り込みに行かないため'
  );
  check('待っていることを画面に出す', /自動で取り込んで解析に進みます/.test(appJs));

  group('案内の文言');
  const engineSrc = fs.readFileSync(
    path.resolve(__dirname, '..', 'src', 'main', 'engine.js'),
    'utf8'
  );
  check(
    '年齢確認にも触れている',
    /年齢確認/.test(engineSrc),
    'ログインだけが理由とは限らない'
  );
  check(
    '拡張機能を前提にした案内になっていない',
    !/拡張機能の Cookie 送信を有効に/.test(engineSrc),
    'アプリだけで完結できるようになったため'
  );
  check(
    '解析できないときもブラウザタブへ誘導する',
    /ブラウザタブ/.test(engineSrc),
    '拡張機能が無くても完結できる必要がある'
  );
  check(
    '「拡張機能で送って」と言わない',
    !/拡張機能で送って/.test(engineSrc) && !/拡張機能から送ると/.test(engineSrc),
    engineSrc.match(/.{0,30}拡張機能.{0,30}/g) || ''
  );

  done('browse');
})();
