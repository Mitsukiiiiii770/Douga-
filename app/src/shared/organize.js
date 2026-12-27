'use strict';

/**
 * もう落としてあるファイルを、後から種類ごとに分ける。
 *
 * 分ける決まりは、これから落とすものと同じ（shared/kinds.js）。
 * ここが受け持つのは「どれをどこへ動かすか」の組み立てだけで、
 * 実際に動かすのは主処理（main/organize.js）。
 *
 * ファイルを動かすのは、やり直しの利きにくい操作にあたる。だから
 *
 *   - 先に一覧を出して、人に見せてから動かす
 *   - 元の並びは崩さない（下のフォルダは、そのまま種類の下へ移す）
 *   - 落としかけ・隠しファイルには触らない
 *   - 動かした記録を残し、元に戻せるようにする
 *
 * という形にしてある。
 */

const kinds = require('./kinds');

/** 落としかけ・作りかけのもの。触ると取り込みが壊れる */
const WORKING = ['.part', '.ytdl', '.tmp', '.crdownload', '.download', '.aria2'];

/** 動かさない理由 */
const REASONS = {
  ok: 'もう分かれている',
  below: '下のフォルダの中にある',
  working: '落としかけ',
  hidden: '隠しファイル'
};

/** いま使われている、種類ごとのフォルダ名の一覧 */
function folderNames(cfg) {
  const named = (cfg && cfg.kindFolders) || {};
  return kinds.KINDS.map((k) => kinds.folderOf(k.id, named));
}

function isWorking(name) {
  const lower = String(name || '').toLowerCase();
  return WORKING.some((tail) => lower.endsWith(tail));
}

/**
 * 1 件分の行き先を決める。動かさないときは to が null。
 *
 * @param {string} rel   保存先からの相対の道。区切りは '/'
 * @param {object} cfg   設定
 * @param {{deep?: boolean}} how
 */
function moveFor(rel, cfg, how = {}) {
  const parts = String(rel || '').split('/').filter(Boolean);
  if (!parts.length) return { from: rel, to: null, why: 'hidden' };
  const name = parts[parts.length - 1];
  const below = parts.slice(0, -1);

  if (name.startsWith('.')) return { from: rel, to: null, why: 'hidden' };
  if (isWorking(name)) return { from: rel, to: null, why: 'working' };

  const top = folderNames(cfg);
  // もう種類のフォルダの中に在るものは、そのまま
  if (below.length && top.includes(below[0])) return { from: rel, to: null, why: 'ok' };
  if (below.length && !how.deep) return { from: rel, to: null, why: 'below' };

  const kind = kinds.kindOf({ name });
  const folder = kinds.folderOf(kind, cfg && cfg.kindFolders);
  // 下のフォルダは崩さない。種類の下へ、その並びのまま移す
  return { from: rel, to: [folder, ...below, name].join('/'), kind };
}

/**
 * 全部ぶんの組み立て。
 *
 * 同じ行き先に 2 つ来ることがある（別のフォルダに同じ名前）。
 * 後から来たほうに番号を足す。黙って上書きすると、片方が消える。
 *
 * @param {string[]} files 保存先からの相対の道の一覧
 */
function planFor(files, cfg, how = {}) {
  const moves = [];
  const left = [];
  const taken = new Set();
  // もう在るものの場所も埋まっているとみなす
  for (const rel of files || []) taken.add(String(rel).toLowerCase());

  for (const rel of files || []) {
    const one = moveFor(rel, cfg, how);
    if (!one.to) {
      left.push({ path: rel, why: one.why, reason: REASONS[one.why] || '' });
      continue;
    }
    taken.delete(String(rel).toLowerCase());
    let to = one.to;
    if (taken.has(to.toLowerCase())) {
      const dot = to.lastIndexOf('.');
      const head = dot > to.lastIndexOf('/') ? to.slice(0, dot) : to;
      const tail = dot > to.lastIndexOf('/') ? to.slice(dot) : '';
      let n = 1;
      while (taken.has(`${head} (${n})${tail}`.toLowerCase())) n++;
      to = `${head} (${n})${tail}`;
    }
    taken.add(to.toLowerCase());
    moves.push({ from: rel, to, kind: one.kind });
  }

  const counts = {};
  for (const move of moves) counts[move.kind] = (counts[move.kind] || 0) + 1;
  return { moves, left, counts };
}

/** 一覧を人に見せる言葉にする */
function summaryFor(plan) {
  const moves = (plan && plan.moves) || [];
  if (!moves.length) return '動かすものはありません';
  const parts = kinds.KINDS.filter((k) => (plan.counts || {})[k.id]).map(
    (k) => `${k.name} ${plan.counts[k.id]}`
  );
  return `${moves.length} 件（${parts.join(' / ')}）`;
}

module.exports = { WORKING, REASONS, folderNames, moveFor, planFor, summaryFor };
