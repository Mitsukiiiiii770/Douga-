/**
 * 画面の見た目を、いろいろな大きさと状態で確かめる。
 *
 *   node scripts/check_ui.js http://127.0.0.1:8000 <開いた動画の印>
 *
 * 見ているのは「壊れ方」で、正しさではない。
 *   - 枠からはみ出していないか
 *   - 押す所がつぶれていないか
 *   - 日本語が 1 文字ずつ縦に積まれていないか
 *   - 見る所が線になっていないか
 *   - 画面がエラーを出していないか
 *
 * 高い画面でしか見ていなかったせいで、低い窓だと文字を入れる欄が 10px の
 * 線になる不具合を出した。手で全部の組み合わせを見るのは続かないので、
 * ここで回す。
 *
 * playwright が要る（npm i -D playwright && npx playwright install chromium）。
 * 配布物には入れないので、package.json の依存には足さない。
 */
const S = '/tmp/claude-0/s/029181691400/scratchpad/ed/samples';

const SIZES = [
  [1920, 1040, '大きい'], [1280, 880, 'ふつう'], [1280, 620, '低い'],
  [1000, 460, 'とても低い'], [900, 700, '狭い'], [700, 560, 'とても狭い'],
];

/** 画面の状態を作る */
const STATES = {
  '動画だけ': async () => {},
  'テロップ': async (p) => { await p.getByRole('button', { name: 'テロップを追加' }).click(); },
  '画像': async (p) => { await p.locator('input[accept="image/*"]').first().setInputFiles(`${S}/stamp.png`); },
  '音声': async (p) => { await p.locator('input[accept="audio/*"]').setInputFiles(`${S}/bgm.m4a`); },
  '口パク': async (p) => {
    await p.locator('input[accept="audio/*"]').setInputFiles(`${S}/talk.wav`);
    await p.waitForTimeout(500);
    await p.locator('input[accept="image/*"]').last().setInputFiles([`${S}/mouth0.png`, `${S}/mouth1.png`]);
  },
  '何も開いていない': async () => {},
  '書き出し中': async (p) => { await p.getByRole('button', { name: '書き出す', exact: true }).click(); },
  'エラー表示': async (p) => {
    // 読めないものを渡して、知らせが出た状態にする
    await p.locator('input[accept="audio/*"]').setInputFiles(`${S}/stamp.png`);
  },
  '全部': async (p) => {
    await p.getByRole('button', { name: 'テロップを追加' }).click();
    await p.locator('input[accept="image/*"]').first().setInputFiles(`${S}/stamp.png`);
    await p.waitForTimeout(400);
    await p.locator('input[accept="audio/*"]').setInputFiles(`${S}/talk.wav`);
    await p.waitForTimeout(500);
    await p.locator('input[accept="image/*"]').last().setInputFiles([`${S}/mouth0.png`, `${S}/mouth1.png`]);
  },
};

const AUDIT = () => {
  const bad = [];
  const W = innerWidth, H = innerHeight;
  if (document.documentElement.scrollWidth > W + 1) {
    bad.push(`横にはみ出す ${document.documentElement.scrollWidth}>${W}`);
  }
  const label2 = (el) => `${el.tagName.toLowerCase()}${el.type ? '[' + el.type + ']' : ''}${el.className ? '.' + String(el.className).split(' ')[0] : ''}`;
  for (const el of document.querySelectorAll('button, input, select, textarea, img, video')) {
    if (el.type === 'file' || el.hidden || !el.offsetParent) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if (r.height < 16 || r.width < 14) bad.push(`つぶれ ${label2(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    if (r.right > W + 2) bad.push(`右へはみ出す ${label2(el)} right=${Math.round(r.right)}>${W}`);
    if (r.left < -2) bad.push(`左へはみ出す ${label2(el)} left=${Math.round(r.left)}`);
  }
  // 日本語は 1 文字ずつ折り返せるので、狭いと縦に積まれて読めなくなる
  for (const el of document.querySelectorAll('h2, h3, label, span, button')) {
    if (!el.offsetParent || el.children.length) continue;
    const text = (el.textContent || '').trim();
    const r = el.getBoundingClientRect();
    if (text.length >= 3 && r.width > 0 && r.width < 30 && r.height > 40) {
      bad.push(`縦に積まれた文字 「${text.slice(0, 10)}」 ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  }
  // 見る所がつぶれていないか
  const screen = document.querySelector('.screen');
  if (screen) {
    const r = screen.getBoundingClientRect();
    if (r.height < 80) bad.push(`見る所がつぶれている ${Math.round(r.height)}px`);
  }
  // 書き出しに手が届くか
  const go = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '書き出す');
  if (!go) bad.push('「書き出す」が無い');
  else {
    const r = go.getBoundingClientRect();
    if (r.height < 16) bad.push(`「書き出す」がつぶれている ${Math.round(r.height)}px`);
  }
  return bad;
};

(async () => {
  const [base, id] = process.argv.slice(2);
  const browser = await chromium.launch();
  let total = 0;
  for (const [w, h, label] of SIZES) {
    for (const [state, setup] of Object.entries(STATES)) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e).split('\n')[0]));
      try {
        const where = state === '何も開いていない' ? `${base}/?embed=1` : `${base}/?embed=1#source=${id}`;
        await page.goto(where, { waitUntil: 'networkidle' });
        await setup(page);
        await page.waitForTimeout(700);
        const bad = await page.evaluate(AUDIT);
        if (errs.length) bad.push('画面のエラー: ' + errs.join(' / '));
        if (bad.length) {
          total += bad.length;
          console.log(`\n■ ${label} ${w}x${h} ／ ${state}`);
          for (const line of [...new Set(bad)]) console.log('   ', line);
        }
      } catch (e) {
        total++;
        console.log(`\n■ ${label} ${w}x${h} ／ ${state}\n    止まった: ${String(e).slice(0, 160)}`);
      }
      await page.close();
    }
  }
  console.log(total === 0 ? '\n問題なし' : `\n見つかった問題: ${total} 件`);
  await browser.close();
})();
