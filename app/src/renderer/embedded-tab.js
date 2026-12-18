'use strict';

/* global $, api, showTab, note, window */

/**
 * 取り込んだ道具を出すタブの共通部分。app.js の後に読み込む。
 *
 * 道具ごとに違うのは、呼び名と窓口と id の頭だけで、やることは同じ。
 *   入っていなければ取り込みを勧める → 起動する → 枠に出す
 *   更新を確かめる → 取り込む → 切り替える
 *
 * 写して増やすと、片方だけ直されてもう片方に穴が残る。
 * 画面の id は「頭 + 決まった名前」で揃えてあるので、頭だけ受け取る。
 */

// gif.js / editor.js から使う。読み込み順は index.html で決めている
window.createEmbeddedTab = function createEmbeddedTab(cfg) {
  const id = (name) => `${cfg.tab}-${name}`;
  const frame = $(id('frame'));

  /** 枠に出すか、案内を出すか */
  function showFrame(url) {
    // 同じ画面の中で #source=… だけが変わるときは、読み直しにならず中身だけが開く
    frame.src = url;
    frame.hidden = false;
    $(id('setup')).hidden = true;
  }

  function showSetup({ text, button = null, isError = false }) {
    frame.hidden = true;
    frame.removeAttribute('src');
    $(id('setup')).hidden = false;
    note(id('setup-text'), cfg.decorate ? cfg.decorate(text, isError) : text, isError);
    const action = $(id('action'));
    action.hidden = !button;
    if (button) {
      action.textContent = button.label;
      action.onclick = button.run;
    }
  }

  async function openTab() {
    const state = await cfg.api.status();
    if (state.running) {
      // 取り込んだ版と、いま動いている版が違うことがある。
      // 設定の「新しい版に切り替える」を押さないと古いまま動き続けるので、
      // タブを開いたこの時点で入れ替える。直したはずの不具合が直って
      // いないように見えるのを防ぐ
      if (state.installed && state.installed !== state.running) {
        await cfg.api.stop();
        return openTab();
      }
      if (frame.hidden) showFrame(state.url);
      return true;
    }
    if (!state.installed) {
      showSetup({
        text: cfg.firstRunText,
        button: { label: `${cfg.label}を入れる`, run: install }
      });
      return false;
    }
    showSetup({ text: `${cfg.label}を起動しています…` });
    const result = await cfg.api.start();
    if (!result.ok) {
      showSetup({ text: result.error, isError: true, button: { label: 'もう一度', run: openTab } });
      return false;
    }
    if (result.fellBackFrom) {
      note(
        id('update-status'),
        `${result.fellBackFrom} が起動できなかったため、${result.version} に戻しました。`,
        true
      );
    }
    showFrame(result.url);
    await renderVersion();
    return true;
  }

  async function install() {
    showSetup({ text: '取り込んでいます…' });
    const result = await cfg.api.install();
    if (!result.ok) {
      showSetup({ text: result.error, isError: true, button: { label: 'もう一度', run: install } });
      return;
    }
    await openTab();
  }

  /** キューなどから、このファイルを渡して開く */
  async function open(filePath) {
    showTab(cfg.tab);
    if (!(await openTab())) return;
    const result = await cfg.api.open(filePath);
    if (result.ok) showFrame(result.url);
    else note(id('notice'), result.error, true);
  }

  document.querySelector(`.tab[data-tab="${cfg.tab}"]`).addEventListener('click', () => {
    note(id('notice'), '');
    openTab();
  });

  cfg.api.onProgress(({ received, total }) => {
    if (total && !$(id('setup')).hidden) {
      note(id('setup-text'), `取り込んでいます… ${Math.floor((received / total) * 100)}%`);
    }
  });

  cfg.api.onStopped(() => {
    if (frame.hidden) return;
    showSetup({ text: `${cfg.label}が止まりました。`, button: { label: 'もう一度開く', run: openTab } });
  });

  /* ---------------- 更新 ---------------- */

  async function renderVersion() {
    const state = await cfg.api.status();
    $(id('version')).textContent = state.installed
      ? `${cfg.label} ${state.installed}`
      : 'まだ入っていません';
  }

  /** @param {{quiet?: boolean}} options quiet: 起動時の確認。困っていないことは言わない */
  async function check({ quiet = false } = {}) {
    $(id('update')).hidden = true;
    const result = await cfg.api.check({ auto: quiet });
    if (result.skipped) return;
    if (!result.ok) {
      if (!quiet) note(id('update-status'), result.error, true);
      return;
    }
    if (result.applied) {
      note(id('update-status'), `${result.version} に更新しました: ${result.notes.join(' / ')}`);
      // 確認の前にタブを開いていると、まだ前の版が動いている
      $(id('switch')).hidden = !result.restartNeeded;
      await renderVersion();
      return;
    }
    if (result.needsDouga) {
      note(id('update-status'), `新しい版 ${result.latest} を使うには、先に Douga を更新してください。`);
    } else if (result.installed && result.available) {
      note(id('update-status'), `新しい版 ${result.latest} があります: ${result.notes.join(' / ')}`);
      $(id('update')).hidden = false;
    } else if (!quiet && result.installed) {
      note(id('update-status'), '最新版です');
    }
  }

  $(id('update')).addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    note(id('update-status'), '更新しています…');
    const result = await cfg.api.install();
    button.disabled = false;
    if (!result.ok) return note(id('update-status'), result.error, true);
    button.hidden = true;
    $(id('switch')).hidden = !result.restartNeeded;
    note(
      id('update-status'),
      result.restartNeeded
        ? `${result.version} を取り込みました。切り替えると、編集中の内容は消えます。`
        : `${result.version} に更新しました。`
    );
    await renderVersion();
  });

  $(id('switch')).addEventListener('click', async () => {
    $(id('switch')).hidden = true;
    await cfg.api.stop();
    note(id('update-status'), '切り替えました。');
  });

  // Douga の「更新を確認」で、この道具も一緒に確認する
  $('update-check').addEventListener('click', () => check());

  $(id('source')).addEventListener('change', async (event) => {
    await api.settings.set({ [cfg.sourceKey]: event.target.value.trim() });
    await check();
  });

  api.settings.get().then((s) => {
    $(id('source')).value = s[cfg.sourceKey] || '';
  });
  renderVersion();
  // Douga 自身の確認（3 秒後）と重ならないよう、少し後にする
  setTimeout(() => check({ quiet: true }).catch(() => {}), cfg.firstCheckDelayMs || 8000);

  return { open, openTab, check };
};
