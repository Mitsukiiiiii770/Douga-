'use strict';

/**
 * 同じページを指す URL をひとつの鍵にまとめる。
 *
 * 人が「同じページ」と呼ぶものと、文字として同じ URL は一致しない。
 * 検索結果や広告から辿った先には計測用の付け足しが混ざり、文字としては
 * 全部別物になる。文字の一致だけで数えると、まとめて消す・前に落とした
 * と知らせるといった処理が、見た目には何もしていないように見える。
 */

/** 中身に関わらない付け足し。どこから来たかを記録するためのもの */
const TRACKING_PARAMS = [
  /^utm_/,
  /^ga_/,
  /^fb(clid|_action)/,
  /^gclid$/,
  /^gclsrc$/,
  /^dclid$/,
  /^msclkid$/,
  /^yclid$/,
  /^igshid$/,
  /^mc_(e|c)id$/,
  /^ref$/,
  /^ref_src$/,
  /^ref_url$/,
  /^referrer$/,
  /^source$/,
  /^spm$/,
  /^sca_esv$/,
  /^sxsrf$/,
  /^ei$/,
  /^iflsig$/,
  /^ved$/,
  /^uact$/,
  /^oq$/,
  /^gs_[a-z]+$/,
  /^si$/,
  /^pp$/,
  /^feature$/
];

function isTracking(name) {
  const key = String(name || '').toLowerCase();
  return TRACKING_PARAMS.some((re) => re.test(key));
}

/**
 * 比べるための鍵にする。
 *
 * 落とすのは、どこから来たかを示す付け足しと、ページ内の位置（#…）だけ。
 * 中身を決める値（動画の id など）は残す。落としすぎると、別の動画を
 * 同じものと見なして消してしまう。
 */
function urlKey(url) {
  const raw = String(url || '').trim();
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return raw.toLowerCase();
  }
  // ページ内の位置は同じページを指す
  parsed.hash = '';
  const keep = [];
  for (const [name, value] of parsed.searchParams) {
    if (!isTracking(name)) keep.push([name, value]);
  }
  // 並び順の違いで別物にしない
  keep.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  parsed.search = '';
  for (const [name, value] of keep) parsed.searchParams.append(name, value);
  // 末尾の / は意味を持たない。組み立て直すと / は %2F になるため、
  // その形でも落とす
  return parsed
    .toString()
    .replace(/(?:\/|%2f)+$/i, '')
    .toLowerCase();
}

/** 同じページを指しているか */
function samePage(a, b) {
  return urlKey(a) === urlKey(b);
}

module.exports = { TRACKING_PARAMS, isTracking, urlKey, samePage };
