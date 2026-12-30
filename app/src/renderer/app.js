'use strict';

const api = window.douga;

const state = {
  settings: null,
  info: null,
  /** 直近の解析で使った Cookie ファイル。ジョブ投入時に引き継ぐ */
  cookieFile: null,
  headers: {},
  capture: null,
  playlist: null,
  probeId: null,
  jobs: new Map()
};

const $ = (id) => document.getElementById(id);

/** 実行中とみなす状態。中止できて、削除はできない */
const ACTIVE_STATUSES = ['queued', 'downloading', 'processing', 'enhancing'];

const uuid = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;

/* ---------------- 表示ユーティリティ ---------------- */

function formatBytes(bytes) {
  if (bytes == null || !Number.isFinite(bytes)) return '–';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatDuration(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return '';
  const s = Math.floor(seconds % 60);
  const m = Math.floor((seconds / 60) % 60);
  const h = Math.floor(seconds / 3600);
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function formatLabel(f) {
  const parts = [];
  if (f.height) parts.push(`${f.height}p${f.fps && f.fps > 30 ? Math.round(f.fps) : ''}`);
  else if (f.kind === 'audio') parts.push('音声');
  // HDR は解像度と同じくらい見た目に効くので目立たせる
  if (f.dynamicRange && f.dynamicRange !== 'SDR') parts.push(f.dynamicRange);
  if (f.ext) parts.push(f.ext);
  if (f.vcodec) parts.push(f.vcodec.split('.')[0]);
  if (f.kind === 'video') parts.push('映像のみ（音声を自動結合）');
  if (f.audioChannels && f.audioChannels > 2) parts.push(`${f.audioChannels}ch`);
  if (f.abr) parts.push(`${Math.round(f.abr)}kbps`);
  if (f.filesize) parts.push(formatBytes(f.filesize));
  if (f.note && !parts.includes(f.note)) parts.push(f.note);
  return parts.filter(Boolean).join(' · ');
}

function classifyUrl(url) {
  if (/\.m3u8(\?|$)/i.test(url)) return { tag: 'HLS', cls: 'hls' };
  if (/\.mpd(\?|$)/i.test(url)) return { tag: 'DASH', cls: 'dash' };
  if (/\.(mp4|webm|mkv|mov|m4v|flv|avi)(\?|$)/i.test(url)) return { tag: '直リンク', cls: 'file' };
  if (/\.(m4a|mp3|aac|opus|ogg)(\?|$)/i.test(url)) return { tag: '音声', cls: 'file' };
  return { tag: 'その他', cls: '' };
}

/* ---------------- タブ ---------------- */

$('tabs').addEventListener('click', (event) => {
  const tab = event.target.closest('.tab');
  if (!tab) return;
  showTab(tab.dataset.tab);
});

function showTab(name) {
  // ブラウザから離れるなら、出したままの小窓を閉じる。
  // 映しているページを動かしっぱなしにしない
  if (name !== 'browse') hideTabCard();
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('is-active', t.dataset.tab === name));
  document
    .querySelectorAll('.panel')
    .forEach((p) => p.classList.toggle('is-active', p.dataset.panel === name));
}

/* ---------------- 解析 ---------------- */

/**
 * 同じものを前に落としていたら知らせる。
 * 止めはしない。別の画質で取り直したいこともある。
 */
async function showDuplicateNote(url) {
  const note = $('duplicate-note');
  note.hidden = true;
  if (!url) return;
  const previous = await api.jobs.findPrevious(url);
  if (!previous) return;

  const when = previous.finishedAt
    ? new Date(previous.finishedAt).toLocaleDateString('ja-JP')
    : null;
  note.innerHTML = '';
  note.appendChild(
    textNode(
      'span',
      `これは${when ? ` ${when} に` : '以前'}取り込んでいます。` +
        (previous.exists ? '' : '（保存先には見当たりません）')
    )
  );
  if (previous.exists && previous.filePath) {
    const open = textNode('button', 'その場所を開く', 'small ghost');
    open.addEventListener('click', () => api.shell.showItem(previous.filePath));
    note.appendChild(open);
  }
  note.hidden = false;
}

$('probe-btn').addEventListener('click', () => probe($('url-input').value.trim()));

/* ---------------- まとめて追加 ---------------- */

/**
 * 複数の URL を順に取り込む。
 *
 * 1 本ずつ貼って押すのは手間なので、まとめて渡せるようにする。
 * 画質は選ばせず最高画質にする。選ばせるなら 1 本ずつと変わらない。
 */
function parseBulk(text) {
  return [
    ...new Set(
      String(text || '')
        .split(/[\s,]+/)
        .map((line) => line.trim())
        .filter((line) => /^https?:\/\//i.test(line))
    )
  ];
}

$('bulk-open').addEventListener('click', () => {
  const box = $('bulk-box');
  box.hidden = !box.hidden;
  if (!box.hidden) $('bulk-text').focus();
});

$('bulk-close').addEventListener('click', () => {
  $('bulk-box').hidden = true;
});

$('bulk-run').addEventListener('click', async (event) => {
  const urls = parseBulk($('bulk-text').value);
  const status = $('bulk-status');
  if (!urls.length) {
    status.textContent = 'URL が見つかりません。';
    return;
  }

  const button = event.currentTarget;
  button.disabled = true;
  let added = 0;
  const failed = [];

  for (const [index, url] of urls.entries()) {
    status.textContent = `${index + 1} / ${urls.length} 件目を解析中…`;
    try {
      await probe(url);
      if (!state.info) {
        failed.push(url);
        continue;
      }
      // 画質は選ばせない。最高画質で取り込む
      await api.jobs.add({
        url: state.info.url,
        pageUrl: url,
        title: state.info.title,
        titleSource: state.info.titleSource || null,
        source: state.info.source || null,
        cookieHeader: state.info.cookieHeader || null,
        thumbnail: state.info.thumbnail,
        duration: state.info.duration,
        formats: state.info.formats,
        formatId: null,
        mode: 'best',
        audioFormat: $('audio-select').value,
        subtitles: $('opt-subs').checked,
        thumbnailEmbed: $('opt-thumb').checked,
        qualityLabel: '最高画質',
        headers: state.headers,
        cookieFile: state.cookieFile
      });
      added++;
    } catch {
      failed.push(url);
    }
  }

  button.disabled = false;
  status.textContent =
    `${added} 件を追加しました。` + (failed.length ? `${failed.length} 件は解析できませんでした。` : '');
  if (added) {
    $('bulk-text').value = failed.join('\n');
    showTab('queue');
  }
});

$('queue-filter').addEventListener('input', applyQueueFilter);

/**
 * 解析できなかったページをアプリ内ブラウザで開く。
 *
 * 年齢確認や同意の画面で止められているサイトは、一度ここで通せば
 * その印（Cookie）が残り、次からは URL を貼るだけで取得できる。
 */
$('open-in-browser').addEventListener('click', () => {
  const target = state.lastFailedUrl || $('url-input').value.trim();
  if (!target) return;
  showTab('browse');
  const tab = createTab({ url: target }) || activeTab;
  if (tab) {
    // 再生して配信 URL が現れたら、こちらで拾って解析まで進める。
    // 手で「取り込む」を押させると、せっかく見つけても取りこぼす
    tab.autoCapture = true;
    navigateBrowse(target);
  }
});
$('url-input').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') probe($('url-input').value.trim());
});
$('probe-cancel').addEventListener('click', () => {
  if (state.probeId) api.engine.cancelProbe(state.probeId);
});

async function probe(url, extra = {}) {
  if (!url) return;
  $('url-input').value = url;
  $('probe-error').hidden = true;
  $('probe-fallback').hidden = true;
  $('open-in-browser').hidden = true;
  $('result').hidden = true;
  $('playlist').hidden = true;
  setProbing(true);

  state.probeId = uuid();
  state.headers = extra.headers || {};
  // 保存先の分け方に使う。解析の途中でマニフェストへ落ちても、
  // 元のページで分けたい
  state.probedUrl = url;

  // 取り込み経路から渡されていなければ、アプリ内ブラウザが持っている
  // Cookie を自動で使う。年齢確認だけ通してあるサイトは、
  // ログインしていなくてもこれで取得できる
  let cookieList = extra.cookies;
  let cookieSource = extra.cookieSource || 'extension';
  if (!cookieList) {
    cookieSource = 'browser';
    try {
      cookieList = await api.browse.cookies([url]);
    } catch {
      cookieList = [];
    }
  }

  const response = await api.engine.probe({
    id: state.probeId,
    url,
    headers: state.headers,
    cookies: cookieList || [],
    // Cookie の出どころ。アプリ内ブラウザの分は、外部からの受け取り設定とは別扱い
    cookieSource,
    // ページを解析できないサイトでは、これらへ自動で切り替わる
    candidates: extra.candidates || [],
    // マニフェストへ落ちたときに使うタイトル・サムネ・尺
    meta: extra.meta || null
  });
  setProbing(false);
  state.probeId = null;

  if (!response.ok) {
    $('probe-error').textContent = response.error;
    $('probe-error').hidden = false;
    // 年齢確認やログインで弾かれている場合、一度ブラウザで開けば通ることが多い
    state.lastFailedUrl = url;
    $('open-in-browser').hidden = false;
    renderAttempts(response.attempts);
    return;
  }

  state.cookieFile = response.cookieFile || null;

  // 前に落としていないか。溜まるほど「これ前に落としたかも」が起きる
  showDuplicateNote(state.probedUrl).catch(() => {});

  // ページ URL 以外に切り替わった場合は、何を使ったのか黙らずに伝える
  if (response.usedUrl && response.usedUrl !== url) {
    $('probe-fallback').textContent =
      `このページは直接解析できなかったため、検出されたストリームを使いました: ${response.usedUrl}`;
    $('probe-fallback').hidden = false;
  }

  if (response.info.kind === 'playlist') {
    renderPlaylist(response.info);
    return;
  }
  renderVideo(response.info);
}

/** 全部失敗したとき、何をどう試したのかを見せる */
function renderAttempts(attempts) {
  if (!attempts || attempts.length < 2) return;
  const lines = attempts.map((a) => `・${a.url}\n　→ ${a.error}`).join('\n');
  $('probe-fallback').textContent = `試した URL:\n${lines}`;
  $('probe-fallback').hidden = false;
}

function setProbing(on) {
  $('probe-btn').disabled = on;
  $('probe-btn').textContent = on ? '解析中…' : '解析';
  $('probe-cancel').hidden = !on;
  $('url-input').disabled = on;
}

function renderVideo(info) {
  state.info = info;

  // 保存名は打ち直せる。元の題も覚えておき、変えられたかを見分ける
  $('result-title').value = info.title || '';
  state.originalTitle = info.title || '';
  const sub = [];
  if (info.uploader) sub.push(info.uploader);
  if (info.duration) sub.push(formatDuration(info.duration));
  if (info.extractor) sub.push(info.extractor);
  if (info.isLive) sub.push('ライブ配信');
  $('result-sub').textContent = sub.join(' · ');

  const thumb = $('result-thumb');
  if (info.thumbnail) {
    thumb.src = info.thumbnail;
    thumb.hidden = false;
  } else {
    thumb.hidden = true;
    thumb.removeAttribute('src');
  }

  const select = $('format-select');
  select.innerHTML = '';
  for (const f of info.formats) {
    const option = document.createElement('option');
    option.value = f.id;
    option.textContent = formatLabel(f);
    select.appendChild(option);
  }

  if (info.formats.length === 0) {
    $('probe-error').textContent =
      'ダウンロード可能な形式が見つかりませんでした。DRM で保護されているか、対応していない配信方式の可能性があります。';
    $('probe-error').hidden = false;
  }

  $('save-to').textContent = `保存先: ${state.settings.downloadDir}`;
  $('result').hidden = false;
  syncModeFields();
}

/** プレイリストの1件をキューに積む。まとめて追加でも使う */
function addPlaylistEntry(entry) {
  api.jobs.add({
    url: entry.url,
    title: entry.title,
    duration: entry.duration,
    mode: 'best',
    qualityLabel: '最高画質',
    headers: state.headers,
    cookieFile: state.cookieFile
  });
}

function renderPlaylist(info) {
  state.playlist = info;
  $('playlist-title').textContent = info.title;
  $('playlist-sub').textContent = `${info.entries.length} 件の動画`;
  $('playlist-add-all').textContent = `すべて（${info.entries.length} 件）をキューに追加`;
  const list = $('playlist-list');
  list.innerHTML = '';
  for (const entry of info.entries) {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = entry.title;
    const time = document.createElement('span');
    time.className = 'tag';
    time.textContent = formatDuration(entry.duration) || '–';
    const open = document.createElement('button');
    open.className = 'small ghost';
    open.textContent = '解析';
    open.addEventListener('click', () => probe(entry.url, { headers: state.headers }));
    const add = document.createElement('button');
    add.className = 'small primary';
    add.textContent = '追加';
    add.addEventListener('click', () => {
      addPlaylistEntry(entry);
      showTab('queue');
    });
    li.append(label, time, open, add);
    list.appendChild(li);
  }
  $('playlist').hidden = false;
}

$('playlist-add-all').addEventListener('click', () => {
  if (!state.playlist) return;
  for (const entry of state.playlist.entries) addPlaylistEntry(entry);
  // 全件で同じ Cookie を使い回したので、ここで解析側の参照を手放す
  state.cookieFile = null;
  showTab('queue');
});

$('mode-select').addEventListener('change', syncModeFields);

function syncModeFields() {
  const mode = $('mode-select').value;
  $('format-field').hidden = mode !== 'format';
  $('audio-field').hidden = mode !== 'audio';
}

$('add-btn').addEventListener('click', () => {
  if (!state.info) return;
  const mode = $('mode-select').value;
  const formatId = mode === 'format' ? $('format-select').value : null;
  const chosen = state.info.formats.find((f) => f.id === formatId);

  // 打ち直されていれば、その名前で保存する
  const typed = $('result-title').value.trim();
  const edited = typed && typed !== state.originalTitle;

  api.jobs.add({
    url: state.info.url,
    pageUrl: state.probedUrl || state.info.url,
    title: edited ? typed : state.info.title,
    titleSource: edited ? 'user' : state.info.titleSource || null,
    // 'hls' なら ffmpeg 経路で取得する
    source: state.info.source || null,
    cookieHeader: state.info.cookieHeader || null,
    thumbnail: state.info.thumbnail,
    duration: state.info.duration,
    formats: state.info.formats,
    formatId,
    mode: mode === 'format' ? 'format' : mode,
    audioFormat: $('audio-select').value,
    subtitles: $('opt-subs').checked,
    thumbnailEmbed: $('opt-thumb').checked,
    qualityLabel: chosen ? formatLabel(chosen) : mode === 'audio' ? '音声のみ' : '最高画質',
    headers: state.headers,
    cookieFile: state.cookieFile
  });
  // Cookie ファイルはジョブに引き継いだので、解析側の参照は手放す
  state.cookieFile = null;
  showTab('queue');
});

/* ---------------- 拡張機能からの受信 ---------------- */

api.bridge.onCapture((capture) => {
  state.capture = capture;
  const headers = capture.headers || {};

  $('captured-page').textContent = capture.pageTitle
    ? `${capture.pageTitle} — ${capture.pageUrl}`
    : capture.pageUrl;

  const list = $('candidate-list');
  list.innerHTML = '';
  for (const candidate of capture.candidates || []) {
    const li = document.createElement('li');
    const main = document.createElement('div');
    main.className = 'cand-main';
    const name = document.createElement('strong');
    name.textContent = candidate.label || candidate.url;
    const url = document.createElement('code');
    url.textContent = candidate.url;
    main.append(name, url);

    const info = classifyUrl(candidate.url);
    const tag = document.createElement('span');
    tag.className = `tag ${info.cls}`;
    tag.textContent = info.tag;

    const button = document.createElement('button');
    button.className = 'small ghost';
    button.textContent = '解析';
    button.addEventListener('click', () =>
      probe(candidate.url, { headers, cookies: capture.cookies, meta: capture.meta })
    );

    li.append(main, tag, button);
    list.appendChild(li);
  }
  $('captured').hidden = !(capture.candidates && capture.candidates.length);

  showTab('download');
  const target = capture.target || capture.pageUrl;
  if (target) {
    probe(target, {
      headers,
      cookies: capture.cookies,
      candidates: capture.candidates,
      meta: capture.meta
    });
  }
});

/* ---------------- キュー ---------------- */

/**
 * 10 秒だけ高画質化して、元と処理後を書き出す。
 * 効果が分かりにくいので、全体を待つ前に見比べられるようにする。
 */
async function runSample(job, button) {
  const source = job.sourcePath || job.filePath;
  button.disabled = true;
  button.textContent = '作成中…';
  try {
    const result = await api.postprocess.sample({ filePath: source, duration: job.duration });
    if (!result.ok) {
      button.textContent = '10秒お試し';
      alert(result.error);
      return;
    }
    // 2 本できているので、フォルダを開いて見比べてもらう
    await api.shell.showItem(result.processed);
  } catch (err) {
    alert(err.message);
  } finally {
    button.disabled = false;
    button.textContent = '10秒お試し';
  }
}

/**
 * キューの絞り込み。
 * 履歴が溜まると目当てのものを探せなくなるので、題名と URL で絞る。
 */
function applyQueueFilter() {
  const needle = $('queue-filter').value.trim().toLowerCase();
  let shown = 0;
  for (const job of state.jobs.values()) {
    const li = document.getElementById(`job-${job.id}`);
    if (!li) continue;
    const hit =
      !needle ||
      (job.title || '').toLowerCase().includes(needle) ||
      (job.url || '').toLowerCase().includes(needle);
    li.hidden = !hit;
    if (hit) shown++;
  }
  const empty = $('queue-empty');
  if (empty) empty.hidden = shown > 0 || state.jobs.size === 0;
}

/** 状態の呼び名。キューの一覧と札で食い違わないよう 1 か所に置く */
function statusLabel(status) {
  return (
    {
      queued: '待機中',
      downloading: 'ダウンロード中',
      processing: '変換中',
      enhancing: '高画質化中',
      completed: '完了',
      error: 'エラー',
      canceled: 'キャンセル',
      interrupted: '中断（アプリ終了）'
    }[status] || status
  );
}

function renderJob(job) {
  let li = document.getElementById(`job-${job.id}`);
  if (!li) {
    li = document.createElement('li');
    li.id = `job-${job.id}`;
    li.className = 'job';
    $('job-list').prepend(li);
  }
  li.className = `job is-${job.status}`;
  // 絞り込み中に新しいものが現れても、条件から外れていれば出さない
  if ($('queue-filter').value.trim()) applyQueueFilter();

  const statusText = statusLabel(job.status);

  const details = [statusText];
  if (job.qualityLabel) details.push(job.qualityLabel);
  if (job.status === 'enhancing') {
    details.push(`${job.progress.toFixed(1)}%`);
    if (job.encodeSpeed) details.push(job.encodeSpeed);
  }
  if (job.status === 'downloading') {
    if (job.total) details.push(`${formatBytes(job.downloaded)} / ${formatBytes(job.total)}`);
    else if (job.downloaded) details.push(formatBytes(job.downloaded));
    if (job.speed) details.push(`${formatBytes(job.speed)}/s`);
    if (job.eta) details.push(`残り ${formatDuration(job.eta)}`);
  }
  if (job.status === 'completed' && job.filePath) details.push(job.filePath);

  li.innerHTML = '';

  const top = document.createElement('div');
  top.className = 'job-top';

  const meta = document.createElement('div');
  meta.style.minWidth = '0';
  meta.style.flex = '1';
  const title = document.createElement('div');
  title.className = 'job-title';
  title.textContent = job.title;
  title.title = job.url;
  const sub = document.createElement('div');
  sub.className = 'job-sub';
  sub.textContent = details.join(' · ');
  meta.append(title, sub);

  const actions = document.createElement('div');
  actions.className = 'job-actions';
  const addButton = (label, handler, cls = 'small ghost') => {
    const button = document.createElement('button');
    button.className = cls;
    button.textContent = label;
    button.addEventListener('click', handler);
    actions.appendChild(button);
  };

  if (ACTIVE_STATUSES.includes(job.status)) {
    addButton('中止', () => api.jobs.cancel(job.id));
  }
  if (['error', 'canceled', 'interrupted'].includes(job.status)) {
    addButton('再試行', () => api.jobs.retry(job.id));
  }
  if (job.status === 'completed' && job.filePath) {
    addButton('再生', () => api.shell.openPath(job.filePath), 'small primary');
    addButton('フォルダを開く', () => api.shell.showItem(job.filePath));
    // 後処理で別ファイルを作った場合、元ファイルにも辿れるようにする
    if (job.sourcePath) {
      addButton('元ファイル', () => api.shell.openPath(job.sourcePath));
    }
    // 音声だけのものからは作れない
    if (!/\.(m4a|mp3|aac|opus|ogg|flac|wav)$/i.test(job.filePath)) {
      addButton('GIF にする', () => window.makeGif(job.filePath));
      /* ===== 編集 ここから ===== */
      addButton('編集', () => window.openInEditor(job.filePath));
      /* ===== 編集 ここまで ===== */
    }
    // 高画質化は数時間かかることがある。効くかどうかを先に短く試せるように
    addButton('10秒お試し', (event) => runSample(job, event.currentTarget));
    /* ===== GIF切り出し ここから ===== */
    // 名前はタブと分ける。どちらも「GIF」だと、どちらに行くのか分からない
    if (gifClipState.on) addButton('GIF切り出し', () => openGifClip(job).catch(() => {}));
    /* ===== GIF切り出し ここまで ===== */
  }
  if (!ACTIVE_STATUSES.includes(job.status)) {
    addButton('削除', () => api.jobs.remove(job.id));
  }

  top.append(meta, actions);
  li.appendChild(top);

  const progress = document.createElement('div');
  progress.className = 'progress';
  const fill = document.createElement('div');
  fill.className = 'progress-fill';
  fill.style.width = `${Math.max(0, Math.min(100, job.progress || 0))}%`;
  progress.appendChild(fill);
  li.appendChild(progress);

  // 後処理の失敗はダウンロード自体の失敗ではないので、
  // エラーにはせず警告として出す（元ファイルは残っている）
  if (job.postProcessError) {
    const warn = document.createElement('div');
    warn.className = 'job-warn';
    warn.textContent = `高画質化に失敗しました（動画は保存済みです）: ${job.postProcessError}`;
    li.appendChild(warn);
  }

  if (job.error) {
    const error = document.createElement('div');
    error.className = 'job-error';
    error.textContent = job.error;
    li.appendChild(error);
  }
}

function refreshQueueBadge() {
  const active = [...state.jobs.values()].filter((j) =>
    ACTIVE_STATUSES.includes(j.status)
  ).length;
  const badge = $('queue-badge');
  badge.textContent = String(active);
  badge.hidden = active === 0;
  $('queue-empty').hidden = state.jobs.size > 0;

  // 前回終了時に走っていたジョブがあるときだけ再開ボタンを出す
  const interrupted = [...state.jobs.values()].filter((j) => j.status === 'interrupted').length;
  const resume = $('resume-interrupted');
  resume.hidden = interrupted === 0;
  resume.textContent = `中断した ${interrupted} 件を再開`;
}

api.jobs.onUpdate((job) => {
  state.jobs.set(job.id, job);
  renderJob(job);
  refreshQueueBadge();
});

api.jobs.onRemoved((id) => {
  state.jobs.delete(id);
  const li = document.getElementById(`job-${id}`);
  if (li) li.remove();
  refreshQueueBadge();
});

$('clear-finished').addEventListener('click', async () => {
  await api.jobs.clearFinished();
});

$('resume-interrupted').addEventListener('click', async () => {
  await api.jobs.resumeInterrupted();
});

/* ---------------- 設定 ---------------- */

async function loadSettings() {
  state.settings = await api.settings.get();
  const s = state.settings;
  $('download-dir').textContent = s.downloadDir;
  $('max-concurrent').value = s.maxConcurrent;
  $('concurrent-fragments').value = s.concurrentFragments;
  $('container-select').value = s.container;
  $('quality-preset').value = s.qualityPreset;
  $('max-height').value = String(s.maxHeight || 0);
  $('extra-args').value = s.extraArgs || '';
  $('post-process').value = s.postProcess;
  $('post-encoder').value = s.postEncoder;
  $('post-crf').value = s.postCrf;
  $('post-custom').value = s.postProcessCustom || '';
  $('keep-original').checked = s.keepOriginalAfterEnhance !== false;
  renderPostNote();
  $('limit-rate').value = s.limitRate || '';
  $('notify-complete').checked = s.notifyOnComplete !== false;

  const patterns = api.settings.folderPatterns();
  const select = $('folder-pattern');
  if (!select.options.length) {
    for (const item of patterns) {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = item.label;
      select.appendChild(option);
    }
  }
  select.value = s.folderPattern || '';
  $('sort-by-kind').checked = s.sortByKind !== false;
  renderKindFolders(s.kindFolders || {}, s.sortByKind !== false);
  refreshOrganizeUndo();

  $('bridge-port').value = s.bridgePort;
  $('bridge-enabled').checked = s.bridgeEnabled;
  $('accept-cookies').checked = s.acceptCookies;
  $('update-auto').checked = s.autoUpdateCheck !== false;
  $('update-auto-apply').checked = s.autoUpdateApply !== false;
  $('github-token').value = s.githubToken || '';
  $('keep-versions').value = s.keepVersions === undefined ? 3 : s.keepVersions;
  $('open-at-login').checked = !!s.openAtLogin;
  $('watch-clipboard').checked = s.watchClipboard !== false;
  $('max-tabs').value = api.browse.tabLimitClamp(s.maxBrowseTabs);
  $('browse-home-page').value = s.browseHomePage === undefined ? '' : s.browseHomePage;
  $('search-url').value = s.searchUrl || '';
  $('block-ads').checked = s.blockAds !== false;
  $('save-passwords').checked = s.savePasswords !== false;
  $('restore-tabs').checked = s.restoreTabs === true;
  $('show-bookmark-bar').checked = s.showBookmarkBar !== false;
  $('focus-new-tab').checked = s.focusNewTab === true;
  fillTabModes(api.browse.tabMode(s));
  fillTopSizes(api.settings.topSize(s));
  applyTopSize(api.settings.topSize(s));
  applyTabOrder(s.tabOrder);
  arrangeState.layout = s.panelLayout || {};
  applyAllLayouts();
  $('pip-skip').value = api.browse.pipSkip(s);
  browseState.pipSkip = api.browse.pipSkip(s);
  browseState.pipMode = api.browse.pipMode(s);
  fillPipModes(browseState.pipMode);
  fillSplit(s);
  fillCrawl(s);
  fillPipButtons(api.browse.pipButtons(s));
  browseState.pipButtons = api.browse.pipButtons(s);
  $('tab-preview').checked = s.tabPreview !== false;
  $('tab-preview-live').checked = s.tabPreviewLive !== false;
  $('tab-preview-loads').checked = s.tabPreviewLoads === true;
  $('history-remove-all').checked = s.historyRemoveAll === true;
  /* ===== GIF切り出し ここから ===== */
  $('gifclip-on').checked = s.gifClip !== false;
  applyGifClip(s.gifClip !== false);
  /* ===== GIF切り出し ここまで ===== */
  $('home-cards-on').checked = s.homeCards !== false;
  $('danmaku').checked = s.danmaku === true;
  $('danmaku-seconds').value = s.danmakuSeconds ?? 8;
  $('danmaku-size').value = s.danmakuFontSize ?? 24;
  $('danmaku-lanes').value = s.danmakuLanes ?? 10;
  $('danmaku-opacity').value = s.danmakuOpacity ?? 0.85;
  markDanmaku(s.danmaku === true);
  $('adblock-extra').value = s.adBlockExtra || '';
  browseState.searchUrl = s.searchUrl || browseState.searchUrl;
  $('use-aria2').checked = s.useAria2 !== false;
  // トークンが要る状況でだけ開いておく
  $('update-token-box').open = !!s.githubToken;
  renderClients(s.pairedClients);
}

function renderClients(clients) {
  const list = $('client-list');
  list.innerHTML = '';
  if (!clients || !clients.length) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = '接続済みの拡張機能はありません。';
    list.appendChild(li);
    return;
  }
  for (const client of clients) {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.style.flex = '1';
    label.textContent = client.name;
    const origin = document.createElement('code');
    origin.textContent = client.origin;
    const remove = document.createElement('button');
    remove.className = 'small ghost danger';
    remove.textContent = '解除';
    remove.addEventListener('click', async () => {
      await api.bridge.unpair(client.origin);
      await loadSettings();
    });
    li.append(label, origin, remove);
    list.appendChild(li);
  }
}

$('choose-dir').addEventListener('click', async () => {
  const dir = await api.settings.chooseDir();
  if (dir) await loadSettings();
});

$('open-dir').addEventListener('click', () => api.shell.openPath(state.settings.downloadDir));

for (const [id, key, cast] of [
  ['max-concurrent', 'maxConcurrent', Number],
  ['concurrent-fragments', 'concurrentFragments', Number],
  ['container-select', 'container', String],
  ['quality-preset', 'qualityPreset', String],
  ['max-height', 'maxHeight', Number],
  ['extra-args', 'extraArgs', String],
  ['post-process', 'postProcess', String],
  ['post-encoder', 'postEncoder', String],
  ['post-crf', 'postCrf', Number],
  ['post-custom', 'postProcessCustom', String],
  ['bridge-port', 'bridgePort', Number]
]) {
  $(id).addEventListener('change', async (event) => {
    await api.settings.set({ [key]: cast(event.target.value) });
    await loadSettings();
  });
}

$('bridge-enabled').addEventListener('change', async (event) => {
  await api.settings.set({ bridgeEnabled: event.target.checked });
  await loadSettings();
});

$('limit-rate').addEventListener('change', async (event) => {
  await api.settings.set({ limitRate: event.target.value.trim() });
});

$('folder-pattern').addEventListener('change', async (event) => {
  await api.settings.set({ folderPattern: event.target.value });
});

$('sort-by-kind').addEventListener('change', async (event) => {
  const on = event.target.checked;
  $('kind-folders').hidden = !on;
  await api.settings.set({ sortByKind: on });
});

$('notify-complete').addEventListener('change', async (event) => {
  await api.settings.set({ notifyOnComplete: event.target.checked });
});

$('accept-cookies').addEventListener('change', async (event) => {
  await api.settings.set({ acceptCookies: event.target.checked });
});

$('regen-token').addEventListener('click', async () => {
  await api.bridge.regenerateToken();
  await loadSettings();
});

/* ---------------- バイナリ ---------------- */

/** 後処理プリセットの一覧を main から取り、選択肢を作る */
async function loadPostPresets() {
  const presets = await api.postprocess.presets();
  const select = $('post-process');
  select.innerHTML = '';
  for (const preset of presets) {
    const option = document.createElement('option');
    option.value = preset.id;
    option.textContent = preset.label;
    select.appendChild(option);
  }
}

function renderPostNote() {
  const preset = $('post-process').value;
  const custom = $('post-custom').value.trim();
  const note = $('post-note');
  if (custom) {
    note.textContent = 'カスタムフィルタが指定されているため、プリセットは無視されます。';
    return;
  }
  // 容量の話は見落とされやすいので、ここで明示する
  const keep = $('keep-original').checked;
  const space = keep
    ? '元ファイルも残すので、保存先の使用量はおよそ倍になります。'
    : '元ファイルは成功後に消すので、残るのは 1 本だけです。やり直すには取り直しが要ります。';

  note.textContent =
    preset === 'none'
      ? '後処理は行いません。ダウンロードしたファイルがそのまま残ります。'
      : `別名で書き出します。動画の長さによっては数十分かかります。${space}`;
}

$('keep-original').addEventListener('change', async (event) => {
  await api.settings.set({ keepOriginalAfterEnhance: event.target.checked });
  renderPostNote();
});

$('post-process').addEventListener('change', renderPostNote);
$('post-custom').addEventListener('input', renderPostNote);

async function refreshBinaries() {
  const status = await api.binaries.status();

  // 任意のもの。無くても動くので、未検出でも赤くしない
  for (const which of ['realesrgan', 'aria2c']) {
    const item = status[which] || { ok: false, path: null };
    $(`${which}-status`).textContent = item.ok ? '検出済み' : '未検出（任意）';
    $(`${which}-status`).className = `status ${item.ok ? 'ok' : ''}`;
    $(`${which}-path`).textContent = item.path || '';
  }

  for (const which of ['ytdlp', 'ffmpeg']) {
    const item = status[which];
    const badge = $(`${which}-status`);
    badge.textContent = item.ok ? `OK（${item.version || '不明'}）` : '未検出';
    badge.className = `status ${item.ok ? 'ok' : 'ng'}`;
    $(`${which}-path`).textContent = item.path || '';
  }
  return status;
}

document.querySelectorAll('[data-install]').forEach((button) => {
  button.addEventListener('click', async () => {
    const which = button.dataset.install;
    button.disabled = true;
    $('install-progress').hidden = false;
    $('install-progress').textContent = `${which} を取得しています…`;
    try {
      await api.binaries.install(which);
      $('install-progress').textContent = `${which} のインストールが完了しました。`;
    } catch (err) {
      $('install-progress').textContent = `インストールに失敗しました: ${err.message}`;
    } finally {
      button.disabled = false;
      await refreshBinaries();
    }
  });
});

document.querySelectorAll('[data-choose]').forEach((button) => {
  button.addEventListener('click', async () => {
    const chosen = await api.settings.chooseBinary(button.dataset.choose);
    if (chosen) await refreshBinaries();
  });
});

api.binaries.onProgress((p) => {
  if (p.stage === 'ffmpeg-extract') {
    $('install-progress').textContent = 'ffmpeg を展開しています…';
    return;
  }
  const pct = p.total ? ` (${Math.round((p.received / p.total) * 100)}%)` : '';
  $('install-progress').textContent = `${p.stage} をダウンロード中${pct}`;
});

/* ---------------- 連携状態 ---------------- */

function renderBridgeStatus(status) {
  const dot = $('bridge-dot');
  const label = $('bridge-label');
  dot.className = 'dot';
  if (status.error) {
    dot.classList.add('is-error');
    label.textContent = '連携エラー';
    $('bridge-error').textContent = status.error;
    $('bridge-error').hidden = false;
    return;
  }
  $('bridge-error').hidden = true;
  if (!status.running) {
    label.textContent = '連携オフ';
    return;
  }
  dot.classList.add('is-on');
  const count = (status.pairedClients || []).length;
  label.textContent = count ? `拡張機能 ${count} 件と接続` : `ポート ${status.port} で待機中`;
}

api.bridge.onStatus(renderBridgeStatus);
api.bridge.onPaired(async () => {
  await loadSettings();
  renderBridgeStatus(await api.bridge.status());
});

/* ---------------- 起動 ---------------- */

(async function init() {
  await initBrowse();
  await loadPostPresets();
  await loadSettings();
  await refreshBinaries();
  renderBridgeStatus(await api.bridge.status());
  for (const job of await api.jobs.list()) {
    state.jobs.set(job.id, job);
    renderJob(job);
  }
  refreshQueueBadge();
  showWhatsNew().catch(() => {});
  renderPasswords().catch(() => {});
  initHome().catch(() => {});
})();

/* ---------------- 内蔵ブラウザ ---------------- */

/**
 * 拡張機能を入れずに動画を見つけるための経路。
 *
 * Electron は Chromium なので、アプリの中にブラウザを持てば
 * 配信 URL の盗聴・Cookie の取得・ページ情報の読み取りが自前でできる。
 * ここでログインした情報は、普段使いのブラウザとは別に保存される。
 */
const browseState = {
  metaScript: null,
  // タブ数の上限。0 なら無制限（既定）
  maxTabs: 0,
  homePage: 'https://www.google.com',
  searchUrl: 'https://www.google.com/search?q=%s',
  showBookmarkBar: true,
  restoreTabs: false,
  focusNewTab: false,
  tabMode: 'muted',
  tabPreview: true,
  tabPreviewLive: true,
  tabPreviewLoads: false,
  pipSkip: 10,
  // 浮かせ方。'small'（Chromium の小窓）/ 'mini'（Douga を小さくして手前に）
  pipMode: 'small',
  // いまミニ窓か
  mini: false,
  // 画面の分け方と、分けているときの音
  splitLayout: 'one',
  splitSound: 'focus',
  // どの枠に何を入れているか（タブの id。空きは null）
  panes: [],
  // 境目の位置。分け方ごとに { x, y }
  splitSizes: {},
  pipButtons: 'seek'
};

/**
 * 開いているタブ。
 *
 * 同じ区画の webview は通信の監視を共有するので、どのタブの通信かは
 * webContents の id でしか見分けられない。アプリ側もその id で
 * 候補を仕分けているため、タブごとに id を控えておく。
 */
const browseTabs = [];
let activeTab = null;

function browseHost() {
  return $('browse-host');
}

/** 今見えているタブの webview。まだ無ければ null */
function browseView() {
  return activeTab ? activeTab.view : null;
}

/**
 * 新しい webview を作る。
 *
 * partition は DOM に入れる前に指定する必要がある。入れた後では
 * 読み込みが始まっていて無視され、監視もログイン保存も効かなくなる。
 */
function makeWebview(partition, url) {
  const view = document.createElement('webview');
  view.setAttribute('partition', partition);
  view.setAttribute('allowpopups', '');
  // 最初の移動先は src で渡す。
  // DOM に入れた直後の webview はまだ読み込みの準備ができておらず、
  // loadURL() を呼んでも黙って無視される（白紙のままになる）。
  // src は属性なので、準備ができ次第そこへ移動してくれる。
  view.setAttribute('src', url || 'about:blank');
  return view;
}

/** タブに付ける番号。使い回さない（閉じたタブの番号が復活すると取り違える） */
let nextTabId = 1;

function createTab({ url = null, view = null, focus = true } = {}) {
  if (!api.browse.canOpenTab(browseTabs.length, browseState.maxTabs)) return null;

  const first = $('browse-view');
  const partition = first ? first.getAttribute('partition') : 'persist:douga-browse';
  // 白紙から始めると何をすればよいか分かりにくいので、最初のページを決めておく
  const target = url === null ? browseState.homePage : url;

  // 裏で開くタブの扱い。
  //
  // そのまま読み込むと、見てもいないのに動画が鳴り出す。かといって
  // 読み込まないと題が分からず、タブに出せるのが「youtube.com」だけになる。
  // 既定は「音を消して読み込む」。
  const plan = api.browse.tabPlan(browseState.tabMode, focus);
  const later = !plan.load && !!target;

  const element = view || makeWebview(partition, later ? null : target);
  if (!view) browseHost().appendChild(element);

  const tab = {
    // 枠の割り当てに使う札。並びが変わっても指し続けられるよう、番号で持つ
    id: nextTabId++,
    view: element,
    wcId: null,
    title: '新しいタブ',
    url: '',
    candidates: [],
    loginBlock: null,
    // DRM で守られているページか。外しはしないが、見分けて理由は出す
    drm: null,
    // 読み込みの準備ができたか。できる前に行き先を入れても黙って捨てられる
    ready: false,
    // まだ行っていない行き先。準備ができて、表に出たときにここへ行く。
    //
    // HTML に書いてある 1 枚目は、about:blank を読み込んでいる最中に
    // 渡されるので、その場で src を入れても効かない。前回のタブを
    // 開き直したとき、1 枚目だけ白紙のままになっていた。
    waiting: later || view ? target : null,
    // こちらで消した音か。利用者が自分で消した音は戻さない
    autoMuted: plan.muted,
    // いま押さえているか。押さえるかどうかは設定を見て、そのつど決める。
    // 作ったときに決めてしまうと、表で開いたタブが裏へ回っても止まらない
    holding: false
  };
  browseTabs.push(tab);
  tab.url = target || '';
  if (tab.waiting) tab.title = labelFor(target);
  wireTab(tab);
  // 裏で開くときは、タブの列に増えるだけ。読んでいる画面は動かさない
  if (focus) activateTab(tab);
  else renderTabs();
  return tab;
}

function wireTab(tab) {
  const view = tab.view;

  /*
   * 浮かせた窓からの合図を拾う。
   *
   * 窓を閉じたとき、本体が最小になっていると行き場が無くなる。
   * ページの中から画面へ直に話す道は無いので、印の付いた一行を
   * console に出してもらい、ここでそれだけを拾う。
   * できるのは窓を前に出すことだけなので、ページに持たせる力は小さい。
   */
  view.addEventListener('console-message', (event) => {
    const said = String(event.message || '');
    // DRM で守られていると分かったら、押す前に伝える
    const guarded = api.browse.drmLine(said);
    if (guarded) {
      // 実際に流れ始めたほうが確かなので、そちらで上書きする
      if (!tab.drm || (tab.drm.how === 'ask' && guarded.how === 'play')) tab.drm = guarded;
      if (tab === activeTab) {
        renderBrowseStatus();
        renderPickKinds();
        renderPickList();
      }
      return;
    }
    // 分けているとき、枠を押したらそれを聞く枠にする
    if (said.startsWith(api.browse.splitMark())) {
      if (browseState.splitLayout !== 'one' && tab !== activeTab) activateTab(tab);
      return;
    }
    if (!said.startsWith(api.browse.pipMark())) return;
    // 「タブに戻る」は必ず前に出す。閉じただけなら、最小のときだけ戻す
    api.window.toFront({ always: said === api.browse.pipBack() });
  });

  // 前回見ていた位置に戻す。1 回だけ、その URL のときだけ
  view.addEventListener('did-finish-load', () => {
    const back = tab.restore;
    if (!back) return;
    tab.restore = null;
    if (back.url !== tab.url) return;
    if (!back.scrollY && !back.mediaTime) return;
    view.executeJavaScript(restorePositionScript(back.scrollY, back.mediaTime)).catch(() => {});
  });

  // id はアタッチ後でないと取れない
  view.addEventListener('dom-ready', () => {
    try {
      tab.wcId = view.getWebContentsId();
    } catch {
      /* 取れなければ仕分けできないが、表示自体は動く */
    }
    tab.ready = true;
    // 裏で読み込むタブは音を消す。見てもいない動画が鳴り出さないように
    if (tab.autoMuted) setMuted(tab, true);
    // 音を消しても動画は流れ続ける。裏にいる間は再生そのものを押さえる
    holdMedia(tab);
    // 準備ができるのを待っていた行き先があれば、ここで行く
    if (tab === activeTab) goWaiting(tab);
    // DRM の見張りを置く。鍵には触れず、尋ねに行ったことだけ見る。
    // 外せるようにはしない。押す前に「取り込めない」と出すためのもの。
    // 移動すればページごと消えるが、次の dom-ready でまた置く
    run(tab, api.browse.drmScript());
  });

  view.addEventListener('did-start-navigation', (event) => {
    if (!event.isMainFrame) return;
    tab.url = event.url;
    tab.candidates = [];
    // 別の場所へ行ったら、控えの絵も聞いた中身も古い
    tab.shot = '';
    tab.summary = null;
    // Google などは埋め込みブラウザからのログインを拒否する。
    // 何も出ないとアプリの不具合に見えるので、理由をその場で伝える
    tab.loginBlock = api.browse.loginBlock(event.url);
    // 別のページへ行ったら、DRM の見立ても古い
    tab.drm = null;
    api.browse.reset({ id: tab.wcId, url: event.url });
    if (tab === activeTab) {
      syncUrlBar();
      renderBrowseStatus();
    }
  });

  const syncUrl = () => {
    try {
      tab.url = view.getURL();
    } catch {
      /* 読み込み前は取れない */
    }
    if (tab === activeTab) {
      syncUrlBar();
      refreshStar();
    }
  };

  // 移動すると、ページに置いた見張りごと消える。読み込むたびに置き直す
  view.addEventListener('did-finish-load', () => holdMedia(tab));

  view.addEventListener('did-navigate', () => {
    // 履歴に残す。題は後から分かるので、分かった時点で書き戻す
    api.browse.visit({ url: tab.url, title: tab.title });
    rememberSession();
  });
  view.addEventListener('did-navigate', syncUrl);
  view.addEventListener('did-navigate-in-page', syncUrl);

  view.addEventListener('page-title-updated', (event) => {
    tab.title = event.title || tab.title;
    api.browse.setPage({ id: tab.wcId, url: tab.url, title: event.title });
    api.browse.titleKnown({ url: tab.url, title: event.title });
    renderTabs();
  });
}

/** 行き先から、タブに出す短い名前を作る */
function labelFor(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || url;
  } catch {
    return url;
  }
}

/**
 * 待っていた行き先へ行く。
 *
 * 準備ができる前に src を入れても黙って捨てられるので、
 * 準備ができるまでは行き先を持ったまま待つ。
 */
function goWaiting(tab, evenIfHidden = false) {
  if (!tab || !tab.waiting || !tab.ready) return;
  if (!evenIfHidden && tab !== activeTab) return;
  const target = tab.waiting;
  tab.waiting = null;
  // 裏のまま読み込むときは音を消す。小窓を覗いただけで鳴り出さないように。
  // 表に出したときに戻すので、こちらで消した印も付ける
  if (tab !== activeTab) {
    tab.autoMuted = true;
    setMuted(tab, true);
  }
  tab.view.src = target;
}

/** 音を消す・戻す。準備前に呼ぶと例外になるので包む */
function setMuted(tab, muted) {
  try {
    tab.view.setAudioMuted(muted);
  } catch {
    /* まだ受け付けない。表に出すときにもう一度試みる */
  }
}

/**
 * いま見えているタブの絵を控える。
 *
 * 隠した後では撮れない（描かれていない）ので、隠す直前に撮る。
 * 小窓にはこれを出す。一度も開いていないタブには絵が無い。
 */
function keepShot(tab) {
  if (!tab || !tab.view || tab.waiting) return;
  try {
    tab.view
      .capturePage()
      .then((image) => {
        if (image && !image.isEmpty()) tab.shot = image.resize({ width: 240 }).toDataURL();
      })
      .catch(() => {});
  } catch {
    /* 撮れなくても、題と行き先は出せる */
  }
}

/**
 * 裏のタブの動画を、動かさないでおく。
 *
 * 音を消しても流れ続ける。通信も CPU も使い続けるし、いざ開くと途中から
 * 始まる。表に出しているタブと、小窓を覗いているタブは押さえない。
 */
function holdMedia(tab) {
  if (!tab || !tab.ready || tab.waiting) return;
  if (tab === activeTab || tab === peekTab) return;
  // 設定はそのつど見る。作ったときの決め方に縛られない
  if (api.browse.tabPlan(browseState.tabMode, false).hold !== true) return;
  run(tab, api.browse.holdScript());
  tab.holding = true;
}

/** 押さえていたものを放す。こちらで止めたものだけ動く */
function releaseMedia(tab) {
  if (!tab || !tab.holding) return;
  tab.holding = false;
  run(tab, api.browse.releaseScript());
}

/** ページの中で文を動かす。読み込み前や、閉じた後は何もしない */
function run(tab, script) {
  try {
    const got = tab.view.executeJavaScript(script);
    if (got && typeof got.catch === 'function') got.catch(() => {});
  } catch {
    /* まだ受け付けない。次の読み込みでもう一度置く */
  }
}

/**
 * ページ自身に、何が載っているかを聞く。
 *
 * 一度も表に出していないタブには控えの絵が無い。隠れている間は描かれて
 * いないので、撮ることもできない。代わりに、ページが外向けに出している
 * 絵と説明をもらう。サイトごとの決め事は持たず、出していなければ
 * 何も出さないだけ。
 */
function askSummary(tab, done) {
  if (!tab || !tab.view || !tab.ready || tab.waiting || tab.asking) return;
  tab.asking = true;
  const at = tab.url;
  const give = (raw) => {
    tab.asking = false;
    // 聞いている間に別の場所へ行っていたら、その答えは古い
    if (tab.url !== at) return;
    tab.summary = api.browse.cleanSummary(raw);
    if (done) done();
  };
  try {
    tab.view.executeJavaScript(api.browse.summaryScript()).then(give).catch(() => give(null));
  } catch {
    // まだ受け付けない。題と行き先だけ出す
    tab.asking = false;
  }
}

/* ---------------- タブの小窓 ---------------- */

let cardTimer = null;
// いま小窓に出しているタブ。遅れて届いた答えを取り違えないように
let cardTab = null;
// いま小窓に映しているタブ。その webview を小窓の上へ移している
let peekTab = null;

function hideTabCard() {
  if (cardTimer) clearTimeout(cardTimer);
  cardTimer = null;
  cardTab = null;
  endPeek();
  $('tab-card').hidden = true;
}

/** 小窓の中で動かす幅。狭いまま映すと、携帯向けの見た目になってしまう */
const PEEK_WIDTH = 1100;

/**
 * ページそのものを小窓に映す。
 *
 * webview を別の場所へ入れ直すと中身が作り直されてしまうので、
 * 元の場所に置いたまま、見た目の位置と大きさだけ小窓に合わせる。
 * 小さく映すために、中では広い幅で動かして、縮めて見せる。
 */
function showPeek(tab) {
  const slot = $('tab-card-live');
  slot.hidden = false;
  const at = slot.getBoundingClientRect();
  if (!at.width) {
    slot.hidden = true;
    return false;
  }
  const scale = at.width / PEEK_WIDTH;
  const view = tab.view;
  view.hidden = false;
  view.classList.add('is-peek');
  view.style.width = `${PEEK_WIDTH}px`;
  view.style.height = `${Math.round(at.height / scale)}px`;
  view.style.left = `${at.left}px`;
  view.style.top = `${at.top}px`;
  view.style.transform = `scale(${scale})`;
  peekTab = tab;
  // 映している間は動かす。音は消したまま
  releaseMedia(tab);
  return true;
}

/** 映すのをやめて、元の置き方に戻す */
function endPeek() {
  $('tab-card-live').hidden = true;
  const tab = peekTab;
  peekTab = null;
  if (!tab) return;
  const view = tab.view;
  view.classList.remove('is-peek');
  // こちらで入れた分だけ消す。webview が自分で持っている指定は触らない
  for (const name of ['width', 'height', 'left', 'top', 'transform']) {
    view.style.removeProperty(name);
  }
  view.hidden = tab !== activeTab;
  // 裏へ戻るので、また押さえる
  holdMedia(tab);
}

/** 標準を合わせてから少し待って出す。すっと通り過ぎただけでは出さない */
function planTabCard(tab, element) {
  if (!browseState.tabPreview || tab === activeTab) return;
  if (cardTimer) clearTimeout(cardTimer);
  cardTimer = setTimeout(() => {
    cardTimer = null;
    showTabCard(tab, element);
  }, api.browse.previewDelay());
}

function showTabCard(tab, element) {
  if (!browseState.tabPreview || !browseTabs.includes(tab)) return;
  const card = api.browse.previewCard(tab, {
    loadWhileLooking: browseState.tabPreviewLoads,
    live: browseState.tabPreviewLive
  });

  cardTab = tab;
  // 前に映していたタブがあれば、先に戻す
  if (peekTab && peekTab !== tab) endPeek();
  $('tab-card-title').textContent = card.title;
  $('tab-card-place').textContent = card.place;
  $('tab-card-text').textContent = card.text;
  $('tab-card-text').hidden = !card.text;
  $('tab-card-note').textContent = card.note;
  $('tab-card-note').hidden = !card.note;
  const shot = $('tab-card-shot');
  shot.hidden = card.live || !card.shot;
  shot.classList.toggle('from-page', card.shotFromPage);
  // 読めない絵を渡されたときに、前のタブの絵が残らないようにする
  shot.onerror = () => {
    shot.hidden = true;
  };
  shot.src = card.shot || '';

  const box = $('tab-card');
  box.hidden = false;
  // タブの真下に出す。画面の右から出ないように押し戻す
  const at = element.getBoundingClientRect();
  const room = document.documentElement.clientWidth - box.offsetWidth - 8;
  box.style.left = `${Math.max(8, Math.min(at.left, room))}px`;
  box.style.top = `${at.bottom + 4}px`;

  // ページそのものを映す。場所は小窓を出した後でないと決まらない
  if (card.live) {
    if (!showPeek(tab)) shot.hidden = !card.shot;
  } else {
    $('tab-card-live').hidden = true;
  }

  // 控えの絵が無いときは、ページに中身を聞いて、返事が来たら出し直す
  if (card.ask) {
    askSummary(tab, () => {
      if (!$('tab-card').hidden && cardTab === tab) showTabCard(tab, element);
    });
  }

  // 見ている間に読み込む設定なら、ここで読み込む
  if (card.load) {
    goWaiting(tab, true);
    // 読み込めたら題が変わる。少し待って出し直す
    setTimeout(() => {
      if (!$('tab-card').hidden && cardTab === tab) showTabCard(tab, element);
    }, 1200);
  }
}

function activateTab(tab) {
  if (activeTab && activeTab !== tab) keepShot(activeTab);
  hideTabCard();
  activeTab = tab;
  // 開かれるまで待っていたタブは、ここで初めて読み込む
  goWaiting(tab);
  // 表に出したタブは、押さえていた動画を動かす
  releaseMedia(tab);
  // こちらで消した音は、表に出したら戻す
  if (tab && tab.autoMuted) {
    tab.autoMuted = false;
    setMuted(tab, false);
  }
  applySplit();
  renderTabs();
  syncUrlBar();
  renderBrowseStatus();
  refreshStar();
}

function closeTab(tab) {
  const index = browseTabs.indexOf(tab);
  if (index < 0) return;
  // 最後の 1 枚は閉じない。閉じると操作できなくなる
  if (browseTabs.length === 1) {
    navigateBrowse('about:blank');
    return;
  }
  if (tab.wcId != null) api.browse.forget(tab.wcId);
  tab.view.remove();
  browseTabs.splice(index, 1);
  activateTab(browseTabs[Math.min(index, browseTabs.length - 1)]);
  rememberSession();
}

function renderTabs() {
  const bar = $('browse-tabs');
  // 札は作り直されるので、札だけに任せると「外れた」を取りこぼす。
  // 列ごと出たときにも必ず閉じるよう、列そのものにも付けておく（1 回だけ）
  if (!bar.dataset.cardWired) {
    bar.dataset.cardWired = '1';
    bar.addEventListener('mouseleave', hideTabCard);
  }
  for (const node of [...bar.querySelectorAll('.browse-tab')]) node.remove();

  const add = $('browse-newtab');
  browseTabs.forEach((tab, index) => {
    const item = document.createElement('div');
    item.className = `browse-tab${tab === activeTab ? ' is-active' : ''}`;
    // 並べ替え。Ctrl+1〜9 の番号もこの並びに従う
    wireDrag(item, index, async (from, to) => {
      const [moved] = browseTabs.splice(from, 1);
      browseTabs.splice(to, 0, moved);
      renderTabs();
      rememberSession();
    });

    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = tab.title || '新しいタブ';
    label.addEventListener('click', () => activateTab(tab));
    item.appendChild(label);

    item.addEventListener('mouseenter', () => planTabCard(tab, item));
    item.addEventListener('mouseleave', hideTabCard);

    const close = document.createElement('button');
    close.className = 'close';
    close.textContent = '×';
    close.title = 'タブを閉じる';
    close.addEventListener('click', (event) => {
      event.stopPropagation();
      closeTab(tab);
    });
    item.appendChild(close);

    bar.insertBefore(item, add);
  });
  add.disabled = !api.browse.canOpenTab(browseTabs.length, browseState.maxTabs);
  // ミニ窓では、いま何を見ているかが題でしか分からない
  if (browseState.mini) $('mini-title').textContent = (activeTab && activeTab.title) || '';
  // タブが多くなると列からはみ出す。今見ているタブは必ず見えるようにする
  const here = bar.querySelector('.browse-tab.is-active');
  if (here && here.scrollIntoView) here.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function syncUrlBar() {
  const url = activeTab ? activeTab.url : '';
  if (url && url !== 'about:blank') $('browse-url').value = url;
  else if (activeTab) $('browse-url').value = '';
}

async function initBrowse() {
  const first = $('browse-view');

  // 区画は HTML 側で指定済み。ここで代入しても webview は既に読み込みを
  // 始めており、無視される（以前それで検出もログイン保存も効いていなかった）。
  // 取り違えが起きていないかだけ確かめる
  const expected = await api.browse.partition();
  if (first.getAttribute('partition') !== expected) {
    console.error(
      `ブラウザの区画が一致しません（HTML: ${first.getAttribute('partition')} / アプリ: ${expected}）。` +
        '動画の検出とログイン状態の保存が効きません。'
    );
  }

  browseState.metaScript = await api.browse.metaScript();
  try {
    const cfg = await api.settings.get();
    browseState.maxTabs = api.browse.tabLimit(cfg);
    if (cfg.browseHomePage !== undefined) browseState.homePage = cfg.browseHomePage;
    if (cfg.searchUrl) browseState.searchUrl = cfg.searchUrl;
    browseState.showBookmarkBar = cfg.showBookmarkBar !== false;
    browseState.focusNewTab = cfg.focusNewTab === true;
    browseState.tabMode = api.browse.tabMode(cfg);
    browseState.tabPreview = cfg.tabPreview !== false;
    browseState.pipSkip = api.browse.pipSkip(cfg);
    browseState.pipMode = api.browse.pipMode(cfg);
    browseState.splitLayout = api.browse.splitLayout(cfg);
    browseState.splitSound = api.browse.splitSound(cfg);
    browseState.splitSizes = cfg.splitSizes || {};
    browseState.crawlPages = api.browse.crawlPages(cfg);
    browseState.crawlRobots = api.browse.crawlRobots(cfg);
    fillCrawl(cfg);
    browseState.pipButtons = api.browse.pipButtons(cfg);
    browseState.tabPreviewLive = cfg.tabPreviewLive !== false;
    browseState.tabPreviewLoads = cfg.tabPreviewLoads === true;
    browseState.restoreTabs = cfg.restoreTabs === true;
  } catch {
    /* 既定のままでよい */
  }

  // 前回のタブ。設定が切れていれば主処理が null を返す
  let previous = null;
  try {
    previous = await api.browse.lastSession();
  } catch {
    /* 出せなければ最初のページから始める */
  }

  if (previous && previous.tabs.length) {
    // HTML に最初から貼ってある 1 枚を 1 つめのタブに充てる
    const firstTab = createTab({ view: first, url: previous.tabs[0].url });
    if (firstTab) firstTab.restore = previous.tabs[0];
    // 2 枚目から先は裏。開かれるまで読み込まないので、起動のたびに
    // 全部のページへ行くことにはならない
    // 上限が無ければ、覚えている分だけ開き直す
    for (const entry of previous.tabs.slice(1, browseState.maxTabs || undefined)) {
      const made = createTab({ url: entry.url, focus: false });
      if (made) made.restore = entry;
    }
    const back = browseTabs[previous.activeIndex];
    if (back) activateTab(back);
  } else {
    createTab({ view: first });
  }

  renderBookmarkBar().catch(() => {});

  // 見ている位置は黙って変わる。移動したときだけ控えると、
  // 同じページを見続けた分がまるごと抜ける
  setInterval(() => {
    if (!browseState.restoreTabs) return;
    if (!document.querySelector('.panel[data-panel="browse"]').classList.contains('is-active')) return;
    rememberSession();
  }, 20000);

  // 候補は随時増えるので、定期的に取り直す
  setInterval(async () => {
    if (!document.querySelector('.panel[data-panel="browse"]').classList.contains('is-active')) {
      return;
    }
    if (!activeTab) return;
    const state = await api.browse.state(activeTab.wcId);
    activeTab.candidates = state.candidates || [];
    // 解析に失敗してここへ送られてきた場合は、見つかり次第そのまま進める
    if (activeTab.autoCapture && activeTab.candidates.some((c) => !c.noise)) {
      activeTab.autoCapture = false;
      captureCurrentTab();
      return;
    }
    if (typeof state.blocked === 'number') {
      $('adblock-count').textContent = state.blocked
        ? `これまでに ${state.blocked} 件の広告・計測を止めました。`
        : '';
    }
    renderBrowseStatus();
  }, 1000);
}

let noticeTimer = null;

/** ブラウザの下の行に、少しの間だけ言葉を出す */
function sayInBrowse(text) {
  if (!text) return;
  const status = $('browse-status');
  status.textContent = text;
  status.classList.remove('is-ready');
  status.classList.add('is-warn');
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    noticeTimer = null;
    renderBrowseStatus();
  }, 4000);
}

/**
 * いま見ている動画を浮かせる。もう浮いていれば戻す。
 *
 * 窓そのものは Chromium が作る。他のソフトの上に残るので、
 * 別のことをしながら見られる。裏に回しても止めない。
 */
/**
 * 動画を浮かせる。
 *
 * 道は 2 つある。
 *
 * 小窓   … Chromium が作る、他のアプリの上に出る小さな窓。中身は
 *          Chromium が描くので、こちらから足せるのは Media Session で
 *          決められたものだけ（シークバーは、そもそも作られていない）。
 * ミニ窓 … Douga 自体を小さくして、常に手前に出す。映しているのは
 *          ページそのものなので、そのサイトの操作がそのまま使える。
 *
 * 窓の中身を自分で描ける道（Document Picture-in-Picture）は使わない。
 * アプリ内ブラウザの中から呼ぶと、ページごと落ちる（shared/pip.js を見よ）。
 */
function popOut() {
  if (browseState.pipMode === 'mini') {
    setMini(!browseState.mini);
    return;
  }
  const tab = activeTab;
  if (!tab || !tab.ready) return;
  // 先に、浮かせた窓に出す送り・戻しのボタンを用意しておく
  tab.view
    .executeJavaScript(api.browse.pipControls(browseState.pipSkip, browseState.pipButtons))
    .catch(() => {});
  // 第 2 引数は「人が押した」印。これが無いと Chromium に断られる
  tab.view
    .executeJavaScript(api.browse.pipScript(), true)
    .then((got) => sayInBrowse(api.browse.pipNotice(got)))
    .catch(() => sayInBrowse(api.browse.pipNotice('ng:')));
}

/**
 * 画面を分けて、同時に見る。
 *
 * 映すのはタブそのもの（webview）なので、そのサイトの操作は
 * そのまま使える。入れ物で包み直すと webview は読み込み直しになるため、
 * 札は包まず、同じ枡に重ねて置く。
 */
function applySplit() {
  const host = browseHost();
  const layout = browseState.splitLayout;
  const room = api.browse.splitPanes(layout);
  host.classList.toggle('is-split', room > 1);
  for (const one of api.browse.splitLayouts()) {
    host.classList.toggle(`split-${one.id}`, one.id === layout && room > 1);
  }

  applySizes();
  if (room <= 1) {
    for (const other of browseTabs) {
      other.view.hidden = other !== activeTab;
      other.view.style.removeProperty('grid-area');
      other.view.classList.remove('is-loud');
      // 裏に回ったタブは、また押さえる
      if (other !== activeTab) holdMedia(other);
    }
    renderPaneTags([]);
    renderGrips();
    return;
  }

  const have = browseTabs.map((one) => one.id);
  browseState.panes = api.browse.splitFill(
    browseState.panes,
    have,
    activeTab ? activeTab.id : null,
    layout
  );
  const panes = browseState.panes;
  const quiet = api.browse.splitMuted(
    panes,
    activeTab ? activeTab.id : null,
    browseState.splitSound
  );

  for (const tab of browseTabs) {
    const at = panes.indexOf(tab.id);
    tab.view.hidden = at < 0;
    if (at < 0) {
      tab.view.style.removeProperty('grid-area');
      tab.view.classList.remove('is-loud');
      holdMedia(tab);
      continue;
    }
    tab.view.style.gridArea = `p${at + 1}`;
    // どれを聞いているかが、枠を見ただけで分かるようにする
    tab.view.classList.toggle('is-loud', tab === activeTab);
    // 出しているものは動かす。止めたままでは並べる意味がない
    goWaiting(tab);
    releaseMedia(tab);
    // 枠を押したら、こちらを選ぶ
    if (tab.ready) run(tab, api.browse.splitScript());
    const silent = quiet.includes(tab.id);
    if (silent !== !!tab.autoMuted || silent) {
      tab.autoMuted = silent;
      setMuted(tab, silent);
    }
  }
  renderPaneTags(panes);
  renderGrips();
}

/** 覚えている境目の位置を、いまの形に当てる */
function applySizes() {
  const host = browseHost();
  const now = api.browse.splitSizes({ splitSizes: browseState.splitSizes }, browseState.splitLayout);
  for (const knob of ['x', 'y']) {
    if (now[knob] === undefined) host.style.removeProperty(`--split-${knob}`);
    else host.style.setProperty(`--split-${knob}`, `${(now[knob] * 100).toFixed(2)}%`);
  }
  return now;
}

/**
 * 境目をつまんで、枠の大きさを変える。
 *
 * つまんでいる間は webview の上に透明な板を敷く。敷かないと、
 * 指がページの上に入った途端に動きがページへ吸われて、境目が
 * 置いていかれる。
 */
function renderGrips() {
  const host = browseHost();
  for (const old of [...host.querySelectorAll('.pane-grip')]) old.remove();
  const knobs = api.browse.splitKnobs(browseState.splitLayout);
  for (const knob of knobs) {
    const grip = document.createElement('div');
    grip.className = `pane-grip pane-grip-${knob}`;
    grip.title = '引いて枠の大きさを変える（二度押しで半々に戻る）';
    grip.addEventListener('pointerdown', (event) => startGrip(event, knob));
    grip.addEventListener('dblclick', () => saveSize(knob, api.browse.splitSizes({}, browseState.splitLayout)[knob]));
    host.appendChild(grip);
  }
}

function startGrip(event, knob) {
  event.preventDefault();
  const host = browseHost();
  const shield = document.createElement('div');
  shield.className = 'pane-shield';
  shield.style.cursor = knob === 'x' ? 'col-resize' : 'row-resize';
  host.appendChild(shield);

  const move = (step) => {
    const at = host.getBoundingClientRect();
    const raw = knob === 'x'
      ? (step.clientX - at.left) / (at.width || 1)
      : (step.clientY - at.top) / (at.height || 1);
    const value = api.browse.splitClamp(raw);
    host.style.setProperty(`--split-${knob}`, `${(value * 100).toFixed(2)}%`);
    return value;
  };
  let value = move(event);

  const onMove = (step) => {
    value = move(step);
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    shield.remove();
    saveSize(knob, value);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

async function saveSize(knob, value) {
  browseState.splitSizes = api.browse.splitWithSize(
    { splitSizes: browseState.splitSizes },
    browseState.splitLayout,
    knob,
    value
  );
  applySizes();
  await api.settings.set({ splitSizes: browseState.splitSizes });
}

/** 枠の上に出す、小さな見出し。どれを聞いているかが分かるようにする */
function renderPaneTags(panes) {
  const host = browseHost();
  for (const old of [...host.querySelectorAll('.pane-tag')]) old.remove();
  if (!panes.length) return;
  panes.forEach((id, at) => {
    const tab = browseTabs.find((one) => one.id === id);
    const tag = document.createElement('div');
    tag.className = `pane-tag${tab && tab === activeTab ? ' is-loud' : ''}`;
    tag.style.gridArea = `p${at + 1}`;
    const name = document.createElement('span');
    name.className = 'pane-name';
    name.textContent = tab ? tab.title || '新しいタブ' : '（空き）';
    tag.appendChild(name);
    if (tab) {
      const pick = document.createElement('button');
      pick.className = 'ghost small';
      pick.textContent = tab === activeTab ? '♪' : '♪にする';
      pick.title = 'この枠の音を出す';
      pick.addEventListener('click', () => activateTab(tab));
      tag.appendChild(pick);
    }
    host.appendChild(tag);
  });
}

/** 分け方を変える */
async function setSplit(layout) {
  browseState.splitLayout = api.browse.splitLayout({ splitLayout: layout });
  $('split-layout').value = browseState.splitLayout;
  applySplit();
  renderTabs();
  await api.settings.set({ splitLayout: browseState.splitLayout });
}

/**
 * ミニ窓にする・戻す。
 *
 * 画面からは、見ているページだけを残して他を引っ込める。
 * 窓の大きさと「常に手前」は主処理が受け持つ。
 */
function setMini(on) {
  const want = !!on;
  if (want && !activeTab) return;
  browseState.mini = want;
  document.body.classList.toggle('is-mini', want);
  $('mini-bar').hidden = !want;
  if (want) {
    showTab('browse');
    $('mini-title').textContent = (activeTab && activeTab.title) || '';
  }
  api.window.mini(want).catch(() => {});
}

function renderBrowseStatus() {
  const candidates = activeTab ? activeTab.candidates : [];
  const usable = candidates.filter((c) => !c.noise).length;
  const status = $('browse-status');

  // DRM で守られていることは、件数より先に伝える。
  // 待たされた挙句に「失敗しました」と出るのがいちばん困る
  if (activeTab && activeTab.drm) {
    status.textContent = api.browse.drmNote(activeTab.drm);
    status.classList.remove('is-ready');
    status.classList.add('is-warn');
    return;
  }

  // ログインできない理由は、動画の件数より先に伝える
  if (activeTab && activeTab.loginBlock) {
    status.textContent = activeTab.loginBlock.note;
    status.classList.remove('is-ready');
    status.classList.add('is-warn');
    return;
  }
  status.classList.remove('is-warn');

  if (activeTab && activeTab.autoCapture && usable === 0) {
    status.textContent =
      '動画を再生してください。配信 URL が見つかり次第、自動で取り込んで解析に進みます。';
    status.classList.remove('is-ready');
    return;
  }

  if (usable > 0) {
    status.textContent = `動画を ${usable} 件見つけました。「この動画を取り込む」を押すとダウンロードへ進みます。`;
    status.classList.add('is-ready');
  } else {
    status.textContent =
      'ここで動画を再生すると、配信 URL を自動で見つけます。ログインが必要なサイトは、この中でログインしてください。';
    status.classList.remove('is-ready');
  }
}

function navigateBrowse(input) {
  const view = browseView();
  if (!view) return;
  // URL に見えなければ検索として扱う。判断は共通の処理に任せる
  const target = api.browse.resolveNavigation(input, browseState.searchUrl);
  if (!target) return;
  try {
    view.loadURL(target);
  } catch {
    // 読み込みの準備ができる前に押された場合。属性なら受け付けてくれる
    view.src = target;
  }
}

/**
 * ブラウザの中でファイルのリンクを押したときの進み具合。
 * 押して無反応だと壊れているようにしか見えないので、必ず何か出す。
 */
api.browse.onDownload((info) => {
  if (!info) return;
  const node = $('browse-download');
  node.hidden = false;
  node.classList.remove('error');

  if (info.state === 'completed') {
    node.textContent = `保存しました: ${info.name}`;
    // 片付けないと次の保存と混ざって見える
    setTimeout(() => {
      if (node.textContent.includes(info.name)) node.hidden = true;
    }, 8000);
    return;
  }
  if (info.state === 'cancelled' || info.state === 'interrupted') {
    node.classList.add('error');
    node.textContent = `保存できませんでした: ${info.name}`;
    return;
  }
  if (info.state === 'started') {
    node.textContent = `保存中: ${info.name}`;
    return;
  }
  const percent = info.total ? Math.floor((info.received / info.total) * 100) : null;
  node.textContent =
    percent === null
      ? `保存中: ${info.name}`
      : `保存中: ${info.name} — ${percent}%`;
});

/* ---------------- ブックマークと履歴 ---------------- */

async function refreshStar() {
  const url = activeTab ? activeTab.url : '';
  const marked = url ? await api.browse.isBookmarked(url) : false;
  const star = $('browse-star');
  star.textContent = marked ? '★' : '☆';
  star.title = marked ? 'ブックマークから外す (Ctrl+D)' : 'ブックマークに入れる (Ctrl+D)';
}

/** 'history' か 'bookmarks' */
let panelMode = null;

async function openBrowsePanel(mode) {
  // 同じものをもう一度押したら閉じる
  if (panelMode === mode) return closeBrowsePanel();
  panelMode = mode;
  $('browse-panel').hidden = false;
  $('browse-panel-title').textContent = mode === 'history' ? '履歴' : 'ブックマーク';
  $('browse-panel-clear').hidden = mode !== 'history';
  $('browse-panel-search').value = '';
  await renderBrowsePanel();
}

function closeBrowsePanel() {
  panelMode = null;
  $('browse-panel').hidden = true;
}

async function renderBrowsePanel() {
  if (!panelMode) return;
  const query = $('browse-panel-search').value.trim();
  const entries =
    panelMode === 'history'
      ? await api.browse.history({ query, limit: 300 })
      : (await api.browse.bookmarks()).filter((item) => {
          if (!query) return true;
          const needle = query.toLowerCase();
          return (
            item.url.toLowerCase().includes(needle) ||
            (item.title || '').toLowerCase().includes(needle)
          );
        });

  const list = $('browse-panel-list');
  list.innerHTML = '';
  if (!entries.length) {
    list.appendChild(textNode('li', panelMode === 'history' ? '履歴はありません。' : 'ブックマークはありません。', 'muted'));
    return;
  }

  entries.forEach((entry, index) => {
    const item = document.createElement('li');
    // ブックマークは並び順そのものが利用者の付けた意味なので動かせる。
    // 履歴は時刻の順で、動かしても意味を成さない
    if (panelMode === 'bookmarks') {
      wireDrag(item, index, (from, to) => moveBookmarkTo(entries, from, to));
    }

    const box = document.createElement('div');
    box.appendChild(textNode('strong', entry.title || entry.url, 'entry-title'));
    box.appendChild(textNode('span', entry.url, 'muted entry-url'));
    box.title = `${entry.url}\n（Ctrl＋クリック・中ボタンで新しいタブ）`;
    const open = (event) => {
      // ブラウザと同じ押し方で、新しいタブにも開ける
      if (api.browse.newTabClick(event)) {
        createTab({ url: entry.url });
      } else {
        navigateBrowse(entry.url);
      }
      closeBrowsePanel();
    };
    box.addEventListener('click', open);
    box.addEventListener('auxclick', (event) => {
      // 中ボタンは click にならないので別に拾う
      if (event.button !== 1) return;
      event.preventDefault();
      open(event);
    });
    item.appendChild(box);

    // ページの題は長かったり、何のページか分からなかったりする。
    // 自分の言葉で付け直せないと、増えたときに探せない
    if (panelMode === 'bookmarks') {
      const rename = textNode('button', '名前', 'ghost entry-rename');
      rename.title = '名前を付け替える';
      rename.addEventListener('click', (event) => {
        event.stopPropagation();
        startRename(item, box, entry);
      });
      item.appendChild(rename);
    }

    // 押し方を知らなくても開けるように、ボタンも出しておく
    const another = textNode('button', '別タブ', 'ghost entry-newtab');
    another.title = '新しいタブで開く';
    another.addEventListener('click', (event) => {
      event.stopPropagation();
      createTab({ url: entry.url });
      closeBrowsePanel();
    });
    item.appendChild(another);

    const remove = textNode('button', '×', 'ghost entry-remove');
    remove.title = panelMode === 'history' ? '履歴から消す' : 'ブックマークから外す';
    remove.addEventListener('click', async (event) => {
      event.stopPropagation();
      // 1 件ずつ指せるように印ごと渡す。まとめて消すかは設定で決まる
      if (panelMode === 'history') await api.browse.historyRemove({ url: entry.url, id: entry.id, at: entry.at });
      else await api.browse.bookmarkRemove(entry.url);
      await renderBrowsePanel();
      await refreshStar();
      if (panelMode === 'bookmarks') await renderBookmarkBar();
    });
    item.appendChild(remove);

    list.appendChild(item);
  });
}

/**
 * ブックマークの名前を、その場で書き換える。
 *
 * 別の窓を出すほどのことではない。題の所をそのまま書ける欄にして、
 * Enter で決める。Esc と、何も変えずに離れたときは元のまま。
 */
function startRename(item, box, entry) {
  const title = box.querySelector('.entry-title');
  if (!title || box.querySelector('.entry-rename-box')) return;

  const field = document.createElement('input');
  field.type = 'text';
  field.className = 'entry-rename-box';
  field.value = entry.title || '';
  field.maxLength = 200;
  // 書いている間は、つまんで動かせないようにする。
  // つまめると、文字を選ぼうとしただけで並びが変わってしまう
  const couldDrag = item.draggable;
  item.draggable = false;

  let done = false;
  const finish = async (keep) => {
    if (done) return;
    done = true;
    item.draggable = couldDrag;
    const name = field.value.trim();
    field.replaceWith(title);
    if (!keep || name === (entry.title || '')) return;
    await api.browse.bookmarkRename({ url: entry.url, title: name });
    await renderBrowsePanel();
    await renderBookmarkBar();
  };

  field.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') finish(true);
    else if (event.key === 'Escape') finish(false);
  });
  field.addEventListener('blur', () => finish(true));
  // 欄そのものを押しても、ページが開かないようにする
  field.addEventListener('click', (event) => event.stopPropagation());

  title.replaceWith(field);
  field.focus();
  field.select();
}

/* ---------------- 並べ替え ---------------- */

/**
 * ドラッグで並べ替えられるようにする。
 *
 * 位置ではなく「どれを」「どこへ」で主処理に渡す。一覧を出してから
 * 放すまでの間に中身が変わっていると、位置で指した先は別のものになる。
 *
 * @param {Element} element 動かす要素
 * @param {number} index 今の位置
 * @param {(from: number, to: number) => Promise<void>} onMove
 */
/**
 * つまんで並べ替える。
 *
 * 動かしている間は、入る場所に線を出す。札そのものを光らせるだけだと
 * 「その札と入れ替わる」のか「その手前に入る」のかが分からない。
 *
 * @param {HTMLElement} element その札
 * @param {number|(() => number)} index いまの位置。並び替えても同じ札を使い回す所では、
 *   そのつど数える関数を渡す（覚えた番号は動かした後に合わなくなる）
 * @param {(from: number, to: number) => unknown} onMove 動かし終えたときに呼ぶ。
 *   to は、動かす札を抜いた後の並びでの位置
 */
/**
 * 掴んで並べ替えられるようにする。
 *
 * active を渡すと、それが true のときだけ効く。配置の編集のように
 * 「押したときだけ動かせる」ものに使う。ふだんは掴めないだけでなく、
 * 何かを引きずっただけで線が出ることも無い（文字を選んで引きずった、
 * 画像をブラウザへ持っていった、という場面で線が出ると邪魔になる）。
 */
function wireDrag(element, index, onMove, active) {
  const on = () => (typeof active === 'function' ? !!active() : true);
  // いつでも掴めるものだけ、ここで印を付ける。
  // そうでないものは、出し入れする側（wireBlocks）が持つ
  if (!active) element.draggable = true;
  const at = () => (typeof index === 'function' ? index() : index);

  const clear = () => element.classList.remove('drop-before', 'drop-after');

  element.addEventListener('dragstart', (event) => {
    if (!on()) return;
    event.dataTransfer.effectAllowed = 'move';
    // 文字を入れないとドラッグが始まらない環境がある
    event.dataTransfer.setData('text/plain', String(at()));
    element.classList.add('is-dragging');
  });
  element.addEventListener('dragend', () => {
    element.classList.remove('is-dragging');
    clear();
  });

  element.addEventListener('dragover', (event) => {
    if (!on()) return;
    event.preventDefault();
    // 札の上に居る間は、札の側で決める。入れ物の側にも渡すと、
    // 線の出る所と実際に入る所が別々に決まってしまう
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    const after = pastHalf(element, event);
    element.classList.toggle('drop-before', !after);
    element.classList.toggle('drop-after', after);
  });
  element.addEventListener('dragleave', clear);

  element.addEventListener('drop', async (event) => {
    if (!on()) return;
    event.preventDefault();
    event.stopPropagation();
    const after = pastHalf(element, event);
    clear();
    const from = Number(event.dataTransfer.getData('text/plain'));
    if (!Number.isInteger(from)) return;
    const to = api.drop.indexFor(from, at(), after);
    if (to === from) return;
    await onMove(from, to);
  });

  // 札と札の隙間や、並びの下の余白に落とされることがある。
  // そこで何もしないと「掴んで放したのに動かない」になるので、
  // 入れ物の側でも受け取り、いちばん近い札の隣に入れる
  wireDropArea(element.parentElement, onMove, active);
}

/**
 * 並びの入れ物そのものでも落とせるようにする。
 * 同じ入れ物に何度も付けない
 */
function wireDropArea(host, onMove, active) {
  if (!host || host.dataset.dropWired) return;
  host.dataset.dropWired = '1';
  const on = () => (typeof active === 'function' ? !!active() : true);
  const spots = () => [...host.children].filter((el) => el.draggable);

  const clear = () => {
    for (const el of spots()) el.classList.remove('drop-before', 'drop-after');
  };
  const place = (event) => {
    const all = spots();
    if (!all.length) return null;
    const rects = all.map(boxOf);
    const axis = api.drop.axisOf(rects[0], rects.slice(1));
    const near = api.drop.nearest(rects, { x: event.clientX, y: event.clientY }, axis);
    return near ? { ...near, all } : null;
  };
  host.addEventListener('dragover', (event) => {
    if (!on()) return;
    const spot = place(event);
    if (!spot) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    clear();
    const el = spot.all[spot.index];
    el.classList.toggle('drop-before', !spot.after);
    el.classList.toggle('drop-after', spot.after);
  });
  host.addEventListener('dragleave', (event) => {
    if (host.contains(event.relatedTarget)) return;
    clear();
  });
  host.addEventListener('drop', async (event) => {
    if (!on()) return;
    const spot = place(event);
    clear();
    if (!spot) return;
    event.preventDefault();
    const from = Number(event.dataTransfer.getData('text/plain'));
    if (!Number.isInteger(from)) return;
    const to = api.drop.indexFor(from, spot.index, spot.after);
    if (to === from) return;
    await onMove(from, to);
  });
}

/**
 * 札の真ん中より先に来ているか。
 * 向きは、隣の札がどこに在るかで決める（札の形では決めない）
 */
function pastHalf(element, event) {
  const me = boxOf(element);
  const axis = api.drop.axisOf(me, neighbours(element));
  return api.drop.pastHalf(axis, me, { x: event.clientX, y: event.clientY });
}

/** DOMRect はそのままでは橋を渡れない。ただの数にしてから渡す */
function boxOf(element) {
  if (!element) return null;
  const r = element.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

/**
 * 並びの向きを決めるための、隣の札。近い順に並べて返す。
 *
 * すぐ隣が出ていない（大きさが 0）ことがある。ダウンロードの画面は、
 * 中身が入るまで出さない札が多く、隣だけ見ると手掛かりが得られない。
 * 近い方から順に、出ている札が見付かるまで広げる。
 */
function neighbours(element) {
  const all = [...element.parentElement.children];
  const me = all.indexOf(element);
  const out = [];
  for (let step = 1; step < all.length; step++) {
    for (const at of [me - step, me + step]) {
      if (at < 0 || at >= all.length) continue;
      out.push(boxOf(all[at]));
    }
  }
  return out;
}

/** 並べ替えてから、出ている所を全部描き直す */
async function moveBookmarkTo(marks, from, to) {
  const moved = marks[from];
  if (!moved) return;
  await api.browse.bookmarkMove({ url: moved.url, toIndex: to });
  await renderBookmarkBar();
  if (panelMode === 'bookmarks') await renderBrowsePanel();
}

/* ---------------- ブックマークバー ---------------- */

/**
 * アドレス欄の下に出す細い帯。
 *
 * 一覧を開くのは「探す」ための操作で、よく行く所へ飛ぶには重い。
 * 題を短く切って横に並べ、1 行で収まる高さに留める。
 * 押せば今のタブで開き、Ctrl か中ボタンなら新しいタブで開く。
 */
async function renderBookmarkBar() {
  const bar = $('bookmark-bar');
  if (!browseState.showBookmarkBar) {
    bar.hidden = true;
    return;
  }
  const marks = await api.browse.bookmarks();
  bar.innerHTML = '';
  // 1 件も無いうちは出さない。空の帯は場所を取るだけで、
  // 何のための枠なのか分からず邪魔になる
  if (!marks.length) {
    bar.hidden = true;
    return;
  }
  marks.forEach((mark, index) => {
    const title = mark.title || mark.url;
    const item = textNode('button', title.length > 22 ? `${title.slice(0, 21)}…` : title, 'bookmark-chip');
    item.title = `${title}\n${mark.url}\n（ドラッグで並べ替え／Ctrl＋クリック・中ボタンで新しいタブ）`;
    wireDrag(item, index, (from, to) => moveBookmarkTo(marks, from, to));
    const open = (event) => {
      if (api.browse.newTabClick(event)) createTab({ url: mark.url });
      else navigateBrowse(mark.url);
    };
    item.addEventListener('click', open);
    // 中ボタンは click にならないので別に拾う
    item.addEventListener('auxclick', (event) => {
      if (event.button === 1) {
        event.preventDefault();
        open(event);
      }
    });
    bar.appendChild(item);
  });
  bar.hidden = false;
}

async function toggleBookmarkBar() {
  browseState.showBookmarkBar = !browseState.showBookmarkBar;
  $('show-bookmark-bar').checked = browseState.showBookmarkBar;
  await api.settings.set({ showBookmarkBar: browseState.showBookmarkBar });
  await renderBookmarkBar();
}

/* ---------------- 前回のタブ ---------------- */

let sessionTimer = null;

/**
 * ページのどこを見ていたかを読み出す式。
 *
 * 縦の位置と、いちばん大きい動画の再生位置だけを取る。
 * 動画は画面を占める面積で選ぶ。広告の小さな動画を本編と取り違えると、
 * 開き直したときに見当違いの位置から始まる。
 */
const READ_POSITION = `(() => {
  const videos = Array.from(document.querySelectorAll('video'))
    .filter((v) => v.duration > 0)
    .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
  const main = videos[0];
  return {
    scrollY: window.scrollY || 0,
    mediaTime: main ? main.currentTime : 0
  };
})()`;

/** 読み出した位置に戻す式を作る */
function restorePositionScript(scrollY, mediaTime) {
  return `(() => {
    const y = ${Number(scrollY) || 0};
    const t = ${Number(mediaTime) || 0};
    if (y > 0) window.scrollTo(0, y);
    if (t > 0) {
      const put = () => {
        const videos = Array.from(document.querySelectorAll('video'))
          .filter((v) => v.duration > 0)
          .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
        if (!videos[0]) return false;
        videos[0].currentTime = t;
        return true;
      };
      // 動画の枠は本文より後から出ることが多い。少しの間だけ待つ
      if (!put()) {
        let tries = 0;
        const timer = setInterval(() => {
          tries++;
          if (put() || tries > 20) clearInterval(timer);
        }, 500);
      }
    }
  })()`;
}

/** そのタブが今どこを見ているかを読む。読めなければ 0 でよい */
async function readPosition(tab) {
  if (!tab || !tab.view || !tab.url || tab.url === 'about:blank') return { scrollY: 0, mediaTime: 0 };
  try {
    const got = await tab.view.executeJavaScript(READ_POSITION);
    return { scrollY: (got && got.scrollY) || 0, mediaTime: (got && got.mediaTime) || 0 };
  } catch {
    // 読み込み中や移動の最中は読めない。その場合は位置を諦める
    return { scrollY: 0, mediaTime: 0 };
  }
}

/**
 * 開いているタブを控える。
 *
 * 移動のたびに書くと重いので少し待つ。閉じる瞬間に間に合わないことが
 * あるが、取りこぼすのは最後の 1 回の移動だけで済む。
 */
function rememberSession() {
  if (!browseState.restoreTabs) return;
  if (sessionTimer) clearTimeout(sessionTimer);
  sessionTimer = setTimeout(async () => {
    sessionTimer = null;
    const tabs = browseTabs.slice();
    const active = Math.max(0, tabs.indexOf(activeTab));
    const positions = await Promise.all(tabs.map((t) => readPosition(t)));
    try {
      await api.browse.saveSession({
        tabs: tabs.map((t, i) => ({
          url: t.url,
          title: t.title,
          scrollY: positions[i].scrollY,
          mediaTime: positions[i].mediaTime
        })),
        activeIndex: active
      });
    } catch {
      /* 控えられなくても、次に開けなくなるだけ */
    }
  }, 1200);
}

$('browse-star').addEventListener('click', async () => {
  if (!activeTab || !activeTab.url) return;
  await api.browse.bookmarkToggle({ url: activeTab.url, title: activeTab.title });
  await refreshStar();
  await renderBookmarkBar();
  if (panelMode === 'bookmarks') await renderBrowsePanel();
});

$('browse-pip').addEventListener('click', popOut);
$('mini-exit').addEventListener('click', () => setMini(false));
$('split-layout').addEventListener('change', (event) => setSplit(event.target.value));
$('browse-marks').addEventListener('click', () => openBrowsePanel('bookmarks'));
$('browse-hist').addEventListener('click', () => openBrowsePanel('history'));
$('browse-panel-close').addEventListener('click', closeBrowsePanel);
$('browse-panel-search').addEventListener('input', () => renderBrowsePanel());
$('browse-panel-clear').addEventListener('click', async () => {
  await api.browse.historyClear();
  await renderBrowsePanel();
});





/* ===== GIF切り出し ここから =====
 *
 * うまくいかなかったときに切り離せるようにしてある。
 * 設定の「完了したものから GIF を作れるようにする」を切れば動きとしては止まる。
 * 丸ごと消すときの手順は docs/remove-gif-clip.ja.md にある。
 */

/* ---------------- GIF づくり ---------------- */

const gifClipState = { job: null, running: false, choices: null, on: true };

/** 選択肢は主処理が持っている。画面側で書き写すとずれる */
async function loadGifClipChoices() {
  if (gifClipState.choices) return gifClipState.choices;
  gifClipState.choices = await api.gifClip.choices();
  const fill = (id, values, label) => {
    const select = $(id);
    select.innerHTML = '';
    for (const value of values) {
      const option = document.createElement('option');
      option.value = typeof value === 'object' ? value.id : value;
      option.textContent = label(value);
      select.appendChild(option);
    }
  };
  fill('gifclip-width', gifClipState.choices.widths, (v) => `${v} px`);
  fill('gifclip-fps', gifClipState.choices.rates, (v) => `${v} 枚`);
  fill('gifclip-palette', gifClipState.choices.palettes, (v) => `${v.name}（${v.about}）`);
  return gifClipState.choices;
}

function gifClipOptions() {
  return {
    start: Number($('gifclip-start').value) || 0,
    seconds: Number($('gifclip-seconds').value) || 3,
    width: Number($('gifclip-width').value),
    fps: Number($('gifclip-fps').value),
    palette: $('gifclip-palette').value,
    loop: Number($('gifclip-loop').value) || 0,
    dither: $('gifclip-dither').checked
  };
}

/** 作る前に、どれくらいになりそうかを出す */
function refreshGifClipEstimate() {
  const job = gifClipState.job;
  const options = api.gifClip.normalize(gifClipOptions(), { duration: job ? job.duration : 0 });
  $('gifclip-estimate').textContent =
    `${options.width} px ／ ${options.fps} 枚/秒 ／ ${options.seconds} 秒 ＝ およそ ` +
    `${api.gifClip.formatBytes(api.gifClip.estimate(options))}（中身によって大きく変わります）`;
  const warn = api.gifClip.warnFor(options);
  $('gifclip-warn').textContent = warn;
  $('gifclip-warn').hidden = !warn;
}

async function openGifClip(job) {
  // 選択肢は初回だけ読む。開くたびに聞きに行く必要はない
  await loadGifClipChoices();
  gifClipState.job = job;
  $('gifclip-source').textContent = job.title || job.filePath;
  // 真ん中あたりから。頭は題字やロゴのことが多い
  const middle = job.duration ? Math.max(0, Math.round(job.duration / 2) - 1) : 0;
  $('gifclip-start').value = middle;
  $('gifclip-seconds').value = 3;
  $('gifclip-loop').value = 0;
  $('gifclip-dither').checked = true;
  $('gifclip-result').hidden = true;
  $('gifclip-progress').hidden = true;
  $('gifclip-dialog').hidden = false;
  refreshGifClipEstimate();
}

function closeGifClip() {
  $('gifclip-dialog').hidden = true;
  gifClipState.job = null;
}

$('gifclip-close').addEventListener('click', closeGifClip);
$('gifclip-dialog').addEventListener('click', (event) => {
  // 枠の外を押したら閉じる。作っている最中は閉じない
  if (event.target === $('gifclip-dialog') && !gifClipState.running) closeGifClip();
});

for (const id of ['gifclip-start', 'gifclip-seconds', 'gifclip-width', 'gifclip-fps', 'gifclip-palette', 'gifclip-dither']) {
  $(id).addEventListener('change', refreshGifClipEstimate);
  $(id).addEventListener('input', refreshGifClipEstimate);
}

api.gifClip.onProgress((p) => {
  if (!gifClipState.running) return;
  $('gifclip-progress').hidden = false;
  $('gifclip-progress-fill').style.width = `${Math.max(0, Math.min(100, p.percent || 0))}%`;
});

$('gifclip-run').addEventListener('click', async () => {
  const job = gifClipState.job;
  if (!job || gifClipState.running) return;
  gifClipState.running = true;
  $('gifclip-run').disabled = true;
  $('gifclip-stop').hidden = false;
  $('gifclip-result').hidden = true;
  $('gifclip-progress').hidden = false;
  $('gifclip-progress-fill').style.width = '0%';

  const result = await api.gifClip.make({
    filePath: job.filePath,
    duration: job.duration,
    options: gifClipOptions()
  });

  gifClipState.running = false;
  $('gifclip-run').disabled = false;
  $('gifclip-stop').hidden = true;
  $('gifclip-progress').hidden = true;

  const note = $('gifclip-result');
  note.hidden = false;
  note.innerHTML = '';
  if (!result.ok) {
    note.appendChild(textNode('span', result.error || '作れませんでした。'));
    return;
  }
  note.appendChild(textNode('span', `できました（${api.gifClip.formatBytes(result.size)}）`));
  const open = textNode('button', '開く', 'ghost small');
  open.addEventListener('click', () => api.shell.openPath(result.filePath));
  const where = textNode('button', 'フォルダ', 'ghost small');
  where.addEventListener('click', () => api.shell.showItem(result.filePath));
  note.append(' ', open, where);
  if (typeof renderHome === 'function') renderHome().catch(() => {});
});

$('gifclip-stop').addEventListener('click', () => api.gifClip.cancel());

function applyGifClip(on) {
  gifClipState.on = on;
  if (!on) closeGifClip();
}

$('gifclip-on').addEventListener('change', async (event) => {
  await api.settings.set({ gifClip: event.target.checked });
  applyGifClip(event.target.checked);
  // 出し入れはボタンの有無なので、並んでいる分を描き直す
  for (const job of state.jobs.values()) renderJob(job);
});

/* ===== GIF切り出し ここまで ===== */

/* ===== 札 ここから =====
 *
 * うまくいかなかったときに切り離せるようにしてある。
 * 設定の「ダウンロードタブに札を置く」を切れば、動きとしては止まる。
 * 丸ごと消すときの手順は docs/remove-home-cards.ja.md に書いてある。
 */

/**
 * 種類ごとの分け先の名前。
 *
 * 既定は日本語だが、英語の名前が好きな人も、既に使っているフォルダへ
 * 合わせたい人も居る。空にしたら既定に戻す（空のままだと、分ける設定
 * なのに分かれない、という分かりにくい形になる）。
 */
const kindNames = {};

function renderKindFolders(named, on) {
  const host = $('kind-folders');
  host.hidden = !on;
  Object.keys(kindNames).forEach((key) => delete kindNames[key]);
  Object.assign(kindNames, named || {});
  if (host.dataset.filled) {
    for (const field of host.querySelectorAll('input[data-kind]')) {
      field.value = api.settings.kindFolder(field.dataset.kind, kindNames);
    }
    return;
  }
  host.dataset.filled = '1';
  for (const kind of api.settings.kinds()) {
    const label = document.createElement('label');
    label.className = 'field kind-field';
    const title = document.createElement('span');
    title.textContent = kind.name;
    const field = document.createElement('input');
    field.type = 'text';
    field.spellcheck = false;
    field.dataset.kind = kind.id;
    field.placeholder = kind.folder;
    field.value = api.settings.kindFolder(kind.id, kindNames);
    field.addEventListener('change', async () => {
      // 入れられた名前をそのまま使わない。フォルダに使えない字は直す
      const safe = api.settings.kindFolder(kind.id, { [kind.id]: field.value });
      field.value = safe;
      if (safe === kind.folder) delete kindNames[kind.id];
      else kindNames[kind.id] = safe;
      await api.settings.set({ kindFolders: { ...kindNames } });
    });
    label.appendChild(title);
    label.appendChild(field);
    host.appendChild(label);
  }
}

/**
 * もう落としてあるファイルを、後から分ける。
 *
 * 人のファイルを動かすので、押したらすぐ動かす形にはしない。
 * まず一覧を出し、それを見てからもう一度押してもらう。
 */
const organizeState = { plan: null };

function organizeHow() {
  return { deep: $('organize-deep').checked };
}

function showOrganize(plan) {
  organizeState.plan = plan;
  const list = $('organize-list');
  const note = $('organize-note');
  list.textContent = '';
  const moves = (plan && plan.moves) || [];
  $('organize-run').hidden = !moves.length;
  list.hidden = !moves.length;
  if (plan && plan.error) {
    note.textContent = plan.error;
    return;
  }
  // 多すぎる一覧は読めない。頭の分だけ出して、残りは数で伝える
  const show = moves.slice(0, 50);
  for (const move of show) {
    const row = document.createElement('li');
    const to = document.createElement('span');
    to.className = 'to';
    to.textContent = ` → ${move.to}`;
    row.textContent = move.from;
    row.appendChild(to);
    list.appendChild(row);
  }
  if (moves.length > show.length) {
    const rest = document.createElement('li');
    rest.textContent = `…ほか ${moves.length - show.length} 件`;
    list.appendChild(rest);
  }
  const left = (plan && plan.left) || [];
  const stay = left.length ? `。そのままにするもの ${left.length} 件` : '';
  note.textContent = `${api.settings.organizeSummary(plan)}${stay}`;
}

async function refreshOrganizeUndo() {
  try {
    $('organize-undo').hidden = !(await api.settings.organizeCanUndo());
  } catch {
    /* 分からなければ出さない */
  }
}

$('organize-look').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  $('organize-note').textContent = '調べています…';
  try {
    showOrganize(await api.settings.organizePlan(organizeHow()));
  } catch {
    $('organize-note').textContent = '調べられませんでした';
  }
  button.disabled = false;
});

$('organize-run').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  $('organize-note').textContent = '分けています…';
  try {
    const done = await api.settings.organizeRun(organizeHow());
    const failed = (done && done.failed) || [];
    const trouble = failed.length ? `。動かせなかったもの ${failed.length} 件` : '';
    $('organize-note').textContent = `${(done && done.moved) || 0} 件を分けました${trouble}`;
    $('organize-list').hidden = true;
    button.hidden = true;
    await refreshOrganizeUndo();
  } catch {
    $('organize-note').textContent = '分けられませんでした';
  }
  button.disabled = false;
});

$('organize-undo').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const back = await api.settings.organizeUndo();
    const failed = (back && back.failed) || [];
    const trouble = failed.length ? `。戻せなかったもの ${failed.length} 件` : '';
    $('organize-note').textContent = `${(back && back.undone) || 0} 件を元に戻しました${trouble}`;
  } catch {
    $('organize-note').textContent = '元に戻せませんでした';
  }
  button.disabled = false;
  await refreshOrganizeUndo();
});

/* ---------------- ダウンロードタブの札 ---------------- */

/** ホームの札から、新しいタブでそのサイトを開く */
function openInBrowse(url) {
  showTab('browse');
  // ホームの札は必ず新しいタブで開く。見ていたページを押し退けない
  const tab = createTab({ url });
  // タブが上限のときだけ、今のタブで開く。押しても何も起きないよりはよい
  if (!tab) navigateBrowse(url);
}

/**
 * 空いている場所に置く札。
 *
 * 何を置くべきかは人によって違うので、こちらでは決めない。
 * 種類を用意して、出す・引っ込める・並べ替える・幅を変えるを任せる。
 */
const homeState = { layout: [], editing: false, on: true };

function homeCardsHost() {
  return $('home-cards');
}

/** 秒を 1:23:45 の形に */
function clock(seconds) {
  const n = Math.max(0, Math.round(Number(seconds) || 0));
  if (!n) return '';
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const s = n % 60;
  const pad = (v) => String(v).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function bytes(value) {
  const n = Number(value) || 0;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1) } ${units[i]}`;
}

/** 札の枠を作る。中身は種類ごとに詰める */
function cardShell(card, index, info) {
  const box = document.createElement('section');
  box.className = `home-card is-${card.width}`;

  const head = document.createElement('div');
  head.className = 'home-card-head';
  head.appendChild(textNode('strong', info ? info.name : card.type));

  if (homeState.editing) {
    const wide = textNode('button', card.width === 'full' ? '半分にする' : '横いっぱい', 'ghost small');
    wide.addEventListener('click', async () => {
      homeState.layout = api.home.setWidth(
        homeState.layout,
        card.type,
        card.width === 'full' ? 'half' : 'full'
      );
      await api.home.setLayout(homeState.layout);
      renderHome();
    });
    head.appendChild(wide);

    const off = textNode('button', '外す', 'ghost small');
    off.addEventListener('click', async () => {
      homeState.layout = api.home.toggle(homeState.layout, card.type);
      await api.home.setLayout(homeState.layout);
      renderHome();
    });
    head.appendChild(off);

    // つまんで並べ替える。順番そのものが利用者の付けた意味
    wireDrag(box, index, async (from, to) => {
      const moved = homeState.layout[from];
      if (!moved) return;
      homeState.layout = api.home.move(homeState.layout, moved.type, to);
      await api.home.setLayout(homeState.layout);
      renderHome();
    });
  }

  box.appendChild(head);
  const body = document.createElement('div');
  body.className = 'home-card-body';
  box.appendChild(body);
  return { box, body };
}

function emptyLine(body, text) {
  body.appendChild(textNode('p', text, 'muted'));
}

/** 題と小さい説明の 2 行。押すと何かが起きる行 */
function rowFor(title, sub, onClick) {
  const row = document.createElement('div');
  row.className = 'home-row';
  const main = document.createElement('div');
  main.className = 'home-row-main';
  main.appendChild(textNode('span', title, 'home-row-title'));
  if (sub) main.appendChild(textNode('span', sub, 'muted home-row-sub'));
  if (onClick) {
    main.addEventListener('click', onClick);
    main.classList.add('is-clickable');
  }
  row.appendChild(main);
  return row;
}

function fillRunning(body, list) {
  if (!list || !list.length) return emptyLine(body, '今は何も動いていません。');
  for (const job of list) {
    const row = rowFor(job.title, `${statusLabel(job.status)}${job.speed ? ` ／ ${job.speed}` : ''}`, () =>
      showTab('queue')
    );
    const bar = document.createElement('div');
    bar.className = 'home-bar';
    const fill = document.createElement('span');
    fill.style.width = `${Math.max(0, Math.min(100, job.percent))}%`;
    bar.appendChild(fill);
    row.appendChild(bar);
    body.appendChild(row);
  }
}

function fillRecent(body, list) {
  if (!list || !list.length) return emptyLine(body, 'まだ何も落としていません。');
  for (const item of list) {
    const row = rowFor(item.title, clock(item.duration), () => {
      if (item.filePath) api.shell.openPath(item.filePath);
    });
    if (item.thumbnail) {
      const thumb = document.createElement('img');
      thumb.className = 'home-thumb';
      thumb.src = item.thumbnail;
      thumb.alt = '';
      row.insertBefore(thumb, row.firstChild);
    }
    const open = textNode('button', 'フォルダ', 'ghost small');
    open.addEventListener('click', () => item.filePath && api.shell.showItem(item.filePath));
    row.appendChild(open);
    body.appendChild(row);
  }
}

function fillUnfetched(body, list) {
  if (!list || !list.length) {
    return emptyLine(body, 'アプリ内ブラウザで動画を見つけると、ここに残ります。');
  }
  for (const item of list) {
    const row = rowFor(item.title, item.url, () => {
      $('url-input').value = item.url;
      probe(item.url);
    });
    const drop = textNode('button', '×', 'ghost small');
    drop.title = 'この行を消す';
    drop.addEventListener('click', async () => {
      await api.home.forgetSeen(item.url);
      renderHome();
    });
    row.appendChild(drop);
    body.appendChild(row);
  }
}

function fillSites(body, list) {
  if (!list || !list.length) return emptyLine(body, 'まだ履歴がありません。');
  const tiles = document.createElement('div');
  tiles.className = 'home-tiles';
  for (const site of list) {
    const tile = textNode('button', site.host, 'home-tile');
    tile.title = `${site.host}（${site.count} 回）`;
    tile.addEventListener('click', () => openInBrowse(site.url));
    tiles.appendChild(tile);
  }
  body.appendChild(tiles);
}

function fillBookmarks(body, list) {
  if (!list || !list.length) return emptyLine(body, 'ブラウザで Ctrl+D を押すと増えます。');
  const tiles = document.createElement('div');
  tiles.className = 'home-tiles';
  for (const mark of list) {
    const label = mark.title || mark.url;
    const tile = textNode('button', label.length > 18 ? `${label.slice(0, 17)}…` : label, 'home-tile');
    tile.title = `${label}\n${mark.url}`;
    tile.addEventListener('click', () => openInBrowse(mark.url));
    tiles.appendChild(tile);
  }
  body.appendChild(tiles);
}

function fillLinks(body, links) {
  const tiles = document.createElement('div');
  tiles.className = 'home-tiles';
  (links || []).forEach((link, index) => {
    const tile = textNode('button', link.name || link.url, 'home-tile');
    tile.title = link.url;
    tile.addEventListener('click', () => openInBrowse(link.url));
    tile.addEventListener('contextmenu', async (event) => {
      event.preventDefault();
      const next = (links || []).filter((_, i) => i !== index);
      await api.home.setLinks(next);
      renderHome();
    });
    tiles.appendChild(tile);
  });
  body.appendChild(tiles);

  const add = document.createElement('div');
  add.className = 'home-link-add';
  const name = document.createElement('input');
  name.placeholder = '名前';
  const url = document.createElement('input');
  url.placeholder = 'https://…';
  url.spellcheck = false;
  const go = textNode('button', '足す', 'ghost small');
  const put = async () => {
    if (!url.value.trim()) return;
    const next = [...(links || []), { name: name.value.trim() || url.value.trim(), url: url.value.trim() }];
    await api.home.setLinks(next);
    renderHome();
  };
  go.addEventListener('click', put);
  url.addEventListener('keydown', (event) => event.key === 'Enter' && put());
  add.append(name, url, go);
  body.appendChild(add);
  body.appendChild(textNode('p', '消すときは右クリックします。', 'muted'));
}

function fillNote(body, text) {
  const area = document.createElement('textarea');
  area.className = 'home-note';
  area.rows = 5;
  area.value = text || '';
  area.placeholder = '後で落とすものの覚書など';
  // 打つたびに書くと重いので、手が止まってから
  let timer = null;
  area.addEventListener('input', () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => api.home.setNote(area.value), 600);
  });
  area.addEventListener('blur', () => api.home.setNote(area.value));
  body.appendChild(area);
}

function fillDisk(body, info) {
  if (!info || !info.dir) return emptyLine(body, '保存先が決まっていません。');
  body.appendChild(textNode('p', info.dir, 'home-path'));
  if (!info.ok) return emptyLine(body, '空き容量を調べられませんでした。');
  const used = info.total - info.free;
  const bar = document.createElement('div');
  bar.className = 'home-bar';
  const fill = document.createElement('span');
  fill.style.width = `${Math.round((used / info.total) * 100)}%`;
  bar.appendChild(fill);
  body.appendChild(bar);
  body.appendChild(textNode('p', `空き ${bytes(info.free)} ／ 全体 ${bytes(info.total)}`, 'muted'));
  const open = textNode('button', '保存先を開く', 'ghost small');
  open.addEventListener('click', () => api.shell.openPath(info.dir));
  body.appendChild(open);
}

/* ===== GIF切り出し ここから ===== */
function fillGifClips(body, list) {
  if (!list || !list.length) {
    return emptyLine(body, 'キューの完了済みにある「GIF」から作れます。');
  }
  for (const item of list) {
    const row = rowFor(
      item.filePath.split(/[\\/]/).pop(),
      api.gifClip.formatBytes(item.size),
      () => api.shell.openPath(item.filePath)
    );
    const where = textNode('button', 'フォルダ', 'ghost small');
    where.addEventListener('click', () => api.shell.showItem(item.filePath));
    row.appendChild(where);
    const drop = textNode('button', '×', 'ghost small');
    drop.title = 'この一覧から外す（ファイルは消えません）';
    drop.addEventListener('click', async () => {
      await api.gifClip.forget(item.filePath);
      renderHome();
    });
    row.appendChild(drop);
    body.appendChild(row);
  }
}
/* ===== GIF切り出し ここまで ===== */

/** 組み替えの選択肢 */
async function renderHomePicker() {
  const host = $('home-choices');
  host.innerHTML = '';
  for (const info of api.home.available(homeState.layout)) {
    const pick = document.createElement('button');
    pick.className = 'home-choice';
    pick.appendChild(textNode('strong', `＋ ${info.name}`));
    pick.appendChild(textNode('span', info.about, 'muted'));
    pick.addEventListener('click', async () => {
      homeState.layout = api.home.toggle(homeState.layout, info.id);
      await api.home.setLayout(homeState.layout);
      renderHome();
    });
    host.appendChild(pick);
  }
  if (!host.children.length) {
    host.appendChild(textNode('p', '置けるものは全部出ています。', 'muted'));
  }
}

async function renderHome() {
  const host = homeCardsHost();
  const types = homeState.layout.map((card) => card.type);
  let data = {};
  try {
    data = await api.home.data(types);
  } catch {
    /* 集められなくても、枠は出す */
  }
  const cfg = await api.settings.get().catch(() => ({}));

  host.innerHTML = '';
  host.classList.toggle('is-editing', homeState.editing);
  $('home-hint').textContent = homeState.layout.length
    ? ''
    : 'ここは空にしてあります。「組み替える」で好きなものを置けます。';

  homeState.layout.forEach((card, index) => {
    const { box, body } = cardShell(card, index, api.home.infoFor(card.type));
    if (card.type === 'running') fillRunning(body, data.running);
    else if (card.type === 'recent') fillRecent(body, data.recent);
    else if (card.type === 'unfetched') fillUnfetched(body, data.unfetched);
    else if (card.type === 'sites') fillSites(body, data.sites);
    else if (card.type === 'bookmarks') fillBookmarks(body, data.bookmarks);
    else if (card.type === 'links') fillLinks(body, cfg.homeLinks || []);
    else if (card.type === 'note') fillNote(body, cfg.homeNote || '');
    else if (card.type === 'disk') fillDisk(body, data.disk);
    /* ===== GIF切り出し ここから ===== */
    else if (card.type === 'gifclips') fillGifClips(body, data.gifs);
    /* ===== GIF切り出し ここまで ===== */
    host.appendChild(box);
  });

  if (homeState.editing) await renderHomePicker();
}

$('home-edit').addEventListener('click', async () => {
  homeState.editing = !homeState.editing;
  $('home-edit').textContent = homeState.editing ? '組み替えを終える' : '組み替える';
  $('home-picker').hidden = !homeState.editing;
  await renderHome();
});

/** 札そのものを出すかどうか。切っていれば何も読み書きしない */
async function applyHomeCards(on) {
  homeState.on = on;
  $('home').hidden = !on;
  if (!on) return;
  if (!homeState.layout.length) {
    try {
      homeState.layout = await api.home.layout();
    } catch {
      homeState.layout = [];
    }
  }
  await renderHome();
}

async function initHome() {
  let on = true;
  try {
    on = (await api.settings.get()).homeCards !== false;
  } catch {
    /* 読めなければ出す */
  }
  await applyHomeCards(on);

  // 進み具合や履歴は黙って変わる。開いている間だけ取り直す
  setInterval(() => {
    if (!homeState.on || homeState.editing) return;
    if (!document.querySelector('.panel[data-panel="download"]').classList.contains('is-active')) return;
    renderHome().catch(() => {});
  }, 5000);
}

$('home-cards-on').addEventListener('change', async (event) => {
  await api.settings.set({ homeCards: event.target.checked });
  await applyHomeCards(event.target.checked);
});

/* ===== 札 ここまで ===== */

/* ---------------- キーボード操作 ---------------- */

/**
 * ページの中にフォーカスがあると画面側の keydown には届かないため、
 * 主処理からも同じ操作名が送られてくる。入口は 2 つだが処理は 1 つ。
 */
function runBrowseShortcut(action) {
  if (!action) return;
  const view = browseView();

  if (action === 'new-tab') {
    // ＋ ボタンと同じく、最初のページを開く
    createTab();
    $('browse-url').focus();
    return;
  }
  if (action === 'close-tab') return activeTab && closeTab(activeTab);
  if (action === 'focus-url') {
    $('browse-url').focus();
    $('browse-url').select();
    return;
  }
  if (action === 'reload') return view && view.reload();
  if (action === 'bookmark') return $('browse-star').click();
  if (action === 'history') return openBrowsePanel('history');
  if (action === 'bookmark-bar') return toggleBookmarkBar();
  if (action === 'pip') return popOut();
  if (action === 'back') return view && view.canGoBack() && view.goBack();
  if (action === 'forward') return view && view.canGoForward() && view.goForward();

  if (action === 'next-tab' || action === 'prev-tab') {
    if (browseTabs.length < 2) return;
    const index = browseTabs.indexOf(activeTab);
    const step = action === 'next-tab' ? 1 : -1;
    const next = (index + step + browseTabs.length) % browseTabs.length;
    return activateTab(browseTabs[next]);
  }

  const direct = action.match(/^tab-([1-9])$/);
  if (direct) {
    const tab = browseTabs[Number(direct[1]) - 1];
    if (tab) activateTab(tab);
  }
}

/** 右クリックの品書きから来る。中身は画面側が知っているものだけ */
api.browse.onMenu(({ action, value }) => {
  if (action === 'capture') return captureCurrentTab();
  // 右クリックから浮かせた結果。うまくいったときは何も言わない
  if (action === 'pip-done') return sayInBrowse(api.browse.pipNotice(value));
  if (action === 'bookmark') return $('browse-star').click();
  if (action === 'search' && value) {
    showTab('browse');
    navigateBrowse(value);
  }
});

api.browse.onShortcut((action) => {
  if (!document.querySelector('.panel[data-panel="browse"]').classList.contains('is-active')) return;
  runBrowseShortcut(action);
});

// ページを動かしている処理が落ちたとき。
// 黙って真っ白になるので、何が起きたかと、戻し方を出す
api.browse.onCrashed(() => {
  showTab('browse');
  sayInBrowse('ページが落ちました。⟳ で読み込み直してください');
});

// アプリ内ブラウザの中のリンクが「新しいタブ」を要求したとき
api.browse.onOpenTab((payload) => {
  const asked = api.browse.newTab(payload);
  if (!asked) return;
  // 裏で開くときは、ブラウザタブへ切り替えもしない。
  // 読んでいる途中で画面が変わるのが、いちばん邪魔
  const focus = api.browse.focusNewTab(asked.disposition, browseState.focusNewTab);
  if (focus) showTab('browse');
  createTab({ url: asked.url, focus });
});

window.addEventListener('keydown', (event) => {
  // ミニ窓は、戻し方が分からなくなるのがいちばん困る。Esc をいつでも効かせる
  if (browseState.mini && event.key === 'Escape') {
    event.preventDefault();
    setMini(false);
    return;
  }
  if (!document.querySelector('.panel[data-panel="browse"]').classList.contains('is-active')) return;
  const action = api.browse.shortcutFor(event);
  if (!action) return;
  event.preventDefault();
  runBrowseShortcut(action);
});

$('browse-newtab').addEventListener('click', () => {
  const tab = createTab();
  if (tab) $('browse-url').focus();
});

$('browse-go').addEventListener('click', () => navigateBrowse($('browse-url').value));
$('browse-url').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') navigateBrowse($('browse-url').value);
});
$('browse-back').addEventListener('click', () => {
  const view = browseView();
  if (view && view.canGoBack()) view.goBack();
});
$('browse-forward').addEventListener('click', () => {
  const view = browseView();
  if (view && view.canGoForward()) view.goForward();
});
$('browse-reload').addEventListener('click', () => {
  const view = browseView();
  if (view) view.reload();
});
$('browse-home').addEventListener('click', () => {
  if (browseState.homePage) navigateBrowse(browseState.homePage);
});

/**
 * 今見ているタブの動画を取り込む。
 * 「この動画を取り込む」からも、自動取り込みからも呼ぶ。
 */
async function captureCurrentTab() {
  const button = $('browse-capture');
  const view = browseView();
  if (!view) return;
  if (activeTab) activeTab.autoCapture = false;
  button.disabled = true;
  button.textContent = '取り込み中…';
  try {
    const pageUrl = view.getURL();

    // ページから読み取れるタイトル・サムネ・尺。保存名に使う
    let meta = null;
    try {
      meta = await view.executeJavaScript(browseState.metaScript);
    } catch {
      /* 読めなくても候補だけで進める */
    }

    // 今見ているタブの分だけを取り込む
    const state = await api.browse.state(activeTab ? activeTab.wcId : null);
    const candidates = state.candidates || [];
    const cookies = await api.browse.cookies([pageUrl, ...candidates.map((c) => c.url)]);

    showTab('download');
    await probe(pageUrl, {
      headers: { referer: pageUrl, userAgent: navigator.userAgent },
      cookies,
      // 自分のブラウザでログインしたもの。受け取りの可否を問う相手がいない
      cookieSource: 'browser',
      candidates,
      meta
    });
  } finally {
    button.disabled = false;
    button.textContent = 'この動画を取り込む';
  }
}

$('browse-capture').addEventListener('click', captureCurrentTab);

/* ---------------- ページの中の動画を選んで、まとめて入れる ---------------- */

/**
 * 1 本ずつ「取り込む」を押していては、一覧ページで日が暮れる。
 * ページが動画だと名乗っているものを数え上げ、選んだ分だけ入れる。
 *
 * 当てずっぽうで全部のリンクを並べたりはしない。見付からなければ
 * 「見付かりませんでした」と出すだけ。
 */
const pickState = { items: [], picked: new Set(), show: [], pages: [], busy: false };

async function lookForVideos() {
  const view = browseView();
  if (!view || !activeTab) return;
  const button = $('browse-pick');
  button.disabled = true;
  try {
    // 辿るほうは、返ってくるものの形が違う（品物と、見たページ）
    const ask2 = async (code) => {
      try {
        return await view.executeJavaScript(code);
      } catch {
        return null;
      }
    };
    const ask = async (code) => {
      try {
        const got = await view.executeJavaScript(code);
        return (got && got.items) || [];
      } catch {
        // 読めないページもある。読めた分だけで並べる
        return [];
      }
    };
    // 動画探しと、ページにあるもの全部。前者は拡張子では分からないものを拾う
    const videos = api.browse.videoMerge(
      await ask(api.browse.videoScript()),
      activeTab.candidates
    );
    const assets = await ask(api.browse.assetScript());

    // 一覧ページは何ページにも分かれている。押されていれば続きも辿る。
    // 相手を殴らないよう、間を空け、ページ数に上限を置いて辿る
    let more = { items: [], pages: [] };
    if ($('pick-crawl').checked) {
      $('pick-note').textContent = '次のページも辿っています…';
      more = (await ask2(
        api.browse.crawlScript({
          pages: pagesWanted(),
          robots: api.browse.crawlRobots({ crawlRobots: browseState.crawlRobots })
        })
      )) || { items: [], pages: [] };
    }
    pickState.pages = more.pages || [];
    pickState.items = api.browse.assetMerge(videos, [...assets, ...(more.items || [])]);
    pickState.show = [];
    // 初めは全部選んでおく。要らないものを外すほうが速い。
    // ただし DRM で守られているページの動画は、落とせないので選ばない
    // （どの住所が守られているかまでは分からないので、印を付けて外しておく）
    pickState.picked = new Set(
      pickState.items.filter((one) => !guardedItem(one)).map((one) => one.url)
    );
    renderPickKinds();
    renderPickList();
    $('pick-sheet').hidden = false;
  } finally {
    button.disabled = false;
  }
}

/**
 * DRM のせいで取り込めない見込みのものか。
 *
 * 分かるのは「このページが DRM を使っている」ところまでで、どの
 * 住所が守られているかまでは分からない。だから解析を通すもの
 * （動画・音声）にだけ印を付け、絵や資料はそのままにしておく。
 */
function guardedItem(item) {
  if (!activeTab || !activeTab.drm) return false;
  return !!item && item.where === 'queue';
}

/** 種類で絞る札。押した種類だけを出す（何も押していなければ全部） */
function renderPickKinds() {
  const host = $('pick-kinds');
  host.innerHTML = '';
  const counts = api.browse.assetCounts(pickState.items);
  for (const kind of api.settings.kinds()) {
    const got = counts[kind.id] || 0;
    if (!got) continue;
    const button = document.createElement('button');
    const on = pickState.show.includes(kind.id);
    button.className = `ghost small${on ? ' is-on' : ''}`;
    button.textContent = `${kind.name} ${got}`;
    button.addEventListener('click', () => {
      pickState.show = on
        ? pickState.show.filter((id) => id !== kind.id)
        : [...pickState.show, kind.id];
      renderPickKinds();
      renderPickList();
    });
    host.appendChild(button);
  }
}

/** いま出している分（絞り込みを通したもの） */
function pickShown() {
  return api.browse.assetOnly(pickState.items, pickState.show);
}

function renderPickList() {
  const list = $('pick-list');
  list.innerHTML = '';
  for (const item of pickShown()) {
    const li = document.createElement('li');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = pickState.picked.has(item.url);
    box.addEventListener('change', () => {
      if (box.checked) pickState.picked.add(item.url);
      else pickState.picked.delete(item.url);
      syncPickNote();
    });
    const label = document.createElement('label');
    label.className = 'pick-name';
    const thumb = api.browse.safeImage(item.thumb);
    if (thumb) {
      const img = document.createElement('img');
      img.src = thumb;
      img.alt = '';
      img.loading = 'lazy';
      // 読めない絵は、割れた印を出さずに引っ込める
      img.addEventListener('error', () => img.remove());
      label.appendChild(img);
    }
    const said = document.createElement('span');
    said.textContent = item.title;
    said.title = item.url;
    label.appendChild(said);
    label.addEventListener('click', () => {
      box.checked = !box.checked;
      box.dispatchEvent(new Event('change'));
    });
    const how = document.createElement('span');
    how.className = 'tag';
    const guarded = guardedItem(item);
    if (guarded) {
      how.classList.add('is-warn');
      how.textContent = api.browse.drmTag(activeTab.drm);
      how.title = api.browse.drmNote(activeTab.drm);
      li.classList.add('is-guarded');
    } else {
      how.textContent = item.time || api.settings.kindName(item.kind);
      how.title = item.where === 'queue' ? 'キューに入れて解析します' : '保存先にそのまま落とします';
    }
    li.append(box, label, how);
    list.appendChild(li);
  }
  syncPickNote();
}

/** 何ページ辿るか。押していなければ 0 */
function pagesWanted() {
  const want = Number($('pick-pages').value);
  return api.browse.crawlPages({ crawlPages: want });
}

function syncPickNote() {
  const chosen = pickState.items.filter((one) => pickState.picked.has(one.url));
  const guard = $('pick-guard');
  const guarded = activeTab && activeTab.drm;
  guard.hidden = !guarded;
  if (guarded) guard.textContent = api.browse.drmNote(activeTab.drm);
  const walked = pickState.pages.length ? `${api.browse.crawlSummary(pickState.pages)} ` : '';
  $('pick-note').textContent = walked + api.browse.assetSummary(pickState.items, chosen);
  $('pick-add').disabled = chosen.length === 0;
}

async function addPickedVideos() {
  const chosen = pickState.items.filter((one) => pickState.picked.has(one.url));
  if (!chosen.length) return;
  const button = $('pick-add');
  button.disabled = true;
  try {
    const view = browseView();
    const pageUrl = view ? view.getURL() : '';
    const toQueue = chosen.filter((one) => api.browse.assetToQueue(one));
    const toFile = chosen.filter((one) => !api.browse.assetToQueue(one));

    if (toQueue.length) {
      // 何件でも同じ Cookie を使い回す。1 件ずつ書き出す必要はない
      let cookieFile = null;
      try {
        cookieFile = await api.browse.cookieFile([pageUrl, ...toQueue.map((one) => one.url)]);
      } catch {
        /* Cookie が無くても、公開されているものは落とせる */
      }
      for (const one of toQueue) {
        await api.jobs.add({
          url: one.url,
          title: one.title,
          mode: 'best',
          qualityLabel: '最高画質',
          headers: { referer: pageUrl, userAgent: navigator.userAgent },
          cookieFile
        });
      }
    }
    // 絵や資料は解析するものが無い。ページと同じ立場でそのまま落とす
    for (const one of toFile) {
      await api.browse.fetch(activeTab ? activeTab.wcId : null, one.url);
    }
    $('pick-sheet').hidden = true;
    if (toQueue.length) showTab('queue');
  } finally {
    button.disabled = false;
  }
}

$('browse-pick').addEventListener('click', lookForVideos);
$('pick-close').addEventListener('click', () => {
  $('pick-sheet').hidden = true;
});
$('pick-all').addEventListener('click', () => {
  // 出している分（絞り込みを通したもの）だけを選ぶ。
  // 落とせないと分かっているものは、押しても選ばない
  for (const one of pickShown()) {
    if (!guardedItem(one)) pickState.picked.add(one.url);
  }
  renderPickList();
});
$('pick-none').addEventListener('click', () => {
  for (const one of pickShown()) pickState.picked.delete(one.url);
  renderPickList();
});
$('pick-add').addEventListener('click', addPickedVideos);
$('pick-crawl').addEventListener('change', async () => {
  // 押していない間は 0 として覚える。次からも辿らない
  browseState.crawlPages = $('pick-crawl').checked ? pagesWanted() : 0;
  await api.settings.set({ crawlPages: browseState.crawlPages });
});
$('pick-pages').addEventListener('change', async () => {
  const want = pagesWanted();
  $('pick-pages').value = String(want || 1);
  if (!$('pick-crawl').checked) return;
  browseState.crawlPages = want;
  await api.settings.set({ crawlPages: want });
});

/* ---------------- 更新で変わった点 ---------------- */

/**
 * 更新した直後に一度だけ出す。
 *
 * 機能を足しても、どこにあるか分からなければ無いのと同じ。
 * 何ができるようになったかと、どこを押せば使えるかを並べる。
 */
async function showWhatsNew(options = {}) {
  let info;
  try {
    info = await api.update.notes(options);
  } catch {
    return false;
  }
  const groups = (info && info.groups) || [];
  const count = groups.reduce((sum, g) => sum + g.entries.length, 0);
  if (!count) {
    $('whats-new').hidden = true;
    return false;
  }

  // 読み直しのときは「前回から」ではない。見出しと中身が食い違うと、
  // 読む側はどちらを信じればよいか分からなくなる
  $('whats-new-title').textContent =
    info.mode === 'all'
      ? `バージョン ${info.version} の更新内容（${count} 件）`
      : `前回から変わった点（${count} 件）`;

  const list = $('whats-new-list');
  list.innerHTML = '';
  for (const group of groups) {
    // 複数の版にまたがるときだけ、どの版の分か分かるようにする
    if (groups.length > 1) {
      list.appendChild(textNode('li', `バージョン ${group.version}`, 'notes-version'));
    }
    for (const entry of group.entries) {
      const item = document.createElement('li');
      item.appendChild(textNode('strong', entry.what));
      item.appendChild(document.createElement('br'));
      item.appendChild(textNode('span', entry.how, 'muted'));
      list.appendChild(item);
    }
  }
  $('whats-new').hidden = false;
  return true;
}

$('notes-again').addEventListener('click', async () => {
  const shown = await showWhatsNew({ all: true });
  if (shown) showTab('download');
});

$('whats-new-close').addEventListener('click', async () => {
  $('whats-new').hidden = true;
  // 閉じたら次からは出さない。中身が変わればまた出る
  await api.update.markNotesSeen();
});

/* ---------------- 検出ログ ---------------- */

/**
 * うまく取れないサイトを直すための記録。
 *
 * アプリの中で何が起きているかは、使っている本人しか見えない。
 * 「どの URL を見つけて、どれをなぜ捨てたか」を書き出せれば、
 * 推測ではなく実際の通信を元に原因を特定できる。
 */
function diagStatus(text, isError = false) {
  const node = $('diag-status');
  node.textContent = text;
  node.hidden = !text;
  node.classList.toggle('error', isError);
}

$('diag-export').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const result = await api.diagnostics.export();
    if (result.canceled) {
      diagStatus('');
    } else if (result.ok) {
      diagStatus(`書き出しました: ${result.path}`);
    } else {
      diagStatus(result.error || '書き出せませんでした', true);
    }
  } catch (err) {
    diagStatus(err.message, true);
  } finally {
    button.disabled = false;
  }
});

$('diag-show').addEventListener('click', async (event) => {
  const preview = $('diag-preview');
  if (!preview.hidden) {
    preview.hidden = true;
    event.currentTarget.textContent = '内容を見る';
    return;
  }
  try {
    preview.textContent = await api.diagnostics.preview();
    preview.hidden = false;
    event.currentTarget.textContent = '閉じる';
  } catch (err) {
    diagStatus(err.message, true);
  }
});

$('diag-reset').addEventListener('click', async () => {
  await api.diagnostics.reset();
  $('diag-preview').hidden = true;
  $('diag-show').textContent = '内容を見る';
  diagStatus('記録を消しました');
});

/* ---------------- 更新 ---------------- */

/**
 * GitHub から最新のソースを取ってきて入れ替える。
 *
 * これが無いと、修正のたびに ZIP を落として展開して上書き、という
 * 手作業が要る。設定とダウンロード履歴は別フォルダにあるので、
 * ソースを丸ごと入れ替えても消えない。
 */
function updateStatus(text, isError = false) {
  const node = $('update-status');
  node.textContent = text;
  node.hidden = !text;
  node.classList.toggle('error', isError);
}

async function showVersion() {
  try {
    const info = await api.update.version();
    const commit = info.commit ? info.commit.slice(0, 7) : '不明（初回の更新で記録されます）';
    $('update-version').textContent = `バージョン ${info.app}（${info.branch} / ${commit}）`;
    // コピーが複数あると、どれを動かしているか分からなくなる
    $('update-root').textContent = info.root ? `場所: ${info.root}` : '';
    state.packaged = !!info.packaged;
  } catch {
    $('update-version').textContent = '';
  }
}

function describeChanges(changes) {
  const lines = [];
  for (const file of changes.added) lines.push(`+ ${file}`);
  for (const file of changes.changed) lines.push(`M ${file}`);
  for (const file of changes.removed) lines.push(`- ${file}`);
  return lines.join('\n');
}

async function checkUpdate({ quiet = false } = {}) {
  const button = $('update-check');
  button.disabled = true;
  button.textContent = '確認中…';
  $('update-apply').hidden = true;
  $('update-details').hidden = true;
  try {
    const result = await api.update.check({ auto: quiet });
    // 直前に確認済み・制限中は、黙って何もしない
    if (result.skipped) return;
    if (!result.ok) {
      // 起動時の自動確認では、繋がらないだけで驚かせない
      if (!quiet) updateStatus(result.error, true);
      return;
    }
    await showVersion();

/**
 * 起動時の確認。
 *
 * 画面が出てすぐに通信すると立ち上がりが重く感じるので、少し待ってから。
 * 繋がらないときは黙って諦める（更新の確認に失敗しただけで、
 * 本来やりたいダウンロードの邪魔はしない）。
 */
setTimeout(async () => {
  try {
    const s = await api.settings.get();
    if (s.autoUpdateCheck === false) return;

    // 更新があれば当ててしまう。手で展開したフォルダから開くと版の記録が
    // 無く、開くたびに自分で当て直す必要があったため
    if (s.autoUpdateApply !== false) {
      const result = await api.update.autoApply();
      if (result.applied) {
        await showVersion();
        updateStatus(
          `更新を適用しました（${result.updated} ファイル）。` +
            (result.depsChanged
              ? '依存が変わったので、閉じて Douga起動.bat から開き直してください。'
              : '「再起動して反映」を押すと新しい版になります。')
        );
        if (!result.depsChanged) $('update-restart').hidden = false;
        announceUpdate();
        return;
      }
    }
    await checkUpdate({ quiet: true });
  } catch {
    /* 確認できなくても使用には支障がない */
  }
}, 3000);

/**
 * 更新が当たったことを、設定タブを開いていなくても気づけるようにする。
 * 同じ場所から開くだけで最新になるのが目的なので、気づかれないと意味がない。
 */
function announceUpdate() {
  const tab = document.querySelector('.tab[data-tab="settings"]');
  if (tab && !tab.querySelector('.badge')) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = '更新';
    tab.appendChild(badge);
  }
}

    if (result.upToDate) {
      if (!quiet) updateStatus('最新版です');
      return;
    }

    // インストーラ版は、入れ替えるファイルの一覧を持たない。
    // 版の番号だけ出して、落とすところへ進ませる
    if (result.packaged) {
      updateStatus(
        `新しい版 ${result.version || ''} があります。「更新する」を押すと落とします。`
      );
      $('update-apply').hidden = false;
      return;
    }

    const count =
      result.changes.changed.length + result.changes.added.length + result.changes.removed.length;
    const note = result.latest.message ? `「${result.latest.message}」` : '';
    updateStatus(
      `更新があります: ${note} — ${count} ファイル` +
        (result.depsChanged ? '（※ 依存パッケージが変わるため npm install が必要です）' : '')
    );
    $('update-files').textContent = describeChanges(result.changes);
    $('update-details').hidden = false;
    $('update-apply').hidden = false;
  } catch (err) {
    if (!quiet) updateStatus(err.message, true);
  } finally {
    button.disabled = false;
    button.textContent = '更新を確認';
  }
}

$('update-check').addEventListener('click', () => checkUpdate());

$('github-token').addEventListener('change', async (event) => {
  await api.settings.set({ githubToken: event.target.value.trim() });
  updateStatus('トークンを保存しました。もう一度「更新を確認」を押してください。');
});

$('update-auto').addEventListener('change', async (event) => {
  await api.settings.set({ autoUpdateCheck: event.target.checked });
});

$('update-auto-apply').addEventListener('change', async (event) => {
  await api.settings.set({ autoUpdateApply: event.target.checked });
});

$('update-apply').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  button.textContent = '更新中…';
  try {
    const result = await api.update.apply();
    if (!result.ok) {
      updateStatus(result.error, true);
      return;
    }
    // インストーラ版は落とし終わるまで時間がかかる。
    // 進み具合は update:state で届くので、ここでは待たない
    if (result.downloading) {
      updateStatus('新しい版を落としています…');
      return;
    }
    await showVersion();

/**
 * 起動時の確認。
 *
 * 画面が出てすぐに通信すると立ち上がりが重く感じるので、少し待ってから。
 * 繋がらないときは黙って諦める（更新の確認に失敗しただけで、
 * 本来やりたいダウンロードの邪魔はしない）。
 */
setTimeout(async () => {
  try {
    const s = await api.settings.get();
    if (s.autoUpdateCheck === false) return;

    // 更新があれば当ててしまう。手で展開したフォルダから開くと版の記録が
    // 無く、開くたびに自分で当て直す必要があったため
    if (s.autoUpdateApply !== false) {
      const result = await api.update.autoApply();
      if (result.applied) {
        await showVersion();
        updateStatus(
          `更新を適用しました（${result.updated} ファイル）。` +
            (result.depsChanged
              ? '依存が変わったので、閉じて Douga起動.bat から開き直してください。'
              : '「再起動して反映」を押すと新しい版になります。')
        );
        if (!result.depsChanged) $('update-restart').hidden = false;
        announceUpdate();
        return;
      }
    }
    await checkUpdate({ quiet: true });
  } catch {
    /* 確認できなくても使用には支障がない */
  }
}, 3000);

/**
 * 更新が当たったことを、設定タブを開いていなくても気づけるようにする。
 * 同じ場所から開くだけで最新になるのが目的なので、気づかれないと意味がない。
 */
function announceUpdate() {
  const tab = document.querySelector('.tab[data-tab="settings"]');
  if (tab && !tab.querySelector('.badge')) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = '更新';
    tab.appendChild(badge);
  }
}
    $('update-apply').hidden = true;
    $('update-details').hidden = true;
    if (result.depsChanged) {
      updateStatus(
        `${result.updated} ファイルを更新しました。` +
          '依存パッケージが変わったので、一度アプリを閉じて「Douga起動.bat」から開き直してください。'
      );
    } else {
      updateStatus(`${result.updated} ファイルを更新しました。再起動すると反映されます。`);
      $('update-restart').hidden = false;
    }
  } catch (err) {
    updateStatus(err.message, true);
  } finally {
    button.disabled = false;
    button.textContent = '更新する';
  }
});

$('update-restart').addEventListener('click', () => api.update.restart());

/**
 * インストーラ版の更新の進み具合。
 * ソース配布では飛んでこない。
 */
api.update.onState((info) => {
  if (!info) return;
  if (info.state === 'downloading') {
    updateStatus(`新しい版を落としています… ${info.percent}%`);
    return;
  }
  if (info.state === 'ready') {
    updateStatus(
      `新しい版 ${info.version || ''} の準備ができました。「再起動して反映」で入れ替えます。`
    );
    $('update-apply').hidden = true;
    $('update-restart').hidden = false;
    announceUpdate();
    return;
  }
  if (info.state === 'error') updateStatus(info.error, true);
});

showVersion();

/**
 * 起動時の確認。
 *
 * 画面が出てすぐに通信すると立ち上がりが重く感じるので、少し待ってから。
 * 繋がらないときは黙って諦める（更新の確認に失敗しただけで、
 * 本来やりたいダウンロードの邪魔はしない）。
 */
setTimeout(async () => {
  try {
    const s = await api.settings.get();
    if (s.autoUpdateCheck === false) return;

    // 更新があれば当ててしまう。手で展開したフォルダから開くと版の記録が
    // 無く、開くたびに自分で当て直す必要があったため
    if (s.autoUpdateApply !== false) {
      const result = await api.update.autoApply();
      if (result.applied) {
        await showVersion();
        updateStatus(
          `更新を適用しました（${result.updated} ファイル）。` +
            (result.depsChanged
              ? '依存が変わったので、閉じて Douga起動.bat から開き直してください。'
              : '「再起動して反映」を押すと新しい版になります。')
        );
        if (!result.depsChanged) $('update-restart').hidden = false;
        announceUpdate();
        return;
      }
    }
    await checkUpdate({ quiet: true });
  } catch {
    /* 確認できなくても使用には支障がない */
  }
}, 3000);

/**
 * 更新が当たったことを、設定タブを開いていなくても気づけるようにする。
 * 同じ場所から開くだけで最新になるのが目的なので、気づかれないと意味がない。
 */
function announceUpdate() {
  const tab = document.querySelector('.tab[data-tab="settings"]');
  if (tab && !tab.querySelector('.badge')) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = '更新';
    tab.appendChild(badge);
  }
}

/* ---------------- 起動用ショートカット ---------------- */

/**
 * バッチファイルから起動すると、npm → node → electron という
 * 流れになるためコンソール窓が残り続ける。Electron 本体を直接起動する
 * ショートカットを作れば窓は出ない。
 */
$('app-restart').addEventListener('click', () => api.app.restart());

$('open-root').addEventListener('click', () => api.update.openFolder());

/* ---------------- コピーした URL の受け取り ---------------- */

/**
 * コピーされた URL を知らせるだけにする。勝手に解析まで進めない。
 * 動画と関係ない URL を複写することもあるため。
 */
api.app.onClipboardUrl((url) => {
  if (!url) return;
  state.clipboardUrl = url;
  $('clip-url').textContent = `コピーした URL: ${url}`;
  $('clip-bar').hidden = false;
});

$('clip-use').addEventListener('click', () => {
  const url = state.clipboardUrl;
  $('clip-bar').hidden = true;
  if (!url) return;
  showTab('download');
  probe(url);
});

$('clip-ignore').addEventListener('click', () => {
  $('clip-bar').hidden = true;
});

$('watch-clipboard').addEventListener('change', async (event) => {
  await api.app.watchClipboard(event.target.checked);
  if (!event.target.checked) $('clip-bar').hidden = true;
});

$('open-at-login').addEventListener('change', async (event) => {
  const ok = await api.app.openAtLogin(event.target.checked);
  if (!ok) {
    event.target.checked = false;
    $('shortcut-status').hidden = false;
    $('shortcut-status').classList.add('error');
    $('shortcut-status').textContent = 'この環境では自動起動を設定できませんでした。';
  }
});

$('use-aria2').addEventListener('change', async (event) => {
  await api.settings.set({ useAria2: event.target.checked });
});

$('block-ads').addEventListener('change', async (event) => {
  await api.settings.set({ blockAds: event.target.checked });
});

$('adblock-extra').addEventListener('change', async (event) => {
  await api.settings.set({ adBlockExtra: event.target.value });
});

/* ---------------- ログイン情報 ---------------- */

/**
 * 覚えたログイン情報の一覧。
 *
 * ここにパスワードは出さない。画面に出す必要が無いものを出すと、
 * 肩越しに見られたときにそのまま漏れる。消すための一覧として足りる。
 */
async function renderPasswords() {
  const ok = await api.passwords.available();
  const state = $('password-state');
  if (!ok) {
    state.textContent = 'この PC では暗号化された保存ができないため、ログイン情報は覚えません。';
    $('password-list').innerHTML = '';
    $('save-passwords').disabled = true;
    return;
  }
  $('save-passwords').disabled = false;
  const items = await api.passwords.list();
  state.textContent = items.length
    ? `${items.length} 件覚えています（この PC のアカウントでのみ開けます）`
    : 'まだ何も覚えていません。';
  const list = $('password-list');
  list.innerHTML = '';
  for (const item of items) {
    const row = document.createElement('li');
    row.appendChild(textNode('span', `${item.origin} — ${item.label}`));
    const del = textNode('button', '消す', 'ghost small');
    del.addEventListener('click', async () => {
      await api.passwords.remove({ origin: item.origin, username: item.username });
      renderPasswords();
    });
    row.appendChild(del);
    list.appendChild(row);
  }
}

$('restore-tabs').addEventListener('change', async (event) => {
  browseState.restoreTabs = event.target.checked;
  await api.settings.set({ restoreTabs: event.target.checked });
  // 切ったときは控えも消す。見ていたページを残しておく理由が無くなる
  if (!event.target.checked) await api.browse.saveSession({ tabs: [] });
  else rememberSession();
});

$('focus-new-tab').addEventListener('change', async (event) => {
  browseState.focusNewTab = event.target.checked;
  await api.settings.set({ focusNewTab: event.target.checked });
});

/** 裏のタブの扱い。選べる中身は共通のものから作る */
/* ---------------- 画面の中の並べ替え ---------------- */

/**
 * どの画面でも、要るものと要らないものは人によって違う。
 *
 * かたまりごとに data-block を付けておき、つまんで並べ替え・隠すができる
 * ようにする。覚えるのはタブごと。かたまりが増えても減っても、知らない
 * 名前は捨て、覚えていないものは出したまま後ろに付ける。更新で増えた
 * ものが黙って消えているのが、いちばん困る。
 */
const arrangeState = { on: false, layout: {} };

/** そのタブの中のかたまり。並んでいる順に */
function blocksIn(panel) {
  const host = document.querySelector(`.panel[data-panel="${panel}"]`);
  return host ? [...host.querySelectorAll(':scope > [data-block]')] : [];
}

/** いま開いている画面の名前 */
function activePanel() {
  const host = document.querySelector('.panel.is-active');
  return host ? host.dataset.panel : '';
}

/**
 * 書かれているとおりの並び。はじめて触る前に覚えておく。
 * 「元に戻す」で戻る先がないと、一度動かしたらもう戻せない
 */
const baseOrders = new Map();
function baseOrder(panel) {
  if (!baseOrders.has(panel)) baseOrders.set(panel, blocksIn(panel).map((b) => b.dataset.block));
  return baseOrders.get(panel);
}

/** かたまりに付ける名前。見出しがあればそれを使う */
function blockName(element) {
  if (element.dataset.blockName) return element.dataset.blockName;
  const head = element.querySelector('h2, h3');
  const text = head ? head.textContent.trim() : '';
  return text || element.dataset.block;
}

/** 覚えている並びと、隠してあるものを当てはめる */
function applyPanelLayout(panel) {
  const host = document.querySelector(`.panel[data-panel="${panel}"]`);
  if (!host) return;
  const blocks = blocksIn(panel);
  if (!blocks.length) return;
  const plan = api.settings.panelBlocks(arrangeState.layout, panel, baseOrder(panel));

  /*
   * 元から在った場所の中だけで入れ替える。
   *
   * 後ろへ付け足す形にすると、かたまり以外のもの（アドレス欄や
   * 映している所）より後ろへ回ってしまう。ブラウザの画面で
   * ブックマークバーが下に落ちたのは、これが理由だった。
   * 先に目印を置いて、その場所へ入れ直す。
   */
  const marks = blocks.map((block) => {
    const mark = document.createComment('かたまりの置き場所');
    host.insertBefore(mark, block);
    return mark;
  });
  plan.order.forEach((id, i) => {
    const block = blocks.find((b) => b.dataset.block === id);
    if (block && marks[i]) host.insertBefore(block, marks[i]);
  });
  for (const mark of marks) mark.remove();
  for (const block of blocks) {
    block.classList.toggle('is-off', plan.off.includes(block.dataset.block));
  }
  wireBlocks(panel);
}

/** 全部の画面に当てはめる */
function applyAllLayouts() {
  for (const host of document.querySelectorAll('.panel[data-panel]')) {
    applyPanelLayout(host.dataset.panel);
  }
}

/** かたまりに取っ手を付け、つまんで動かせるようにする */
function wireBlocks(panel) {
  const blocks = blocksIn(panel);
  for (const block of blocks) {
    if (!block.querySelector(':scope > .block-handle')) {
      block.insertBefore(blockHandle(block, panel), block.firstChild);
    }
    block.querySelector(':scope > .block-handle .block-off').textContent = block.classList.contains(
      'is-off'
    )
      ? '出す'
      : '隠す';
    // つまめるのは並べ替え中だけ。ふだんは中の文字を選べるようにしておく
    block.draggable = arrangeState.on;
    if (block.dataset.dragWired) continue;
    block.dataset.dragWired = '1';
    wireDrag(
      block,
      () => blocksIn(panel).indexOf(block),
      async (from, to) => {
        const known = blocksIn(panel).map((b) => b.dataset.block);
        arrangeState.layout = api.settings.panelMoved(arrangeState.layout, panel, known, from, to);
        await api.settings.set({ panelLayout: arrangeState.layout });
        applyPanelLayout(panel);
      },
      // 配置を押したときだけ。ふだんは掴めず、線も出ない
      () => arrangeState.on
    );
  }
}

/** 取っ手。名前と「隠す」だけ */
function blockHandle(block, panel) {
  const handle = document.createElement('div');
  handle.className = 'block-handle';
  handle.appendChild(textNode('span', blockName(block), 'block-title'));
  const off = textNode('button', '隠す', 'ghost small block-off');
  off.addEventListener('click', async (event) => {
    event.stopPropagation();
    const known = blocksIn(panel).map((b) => b.dataset.block);
    arrangeState.layout = api.settings.panelToggled(
      arrangeState.layout,
      panel,
      known,
      block.dataset.block
    );
    await api.settings.set({ panelLayout: arrangeState.layout });
    applyPanelLayout(panel);
  });
  handle.appendChild(off);
  return handle;
}

/** 並べ替えの出し入れ */
function setArranging(on) {
  arrangeState.on = on;
  document.body.classList.toggle('is-arranging', on);
  $('arrange-mode').classList.toggle('is-active', on);
  $('arrange-reset').hidden = !on;
  applyAllLayouts();
}

$('arrange-mode').addEventListener('click', () => setArranging(!arrangeState.on));

$('arrange-reset').addEventListener('click', async () => {
  const panel = activePanel();
  if (!panel) return;
  // 覚えた並びを捨てれば、書かれているとおりの順に戻る
  arrangeState.layout = api.settings.panelReset(arrangeState.layout, panel);
  await api.settings.set({ panelLayout: arrangeState.layout });
  applyPanelLayout(panel);
});

/* ---------------- 上の帯 ---------------- */

/** 上の帯の大きさを選ぶ欄を埋める */
function fillTopSizes(current) {
  const select = $('top-size');
  if (select.children.length === 0) {
    for (const size of api.settings.topSizes()) {
      const option = document.createElement('option');
      option.value = size.id;
      option.textContent = size.name;
      select.appendChild(option);
    }
  }
  select.value = current;
}

/** 大きさは CSS 側で決める。こちらは印を付けるだけ */
function applyTopSize(size) {
  document.body.dataset.topSize = size;
}

$('top-size').addEventListener('change', async (event) => {
  applyTopSize(event.target.value);
  await api.settings.set({ topSize: event.target.value });
});

/** いま在るタブの名前を、並んでいる順に */
function tabNames() {
  return [...$('tabs').querySelectorAll('.tab')].map((tab) => tab.dataset.tab);
}

/** 覚えている並びに合わせて、上のタブを並べ直す */
function applyTabOrder(saved) {
  const host = $('tabs');
  const want = api.settings.tabOrder(saved, tabNames());
  for (const name of want) {
    const tab = host.querySelector(`.tab[data-tab="${name}"]`);
    if (tab) host.appendChild(tab);
  }
  wireTabOrder();
}

/** 上のタブをつまんで並べ替えられるようにする */
function wireTabOrder() {
  for (const tab of $('tabs').querySelectorAll('.tab')) {
    // 付け直すと同じ札に何重にも付いてしまうので、一度だけ
    if (tab.dataset.dragWired) continue;
    tab.dataset.dragWired = '1';
    // 番号はそのつど数える。並べ替えた後は、付けたときの番号と合わない
    wireDrag(tab, () => tabNames().indexOf(tab.dataset.tab), async (from, to) => {
      const next = api.settings.tabMoved(tabNames(), from, to);
      await api.settings.set({ tabOrder: next });
      applyTabOrder(next);
    });
  }
}

function fillTabModes(current) {
  const select = $('background-tabs');
  if (select.children.length === 0) {
    for (const mode of api.browse.tabModes()) {
      const option = document.createElement('option');
      option.value = mode.id;
      option.textContent = mode.name;
      select.appendChild(option);
    }
  }
  select.value = current;
}

$('tab-preview').addEventListener('change', async (event) => {
  browseState.tabPreview = event.target.checked;
  if (!event.target.checked) hideTabCard();
  await api.settings.set({ tabPreview: event.target.checked });
});

/** 普通の小窓にしたときの、左右のボタンの使い道を選ぶ欄を埋める */
function fillCrawl(saved) {
  browseState.crawlPages = api.browse.crawlPages(saved);
  browseState.crawlRobots = api.browse.crawlRobots(saved);
  const pages = $('pick-pages');
  pages.max = String(api.browse.crawlMax());
  pages.value = String(browseState.crawlPages || 5);
  $('pick-crawl').checked = browseState.crawlPages > 0;
}

function fillSplit(saved) {
  browseState.splitLayout = api.browse.splitLayout(saved);
  browseState.splitSound = api.browse.splitSound(saved);
  browseState.splitSizes = (saved && saved.splitSizes) || {};
  const put = (id, list, value) => {
    const select = $(id);
    if (select.children.length === 0) {
      for (const one of list) {
        const option = document.createElement('option');
        option.value = one.id;
        option.textContent = one.name;
        select.appendChild(option);
      }
    }
    select.value = value;
  };
  put('split-layout', api.browse.splitLayouts(), browseState.splitLayout);
  put('split-sound', api.browse.splitSounds(), browseState.splitSound);
}

function fillPipModes(current) {
  const select = $('pip-mode');
  if (select.children.length === 0) {
    for (const mode of api.browse.pipModes()) {
      const option = document.createElement('option');
      option.value = mode.id;
      option.textContent = mode.name;
      select.appendChild(option);
    }
  }
  select.value = current;
}

function fillPipButtons(current) {
  const select = $('pip-buttons');
  if (select.children.length === 0) {
    for (const mode of api.browse.pipButtonModes()) {
      const option = document.createElement('option');
      option.value = mode.id;
      option.textContent = mode.name;
      select.appendChild(option);
    }
  }
  select.value = current;
}

$('pip-buttons').addEventListener('change', async (event) => {
  browseState.pipButtons = event.target.value;
  await api.settings.set({ pipButtons: event.target.value });
});

$('split-sound').addEventListener('change', async (event) => {
  browseState.splitSound = api.browse.splitSound({ splitSound: event.target.value });
  event.target.value = browseState.splitSound;
  applySplit();
  await api.settings.set({ splitSound: browseState.splitSound });
});

$('pip-mode').addEventListener('change', async (event) => {
  browseState.pipMode = api.browse.pipMode({ pipMode: event.target.value });
  event.target.value = browseState.pipMode;
  await api.settings.set({ pipMode: browseState.pipMode });
});

$('pip-skip').addEventListener('change', async (event) => {
  const seconds = api.browse.pipSkip({ pipSkipSeconds: event.target.value });
  event.target.value = seconds;
  browseState.pipSkip = seconds;
  await api.settings.set({ pipSkipSeconds: seconds });
});

$('tab-preview-live').addEventListener('change', async (event) => {
  browseState.tabPreviewLive = event.target.checked;
  if (!event.target.checked) endPeek();
  await api.settings.set({ tabPreviewLive: event.target.checked });
});

$('tab-preview-loads').addEventListener('change', async (event) => {
  browseState.tabPreviewLoads = event.target.checked;
  await api.settings.set({ tabPreviewLoads: event.target.checked });
});

$('background-tabs').addEventListener('change', async (event) => {
  browseState.tabMode = event.target.value;
  await api.settings.set({ backgroundTabs: event.target.value });
});

$('show-bookmark-bar').addEventListener('change', async (event) => {
  browseState.showBookmarkBar = event.target.checked;
  await api.settings.set({ showBookmarkBar: event.target.checked });
  await renderBookmarkBar();
});

/* ---------------- 弾幕 ---------------- */

/** 今どちらなのかをボタンの見た目で示す。押しても何も起きないように見せない */
function markDanmaku(on) {
  $('browse-danmaku').classList.toggle('is-on', !!on);
  $('browse-danmaku').title = on
    ? 'コメントを流すのをやめる'
    : '生配信のコメントを映像の上に流す';
}

async function setDanmaku(on) {
  // 設定を変えると、開いているページにもそのまま伝わる
  await api.settings.set({ danmaku: on });
  $('danmaku').checked = on;
  markDanmaku(on);
}

$('browse-danmaku').addEventListener('click', () => {
  setDanmaku(!$('danmaku').checked);
});

$('danmaku').addEventListener('change', (event) => setDanmaku(event.target.checked));

for (const [id, key] of [
  ['danmaku-seconds', 'danmakuSeconds'],
  ['danmaku-size', 'danmakuFontSize'],
  ['danmaku-lanes', 'danmakuLanes'],
  ['danmaku-opacity', 'danmakuOpacity']
]) {
  $(id).addEventListener('change', async (event) => {
    await api.settings.set({ [key]: Number(event.target.value) });
  });
}

$('history-remove-all').addEventListener('change', async (event) => {
  await api.settings.set({ historyRemoveAll: event.target.checked });
});

$('save-passwords').addEventListener('change', async (event) => {
  await api.settings.set({ savePasswords: event.target.checked });
  renderPasswords();
});

$('password-clear').addEventListener('click', async () => {
  await api.passwords.clear();
  renderPasswords();
});

// 保存するか尋ねる帯。押されるまで本体が中身を預かったままにする
api.passwords.onOffer((info) => {
  const where = info.origin.replace(/^https?:\/\//, '');
  const who = info.username || '利用者名なし';
  $('login-offer-text').textContent =
    info.kind === 'update'
      ? `${where} の ${who} のパスワードが変わりました。覚え直しますか？`
      : `${where} の ${who} のログイン情報を覚えますか？`;
  $('login-offer').hidden = false;
});

$('login-offer-save').addEventListener('click', async () => {
  $('login-offer').hidden = true;
  await api.passwords.savePending();
  renderPasswords();
});

$('login-offer-skip').addEventListener('click', async () => {
  $('login-offer').hidden = true;
  await api.passwords.dismissPending();
});

$('search-engine').addEventListener('change', (event) => {
  const engine = api.browse.searchEngines().find((item) => item.id === event.target.value);
  if (!engine) return;
  $('search-url').value = engine.url;
  $('search-url').dispatchEvent(new Event('change'));
});

$('search-url').addEventListener('change', async (event) => {
  const value = event.target.value.trim();
  browseState.searchUrl = value;
  await api.settings.set({ searchUrl: value });
});

$('browse-home-page').addEventListener('change', async (event) => {
  const value = event.target.value.trim();
  browseState.homePage = value;
  await api.settings.set({ browseHomePage: value });
});

$('max-tabs').addEventListener('change', async (event) => {
  const value = api.browse.tabLimitClamp(event.target.value);
  event.target.value = value;
  browseState.maxTabs = value;
  renderTabs();
  await api.settings.set({ maxBrowseTabs: value });
});

$('make-shortcut').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  const status = $('shortcut-status');
  button.disabled = true;
  try {
    const result = await api.update.createShortcut();
    status.hidden = false;
    status.classList.toggle('error', !result.ok);
    status.textContent = result.ok
      ? 'デスクトップに「Douga」を作りました。次からはこれで開けます（黒い窓は出ません）。'
      : result.error;
  } catch (err) {
    status.hidden = false;
    status.classList.add('error');
    status.textContent = err.message;
  } finally {
    button.disabled = false;
  }
});

/* ---------------- パッチ置き場と過去の版 ---------------- */

/**
 * GitHub を経由しない更新と、更新前の状態への巻き戻し。
 *
 * GitHub 経由は履歴が残る代わりに、公開設定やトークンが要る。
 * 手元のフォルダにファイルを置くだけでも更新できるようにしておくと、
 * 細かい修正を渡すときに速い。
 */
function note(id, text, isError = false) {
  const node = $(id);
  node.textContent = text;
  node.hidden = !text;
  node.classList.toggle('error', isError);
}

/**
 * 文字列から要素を作る。
 * パッチ名や覚書はアプリの外から来るので、innerHTML は使わない。
 */
function textNode(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function renderPatches() {
  const result = await api.update.patches();
  $('patch-dir').textContent = result.dir || '未設定';
  const list = $('patch-list');
  list.innerHTML = '';

  if (!result.dir) {
    note('patch-status', '');
    return;
  }
  if (!result.patches.length) {
    note('patch-status', 'このフォルダにパッチはありません。');
    return;
  }
  const pending = result.patches.filter((patch) => !patch.applied && patch.files.length);
  note(
    'patch-status',
    pending.length ? `${pending.length} 件の未適用パッチがあります。` : '全て適用済みです。'
  );

  for (const patch of result.patches) {
    const item = document.createElement('li');
    const box = document.createElement('div');
    box.appendChild(textNode('strong', patch.name));

    const facts = [`${patch.files.length} ファイル`];
    if (patch.remove.length) facts.push(`${patch.remove.length} 件削除`);
    if (patch.applied) facts.push('適用済み');
    box.appendChild(textNode('span', ` — ${facts.join(' / ')}`, 'muted'));

    if (patch.note) {
      box.appendChild(document.createElement('br'));
      box.appendChild(textNode('span', patch.note, 'muted'));
    }
    item.appendChild(box);

    if (!patch.applied && patch.files.length) {
      const button = textNode('button', '当てる', 'ghost');
      button.addEventListener('click', async () => {
        button.disabled = true;
        const applied = await api.update.applyPatch(patch.name);
        if (applied.ok) {
          note(
            'patch-status',
            `${applied.written} ファイルを更新しました。` +
              (applied.depsChanged
                ? '依存が変わったので、閉じて Douga起動.bat から開き直してください。'
                : '再起動すると反映されます。')
          );
          $('update-restart').hidden = false;
          await renderPatches();
          await renderVersions();
        } else {
          note('patch-status', applied.error, true);
          button.disabled = false;
        }
      });
      item.appendChild(button);
    }
    list.appendChild(item);
  }
}

async function renderVersions() {
  const versions = await api.update.versions();
  const list = $('version-list');
  list.innerHTML = '';
  if (!versions.length) {
    note('version-status', 'まだ取っていません。次の更新から残ります。');
    return;
  }
  note('version-status', '');

  for (const version of versions) {
    const item = document.createElement('li');
    const box = document.createElement('div');
    box.appendChild(
      textNode('strong', version.savedAt ? new Date(version.savedAt).toLocaleString('ja-JP') : version.name)
    );
    if (version.sha) box.appendChild(textNode('span', ` — ${version.sha.slice(0, 7)}`, 'muted'));
    if (version.note) {
      box.appendChild(document.createElement('br'));
      box.appendChild(textNode('span', version.note, 'muted'));
    }
    item.appendChild(box);

    const button = textNode('button', 'この版に戻す', 'ghost');
    button.addEventListener('click', async () => {
      button.disabled = true;
      const result = await api.update.restore(version.name);
      if (result.ok) {
        note('version-status', `${result.restored} ファイルを戻しました。再起動すると反映されます。`);
        $('update-restart').hidden = false;
        await renderVersions();
      } else {
        note('version-status', result.error, true);
        button.disabled = false;
      }
    });
    item.appendChild(button);
    list.appendChild(item);
  }
}

$('patch-choose').addEventListener('click', async () => {
  const dir = await api.update.choosePatchDir();
  if (dir) await renderPatches();
});

$('patch-refresh').addEventListener('click', () => renderPatches());

$('keep-versions').addEventListener('change', async (event) => {
  const keep = Math.max(0, Math.min(20, Number(event.target.value) || 0));
  event.target.value = keep;
  await api.settings.set({ keepVersions: keep });
});

renderPatches().catch(() => {});
renderVersions().catch(() => {});
