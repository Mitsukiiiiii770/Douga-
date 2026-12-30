'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');

const DEFAULTS = {
  downloadDir: '',
  ytdlpPath: '',
  ffmpegPath: '',
  maxConcurrent: 2,
  concurrentFragments: 5,
  bridgePort: 47615,
  bridgeEnabled: true,
  token: '',
  pairedClients: [],
  // mp4 に収まらないコーデックのときだけ mkv へ落とす（再エンコードなし）
  container: 'mp4/mkv',
  qualityPreset: 'max',
  maxHeight: 0,
  acceptCookies: true,
  extraArgs: '',
  // 取得の速度上限。'2M' のように書く。空なら制限しない
  limitRate: '',
  // 保存先の分け方。'' / 'site' / 'date' / 'site/date'
  folderPattern: '',
  // 落としたものを、種類ごとのフォルダへ自動で分けるか
  sortByKind: true,
  // 種類ごとのフォルダ名。既定から変えたものだけ入る { video: 'Movies' }
  kindFolders: {},
  // 終わったときに Windows の通知を出す
  notifyOnComplete: true,
  // アプリ内ブラウザでログイン情報を覚えるか
  savePasswords: true,
  // 次に開いたとき、前回のタブをそのまま出すか
  restoreTabs: false,
  // ブックマークバーをアドレス欄の下に出すか
  showBookmarkBar: true,
  // 履歴を 1 件消したとき、同じ URL をまとめて消すか
  historyRemoveAll: false,
  /* ===== GIF切り出し ここから ===== */
  // GIF づくりを出すか。うまくいかなければこれだけで引っ込められる
  gifClip: true,
  // 最近作った GIF [{ filePath, source, size, at, options }]
  recentGifClips: [],
  /* ===== GIF切り出し ここまで ===== */
  // ダウンロードタブの札そのものを出すか。
  // うまくいかなかったときに、これだけで丸ごと引っ込められる
  homeCards: true,
  // ダウンロードタブに置く札の並び。null は「まだ決めていない」
  homeLayout: null,
  // 自分で決めたリンク [{ name, url }]
  homeLinks: [],
  // 自由に書けるメモ
  homeNote: '',
  // 生配信のコメントを映像の上に流すか
  danmaku: false,
  // 端から端まで流れきるまでの秒数
  danmakuSeconds: 8,
  danmakuFontSize: 24,
  danmakuOpacity: 0.85,
  // 同時に使う行数
  danmakuLanes: 10,
  // 最後に見せた「変わった点」の印。中身が変わったときだけ出すため
  // 既に見せた項目の印。null は「一度も記録していない」= 初回
  seenNotes: null,
  // ダウンロード後の高画質化。既定は無効（再エンコードに時間がかかるため）
  postProcess: 'none',
  postProcessCustom: '',
  postEncoder: 'x264',
  // 高画質化が成功した後、元のファイルを残すか。
  // 残すと容量は倍近くになるが、結果が気に入らなかったときに戻せる
  keepOriginalAfterEnhance: true,
  postCrf: 18,
  postFrameRate: 30,
  realesrganPath: '',
  aria2cPath: '',
  // aria2c があれば使う。1 本の動画を複数の接続に分けて取るので速い
  useAria2: true,
  // 起動時に更新を確認する。既定は有効（手で ZIP を落とす手間を無くすのが目的のため）
  autoUpdateCheck: true,
  // 更新が見つかったら、確認を待たずに適用する（反映は再起動時）
  autoUpdateApply: true,
  // GIF 機能の取得元。空なら公式の場所。「所有者/リポジトリ」か、手元のフォルダを書くと変えられる
  gifmakerSource: '',
  /* ===== 編集 ここから ===== */
  editorSource: '',
  /* ===== 編集 ここまで ===== */
  // 非公開リポジトリから更新を取るときだけ必要。空なら送らない
  githubToken: '',
  // GitHub を経由せず、手元のフォルダに置いたパッチから更新する場合の置き場
  patchDir: '',
  // 更新前の状態を何世代残すか
  keepVersions: 3,
  // PC の起動時にアプリを開く
  // 前に閉じたときの窓の形 {x, y, width, height, maximized}
  windowBounds: null,
  openAtLogin: false,
  // アプリ内ブラウザで一度に開けるタブの数。0 なら無制限
  maxBrowseTabs: 0,
  // 一度だけの手直し。昔書かれた 5 枚の上限を外したか（下の load() を見よ）
  tabLimitFreed: false,
  // 新しいタブを開いたとき、すぐそちらを表示するか。
  // 既定は裏で開く（読んでいる途中で画面が変わるのは邪魔）
  focusNewTab: false,
  // 裏で開いたタブの扱い。hold / muted / defer / full
  // 既定は「読み込むが、再生は止めておく」（題は見たいが、流れてほしくはない）
  backgroundTabs: 'hold',
  // タブに標準を合わせたとき、小窓を出すか
  tabPreview: true,
  // その小窓に、ページそのものを映すか
  tabPreviewLive: true,
  // その小窓を見ている間に、まだ読み込んでいないタブを読み込むか
  tabPreviewLoads: false,
  // 浮かせた窓の送り・戻しの秒数
  pipSkipSeconds: 10,
  // 浮かせ方。'small'（Chromium の小窓）/ 'mini'（Douga を小さくして手前に）
  pipMode: 'small',
  // 「次のページ」をいくつ辿って集めるか。0 なら辿らない
  crawlPages: 5,
  // robots.txt に従うか。既定は従う
  crawlRobots: true,
  // 画面の分け方。'one' / 'two' / 'three' / 'four'
  splitLayout: 'one',
  // 分けているときの音。'focus'（選んでいる 1 つだけ）/ 'all'
  splitSound: 'focus',
  // 境目の位置。分け方ごとに { x, y }（0.15〜0.85）
  splitSizes: {},
  // 普通の小窓にしたときの、左右のボタンの使い道
  pipButtons: 'seek',
  // 上の帯の大きさ。normal / small / tiny
  topSize: 'normal',
  // 上のタブの並び。覚えていない名前は後ろに付く
  tabOrder: [],
  // 画面の中のかたまりの並びと、隠してあるもの。タブ名 → {order, off}
  panelLayout: {},
  // アプリ内ブラウザを開いたときに表示するページ
  browseHomePage: 'https://www.google.com',
  // アドレス欄に URL 以外を入れたときの検索先。%s が検索語に置き換わる
  searchUrl: 'https://www.google.com/search?q=%s',
  // クリップボードに動画の URL が来たら知らせる。
  // 中身はどこにも残さない（http(s) 以外は見ずに捨てる）
  watchClipboard: true,
  // アプリ内ブラウザで広告・計測を止める
  blockAds: true,
  // 自分で足す配信元。1 行 1 件
  adBlockExtra: ''
};

let cache = null;
let filePath = null;

function file() {
  if (!filePath) filePath = path.join(app.getPath('userData'), 'settings.json');
  return filePath;
}

function load() {
  if (cache) return cache;
  let stored = {};
  try {
    stored = JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    stored = {};
  }
  // 一時期、実在しない場所を初期値にしていた。初期値もファイルに書かれるので、
  // 初期値を直すだけでは、その間に開いた人の設定に残り続ける
  if (stored.gifmakerSource === 'Mitsukiiiiii770/gifmaker') delete stored.gifmakerSource;
  // 以前はタブを 5 枚で打ち止めにしていた。初期値もファイルに書かれるので、
  // 初期値を無制限に変えるだけでは、それまでに開いた人には効かない。
  // 一度だけ、書かれていた上限を外す。欲しい人は設定で付け直せる
  const freeTabs = !stored.tabLimitFreed;
  if (freeTabs) delete stored.maxBrowseTabs;
  cache = { ...DEFAULTS, ...stored };
  if (freeTabs) {
    cache.tabLimitFreed = true;
    save();
  }
  if (!cache.downloadDir) cache.downloadDir = app.getPath('downloads');
  if (!cache.token) {
    cache.token = crypto.randomBytes(24).toString('hex');
    save();
  }
  return cache;
}

function save() {
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(cache, null, 2), { mode: 0o600 });
  } catch (err) {
    console.error('設定の保存に失敗:', err);
  }
}

function get() {
  return { ...load() };
}

function set(patch) {
  load();
  Object.assign(cache, patch);
  save();
  return get();
}

module.exports = { get, set, DEFAULTS };
