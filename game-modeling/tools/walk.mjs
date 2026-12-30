// 歩く操作を自動で試す道具。 使い方: node tools/walk.mjs 出力フォルダ [phone]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), [, , out, kind] = process.argv; fs.mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end();
  r.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' }).end(fs.readFileSync(f));
}).listen(0); await new Promise((r) => server.once('listening', r));
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage(kind ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1184, height: 664 } });
if (process.env.THREE_DIR) await p.route('https://cdn.jsdelivr.net/npm/three@*/**', (r) => r.fulfill({ contentType: 'text/javascript',
  path: path.join(process.env.THREE_DIR, new URL(r.request().url()).pathname.replace(/^\/npm\/three@[^/]+/, '')) }));
let bad = 0; const check = (ok, text) => { console.log(ok ? 'OK ' : 'NG ', text); if (!ok) bad++; };
p.on('pageerror', (e) => { console.log('[pageerror]', e.message); process.exit(1); });
await p.goto(`http://localhost:${server.address().port}/index.html`); await p.waitForFunction('window.ready===true', null, { timeout: 45000 });
const run = (s) => p.evaluate((s) => meadow.advance(s), s), shot = (n) => p.screenshot({ path: path.join(out, n + '.png') });
const me = () => p.evaluate(() => ({ x: meadow.walker.x, z: meadow.walker.z, yaw: meadow.walker.yaw, speed: meadow.walker.speed }));
await run(5);
if (kind) {
  await p.tap('#walk'); await run(1.5); await shot('p0');
  const box = await p.locator('#stick').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2, a = await me();
  const touch = (type, x, y) => p.evaluate(([type, x, y]) => document.getElementById('stick').dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, bubbles: true })), [type, x, y]);
  await p.evaluate(() => { Element.prototype.setPointerCapture = () => {}; });
  await touch('pointerdown', cx, cy - 25); await run(1.5); const w = await me(); check(w.z < a.z - 1 && w.speed < 1.8, `スティックを少したおすと奥へ歩く (${w.speed.toFixed(2)} m/s)`); await shot('p1');
  await touch('pointermove', cx + 60, cy); await run(1.5); const r = await me(); check(r.speed > 3, `大きくたおすと走る (${r.speed.toFixed(2)} m/s)`); await shot('p2');
  await touch('pointerup', cx, cy); await run(1); check((await me()).speed === 0, '指を離すと止まる');
} else {
  const a = await me();
  await p.keyboard.down('KeyW'); await run(2.2); let m = await me();
  check(m.z < a.z - 2 && Math.abs(m.speed - 1.7) < 0.1, `W で奥へ歩く (z ${a.z} → ${m.z.toFixed(2)}, ${m.speed.toFixed(2)} m/s)`); await shot('w1');
  await p.keyboard.down('Shift'); await p.keyboard.down('KeyD'); await run(0.9); m = await me(); check(m.speed > 3.2, `Shift で走る (${m.speed.toFixed(2)} m/s)`); await shot('w2');
  await p.keyboard.up('Shift'); await p.keyboard.up('KeyD'); await p.keyboard.up('KeyW'); await run(1); m = await me(); check(m.speed === 0, 'キーを離すと止まる'); await shot('w3');
  await p.click('#cast'); await run(1.3); await shot('w4'); await p.keyboard.down('KeyS'); await run(2); await shot('w5'); await p.keyboard.up('KeyS');
  // 目をつぶって歩き回らせ、物の中や範囲の外に入らないかを調べる（約10分ぶん）
  const hit = await p.evaluate(() => { const { walker: w } = meadow; let deep = 0, a = 0, far = [0, 0], trip = 0, stuck = 0, still = 0;
    for (let i = 0; i < 18000; i++) { if (i % 40 === 0) a = Math.sin(i * 12.9898) * 43758.5 % 6.283; const x = w.x, z = w.z; w.step(1 / 30, Math.sin(a), Math.cos(a));
      deep = Math.max(deep, w.overlap()); const d = Math.hypot(w.x - x, w.z - z); trip += d; still = d < 0.001 ? still + 1 : 0; stuck = Math.max(stuck, still / 30); far = [Math.max(far[0], Math.abs(w.x)), Math.max(far[1], Math.abs(w.z))]; }
    return { deep, far, trip, stuck, ok: Number.isFinite(w.x) }; });
  check(hit.ok && hit.deep < 0.03 && hit.trip > 800 && hit.stuck < 8 && hit.far[0] <= 15 && hit.far[1] <= 30, `ぶつかり判定 ${JSON.stringify(hit)}`);
  await p.evaluate(() => { Object.assign(meadow.walker, { x: -2, z: -6.5, yaw: 0, speed: 0 }); }); await run(1.5); await shot('w6');
  await p.evaluate(() => { Object.assign(meadow.walker, { x: 2, z: 20, yaw: 3 }); }); await run(1.5); await shot('w7');
  await p.click('#walk'); await run(3); m = await me(); check(m.z === 4.5, 'やめると、はじめの場所へ戻る'); await shot('w8');
}
await b.close(); server.close(); process.exit(bad ? 1 : 0);
