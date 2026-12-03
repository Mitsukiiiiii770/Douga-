'use strict';

/**
 * 取得を許す配信元。
 *
 * このアプリは 2 つ、素性が重要なものを落とす:
 *   - yt-dlp / ffmpeg / aria2c … 落としてそのまま実行する
 *   - 自身のソース一式       … 入れ替えて次の起動で実行される
 *
 * どちらも「落としたものが動く」ので、取得元が入れ替わると
 * そのまま任意のコードが動くことになる。HTTPS は途中の改竄は防ぐが、
 * 「別のホストへ誘導された」場合は防げない。
 *
 * リダイレクトは GitHub の配布に必要（Releases は別ホストへ飛ばす）なので
 * 禁止はできない。代わりに、飛び先を GitHub の持ち物に限る。
 */

/** 末尾一致で許す配信元 */
const ALLOWED = [
  'github.com',
  'githubusercontent.com',
  // Releases の実体はここへ飛ぶ
  'objects.githubusercontent.com',
  'codeload.github.com',
  'api.github.com'
];

/** host が base そのものか、その下にあるか */
function underHost(host, base) {
  return host === base || host.endsWith('.' + base);
}

/**
 * この URL から取ってよいか。
 * https 以外も拒む（平文では途中で差し替えられる）。
 */
function isTrusted(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  return ALLOWED.some((base) => underHost(host, base));
}

/** 断るときの文言。どこへ飛ばされたかを隠さない */
function refusal(url) {
  let host = url;
  try {
    host = new URL(url).hostname;
  } catch {
    /* 壊れた URL はそのまま見せる */
  }
  return `取得元が想定外のため中止しました: ${host}`;
}

module.exports = { ALLOWED, isTrusted, refusal, underHost };
