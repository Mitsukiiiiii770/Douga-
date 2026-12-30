'use strict';

/**
 * テストランナー。各テストは electron の差し替えとグローバル状態
 * （設定ファイル・キュー・ブリッジ）を持つため、独立したプロセスで動かす。
 */

const path = require('path');
const { spawnSync } = require('child_process');

const suites = [
  'engine.test.js',
  'quality.test.js',
  'title.test.js',
  'postprocess.test.js',
  'site-hints.test.js',
  'fallback.test.js',
  'manifest-order.test.js',
  'hls.test.js',
  'stream-detect.test.js',
  'detect.test.js',
  'diagnostics.test.js',
  'trusted-hosts.test.js',
  'update.test.js',
  'updater-packaged.test.js',
  'launcher.test.js',
  'outpath.test.js',
  'browse.test.js',
  'browse-store.test.js',
  'foldering.test.js',
  'credentials.test.js',
  'release-notes.test.js',
  'search.test.js',
  'adblock.test.js',
  'context-menu.test.js',
  'new-tab.test.js',
  'background-tabs.test.js',
  'tab-preview.test.js',
  'page-summary.test.js',
  'pip.test.js',
  'top-bar.test.js',
  'panel-layout.test.js',
  'drop-spot.test.js',
  'tab-limit.test.js',
  'kinds.test.js',
  'organize.test.js',
  'split.test.js',
  'page-videos.test.js',
  'page-assets.test.js',
  'drm.test.js',
  'robots.test.js',
  'page-crawl.test.js',
  'window-bounds.test.js',
  'ad-skip.test.js',
  'url-key.test.js',
  'danmaku.test.js',
  'widgets.test.js',
  'home.test.js',
  'gif-clip.test.js',
  'preload.test.js',
  'clipboard.test.js',
  'extension.test.js',
  'extension-state.test.js',
  'bridge.test.js',
  'queue.test.js',
  'persistence.test.js',
  'gifmaker.test.js'
];

let failed = 0;
for (const suite of suites) {
  console.log(`\n=== ${suite} ===`);
  const result = spawnSync(process.execPath, [path.join(__dirname, suite)], {
    stdio: 'inherit'
  });
  if (result.status !== 0) failed++;
}

if (failed > 0) {
  console.error(`\n${failed} 個のテストスイートが失敗しました。`);
  process.exit(1);
}
console.log('\nすべてのテストスイートが成功しました。');
