// 完成ページを順番に撮る道具。 使い方: node tools/tour.mjs 出力フォルダ [幅 高さ] [全景,tree,...]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [, , out, w = 1184, h = 664, only] = process.argv; fs.mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end();
  r.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' }).end(fs.readFileSync(f));
}).listen(0); await new Promise((r) => server.once('listening', r));
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } });
if (process.env.THREE_DIR) await p.route('https://cdn.jsdelivr.net/npm/three@*/**', (r) => r.fulfill({ contentType: 'text/javascript',
  path: path.join(process.env.THREE_DIR, new URL(r.request().url()).pathname.replace(/^\/npm\/three@[^/]+/, '')) }));
p.on('console', (m) => /GPU stall|ERR_|404/.test(m.text()) || console.log(`[${m.type()}]`, m.text().slice(0, 1200)));
p.on('pageerror', (e) => { console.log('[pageerror]', e.message); process.exit(1); });   // エラーなら待たずに終わる
const t0 = Date.now(); await p.goto(`http://localhost:${server.address().port}/index.html`);
await p.waitForFunction('window.ready===true', null, { timeout: 45000 }); console.log('ready', Date.now() - t0, 'ms');
const want = (n) => !only || only.split(',').includes(n);
const snap = async (n) => { await p.waitForTimeout(700); await p.screenshot({ path: path.join(out, n + '.png'), timeout: 120000 }); console.log(n, JSON.stringify(await p.evaluate(() => meadow.info()))); };
if (want('meadow')) {
  await p.evaluate(() => meadow.advance(5)); await snap('meadow');
  await p.evaluate(() => { meadow.press('near'); meadow.advance(2.5); }); await snap('meadow_near');
  await p.evaluate(() => { meadow.press('near'); meadow.advance(2); meadow.press('cast'); }); await p.waitForTimeout(700);
  await p.evaluate(() => meadow.advance(0.7)); await snap('meadow_magic');
}
for (const n of ['tree', 'grass', 'land', 'rock', 'hero', 'magic', 'sky']) if (want(n)) {
  const c = await p.evaluate((n) => { meadow.open(n); meadow.advance(1); return document.querySelectorAll('#dots button').length; }, n);
  for (let i = 0; i < c; i++) { await p.evaluate((i) => { meadow.go(i); meadow.advance(1.5); }, i); await snap(`${n}${i}`); }
}
await b.close(); server.close();
