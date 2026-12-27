'use strict';

/**
 * ブラウザから落としたものが、種類ごとのフォルダへ入るかを本物で見る。
 *
 * 落とす仕掛け（will-download）は Electron の session が持つので、
 * 作り物では確かめられない。ここでは手元で小さな配信を立て、本物の
 * session で本当に落として、出来上がった場所を書き出す。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { app, BrowserWindow } = require('electron');

const argOf = (head) => {
  const found = process.argv.find((a) => a.startsWith(head));
  return found ? found.slice(head.length) : '';
};

app.commandLine.appendSwitch('no-sandbox');

/** 落とさせるもの。name が付く / 付かない、名乗る / 名乗らないを混ぜる */
const FILES = [
  { at: '/shiryou.pdf', type: 'application/pdf', body: '%PDF-1.4 ' },
  { at: '/e.png', type: 'image/png', body: 'png' },
  { at: '/u.gif', type: 'image/gif', body: 'gif' },
  { at: '/m.mp4', type: 'video/mp4', body: 'mp4' },
  { at: '/z.zip', type: 'application/zip', body: 'zip' },
  // 中身を名乗らない。拡張子のほうで見分けるしかない
  { at: '/nanoru.xlsx', type: 'application/octet-stream', body: 'xlsx' },
  // どちらも手掛かりが無い
  { at: '/nazo', type: 'application/octet-stream', body: '?' }
];

app.whenReady().then(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'douga-dl-'));
  const settings = require('../../src/main/settings');
  settings.set({
    downloadDir: work,
    sortByKind: argOf('--sort=') !== 'off',
    kindFolders: JSON.parse(argOf('--names=') || '{}'),
    folderPattern: argOf('--pattern=')
  });

  const browse = require('../../src/main/browse');
  browse.attach();

  const server = http.createServer((req, res) => {
    const found = FILES.find((f) => f.at === req.url);
    if (!found) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': found.type,
      'Content-Disposition': `attachment; filename="${path.basename(found.at)}"`
    });
    res.end(found.body);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const port = server.address().port;

  const win = new BrowserWindow({
    show: false,
    webPreferences: { partition: browse.PARTITION }
  });

  const landed = [];
  const done = new Promise((ok) => {
    let left = FILES.length;
    browse.on('download', (info) => {
      if (info.state !== 'completed' && info.state !== 'cancelled' && info.state !== 'interrupted') return;
      landed.push({ state: info.state, path: path.relative(work, info.path) });
      left -= 1;
      if (left <= 0) ok();
    });
  });

  for (const file of FILES) win.webContents.downloadURL(`http://127.0.0.1:${port}${file.at}`);
  await Promise.race([done, new Promise((ok) => setTimeout(ok, 20000))]);

  // 本当にそこに在るかも見る。書き出しただけで中身が無いことがある
  const made = landed.map((one) => ({
    ...one,
    there: fs.existsSync(path.join(work, one.path)),
    path: one.path.split(path.sep).join('/')
  }));
  made.sort((a, b) => a.path.localeCompare(b.path));
  console.log('LANDED ' + JSON.stringify(made));
  server.close();
  app.exit(0);
});
