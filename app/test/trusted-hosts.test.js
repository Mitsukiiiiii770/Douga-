'use strict';

/**
 * 取得元の確認を検証する。
 *
 * このアプリは「落としたものが動く」ものを 2 つ取得する:
 *   - yt-dlp / ffmpeg / aria2c … 落としてそのまま実行する
 *   - 自身のソース一式       … 入れ替えて次の起動で動く
 *
 * HTTPS は途中の改竄を防ぐが、別のホストへ誘導された場合は防げない。
 * リダイレクトは GitHub の配布に必要なので禁止できず、飛び先を限る形にした。
 * ここが緩むと、そのまま任意のコードが動くことになる。
 */

const fs = require('fs');
const path = require('path');
const { group, check, done } = require('./helper');
const trusted = require('../src/shared/trusted-hosts');

(() => {
  group('許す配信元');
  check('GitHub 本体', trusted.isTrusted('https://github.com/a/b/releases/download/x/y.exe'));
  check('Releases の実体', trusted.isTrusted('https://objects.githubusercontent.com/x'));
  check('ソースの書庫', trusted.isTrusted('https://codeload.github.com/a/b/zip/refs/heads/v1'));
  check('API', trusted.isTrusted('https://api.github.com/repos/a/b/commits/v1'));
  check('その下のホスト', trusted.isTrusted('https://release-assets.githubusercontent.com/x'));

  group('拒む先');
  check('無関係なホスト', !trusted.isTrusted('https://evil.example/yt-dlp.exe'));
  check(
    '名前が前に付いているだけ',
    !trusted.isTrusted('https://github.com.evil.example/x'),
    '末尾一致で見るため釣られない'
  );
  check(
    '名前を含むだけ',
    !trusted.isTrusted('https://notgithub.com/x'),
    '区切りを見るので部分一致しない'
  );
  check('平文', !trusted.isTrusted('http://github.com/x'), '途中で差し替えられる');
  check('別の方式', !trusted.isTrusted('file:///C:/evil.exe'));
  check('壊れた URL', !trusted.isTrusted('これは URL ではない'));
  check('空', !trusted.isTrusted(''));

  group('断り方');
  const message = trusted.refusal('https://evil.example/x.exe');
  check('どこへ飛ばされたか隠さない', message.includes('evil.example'), message);
  check('壊れた URL でも文言になる', typeof trusted.refusal('???') === 'string');

  group('実際に使われている');
  const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', 'src', p), 'utf8');
  const binaries = read('main/binaries.js');
  const update = read('main/update.js');

  check(
    '実行ファイルの取得で確かめている',
    /isTrusted\(url\)/.test(binaries),
    '落としてそのまま実行するため'
  );
  check(
    'リダイレクトを追う前に確かめている',
    binaries.indexOf('isTrusted(url)') < binaries.indexOf('res.headers.location'),
    '追った先も毎回通るように、取りに行く前で見る'
  );
  check(
    '自身のソースの取得でも確かめている',
    /isTrusted\(url\)/.test(update),
    '入れ替えたソースは次の起動で動く'
  );

  done('trusted-hosts');
})();
