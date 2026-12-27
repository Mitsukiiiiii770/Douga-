'use strict';

/**
 * もう落としてあるファイルを、後から種類ごとに分ける。
 *
 * 人のファイルを動かす操作なので、次のことを守る。
 *
 *   - 先に一覧（plan）を出す。動かすのは、人がもう一度押してから
 *   - いま取り込んでいる最中のものには触らない
 *   - 同じ名前が在れば番号を足す。黙って上書きしない
 *   - 動かした記録を残す。丸ごと元へ戻せる
 *   - 別の装置へまたぐときは、写してから消す（rename が通らない）
 */

const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const settings = require('./settings');
const organize = require('../shared/organize');

/** 一度に見るファイルの数の上限。桁違いの数で固まらせない */
const MAX_FILES = 20000;

/** 下のフォルダを見る深さの上限 */
const MAX_DEPTH = 6;

let logPath = null;

/** 動かした記録の置き場。元へ戻すために残す */
function file() {
  if (!logPath) logPath = path.join(app.getPath('userData'), 'organize-log.json');
  return logPath;
}

/** 検査から置き場を差し替えるため */
function useFile(target) {
  logPath = target;
}

/** 保存先の下にあるファイルを集める。相対の道（区切りは '/'）で返す */
function filesUnder(baseDir, { deep = false } = {}) {
  const found = [];
  const walk = (dir, rel, depth) => {
    if (found.length >= MAX_FILES) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return; // 読めないフォルダは飛ばす。全体を止めない
    }
    for (const entry of entries) {
      if (found.length >= MAX_FILES) return;
      const here = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (deep && depth < MAX_DEPTH) walk(path.join(dir, entry.name), here, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue; // 近道（symlink）は追わない
      found.push(here);
    }
  };
  walk(baseDir, '', 0);
  return found;
}

/**
 * 何をどこへ動かすかを組み立てる。まだ動かさない。
 *
 * @param {{deep?: boolean, busy?: string[]}} how busy は触ってはいけない実際の道
 */
function plan(how = {}) {
  const cfg = settings.get();
  const base = cfg.downloadDir;
  if (!base || !fs.existsSync(base)) {
    return { base: base || '', moves: [], left: [], counts: {}, error: '保存先が見当たりません' };
  }
  const busy = new Set((how.busy || []).map((one) => path.resolve(one)));
  const files = filesUnder(base, { deep: !!how.deep }).filter(
    (rel) => !busy.has(path.resolve(base, ...rel.split('/')))
  );
  const made = organize.planFor(files, cfg, { deep: !!how.deep });
  return { base, ...made };
}

/** 1 つ動かす。別の装置へまたぐときは、写してから消す */
function moveOne(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.renameSync(from, to);
  } catch (err) {
    if (err && err.code !== 'EXDEV') throw err;
    fs.copyFileSync(from, to);
    fs.unlinkSync(from);
  }
}

/** 空になったフォルダを片付ける。保存先そのものは消さない */
function dropEmpty(base, rel) {
  let here = path.dirname(path.resolve(base, ...rel.split('/')));
  const root = path.resolve(base);
  while (here !== root && here.startsWith(root)) {
    try {
      if (fs.readdirSync(here).length) return;
      fs.rmdirSync(here);
    } catch {
      return;
    }
    here = path.dirname(here);
  }
}

function writeLog(record) {
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(record, null, 2), { mode: 0o600 });
  } catch {
    /* 記録が残せなくても、分けること自体は済んでいる */
  }
}

function readLog() {
  try {
    const got = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return got && Array.isArray(got.moves) ? got : null;
  } catch {
    return null;
  }
}

/**
 * 本当に動かす。
 *
 * 途中で失敗しても、そこまでの分は記録する。記録が無いと戻せない。
 */
function run(how = {}) {
  const made = plan(how);
  if (made.error) return { ...made, moved: 0, failed: [] };
  const base = made.base;
  const done = [];
  const failed = [];
  for (const move of made.moves) {
    const from = path.resolve(base, ...move.from.split('/'));
    const to = path.resolve(base, ...move.to.split('/'));
    // 組み立てた後に消えていることがある
    if (!fs.existsSync(from)) {
      failed.push({ path: move.from, error: '見当たりません' });
      continue;
    }
    // 行き先が埋まっていたら触らない。黙って上書きするより、残すほうがよい
    if (fs.existsSync(to)) {
      failed.push({ path: move.from, error: '同じ名前が先に在ります' });
      continue;
    }
    try {
      moveOne(from, to);
      done.push(move);
      dropEmpty(base, move.from);
    } catch (err) {
      failed.push({ path: move.from, error: (err && err.message) || '動かせません' });
    }
  }
  if (done.length) writeLog({ at: Date.now(), base, moves: done });
  return { base, moved: done.length, moves: done, left: made.left, counts: made.counts, failed };
}

/** 最後に分けた分を、元の場所へ戻す */
function undo() {
  const log = readLog();
  if (!log || !log.moves.length) return { undone: 0, failed: [], error: '戻せる記録がありません' };
  const base = log.base;
  const failed = [];
  let undone = 0;
  // 後から動かしたものから戻す。番号を足した分が先に空く
  for (const move of [...log.moves].reverse()) {
    const from = path.resolve(base, ...move.to.split('/'));
    const to = path.resolve(base, ...move.from.split('/'));
    if (!fs.existsSync(from)) {
      failed.push({ path: move.to, error: '見当たりません' });
      continue;
    }
    if (fs.existsSync(to)) {
      failed.push({ path: move.to, error: '元の場所が埋まっています' });
      continue;
    }
    try {
      moveOne(from, to);
      undone += 1;
      dropEmpty(base, move.to);
    } catch (err) {
      failed.push({ path: move.to, error: (err && err.message) || '戻せません' });
    }
  }
  writeLog({ at: Date.now(), base, moves: [] });
  return { undone, failed };
}

/** 戻せる分が残っているか */
function canUndo() {
  const log = readLog();
  return !!(log && log.moves.length);
}

module.exports = { MAX_FILES, MAX_DEPTH, filesUnder, plan, run, undo, canUndo, useFile };
