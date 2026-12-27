'use strict';

/**
 * 落としたものを、種類ごとに分ける。
 *
 * 動画・音声・画像・GIF・資料…が 1 つのフォルダに混ざると、後から
 * 探すのが大変になる。落とす時点で分けておけば、手で並べ替えずに済む。
 *
 * サイトごとの表は持たない（この方針は全体で同じ）。見るのは、相手が
 * 名乗った種類（Content-Type）と、ファイル名の拡張子だけ。どちらにも
 * 当たらなければ「その他」に入れる。見付からなければ何もしないだけ。
 *
 * フォルダ名は設定で変えられる。既定は日本語だが、英語の名前が好きな人も
 * 居るし、既に使っているフォルダへ合わせたい人も居る。
 */

const path = require('path');
const foldering = require('./foldering');

/**
 * 種類の一覧。
 *
 * 並び順は、設定の画面に出す順でもある。
 * ext は「よく見る拡張子」であって、全部を並べる表ではない。
 * 当たらなければ「その他」へ入るだけなので、網羅する必要はない。
 */
const KINDS = [
  {
    id: 'video',
    name: '動画',
    folder: '動画',
    mime: ['video/'],
    ext: ['mp4', 'mkv', 'webm', 'mov', 'avi', 'ts', 'm4v', 'flv', 'wmv', 'mpg', 'mpeg']
  },
  {
    id: 'audio',
    name: '音声',
    folder: '音声',
    mime: ['audio/'],
    ext: ['mp3', 'm4a', 'aac', 'wav', 'flac', 'opus', 'ogg', 'wma']
  },
  {
    // GIF も画像だが、作る目的も使い道も違うので分けて置く
    id: 'gif',
    name: 'GIF',
    folder: 'GIF',
    mime: ['image/gif'],
    ext: ['gif']
  },
  {
    id: 'image',
    name: '画像',
    folder: '画像',
    mime: ['image/'],
    ext: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'avif', 'heic', 'svg', 'ico', 'tif', 'tiff']
  },
  {
    id: 'doc',
    name: '資料',
    folder: '資料',
    mime: [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument',
      'application/vnd.ms-excel',
      'application/vnd.ms-powerpoint',
      'application/epub+zip',
      'text/'
    ],
    ext: [
      'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
      'txt', 'md', 'csv', 'rtf', 'epub', 'odt', 'ods', 'odp'
    ]
  },
  {
    id: 'archive',
    name: '書庫',
    folder: '書庫',
    mime: ['application/zip', 'application/x-7z', 'application/x-rar', 'application/gzip'],
    ext: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'lzh']
  },
  {
    // どれにも当たらなかったもの。入れ場所が無いと、元の場所に散らばる
    id: 'other',
    name: 'その他',
    folder: 'その他',
    mime: [],
    ext: []
  }
];

const OTHER = 'other';

/** 名前や URL の末尾から拡張子を取る。取れなければ空 */
function extOf(nameOrUrl) {
  let text = String(nameOrUrl || '');
  if (!text) return '';
  // URL なら、? や # より後ろは名前ではない
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = new URL(text).pathname;
  } catch {
    /* URL として読めなければ、そのまま名前として見る */
  }
  const tail = text.split(/[\\/]/).pop() || '';
  const dot = tail.lastIndexOf('.');
  if (dot <= 0) return '';
  const ext = tail.slice(dot + 1).toLowerCase();
  // 拡張子でないもの（長い文字列や記号）は拾わない
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext : '';
}

/**
 * 種類を見分ける。
 *
 * 相手が名乗った種類（Content-Type）を先に見る。拡張子は付いていない
 * ことも、嘘のことも在る。どちらも当たらなければ「その他」。
 *
 * @param {{mime?: string, name?: string, url?: string}} about
 */
function kindOf(about = {}) {
  const mime = String((about && about.mime) || '').toLowerCase().split(';')[0].trim();
  if (mime && mime !== 'application/octet-stream') {
    // 細かいほうから見る。image/gif は image/ より先に当てる
    const byMime = KINDS.find((k) => k.mime.some((m) => mime === m || mime.startsWith(m)));
    if (byMime) return byMime.id;
  }
  const ext = extOf((about && about.name) || '') || extOf((about && about.url) || '');
  if (ext) {
    const byExt = KINDS.find((k) => k.ext.includes(ext));
    if (byExt) return byExt.id;
  }
  return OTHER;
}

/** 種類 1 つ分の決め事。知らない名前なら「その他」 */
function kindFor(id) {
  return KINDS.find((k) => k.id === id) || KINDS.find((k) => k.id === OTHER);
}

/**
 * その種類を入れるフォルダの名前。
 *
 * 設定で付け替えられる。空にされたら既定に戻す（空のままだと、
 * 分ける設定なのに分かれない、という分かりにくい形になる）。
 */
function folderOf(id, named) {
  const kind = kindFor(id);
  const asked = named && typeof named === 'object' ? named[kind.id] : undefined;
  const cleaned = foldering.safeSegment(asked == null ? '' : asked);
  return cleaned || kind.folder;
}

/**
 * 設定に従って、保存先の下に作る相対パスを返す。
 *
 * 種類で分けたうえで、今までどおりサイト・日付でも分ける。
 * 種類を上に置くのは、探すときに最初に思い出すのが「何を落としたか」
 * だから（「いつ落としたか」は思い出しにくい）。
 *
 * @param {object} cfg   設定（sortByKind, kindFolders, folderPattern）
 * @param {{kind?: string, pageUrl?: string, at?: Date}} input
 */
function subfolderFor(cfg, input = {}) {
  const settings = cfg || {};
  const below = foldering.subfolderFor({
    pattern: settings.folderPattern,
    pageUrl: input.pageUrl,
    at: input.at
  });
  if (settings.sortByKind === false) return below;
  const top = folderOf(input.kind, settings.kindFolders);
  return below ? `${top}/${below}` : top;
}

/** 保存先そのもの */
function resolveOutDir(baseDir, cfg, input = {}) {
  const sub = subfolderFor(cfg, input);
  return sub ? path.join(baseDir, ...sub.split('/')) : baseDir;
}

module.exports = { KINDS, OTHER, extOf, kindOf, kindFor, folderOf, subfolderFor, resolveOutDir };
