'use strict';

/**
 * 静的検査の設定。
 *
 * 目的は見た目を揃えることではなく、動かさないと分からない類の不具合を
 * 先に見つけること。実際このコードでは、消した関数を参照したままの箇所が
 * 「構文は通るが実行すると落ちる」形で残っていたことがある。
 *
 * 場所ごとに使える大域変数が違う（主処理は Node、画面はブラウザ、
 * 拡張機能は Chrome）ため、まとめず分けて宣言する。
 */

const node = {
  require: 'readonly',
  module: 'writable',
  exports: 'writable',
  process: 'readonly',
  console: 'readonly',
  __dirname: 'readonly',
  __filename: 'readonly',
  Buffer: 'readonly',
  URL: 'readonly',
  TextDecoder: 'readonly',
  AbortController: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
  setInterval: 'readonly',
  clearInterval: 'readonly',
  setImmediate: 'readonly',
  queueMicrotask: 'readonly',
  // Node 18 以降は fetch も大域にある
  fetch: 'readonly',
  crypto: 'readonly'
};

const browser = {
  window: 'readonly',
  document: 'readonly',
  navigator: 'readonly',
  location: 'readonly',
  alert: 'readonly',
  fetch: 'readonly',
  XMLHttpRequest: 'readonly',
  MutationObserver: 'readonly',
  Event: 'readonly',
  URL: 'readonly',
  crypto: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
  setInterval: 'readonly',
  clearInterval: 'readonly',
  console: 'readonly'
};

const extension = {
  ...browser,
  chrome: 'readonly',
  self: 'readonly',
  AbortController: 'readonly',
  globalThis: 'readonly',
  importScripts: 'readonly'
};

const rules = {
  'no-undef': 'error',
  // 引数の使い残しは、受け取る形を揃えるために起きるので見逃す。
  // { controller, ...rest } は「rest から除く」ための書き方なので同様
  'no-unused-vars': [
    'error',
    { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }
  ],
  'no-unreachable': 'error',
  'no-dupe-keys': 'error',
  'no-dupe-args': 'error',
  'no-duplicate-case': 'error',
  'no-self-compare': 'error',
  'no-constant-condition': ['error', { checkLoops: false }],
  'no-fallthrough': 'error',
  'require-atomic-updates': 'off',
  eqeqeq: ['error', 'always', { null: 'ignore' }]
};

module.exports = [
  {
    ignores: ['**/node_modules/**', 'app/dist/**', 'versions/**', 'app/bin/**']
  },
  {
    files: ['app/src/main/**/*.js', 'app/src/preload/**/*.js', 'app/src/shared/**/*.js', 'tools/**/*.js', 'app/test/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: node },
    rules
  },
  {
    // ページの中で動く係。Node の require と DOM の両方を使う
    files: ['app/src/preload/webview.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...node, ...browser, window: 'readonly', Event: 'readonly' }
    },
    rules
  },
  {
    files: ['app/src/renderer/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: browser },
    rules
  },
  {
    files: ['extension/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: extension },
    rules
  },
  {
    // 画面へ差し込んで使うもの。ページ側の世界で動く
    files: ['extension/net-hook.js', 'extension/content.js', 'extension/page-meta.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'script', globals: extension },
    rules
  },
  {
    // ポップアップと設定画面は ES モジュールで書いている
    files: ['extension/popup.js', 'extension/options.js', 'extension/app-client.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: extension },
    rules
  }
];
