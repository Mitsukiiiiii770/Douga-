'use strict';

/**
 * 動画の一部を GIF にする。
 *
 * GIF は色を 256 までしか持てない。何も指定せずに作ると ffmpeg は
 * 決め打ちの色表を使うため、実写はひどく濁る。そこで 2 回に分ける。
 *   1 回目: その場面に実際に出ている色から色表を作る（palettegen）
 *   2 回目: その色表で描く（paletteuse）
 * 1 回で済ませるより時間はかかるが、見た目の差が大きい。
 *
 * ここは引数の組み立てと見積もりだけを行う。実際に動かすのは main 側。
 */

/** 切り出せる長さの上限（秒）。長い GIF は誰も見ないし、桁違いに重くなる */
const MAX_SECONDS = 60;

/** 横幅の選択肢。縦は比率から決める */
const WIDTHS = [240, 320, 480, 640, 800];

/** 1 秒あたりの枚数 */
const RATES = [8, 10, 12, 15, 20, 24];

/**
 * 色表の作り方。
 *
 * 場面全体で 1 枚にすると、途中で色が変わる動画では後半が濁る。
 * 1 枚ずつ作ると追従するが、ちらつくことがある。選べるようにする。
 */
const PALETTES = [
  { id: 'single', name: '全体で 1 つ', about: '安定する。ふつうはこちら' },
  { id: 'perframe', name: '場面ごとに作り直す', about: '色が変わる動画向け。ちらつくことがある' }
];

function clamp(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

/**
 * 指定を、そのまま使える形に直す。
 *
 * 画面から来る値は空欄や打ち間違いが混じる。ffmpeg に渡す前に
 * ここで必ず通す。渡してから落ちると、原因が利用者に分からない。
 */
function normalizeOptions(raw, { duration = 0 } = {}) {
  const o = raw || {};
  const total = Math.max(Number(duration) || 0, 0);
  const start = clamp(o.start, 0, total > 0 ? Math.max(total - 0.1, 0) : 1e6, 0);
  const room = total > 0 ? Math.max(total - start, 0.1) : MAX_SECONDS;
  return {
    start,
    seconds: clamp(o.seconds, 0.1, Math.min(MAX_SECONDS, room), Math.min(3, room)),
    width: WIDTHS.includes(Number(o.width)) ? Number(o.width) : 480,
    fps: RATES.includes(Number(o.fps)) ? Number(o.fps) : 12,
    palette: PALETTES.some((p) => p.id === o.palette) ? o.palette : 'single',
    // 繰り返す回数。0 は無限
    loop: clamp(o.loop, 0, 100, 0),
    // 動きの速い場面で、枚数を減らしても滑らかに見せる
    dither: o.dither === false ? false : true
  };
}

/** 色表づくりと描画で共通の下ごしらえ */
function baseChain(options) {
  return `fps=${options.fps},scale=${options.width}:-1:flags=lanczos`;
}

/** 1 回目。色表を作るだけで、絵は出さない */
function paletteArgs(input, palettePath, options) {
  const o = normalizeOptions(options);
  const stats = o.palette === 'perframe' ? 'single' : 'full';
  return [
    '-y', '-hide_banner', '-nostats',
    // 切り出しは -i より前。後ろだと先頭から復号してから捨てるので遅い
    '-ss', String(o.start),
    '-t', String(o.seconds),
    '-i', input,
    '-vf', `${baseChain(o)},palettegen=stats_mode=${stats}`,
    '-progress', 'pipe:1',
    palettePath
  ];
}

/** 2 回目。1 回目で作った色表で描く */
function renderArgs(input, palettePath, output, options) {
  const o = normalizeOptions(options);
  const use = o.palette === 'perframe' ? 'new=1' : 'new=0';
  const dither = o.dither ? 'bayer:bayer_scale=5' : 'none';
  return [
    '-y', '-hide_banner', '-nostats',
    '-ss', String(o.start),
    '-t', String(o.seconds),
    '-i', input,
    '-i', palettePath,
    '-lavfi', `${baseChain(o)}[v];[v][1:v]paletteuse=dither=${dither}:${use}`,
    '-loop', String(o.loop),
    '-progress', 'pipe:1',
    output
  ];
}

/**
 * 出来上がりの目安（バイト）。
 *
 * GIF の大きさは中身次第で大きく変わるので、当たる数字は出せない。
 * ただ「10 秒 640px で作ったら数十 MB になった」を後から知るのでは遅い。
 * 桁が分かれば、作る前に幅や枚数を見直せる。
 */
function estimateBytes(options) {
  const o = normalizeOptions(options);
  const height = Math.round((o.width * 9) / 16);
  // 1 枚あたりの目安。256 色・圧縮後でおよそ 1 画素 0.2 バイト前後に落ち着く
  const perFrame = o.width * height * 0.2;
  return Math.round(perFrame * o.fps * o.seconds);
}

/** 人に見せる大きさの表記 */
function formatBytes(value) {
  const n = Math.max(Number(value) || 0, 0);
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

/**
 * 大きすぎるときの言い分。
 *
 * 黙って作らせて待たせるより、先に伝えて直してもらうほうが早い。
 * 止めはしない。目安が外れることもあるので、決めるのは利用者。
 */
function warnFor(options) {
  const o = normalizeOptions(options);
  const size = estimateBytes(o);
  if (size > 50 * 1024 * 1024) {
    return `およそ ${formatBytes(size)} になりそうです。幅か枚数を下げることをおすすめします。`;
  }
  if (o.seconds > 15) {
    return '15 秒を超える GIF は重くなりがちです。動画のまま渡せる相手なら、そのほうが軽く済みます。';
  }
  return '';
}

module.exports = {
  MAX_SECONDS,
  WIDTHS,
  RATES,
  PALETTES,
  normalizeOptions,
  baseChain,
  paletteArgs,
  renderArgs,
  estimateBytes,
  formatBytes,
  warnFor
};
