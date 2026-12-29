'use strict';

/**
 * DRM で守られている動画を見分けて、その場で理由を出す。
 *
 * Douga は DRM を外さない。外せるようにもしない。ここでできるのは
 * 「これは取り込めない」と、押す前に伝えることだけ。
 *
 * 何も言わずに失敗すると、アプリの不具合に見える。待たされた挙句
 * 「失敗しました」とだけ出るのがいちばん困る。
 *
 * 見分けるだけで、鍵には一切触らない。鍵のやり取りを覗くことも、
 * 記録することもしない。
 */

/** ページから画面へ知らせる合図 */
const MARK = '[douga-drm]';

/** 鍵の仕組みの名前。前方一致で見る（com.widevine.alpha.experiment など） */
const SYSTEMS = [
  { id: 'com.widevine', name: 'Widevine' },
  { id: 'com.microsoft.playready', name: 'PlayReady' },
  { id: 'com.apple.fps', name: 'FairPlay' },
  { id: 'com.apple.streamingkeydelivery', name: 'FairPlay' },
  { id: 'com.adobe.primetime', name: 'Primetime' },
  { id: 'org.w3.clearkey', name: 'Clear Key' }
];

/** 配信の目次に書かれている印。urn:uuid の頭で見分ける */
const SCHEMES = [
  { id: 'edef8ba9-79d6-4ace-a3c8-27dcd51d21ed', name: 'Widevine' },
  { id: '9a04f079-9840-4286-ab92-e65be0885f95', name: 'PlayReady' },
  { id: '94ce86fb-07ff-4f43-adb8-93d2fa968ca2', name: 'FairPlay' },
  { id: '1077efec-c0b2-4d02-ace3-3c1e52e2fb4b', name: '共通暗号（方式不明）' }
];

const UNKNOWN = 'DRM（方式不明）';

/** 鍵の仕組みの名乗りから、人に出す名前へ */
function nameOf(keySystem) {
  const said = String(keySystem || '').toLowerCase();
  const hit = SYSTEMS.find((one) => said.startsWith(one.id));
  return hit ? hit.name : said ? UNKNOWN : UNKNOWN;
}

/**
 * ページに置く見張り。
 *
 * 鍵を頼みに行ったこと（requestMediaKeySystemAccess）と、守られた
 * 映像が流れ始めたこと（encrypted）だけを見る。どちらも素通しで、
 * ページの動きは変えない。鍵そのものには触れない。
 */
function watchScript() {
  return `(() => {
  if (window.__dougaDrm) return 'ついた';
  window.__dougaDrm = true;
  const said = new Set();
  const tell = (system, how) => {
    const key = system + '/' + how;
    if (said.has(key)) return;
    said.add(key);
    console.log('${MARK}' + JSON.stringify({ system: system, how: how }));
  };
  // 鍵の仕組みを尋ねに行ったら、そこで分かる。素通しにして何も変えない
  try {
    const ask = navigator.requestMediaKeySystemAccess;
    if (typeof ask === 'function') {
      navigator.requestMediaKeySystemAccess = function (system, ...rest) {
        try { tell(String(system || ''), 'ask'); } catch { /* 伝わらなくても通す */ }
        return ask.call(this, system, ...rest);
      };
    }
  } catch {
    /* 触れない作りのページもある。その場合は下の合図だけで見る */
  }
  // 守られた映像が実際に流れ始めたとき。仕組みの名前までは分からない
  document.addEventListener('encrypted', (event) => {
    let system = '';
    try {
      const keys = event.target && event.target.mediaKeys;
      system = (keys && keys.keySystem) || '';
    } catch { /* 読めなければ方式不明のまま */ }
    tell(system, 'play');
  }, true);
  return 'ついた';
})()`;
}

/** 合図の一行を読み解く。印の付いていない行は相手にしない */
function fromLine(said) {
  const text = String(said || '');
  if (!text.startsWith(MARK)) return null;
  let got = {};
  try {
    got = JSON.parse(text.slice(MARK.length)) || {};
  } catch {
    return { name: UNKNOWN, how: 'play' };
  }
  return {
    name: nameOf(got.system),
    how: got.how === 'ask' ? 'ask' : 'play'
  };
}

/**
 * 配信の目次（HLS / DASH）に DRM の印があるか。
 *
 * HLS の METHOD=AES-128 は DRM ではなく、ただの暗号化。これは
 * 普通に取り込めるので、間違って「DRM です」と言わないようにする。
 */
function fromManifest(text) {
  const said = String(text || '');
  if (!said) return null;

  // HLS
  const key = said.match(/#EXT-X-(?:SESSION-)?KEY:([^\n\r]*)/i);
  if (key) {
    const line = key[1];
    // 仕組みの名乗りがあれば、そちらが確か
    if (/KEYFORMAT\s*=\s*"?urn:uuid:([0-9a-f-]+)/i.test(line)) {
      const uuid = line.match(/urn:uuid:([0-9a-f-]+)/i)[1].toLowerCase();
      const hit = SCHEMES.find((one) => one.id === uuid);
      return { name: hit ? hit.name : UNKNOWN, how: 'manifest' };
    }
    if (/KEYFORMAT\s*=\s*"?com\.(widevine|microsoft|apple)/i.test(line)) {
      return { name: nameOf(line.match(/com\.[a-z.]+/i)[0]), how: 'manifest' };
    }
    if (/METHOD\s*=\s*SAMPLE-AES/i.test(line)) {
      const fairplay = /skd:|com\.apple\.streamingkeydelivery/i.test(line);
      return { name: fairplay ? 'FairPlay' : UNKNOWN, how: 'manifest' };
    }
    // METHOD=AES-128 など。これは DRM ではない
  }

  // DASH
  if (/<ContentProtection/i.test(said)) {
    const uuid = said.match(/urn:uuid:([0-9a-f-]+)/i);
    const hit = uuid ? SCHEMES.find((one) => one.id === uuid[1].toLowerCase()) : null;
    return { name: hit ? hit.name : UNKNOWN, how: 'manifest' };
  }
  return null;
}

/** yt-dlp などが吐いた文に DRM の話が出ているか */
function fromError(text) {
  const said = String(text || '');
  if (!said) return null;
  if (/widevine/i.test(said)) return { name: 'Widevine', how: 'error' };
  if (/playready/i.test(said)) return { name: 'PlayReady', how: 'error' };
  if (/fairplay/i.test(said)) return { name: 'FairPlay', how: 'error' };
  if (/\bDRM\b|protected by DRM|encrypted content/i.test(said)) {
    return { name: UNKNOWN, how: 'error' };
  }
  return null;
}

/**
 * 画面に出す言い方。
 *
 * 「できません」で終わらせず、なぜできないのかと、代わりに何が
 * あるのかまで書く。
 */
function noteFor(info) {
  if (!info) return '';
  const name = info.name || UNKNOWN;
  const head =
    info.how === 'ask'
      ? `このページは ${name} で動画を守っています。`
      : info.how === 'manifest'
        ? `この配信は ${name} で守られています。`
        : `この動画は ${name} で守られています。`;
  return `${head}Douga では取り込めません（鍵を外す仕組みは入れていません）。配信元のアプリに保存機能があれば、そちらをお使いください。`;
}

/** 短い札。一覧の中で、その 1 件に付ける */
function tagFor(info) {
  if (!info) return '';
  return info.name === UNKNOWN ? 'DRM' : `DRM: ${info.name}`;
}

module.exports = {
  MARK,
  SYSTEMS,
  SCHEMES,
  UNKNOWN,
  nameOf,
  watchScript,
  fromLine,
  fromManifest,
  fromError,
  noteFor,
  tagFor
};
