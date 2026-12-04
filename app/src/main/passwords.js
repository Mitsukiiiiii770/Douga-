'use strict';

/**
 * ログイン情報の保管庫。
 *
 * パスワードを平文で置くことはしない。Electron の safeStorage を通すと、
 * Windows では DPAPI、mac では Keychain が使われ、鍵は OS のログイン
 * アカウントに結び付く。ファイルだけ抜き取られても、別のアカウントや
 * 別の PC では開けない。
 *
 * 暗号が使えない環境では保存しない。平文で置いて「保存できました」と
 * 言うほうが、保存できないと伝えるより害が大きい。
 */

const fs = require('fs');
const path = require('path');
const electron = require('electron');
const credentials = require('../shared/credentials');

const FILE_VERSION = 1;

let storePath = null;
let cache = null;
let crypto = null;

/** 既定では Electron の safeStorage。テストでは差し替える */
function cryptoBox() {
  if (crypto) return crypto;
  const safe = electron.safeStorage;
  if (!safe) return null;
  return {
    available: () => safe.isEncryptionAvailable(),
    encrypt: (text) => safe.encryptString(text),
    decrypt: (buf) => safe.decryptString(buf)
  };
}

/** テスト用 */
function useCrypto(box) {
  crypto = box;
  cache = null;
}

function file() {
  if (!storePath) storePath = path.join(electron.app.getPath('userData'), 'passwords.json');
  return storePath;
}

/** テスト用 */
function useFile(target) {
  storePath = target;
  cache = null;
  return storePath;
}

/** 暗号が使えるか。使えなければ保存の導線ごと出さない */
function available() {
  const box = cryptoBox();
  if (!box) return false;
  try {
    return box.available() === true;
  } catch {
    return false;
  }
}

function load() {
  if (cache) return cache;
  cache = [];
  const box = cryptoBox();
  if (!box) return cache;
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    return cache;
  }
  if (!parsed || !parsed.blob) return cache;
  try {
    const plain = box.decrypt(Buffer.from(String(parsed.blob), 'base64'));
    const list = JSON.parse(plain);
    if (Array.isArray(list)) cache = list.filter((e) => e && e.origin && typeof e.password === 'string');
  } catch {
    // 別アカウントや別 PC に持ち込まれた場合はここに来る。
    // 読めないものを消しはしない。鍵の無い状態で潰すと元の PC でも失われる
    cache = [];
  }
  return cache;
}

function save() {
  const box = cryptoBox();
  if (!box || !available()) return false;
  const blob = box.encrypt(JSON.stringify(cache || [])).toString('base64');
  const target = file();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  // 書き換え中に落ちても、前のファイルは壊さない
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: FILE_VERSION, blob }), 'utf8');
  fs.renameSync(tmp, target);
  return true;
}

/** このページに入れてよいもの。パスワードはここでしか渡さない */
function forPage(url) {
  return credentials.matchFor(load(), url);
}

/** 画面に出す一覧。パスワードそのものは含めない */
function list() {
  return load()
    .map((e) => ({
      origin: e.origin,
      username: e.username,
      label: credentials.labelFor(e),
      savedAt: e.savedAt || 0
    }))
    .sort((a, b) => a.origin.localeCompare(b.origin) || a.username.localeCompare(b.username));
}

/** 保存をすすめるべきか */
function offerFor(candidate) {
  if (!available()) return 'none';
  return credentials.shouldOffer(load(), candidate);
}

function put({ origin, username, password, secure }) {
  if (!available()) return false;
  if (!origin || typeof password !== 'string' || !password) return false;
  const now = Date.now();
  cache = credentials.mergeEntry(load(), {
    origin,
    username: String(username || ''),
    password,
    secure: secure !== false,
    savedAt: now,
    usedAt: now
  });
  return save();
}

function remove({ origin, username }) {
  const before = load().length;
  cache = load().filter((e) => !(e.origin === origin && e.username === String(username || '')));
  if (cache.length === before) return false;
  return save();
}

function clear() {
  cache = [];
  return save();
}

/** 使った時刻を更新する。よく使うものを先に出すため */
function touch({ origin, username }) {
  const hit = load().find((e) => e.origin === origin && e.username === String(username || ''));
  if (!hit) return false;
  hit.usedAt = Date.now();
  return save();
}

module.exports = { available, forPage, list, offerFor, put, remove, clear, touch, useFile, useCrypto };
