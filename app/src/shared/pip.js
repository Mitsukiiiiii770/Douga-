'use strict';

/**
 * 動画を小さく浮かせる（ピクチャインピクチャ）。
 *
 * 浮かせた窓は他のソフトの上に残るので、別のことをしながら見られる。
 * 作っているのは Chromium 側なので、こちらは「どの動画を渡すか」だけ決める。
 *
 * サイトごとの決め事は持たない。ページの中の video を見て、動いているもの、
 * 同じなら大きいものを選ぶ。見つからなければ何もしないだけ。
 *
 * 呼ぶときは「人が押した」印を付ける必要がある。印が無いと Chromium に
 * 断られる（executeJavaScript の第 2 引数）。
 */

/**
 * くわしい窓が開くのを待つ時間（ミリ秒）。
 * これを過ぎたら諦めて、普通の小窓に切り替える
 */
const OPEN_WAIT = 2500;

/**
 * ページから画面側へ知らせるときの合図。
 *
 * ページの中から画面へ直に話す道は無いので、console に印の付いた一行を
 * 出し、画面側はそれだけを拾う。ページに窓口を開けるより狭くて済む
 * （できるのは、窓を前に出すことだけ）。
 */
const MARK = '[douga-pip]';
const BACK = MARK + 'back';
const LEFT = MARK + 'left';

/** 送り・戻しの秒数。既定は 10 秒 */
const DEFAULT_SKIP = 10;

/**
 * 「次へ」「前へ」に当たる押し場所の手掛かり。
 *
 * サイトごとの表は作らない方針だが、浮かせた窓のボタンは「押しても
 * 何も起きない」が最も困る。だから、よく使われている印と、押し場所に
 * 付いている説明の言葉の両方で探し、どちらにも当たらなければ
 * ボタンを出さない。見付からなければ何もしないだけ。
 */
const NEXT_HINTS = ['.ytp-next-button', '[data-testid=control-button-skip-forward]'];
const PREV_HINTS = ['.ytp-prev-button', '[data-testid=control-button-skip-back]'];

/** 押し場所に付いている説明の言葉。小文字で比べる */
const NEXT_WORDS = ['次の動画', '次の曲', '次へ', 'next video', 'next track', 'next item', 'skip forward'];
const PREV_WORDS = ['前の動画', '前の曲', '前へ', 'previous video', 'previous track', 'skip back'];

/** 広告を飛ばす押し場所。ad-skip と同じものを見る */
const AD_SKIP_HINTS = require('./ad-skip').SKIP_BUTTONS;

/** 浮かせた窓の左右のボタンを、何に使うか */
const BUTTON_MODES = [
  { id: 'seek', name: '送り・戻し（n 秒）' },
  { id: 'track', name: '前の動画・次の動画' }
];
const DEFAULT_BUTTONS = 'seek';

function buttonsFrom(settings) {
  const raw = settings ? settings.pipButtons : undefined;
  return BUTTON_MODES.some((m) => m.id === raw) ? raw : DEFAULT_BUTTONS;
}

function skipFrom(settings) {
  // 「言われていない」と「0 と言われた」は別もの。
  // Number(null) は 0 になるので、先に分けておく
  const raw = settings ? settings.pipSkipSeconds : undefined;
  if (raw === undefined || raw === null || raw === '') return DEFAULT_SKIP;
  const value = Number(raw);
  if (!Number.isFinite(value)) return DEFAULT_SKIP;
  return Math.max(1, Math.min(300, Math.round(value)));
}

/**
 * 浮かせた窓に、送り・戻し・前後・シークバーを出す。
 *
 * 窓の操作はすべて Chromium が作るが、何を出すかはページが決める
 * （Media Session）。ページが用意していないものは、ボタンも出ない。
 * そこでこちらから用意する。
 *
 * 一度付けるだけでは足りない。動画サイトは再生を始めるときに自分の
 * 操作を付け直すので、こちらの操作が上書きされて消える。何も出ない、
 * という形で表に出る。だから付け直し続ける。
 *
 * シークバーは、操作を付けるだけでは出ない。いまどこを再生しているかを
 * 窓に伝えて（setPositionState）、はじめて帯が出る。
 *
 * 前後の動画は、サイトごとに意味が違う（次の回・次の曲・再生一覧の次）。
 * サイトの表は持たず、ページの中に「次へ」に当たる押し場所が在るときだけ
 * ボタンを出す。無ければ出さない。押しても何も起きないボタンは出さない。
 *
 * @param {number} seconds 送り・戻しの秒数
 */
function controlScript(seconds, buttons) {
  const step = skipFrom({ pipSkipSeconds: seconds });
  const asSeek = buttonsFrom({ pipButtons: buttons }) === 'seek';
  return `(() => {
  if (!navigator.mediaSession) return 'なし';
  const STEP = ${step};
  const AS_SEEK = ${asSeek};
  const NEXT = ${JSON.stringify(NEXT_HINTS)};
  const PREV = ${JSON.stringify(PREV_HINTS)};
  const WORDS_NEXT = ${JSON.stringify(NEXT_WORDS)};
  const WORDS_PREV = ${JSON.stringify(PREV_WORDS)};
  const SKIP_ADS = ${JSON.stringify(AD_SKIP_HINTS)};

  const pick = () => {
    const all = Array.prototype.slice.call(document.querySelectorAll('video'));
    const live = all.filter((v) => v.readyState > 0);
    // 浮かせている物が在れば、必ずそれ
    if (document.pictureInPictureElement) {
      const it = live.indexOf(document.pictureInPictureElement);
      if (it >= 0) return live[it];
    }
    live.sort((a, b) => (b.paused ? 0 : 1) - (a.paused ? 0 : 1));
    return live[0] || null;
  };
  const seek = (to) => {
    const v = pick();
    if (!v) return;
    const end = isFinite(v.duration) ? v.duration : to;
    v.currentTime = Math.max(0, Math.min(end, to));
  };
  const move = (by) => {
    const v = pick();
    if (v) seek(v.currentTime + by);
  };
  const shown = (el) => {
    if (!el || el.disabled) return false;
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  };
  // 言葉で探す。押し場所に付いている説明を見るだけで、サイトの表は持たない
  const byWord = (words) => {
    const all = Array.prototype.slice.call(
      document.querySelectorAll('button, a[href], [role=button]')
    );
    return all.find((el) => {
      if (!shown(el)) return false;
      const say = ((el.getAttribute('aria-label') || '') + ' ' + (el.title || '')).toLowerCase();
      if (!say.trim()) return false;
      return words.some((w) => say.indexOf(w) >= 0);
    }) || null;
  };
  const control = (hints, words) => {
    for (const sel of hints) {
      const el = document.querySelector(sel);
      if (shown(el)) return el;
    }
    return byWord(words);
  };
  const set = (name, fn) => {
    try { navigator.mediaSession.setActionHandler(name, fn); } catch (e) { /* 使えない種類は飛ばす */ }
  };

  const install = () => {
    const v = pick();
    // 窓から言われた秒数があればそれに従う。無ければこちらの秒数
    set('seekbackward', (d) => move(-((d && d.seekOffset) || STEP)));
    set('seekforward', (d) => move((d && d.seekOffset) || STEP));
    set('seekto', (d) => { if (d && typeof d.seekTime === 'number') seek(d.seekTime); });
    set('play', () => { const t = pick(); if (t) t.play().catch(() => {}); });
    set('pause', () => { const t = pick(); if (t) t.pause(); });

    // 広告を飛ばすボタン。浮かせた窓に専用の場所がある
    const canSkip = control(SKIP_ADS, []);
    if (canSkip) set('skipad', () => {
      const now = control(SKIP_ADS, []);
      if (now) now.click();
    });
    else set('skipad', null);

    /*
     * 窓の左右のボタン。
     *
     * Chromium の小窓には、前後の曲の場所しか無い（送り・戻しのボタンは
     * そもそも作られていない）。n 秒の送り・戻しを出すには、この場所を
     * 借りるしかない。どちらに使うかは設定で選べる。
     */
    if (AS_SEEK) {
      set('nexttrack', () => move(STEP));
      set('previoustrack', () => move(-STEP));
    } else {
      const next = control(NEXT, WORDS_NEXT);
      if (next) set('nexttrack', () => {
        const go = control(NEXT, WORDS_NEXT);
        if (go) go.click();
      });
      else set('nexttrack', null);

      const prev = control(PREV, WORDS_PREV);
      if (prev) set('previoustrack', () => {
        const go = control(PREV, WORDS_PREV);
        if (go) go.click();
      });
      else set('previoustrack', null);
    }

    // いま何秒目かを伝える。これが無いとシークバーが出ない
    if (v && isFinite(v.duration) && v.duration > 0) {
      try {
        navigator.mediaSession.setPositionState({
          duration: v.duration,
          playbackRate: v.playbackRate || 1,
          position: Math.max(0, Math.min(v.duration, v.currentTime || 0))
        });
      } catch (e) { /* 数が揃わないときは出さないだけ */ }
    }
  };

  if (!window.__dougaPipLeave) {
    window.__dougaPipLeave = true;
    // 小窓を閉じたとき、本体が最小になっていると行き場が無くなる。
    // 画面側に知らせて、最小なら元に戻してもらう
    document.addEventListener('leavepictureinpicture', () => console.log('${LEFT}'), true);
  }

  if (window.__dougaPip) {
    // すでに入っている。秒数だけ入れ替えて、すぐ付け直す
    window.__dougaPip.step = STEP;
    window.__dougaPip.install();
    return 'ついた';
  }
  window.__dougaPip = { step: STEP, install };
  install();
  // サイトが自分の操作を付け直すと、こちらのものは消える。付け直し続ける
  setInterval(() => {
    try { install(); } catch (e) { /* 作りが変わっただけ。再生の邪魔はしない */ }
  }, 1000);
  return 'ついた';
})()`;
}


/**
 * くわしい操作を付けた、浮かせた窓。
 *
 * Chromium が作る普通の小窓には、再生／一時停止と前後の曲しか無い。
 * シークバーも n 秒送りも、そもそも置ける場所が無い（窓の中身は
 * Chromium が描くので、こちらからボタンを足せない）。
 *
 * もう一つの道が Document Picture-in-Picture で、こちらは中身が
 * ただの HTML なので、帯でも送りでも自分で置ける。映像は、ページから
 * この窓へ move して見せる（映ったまま動き続ける）。閉じたら元の場所へ戻す。
 *
 * 使えない所（古い Chromium、安全でない場所）では 'nodoc' を返す。
 * 呼ぶ側は、そのとき普通の小窓に切り替える。
 *
 * @param {number} seconds 送り・戻しの秒数
 */
function docScript(seconds) {
  const step = skipFrom({ pipSkipSeconds: seconds });
  return `(() => {
  if (!window.documentPictureInPicture) return Promise.resolve('nodoc');
  const STEP = ${step};
  const NEXT = ${JSON.stringify(NEXT_HINTS)};
  const PREV = ${JSON.stringify(PREV_HINTS)};
  const WORDS_NEXT = ${JSON.stringify(NEXT_WORDS)};
  const WORDS_PREV = ${JSON.stringify(PREV_WORDS)};
  const SKIP_ADS = ${JSON.stringify(AD_SKIP_HINTS)};

  const open = documentPictureInPicture.window;
  if (open && !open.closed) { open.close(); return Promise.resolve('closed'); }

  const all = Array.prototype.slice.call(document.querySelectorAll('video'));
  const usable = all.filter((v) => v.readyState > 0);
  const size = (v) => (v.clientWidth || 0) * (v.clientHeight || 0);
  usable.sort((a, b) => ((b.paused ? 0 : 1e9) + size(b)) - ((a.paused ? 0 : 1e9) + size(a)));
  const video = usable[0];
  if (!video) return Promise.resolve('none');

  const shown = (el) => {
    if (!el || el.disabled) return false;
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  };
  const byWord = (words) => {
    const list = Array.prototype.slice.call(
      document.querySelectorAll('button, a[href], [role=button]')
    );
    return list.find((el) => {
      if (!shown(el)) return false;
      const say = ((el.getAttribute('aria-label') || '') + ' ' + (el.title || '')).toLowerCase();
      return say.trim() ? words.some((w) => say.indexOf(w) >= 0) : false;
    }) || null;
  };
  const control = (hints, words) => {
    for (const sel of hints) {
      const el = document.querySelector(sel);
      if (shown(el)) return el;
    }
    return words.length ? byWord(words) : null;
  };

  const ratio = (video.videoWidth || 16) / (video.videoHeight || 9);
  const wide = 480;
  /*
   * 窓が出せない所では、約束が返ってこないことがある。待ち続けると
   * 「押したのに何も起きない」まま固まるので、時間を切って諦め、
   * 普通の小窓に切り替えてもらう。映像を動かすのは窓が出てからなので、
   * 諦めてもページはそのまま。
   */
  let gaveUp = false;
  const late = new Promise((ok) => setTimeout(() => { gaveUp = true; ok('nodoc'); }, ${OPEN_WAIT}));
  const asked = documentPictureInPicture
    .requestWindow({ width: wide, height: Math.round(wide / ratio) + 64 })
    .then((win) => {
      // 諦めた後で窓が出てきたら、そのまま閉じる。
      // 普通の小窓と二重になり、映像がどちらに居るのか分からなくなる
      if (gaveUp) { win.close(); return 'late'; }
      const d = win.document;
      // 戻す場所を覚えておく。閉じたら必ずここへ返す
      const home = video.parentElement;
      const after = video.nextSibling;

      const style = d.createElement('style');
      style.textContent = [
        'html,body{margin:0;height:100%;background:#000;color:#fff;',
        'font-family:system-ui,sans-serif;overflow:hidden}',
        '#wrap{height:100%;display:flex;flex-direction:column}',
        '#stage{flex:1;min-height:0;display:flex;align-items:center;justify-content:center}',
        '#stage video{width:100%;height:100%;object-fit:contain;background:#000}',
        '#bar{display:flex;align-items:center;gap:6px;padding:4px 8px;background:#111}',
        '#bar button{background:#222;color:#fff;border:1px solid #333;border-radius:6px;',
        'min-width:34px;height:26px;font-size:12px;cursor:pointer}',
        '#bar button:hover{background:#333}',
        '#bar button[hidden]{display:none}',
        '#seek{flex:1;min-width:40px;accent-color:#4f8cff}',
        '#time{font-size:11px;color:#bbb;white-space:nowrap}',
        '#ad{background:#b45309;border-color:#b45309}'
      ].join('');
      d.head.appendChild(style);

      const wrap = d.createElement('div');
      wrap.id = 'wrap';
      const stage = d.createElement('div');
      stage.id = 'stage';
      wrap.appendChild(stage);
      const bar = d.createElement('div');
      bar.id = 'bar';
      wrap.appendChild(bar);
      d.body.appendChild(wrap);

      const make = (text, title) => {
        const b = d.createElement('button');
        b.textContent = text;
        b.title = title;
        bar.appendChild(b);
        return b;
      };
      const prevBtn = make('|◀', '前の動画');
      const backBtn = make('◀◀', STEP + ' 秒もどす');
      const playBtn = make('▮▮', '再生 / 一時停止');
      const fwdBtn = make('▶▶', STEP + ' 秒すすむ');
      const nextBtn = make('▶|', '次の動画');
      const adBtn = make('広告スキップ', '流れている広告を飛ばす');
      adBtn.id = 'ad';
      const homeBtn = make('タブに戻る', 'この窓を閉じて、Douga を前に出す');

      const seek = d.createElement('input');
      seek.type = 'range';
      seek.id = 'seek';
      seek.min = '0';
      seek.max = '1000';
      seek.value = '0';
      bar.insertBefore(seek, prevBtn);
      const time = d.createElement('span');
      time.id = 'time';
      bar.appendChild(time);

      // 映像をこちらへ移す。元の場所には同じ高さの空きを残す
      const hold = d.createElement('div');
      stage.appendChild(video);

      const clock = (n) => {
        if (!isFinite(n) || n < 0) n = 0;
        const m = Math.floor(n / 60);
        const s2 = Math.floor(n % 60);
        return m + ':' + (s2 < 10 ? '0' : '') + s2;
      };
      let dragging = false;
      const live = () => !isFinite(video.duration) || video.duration <= 0;
      const paint = () => {
        playBtn.textContent = video.paused ? '▶' : '▮▮';
        if (live()) {
          seek.hidden = true;
          time.textContent = '配信中';
          return;
        }
        seek.hidden = false;
        if (!dragging) seek.value = String(Math.round((video.currentTime / video.duration) * 1000));
        time.textContent = clock(video.currentTime) + ' / ' + clock(video.duration);
      };
      const move = (by) => {
        const to = video.currentTime + by;
        const end = isFinite(video.duration) ? video.duration : to;
        video.currentTime = Math.max(0, Math.min(end, to));
      };
      seek.addEventListener('input', () => {
        dragging = true;
        if (!live()) time.textContent = clock((Number(seek.value) / 1000) * video.duration) + ' / ' + clock(video.duration);
      });
      seek.addEventListener('change', () => {
        dragging = false;
        if (!live()) video.currentTime = (Number(seek.value) / 1000) * video.duration;
      });
      backBtn.addEventListener('click', () => move(-STEP));
      fwdBtn.addEventListener('click', () => move(STEP));
      playBtn.addEventListener('click', () => {
        if (video.paused) video.play().catch(() => {});
        else video.pause();
      });
      const press = (hints, words) => {
        const el = control(hints, words);
        if (el) el.click();
      };
      prevBtn.addEventListener('click', () => press(PREV, WORDS_PREV));
      nextBtn.addEventListener('click', () => press(NEXT, WORDS_NEXT));
      adBtn.addEventListener('click', () => press(SKIP_ADS, []));
      homeBtn.addEventListener('click', () => {
        // 最小になっていても前に出してもらう。閉じるより先に言う
        console.log('${BACK}');
        win.close();
      });

      video.addEventListener('timeupdate', paint);
      video.addEventListener('play', paint);
      video.addEventListener('pause', paint);
      paint();

      // 前後と広告は、ページの作りが変わるたびに出たり消えたりする。
      // 押しても何も起きないボタンは出さない
      const watch = () => {
        prevBtn.hidden = !control(PREV, WORDS_PREV);
        nextBtn.hidden = !control(NEXT, WORDS_NEXT);
        adBtn.hidden = !control(SKIP_ADS, []);
      };
      watch();
      const timer = win.setInterval(watch, 500);

      win.addEventListener('pagehide', () => {
        win.clearInterval(timer);
        video.removeEventListener('timeupdate', paint);
        video.removeEventListener('play', paint);
        video.removeEventListener('pause', paint);
        if (home) home.insertBefore(video, after);
        if (hold.parentElement) hold.remove();
      });
      return 'ok';
    }, (e) => 'ng:' + ((e && e.message) || ''));
  return Promise.race([asked, late]);
})()`;
}

/** 浮かせる・戻すを同じ操作で行き来する */
const SCRIPT = `(() => {
  const done = (value) => (value && typeof value.then === 'function' ? value : Promise.resolve(value));
  // もう浮いていれば戻す
  if (document.pictureInPictureElement) {
    return done(document.exitPictureInPicture()).then(() => 'closed', () => 'closed');
  }
  const all = Array.prototype.slice.call(document.querySelectorAll('video'));
  // 断られると分かっているものと、まだ中身の無いものは外す
  const usable = all.filter((v) => !v.disablePictureInPicture && v.readyState > 0);
  // 動いているものを先に。同じなら大きいものを選ぶ
  const size = (v) => (v.clientWidth || 0) * (v.clientHeight || 0);
  const score = (v) => (v.paused ? 0 : 1000000000) + size(v);
  usable.sort((a, b) => score(b) - score(a));
  const best = usable[0];
  if (!best) return Promise.resolve('none');
  return done(best.requestPictureInPicture()).then(
    () => 'ok',
    (e) => 'ng:' + ((e && e.message) || '')
  );
})()`;

/** 返ってきた答えを、人に見せる言葉にする。何も言わないときは空 */
function noticeFor(result) {
  const text = String(result || '');
  if (text === 'none') return 'このページに、浮かせられる動画が見当たりません';
  if (text.startsWith('ng:')) return '浮かせられませんでした。一度再生してから、もう一度試してください';
  return '';
}

module.exports = {
  SCRIPT,
  DEFAULT_SKIP,
  NEXT_HINTS,
  PREV_HINTS,
  NEXT_WORDS,
  PREV_WORDS,
  AD_SKIP_HINTS,
  MARK,
  BACK,
  LEFT,
  BUTTON_MODES,
  DEFAULT_BUTTONS,
  OPEN_WAIT,
  buttonsFrom,
  skipFrom,
  controlScript,
  docScript,
  noticeFor
};
