'use strict';

/**
 * 更新で何が変わったかの覚書。
 *
 * 機能を足しても、どこにあるか分からなければ無いのと同じ。
 * 更新した直後に、変わった点と使い方を一度だけ出す。
 *
 * 書き方の決まり:
 *   what … 何ができるようになったか。一行
 *   how  … どこを押せば使えるか。一行
 *   長い説明は README に置き、ここには置かない。
 *
 * 版ごとに持つが、出すかどうかは中身が変わったかで決める。
 * ソースのまま更新していると版の番号は動かないため、
 * 番号だけを見ていると新しい項目を出しそびれる。
 */

const NOTES = {
  '0.2.0': [
    {
      id: 'dup-warn',
      what: '同じ動画を前に落としていると知らせます',
      how: '解析すると、取り込み済みなら日付と保存場所が出ます'
    },
    {
      id: 'done-notify',
      what: '終わったら通知が出ます',
      how: '高画質化のような長い処理向け。設定 → ダウンロード動作 で切れます'
    },
    {
      id: 'bulk-add',
      what: '複数の URL をまとめて追加できます',
      how: 'ダウンロードタブの「まとめて」から、1 行に 1 つ貼ります'
    },
    {
      id: 'folder-split',
      what: '保存先をサイトごと・日付ごとに分けられます',
      how: '設定 → ダウンロード動作 → 保存先の分け方'
    },
    {
      id: 'queue-filter',
      what: 'キューを題名や URL で絞り込めます',
      how: 'キュータブの上の欄に入力します'
    },
    {
      id: 'rate-limit',
      what: '取得の速度に上限を付けられます',
      how: '設定 → ダウンロード動作 → 速度の上限（例: 2M）'
    },
    {
      id: 'clip-url',
      what: 'URL をコピーすると取り込みを促します',
      how: '動画のページでコピーするだけ。中身は保存しません'
    },
    {
      id: 'enhance-sample',
      what: '高画質化の効果を 10 秒で試せます',
      how: 'キューの完了済みにある「10秒お試し」。元と処理後を書き出します'
    },
    {
      id: 'detect-log',
      what: '取れないサイトの原因を書き出せます',
      how: '設定 → 検出ログを書き出す。何を見て何を捨てたかが残ります'
    }
  ],

  '0.3.0': [
    {
      id: 'adblock',
      what: 'アプリ内ブラウザに広告ブロックが付きました',
      how: '既定で有効。ポップアップ広告も止めます'
    },
    {
      id: 'save-login',
      what: 'アプリ内ブラウザがログイン情報を覚えます',
      how: 'ログインすると上に「覚えますか？」と出ます。次からは自動で入ります。一覧と削除は 設定 → アプリ内ブラウザ'
    },
    {
      id: 'bookmark-bar',
      what: 'ブックマークバーが出せます',
      how: 'アドレス欄の下に 1 行で並びます。設定 → アプリ内ブラウザ か Ctrl+Shift+B で出し入れ。押すと今のタブ、Ctrl を押しながらなら新しいタブで開きます'
    },
    {
      id: 'bookmark-drag',
      what: 'ブックマークをドラッグで並べ替えられます',
      how: 'バーの中でも、Ctrl+D で開く一覧の中でも、つまんで動かせます'
    },
    {
      id: 'restore-tabs',
      what: '次に開いたとき、前回のタブを続きから出せます',
      how: '設定 → アプリ内ブラウザ →「前回のタブをそのまま出す」。見ていた位置と動画の再生位置も戻ります。既定は切ってあります'
    },
    {
      id: 'history-one',
      what: '履歴は押した 1 件だけ消えます',
      how: '同じページのものをまとめて消したいときは 設定 → アプリ内ブラウザ で変えられます（計測用の付け足しが違っても同じページとして消えます）'
    },
    {
      id: 'browser-tabs',
      what: 'アプリ内ブラウザがタブ・ブックマーク・履歴に対応しました',
      how: 'Ctrl+T で新しいタブ、Ctrl+D でブックマーク、Ctrl+H で履歴'
    },
    {
      id: 'background-tab',
      what: '新しいタブは裏で開き、読み込んだうえで再生を止めておきます',
      how: '読んでいる画面はそのままで、タブには題が出ます。音を消すだけでは動画が流れ続けるので、再生そのものを止めます。表に出すと、止めたものだけ動いて音も戻ります。設定 → アプリ内ブラウザ →「裏で開いたタブ」で、音を消すだけ・読み込まない・そのまま読み込む にも変えられます'
    },
    {
      id: 'tab-card',
      what: 'タブに標準を合わせると、小窓にそのページが映ります',
      how: '覗いている間だけ動き、音は消したままです。離すとまた止まります。設定 → アプリ内ブラウザ で、映すのをやめて題と絵だけにすることも、小窓そのものを切ることもできます'
    },
    {
      id: 'pip',
      what: '動画を小さく浮かせて、他のことをしながら見られます',
      how: 'ブラウザの「浮かせる」を押すか、Ctrl+Shift+P。右クリックからも出せます。浮かせた動画は、別のタブへ移っても止まりません。もう一度押すと戻ります'
    },
    {
      id: 'first-tab-fix',
      what: '前回のタブを開き直すと、1 枚目が白紙になっていたのを直しました',
      how: '設定 → アプリ内ブラウザ →「前回のタブをそのまま出す」を入れている場合です'
    },
    {
      id: 'window-bounds',
      what: '前に閉じたときの大きさと位置で開きます',
      how: '最大化していたかも覚えます。画面を外したあとは、見える所へ収め直します'
    },
    {
      id: 'context-menu',
      what: '右クリックで品書きが出るようになりました',
      how: 'アプリ内ブラウザで右クリック。戻る・再読み込み・リンクを新しいタブで・画像を保存・この動画を取り込む・検証。入力欄では貼り付けもできます'
    },
    {
      id: 'editor-tab',
      what: '「編集」タブが増えました',
      how: 'キューの完了済みにある「編集」から、その動画を開けます。切って・つないで・テロップや画像を重ねられます（配布を始めるまでは案内だけが出ます）'
    },
    {
      id: 'gif-clip',
      what: 'キューから直接 GIF を切り出せます',
      how: '完了済みの「GIF切り出し」から。GIF タブの取り込みが要らないので、取り込めないときの控えにもなります'
    },
    {
      id: 'home-cards',
      what: 'ダウンロードタブの空いている場所に好きなものを置けます',
      how: '「組み替える」から選びます。札はつまんで並べ替え、幅も変えられます（進行中・最近落としたもの・よく見るサイト・見たけど落としていない・ブックマーク・自分で決めたリンク・メモ・保存先の空き）'
    },
    {
      id: 'danmaku',
      what: '生配信のコメントを映像の上に流せます（弾幕）',
      how: 'ブラウザの「弾幕」ボタンで入切。速さ・大きさ・行数は 設定 → アプリ内ブラウザ'
    },
    {
      id: 'ad-skip',
      what: '再生の途中に挟まる広告を飛ばします',
      how: '何もしなくても働きます。設定 →「広告・計測を止める」を切ると止まります'
    },
    {
      id: 'tab-drag',
      what: 'ブラウザのタブをドラッグで並べ替えられます',
      how: 'タブをつまんで動かします。Ctrl+1〜9 の番号もこの並びに従います'
    },
    {
      id: 'gif-tab',
      what: 'ダウンロードした動画から GIF を作れます',
      how: 'キューの「GIF にする」か、GIF タブから。最初に一度だけ部品（約 21MB）を取り込みます'
    }
  ]
};

/** その版の覚書。無ければ空 */
function notesFor(version) {
  const key = String(version || '');
  return (NOTES[key] || []).map((entry) => ({ ...entry, version: key }));
}

/**
 * 全ての項目。どの版のものかを添えて 1 本につなぐ。
 *
 * 新しい版が先。並べて出したとき、今回の分が上に来る。
 */
function allNotes() {
  return Object.keys(NOTES)
    .sort(compareVersion)
    .reverse()
    .flatMap((version) => NOTES[version].map((entry) => ({ ...entry, version })));
}

/** 0.10.0 が 0.9.0 より新しいことを数で比べる。文字の並びでは逆になる */
function compareVersion(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

/** 版ごとにまとめる。出す側が見出しを付けられるように */
function groupByVersion(entries) {
  const groups = [];
  for (const entry of entries || []) {
    const last = groups[groups.length - 1];
    if (last && last.version === entry.version) last.entries.push(entry);
    else groups.push({ version: entry.version, entries: [entry] });
  }
  return groups;
}

function idsOf(entries) {
  return (entries || []).map((e) => e.id);
}

/**
 * まだ見せていない項目だけを返す。
 *
 * 版の番号では決めない。ソースのまま更新していると番号は動かないので、
 * 番号で見ると新しい項目を出しそびれる。かといって「中身が 1 つでも
 * 変われば全部出す」作りでは、前に読んだ分まで毎回並ぶ。
 * 項目ごとに印を持たせ、増えた分だけを出す。
 */
function unseen(entries, seen) {
  const known = new Set(Array.isArray(seen) ? seen : []);
  return (entries || []).filter((e) => e && !known.has(e.id));
}

module.exports = { NOTES, notesFor, allNotes, groupByVersion, compareVersion, idsOf, unseen };
