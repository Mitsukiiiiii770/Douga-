'use strict';

/**
 * 検証用のメディアを作る。
 *
 * 外部のサイトからは落とさない。利用規約にも回線にも依存せず、
 * いつどこで走らせても同じ結果になる必要があるため、ffmpeg で作る。
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function run(args) {
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { stdio: 'pipe' });
}

/**
 * @param {string} dir 置き場
 * @returns {{plain: string, withCover: string, hls: string}}
 */
function build(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const at = (name) => path.join(dir, name);

  // 映像と音声を持つ普通のファイル
  run([
    '-f', 'lavfi', '-i', 'testsrc=duration=3:size=320x240:rate=10',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest',
    at('plain.mp4')
  ]);

  // サムネイルが埋め込まれたファイル。
  // これを -map 0 で丸ごと通すと、埋め込み画像まで映像として
  // 再エンコードされて ffmpeg が落ちる（実際に起きた不具合）
  run(['-f', 'lavfi', '-i', 'color=c=blue:s=120x120:d=1', '-frames:v', '1', at('cover.png')]);
  run([
    '-i', at('plain.mp4'), '-i', at('cover.png'),
    '-map', '0', '-map', '1', '-c', 'copy',
    '-disposition:v:1', 'attached_pic',
    at('withcover.mp4')
  ]);

  // 分割配信
  run([
    '-i', at('plain.mp4'), '-c', 'copy',
    '-f', 'hls', '-hls_time', '1', '-hls_playlist_type', 'vod',
    '-hls_segment_filename', at('seg%d.ts'),
    at('stream.m3u8')
  ]);

  return { plain: at('plain.mp4'), withCover: at('withcover.mp4'), hls: at('stream.m3u8') };
}

module.exports = { build };
