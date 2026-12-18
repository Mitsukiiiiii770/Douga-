/**
 * 本物の preload と同じ形の、答えだけ作り物の窓口。
 *
 * contextBridge は Proxy を渡せないので、本物の preload の中身から
 * 名前を読み取って、ふつうの入れ物として組み立てる。
 */
const { contextBridge } = require('electron');
const fs = require('fs');

/** 確かめたい中身は、起動の引数で渡される */
const argOf = (head) => {
  const found = process.argv.find((a) => a.startsWith(head));
  return found ? JSON.parse(found.slice(head.length)) : null;
};
const SESSION = argOf('--probe-session=');
const SETTINGS = argOf('--probe-settings=') || {};

const path = require('path');
const source = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'preload', 'index.js'),
  'utf8',
);
const body = source.slice(source.indexOf('exposeInMainWorld'));

/** 既定の答え。名前から当たりを付ける */
const answers = {
  partition: 'persist:douga-browse',
  metaScript: '',
  lastSession: SESSION,
  state: { candidates: [], pageUrl: '', pageTitle: '', segments: 0, blocked: 0, headers: {} },
  status: { installed: null, running: null, url: null, port: 0, clients: [], running2: false },
  notes: { version: '0', mode: 'new', groups: [] },
  patches: { dir: '', items: [] },
  layout: [],
  types: [],
  data: {},
  available: false,
  list: [],
  bookmarks: [],
  history: [],
  choices: { widths: [240], rates: [12], palettes: [{ id: 'single', name: '一つ', about: '' }], maxSeconds: 15 },
  presets: [],
  searchEngines: [],
};

const api = {};
let current = null;
for (const line of body.split('\n')) {
  const head = line.match(/^ {2}(\w+):\s*\{/);
  if (head) {
    current = head[1];
    api[current] = {};
    continue;
  }
  const short = line.match(/^ {2}(\w+):\s*embedded\('(\w+)'\)/);
  if (short) {
    api[short[1]] = {};
    for (const name of ['status', 'check', 'install', 'start', 'stop', 'open']) {
      api[short[1]][name] = async () => answers.status;
    }
    for (const name of ['onProgress', 'onStopped']) api[short[1]][name] = () => {};
    continue;
  }
  const member = line.match(/^ {4}(\w+):/);
  if (member && current) {
    const name = member[1];
    if (name.startsWith('on')) api[current][name] = () => {};
    else if (name in answers) api[current][name] = async () => answers[name];
    else api[current][name] = async () => null;
  }
  if (line.startsWith('  },')) current = null;
}

/*
 * その場で答えを返す窓口は、本物の中身をそのまま使う。
 * 作り物の答え（null）を返すと、画面は「読み込まない」側に倒れ、
 * 検査が本物の振る舞いを見なくなる。実際それで通っていた。
 */
const shared = (name) => require(path.join(__dirname, '..', '..', 'src', 'shared', name));
const newTabShared = shared('new-tab');
const backgroundTabs = shared('background-tabs');
const searchShared = shared('search');
const shortcutsShared = shared('shortcuts');
const loginBlocks = shared('login-blocks');
const widgetsShared = shared('widgets');

api.browse.newTab = (p) => newTabShared.normalize(p);
api.browse.focusNewTab = (d, setting) => newTabShared.shouldFocus(d, setting);
api.browse.tabModes = () => backgroundTabs.MODES;
api.browse.tabMode = (settings) => backgroundTabs.modeFrom(settings);
api.browse.tabPlan = (mode, focus) => backgroundTabs.planFor(mode, focus);
api.browse.resolveNavigation = (raw, template) => searchShared.resolveNavigation(raw, template);
api.browse.searchEngines = () => searchShared.ENGINES;
api.browse.shortcutFor = (event) => shortcutsShared.fromDom(event);
api.browse.loginBlock = (url) => loginBlocks.loginBlock(url);
api.home.normalize = (x) => widgetsShared.normalizeLayout(x);
api.home.available = (x) => widgetsShared.available(x);
api.home.infoFor = (x) => widgetsShared.infoFor(x);

// この 3 つだけは、確かめたい中身に合わせる
api.settings.get = async () => SETTINGS;
api.settings.set = async () => SETTINGS;
api.settings.folderPatterns = () => [];
api.browse.lastSession = async () => SESSION;
api.jobs.list = async () => [];
api.gifClip.formatBytes = () => '';
api.gifClip.estimate = () => 0;
api.gifClip.warnFor = () => '';
api.gifClip.normalize = (o) => o || {};

contextBridge.exposeInMainWorld('douga', api);
