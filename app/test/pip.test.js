'use strict';

/**
 * 動画を小さく浮かせる（ピクチャインピクチャ）。
 *
 * 窓そのものは Chromium が作る。こちらが決めるのは「どの動画を渡すか」だけ。
 * サイトごとの決め事は持たず、ページの中の video を見て選ぶ。
 */

const { group, check, done } = require('./helper');
const pip = require('../src/shared/pip');

/** 動画が何本かあるページの代わり。必要な形だけ答える */
function fakeDocument(videos, inPip = null) {
  const doc = {
    pictureInPictureElement: inPip,
    exitPictureInPicture() {
      doc.pictureInPictureElement = null;
      return Promise.resolve();
    },
    querySelectorAll(selector) {
      return selector === 'video' ? videos : [];
    }
  };
  return doc;
}

/** 1 本の動画。押されたら自分を控える */
function fakeVideo(options = {}) {
  const video = {
    paused: options.paused !== false,
    readyState: options.readyState === undefined ? 4 : options.readyState,
    disablePictureInPicture: options.disablePictureInPicture === true,
    clientWidth: options.width || 0,
    clientHeight: options.height || 0,
    name: options.name || '',
    asked: false,
    requestPictureInPicture() {
      video.asked = true;
      if (options.refuse) return Promise.reject(new Error('だめ'));
      return Promise.resolve({});
    }
  };
  return video;
}

const run = (doc) => new Function('document', `return ${pip.SCRIPT};`)(doc);

(async () => {
  group('どの動画を選ぶか');

  const small = fakeVideo({ name: '小', width: 100, height: 100 });
  const big = fakeVideo({ name: '大', width: 800, height: 450 });
  check('大きいほうを選ぶ', (await run(fakeDocument([small, big]))) === 'ok' && big.asked && !small.asked);

  const stopped = fakeVideo({ name: '止', width: 900, height: 600 });
  const playing = fakeVideo({ name: '動', width: 200, height: 120, paused: false });
  check(
    '動いているほうが先',
    (await run(fakeDocument([stopped, playing]))) === 'ok' && playing.asked && !stopped.asked,
    '大きくても、止まっているものは見たい動画ではないことが多い'
  );

  const blocked = fakeVideo({ name: '断', width: 900, height: 600, disablePictureInPicture: true });
  const ok = fakeVideo({ name: '可', width: 100, height: 100 });
  check('断られると分かっているものは外す', (await run(fakeDocument([blocked, ok]))) === 'ok' && ok.asked);

  const empty = fakeVideo({ name: '空', width: 900, height: 600, readyState: 0 });
  const loaded = fakeVideo({ name: '有', width: 100, height: 100 });
  check('まだ中身の無いものは外す', (await run(fakeDocument([empty, loaded]))) === 'ok' && loaded.asked);

  group('浮かせられないとき');
  check('動画が無ければ、何もしない', (await run(fakeDocument([]))) === 'none');
  check(
    '全部が対象外でも、何もしない',
    (await run(fakeDocument([fakeVideo({ disablePictureInPicture: true })]))) === 'none'
  );
  const refused = fakeVideo({ width: 800, height: 450, refuse: true });
  check('断られたら、そう返す', (await run(fakeDocument([refused]))).startsWith('ng:'));

  group('もう浮いているとき');
  const floating = fakeVideo({ width: 800, height: 450, paused: false });
  const doc = fakeDocument([floating], floating);
  check('同じ操作で戻す', (await run(doc)) === 'closed');
  check('戻したら、浮いていない', doc.pictureInPictureElement === null);
  check('戻すときは、浮かせ直さない', floating.asked === false);

  group('人に見せる言葉');
  check('うまくいったら何も言わない', pip.noticeFor('ok') === '');
  check('戻したときも何も言わない', pip.noticeFor('closed') === '');
  check('動画が無ければ、そう伝える', pip.noticeFor('none').includes('見当たりません'));
  check('断られたら、次にすることを伝える', pip.noticeFor('ng:なにか').includes('再生してから'));
  check('知らない答えでも落ちない', pip.noticeFor(null) === '');

  done('pip');
})();
