'use strict';

const fs = require('fs');
const path = require('path');
const {
  app,
  BrowserWindow,
  Menu,
  screen,
  clipboard,
  ipcMain,
  dialog,
  shell,
  Notification,
  webFrameMain
} = require('electron');

const settings = require('./settings');
const binaries = require('./binaries');
const engine = require('./engine');
const queue = require('./queue');
const organize = require('./organize');
const bridge = require('./bridge');
const cookies = require('./cookies');
const postprocess = require('./postprocess');
/* ===== GIF切り出し ここから ===== */
const gifClip = require('./gif-clip');
const gifClipShared = require('../shared/gif-clip');
/* ===== GIF切り出し ここまで ===== */
const browse = require('./browse');
const browseStore = require('./browse-store');
const passwords = require('./passwords');
const credentials = require('../shared/credentials');
const clipboardWatch = require('./clipboard-watch');
const shortcuts = require('../shared/shortcuts');
const adblock = require('../shared/adblock');
const adSkip = require('../shared/ad-skip');
const contextMenu = require('../shared/context-menu');
const pip = require('../shared/pip');
const windowBounds = require('../shared/window-bounds');
const danmaku = require('../shared/danmaku');
const widgets = require('../shared/widgets');
const home = require('./home');
const releaseNotes = require('../shared/release-notes');
const diagnostics = require('./diagnostics');
const update = require('./update');
const packagedUpdater = require('./updater-packaged');
const gifmaker = require('./gifmaker');
/* ===== 編集 ここから ===== */
const editor = require('./editor');
/* ===== 編集 ここまで ===== */
const pageMetaScript = require('../shared/page-meta-script');

let mainWindow = null;
/** 解析中のリクエストを id で中断できるようにする */
const probeControllers = new Map();

function createWindow() {
  // 前に閉じたときの形で開く。いま見えている画面に収め直してから使う
  // （画面を外したあとなど、そのままだと掴めない所に出る）
  const place = windowBounds.fit(
    settings.get().windowBounds,
    screen.getAllDisplays().map((display) => display.workArea)
  );

  mainWindow = new BrowserWindow({
    // 用意ができるまで出さない。先に出すと白い画面が一瞬見える
    show: false,
    width: place.width,
    height: place.height,
    ...(place.x === undefined ? {} : { x: place.x, y: place.y }),
    minWidth: windowBounds.MIN_WIDTH,
    minHeight: windowBounds.MIN_HEIGHT,
    backgroundColor: '#14161c',
    title: 'Douga',
    // 開発中（npm start）でもタスクバーにアイコンを出す。
    // インストーラ経由の場合は exe 側のアイコンが使われる
    icon: path.join(__dirname, '..', '..', 'build', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // アプリ内ブラウザ用。拡張機能なしで配信 URL を拾うために必要
      webviewTag: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    if (place.maximized) mainWindow.maximize();
    mainWindow.show();
  });

  // 形を覚える。動かすたびに書くと重いので、少し待ってからまとめて
  let saveTimer = null;
  const rememberBounds = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized()) return;
      // ミニ窓の間は覚えない。次に開いたとき、小さいままになってしまう
      if (beforeMini) return;
      // 最大化中は、戻したときの形のほうを覚える
      settings.set({
        windowBounds: { ...mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() }
      });
    }, 500);
  };
  for (const when of ['resize', 'move', 'maximize', 'unmaximize']) {
    mainWindow.on(when, rememberBounds);
  }
  // 閉じる瞬間は待てない。その場で書く
  mainWindow.on('close', () => {
    if (saveTimer) clearTimeout(saveTimer);
    if (mainWindow.isMinimized()) return;
    // ミニ窓のまま閉じられたら、小さくする前の形を覚える
    if (beforeMini) {
      settings.set({ windowBounds: beforeMini });
      return;
    }
    settings.set({
      windowBounds: { ...mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() }
    });
  });

  // 外部リンクは既定のブラウザで開く
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // アプリ内ブラウザの中で「新しいタブで開く」リンクを踏んだとき。
  // 既定のブラウザへ投げてしまうと、ログイン状態も監視も引き継げない
  mainWindow.webContents.on('did-attach-webview', (_event, contents) => {
    contents.setWindowOpenHandler(({ url, disposition }) => {
      // ポップアンダー広告は script が勝手に開くもの。
      // 利用者がリンクを押したもの（中クリック等）だけ新しいタブにする。
      // ここを素通しにすると、広告を自分でタブとして開いてしまう
      const cfg = settings.get();
      const allowed = adblock.allowWindow(
        { url, disposition },
        { enabled: cfg.blockAds !== false, extra: adblock.parseExtra(cfg.adBlockExtra) }
      );
      // どう押されたかも渡す。中ボタンや Ctrl は「裏で開く」の意味
      if (allowed) send('browse:open-tab', { url, disposition });
      return { action: 'deny' };
    });

    // 再生の途中に挟まる広告を飛ばす。
    //
    // 配信元で止める方法が効かない相手がある。広告の映像を本編と同じ
    // 配信元から流すサイトでは、その配信元を止めると本編も止まる。
    // ページの中で「今これは広告か」を見て飛ばすしかない。
    contents.on('did-finish-load', () => {
      if (settings.get().blockAds === false) return;
      contents.executeJavaScript(adSkip.pageScript()).catch(() => {
        /* 入れられなくても再生はできる */
      });
    });

    // 右クリックの品書き。
    //
    // webview は何もしないと右クリックで何も出ない。ブラウザとして使う以上、
    // 戻る・コピー・貼り付けが無いのは困る。とくに貼り付けが無いと、
    // ログイン画面でパスワードを手で打つことになる。
    contents.on('context-menu', (_e, params) => showContextMenu(contents, params, true));

    // 生配信のコメントを映像の上に流す。
    //
    // コメント欄が別のフレームに入っている作りがあるので、
    // 本体のページだけでなく、中のフレームにも同じものを入れる。
    contents.on('did-frame-finish-load', (_e, isMainFrame, processId, routingId) => {
      const frame = isMainFrame ? contents.mainFrame : webFrameMain.fromId(processId, routingId);
      if (!frame) return;
      frame.executeJavaScript(danmaku.pageScript(settings.get())).catch(() => {
        /* 入れられなくても再生はできる */
      });
    });

    // ページを動かしている処理が落ちたとき。
    // 何も言わないと「真っ白なまま戻らない」ので、画面に知らせる
    contents.on('render-process-gone', (_e, info) => {
      diagnostics.note(`ページが落ちました（${(info && info.reason) || '理由不明'}）`);
      send('browse:crashed', { reason: (info && info.reason) || '' });
    });

    danmakuTargets.add(contents);
    contents.once('destroyed', () => danmakuTargets.delete(contents));

    // ページの中にフォーカスがあると、画面側の keydown には届かない。
    // タブ操作のキーだけここで拾って画面へ回す
    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      const action = shortcuts.fromElectron(input);
      if (!action) return;
      event.preventDefault();
      send('browse:shortcut', action);
    });
  });

  // 本体の画面にも出す。アドレス欄や設定の入力で貼り付けができないのは不便
  mainWindow.webContents.on('context-menu', (_e, params) =>
    showContextMenu(mainWindow.webContents, params, false)
  );

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/** 弾幕を入れたページ。設定を変えたとき、開いたまま反映するために持つ */
const danmakuTargets = new Set();

/** 開いている全ページに今の設定を伝える。開き直さずに効く */
function refreshDanmaku() {
  const script = danmaku.pageScript(settings.get());
  for (const contents of danmakuTargets) {
    if (contents.isDestroyed()) continue;
    for (const frame of contents.mainFrame.framesInSubtree) {
      frame.executeJavaScript(script).catch(() => {});
    }
  }
}

/**
 * 右クリックの品書きを出す。
 *
 * 何を出すかは shared/context-menu が決める。ここは押されたときに動くだけ。
 */
function showContextMenu(contents, params, inBrowser) {
  const items = contextMenu.build(params, {
    inBrowser,
    canGoBack: contents.navigationHistory
      ? contents.navigationHistory.canGoBack()
      : contents.canGoBack(),
    canGoForward: contents.navigationHistory
      ? contents.navigationHistory.canGoForward()
      : contents.canGoForward()
  });

  const template = items.map((item) => {
    if (item.type === 'separator') return { type: 'separator' };
    if (item.role) return { role: item.role, label: item.label, enabled: item.enabled !== false };
    return {
      label: item.label,
      enabled: item.enabled !== false,
      click: () => runMenuAction(contents, item, params)
    };
  });
  Menu.buildFromTemplate(template).popup({ window: mainWindow });
}

function runMenuAction(contents, item, params) {
  const back = contents.navigationHistory || contents;
  switch (item.id) {
    case 'search':
      send('browse:menu', { action: 'search', value: item.value });
      break;
    case 'open-tab':
      // 右クリックから開くのは、ふつうのブラウザでは裏
      send('browse:open-tab', { url: item.value, disposition: 'background-tab' });
      break;
    case 'copy-link':
    case 'copy-image-link':
    case 'copy-page':
      if (item.value) clipboard.writeText(item.value);
      break;
    case 'save-image':
      // Douga の保存先に落とす。ブラウザからの取得と同じ道を通る
      if (item.value) contents.downloadURL(item.value);
      break;
    case 'capture':
    case 'bookmark':
      send('browse:menu', { action: item.id });
      break;
    case 'pip': {
      // 右クリックした枠の中で動かす。埋め込みの動画も浮かせられるように。
      const where = params.frame || contents;
      // 先に、浮かせた窓に出すボタンを用意しておく
      where
        .executeJavaScript(pip.controlScript(settings.get().pipSkipSeconds))
        .catch(() => {});
      // 第 2 引数は「人が押した」印。これが無いと Chromium に断られる
      where.executeJavaScript(pip.SCRIPT, true).then(
        (got) => send('browse:menu', { action: 'pip-done', value: got }),
        () => send('browse:menu', { action: 'pip-done', value: 'ng:' })
      );
      break;
    }
    case 'back':
      back.goBack();
      break;
    case 'forward':
      back.goForward();
      break;
    case 'reload':
      contents.reload();
      break;
    case 'inspect':
      contents.inspectElement(params.x || 0, params.y || 0);
      break;
    default:
      break;
  }
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function focusWindow() {
  if (!mainWindow) return createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/* ---------------- 単一インスタンス ---------------- */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', focusWindow);
}

/* ---------------- ブリッジ ---------------- */

bridge.onPairRequest = async (origin, name) => {
  focusWindow();
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    buttons: ['許可', '拒否'],
    defaultId: 0,
    cancelId: 1,
    title: 'ブラウザ拡張機能からの接続',
    message: 'ブラウザ拡張機能が Douga への接続を求めています。',
    detail: `拡張機能: ${name}\n識別子: ${origin}\n\n心当たりがない場合は「拒否」を選んでください。`,
    noLink: true
  });
  return response === 0;
};

bridge.on('capture', (capture) => {
  diagnostics.capture({ ...capture, source: '拡張機能' });
  focusWindow();
  send('capture:incoming', capture);
});

// アプリ内ブラウザからの知らせ。
// これまで転送しておらず、画面側は定期取得で代用していた
browse.on('update', (state) => {
  send('browse:update', state);
  /* ===== 札 ここから ===== */
  // 見付けただけで落とさないことは多い。後から探せるように控える。
  // 札を消すときは、この 4 行も一緒に消す
  const real = (state.candidates || []).filter((c) => !c.noise);
  if (real.length && state.pageUrl) {
    browseStore.seeVideo({ url: state.pageUrl, title: state.pageTitle || '' });
  }
  /* ===== 札 ここまで ===== */
});
browse.on('download', (info) => send('browse:download', info));

bridge.on('status', (status) => send('bridge:status', status));
bridge.on('paired', (client) => send('bridge:paired', client));

/* ---------------- キュー ---------------- */

/**
 * 終わったことを知らせる。
 *
 * 高画質化は長さによっては数時間かかる。画面を見ながら待つ人はいないので、
 * 終わったときだけ気づけるようにする。
 *
 * 画面が前に出ているときは出さない。見えているものを重ねて知らせない。
 */
const notified = new Set();

function notifyDone(job) {
  if (!settings.get().notifyOnComplete) return;
  if (!['completed', 'error'].includes(job.status)) return;
  if (notified.has(job.id)) return;
  notified.add(job.id);
  // 際限なく増やさない
  if (notified.size > 200) notified.delete(notified.values().next().value);

  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()) return;
  if (!Notification.isSupported()) return;

  try {
    const done = job.status === 'completed';
    const note = new Notification({
      title: done ? 'ダウンロードが完了しました' : 'ダウンロードに失敗しました',
      body: job.title || job.url || '',
      silent: !done
    });
    // 押したらアプリを前に出す。押さなければ何も起きない
    note.on('click', () => {
      focusWindow();
      if (done && job.filePath) shell.showItemInFolder(job.filePath);
    });
    note.show();
  } catch {
    /* 通知が出せない環境でも、ダウンロード自体には影響させない */
  }
}

queue.on('update', (job) => {
  notifyDone(job);
  send('job:update', job);
});

// 同じものを前に落としていないか
ipcMain.handle('job:findPrevious', (_event, url) => queue.findPrevious(url));
queue.on('removed', (id) => send('job:removed', id));

/* ---------------- IPC ---------------- */

ipcMain.handle('settings:get', () => settings.get());

ipcMain.handle('settings:set', async (_event, patch) => {
  const before = settings.get();
  const after = settings.set(patch || {});
  // 弾幕の見た目は、開いたまま変えられたほうが合わせやすい
  if (Object.keys(patch || {}).some((key) => key.startsWith('danmaku'))) refreshDanmaku();
  if (before.bridgePort !== after.bridgePort || before.bridgeEnabled !== after.bridgeEnabled) {
    if (after.bridgeEnabled) await bridge.start();
    else bridge.stop();
    send('bridge:status', bridge.status());
  }
  if (before.downloadDir !== after.downloadDir) gifmaker.setOutputDir(after.downloadDir);
  return after;
});

ipcMain.handle('settings:chooseDir', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: settings.get().downloadDir
  });
  if (result.canceled || !result.filePaths.length) return null;
  settings.set({ downloadDir: result.filePaths[0] });
  gifmaker.setOutputDir(result.filePaths[0]);
  return result.filePaths[0];
});

const BINARY_SETTING_KEYS = {
  ffmpeg: 'ffmpegPath',
  ytdlp: 'ytdlpPath',
  realesrgan: 'realesrganPath',
  aria2c: 'aria2cPath'
};

ipcMain.handle('settings:chooseBinary', async (_event, which) => {
  const titles = {
    ffmpeg: 'ffmpeg の実行ファイルを選択',
    ytdlp: 'yt-dlp の実行ファイルを選択',
    realesrgan: 'Real-ESRGAN の実行ファイルを選択',
    aria2c: 'aria2c の実行ファイルを選択'
  };
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    title: titles[which] || '実行ファイルを選択'
  });
  if (result.canceled || !result.filePaths.length) return null;
  const chosen = result.filePaths[0];
  const key = BINARY_SETTING_KEYS[which];
  if (key) settings.set({ [key]: chosen });
  return chosen;
});

ipcMain.handle('bridge:status', () => bridge.status());

ipcMain.handle('bridge:unpair', (_event, origin) => {
  const cfg = settings.get();
  settings.set({ pairedClients: cfg.pairedClients.filter((c) => c.origin !== origin) });
  return bridge.status();
});

ipcMain.handle('bridge:regenerateToken', async () => {
  const crypto = require('crypto');
  settings.set({ token: crypto.randomBytes(24).toString('hex'), pairedClients: [] });
  return bridge.status();
});

ipcMain.handle('browse:partition', () => browse.partition());
ipcMain.handle('browse:metaScript', () => pageMetaScript.SOURCE);
ipcMain.handle('browse:state', (_event, id) => browse.state(id));
ipcMain.handle('browse:forget', (_event, id) => {
  browse.forget(id);
  return true;
});
ipcMain.handle('browse:reset', (_event, { id, url } = {}) => {
  browse.reset(id, url || '');
  return browse.state(id);
});
ipcMain.handle('browse:setPage', (_event, { id, url, title } = {}) => {
  browse.setPage(id, url, title);
  return browse.state(id);
});
ipcMain.handle('browse:cookies', (_event, urls) => browse.cookiesFor(urls || []));
/**
 * まとめてキューに入れるときに使う Cookie。
 *
 * 解析を通さずに何件も入れるので、ここで一度だけ書き出して使い回す。
 * 自分のブラウザで入ったログインなので、受け取りの可否を問う相手はいない。
 */
ipcMain.handle('browse:cookieFile', async (_event, urls) => {
  const list = await browse.cookiesFor(urls || []);
  if (!cookies.shouldUse({ cookieSource: 'browser', acceptCookies: settings.get().acceptCookies })) {
    return null;
  }
  return cookies.write(list);
});
// ページにあるものを、そのまま保存する（絵・資料・書庫）。
// 振り分けは will-download が引き受けるので、ここでは頼むだけ
ipcMain.handle('browse:fetch', (_event, { wcId, url } = {}) => browse.fetchFile(wcId, url));
ipcMain.handle('browse:clearData', () => browse.clearData());

/* ---------------- ログイン情報 ---------------- */

/**
 * 保存するかどうかを尋ねる前の控え。
 *
 * パスワードそのものは画面側へ渡さない。画面に出てしまえば、
 * アプリ内ブラウザで開いたページの不具合ひとつで漏れる経路が増える。
 * 画面が知るのは「どのサイトの誰か」までで、中身は本体に置いたままにする。
 */
let pendingLogin = null;

/**
 * どのサイトとして扱うかは、必ず実際に開いている URL から決める。
 * ページ側の申告を信じると、偽サイトが他サイトを名乗って
 * 保存済みのパスワードを引き出せてしまう。
 */
function senderUrl(event) {
  try {
    return (event.senderFrame && event.senderFrame.url) || '';
  } catch {
    return '';
  }
}

ipcMain.handle('password:forPage', (event) => {
  if (settings.get().savePasswords === false) return [];
  const url = senderUrl(event);
  if (!credentials.originKey(url)) return [];
  return passwords.forPage(url).map((e) => ({ username: e.username, password: e.password }));
});

ipcMain.on('password:used', (event, payload) => {
  const url = senderUrl(event);
  const origin = credentials.originKey(url);
  if (!origin) return;
  passwords.touch({ origin, username: (payload && payload.username) || '' });
});

ipcMain.on('password:captured', (event, payload) => {
  if (settings.get().savePasswords === false) return;
  if (!payload || typeof payload.password !== 'string' || !payload.password) return;
  const url = senderUrl(event);
  const origin = credentials.originKey(url);
  if (!origin) return;
  const candidate = {
    origin,
    username: String(payload.username || ''),
    password: payload.password,
    secure: credentials.isSecure(url)
  };
  const kind = passwords.offerFor(candidate);
  if (kind === 'none') return;
  pendingLogin = candidate;
  send('password:offer', { origin, username: candidate.username, kind, secure: candidate.secure });
});

ipcMain.handle('password:savePending', () => {
  if (!pendingLogin) return false;
  const ok = passwords.put(pendingLogin);
  pendingLogin = null;
  return ok;
});

ipcMain.handle('password:dismissPending', () => {
  pendingLogin = null;
  return true;
});

ipcMain.handle('password:available', () => passwords.available());
ipcMain.handle('password:list', () => passwords.list());
ipcMain.handle('password:remove', (_event, entry) => passwords.remove(entry || {}));
ipcMain.handle('password:clear', () => passwords.clear());


/* ---------------- 履歴とブックマーク ---------------- */

ipcMain.handle('browse:visit', (_event, { url, title } = {}) => {
  browseStore.addHistory({ url, title });
  return true;
});
ipcMain.handle('browse:titleKnown', (_event, { url, title } = {}) => {
  browseStore.updateTitle(url, title);
  return true;
});
ipcMain.handle('browse:history', (_event, options) => browseStore.history(options || {}));
ipcMain.handle('browse:historyRemove', (_event, target) =>
  // まとめて消すかどうかは設定で決まる。既定は押した 1 件だけ
  browseStore.removeHistory(target, { allMatching: settings.get().historyRemoveAll === true })
);
ipcMain.handle('browse:saveSession', (_event, info) =>
  browseStore.saveSession((info && info.tabs) || [], (info && info.activeIndex) || 0)
);
ipcMain.handle('browse:lastSession', () =>
  settings.get().restoreTabs === true ? browseStore.lastSession() : null
);
ipcMain.handle('browse:historyClear', () => browseStore.clearHistory());
ipcMain.handle('browse:bookmarks', () => browseStore.bookmarks());
ipcMain.handle('browse:bookmarkToggle', (_event, info) => browseStore.toggleBookmark(info || {}));
ipcMain.handle('browse:bookmarkRemove', (_event, url) => browseStore.removeBookmark(url));
ipcMain.handle('browse:bookmarkMove', (_event, info) => browseStore.moveBookmark(info || {}));
ipcMain.handle('browse:bookmarkRename', (_event, info) => browseStore.renameBookmark(info || {}));

/**
 * 本体の窓を前に出す。
 *
 * 浮かせた窓を見ている間、本体を最小にしていることがある。そのとき
 * 小窓を閉じると行き場が無くなるので、元の大きさに戻して前に出す。
 *
 * always が false のときは、最小になっているときだけ動かす。
 * ただ閉じただけで、見ていた別のソフトの前に割り込むことはしない。
 */
/** ミニ窓にする前の形。ミニ窓でないときは null */
let beforeMini = null;

/*
 * ミニ窓。
 *
 * 浮かせた窓の中身は Chromium が描くので、こちらからボタンを足せない。
 * 足せるようにする道（Document Picture-in-Picture）は、アプリ内ブラウザの
 * 中から呼ぶとページごと落ちる。だから窓の中を作り替えるのではなく、
 * Douga 自身を小さくして手前に出す。映しているのはページそのものなので、
 * そのサイトのシークバーも設定もそのまま使える。
 */
ipcMain.handle('window:mini', (_event, want) => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const on = !!want;
  if (on === !!beforeMini) return on;
  if (on) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    beforeMini = { ...mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() };
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    const area = screen.getDisplayMatching(mainWindow.getBounds()).workArea;
    const width = Math.min(520, Math.max(320, area.width - 40));
    // 16:9 の映像と、下の細い帯の分
    const height = Math.min(area.height - 40, Math.round((width * 9) / 16) + 36);
    mainWindow.setBounds({
      x: area.x + area.width - width - 20,
      y: area.y + area.height - height - 20,
      width,
      height
    });
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    mainWindow.show();
    return true;
  }
  mainWindow.setAlwaysOnTop(false);
  const { maximized, ...box } = beforeMini;
  beforeMini = null;
  mainWindow.setBounds(box);
  if (maximized) mainWindow.maximize();
  mainWindow.show();
  mainWindow.focus();
  return false;
});

ipcMain.handle('window:toFront', (_event, how) => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const always = !!(how && how.always);
  const small = mainWindow.isMinimized();
  if (!always && !small) return false;
  if (small) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  return true;
});
ipcMain.handle('browse:isBookmarked', (_event, url) => browseStore.isBookmarked(url));

/* ---------------- 検出ログ ---------------- */

/**
 * 観測した通信と判断の理由をファイルに書き出す。
 *
 * 手元で再現できない取りこぼしを直すには、実際に何が流れていたかを
 * 見る必要がある。推測で直すより、このファイルを 1 回見たほうが早い。
 */
ipcMain.handle('diagnostics:export', async () => {
  const bin = await binaries.status();
  const text = diagnostics.report(diagnostics.snapshot(), {
    app: app.getVersion(),
    electron: process.versions.electron,
    platform: `${process.platform} ${process.arch}`,
    ytdlp: (bin.ytdlp && bin.ytdlp.version) || (bin.ytdlp && bin.ytdlp.path) || '不明',
    ffmpeg: (bin.ffmpeg && bin.ffmpeg.version) || (bin.ffmpeg && bin.ffmpeg.path) || '不明'
  });

  const now = new Date();
  const two = (n) => String(n).padStart(2, '0');
  const name =
    `douga-検出ログ-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}` +
    `-${two(now.getHours())}${two(now.getMinutes())}.txt`;

  const result = await dialog.showSaveDialog(mainWindow, {
    title: '検出ログを書き出す',
    defaultPath: path.join(app.getPath('downloads'), name),
    filters: [{ name: 'テキスト', extensions: ['txt'] }]
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };

  await require('fs').promises.writeFile(result.filePath, text, 'utf8');
  return { ok: true, path: result.filePath, bytes: Buffer.byteLength(text, 'utf8') };
});

ipcMain.handle('diagnostics:preview', () => diagnostics.report());

/* ---------------- 自動更新 ---------------- */

/**
 * 確認のときに落としたソースを覚えておく。
 * 更新を実行するときに、同じものをもう一度落とさずに済ませるため。
 */
let pendingUpdate = null;

/**
 * 更新の経路は配布の形で変わる。
 *
 *   ソースのまま  … update.js がファイルを入れ替える
 *   インストーラ  … ソースは読み取り専用の書庫に入るので入れ替えられない。
 *                   新しいインストーラを落として差し替える
 */
function packaged() {
  return app.isPackaged;
}

packagedUpdater.on('state', (info) => send('update:state', info));

ipcMain.handle('update:check', async (_event, options = {}) => {
  if (packaged()) {
    const result = await packagedUpdater.check();
    if (!result.ok) return result;
    return {
      ok: true,
      packaged: true,
      upToDate: !result.available,
      version: result.version
    };
  }
  try {
    const result = await update.check({ auto: !!options.auto });
    // 回数制限中や、直前に確認済みの場合は問い合わせ自体を省く
    if (result.skipped) return { ok: true, skipped: true, reason: result.reason };
    pendingUpdate = result.upToDate ? null : { version: result.latest, tree: result.tree };
    return {
      ok: true,
      upToDate: result.upToDate,
      current: result.current,
      latest: { sha: result.latest.sha, message: result.latest.message, date: result.latest.date },
      changes: result.changes
        ? {
            changed: result.changes.changed,
            added: result.changes.added,
            removed: result.changes.removed
          }
        : null,
      depsChanged: !!result.depsChanged
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

/**
 * 起動時の自動更新。
 *
 * 手で展開したフォルダには版の記録が無いため、開くたびに「不明」となり、
 * そのつど自分で更新を当てる必要があった。同じ場所から開くだけで
 * 最新になっているのが期待される動きなので、見つけたら当てる。
 *
 * ただし勝手に再起動はしない。作業中に画面が消えるほうが困るため、
 * 反映は利用者が再起動を押したときにする。
 */
ipcMain.handle('update:autoApply', async () => {
  const cfg = settings.get();
  if (!cfg.autoUpdateCheck || !cfg.autoUpdateApply) return { ok: true, skipped: true };

  // インストーラ版では、勝手に入れ替えない。
  // 入れ替えにはアプリを閉じる必要があり、作業中に起きると困る
  if (packaged()) {
    const found = await packagedUpdater.check();
    return { ok: true, skipped: true, packaged: true, available: !!found.available };
  }

  // ダウンロード中にソースを入れ替えない。動いている処理の足元を崩さないため
  const busy = queue.list().some((job) => queue.ACTIVE_STATUSES.includes(job.status));
  if (busy) return { ok: true, skipped: true, reason: 'busy' };

  try {
    const found = await update.check({ auto: true });
    if (found.skipped || found.upToDate) return { ok: true, skipped: true };

    const result = await update.apply({
      tree: found.tree,
      version: found.latest,
      keep: cfg.keepVersions
    });
    return { ok: true, applied: true, ...result };
  } catch (err) {
    // 更新できなくても、アプリ自体は使える
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('update:apply', async () => {
  if (packaged()) {
    // 落とし終わると state:'ready' が飛ぶ。入れ替えは利用者が押したとき
    const result = await packagedUpdater.download();
    return result.ok ? { ok: true, packaged: true, downloading: true } : result;
  }
  try {
    const tree = pendingUpdate ? pendingUpdate.tree : null;
    const version = pendingUpdate ? pendingUpdate.version : null;
    const result = await update.apply({ tree, version, keep: settings.get().keepVersions });
    pendingUpdate = null;
    return { ok: true, ...result };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

/**
 * PC の起動時にアプリを開く設定。
 *
 * npm start で動かしている場合、実行ファイルは electron 本体なので、
 * アプリの場所を引数で渡さないと「Electron の既定アプリ」が開いてしまう。
 */
function applyLoginItem(enabled) {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return false;
  try {
    // 引数は自分で引用符をつける。
    //
    // setLoginItemSettings は受け取った args を空白でつないで登録するだけで、
    // 1 つずつは囲まない。そのため空白を含む場所に置いていると、Windows が
    // そこで分割してしまい、次のような形で起動に失敗する:
    //
    //   「C:\...\総本山\Douga Neo」→ 引数1「...\Douga」＋ 引数2「Neo」
    //   → Unable to find Electron app at C:\...\総本山\Neo
    const appDir = path.resolve(__dirname, '..', '..');
    app.setLoginItemSettings({
      openAtLogin: !!enabled,
      path: process.execPath,
      args: app.isPackaged ? [] : [`"${appDir}"`]
    });
    return true;
  } catch {
    return false;
  }
}

ipcMain.handle('app:openAtLogin', (_event, enabled) => {
  settings.set({ openAtLogin: !!enabled });
  return applyLoginItem(enabled);
});

/**
 * クリップボードの監視。
 *
 * 知らせるだけで、勝手に解析まで進めない。
 * 中身は残さないので、設定を切れば何も読まなくなる。
 */
function applyClipboardWatch(enabled) {
  if (enabled === false) return clipboardWatch.stop();
  if (!clipboardWatch.enabled) {
    clipboardWatch.removeAllListeners('url');
    clipboardWatch.on('url', (url) => send('clipboard:url', url));
    clipboardWatch.start();
  }
  return true;
}

ipcMain.handle('app:watchClipboard', (_event, enabled) => {
  settings.set({ watchClipboard: !!enabled });
  applyClipboardWatch(!!enabled);
  return true;
});

ipcMain.handle('app:restart', () => {
  app.relaunch();
  app.exit(0);
  return true;
});

ipcMain.handle('update:restart', () => {
  // インストーラ版で新しい版を落とし終えていれば、入れ替えてから起動し直す
  if (packaged() && packagedUpdater.install()) return true;
  // 実行中のダウンロードがあれば、再開できる形で止めてから落とす
  app.relaunch();
  app.exit(0);
  return true;
});

/**
 * デスクトップにショートカットを作る。
 *
 * ランチャー（Douga起動.bat）は npm 経由で起動するため、黒いコンソール窓が
 * 残り続ける。Electron 本体は GUI アプリなので、直接起動すれば窓は出ない。
 * その「直接起動する」ショートカットをここで作る。
 */
ipcMain.handle('shell:createShortcut', async () => {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'この機能は Windows 専用です' };
  }
  try {
    // 起動のされ方で app.getAppPath() が app か、その親かに変わる。
    // アイコンは自分の居場所から数えたほうが確実
    const appDir = path.resolve(__dirname, '..', '..');
    const iconPath = path.join(appDir, 'build', 'icon.ico');
    const target = path.join(app.getPath('desktop'), 'Douga.lnk');

    const created = shell.writeShortcutLink(target, 'create', {
      // 開発用に npm start で動かしている場合、execPath は electron 本体を指す。
      // その場合だけアプリの場所を引数で渡す必要がある
      target: process.execPath,
      // 空白を含む場所に置かれていても 1 つの引数として渡るよう囲む
      args: app.isPackaged ? '' : `"${appDir}"`,
      cwd: appDir,
      icon: fs.existsSync(iconPath) ? iconPath : process.execPath,
      iconIndex: 0,
      description: 'Douga - 動画抽出・ダウンローダー'
    });

    if (!created) return { ok: false, error: 'ショートカットを作成できませんでした' };
    return { ok: true, path: target };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

/* ---------------- 過去の版とパッチ ---------------- */

ipcMain.handle('update:versions', () => update.listVersions());

ipcMain.handle('update:restore', async (_event, name) => {
  try {
    return { ok: true, ...update.restoreVersion(name) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('update:patches', () => {
  const dir = settings.get().patchDir;
  if (!dir) return { ok: true, dir: '', patches: [] };
  return { ok: true, dir, patches: update.listPatches(dir) };
});

ipcMain.handle('update:applyPatch', async (_event, name) => {
  try {
    const cfg = settings.get();
    if (!cfg.patchDir) return { ok: false, error: 'パッチ置き場が設定されていません' };
    return { ok: true, ...update.applyPatch(cfg.patchDir, name, { keep: cfg.keepVersions }) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('update:choosePatchDir', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'パッチ置き場を選ぶ',
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || !result.filePaths.length) return null;
  settings.set({ patchDir: result.filePaths[0] });
  return result.filePaths[0];
});

/**
 * 更新で何が変わったか。前に見せてから増えた分だけを返す。
 *
 * 版の番号では決めない。ソースのまま更新していると番号は動かないので、
 * 番号で見ると新しい項目を出しそびれる。かといって中身が変わるたびに
 * 全部出す作りでは、前に読んだ分まで毎回並ぶ。項目ごとに印を持たせる。
 *
 * まだ何も記録が無ければ全部出す。「初回だから」と黙って既読にすると、
 * 利用者から見れば何も出ないまま印だけ付き、二度と出なくなる。
 * 多い分には一度閉じれば済むが、出ないものは取り戻せない。
 */
ipcMain.handle('release:notes', (_event, options = {}) => {
  const version = app.getVersion();
  // 読み直すときは今の版の分だけ。これまでの全部を並べても、
  // 「前回から変わった点」を知りたい人の役には立たない
  if (options && options.all) {
    return { version, mode: 'all', groups: releaseNotes.groupByVersion(releaseNotes.notesFor(version)) };
  }
  const fresh = releaseNotes.unseen(releaseNotes.allNotes(), settings.get().seenNotes);
  return { version, mode: 'new', groups: releaseNotes.groupByVersion(fresh) };
});

ipcMain.handle('release:markSeen', () => {
  settings.set({ seenNotes: releaseNotes.idsOf(releaseNotes.allNotes()) });
  return true;
});



ipcMain.handle('update:version', () => ({
  app: app.getVersion(),
  packaged: app.isPackaged,
  commit: update.localCommit(),
  branch: update.BRANCH,
  // どのフォルダを動かしているか。コピーが複数あると、
  // 更新したつもりの版と動かしている版が食い違う
  root: update.rootDir()
}));

ipcMain.handle('update:openFolder', async () => {
  await shell.openPath(update.rootDir());
  return true;
});

ipcMain.handle('diagnostics:reset', () => {
  diagnostics.reset();
  return true;
});

ipcMain.handle('binaries:status', (_event, options = {}) => binaries.status(options));

ipcMain.handle('postprocess:presets', () => postprocess.presetList());

/**
 * 10 秒だけ処理して、元と処理後を書き出す。
 *
 * 高画質化は動画の長さによっては数時間かかる。効果があるか
 * 分からないまま待つのは無駄なので、先に短く試せるようにする。
 */
ipcMain.handle('postprocess:sample', async (_event, { filePath, duration } = {}) => {
  try {
    const result = await postprocess.sample(filePath, {
      duration,
      onProgress: (p) => send('postprocess:sampleProgress', p)
    });
    return { ok: true, ...result };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

/* ===== GIF切り出し ここから（手順は docs/remove-gif-clip.ja.md） ===== */

/** 走っている GIF づくり。止められるように控える */
let gifClipRun = null;

ipcMain.handle('gifclip:choices', () => ({
  widths: gifClipShared.WIDTHS,
  rates: gifClipShared.RATES,
  palettes: gifClipShared.PALETTES,
  maxSeconds: gifClipShared.MAX_SECONDS
}));

ipcMain.handle('gifclip:make', async (_event, { filePath, duration, options } = {}) => {
  if (gifClipRun) return { ok: false, error: '前の GIF をまだ作っています。' };
  const controller = new AbortController();
  gifClipRun = controller;
  try {
    const result = await gifClip.make(filePath, options, {
      duration,
      onProgress: (p) => send('gifclip:progress', p),
      signal: controller.signal
    });
    return { ok: true, ...result };
  } catch (err) {
    return { ok: false, error: err.canceled ? 'キャンセルしました。' : err.message };
  } finally {
    gifClipRun = null;
  }
});

ipcMain.handle('gifclip:cancel', () => {
  if (!gifClipRun) return false;
  gifClipRun.abort();
  return true;
});

ipcMain.handle('gifclip:recent', () => gifClip.pruneMissing());
ipcMain.handle('gifclip:forget', (_event, filePath) => gifClip.forget(filePath));

/* ===== GIF切り出し ここまで ===== */

ipcMain.handle('binaries:install', async (_event, which) => {
  const onProgress = (p) => send('binaries:progress', p);
  // 未知の値で黙って yt-dlp を入れてしまわないよう、明示的に振り分ける
  const installers = {
    ffmpeg: binaries.installFfmpeg,
    ytdlp: binaries.installYtdlp,
    aria2c: binaries.installAria2c
  };
  const install = installers[which];
  if (!install) throw new Error(`自動インストールに対応していません: ${which}`);
  await install(onProgress);
  return binaries.status();
});

ipcMain.handle(
  'engine:probe',
  async (_event, { id, url, headers, cookies: cookieList, cookieSource, candidates, meta }) => {
    const controller = new AbortController();
    if (id) probeControllers.set(id, controller);

    const trusted = cookies.shouldUse({
      cookieSource,
      acceptCookies: settings.get().acceptCookies
    });
    const cookieFile = trusted ? cookies.write(cookieList) : null;
    try {
      // ページ URL がだめでも、拡張機能が検出したストリームへ自動で落ちる
      const { info, usedUrl, attempts } = await engine.probeChain(url, candidates, {
        headers,
        cookieFile,
        // ページから読み取ったタイトル等。yt-dlp が取れなかった分だけ補う
        meta,
        signal: controller.signal
      });
      // 後続のダウンロードでも同じ Cookie を使えるようにパスを返す
      // HLS を ffmpeg で取る場合、Cookie はファイルではなくヘッダで渡す
      if (info && info.source === 'hls' && trusted) {
        info.cookieHeader = cookies.headerFor(usedUrl, cookieList);
      }
      diagnostics.probe({
        target: url,
        ok: true,
        attempts,
        formats: info && Array.isArray(info.formats) ? info.formats.length : null,
        title: (info && info.title) || ''
      });
      return { ok: true, info, cookieFile, usedUrl, attempts };
    } catch (err) {
      cookies.remove(cookieFile);
      diagnostics.probe({
        target: url,
        ok: false,
        error: err.message,
        attempts: err.attempts || []
      });
      return {
        ok: false,
        error: err.message,
        detail: err.detail || null,
        attempts: err.attempts || []
      };
    } finally {
      if (id) probeControllers.delete(id);
    }
  }
);

ipcMain.handle('engine:cancelProbe', (_event, id) => {
  const controller = probeControllers.get(id);
  if (controller) controller.abort();
  return true;
});

ipcMain.handle('job:list', () => queue.list());

/*
 * もう落としてあるファイルを、後から種類ごとに分ける。
 *
 * 人のファイルを動かすので、組み立て（plan）と実行（run）を分けてある。
 * 画面は先に一覧を出し、もう一度押されてから動かす。
 * いま取り込んでいる最中のものには触らない。
 */
function busyFiles() {
  const busy = [];
  for (const job of queue.list()) {
    if (job.status === 'completed' || job.status === 'failed' || job.status === 'canceled') continue;
    if (job.filePath) busy.push(job.filePath);
    if (job.sourcePath) busy.push(job.sourcePath);
  }
  return busy;
}

ipcMain.handle('organize:plan', (_event, how) =>
  organize.plan({ deep: !!(how && how.deep), busy: busyFiles() })
);

ipcMain.handle('organize:run', (_event, how) =>
  organize.run({ deep: !!(how && how.deep), busy: busyFiles() })
);

ipcMain.handle('organize:undo', () => organize.undo());

ipcMain.handle('organize:canUndo', () => organize.canUndo());

/* ===== 札 ここから（手順は docs/remove-home-cards.ja.md） ===== */

/* ---------------- ダウンロードタブの札 ---------------- */

ipcMain.handle('home:types', () => widgets.TYPES);

ipcMain.handle('home:layout', () => {
  const saved = settings.get().homeLayout;
  // まだ決めていなければ既定の並び。空の配列は「全部外した」なので尊重する
  return saved === null || saved === undefined
    ? widgets.defaultLayout()
    : widgets.normalizeLayout(saved);
});

ipcMain.handle('home:setLayout', (_event, layout) => {
  const next = widgets.normalizeLayout(layout);
  settings.set({ homeLayout: next });
  return next;
});

ipcMain.handle('home:data', (_event, types) => home.collect(types || [], queue.list()));

ipcMain.handle('home:setNote', (_event, text) => {
  settings.set({ homeNote: String(text == null ? '' : text).slice(0, 4000) });
  return true;
});

ipcMain.handle('home:setLinks', (_event, links) => {
  const list = (Array.isArray(links) ? links : [])
    .map((item) => ({
      name: String((item && item.name) || '').slice(0, 40),
      url: String((item && item.url) || '').slice(0, 2000)
    }))
    .filter((item) => item.url)
    .slice(0, 30);
  settings.set({ homeLinks: list });
  return list;
});

/** 見付けたが落としていないページ。札に出す */
ipcMain.handle('home:forgetSeen', (_event, url) => browseStore.forgetSeenVideo(url));

/* ===== 札 ここまで ===== */
ipcMain.handle('job:add', (_event, spec) => queue.add(spec));
ipcMain.handle('job:cancel', (_event, id) => queue.cancel(id));
ipcMain.handle('job:retry', (_event, id) => queue.retry(id));
ipcMain.handle('job:remove', (_event, id) => queue.remove(id));
ipcMain.handle('job:clearFinished', () => {
  queue.clearFinished();
  return queue.list();
});
ipcMain.handle('job:resumeInterrupted', () => queue.resumeInterrupted());

/* ---------------- 取り込んだ道具（GIF 作成・編集） ---------------- */

const gifCall = (work) => async (_event, value) => {
  try {
    return { ok: true, ...(await work(value)) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
};

/**
 * 取り込んだ道具 1 つ分の窓口をまとめて開ける。
 *
 * 道具ごとに違うのは頭文字と、出来上がりを知らせる文言だけ。
 * 写して増やすと、片方だけ直されてもう片方に穴が残る。
 */
function wireEmbedded(prefix, tool, { savedTitle }) {
  ipcMain.handle(`${prefix}:status`, () => tool.status());
  ipcMain.handle(`${prefix}:start`, gifCall(() => tool.start()));
  ipcMain.handle(`${prefix}:open`, gifCall((filePath) => tool.open(filePath)));
  ipcMain.handle(`${prefix}:stop`, gifCall(() => tool.stop()));
  ipcMain.handle(
    `${prefix}:install`,
    gifCall(() => tool.install((p) => send(`${prefix}:progress`, p)))
  );
  ipcMain.handle(
    `${prefix}:check`,
    gifCall(async ({ auto = false } = {}) => {
      const cfg = settings.get();
      // 入れていない人のために、起動のたびに通信しない
      if (auto && (!cfg.autoUpdateCheck || !tool.status().installed)) return { skipped: true };
      const found = await tool.check();
      if (auto && cfg.autoUpdateApply && found.installed && found.available && !found.failedBefore) {
        return { applied: true, ...(await tool.install()) };
      }
      return found;
    })
  );

  tool.events.on('reveal', ({ path: filePath }) => shell.showItemInFolder(filePath));
  tool.events.on('stopped', () => send(`${prefix}:stopped`));
  tool.events.on('saved', ({ name }) => {
    // 別のことをしている間に終わったときだけ知らせる
    if (!settings.get().notifyOnComplete || !Notification.isSupported()) return;
    if (mainWindow && mainWindow.isFocused()) return;
    new Notification({ title: savedTitle, body: name }).show();
  });
}

wireEmbedded('gif', gifmaker, { savedTitle: 'GIF ができました' });
/* ===== 編集 ここから ===== */
wireEmbedded('editor', editor, { savedTitle: '書き出しが終わりました' });
/* ===== 編集 ここまで ===== */

ipcMain.handle('shell:showItem', (_event, filePath) => {
  if (!filePath) return false;
  shell.showItemInFolder(filePath);
  return true;
});

ipcMain.handle('shell:openPath', async (_event, target) => {
  if (!target) return false;
  const error = await shell.openPath(target);
  return !error;
});

ipcMain.handle('shell:openExternal', async (_event, url) => {
  if (!/^https?:\/\//i.test(url || '')) return false;
  await shell.openExternal(url);
  return true;
});

/* ---------------- ライフサイクル ---------------- */

app.whenReady().then(async () => {
  // Windows がこのアプリを 1 つのものとして扱うために要る。
  // これが無いとタスクバーへの固定が electron.exe として扱われ、
  // 固定したアイコンから起動できないことがある
  if (process.platform === 'win32') app.setAppUserModelId('com.douga.app');

  // アプリ内ブラウザの監視を始める（拡張機能なしで動かすための経路）
  browse.attach();
  browse.usePagePreload(path.join(__dirname, '..', 'preload', 'webview.js'));
  // 前回のキューを読み込む（実行中だったものは「中断」になる）
  queue.restore();
  createWindow();

  // ここから先は画面が出てからでよい。起動を待たせない
  setImmediate(async () => {
    cookies.clearAll();
    try {
      await bridge.start();
      send('bridge:status', bridge.status());
    } catch {
      /* 連携が始まらなくても、アプリ単体では使える */
    }
    applyLoginItem(settings.get().openAtLogin);
    applyClipboardWatch(settings.get().watchClipboard);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  // 待たない。標準入力が閉じれば、向こうが自分で片付けて終わる
  gifmaker.stop();
  clipboardWatch.stop();
  bridge.stop();
  // 遅延書き込みが残っていると履歴が失われる
  browseStore.saveNow();
  // 遅延書き込みが残っていると終了時に失われるので、確実に吐き出す
  queue.saveNow();
  cookies.clearAll();
});
