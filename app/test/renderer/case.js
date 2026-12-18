'use strict';

/**
 * 画面を 1 つ開いて、タブの様子を書き出すだけの入れ物。
 * 何を確かめるかは run.js が決める。場面ごとに別の起動にしているのは、
 * 1 つの起動で窓を開き直すと読み込みに失敗することがあるため。
 */

const path = require('path');
const { app, BrowserWindow } = require('electron');

const RENDERER = path.join(__dirname, '..', '..', 'src', 'renderer', 'index.html');
const PRELOAD = path.join(__dirname, 'stub-preload.js');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const argOf = (head) => {
  const found = process.argv.find((a) => a.startsWith(head));
  return found ? found.slice(head.length) : '';
};

app.commandLine.appendSwitch('no-sandbox');

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    // 見せないままだと、Chromium が動画を動かさない。
    // 「止まっている」のがこちらの仕掛けのおかげなのか、ただ見せていない
    // せいなのか分からなくなるので、本当に窓を出して確かめる
    show: true,
    width: 1280,
    height: 860,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
      additionalArguments: [
        `--probe-settings=${argOf('--settings=')}`,
        `--probe-session=${argOf('--session=')}`,
        `--probe-bookmarks=${argOf('--bookmarks=') || '[]'}`,
      ],
    },
  });

  const read = () =>
    win.webContents.executeJavaScript(
      'JSON.stringify(browseTabs.map((t) => {' +
        'let muted = null;' +
        'try { muted = t.view.isAudioMuted(); } catch { muted = null; }' +
        'return { title: t.title, url: t.url, waiting: t.waiting || null, muted };' +
        '}))',
    );

  try {
    await win.loadFile(RENDERER);
    // 読み込んでから改めて前に出す。見せないままだと動画が動かない
    win.show();
    win.focus();
    // ブラウザの画面を出しておく。出していないと webview の大きさが 0 になり、
    // 中の動画が動かない。何を確かめるにせよ、見ている状態から始める
    await win.webContents.executeJavaScript("showTab('browse')").catch(() => {});
    await wait(2500);
    console.log('TABS ' + (await read()));

    const then = argOf('--then=');
    if (then) {
      await win.webContents.executeJavaScript(then).catch(() => null);
      await wait(2500);
      console.log('AFTER ' + (await read()));
    }

    // 目で見て確かめたいときに、窓の絵を 1 枚残す
    const shot = argOf('--shot=');
    if (shot) {
      const image = await win.webContents.capturePage();
      require('fs').writeFileSync(shot, image.toPNG());
      console.log('SHOT ' + shot);
    }

    const extra = argOf('--extra=');
    if (extra) {
      const got = await win.webContents.executeJavaScript(extra).catch(() => 'null');
      console.log('EXTRA ' + got);
    }

    // --step= を並べた分だけ順に動かし、そのたびに --extra= の答えを書き出す。
    // 「覗いて、閉じて、開く」のように、移り変わりを見たいとき用
    const steps = process.argv.filter((a) => a.startsWith('--step=')).map((a) => a.slice(7));
    for (let i = 0; i < steps.length; i++) {
      await win.webContents.executeJavaScript(steps[i]).catch((err) => {
        console.log('STEPERR ' + String((err && err.message) || err));
      });
      await wait(2000);
      const got = extra ? await win.webContents.executeJavaScript(extra).catch(() => 'null') : 'null';
      console.log(`STEP${i} ` + got);
    }
    // 浮かせた窓など、アプリの窓の外に出るものを画面ごと撮りたいときに、
    // 終わらずに待つ。撮るのは外から（import -window root）
    const hold = Number(argOf('--hold=')) || 0;
    if (hold > 0) {
      console.log('HOLD ' + hold);
      await wait(hold);
    }
  } catch (err) {
    console.log('ERROR ' + String((err && err.message) || err));
  }
  app.exit(0);
});
