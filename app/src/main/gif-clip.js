'use strict';

/**
 * 動画の一部を GIF にする。
 *
 * 走らせ方は後処理と同じものを使い回す。進捗の読み方も中止の効かせ方も、
 * 2 か所に書くとずれる。ここが持つのは「2 回に分けて呼ぶ」部分だけ。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const postprocess = require('./postprocess');
const settings = require('./settings');
const gifClipShared = require('../shared/gif-clip');
const kinds = require('../shared/kinds');

/** 札や一覧に出す、最近作った分の上限 */
const MAX_RECENT = 12;

/**
 * 保存先を決める。
 *
 * 種類ごとに分ける設定なら GIF のフォルダへ。分けない設定なら、
 * 元の動画と同じ場所に置く（どちらでもないと、後から対応が分からない）。
 * 同じ名前があれば番号を足す。黙って上書きすると、前に作った分が消える。
 */
function gifDir(input) {
  let cfg = {};
  try {
    cfg = settings.get();
  } catch {
    /* 設定が読めなければ、元の動画の隣に置く */
  }
  if (cfg.sortByKind === false || !cfg.downloadDir) return path.dirname(input);
  const dir = kinds.resolveOutDir(cfg.downloadDir, cfg, { kind: 'gif' });
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    return path.dirname(input);
  }
  return dir;
}

function outputPathFor(input, options) {
  const dir = gifDir(input);
  const base = path.basename(input, path.extname(input));
  const at = Math.round(Number(options.start) || 0);
  let candidate = path.join(dir, `${base} (${at}s).gif`);
  let n = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (${at}s-${n}).gif`);
    n++;
    if (n > 999) break;
  }
  return candidate;
}

/**
 * 作る。
 *
 * 1 回目で色表を作り、2 回目でそれを使って描く。進捗は通しで 0〜100 に
 * ならす。片方ずつ 0 に戻ると、止まったように見える。
 */
async function make(input, rawOptions, { duration, onProgress, signal } = {}) {
  if (!input || !fs.existsSync(input)) {
    throw new Error('元の動画が見つかりません。');
  }
  const options = gifClipShared.normalizeOptions(rawOptions, { duration });
  const output = outputPathFor(input, options);
  const palette = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'douga-gif-')),
    'palette.png'
  );

  const report = (phase) => (p) => {
    if (!onProgress || typeof p.percent !== 'number') return;
    // 色表づくりは全体の 3 割ほど。実感に近い配分にしておく
    const base = phase === 'palette' ? 0 : 30;
    const span = phase === 'palette' ? 30 : 70;
    onProgress({ percent: Math.min(100, base + (p.percent / 100) * span), phase });
  };

  try {
    await postprocess.runFfmpeg(gifClipShared.paletteArgs(input, palette, options), {
      duration: options.seconds,
      onProgress: report('palette'),
      signal
    });
    await postprocess.runFfmpeg(gifClipShared.renderArgs(input, palette, output, options), {
      duration: options.seconds,
      onProgress: report('render'),
      signal
    });
  } finally {
    // 色表は中間物。残しても使い道がない
    fs.rmSync(path.dirname(palette), { recursive: true, force: true });
  }

  const size = fs.existsSync(output) ? fs.statSync(output).size : 0;
  remember({ filePath: output, source: input, size, at: Date.now(), options });
  return { filePath: output, size };
}

/* ---------------- 最近作った分 ---------------- */

function recent() {
  const list = settings.get().recentGifClips;
  return (Array.isArray(list) ? list : []).filter((item) => item && item.filePath);
}

function remember(entry) {
  const list = [entry, ...recent().filter((item) => item.filePath !== entry.filePath)];
  settings.set({ recentGifClips: list.slice(0, MAX_RECENT) });
  return entry;
}

/** 一覧から外す。ファイルそのものは消さない */
function forget(filePath) {
  const list = recent();
  const next = list.filter((item) => item.filePath !== filePath);
  if (next.length === list.length) return false;
  settings.set({ recentGifClips: next });
  return true;
}

/** 消されたファイルを一覧から落とす。開けないものを並べても仕方がない */
function pruneMissing() {
  const list = recent();
  const alive = list.filter((item) => {
    try {
      return fs.existsSync(item.filePath);
    } catch {
      return false;
    }
  });
  if (alive.length !== list.length) settings.set({ recentGifClips: alive });
  return alive;
}

module.exports = { MAX_RECENT, outputPathFor, make, recent, remember, forget, pruneMissing };
