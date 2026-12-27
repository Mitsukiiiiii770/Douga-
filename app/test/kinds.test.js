'use strict';

/**
 * 落としたものを種類ごとに分ける。
 *
 * 見分けを間違えると、探しても見付からない所へ入る。相手が名乗った
 * 種類と拡張子だけで決め、どちらにも当たらなければ「その他」へ入れる。
 * フォルダ名はそのまま OS に渡るので、使えない字が残っていると
 * 保存の段階で失敗する。
 */

const path = require('path');
const { group, check, done } = require('./helper');
const kinds = require('../src/shared/kinds');

(() => {
  group('名乗られた種類で見分ける');
  check('動画', kinds.kindOf({ mime: 'video/mp4' }) === 'video');
  check('音声', kinds.kindOf({ mime: 'audio/mpeg' }) === 'audio');
  check('画像', kinds.kindOf({ mime: 'image/png' }) === 'image');
  check('GIF は画像と分ける', kinds.kindOf({ mime: 'image/gif' }) === 'gif');
  check('PDF は資料', kinds.kindOf({ mime: 'application/pdf' }) === 'doc');
  check('Word も資料', kinds.kindOf({ mime: 'application/msword' }) === 'doc');
  check(
    'Excel（新しい形）も資料',
    kinds.kindOf({
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    }) === 'doc'
  );
  check('ただの文も資料', kinds.kindOf({ mime: 'text/plain; charset=utf-8' }) === 'doc');
  check('zip は書庫', kinds.kindOf({ mime: 'application/zip' }) === 'archive');
  check('知らない種類はその他', kinds.kindOf({ mime: 'application/x-nazo' }) === 'other');
})();

(() => {
  group('名乗らないときは拡張子で見分ける');
  check('何も分からなければその他', kinds.kindOf({}) === 'other');
  check('渡されなくても落ちない', kinds.kindOf() === 'other');
  check('名前から', kinds.kindOf({ name: '講義資料.pdf' }) === 'doc');
  check('大文字でも', kinds.kindOf({ name: 'A.PDF' }) === 'doc');
  check('URL から', kinds.kindOf({ url: 'https://a.example/b/c.mp4' }) === 'video');
  check(
    'URL の ? より後ろは名前ではない',
    kinds.kindOf({ url: 'https://a.example/b/c.webp?w=800&t=.mp4' }) === 'image'
  );
  check(
    '中身不明と名乗られたら、拡張子のほうを見る',
    kinds.kindOf({ mime: 'application/octet-stream', name: 'x.zip' }) === 'archive'
  );
  check('名前が先、URL は後', kinds.kindOf({ name: 'a.png', url: 'https://a.example/b.mp4' }) === 'image');
  check('拡張子が無ければその他', kinds.kindOf({ name: 'README' }) === 'other');
  check('点で終わるだけなら拾わない', kinds.kindOf({ name: 'a.' }) === 'other');
  check('長すぎるものは拡張子と見ない', kinds.kindOf({ name: 'a.especially' }) === 'other');
  check('隠しファイルを拡張子と見ない', kinds.kindOf({ name: '.gitignore' }) === 'other');
})();

(() => {
  group('分け先の名前');
  check('既定は日本語', kinds.folderOf('video') === '動画');
  check('付け替えられる', kinds.folderOf('video', { video: 'Movies' }) === 'Movies');
  check('空にしたら既定に戻す', kinds.folderOf('video', { video: '  ' }) === '動画');
  check('知らない種類はその他', kinds.folderOf('なにか') === 'その他');
  check(
    'フォルダに使えない字は直す',
    kinds.folderOf('video', { video: 'a/b:c' }) === 'a_b_c',
    kinds.folderOf('video', { video: 'a/b:c' })
  );
  check(
    '上の階層へ逃がさない',
    !kinds.folderOf('video', { video: '../../etc' }).includes('..' + path.sep)
  );
  check('全てに名前がある', kinds.KINDS.every((k) => k.id && k.name && k.folder));
  check('その他が在る', kinds.KINDS.some((k) => k.id === kinds.OTHER));
})();

(() => {
  group('保存先を組み立てる');
  const at = new Date(2026, 11, 4);
  const place = (cfg, input) => kinds.subfolderFor(cfg, { at, ...input });

  check(
    '種類ごとに分ける',
    place({ sortByKind: true }, { kind: 'doc' }) === '資料'
  );
  check(
    '分けない設定なら入れない',
    place({ sortByKind: false }, { kind: 'doc' }) === ''
  );
  check(
    '種類の下で、さらにサイトごと',
    place({ sortByKind: true, folderPattern: 'site' }, {
      kind: 'video',
      pageUrl: 'https://www.example.com/v'
    }) === '動画/example.com'
  );
  check(
    '分けない設定でも、サイトごとは今までどおり',
    place({ sortByKind: false, folderPattern: 'site' }, {
      kind: 'video',
      pageUrl: 'https://www.example.com/v'
    }) === 'example.com'
  );
  check(
    '日付とも重ねられる',
    place({ sortByKind: true, folderPattern: 'site/date' }, {
      kind: 'gif',
      pageUrl: 'https://a.example/v'
    }) === 'GIF/a.example/2026-12-04'
  );
  check(
    '種類が分からなければその他へ',
    place({ sortByKind: true }, {}) === 'その他'
  );
  check('設定が渡されなくても落ちない', kinds.subfolderFor(null, { kind: 'video' }) === '動画');

  const out = kinds.resolveOutDir(path.join('/tmp', 'dl'), { sortByKind: true }, { kind: 'image' });
  check('本当の道になる', out === path.join('/tmp', 'dl', '画像'), out);
  check(
    '分けなければ元のまま',
    kinds.resolveOutDir('/tmp/dl', { sortByKind: false }, { kind: 'image' }) === '/tmp/dl'
  );
})();

done('kinds');
