'use strict';

/** gifmaker の代役。配布物の約束どおりに、標準入出力でやり取りする */

const { mode, version } = JSON.parse(require('fs').readFileSync('gifmaker.json', 'utf8'));
const tell = (message) => process.stdout.write(JSON.stringify(message) + '\n');

if (mode === 'broken') {
  console.error('部品が足りません');
  process.exit(1);
}

const url = 'http://127.0.0.1:50000/?embed=1&theme=dark';
process.stdout.write('JSON ではない行\n');
tell({ event: '知らない出来事' });
tell({ event: 'ready', url, version, protocol: 1, args: process.argv.slice(2) });

let rest = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (text) => {
  const lines = (rest + text).split('\n');
  rest = lines.pop();
  for (const line of lines) {
    const message = JSON.parse(line);
    if (message.command === 'output_dir') tell({ event: 'saved', path: message.path, name: 'a.gif', size: 1 });
    if (message.command !== 'open') continue;
    if (message.path.includes('無い')) tell({ event: 'failed', id: message.id, message: '動画が見つかりません。' });
    else tell({ event: 'opened', id: message.id, url: `${url}#source=abc` });
  }
});
process.stdin.on('end', () => process.exit(0));
