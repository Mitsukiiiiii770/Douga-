'use strict';

/**
 * もう落としてあるファイルを、後から種類ごとに分ける。
 *
 * これは人のファイルを動かす操作なので、間違えたときの被害が大きい。
 * 組み立てだけでなく、本当に動かすところと、元へ戻すところまで、
 * 実際のファイルで確かめる。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { group, check, done } = require('./helper');
const shared = require('../src/shared/organize');
const settings = require('../src/main/settings');
const organize = require('../src/main/organize');

const cfg = { sortByKind: true, kindFolders: {} };

(() => {
  group('どこへ動かすかを決める');
  const to = (rel, how) => shared.moveFor(rel, cfg, how).to;
  check('動画は動画のフォルダへ', to('a.mp4') === '動画/a.mp4');
  check('PDF は資料へ', to('しりょう.pdf') === '資料/しりょう.pdf');
  check('GIF は画像と分ける', to('b.gif') === 'GIF/b.gif');
  check('分からないものはその他へ', to('nazo') === 'その他/nazo');
  check('もう分かれているものは動かさない', to('動画/a.mp4') === null);
  check(
    '付け替えた名前でも、分かれていると分かる',
    shared.moveFor('Movies/a.mp4', { sortByKind: true, kindFolders: { video: 'Movies' } }).to === null
  );
  check('落としかけには触らない', to('a.mp4.part') === null);
  check('作りかけにも触らない', to('a.mp4.ytdl') === null);
  check('隠しファイルにも触らない', to('.DS_Store') === null);
  check('何も渡されなくても落ちない', shared.moveFor('', cfg).to === null);

  group('下のフォルダ');
  check('既定では、下のフォルダの中は見ない', to('旅行/a.mp4') === null);
  check(
    '見る設定なら、並びを崩さずに種類の下へ移す',
    to('旅行/a.mp4', { deep: true }) === '動画/旅行/a.mp4'
  );
  check(
    '深い所も崩さない',
    to('2026/旅行/a.mp4', { deep: true }) === '動画/2026/旅行/a.mp4'
  );
  check(
    'もう種類の下に在るものは、深く見ても動かさない',
    to('動画/旅行/a.mp4', { deep: true }) === null
  );
  check('見ない理由も持つ', shared.moveFor('旅行/a.mp4', cfg).why === 'below');
})();

(() => {
  group('全部ぶんの組み立て');
  const made = shared.planFor(['a.mp4', 'b.pdf', 'c.gif', '動画/d.mp4', '.x', 'e.mp4.part'], cfg);
  check('動かすのは 3 件', made.moves.length === 3, made.moves);
  check('残りは理由付きで残る', made.left.length === 3, made.left);
  check('種類ごとに数える', made.counts.video === 1 && made.counts.doc === 1, made.counts);
  check('言葉にできる', shared.summaryFor(made).startsWith('3 件'), shared.summaryFor(made));
  check('動かすものが無ければ、そう言う', shared.summaryFor({ moves: [] }).includes('ありません'));

  // 別のフォルダに同じ名前。まとめると 1 つの行き先に 2 つ来る
  const clash = shared.planFor(['x/a.mp4', 'y/a.mp4'], cfg, { deep: true });
  check('ぶつかったら番号を足す', clash.moves[1].to === '動画/y/a.mp4', clash.moves);

  const same = shared.planFor(['a.mp4', '動画/a.mp4'], cfg);
  check(
    'もう在るものとぶつかっても上書きしない',
    same.moves[0].to === '動画/a (1).mp4',
    same.moves
  );
})();

(() => {
  group('本当に動かす');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'douga-organize-'));
  const put = (rel, body) => {
    const at = path.join(base, ...rel.split('/'));
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, body || rel);
  };
  put('eiga.mp4');
  put('shiryou.pdf');
  put('ugoku.gif');
  put('oto.mp3');
  put('nazo');
  put('まだ.mp4.part');
  put('旅行/umi.mp4');
  put('動画/sumi.mp4');

  settings.set({ downloadDir: base, sortByKind: true, kindFolders: {}, folderPattern: '' });
  organize.useFile(path.join(base, '.organize-log.json'));

  const made = organize.plan({});
  check('一覧が出る', made.moves.length === 5, made.moves.map((m) => m.from));
  check('この時点ではまだ動かない', fs.existsSync(path.join(base, 'eiga.mp4')));

  const ran = organize.run({});
  check('5 件動く', ran.moved === 5, ran);
  check('失敗はない', ran.failed.length === 0, ran.failed);
  check('動画が入る', fs.existsSync(path.join(base, '動画', 'eiga.mp4')));
  check('資料が入る', fs.existsSync(path.join(base, '資料', 'shiryou.pdf')));
  check('GIF が入る', fs.existsSync(path.join(base, 'GIF', 'ugoku.gif')));
  check('音声が入る', fs.existsSync(path.join(base, '音声', 'oto.mp3')));
  check('その他が入る', fs.existsSync(path.join(base, 'その他', 'nazo')));
  check('元の場所には残らない', !fs.existsSync(path.join(base, 'eiga.mp4')));
  check('落としかけは残す', fs.existsSync(path.join(base, 'まだ.mp4.part')));
  check('下のフォルダは触らない', fs.existsSync(path.join(base, '旅行', 'umi.mp4')));
  check('もう分かれているものは、そのまま', fs.existsSync(path.join(base, '動画', 'sumi.mp4')));
  check('中身は変わらない', fs.readFileSync(path.join(base, '動画', 'eiga.mp4'), 'utf8') === 'eiga.mp4');

  group('元に戻す');
  check('戻せる記録がある', organize.canUndo() === true);
  const back = organize.undo();
  check('5 件戻る', back.undone === 5, back);
  check('元の場所に戻る', fs.existsSync(path.join(base, 'eiga.mp4')));
  check('移した先は空になる', !fs.existsSync(path.join(base, '動画', 'eiga.mp4')));
  check('元から在った分は動かさない', fs.existsSync(path.join(base, '動画', 'sumi.mp4')));
  check('二度は戻せない', organize.canUndo() === false);
  check('戻す分が無ければ、そう言う', !!organize.undo().error);

  group('取り込み中のものには触らない');
  const busy = organize.plan({ busy: [path.join(base, 'eiga.mp4')] });
  check(
    '触らないと言われたものは入らない',
    !busy.moves.some((one) => one.from === 'eiga.mp4'),
    busy.moves.map((m) => m.from)
  );

  group('下のフォルダも見る');
  const deep = organize.run({ deep: true });
  check('下のフォルダの分も動く', fs.existsSync(path.join(base, '動画', '旅行', 'umi.mp4')), deep);
  check('空になったフォルダは片付ける', !fs.existsSync(path.join(base, '旅行')));
  check('保存先そのものは消さない', fs.existsSync(base));
  organize.undo();
  check('深く分けた分も戻せる', fs.existsSync(path.join(base, '旅行', 'umi.mp4')));
})();

done('organize');
