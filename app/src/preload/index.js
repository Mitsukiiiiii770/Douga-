'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const loginBlocks = require('../shared/login-blocks');
const shortcutsShared = require('../shared/shortcuts');
const searchShared = require('../shared/search');
const newTabShared = require('../shared/new-tab');
const backgroundTabs = require('../shared/background-tabs');
const tabPreview = require('../shared/tab-preview');
const tabLimit = require('../shared/tab-limit');
const pageSummary = require('../shared/page-summary');
const mediaHold = require('../shared/media-hold');
const pip = require('../shared/pip');
const split = require('../shared/split');
const pageVideos = require('../shared/page-videos');
const pageAssets = require('../shared/page-assets');
const drm = require('../shared/drm');
const pageCrawl = require('../shared/page-crawl');
const topBar = require('../shared/top-bar');
const panelLayout = require('../shared/panel-layout');
const dropSpot = require('../shared/drop-spot');
const widgetsShared = require('../shared/widgets');
/* ===== GIF切り出し ここから ===== */
const gifClipShared = require('../shared/gif-clip');
/* ===== GIF切り出し ここまで ===== */
const foldering = require('../shared/foldering');
const kinds = require('../shared/kinds');
const organizeShared = require('../shared/organize');

/**
 * レンダラーに公開する API。nodeIntegration は無効なので、
 * 必要な操作だけをここで明示的に橋渡しする。
 */
const listen = (channel) => (callback) => {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

/** 取り込んだ道具 1 つ分の窓口 */
const embedded = (prefix) => ({
  status: () => ipcRenderer.invoke(`${prefix}:status`),
  check: (options) => ipcRenderer.invoke(`${prefix}:check`, options),
  install: () => ipcRenderer.invoke(`${prefix}:install`),
  start: () => ipcRenderer.invoke(`${prefix}:start`),
  stop: () => ipcRenderer.invoke(`${prefix}:stop`),
  open: (filePath) => ipcRenderer.invoke(`${prefix}:open`, filePath),
  onProgress: listen(`${prefix}:progress`),
  onStopped: listen(`${prefix}:stopped`)
});

contextBridge.exposeInMainWorld('douga', {
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (patch) => ipcRenderer.invoke('settings:set', patch),
    chooseDir: () => ipcRenderer.invoke('settings:chooseDir'),
    // 保存先の分け方の選択肢
    folderPatterns: () => foldering.PATTERNS,
    // 種類ごとの分け先
    kinds: () => kinds.KINDS.map((k) => ({ id: k.id, name: k.name, folder: k.folder })),
    kindName: (id) => kinds.kindFor(id).name,
    kindFolder: (id, named) => kinds.folderOf(id, named),
    kindOf: (about) => kinds.kindOf(about),
    // もう落としてあるファイルを、後から分ける
    organizePlan: (how) => ipcRenderer.invoke('organize:plan', how),
    organizeRun: (how) => ipcRenderer.invoke('organize:run', how),
    organizeUndo: () => ipcRenderer.invoke('organize:undo'),
    organizeCanUndo: () => ipcRenderer.invoke('organize:canUndo'),
    organizeSummary: (plan) => organizeShared.summaryFor(plan),
    // 上の帯の大きさと、上のタブの並び
    topSizes: () => topBar.SIZES,
    topSize: (all) => topBar.sizeFrom(all),
    tabOrder: (saved, known) => topBar.order(saved, known),
    tabMoved: (list, from, to) => topBar.moved(list, from, to),
    // 画面の中のかたまりの並びと、出し入れ
    panelBlocks: (saved, panel, known) => panelLayout.forPanel(saved, panel, known),
    panelMoved: (saved, panel, known, from, to) => panelLayout.withMove(saved, panel, known, from, to),
    panelToggled: (saved, panel, known, id) => panelLayout.withToggle(saved, panel, known, id),
    panelReset: (saved, panel) => panelLayout.without(saved, panel),
    chooseBinary: (which) => ipcRenderer.invoke('settings:chooseBinary', which)
  },
  // つまんで並べ替えるときの、落とす場所の見立て
  drop: {
    axisOf: (me, others) => dropSpot.axisOf(me, others),
    pastHalf: (axis, me, point) => dropSpot.pastHalf(axis, me, point),
    nearest: (rects, point, axis) => dropSpot.nearest(rects, point, axis),
    indexFor: (from, index, after) => dropSpot.indexFor(from, index, after)
  },
  // 本体の窓そのものの出し入れ
  window: {
    toFront: (how) => ipcRenderer.invoke('window:toFront', how),
    mini: (on) => ipcRenderer.invoke('window:mini', on)
  },
  bridge: {
    status: () => ipcRenderer.invoke('bridge:status'),
    unpair: (origin) => ipcRenderer.invoke('bridge:unpair', origin),
    regenerateToken: () => ipcRenderer.invoke('bridge:regenerateToken'),
    onStatus: listen('bridge:status'),
    onPaired: listen('bridge:paired'),
    onCapture: listen('capture:incoming')
  },
  binaries: {
    status: (options) => ipcRenderer.invoke('binaries:status', options),
    install: (which) => ipcRenderer.invoke('binaries:install', which),
    onProgress: listen('binaries:progress')
  },
  /* ===== GIF切り出し ここから ===== */
  /**
   * 動画の一部をその場で GIF にする。
   *
   * 本格的な編集は GIF タブ（別で作っている gifmaker）が持つ。
   * こちらは取得元が使えないときの控えと、編集画面を開かずに
   * 1 か所だけ切り出したいときの近道。窓口の名前を分けておかないと、
   * どちらに繋がっているか分からなくなる。
   */
  gifClip: {
    choices: () => ipcRenderer.invoke('gifclip:choices'),
    make: (info) => ipcRenderer.invoke('gifclip:make', info),
    cancel: () => ipcRenderer.invoke('gifclip:cancel'),
    recent: () => ipcRenderer.invoke('gifclip:recent'),
    forget: (filePath) => ipcRenderer.invoke('gifclip:forget', filePath),
    onProgress: listen('gifclip:progress'),
    // 見積もりと注意は共通のものを使う。画面側で書き写さない
    normalize: (options, info) => gifClipShared.normalizeOptions(options, info),
    estimate: (options) => gifClipShared.estimateBytes(options),
    formatBytes: (value) => gifClipShared.formatBytes(value),
    warnFor: (options) => gifClipShared.warnFor(options)
  },
  /* ===== GIF切り出し ここまで ===== */

  /* ===== 札 ここから ===== */
  /** ダウンロードタブに置く札 */
  home: {
    types: () => ipcRenderer.invoke('home:types'),
    layout: () => ipcRenderer.invoke('home:layout'),
    setLayout: (layout) => ipcRenderer.invoke('home:setLayout', layout),
    data: (types) => ipcRenderer.invoke('home:data', types),
    setNote: (text) => ipcRenderer.invoke('home:setNote', text),
    setLinks: (links) => ipcRenderer.invoke('home:setLinks', links),
    forgetSeen: (url) => ipcRenderer.invoke('home:forgetSeen', url),
    // 並びの計算は共通のものを使う。画面側で書き写さない
    normalize: (layout) => widgetsShared.normalizeLayout(layout),
    move: (layout, type, to) => widgetsShared.moveCard(layout, type, to),
    toggle: (layout, type, width) => widgetsShared.toggleCard(layout, type, width),
    setWidth: (layout, type, width) => widgetsShared.setWidth(layout, type, width),
    available: (layout) => widgetsShared.available(layout),
    infoFor: (type) => widgetsShared.infoFor(type)
  },
  /* ===== 札 ここまで ===== */

  browse: {
    partition: () => ipcRenderer.invoke('browse:partition'),
    metaScript: () => ipcRenderer.invoke('browse:metaScript'),
    state: (id) => ipcRenderer.invoke('browse:state', id),
    reset: (info) => ipcRenderer.invoke('browse:reset', info),
    setPage: (info) => ipcRenderer.invoke('browse:setPage', info),
    forget: (id) => ipcRenderer.invoke('browse:forget', id),
    visit: (info) => ipcRenderer.invoke('browse:visit', info),
    titleKnown: (info) => ipcRenderer.invoke('browse:titleKnown', info),
    history: (options) => ipcRenderer.invoke('browse:history', options),
    historyRemove: (target) => ipcRenderer.invoke('browse:historyRemove', target),
    saveSession: (info) => ipcRenderer.invoke('browse:saveSession', info),
    lastSession: () => ipcRenderer.invoke('browse:lastSession'),
    historyClear: () => ipcRenderer.invoke('browse:historyClear'),
    bookmarks: () => ipcRenderer.invoke('browse:bookmarks'),
    bookmarkToggle: (info) => ipcRenderer.invoke('browse:bookmarkToggle', info),
    bookmarkRemove: (url) => ipcRenderer.invoke('browse:bookmarkRemove', url),
    bookmarkMove: (info) => ipcRenderer.invoke('browse:bookmarkMove', info),
    bookmarkRename: (info) => ipcRenderer.invoke('browse:bookmarkRename', info),
    isBookmarked: (url) => ipcRenderer.invoke('browse:isBookmarked', url),
    onOpenTab: listen('browse:open-tab'),
    onCrashed: listen('browse:crashed'),
    // 新しいタブの開き方。判断は共通のものを使う
    newTab: (payload) => newTabShared.normalize(payload),
    // その押し方は「新しいタブで開きたい」か
    newTabClick: (event) => newTabShared.fromClick(event),
    focusNewTab: (disposition, setting) => newTabShared.shouldFocus(disposition, setting),
    // 裏のタブをどう扱うか
    tabModes: () => backgroundTabs.MODES,
    tabMode: (settings) => backgroundTabs.modeFrom(settings),
    tabLimit: (settings) => tabLimit.limitFrom(settings),
    tabLimitClamp: (value) => tabLimit.clamp(value),
    tabLimitWord: (value) => tabLimit.limitWord(value),
    canOpenTab: (count, limit) => tabLimit.canOpen(count, limit),
    tabPlan: (mode, focus) => backgroundTabs.planFor(mode, focus),
    // 標準を合わせたときの小窓
    previewCard: (tab, options) => tabPreview.cardFor(tab, options),
    previewDelay: () => tabPreview.DELAY_MS,
    // ページ自身に中身を聞くための一式
    summaryScript: () => pageSummary.SCRIPT,
    // 裏のタブで動画を動かさないでおくための文
    // 動画を浮かせる（ピクチャインピクチャ）
    pipScript: () => pip.SCRIPT,
    // 浮かせた窓に出す送り・戻し
    pipControls: (seconds, buttons) => pip.controlScript(seconds, buttons),
    pipButtonModes: () => pip.BUTTON_MODES,
    pipButtons: (all) => pip.buttonsFrom(all),
    // 画面を分けて、同時に見る
    splitLayouts: () => split.LAYOUTS,
    splitLayout: (settings) => split.layoutFrom(settings),
    splitSounds: () => split.SOUNDS,
    splitSound: (settings) => split.soundFrom(settings),
    splitPanes: (layout) => split.panesOf(layout),
    splitFill: (panes, have, focus, layout) => split.fill(panes, have, focus, layout),
    splitMuted: (panes, focus, sound) => split.mutedIn(panes, focus, sound),
    splitKnobs: (layout) => split.knobsOf(layout),
    splitSizes: (settings, layout) => split.sizesFrom(settings, layout),
    splitWithSize: (settings, layout, knob, value) => split.withSize(settings, layout, knob, value),
    splitClamp: (value) => split.clampSize(value),
    // DRM で守られているかどうか。外さないが、見分けて理由は出す
    drmScript: () => drm.watchScript(),
    drmLine: (said) => drm.fromLine(said),
    drmNote: (info) => drm.noteFor(info),
    drmTag: (info) => drm.tagFor(info),
    splitMark: () => split.MARK,
    splitScript: () => split.focusScript(),
    pipModes: () => pip.MODES,
    pipMode: (settings) => pip.modeFrom(settings),
    pipMark: () => pip.MARK,
    pipBack: () => pip.BACK,
    pipSkip: (all) => pip.skipFrom(all),
    pipNotice: (result) => pip.noticeFor(result),
    holdScript: () => mediaHold.HOLD,
    releaseScript: () => mediaHold.RELEASE,
    cleanSummary: (raw) => pageSummary.clean(raw),
    // ページの書いた絵の住所。画面側は file:// なので https だけ受ける
    safeImage: (url) => pageSummary.safeImage(url),
    onShortcut: listen('browse:shortcut'),
    onMenu: listen('browse:menu'),
    // 画面側にフォーカスがあるときは、こちらで判定する
    shortcutFor: (event) => shortcutsShared.fromDom(event),
    cookies: (urls) => ipcRenderer.invoke('browse:cookies', urls),
    cookieFile: (urls) => ipcRenderer.invoke('browse:cookieFile', urls),
    fetch: (wcId, url) => ipcRenderer.invoke('browse:fetch', { wcId, url }),
    // ページにあるものを全部数え上げる（絵・音・資料・書庫まで）
    assetScript: () => pageAssets.collectScript(),
    assetMerge: (videos, assets) => pageAssets.merge(videos, assets),
    assetCounts: (list) => pageAssets.countsOf(list),
    assetOnly: (list, show) => pageAssets.onlyKinds(list, show),
    assetSummary: (list, picked) => pageAssets.summaryOf(list, picked),
    assetToQueue: (item) => pageAssets.goesToQueue(item),
    // 「次のページ」も辿って集める
    crawlPages: (settings) => pageCrawl.pagesFrom(settings),
    crawlRobots: (settings) => pageCrawl.robotsFrom(settings),
    crawlMax: () => pageCrawl.MAX_PAGES,
    crawlScript: (how) => pageCrawl.crawlScript(how),
    crawlSummary: (walked) => pageCrawl.summaryOf(walked),
    // ページの中の動画を数え上げて、選んでまとめて入れる
    videoScript: () => pageVideos.collectScript(),
    videoMerge: (found, candidates) => pageVideos.merge(found, candidates),
    videoSummary: (list, picked) => pageVideos.summaryOf(list, picked),
    videoHow: (how) => pageVideos.howName(how),
    clearData: () => ipcRenderer.invoke('browse:clearData'),
    onUpdate: listen('browse:update'),
    onDownload: listen('browse:download'),
    // 埋め込みブラウザからのログインを拒否するサイトか
    loginBlock: (url) => loginBlocks.loginBlock(url),
    // アドレス欄の入力を移動先に変える。URL か検索語かはここで判断する
    resolveNavigation: (raw, template) => searchShared.resolveNavigation(raw, template),
    searchEngines: () => searchShared.ENGINES
  },

  /**
   * ログイン情報。
   *
   * パスワードそのものを受け取る口は無い。画面は「どのサイトの誰か」
   * までしか知らず、保存も取り出しも本体側で完結する。
   */
  passwords: {
    available: () => ipcRenderer.invoke('password:available'),
    list: () => ipcRenderer.invoke('password:list'),
    remove: (entry) => ipcRenderer.invoke('password:remove', entry),
    clear: () => ipcRenderer.invoke('password:clear'),
    savePending: () => ipcRenderer.invoke('password:savePending'),
    dismissPending: () => ipcRenderer.invoke('password:dismissPending'),
    onOffer: listen('password:offer')
  },
  app: {
    restart: () => ipcRenderer.invoke('app:restart'),
    watchClipboard: (enabled) => ipcRenderer.invoke('app:watchClipboard', enabled),
    onClipboardUrl: listen('clipboard:url'),
    openAtLogin: (enabled) => ipcRenderer.invoke('app:openAtLogin', enabled)
  },
  diagnostics: {
    // 観測した通信と判断の理由を書き出す
    export: () => ipcRenderer.invoke('diagnostics:export'),
    preview: () => ipcRenderer.invoke('diagnostics:preview'),
    reset: () => ipcRenderer.invoke('diagnostics:reset')
  },
  update: {
    check: (options) => ipcRenderer.invoke('update:check', options),
    apply: () => ipcRenderer.invoke('update:apply'),
    autoApply: () => ipcRenderer.invoke('update:autoApply'),
    // インストーラ版の更新の進み具合
    onState: listen('update:state'),
    restart: () => ipcRenderer.invoke('update:restart'),
    version: () => ipcRenderer.invoke('update:version'),
    openFolder: () => ipcRenderer.invoke('update:openFolder'),
    createShortcut: () => ipcRenderer.invoke('shell:createShortcut'),
    // 更新で変わった点
    notes: (options) => ipcRenderer.invoke('release:notes', options),
    markNotesSeen: () => ipcRenderer.invoke('release:markSeen'),
    versions: () => ipcRenderer.invoke('update:versions'),
    restore: (name) => ipcRenderer.invoke('update:restore', name),
    patches: () => ipcRenderer.invoke('update:patches'),
    applyPatch: (name) => ipcRenderer.invoke('update:applyPatch', name),
    choosePatchDir: () => ipcRenderer.invoke('update:choosePatchDir')
  },
  postprocess: {
    presets: () => ipcRenderer.invoke('postprocess:presets'),
    // 10 秒だけ処理して、元と処理後を書き出す
    sample: (info) => ipcRenderer.invoke('postprocess:sample', info),
    onSampleProgress: listen('postprocess:sampleProgress')
  },
  engine: {
    probe: (payload) => ipcRenderer.invoke('engine:probe', payload),
    cancelProbe: (id) => ipcRenderer.invoke('engine:cancelProbe', id)
  },
  jobs: {
    list: () => ipcRenderer.invoke('job:list'),
    add: (spec) => ipcRenderer.invoke('job:add', spec),
    cancel: (id) => ipcRenderer.invoke('job:cancel', id),
    retry: (id) => ipcRenderer.invoke('job:retry', id),
    remove: (id) => ipcRenderer.invoke('job:remove', id),
    findPrevious: (url) => ipcRenderer.invoke('job:findPrevious', url),
    clearFinished: () => ipcRenderer.invoke('job:clearFinished'),
    resumeInterrupted: () => ipcRenderer.invoke('job:resumeInterrupted'),
    onUpdate: listen('job:update'),
    onRemoved: listen('job:removed')
  },
  /**
   * 取り込んだ道具の窓口。頭文字が違うだけで中身は同じ形。
   * 画面側も 1 つの作りで両方を扱うので、ここも揃えておく。
   */
  gif: embedded('gif'),
  /* ===== 編集 ここから ===== */
  editor: embedded('editor'),
  /* ===== 編集 ここまで ===== */
  shell: {
    showItem: (filePath) => ipcRenderer.invoke('shell:showItem', filePath),
    openPath: (target) => ipcRenderer.invoke('shell:openPath', target),
    openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url)
  }
});
