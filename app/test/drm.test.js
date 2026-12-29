'use strict';

/**
 * DRM で守られている動画を見分ける。
 *
 * Douga は DRM を外さない。ここで見ているのは「取り込めないと
 * 分かるか」「間違って取り込めるものまで DRM 扱いにしないか」の 2 つ。
 * 後者を外すと、普通に落とせる動画まで落とせなくなる。
 */

const { group, check, done } = require('./helper');
const drm = require('../src/shared/drm');

(() => {
  group('ページに置く見張り');
  const code = drm.watchScript();
  check('鍵を尋ねに行くところを見る', code.includes('requestMediaKeySystemAccess'));
  check('流れ始めたところも見る', code.includes("'encrypted'"));
  check('素通しにする', code.includes('return ask.call(this, system, ...rest)'));
  check('一度だけ入れる', code.includes('__dougaDrm'));
  check('合図の印が入っている', code.includes(drm.MARK));
  check('文として組み立てられる', typeof new Function(code) === 'function');
  // 鍵そのものには触らない。覗きも記録もしない
  check('鍵の中身は読まない', !/generateRequest|createSession|\.update\(|keyStatuses/.test(code), code);
  check('どこかへ送ったりしない', !/fetch\(|XMLHttpRequest|sendBeacon/.test(code));
})();

(() => {
  group('合図の読み解き');
  const ask = drm.fromLine(`${drm.MARK}{"system":"com.widevine.alpha","how":"ask"}`);
  check('Widevine と分かる', ask && ask.name === 'Widevine', ask);
  check('尋ねに行っただけだと分かる', ask && ask.how === 'ask', ask);
  check(
    'PlayReady も分かる',
    drm.fromLine(`${drm.MARK}{"system":"com.microsoft.playready","how":"play"}`).name === 'PlayReady'
  );
  check(
    'FairPlay も分かる',
    drm.fromLine(`${drm.MARK}{"system":"com.apple.fps.1_0","how":"play"}`).name === 'FairPlay'
  );
  check(
    '知らない仕組みでも、守られていることは伝える',
    drm.fromLine(`${drm.MARK}{"system":"com.example.new","how":"play"}`).name === drm.UNKNOWN
  );
  check('名乗りが無くても落ちない', drm.fromLine(`${drm.MARK}{"how":"play"}`).name === drm.UNKNOWN);
  check('壊れた中身でも落ちない', drm.fromLine(`${drm.MARK}なにか`).name === drm.UNKNOWN);
  check('印の無い行は相手にしない', drm.fromLine('ただのログ') === null);
  check('空でも落ちない', drm.fromLine(null) === null);
})();

(() => {
  group('配信の目次');
  const hls = (line) => `#EXTM3U\n${line}\n#EXTINF:4,\na.ts\n`;
  check(
    'SAMPLE-AES は DRM',
    (drm.fromManifest(hls('#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://x"')) || {}).name === 'FairPlay'
  );
  const widevineLine =
    '#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES-CTR,KEYFORMAT="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed"';
  check(
    'KEYFORMAT が Widevine なら Widevine',
    (drm.fromManifest(hls(widevineLine)) || {}).name === 'Widevine',
    drm.fromManifest(hls(widevineLine))
  );
  check(
    '先に出てくる METHOD より、仕組みの名乗りを採る',
    (drm.fromManifest(hls('#EXT-X-KEY:METHOD=SAMPLE-AES,KEYFORMAT="com.microsoft.playready"')) || {})
      .name === 'PlayReady',
    drm.fromManifest(hls('#EXT-X-KEY:METHOD=SAMPLE-AES,KEYFORMAT="com.microsoft.playready"'))
  );
  // ここを間違えると、普通に落とせる動画まで落とせなくなる
  check(
    'ただの AES-128 は DRM ではない',
    drm.fromManifest(hls('#EXT-X-KEY:METHOD=AES-128,URI="key.bin"')) === null,
    drm.fromManifest(hls('#EXT-X-KEY:METHOD=AES-128,URI="key.bin"'))
  );
  check('鍵の無い目次も DRM ではない', drm.fromManifest('#EXTM3U\n#EXTINF:4,\na.ts\n') === null);
  check(
    'DASH の ContentProtection は DRM',
    (drm.fromManifest('<MPD><ContentProtection schemeIdUri="urn:uuid:9a04f079-9840-4286-ab92-e65be0885f95"/></MPD>') || {})
      .name === 'PlayReady'
  );
  check(
    'DASH で仕組みが分からなくても、守られていることは伝える',
    (drm.fromManifest('<MPD><ContentProtection schemeIdUri="urn:uuid:00000000-0000-0000-0000-000000000000"/></MPD>') || {})
      .name === drm.UNKNOWN
  );
  check('ただの MPD は DRM ではない', drm.fromManifest('<MPD><Period/></MPD>') === null);
  check('空でも落ちない', drm.fromManifest(null) === null);
})();

(() => {
  group('エラー文');
  check('Widevine の名前を拾う', (drm.fromError('Widevine DRM detected') || {}).name === 'Widevine');
  check('DRM とだけ書いてあっても拾う', (drm.fromError('This video is DRM protected') || {}).name === drm.UNKNOWN);
  check('関係のない失敗は拾わない', drm.fromError('HTTP Error 404: Not Found') === null);
  check('空でも落ちない', drm.fromError('') === null);
})();

(() => {
  group('言い方');
  const note = drm.noteFor({ name: 'Widevine', how: 'ask' });
  check('何で守られているかを書く', note.includes('Widevine'));
  check('取り込めないと書く', note.includes('取り込めません'));
  check('外す仕組みは入れていないと書く', note.includes('鍵を外す仕組みは入れていません'));
  check('代わりの道を書く', note.includes('配信元のアプリ'));
  check('流れ始めたときは言い方を変える', drm.noteFor({ name: 'Widevine', how: 'play' }).includes('この動画は'));
  check('目次から分かったときも言い方を変える', drm.noteFor({ name: 'FairPlay', how: 'manifest' }).includes('この配信は'));
  check('何も無ければ何も言わない', drm.noteFor(null) === '');
  check('札は短く', drm.tagFor({ name: 'Widevine' }) === 'DRM: Widevine');
  check('仕組みが分からなければ DRM とだけ', drm.tagFor({ name: drm.UNKNOWN }) === 'DRM');
  check('何も無ければ札も出さない', drm.tagFor(null) === '');
})();

done('drm');
