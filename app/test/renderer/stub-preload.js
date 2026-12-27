'use strict';

/**
 * 本物の preload をそのまま読み込み、主処理への問い合わせだけ作り物にする。
 *
 * 以前は窓口の名前を読み取って自前で組み立てていたが、その場で答えを返す
 * 種類（判断や組み立て）まで作り物になり、画面が本物とは違う方へ倒れた。
 * 既定を変えたのに検査が通る、という形で 2 度やられた。
 *
 * 本物を読み込めば、作り物になるのは「主処理に聞く」部分だけで済む。
 */

const path = require('path');
const Module = require('module');

const argOf = (head) => {
  const found = process.argv.find((a) => a.startsWith(head));
  return found ? JSON.parse(found.slice(head.length)) : null;
};

const SESSION = argOf('--probe-session=');
const SETTINGS = argOf('--probe-settings=') || {};
const BOOKMARKS = argOf('--probe-bookmarks=') || [];

/** settings:set で主処理に渡ってきたもの。覚えたかどうかを見るため */
const SAVED = {};

/** 主処理に向けて呼んだ窓口の控え。呼んだかどうかを見るため */
const CALLS = [];

/** 後から分けたかどうか。「元に戻す」の出し入れを見るため */
const ORGANIZED = { done: false };

/** 聞かれた窓口ごとの答え。知らないものは null */
function answerFor(channel, args) {
  const name = String(channel || '');
  // 名前の付け替えは、その場で覚える。画面は読み直すので、
  // 作り物の側でも本当に書き換わらないと、見ているものが古いまま
  if (name === 'browse:bookmarkRename') {
    const info = (args && args[0]) || {};
    const item = BOOKMARKS.find((one) => one.url === info.url);
    if (!item) return false;
    item.title = String(info.title || '').trim() || info.url;
    return true;
  }
  // もう落としてあるファイルを後から分ける。主処理の代わりに、決まった答えを返す
  if (name === 'organize:plan') {
    return {
      base: '/dl',
      moves: [
        { from: 'a.mp4', to: '動画/a.mp4', kind: 'video' },
        { from: 'b.pdf', to: '資料/b.pdf', kind: 'doc' }
      ],
      left: [{ path: '.x', why: 'hidden', reason: '隠しファイル' }],
      counts: { video: 1, doc: 1 }
    };
  }
  if (name === 'organize:run') {
    ORGANIZED.done = true;
    return { base: '/dl', moved: 2, moves: [], left: [], counts: {}, failed: [] };
  }
  if (name === 'organize:undo') {
    ORGANIZED.done = false;
    return { undone: 2, failed: [] };
  }
  if (name === 'organize:canUndo') return ORGANIZED.done;
  if (name === 'settings:get' || name === 'settings:set') return SETTINGS;
  if (name === 'browse:lastSession') return SESSION;
  if (name === 'browse:partition') return 'persist:douga-browse';
  if (name === 'browse:metaScript') return '';
  if (name === 'browse:state') {
    return { candidates: [], pageUrl: '', pageTitle: '', segments: 0, blocked: 0, headers: {} };
  }
  if (name.endsWith(':status')) return { installed: null, running: null, url: null, clients: [] };
  if (name === 'release:notes') return { version: '0', mode: 'new', groups: [] };
  if (name === 'update:patches') return { dir: '', items: [] };
  if (name === 'home:layout' || name === 'home:types' || name === 'job:list') return [];
  if (name === 'home:data') return {};
  if (name === 'browse:bookmarks') return BOOKMARKS;
  if (name === 'browse:history') return [];
  if (name === 'password:list') return [];
  if (name === 'password:available') return false;
  if (name === 'gifclip:choices') {
    return { widths: [240], rates: [12], palettes: [{ id: 'single', name: '一つ', about: '' }], maxSeconds: 15 };
  }
  if (name === 'postprocess:presets' || name === 'binaries:status') return [];
  return null;
}

const real = Module._load;
let exposed = null;

const fake = {
  contextBridge: {
    exposeInMainWorld: (_name, value) => {
      exposed = value;
    }
  },
  ipcRenderer: {
    invoke: async (channel, ...args) => {
      if (String(channel) === 'settings:set' && args[0]) Object.assign(SAVED, args[0]);
      CALLS.push({ channel: String(channel), arg: args[0] === undefined ? null : args[0] });
      return answerFor(channel, args);
    },
    on: () => {},
    send: () => {},
    removeListener: () => {}
  }
};

Module._load = function (request, ...rest) {
  if (request === 'electron') return fake;
  return real.call(this, request, ...rest);
};
try {
  require(path.join(__dirname, '..', '..', 'src', 'preload', 'index.js'));
} finally {
  Module._load = real;
}

const { contextBridge } = require('electron');
contextBridge.exposeInMainWorld('douga', exposed);
// 検査用。覚えようとしたものを、そのまま見られるようにしておく
contextBridge.exposeInMainWorld('dougaProbe', {
  saved: () => JSON.parse(JSON.stringify(SAVED)),
  calls: (channel) =>
    JSON.parse(JSON.stringify(CALLS.filter((one) => !channel || one.channel === channel)))
});
