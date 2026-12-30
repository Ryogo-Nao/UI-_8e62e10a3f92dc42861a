// 画面を撮る道具。 使い方: node tools/shot.mjs "preview.html?file=trees.js&make=createTree" 出力.png [幅 高さ]
// THREE_DIR に npm で入れた three のフォルダを指定すると、CDN の代わりにそれを使う。
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [, , url, out, w = 1184, h = 664] = process.argv;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript' };
const server = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' }).end(fs.readFileSync(f));
}).listen(0);
await new Promise((r) => server.once('listening', r));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
if (process.env.THREE_DIR) await page.route('https://cdn.jsdelivr.net/npm/three@*/**', (r) => r.fulfill({
  path: path.join(process.env.THREE_DIR, new URL(r.request().url()).pathname.replace(/^\/npm\/three@[^/]+/, '')), contentType: 'text/javascript' }));
page.on('console', (m) => /GPU stall/.test(m.text()) || console.log(`[${m.type()}]`, m.text().slice(0, 1500)));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${server.address().port}/${url}`);
await page.waitForFunction('window.ready===true', null, { timeout: 30000 }).catch(() => console.log('NOT READY'));
await page.screenshot({ path: out });
await browser.close(); server.close();
