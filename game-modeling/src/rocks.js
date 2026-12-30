// rocks.js ── 岩と小石。
// 考え方:「その点は岩の表面からどれだけ離れているか」を返す関数(距離の関数 = SDF)を先に作る。
// 外なら +、中なら −、ちょうど表面なら 0。足す・削るが引き算や max/min だけで書けるので、岩を彫るのに向いている。
// 最後に「0 になる所」を網目で拾い集めると、三角形の形になる。
import * as THREE from 'three';
import { clamp, fbm2, lerp, noise2, seeded, smoothstep } from './wave.js';
import { hex, toon } from './air.js';

// ───────────────────────── 1. 距離の関数で岩を彫る ─────────────────────────

/** マス目の数3つ＋種から、いつも同じでたらめな数(0〜1)を作る */
function hash3(x, y, z, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 欠けの模様。空間に点をばらまき「一番近い点」ごとに区切ると、割れた石のような区画になる。
 *  区画ごとに削る深さ(high)と傾きを変える。wide,tall = 区画の大きさ。
 *  点の表を先に作っておき、形を調べる時は表を見るだけにして速くしている。 */
function flakes(wide, tall, seed, blend) {
  const nx = Math.ceil(5.6 / wide) + 3, ny = Math.ceil(2.4 / tall) + 3, nz = nx;
  const spots = new Float32Array(nx * ny * nz * 7);
  for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q += 7) {
    const r = (n) => hash3(i, j, k, seed * 31 + n);
    spots[q] = i + 0.1 + 0.8 * r(0); spots[q + 1] = j + 0.1 + 0.8 * r(1); spots[q + 2] = k + 0.1 + 0.8 * r(2);
    spots[q + 3] = r(3);                                        // 深さ
    for (let n = 4; n < 7; n++) spots[q + n] = r(n) * 2 - 1;    // 傾き
  }
  const out = { high: 0, edge: 0, tone: 0 }, near = new Float64Array(27), who = new Int32Array(27);
  return (x, y, z) => {
    const px = clamp(x / wide + nx / 2, 1, nx - 2), py = clamp(y / tall + 2, 1, ny - 2), pz = clamp(z / wide + nz / 2, 1, nz - 2);
    const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
    let d1 = 99, d2 = 99, n = 0;
    for (let k = cz - 1; k <= cz + 1; k++) for (let j = cy - 1; j <= cy + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
      const q = ((k * ny + j) * nx + i) * 7;
      const dx = px - spots[q], dy = py - spots[q + 1], dz = pz - spots[q + 2], d = dx * dx + dy * dy + dz * dz;
      near[n] = d; who[n++] = q;
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    let sum = 0, high = 0, tone = 0;
    for (let m = 0; m < 27; m++) {                               // 境目だけ隣の区画と混ぜて、段差を急な坂にする
      const w = 1 - (near[m] - d1) / blend, q = who[m];
      if (w <= 0) continue;
      const level = spots[q + 3] + 0.45 * (spots[q + 4] * (px - spots[q]) + spots[q + 5] * (py - spots[q + 1]) + spots[q + 6] * (pz - spots[q + 2]));
      sum += w * w; high += w * w * level; tone += w * w * spots[q + 3];
    }
    out.edge = d2 - d1; out.high = high / sum; out.tone = tone / sum;
    return out;
  };
}

/** 岩の設計図。段階(stage) 0 = 丸い箱だけ、1 = 平面で切る、2 = 欠けも彫る。
 *  ここでは横の半径を 1.38 に固定して考え、最後に好きな大きさへ拡大する。 */
function design(seed) {
  const rand = seeded(seed * 7919 + 5), blocks = [];
  const vary = seed === 1 ? 0 : 1;                               // seed 1 は手で決めた見本の形
  const jit = (v) => vary * (rand() * 2 - 1) * v;

  /** 角の丸い箱を1つ足す。(x,z) 中心、wide 横の半径、high 高さ、deep 奥行きの半径 */
  function block(x, z, wide, high, deep, turn, cuts) {
    const soft = Math.min(high * 0.62, wide * 0.42, deep * 0.6), c = Math.cos(turn), s = Math.sin(turn);
    const bottom = -0.6, half = (high - bottom) / 2, mid = (high + bottom) / 2, planes = [];
    // 平面 (nx,ny,nz) の外側を切り落とす。keep = 中心から平面までの距離
    const push = (nx, ny, nz, keep) => { const l = Math.hypot(nx, ny, nz); planes.push(nx / l, ny / l, nz / l, keep / l); };
    const reach = (nx, ny, nz) => Math.abs(nx) * (wide - soft) + Math.abs(nz) * (deep - soft) + Math.max(0, ny) * (high - soft) + soft;
    cuts(push, reach);
    blocks.push({ x, z, wide, high, deep, soft, c, s, half, mid, planes });
  }
  /** まわりをぐるっと切る平面。1枚ごとに向き・傾き・深さを少しずつ変える */
  const around = (count, bite, start = rand() * 6) => (push, reach) => {
    for (let i = 0; i < count; i++) {
      const a = start + (i + (rand() - 0.5) * 0.55) / count * Math.PI * 2, ny = 0.06 + rand() * 0.30;
      const nx = Math.cos(a), nz = Math.sin(a), l = Math.hypot(1, ny);
      push(nx, ny, nz, reach(nx / l, ny / l, nz / l) * l * (1 - bite * (0.3 + rand() * 0.9)));
    }
    for (let i = 0; i < 5; i++) {                                // 肩を斜めに落とす
      const a = start + 0.6 + (i + rand() * 0.6) * Math.PI / 2.5, tip = 0.62 + rand() * 0.28, nx = Math.cos(a) * Math.sqrt(1 - tip * tip), nz = Math.sin(a) * Math.sqrt(1 - tip * tip), ny = tip;
      push(nx, ny, nz, reach(nx, ny, nz) * (0.80 + rand() * 0.12));
    }
    const a = rand() * 6;                                       // てっぺんを少し傾けて平らに
    push(Math.cos(a) * 0.12, 1, Math.sin(a) * 0.12, reach(0, 1, 0) * 0.95);
  };

  const r = 1.38, high = 0.90 + 0.14, turn = jit(0.5), flip = vary && rand() < 0.5 ? -1 : 1;
  block(0, 0, r, high, 1.02 + jit(0.12), turn, (push) => {
    const cut = (nx, ny, nz, keep) => push(nx + jit(0.16), ny + jit(0.10), nz + jit(0.16), keep * (1 + jit(0.07)));
    push(-0.97, 0.24, 0.08, 1.26);                               // 左
    cut(-0.60, 0.24, 0.76, 1.10); cut(0.14, 0.12, 0.98, 0.90); cut(0.66, 0.30, 0.69, 1.08);      // 手前の3面
    cut(0.92, 0.38, 0.10, 1.22); cut(0.60, 0.20, -0.77, 1.14);                                  // 右・右奥
    cut(-0.10, 0.20, -0.97, 0.92); cut(-0.70, 0.25, -0.66, 1.14);                               // 奥
    cut(0.02, 0.99, 0.08, 0.99); cut(-0.26, 0.95, 0.14, 1.03); cut(0.34, 0.93, 0.02, 1.08);      // 上の3面
    cut(-0.25, 0.70, 0.66, 1.19); cut(0.35, 0.66, 0.66, 1.25); cut(-0.72, 0.66, 0.15, 1.38);     // 肩
  });
  block(flip * (0.72 + jit(0.15)), -0.12 + jit(0.3), r * 0.62, 0.64 + jit(0.1), 0.86, 0.35 + jit(0.4), around(6, 0.24));
  block(flip * (0.78 + jit(0.15)), 0.78 + jit(0.12), r * 0.58, 0.40 + jit(0.06), 0.52, -0.28 + jit(0.3), around(6, 0.26));
  block(flip * (-1.04 + jit(0.12)), 0.80 + jit(0.14), r * 0.26, 0.24 + jit(0.05), 0.27, 0.4 + jit(0.8), around(5, 0.22));

  const big = flakes(0.74, 0.46, seed, 0.52), small = flakes(0.27, 0.15, seed + 50, 0.24);
  const info = { edge: 0, tone: 0 };

  /** 点(x,y,z)から岩の表面までの距離。want=true なら色分け用の数も info に書く */
  function distance(x, y, z, stage, want) {
    let d = 9;
    for (const b of blocks) {
      const ox = x - b.x, oz = z - b.z, lx = ox * b.c + oz * b.s, lz = oz * b.c - ox * b.s;
      const wx = Math.abs(lx) - b.wide + b.soft + 0.10 * y, wy = Math.abs(y - b.mid) - b.half + b.soft, wz = Math.abs(lz) - b.deep + b.soft + 0.10 * y;
      const ax = Math.max(wx, 0), ay = Math.max(wy, 0), az = Math.max(wz, 0);
      let e = Math.sqrt(ax * ax + ay * ay + az * az) + Math.min(Math.max(wx, wy, wz), 0) - b.soft;
      if (stage > 0) for (let i = 0, p = b.planes; i < p.length; i += 4)
        e = Math.max(e, lx * p[i] + y * p[i + 1] + lz * p[i + 2] - p[i + 3]);   // max = 「どちらの中にも入っている所」だけ残す
      const h = clamp(0.5 + 0.5 * (d - e) / 0.05);               // min を少しなめらかにして合体
      d = lerp(d, e, h) - 0.05 * h * (1 - h);
    }
    if (stage < 2 || d > 0.12 || d < -0.42) return d;
    const f = big(x, y, z), cut = clamp((f.high - 0.42) * 1.9), edge = f.edge, tone = f.tone;
    d += 0.200 * cut;                                           // 大きな欠け（最大 20cm けずる）
    const some = smoothstep(0.35, 0.62, noise2(x * 1.3 + 7 + seed, y * 1.6 + z * 1.3 + 20));
    const g = small(x, y, z);
    d += 0.060 * clamp(g.high) * some;                          // 小さな欠け（6cm。ある所と無い所を作る）
    if (want) { info.edge = Math.max(1 - smoothstep(0.01, 0.11, edge), some * 0.7 * (1 - smoothstep(0.02, 0.2, g.edge))); info.tone = clamp(tone * 0.8 + 0.2 * g.tone); }
    return d;
  }
  return { distance, blocks, info };
}

// ───────────────────────── 2. 距離の関数 → 三角形 ─────────────────────────

/** 空間を小さなマスに区切り、「中(−)と外(＋)が混ざるマス」に点を1つ置き、隣どうしを面でつなぐ。
 *  （サーフェスネットという方法） */
function meshRock(plan, stage, cell, scale) {
  const { distance, info } = plan, x0 = -1.95, y0 = -0.34, z0 = -1.5;
  const nx = Math.ceil(3.95 / cell), ny = Math.ceil(1.62 / cell), nz = Math.ceil(3.15 / cell), sxy = nx * ny;
  const field = new Float32Array(sxy * nz);
  for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx;) {
    const d = distance(x0 + i * cell, y0 + j * cell, z0 + k * cell, stage);
    // 表面から遠いとわかったら、その距離の分だけまとめて飛ばす（計算の節約）
    for (let skip = Math.max(1, Math.floor((Math.abs(d) - 0.28) / 1.2 / cell)); skip > 0 && i < nx; skip--, i++) field[q++] = d;
  }

  const spot = new Int32Array(sxy * nz).fill(-1), pos = [], index = [];
  const corner = [0, 1, nx, nx + 1, sxy, sxy + 1, sxy + nx, sxy + nx + 1];
  const pairs = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const q = k * sxy + j * nx + i;
    let inside = 0;
    for (let c = 0; c < 8; c++) if (field[q + corner[c]] < 0) inside++;
    if (inside === 0 || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;                           // 表面が横切る辺の位置を平均する
    for (let e = 0; e < 24; e += 2) {
      const a = pairs[e], b = pairs[e + 1], fa = field[q + corner[a]], fb = field[q + corner[b]];
      if (fa < 0 === fb < 0) continue;
      const t = fa / (fa - fb);
      sx += lerp(a & 1, b & 1, t); sy += lerp((a >> 1) & 1, (b >> 1) & 1, t); sz += lerp(a >> 2, b >> 2, t); n++;
    }
    spot[q] = pos.length / 3;
    pos.push(x0 + (i + sx / n) * cell, y0 + (j + sy / n) * cell, z0 + (k + sz / n) * cell);
  }
  const quad = (a, b, c, d, turn) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; turn ? index.push(a, c, b, b, c, d) : index.push(a, b, c, b, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const q = k * sxy + j * nx + i, f = field[q] < 0;
    if (f !== field[q + 1] < 0) quad(spot[q - nx - sxy], spot[q - sxy], spot[q - nx], spot[q], !f);
    if (f !== field[q + nx] < 0) quad(spot[q - 1 - sxy], spot[q - sxy], spot[q - 1], spot[q], f);
    if (f !== field[q + sxy] < 0) quad(spot[q - 1 - nx], spot[q - nx], spot[q - 1], spot[q], !f);
  }

  // 点を表面にぴったり寄せ、面の向き(法線)を「距離が一番増える方向」から求める
  const count = pos.length / 3, normal = new Float32Array(count * 3), extra = new Float32Array(count * 2), g = [0, 0, 0];
  const slope = (x, y, z, e) => {
    const a = distance(x + e, y - e, z - e, stage), b = distance(x - e, y - e, z + e, stage);
    const c = distance(x - e, y + e, z - e, stage), d = distance(x + e, y + e, z + e, stage);
    g[0] = a - b - c + d; g[1] = c - a - b + d; g[2] = b - a - c + d;
    const l = Math.hypot(g[0], g[1], g[2]) || 1; g[0] /= l; g[1] /= l; g[2] /= l;
    return { steep: l / (4 * e), mid: (a + b + c + d) / 4 };
  };
  for (let v = 0; v < count; v++) {
    const p = v * 3, s = slope(pos[p], pos[p + 1], pos[p + 2], cell * 0.45), move = clamp(s.mid / Math.max(1, s.steep), -cell * 0.4, cell * 0.4);
    for (let n = 0; n < 3; n++) { pos[p + n] -= g[n] * move; normal[p + n] = g[n]; }
    if (stage === 2) { distance(pos[p], pos[p + 1], pos[p + 2], 2, true); extra[v * 2] = info.edge; extra[v * 2 + 1] = info.tone; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos.map((n) => n * scale), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geo.setAttribute('aRock', new THREE.BufferAttribute(extra, 2));   // x = 割れた縁, y = 面ごとの色
  geo.setIndex(index); geo.computeBoundingSphere();
  return geo;
}

// ───────────────────────── 3. 表面の細かい模様（テクスチャ） ─────────────────────────

let faceMap = null;
/** えぐれ模様を大・中・小の3枚重ね、ひびを描いた1枚の表。全部の岩で使い回す。
 *  R,G = 面の傾き、B = 高さ、A = ひび（0 = ひび）。端と端がつながるのでタイルのように並べられる。 */
function faceTexture() {
  if (faceMap) return faceMap;
  const n = 384, high = new Float32Array(n * n), rand = seeded(77);
  /** 縦横 cols×rows 個のくぼみを彫る。くぼみどうしがぶつかる所は、とがった稜線になる */
  function chip(cols, rows, depth) {
    const p = Array.from({ length: cols * rows }, () => [0.1 + rand() * 0.8, 0.1 + rand() * 0.8, rand(), (rand() - 0.5) * 1.1, (rand() - 0.5) * 1.1]);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = x / n * cols, v = y / n * rows, iu = Math.floor(u), iv = Math.floor(v);
      let low = 9;
      for (let j = iv - 1; j <= iv + 1; j++) for (let i = iu - 1; i <= iu + 1; i++) {
        const s = p[((j + rows) % rows) * cols + (i + cols) % cols], dx = u - i - s[0], dy = v - j - s[1];
        const h = s[2] * 0.55 + (dx * dx + dy * dy) * 0.8 + dx * s[3] + dy * s[4];
        if (h < low) low = h;
      }
      high[y * n + x] += low * depth;
    }
  }
  chip(4, 6, 1.0); chip(9, 15, 0.42); chip(19, 34, 0.17);
  const crack = new Float32Array(n * n).fill(1);
  /** ひび: 少しずつ向きを変えながら歩き、通った所を暗くする */
  function walk(x, y, dir, len, wide) {
    for (let s = 0; s < len; s++) {
      if (rand() < 0.10) dir += (rand() - 0.5) * 1.5;
      if (len - s > 25 && rand() < 0.012) walk(x, y, dir + (rand() < 0.5 ? -0.9 : 0.9), (len - s) * 0.5, wide * 0.7);
      x += Math.cos(dir); y += Math.sin(dir);
      const w = wide * Math.min(1, (len - s) / 24);
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const q = ((Math.floor(y) + j + n * 4) % n) * n + (Math.floor(x) + i + n * 4) % n;
        crack[q] = Math.min(crack[q], clamp(Math.hypot(Math.floor(x) + i - x, Math.floor(y) + j - y) / w - 0.35));
      }
    }
  }
  for (let i = 0; i < 7; i++) walk(rand() * n, rand() * n, rand() * 6.3, 45 + rand() * 90, 1.0 + rand() * 0.9);
  const px = new Uint8Array(n * n * 4), at = (x, y) => high[((y + n) % n) * n + (x + n) % n];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = (y * n + x) * 4;
    px[k] = clamp(0.5 + (at(x + 1, y) - at(x - 1, y)) * 4.5) * 255;
    px[k + 1] = clamp(0.5 + (at(x, y + 1) - at(x, y - 1)) * 4.5) * 255;
    px[k + 2] = clamp(high[y * n + x] * 0.8 + 0.35) * 255; px[k + 3] = crack[y * n + x] * 255;
  }
  faceMap = new THREE.DataTexture(px, n, n);
  Object.assign(faceMap, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
  return faceMap;
}

const TONES = {
  pale: ['#9B9F9F', '#CDC3AD'],   // 見本台の、日に焼けたベージュの岩
  grey: ['#6F7A85', '#979C99'],   // 全景の手前にある、青みがかった灰色の岩
};

/** 岩の塗り。uStep: 0 粘土 / 1,2 粘土＋表面の模様 / 3 割れた縁を橙 / 4 岩の色 / 5 苔 */
function rockMaterial(tone, moss, seed, uStep) {
  const [cool, warm] = TONES[tone] ?? TONES.pale;
  return toon({ peek: true,
    soft: [0.02, 0.42], shadowSide: THREE.FrontSide,             // 影の根もとに光のすき間が出ないように
    uniforms: { uFace: { value: faceTexture() }, uMoss: { value: moss }, uSeed: { value: (seed * 3.7) % 50 }, uStep },
    vertPars: 'attribute vec2 aRock; varying vec2 vRock; varying vec3 vSpot, vSide;',
    vertMove: 'vRock = aRock; vSpot = position; vSide = normal;',
    fragPars: 'uniform sampler2D uFace; uniform mat3 normalMatrix; uniform float uMoss, uSeed, uStep; varying vec2 vRock; varying vec3 vSpot, vSide;',
    // 模様を「前・横・上」の3方向から映写機のように当て、面の向きに合う1枚を強く見せる（トライプラナー）
    normal: /* glsl */ `
      vec3 side = normalize(vSide), p = vSpot + uSeed;
      vec3 w = pow(abs(side), vec3(5.0)); w /= w.x + w.y + w.z;
      float tile = 0.46;
      vec4 fz = texture2D(uFace, p.xy * tile), fx = texture2D(uFace, p.zy * tile + 0.37), fy = texture2D(uFace, p.xz * tile + 0.71);
      vec4 face = fz * w.z + fx * w.x + fy * w.y;
      vec3 bend = vec3(fz.rg - 0.5, 0.0) * w.z + vec3(0.0, fx.g - 0.5, fx.r - 0.5) * w.x + vec3(fy.r - 0.5, 0.0, fy.g - 0.5) * w.y;
      // 苔が生える所を先に決める。look = 上を向いているほど大きい数 ＋ ノイズ
      float ragged = fbm2(p.xz * vec2(1.3, 2.0) + p.y * 0.6) - 0.5, fuzz = noise2(p.xz * vec2(9.0, 15.0) + p.y * 5.0) - 0.5;
      float look = vUp.y + ragged * 0.95 + fuzz * 0.15 + (noise2(p.xz * vec2(34.0, 21.0)) - 0.5) * 0.10 + (face.b - 0.5) * 0.12 - 0.04;
      float moss = smoothstep(uMoss, uMoss + 0.035, look) * step(4.5, uStep);
      float bump = uStep < 0.5 ? 0.0 : mix(1.4, 0.3, moss);
      normal = normalize(normalMatrix * normalize(side - bend * bump));`,
    paint: /* glsl */ `
      float crack = 1.0 - face.a;
      vec3 clay = ${hex('#CDB99A')};
      // 日なたの中でも、太陽への向きで明るさに差をつける（面と面の境目が見えるようになる）
      vec3 aim = inverseTransformDirection(normal, viewMatrix);
      float lit = smoothstep(0.05, 0.95, dot(aim, uSunDir));
      vec3 sunny = mix(mix(vec3(0.95), vec3(0.66, 0.70, 0.80), light), vec3(1.17, 1.09, 0.97), lit);
      if (uStep < 0.5) paint = clay * sunny;
      else {
        vec3 stone = clay;
        if (uStep > 3.5) {
          float k = smoothstep(0.22, 0.62, vRock.y + (noise2(p.xy * 1.1 + p.z) - 0.5) * 0.35 + (side.y - 0.25) * 0.35);
          stone = mix(${hex(cool)}, ${hex(warm)}, k);
          stone = mix(stone, stone * vec3(0.84, 0.88, 0.96), smoothstep(0.45, 0.7, noise2(vec2(p.x + p.z, p.y * 3.5) * 1.3)) * 0.55);
          stone = mix(stone, ${hex(tone === 'grey' ? '#B2B4AE' : '#E6D9BC')}, vRock.x * 0.45);            // 角は少し明るい
          stone = mix(stone, ${hex('#8C8A5C')}, smoothstep(0.30, 0.0, vSpot.y + ragged * 0.3) * 0.45);  // 地面の近くは草の色が移る
        }
        stone *= sunny;
        stone *= 0.84 + 0.30 * face.b;
        stone = mix(stone, stone * vec3(0.36, 0.34, 0.38), crack * 0.85);
        paint = stone;
        if (uStep > 2.5 && uStep < 3.5) paint = mix(paint, ${hex('#F08A2C')}, smoothstep(0.25, 0.8, vRock.x) * 0.85);
        if (uStep > 4.5) {
          float under = smoothstep(uMoss - 0.05, uMoss, look);     // 苔のすぐ外側は影で暗い = 厚みがあるように見える
          paint = mix(paint, ${hex('#6E7048')}, under * 0.5);
          float fresh = smoothstep(0.35, 0.68, noise2(p.xz * vec2(1.6, 2.6) + 5.0) + fuzz * 0.35);
          vec3 green = mix(${hex('#4B8033')}, ${hex('#88B64C')}, fresh);
          green *= 0.90 + 0.22 * noise2(p.xz * vec2(38.0, 22.0));
          green = mix(green * 1.14, green, smoothstep(uMoss + 0.03, uMoss + 0.12, look));               // 縁だけ明るい
          paint = mix(paint, green, moss);
        }
      }
      paint *= mix(0.62, 1.0, smoothstep(-0.02, 0.20, vSpot.y));  // 地面に接する所の暗がり`,
  });
}

// ───────────────────────── 4. 部品としてまとめる ─────────────────────────

const ROCK_STEPS = [
  { title: '丸い箱を合わせる', file: 'rocks.js', code: 'block(0, 0, r, high, 1.02 + jit(0.12), turn, …)', note: '角の丸い箱を4つ置き、くっつけます。大きい箱のまわりに小さい箱を添えると、どっしりした岩の土台になります。まだ粘土の状態です。' },
  { title: '表面に欠けとひびの模様を当てる', file: 'rocks.js', code: 'texture2D(uFace, p.xy * tile)', note: 'コードで描いた石の模様を、前・横・上の3方向から映します。形は丸いままですが、手ざわりが石らしくなります。小さな影と細いひびに注目してください。' },
  { title: '平らな面で切り落とす', file: 'rocks.js', code: 'push(-0.97, 0.24, 0.08, 1.26);', note: '橙の板より外側を切り落とします。最初の3つの数は板の向き、最後の数は中心から板までの距離です。切り口が増えるほど角ばった岩になります。' },
  { title: '大小の欠けを彫る', file: 'rocks.js', code: 'd += 0.200 * cut;', note: '岩を区画に分け、区画ごとに深さを変えて最大20cmけずります。橙の線が割れた縁です。段差や影が生まれて、本物の岩らしくなります。' },
  { title: '灰色とベージュで塗る', file: 'rocks.js', code: 'stone = mix(${hex(cool)}, ${hex(warm)}, k);', note: 'k は0〜1の数で、0なら灰色、1ならベージュです。割れた面ごとに k を変えると、面の向きが見分けやすくなります。地面の近くは少し暗くします。' },
  { title: '上を向いた面に苔を生やす', file: 'rocks.js', code: 'float moss = smoothstep(uMoss, uMoss + 0.035, look)', note: 'look は上を向いた面ほど大きい数です。決めた値を超えた所だけ緑にします。ノイズも足して、縁を自然なぎざぎざにしています。' },
];

/** 切る平面を、橙の半透明の板として見せる */
function planeCards(plan, scale) {
  const group = new THREE.Group(), z = new THREE.Vector3(0, 0, 1);
  const glass = new THREE.MeshBasicMaterial({ color: '#E8963C', transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false });
  const wire = new THREE.LineBasicMaterial({ color: '#F0A050', transparent: true, opacity: 0.9 });
  plan.blocks.forEach((b, n) => {
    const holder = new THREE.Group(); holder.position.set(b.x, 0, b.z); holder.rotation.y = -Math.atan2(b.s, b.c);
    const wide = n === 0 ? 0.95 : b.wide * 0.75, tall = n === 0 ? 0.8 : b.high * 0.9;
    for (let i = 0; i < b.planes.length; i += 4) {
      if (i && (i / 4) % 2) continue;                            // 全部出すと見づらいので半分だけ
      const dir = new THREE.Vector3(b.planes[i], b.planes[i + 1], b.planes[i + 2]);
      const geo = new THREE.PlaneGeometry(wide, tall), card = new THREE.Mesh(geo, glass);
      card.quaternion.setFromUnitVectors(z, dir);
      if (dir.y < 0.6) { card.lookAt(dir); }                    // 板の下辺を水平にそろえる
      const y = dir.y > 0.9 ? 0 : b.high * 0.5, flat = Math.hypot(dir.x, dir.z) || 1;
      const out = dir.y > 0.9 ? 0 : (b.planes[i + 3] - y * dir.y) / flat;
      card.position.set(dir.x / flat * out, dir.y > 0.9 ? b.planes[i + 3] / dir.y : y, dir.z / flat * out).addScaledVector(dir, 0.015);
      card.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), wire));
      holder.add(card);
    }
    group.add(holder);
  });
  group.scale.setScalar(scale);
  return group;
}

/** 小石1つ分の形。正二十面体の点をずらしてつぶし、面ごとに向きをそろえてカクカクにする */
function pebbleGeometry(seed) {
  let geo = new THREE.IcosahedronGeometry(1, 1);
  const p = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.72 + 0.5 * noise2(v.x * 1.7 + seed * 3.1 + 9, v.y * 1.7 + v.z * 2.3 + 9);
    p.setXYZ(i, v.x * k, Math.min(v.y * k * 0.72, 0.46), v.z * k * 0.85);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 岩を1つ作る。size = 大きい箱の横の半径(m)。moss は小さいほど苔が増える（0.66 = たっぷり、1.12 = ほぼなし）。
 *  detail = 細かさ（1 が標準。遠くの岩は 0.4 くらいで十分） */
export function createRock({ seed = 1, size = 1.4, moss = 0.86, detail = 1, tone = 'pale' } = {}) {
  const group = new THREE.Group(), scale = size / 1.38, cell = 0.052 / clamp(detail, 0.2, 2);
  const uStep = { value: 5 }, plan = design(seed), made = {};
  const mesh = new THREE.Mesh(undefined, rockMaterial(tone, moss, seed, uStep));
  mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'rock';
  group.add(mesh); group.name = 'rock';
  const shape = (stage) => (made[stage] ??= meshRock(plan, stage, cell, scale));   // 必要になった時に1回だけ作る
  let cards = null, chips = null;

  /** 割れて飛んだかけら（手順3だけで見せる） */
  function makeChips() {
    const rand = seeded(seed + 900), m = new THREE.Object3D();
    const inst = new THREE.InstancedMesh(pebbleGeometry(3), toon({ color: '#E8A050' }), 46);
    for (let i = 0; i < 46; i++) {
      const a = -0.5 + rand() * 2.4, far = 1.65 + rand() * 0.75;
      m.position.set(Math.cos(a) * far * 1.1, 0.1 + rand() * 1.1, Math.sin(a) * far).multiplyScalar(scale);
      m.rotation.set(rand() * 6, rand() * 6, rand() * 6);
      m.scale.set(1, 0.5, 0.7).multiplyScalar((0.012 + rand() * rand() * 0.05) * scale);
      m.updateMatrix(); inst.setMatrixAt(i, m.matrix);
    }
    inst.castShadow = true;
    return inst;
  }
  function setStep(i) {
    const s = uStep.value = clamp(Math.round(i), 0, ROCK_STEPS.length - 1);
    mesh.geometry = shape(s < 2 ? 0 : s === 2 ? 1 : 2);
    if (s === 2 && !cards) group.add(cards = planeCards(plan, scale));
    if (s === 3 && !chips) group.add(chips = makeChips());
    if (cards) cards.visible = s === 2;
    if (chips) chips.visible = s === 3;
  }
  setStep(ROCK_STEPS.length - 1);
  return { group, steps: ROCK_STEPS, setStep, update() {} };
}

/** 小石をばらまく。area(rand) は置く場所 {x,z}（置かない時は null）、ground(x,z) は地面の高さを返す関数。 */
export function createPebbles({ count = 120, seed = 1, size = 0.07, tone = 'pale',
  area = (rand) => ({ x: (rand() - 0.5) * 8, z: (rand() - 0.5) * 8 }), ground = () => 0 } = {}) {
  const rand = seeded(seed * 131 + 7), m = new THREE.Object3D(), color = new THREE.Color();
  const [cool, warm] = (TONES[tone] ?? TONES.pale).map((c) => new THREE.Color(c));
  const mesh = new THREE.InstancedMesh(pebbleGeometry(seed), toon({
    soft: [0.0, 0.5], shadowSide: THREE.FrontSide,
    paint: 'paint *= 0.88 + 0.2 * noise2(vWorld.xz * 31.0 + vWorld.y * 23.0);',
  }), count);
  let n = 0;
  for (let i = 0; i < count; i++) {
    const at = area(rand);
    if (!at) continue;
    const s = size * (0.35 + 1.3 * Math.pow(rand(), 3));         // 3乗すると「小さい石が多く、大きい石は少し」になる
    m.position.set(at.x, ground(at.x, at.z) + s * 0.12, at.z);
    m.rotation.set((rand() - 0.5) * 0.4, rand() * 6.28, (rand() - 0.5) * 0.4);
    m.scale.set(s * (0.8 + rand() * 0.6), s * (0.6 + rand() * 0.5), s);
    m.updateMatrix(); mesh.setMatrixAt(n, m.matrix);
    mesh.setColorAt(n++, color.lerpColors(cool, warm, rand()));
  }
  mesh.count = n; mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'pebbles';
  if (n) mesh.computeBoundingSphere();
  return { group: mesh, steps: [], setStep() {}, update() {} };
}
