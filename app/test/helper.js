'use strict';

/**
 * テスト用のヘルパー。
 *
 * main プロセスのモジュールは electron の app.getPath に依存しているため、
 * require フックで electron を差し替えてから読み込む。これにより
 * Electron を起動せずに Node だけでロジックを検証できる。
 */

const Module = require('module');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'douga-test-'));

const fakeElectron = {
  app: {
    getPath: (key) => {
      const dir = path.join(tmpRoot, key === 'downloads' ? 'downloads' : 'userData');
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    },
    getAppPath: () => path.join(__dirname, '..'),
    isPackaged: false
  }
};

/*
 * Windows では .py を直接起動できない（spawn UNKNOWN になる）。
 * 検査の作り物の yt-dlp は Python で書いてあるので、Windows のときだけ
 * python を噛ませて同じものを起動する。
 *
 * ここを置かないと、Windows の組み立てで「落とす」まわりの検査が
 * まるごと動かず、通ったように見えて何も確かめていないことになる。
 * 置き換えるのは検査のときだけで、アプリ側は何も変えない。
 */
function pythonBin() {
  const { spawnSync } = require('child_process');
  for (const bin of process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python']) {
    const got = spawnSync(bin, ['-V'], { encoding: 'utf8' });
    if (!got.error) return bin;
  }
  return null;
}

if (process.platform === 'win32' || process.env.DOUGA_TEST_PY_SHIM) {
  const cp = require('child_process');
  const real = cp.spawn;
  const python = pythonBin();
  cp.spawn = function spawn(bin, args, options) {
    if (python && typeof bin === 'string' && bin.endsWith('.py')) {
      // Windows の Python は、何も言わないと cp1252 で書き出そうとして
      // 日本語のファイル名で落ちる。UTF-8 で書かせる
      const opts = { ...(options || {}) };
      opts.env = { ...(opts.env || process.env), PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' };
      return real(python, [bin, ...(Array.isArray(args) ? args : [])], opts);
    }
    return real(bin, args, options);
  };
}

const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return fakeElectron;
  return originalLoad.call(this, request, ...rest);
};

const fixture = (name) => path.join(__dirname, 'fixtures', name);

let failures = 0;
let total = 0;

function group(name) {
  console.log(`\n# ${name}`);
}

function check(name, condition, detail) {
  total++;
  console.log(`${condition ? '  ok  ' : ' FAIL '} ${name}`);
  if (!condition) {
    failures++;
    if (detail !== undefined) console.log('        →', JSON.stringify(detail));
  }
}

function done(suiteName) {
  if (failures === 0) {
    console.log(`\n${suiteName}: ${total} 件すべて成功`);
    process.exit(0);
  }
  console.log(`\n${suiteName}: ${failures} / ${total} 件 失敗`);
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = { fakeElectron, tmpRoot, fixture, group, check, done, sleep };
