'use strict';

/**
 * 実際の yt-dlp と ffmpeg を動かす検証。
 *
 * ふだんの単体テストは外部の実行ファイルを差し替えているため、
 * 「引数の組み立て方が実物に通じるか」は確かめられない。
 * これまで見つかった不具合の多くは、まさにそこだった:
 *
 *   - -map 0 が埋め込みサムネイルまで巻き込み、ffmpeg が落ちる
 *   - 保存先を出力の読み取りで推測し、外していた
 *   - --print-to-file を古い yt-dlp が解さない
 *
 * 外部のサイトは使わない。ffmpeg で作ったものを手元で配信するので、
 * 回線にも相手の都合にも左右されない。
 *
 *   node test/integration/run.js
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const { group, check, done } = require('../helper');
const media = require('./media');
const server = require('./server');

const settings = require('../../src/main/settings');
const binaries = require('../../src/main/binaries');
const engine = require('../../src/main/engine');
const hls = require('../../src/main/hls');
const postprocess = require('../../src/main/postprocess');
/* ===== GIF切り出し ここから ===== */
const gifClip = require('../../src/main/gif-clip');
const gifClipShared = require('../../src/shared/gif-clip');
/* ===== GIF切り出し ここまで ===== */

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'douga-integration-'));
const mediaDir = path.join(work, 'media');
const outDir = path.join(work, 'out');
fs.mkdirSync(outDir, { recursive: true });

(async () => {
  group('前提');
  const status = await binaries.status({ fresh: true });
  check('yt-dlp が見つかる', status.ytdlp.ok, status.ytdlp.path || '未検出');
  check('ffmpeg が見つかる', status.ffmpeg.ok, status.ffmpeg.path || '未検出');
  if (!status.ytdlp.ok || !status.ffmpeg.ok) {
    console.error('\n外部の実行ファイルが無いため中止します。');
    return done('integration');
  }

  const files = media.build(mediaDir);
  const site = await server.start(mediaDir);
  settings.set({ downloadDir: outDir, postProcess: 'none', concurrentFragments: 1 });

  try {
    group('解析');
    const info = await engine.probe(site.url('plain.mp4'));
    check('形式を取れる', Array.isArray(info.formats) && info.formats.length > 0, info.formats && info.formats.length);
    // 直リンクでは yt-dlp も長さを調べない。取れないこと自体は正常
    check('長さが無くても解析は成立する', info.formats.length > 0, info.duration);

    group('取得');
    const job = {
      url: site.url('plain.mp4'),
      title: '統合テスト用の動画',
      titleSource: 'user',
      outDir,
      mode: 'best'
    };
    const result = await engine.download(job);
    check('保存先を返す', !!result.filePath, result.filePath);
    check('実際にそこにある', !!result.filePath && fs.existsSync(result.filePath), result.filePath);
    check(
      '指定した名前になる',
      !!result.filePath && path.basename(result.filePath).startsWith('統合テスト用の動画'),
      result.filePath && path.basename(result.filePath)
    );
    check(
      '中身がある',
      !!result.filePath && fs.existsSync(result.filePath) && fs.statSync(result.filePath).size > 1000,
      result.filePath && fs.existsSync(result.filePath) ? fs.statSync(result.filePath).size : 0
    );

    group('分割配信');
    const manifest = await hls.probe(site.url('stream.m3u8'));
    check('マニフェストを読める', !!manifest, manifest && manifest.title);
    check('長さを取れる', manifest && manifest.duration > 2, manifest && manifest.duration);

    const hlsOut = path.join(outDir, 'hls-result.mp4');
    await hls.download({ url: site.url('stream.m3u8'), duration: manifest.duration }, hlsOut);
    check('取得できる', fs.existsSync(hlsOut));
    check('中身がある', fs.existsSync(hlsOut) && fs.statSync(hlsOut).size > 1000);

    group('高画質化（埋め込みサムネイル入り）');
    // -map 0 で丸ごと通していた頃は、ここで ffmpeg ごと落ちていた
    const withCover = path.join(outDir, 'withcover.mp4');
    fs.copyFileSync(files.withCover, withCover);
    settings.set({ postProcess: 'restore', postEncoder: 'x264', postCrf: 28 });

    let enhanced = null;
    let failure = null;
    try {
      enhanced = await postprocess.process(withCover, { duration: 3 });
    } catch (err) {
      failure = err.message;
    }
    check('落ちずに通る', !failure, failure || '');
    check('別名で書き出す', !!enhanced && enhanced !== withCover, enhanced);
    check('実際にできている', !!enhanced && fs.existsSync(enhanced));
    check('元ファイルも残る', fs.existsSync(withCover));

    group('10秒お試し');
    let sample = null;
    let sampleError = null;
    try {
      sample = await postprocess.sample(withCover, { duration: 3 });
    } catch (err) {
      sampleError = err.message;
    }
    check('落ちずに通る', !sampleError, sampleError || '');
    check('元を切り出せる', !!sample && fs.existsSync(sample.original), sample && sample.original);
    check('処理後も書き出せる', !!sample && fs.existsSync(sample.processed), sample && sample.processed);
    check(
      '元は作り直していない',
      !!sample &&
        fs.existsSync(sample.original) &&
        fs.statSync(sample.original).size < fs.statSync(withCover).size,
      '切り出しただけなので元より小さい'
    );
    /* ===== GIF切り出し ここから ===== */
    group('GIF にする（本物の ffmpeg で）');
    let made = null;
    let gifError = '';
    try {
      made = await gifClip.make(withCover, { start: 0.5, seconds: 1, width: 240, fps: 8 }, {
        duration: 3
      });
    } catch (err) {
      gifError = err.message;
    }
    check('落ちずに通る', !gifError, gifError);
    check(
      'GIF のフォルダへ入る',
      !!made && path.dirname(made.filePath) === path.join(outDir, 'GIF'),
      made && made.filePath
    );
    check('ファイルができる', !!made && fs.existsSync(made.filePath), made && made.filePath);
    check('中身がある', !!made && made.size > 0, made && made.size);
    check(
      '本当に GIF になっている',
      !!made && fs.readFileSync(made.filePath).subarray(0, 6).toString('latin1').startsWith('GIF8'),
      '拡張子だけ付いていても意味がない'
    );
    check(
      '色表を残さない',
      !!made && !fs.existsSync(path.join(path.dirname(made.filePath), 'palette.png')),
      '中間物は使い道がない'
    );

    // 同じ場所にもう一度作る。黙って上書きしないこと
    let second = null;
    try {
      second = await gifClip.make(withCover, { start: 0.5, seconds: 1, width: 240, fps: 8 }, {
        duration: 3
      });
    } catch {
      /* 上で理由は出ている */
    }
    check('同じ指定でも上書きしない', !!second && second.filePath !== made.filePath, [
      made && made.filePath,
      second && second.filePath
    ]);

    // 指定した幅で出ているか。
    //
    // 最初は「幅を広げれば容量も増える」で測ろうとしたが、実際に試すと
    // 逆になった（160px のほうが 320px より大きかった）。縮めるときの
    // 補間で細かい模様が増え、GIF の圧縮が効きにくくなるためで、
    // 容量の大小は中身次第で決まらない。確かなのは画素の数のほうなので、
    // GIF の見出しに書かれている幅を直接読む。
    let wide = null;
    try {
      wide = await gifClip.make(withCover, { start: 0.5, seconds: 1, width: 480, fps: 8 }, {
        duration: 3
      });
    } catch {
      /* 上で理由は出ている */
    }
    const gifWidth = (file) => fs.readFileSync(file).readUInt16LE(6);
    check('指定した幅で出る', !!made && gifWidth(made.filePath) === 240, made && gifWidth(made.filePath));
    check('広い指定なら広く出る', !!wide && gifWidth(wide.filePath) === 480, wide && gifWidth(wide.filePath));
    check(
      '縦は比率から決まる',
      !!made && fs.readFileSync(made.filePath).readUInt16LE(8) === 180,
      '320x240 の素材を幅 240 にすると 240x180 になる'
    );
    check(
      '見積もりが桁で外れていない',
      !!made &&
        made.size > gifClipShared.estimateBytes({ seconds: 1, width: 240, fps: 8 }) / 10 &&
        made.size < gifClipShared.estimateBytes({ seconds: 1, width: 240, fps: 8 }) * 10,
      [made && made.size, gifClipShared.estimateBytes({ seconds: 1, width: 240, fps: 8 })]
    );
    /* ===== GIF切り出し ここまで ===== */
  } finally {
    site.server.close();
    try {
      fs.rmSync(work, { recursive: true, force: true });
    } catch {
      /* 消せなくても検証の結果には影響しない */
    }
  }

  done('integration');
})().catch((err) => {
  console.error('\n検証が途中で止まりました:', err && err.stack ? err.stack : err);
  process.exit(1);
});
