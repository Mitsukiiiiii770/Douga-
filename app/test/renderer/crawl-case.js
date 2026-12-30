'use strict';

/**
 * 「次のページ」を本当に辿れるかを、実物で確かめる。
 *
 * 作り物の答えでは、fetch も DOMParser も robots.txt も通らない。
 * 小さなサーバーを立てて 3 ページ分を置き、本物の Electron の中で
 * 画面側の数え上げを走らせ、何を拾ったかを書き出す。
 *
 *   1 ページ目 … 動画の札が 1 つと「次へ」
 *   2 ページ目 … 動画の札が 1 つと「次へ」（rel=next）
 *   3 ページ目 … 動画の札が 1 つ。次は無い
 *   /secret/   … robots.txt で止めてある
 */

const http = require('http');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const RENDERER = path.join(__dirname, '..', '..', 'src', 'renderer', 'index.html');
const PRELOAD = path.join(__dirname, 'stub-preload.js');

const argOf = (head) => {
  const found = process.argv.find((a) => a.startsWith(head));
  return found ? found.slice(head.length) : null;
};

/** 何ページ目かだけを変えた、同じ作りのページ */
function pageHtml(n, { next = null, relNext = false } = {}) {
  const link = next
    ? relNext
      ? `<link rel="next" href="${next}" /><a href="${next}">つづき</a>`
      : `<a href="${next}">次へ</a>`
    : '';
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<title>${n} ページ目</title>${relNext ? link : ''}</head><body>
<h1>${n} ページ目</h1>
<a href="/watch/${n}"><img src="https://example.com/${n}.jpg" alt="動画 ${n}"><span>1${n}:00</span></a>
<a href="/doc/${n}.pdf">資料 ${n}</a>
${relNext ? '' : link}
<a href="/secret/${n}">見ないでくれと書いてある所</a>
</body></html>`;
}

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = req.url.split('?')[0];
      if (url === '/robots.txt') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('User-agent: *\nDisallow: /secret/\n');
        return;
      }
      const hit = url.match(/^\/list\/(\d+)$/);
      if (hit) {
        const n = Number(hit[1]);
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        // 2 ページ目は rel=next で示す。両方の見分け方を通す
        res.end(
          pageHtml(n, {
            // 3 ページ目の「次へ」は、robots.txt で止めてある所を指す。
            // 従っていればここで止まり、従わなければ 1 つ先まで行く
            next: n < 3 ? `/list/${n + 1}` : `/secret/list`,
            relNext: n === 2
          })
        );
        return;
      }
      if (url.startsWith('/secret/')) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(
          '<!doctype html><html><body><a href="/watch/9"><img src="https://example.com/9.jpg">' +
            '<span>19:00</span></a></body></html>'
        );
        return;
      }
      res.writeHead(404);
      res.end('no');
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

app.commandLine.appendSwitch('no-sandbox');

app.whenReady().then(async () => {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const settings = JSON.stringify({
    restoreTabs: true,
    maxBrowseTabs: 0,
    crawlPages: 5,
    crawlRobots: argOf('--robots=') === 'off' ? false : true
  });
  const session = JSON.stringify({ tabs: [{ url: `${base}/list/1` }], activeIndex: 0 });

  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    // 見せないままだと webview の大きさが 0 になる
    show: true,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      // 作り物の preload は require を使う。囲いの中では読み込めない
      sandbox: false,
      webviewTag: true,
      additionalArguments: [
        `--probe-settings=${settings}`,
        `--probe-session=${session}`,
        '--probe-bookmarks=[]'
      ]
    }
  });

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // 画面の中で起きた不具合を、そのまま外へ出す
  win.webContents.on('console-message', (_e, level, message, line, source) => {
    if (level >= 2) console.log(`CONSOLE ${source}:${line} ${message}`);
  });
  win.webContents.on('preload-error', (_e, file, err) => {
    console.log(`PRELOAD-ERROR ${file} ${err && err.message}`);
  });

  try {
    await win.loadFile(RENDERER);
    win.show();
    await win.webContents.executeJavaScript("showTab('browse')").catch(() => {});
    await wait(2500);

    const ready = await win.webContents
      .executeJavaScript("JSON.stringify({ tabs: typeof browseTabs, url: location.href })")
      .catch((err) => 'INIT-ERROR ' + String((err && err.message) || err));
    console.log('READY ' + ready);

    await win.webContents.executeJavaScript(
      "(() => { document.getElementById('pick-crawl').checked = true;" +
        " document.getElementById('pick-pages').value = '5'; })()"
    );
    await win.webContents.executeJavaScript('lookForVideos()');
    // 1 ページごとに 1 秒空ける作りなので、そのぶん待つ
    await wait(6000);

    const got = await win.webContents.executeJavaScript(
      '(() => JSON.stringify({' +
        '  pages: pickState.pages,' +
        "  urls: pickState.items.map((one) => one.url)," +
        "  note: document.getElementById('pick-note').textContent" +
        '}))()'
    );
    console.log('CRAWLED ' + got);
  } catch (err) {
    console.log('ERROR ' + String((err && err.message) || err));
  } finally {
    server.close();
    app.quit();
  }
});
