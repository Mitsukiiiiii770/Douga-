'use strict';

/**
 * GIF づくりの組み立てを検証する。
 *
 * GIF は色を 256 までしか持てない。何も指定せずに作ると ffmpeg は
 * 決め打ちの色表を使い、実写はひどく濁る。2 回に分けて、その場面に
 * 実際に出ている色から色表を作るのが肝なので、そこが崩れていないか見る。
 */

const { group, check, done } = require('./helper');
const g = require('../src/shared/gif-clip');

const line = (args) => args.join(' ');

(() => {
  group('指定の読み取り');
  const def = g.normalizeOptions({});
  check('既定が入る', def.width === 480 && def.fps === 12 && def.palette === 'single');
  check('知らない幅は既定に戻す', g.normalizeOptions({ width: 1234 }).width === 480);
  check('知らない枚数は既定に戻す', g.normalizeOptions({ fps: 999 }).fps === 12);
  check('知らない色の作り方は既定に戻す', g.normalizeOptions({ palette: 'なにか' }).palette === 'single');
  check('数でない値でも落ちない', Number.isFinite(g.normalizeOptions({ start: 'あ' }).start));
  check('負の開始位置は 0 にする', g.normalizeOptions({ start: -5 }).start === 0);
  check(
    '長さに上限がある',
    g.normalizeOptions({ seconds: 9999 }).seconds === g.MAX_SECONDS,
    '長い GIF は誰も見ないし桁違いに重くなる'
  );
  check('長さは 0 にならない', g.normalizeOptions({ seconds: 0 }).seconds > 0);

  group('動画の長さに収める');
  const within = g.normalizeOptions({ start: 100, seconds: 30 }, { duration: 10 });
  check('長さを超える開始位置は手前に寄せる', within.start < 10, within.start);
  check('残りを超える長さにしない', within.start + within.seconds <= 10.01, within);
  check(
    '長さが分からなければ上限まで許す',
    g.normalizeOptions({ seconds: 30 }, { duration: 0 }).seconds === 30
  );
})();

(() => {
  group('1 回目（色表づくり）');
  const args = g.paletteArgs('in.mp4', 'p.png', { start: 5, seconds: 3, width: 320, fps: 10 });
  check('色表を作る', line(args).includes('palettegen'));
  check(
    '切り出しは -i より前',
    args.indexOf('-ss') < args.indexOf('-i'),
    '後ろに置くと先頭から復号してから捨てるので遅い'
  );
  check('開始位置と長さを渡す', line(args).includes('-ss 5') && line(args).includes('-t 3'));
  check('縮めてから色を数える', line(args).includes('scale=320:-1'));
  check('枚数を先に間引く', line(args).includes('fps=10'));
  check('進捗を出させる', line(args).includes('-progress pipe:1'));
  check(
    '全体で 1 つなら full',
    line(g.paletteArgs('i', 'p', { palette: 'single' })).includes('stats_mode=full')
  );
  check(
    '場面ごとなら single',
    line(g.paletteArgs('i', 'p', { palette: 'perframe' })).includes('stats_mode=single'),
    'ffmpeg 側の名前は紛らわしいが、single が「1 枚ずつ」の意味'
  );

  group('2 回目（描く）');
  const render = g.renderArgs('in.mp4', 'p.png', 'out.gif', { start: 5, seconds: 3 });
  check('色表を 2 つめの入力にする', render.filter((a) => a === '-i').length === 2);
  check('その色表で描く', line(render).includes('paletteuse'));
  check('同じ下ごしらえを使う', line(render).includes('fps=12,scale=480:-1:flags=lanczos'));
  check('繰り返しを指定する', line(render).includes('-loop 0'));
  check('回数を指定できる', line(g.renderArgs('i', 'p', 'o', { loop: 3 })).includes('-loop 3'));
  check(
    '全体で 1 つなら色表を作り直さない',
    line(g.renderArgs('i', 'p', 'o', { palette: 'single' })).includes('new=0')
  );
  check(
    '場面ごとなら作り直す',
    line(g.renderArgs('i', 'p', 'o', { palette: 'perframe' })).includes('new=1')
  );
  check('粒を混ぜる', line(g.renderArgs('i', 'p', 'o', { dither: true })).includes('dither=bayer'));
  check('混ぜない指定もできる', line(g.renderArgs('i', 'p', 'o', { dither: false })).includes('dither=none'));
  check('出力が最後', render[render.length - 1] === 'out.gif');
})();

(() => {
  group('大きさの見積もり');
  const at = (over) => g.estimateBytes({ seconds: 3, width: 480, fps: 12, ...over });
  check('幅を広げると増える', at({ width: 640 }) > at({}));
  check('枚数を増やすと増える', at({ fps: 24 }) > at({}));
  check('長くすると増える', at({ seconds: 6 }) > at({}));
  check('0 にはならない', at({}) > 0);

  group('大きさの表記');
  check('バイト', g.formatBytes(512) === '512 B');
  check('キロバイト', g.formatBytes(2048) === '2.0 KB');
  check('負の値でも落ちない', g.formatBytes(-5) === '0 B');
  check('数でなくても落ちない', g.formatBytes('あ') === '0 B');

  group('先に伝える');
  check('ふつうの指定では何も言わない', g.warnFor({ seconds: 3, width: 480, fps: 12 }) === '');
  check(
    '大きくなりそうなら伝える',
    g.warnFor({ seconds: 60, width: 800, fps: 24 }).length > 0,
    '作らせてから気付くのでは遅い'
  );
  check('長いものにも触れる', g.warnFor({ seconds: 20, width: 240, fps: 8 }).length > 0);
})();

(() => {
  group('後から切り離せる形になっているか');
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..');
  const marked = [
    ['src/main/index.js', 2],
    ['src/main/home.js', 2],
    ['src/main/settings.js', 1],
    ['src/preload/index.js', 2],
    ['src/renderer/app.js', 5],
    ['src/renderer/style.css', 1],
    ['src/renderer/index.html', 2],
    ['src/shared/widgets.js', 1],
    ['src/renderer/gif.js', 1]
  ];
  for (const [file, count] of marked) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    const open = (text.match(/GIF切り出し ここから/g) || []).length;
    const close = (text.match(/GIF切り出し ここまで/g) || []).length;
    check(`${file} に印がある`, open === count, open);
    check(`${file} の印が対になっている`, open === close, [open, close]);
  }
  check(
    'GIF タブとは窓口の名前が別',
    !fs.readFileSync(path.join(root, 'src/shared/gif-clip.js'), 'utf8').includes("'gif:"),
    '同じ名前だと、どちらに繋がっているか分からなくなる'
  );
  check(
    '外し方の手順が置いてある',
    fs.existsSync(path.join(root, '..', 'docs', 'remove-gif-clip.ja.md'))
  );
})();

done('gif-clip');
