'use strict';

/**
 * 画面と preload の橋渡しが噛み合っているかを検証する。
 *
 * レンダラーは nodeIntegration 無効なので、主処理に触るには preload が
 * 公開した口しか使えない。公開を足し忘れると、押した瞬間に
 * 「api.xxx.yyy is not a function」で止まる。
 *
 * 実際それが起きた。「10秒お試し」を作ったとき preload への追加が
 * 無言で失敗しており、構文検査は通るので気づけなかった。
 * 機械で分かることなので機械に見させる。
 */

const fs = require('fs');
const path = require('path');
const { group, check, done } = require('./helper');

const SRC = path.resolve(__dirname, '..', 'src');
const preload = fs.readFileSync(path.join(SRC, 'preload', 'index.js'), 'utf8');
// 画面の JavaScript は 2 つに分かれている。片方だけ見ると、もう片方の呼び間違いを見落とす
const renderer = ['app.js', 'gif.js']
  .map((name) => fs.readFileSync(path.join(SRC, 'renderer', name), 'utf8'))
  .join('\n');
const main = fs.readFileSync(path.join(SRC, 'main', 'index.js'), 'utf8');

/** preload が公開している名前を読み取る（2 段までの入れ子） */
function exposedApi(source) {
  const start = source.indexOf("exposeInMainWorld('douga', {");
  if (start < 0) return {};
  const body = source.slice(start);
  const api = {};
  let current = null;

  for (const line of body.split('\n')) {
    const namespace = line.match(/^ {2}(\w+): \{/);
    if (namespace) {
      current = namespace[1];
      api[current] = new Set();
      continue;
    }
    if (/^ {2}\}/.test(line)) {
      current = null;
      continue;
    }
    const member = line.match(/^ {4}(\w+):/);
    if (member && current) api[current].add(member[1]);
  }
  return api;
}

const api = exposedApi(preload);

(() => {
  group('公開されている口');
  check('読み取れている', Object.keys(api).length > 5, Object.keys(api).join(', '));
  for (const ns of ['settings', 'engine', 'jobs', 'browse', 'postprocess', 'update', 'shell']) {
    check(`${ns} がある`, !!api[ns]);
  }

  group('画面が呼ぶ口が全て存在する');
  const calls = [...renderer.matchAll(/\bapi\.(\w+)\.(\w+)\s*\(/g)].map((m) => ({
    ns: m[1],
    fn: m[2]
  }));
  check('呼び出しを拾えている', calls.length > 20, `${calls.length} 箇所`);

  const missing = [];
  for (const call of calls) {
    if (!api[call.ns] || !api[call.ns].has(call.fn)) {
      missing.push(`api.${call.ns}.${call.fn}`);
    }
  }
  check(
    '公開されていない口を呼んでいない',
    missing.length === 0,
    missing.length ? `足りない: ${[...new Set(missing)].join(', ')}` : ''
  );

  group('preload が呼ぶ窓口が主処理にある');
  const channels = [...preload.matchAll(/ipcRenderer\.invoke\('([^']+)'/g)].map((m) => m[1]);
  check('窓口を拾えている', channels.length > 20, `${channels.length} 件`);

  // 引数が複数行に分かれている書き方もあるので、文字列一致では拾えない
  const handled = new Set(
    [...main.matchAll(/ipcMain\.handle\(\s*'([^']+)'/g)].map((m) => m[1])
  );
  const unhandled = [...new Set(channels)].filter((channel) => !handled.has(channel));
  check(
    '受け手のいない窓口が無い',
    unhandled.length === 0,
    unhandled.length ? `受け手なし: ${unhandled.join(', ')}` : ''
  );

  group('主処理からの通知を画面が受け取れる');
  const sent = [...new Set([...main.matchAll(/send\('([^']+)'/g)].map((m) => m[1]))];
  const listened = [...preload.matchAll(/listen\('([^']+)'\)/g)].map((m) => m[1]);
  const deaf = sent.filter((channel) => !listened.includes(channel));
  check(
    '届け先のない通知が無い',
    deaf.length === 0,
    deaf.length ? `受け取る口が無い: ${deaf.join(', ')}` : ''
  );

  group('画面の id と JavaScript の対応');
  const html = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  const used = new Set([...renderer.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]));
  const absent = [...used].filter((id) => !ids.has(id));
  check(
    '参照している id が全て画面にある',
    absent.length === 0,
    absent.length ? `無い id: ${absent.join(', ')}` : ''
  );

  group('取り込んだ道具の窓口');
  /*
   * 道具の窓口は `${prefix}:status` のように組み立てている。文字列として
   * 書いていないので、上の照合では拾えない。拾えないものは「無い」のと
   * 同じ扱いになり、片側だけ消しても気付けなくなる。ここで直に数える。
   */
  const TOOL_CALLS = ['status', 'check', 'install', 'start', 'stop', 'open'];
  // 道具に動画を渡す入口。無いと、タブはあるのに何も開けない
  const TOOL_ENTRY = { gif: 'makeGif', editor: 'openInEditor' };
  const TOOL_EVENTS = ['progress', 'stopped'];
  const tools = [...preload.matchAll(/^\s*(\w+): embedded\('(\w+)'\)/gm)].map((m) => m[2]);
  // 数は決め打ちにしない。道具は足すことも、外すこともある
  check('道具を拾えている', tools.length >= 1, tools);
  check(
    '窓口の組み立てが 1 か所にまとまっている',
    (preload.match(/const embedded = \(prefix\)/g) || []).length === 1,
    '写して増やすと、片方だけ直されて穴が残る'
  );
  check(
    '主処理が同じ形で受けている',
    (main.match(/function wireEmbedded\(/g) || []).length === 1
  );
  for (const tool of tools) {
    check(
      `${tool} の窓口が主処理で開いている`,
      TOOL_CALLS.every((name) => main.includes(`\`\${prefix}:${name}\``)) &&
        main.includes(`wireEmbedded('${tool}'`),
      tool
    );
    check(
      `${tool} の通知を画面が受け取れる`,
      TOOL_EVENTS.every((name) => preload.includes(`listen(\`\${prefix}:${name}\`)`)),
      tool
    );
    check(`${tool} タブが画面にある`, html.includes(`data-tab="${tool}"`), tool);
    const entry = TOOL_ENTRY[tool];
    if (entry) {
      check(
        `${tool} に動画を渡す入口が呼ばれている`,
        renderer.includes(`window.${entry}(`),
        'タブはあるのに何も開けない、という形で抜けやすい'
      );
    }
    for (const name of ['frame', 'setup', 'setup-text', 'action', 'notice', 'version',
                        'update', 'update-status', 'switch', 'source']) {
      if (!ids.has(`${tool}-${name}`)) {
        check(`${tool}-${name} が画面にある`, false, `共通の作りが探す id`);
      }
    }
    check(`${tool} の画面の id が揃っている`, true, '');
  }


  group('hidden で本当に消えるか');
  /*
   * ブラウザ既定の [hidden] { display: none } は、CSS 側が display を
   * 指定した時点で負ける。そのため display: flex を当てた帯は
   * hidden にしても画面に残り、「閉じるボタンが効かない」という形で出る。
   * 実際にコピー通知の帯でこれが起きた。全体で 1 回押さえる。
   */
  // 覚書の中にも同じ字面が出るので、先に落としてから探す
  const css = fs
    .readFileSync(path.join(SRC, 'renderer', 'style.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const guard = css.match(/(^|[,}\s])\[hidden\]\s*\{[^}]*\}/);
  check('hidden を全体で打ち消している', !!guard, '無いと display 指定のある帯が閉じない');
  check(
    'ブラウザ既定より強く指定している',
    !!guard && /display:\s*none\s*!important/.test(guard[0]),
    guard ? guard[0] : ''
  );

  // hidden で出し入れする要素が、個別の display 指定に負けていないか
  const toggled = new Set(
    [...renderer.matchAll(/\$\('([^']+)'\)\.hidden\s*=/g)].map((m) => m[1])
  );
  check('hidden で出し入れする要素がある', toggled.size > 0, [...toggled].join(', '));
  const unknown = [...toggled].filter((id) => !ids.has(id));
  check(
    '出し入れする要素が全て画面にある',
    unknown.length === 0,
    unknown.length ? `無い id: ${unknown.join(', ')}` : ''
  );

  done('preload');
})();
