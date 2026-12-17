'use strict';

/**
 * ダウンロードタブの札に出す中身を集める。
 *
 * 集めるだけで、何を出すかは決めない。どの札を置くかは利用者が選ぶので、
 * ここは「頼まれた種類の分だけ」用意する。見えていない札のために
 * ディスクを読んだり履歴を数えたりしても、起動が遅くなるだけ。
 */

const fs = require('fs');
const path = require('path');
const browseStore = require('./browse-store');
const settings = require('./settings');
/* ===== GIF切り出し ここから ===== */
const gifClip = require('./gif-clip');
/* ===== GIF切り出し ここまで ===== */
const { urlKey } = require('../shared/url-key');

/** 1 枚の札に出す件数。多く出しても読まれない */
const PER_CARD = 8;

function recent(jobs) {
  return jobs
    .filter((job) => job.status === 'completed')
    .slice(0, PER_CARD)
    .map((job) => ({
      id: job.id,
      title: job.title,
      url: job.url,
      filePath: job.filePath || '',
      thumbnail: job.thumbnail || '',
      duration: job.duration || 0,
      at: job.finishedAt || job.addedAt || 0
    }));
}

function running(jobs) {
  const active = ['queued', 'downloading', 'processing', 'enhancing', 'interrupted'];
  return jobs
    .filter((job) => active.includes(job.status))
    .slice(0, PER_CARD)
    .map((job) => ({
      id: job.id,
      title: job.title,
      status: job.status,
      percent: Number(job.progress) || 0,
      speed: job.speed || ''
    }));
}

/**
 * よく見るサイトを数える。
 *
 * 数えるのはサイト単位。ページ単位だと、同じサイトの別ページで票が
 * 割れて、いちばん使っている場所が上に来ない。
 */
function sites() {
  const counts = new Map();
  for (const item of browseStore.history({ limit: 2000 })) {
    let host;
    try {
      host = new URL(item.url).hostname.replace(/^www\./, '');
    } catch {
      continue;
    }
    if (!host) continue;
    const hit = counts.get(host) || { host, count: 0, url: item.url, title: item.title || host };
    hit.count++;
    counts.set(host, hit);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, PER_CARD);
}

/** 見付けたが落としていないもの。取り込み済みは外す */
function unfetched(jobs) {
  const taken = new Set(jobs.map((job) => urlKey(job.url)));
  return browseStore
    .seenVideos()
    .filter((item) => !taken.has(urlKey(item.url)))
    .slice(0, PER_CARD);
}

function bookmarks() {
  return browseStore.bookmarks().slice(0, PER_CARD);
}

/**
 * 保存先と、そのドライブの空き。
 *
 * 落とし始めてから容量切れに気付くと、途中のファイルだけが残る。
 * 先に見えていれば防げる。
 */
function disk() {
  const dir = settings.get().downloadDir || '';
  const info = { dir, free: 0, total: 0, ok: false };
  if (!dir) return info;
  try {
    // 保存先がまだ無いこともあるので、ある所まで遡って調べる
    let target = dir;
    while (target && !fs.existsSync(target)) {
      const up = path.dirname(target);
      if (up === target) break;
      target = up;
    }
    const stat = fs.statfsSync(target);
    info.free = stat.bsize * stat.bavail;
    info.total = stat.bsize * stat.blocks;
    info.ok = info.total > 0;
  } catch {
    /* 調べられなければ数字を出さないだけ */
  }
  return info;
}

/**
 * 頼まれた種類の分だけ集める。
 *
 * @param {string[]} types 置かれている札の種類
 * @param {object[]} jobs キューの一覧
 */
function collect(types, jobs) {
  const want = new Set(Array.isArray(types) ? types : []);
  const list = Array.isArray(jobs) ? jobs : [];
  const out = {};
  if (want.has('recent')) out.recent = recent(list);
  if (want.has('running')) out.running = running(list);
  if (want.has('sites')) out.sites = sites();
  if (want.has('unfetched')) out.unfetched = unfetched(list);
  if (want.has('bookmarks')) out.bookmarks = bookmarks();
  if (want.has('disk')) out.disk = disk();
  /* ===== GIF切り出し ここから ===== */
  if (want.has('gifclips')) out.gifs = gifClip.pruneMissing().slice(0, PER_CARD);
  /* ===== GIF切り出し ここまで ===== */
  return out;
}

module.exports = { PER_CARD, collect, recent, running, sites, unfetched, bookmarks, disk };
