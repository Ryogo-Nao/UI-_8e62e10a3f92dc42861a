// character.js ── 杖を持つ「花の巫女」。骨組み → 体 → 服 → 髪 → 色と顔 → 光と線 の順に作る。
// 顔の絵は face.js、形を作る道具と杖は staff.js にある。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AIR, hex, outline, toon } from './air.js';
import { clamp, lerp, seeded, smoothstep } from './wave.js';
import { faceTextures, headGeometry, headPoint, readTable } from './face.js';
import { C, GRIP, TAU, V, ball, crystal, flower, mixC, place, sheet, staffParts, tube } from './staff.js';

const deg = Math.PI / 180;
/** 頂点に「どの骨と一緒に動くか」の印を付ける。最後の数が種類:
 *  1 右足, 2 左足（前の3つ = もも・すね・足の割合） / 3 スカート（1つめ = 押し出す前の半径、2つめ = 正面のリボンなら1） / 4 背中の帯 / 5 髪 / 6 胴 */
const rig = (geo, fn) => {
  const p = geo.attributes.position, a = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) a.set(fn(p.getX(i), p.getY(i), p.getZ(i)), i * 4);
  geo.setAttribute('aLeg', new THREE.BufferAttribute(a, 4));
  return geo;
};
const HEAD = V(0, 1.452, 0.004);            // 頭の中心
const NECK = V(0, 1.33, -0.005);            // 首をかしげるときの軸
const SHOULDER = 0.138, SHOULDER_Y = 1.212; // 肩の位置
const UPPER = 0.215, FORE = 0.200;          // 上腕・前腕の長さ

/* ───────── 体 ───────── */

/** 胴の輪切り: [高さ, 横幅の半分, 前の端 z, 後ろの端 z] */
const TORSO = [
  [0.728, 0.030, 0.030, -0.040], [0.745, 0.082, 0.056, -0.076], [0.775, 0.112, 0.070, -0.091], [0.84, 0.118, 0.074, -0.090], [0.92, 0.092, 0.064, -0.064], [0.975, 0.079, 0.060, -0.054],
  [1.03, 0.085, 0.068, -0.054], [1.09, 0.098, 0.085, -0.060], [1.13, 0.105, 0.088, -0.064], [1.17, 0.110, 0.072, -0.066],
  [1.205, 0.120, 0.050, -0.060], [1.230, 0.112, 0.036, -0.052], [1.250, 0.078, 0.027, -0.045], [1.270, 0.045, 0.024, -0.040],
  [1.295, 0.033, 0.024, -0.036], [1.370, 0.031, 0.022, -0.038],
];
/** 胴の表面の1点。a = 向き（0 = 正面）、grow = 服のぶん外へふくらませる量 */
function torsoPoint(a, y, grow = 0) {
  const [w, zf, zb] = readTable(TORSO, y), c = Math.cos(a), s = Math.sin(a), zc = (zf + zb) / 2, d = (zf - zb) / 2;
  return V((w + grow) * Math.sign(s) * Math.pow(Math.abs(s), 0.9), y, zc + (d + grow) * Math.sign(c) * Math.pow(Math.abs(c), 0.9));
}
const outTorso = (p) => V(p.x, 0, p.z);
const lift = (u, v, p) => smoothstep(0.98, 1.15, p.y);   // 息をすると胸から上だけ動く

/** 輪切りの表から足や腕を作る。rows = [位置, 横, 前, 後ろ] */
const limb = (rows, at, o, nu = 14, nv = 18) => sheet((u, v) => {
  const y = lerp(rows[0][0], rows[rows.length - 1][0], v), [w, f, b] = readTable(rows, y), a = u * TAU, c = Math.cos(a);
  return at(Math.sin(a) * w, y, c > 0 ? c * f : c * b);
}, nu, nv, { ...o, wrap: true });

function bodyParts() {
  const skin = { pal: 'skin', part: 1 }, L = [];
  L.push(sheet((u, v) => torsoPoint(u * TAU, lerp(0.728, 1.37, v)), 32, 50, { ...skin, wrap: true, outside: outTorso, lift,
    // あごの下はいつも影の色にしておく
    col: (u, v, p) => mixC('#ffe9da', '#efb7a4', smoothstep(1.285, 1.305, p.y)) }));
  // 鎖骨の線
  for (const s of [-1, 1]) L.push(tube([torsoPoint(s * 14 * deg, 1.226, 0.0005), torsoPoint(s * 32 * deg, 1.232, 0.0008), torsoPoint(s * 50 * deg, 1.232, 0)], 0.0016,
    { ...skin, seg: 6, sides: 4, col: C('#efb7a4'), lift, ink: 0 }));
  const LEG = [[0.04, 0.026, 0.028, 0.028], [0.12, 0.026, 0.026, 0.030], [0.26, 0.037, 0.034, 0.046], [0.34, 0.036, 0.036, 0.043], [0.42, 0.037, 0.043, 0.036],
    [0.52, 0.045, 0.050, 0.044], [0.66, 0.057, 0.060, 0.058], [0.80, 0.062, 0.064, 0.068]];
  for (const s of [-1, 1]) L.push(rig(limb(LEG, legAt(s), { ...skin, outside: (p) => V(p.x - legX(s, p.y), 0, p.z) }, 14, 36), legBones(s)));
  // 足先（完成形ではブーツの中に隠れる）
  const FOOT = [[0.002, 0.024, 0.084, 0.030], [0.022, 0.027, 0.088, 0.032], [0.045, 0.026, 0.060, 0.030], [0.075, 0.026, 0.034, 0.028]];
  for (const s of [-1, 1]) L.push(rig(limb(FOOT, legAt(s), { ...skin, outside: (p) => V(p.x - legX(s, p.y), p.y - 0.03, p.z - 0.02) }, 14, 8), legBones(s)));
  return L;
}
const footZ = (s) => (s < 0 ? 0.02 : -0.012);
const legX = (s, y) => s * lerp(0.062, 0.058, y);
/** 足先を少し外へ向け、右足をわずかに前に出す */
const legAt = (s) => (x, y, z) => { const a = s * 0.2 * (1 - smoothstep(0.1, 0.7, y));
  return V(legX(s, y) + x * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - x * Math.sin(a) + footZ(s) * (1 - y / 0.8)); };
/* 足の関節（立ち姿での位置）。ここを曲げて歩かせる */
const HIP_Y = 0.80, KNEE_Y = 0.43, ANKLE_Y = 0.078, TURN = 0.2;   // TURN = 立つとき足先を外へ開く角度
const BALL = 0.062, HEEL = -0.036;                                // 足の中で地面を押す点: 指のつけ根 と かかと
const hipAt = (s) => V(s * 0.058, HIP_Y, 0), kneeAt = (s) => V(s * 0.060, KNEE_Y, footZ(s) * (1 - KNEE_Y / 0.8) + 0.010);
const soleAt = (s) => V(s * 0.0618, 0, footZ(s) * 0.9);            // 足首の真下の地面
/** 足の頂点の「骨の割合」。関節の近くは2本の骨を混ぜると、曲げてもすき間ができない */
const legBones = (s) => (x, y, z) => {
  const o = soleAt(s), ahead = (x - o.x) * Math.sin(s * TURN) + (z - o.z) * Math.cos(s * TURN);   // かかと→つま先の向きの位置
  const thigh = smoothstep(KNEE_Y - 0.055, KNEE_Y + 0.055, y), foot = 1 - smoothstep(0.060, 0.125, y);
  const toe = foot * smoothstep(BALL - 0.018, BALL + 0.018, ahead);
  return [thigh, (1 - thigh) * (1 - foot), foot - toe, s < 0 ? 1 : 2];   // 足りない分（1 - 合計）が つま先
};

/* ───────── 服 ───────── */

/** スカートの半径。下へ行くほど広がる釣り鐘の形 */
const BELL = [[0.42, 0.262], [0.50, 0.246], [0.60, 0.220], [0.70, 0.188], [0.80, 0.152], [0.88, 0.120], [0.93, 0.098], [0.98, 0.086]];
function skirtPoint(a, y, grow = 0) {
  const r = readTable(BELL, y)[0] + grow, flat = lerp(0.86, 0.80, smoothstep(0.7, 0.98, y));
  return V(Math.sin(a) * r, y, Math.cos(a) * r * flat);
}
const swing = (y) => 0.016 * Math.pow(smoothstep(0.95, 0.45, y), 1.5);   // すそほど大きく揺れる
/** 花びら形の布1枚。u: 左右 -1〜1、v: 上 0 〜 下 1 */
const petalCloth = ({ a, half, top, len, dip, grow, flare }) => (u, v) => {
  const w = half * (0.72 + 0.28 * Math.sin(Math.min(1, v * 1.25) * Math.PI / 2)) * (1 - 0.16 * Math.pow(v, 6));
  const y = top - v * (len - dip * Math.pow(Math.abs(u), 2.2));
  return skirtPoint(a + u * w, y, grow + flare * v * v - 0.006 * u * u * v);
};

function skirtParts() {
  const L = [], sway = (u, v, p) => swing(p.y), belt = (g) => { g.userData.belt = true; L.push(g); };   // belt = 正面の長いリボン
  // 下に見える緑のひだスカート
  const pleat = (g) => (u, v) => skirtPoint(u * TAU, lerp(0.96, 0.445 + 0.010 * Math.cos(u * TAU * 18), v), g + 0.013 * v * Math.cos(u * TAU * 18));
  L.push(sheet(pleat(-0.006), 126, 8, { pal: 'green', wrap: true, outside: outTorso, sway,
    col: (u, v) => mixC('#2f9473', '#a4e3c2', smoothstep(0.62, 1, v)), shade: (u, v) => mixC('#1c5f5a', '#5aa890', smoothstep(0.62, 1, v)) }));
  const hem = pleat(-0.005);
  L.push(tube(Array.from({ length: 108 }, (_, i) => hem(i / 108, 1)), 0.003, { pal: 'gold', closed: true, seg: 162, sides: 4, out: V(0, 1, 0.01), sway, ink: 0.6 }));

  const panels = [];
  for (let k = 0; k < 8; k++) panels.push({ a: (22.5 + k * 45) * deg, half: 25.5 * deg, top: 0.95, len: 0.445, dip: 0.115, grow: 0.010 + (k % 2) * 0.007, flare: 0.012, leaf: true });
  for (let k = 0; k < 6; k++) panels.push({ a: (32 + k * 59.2) * deg, half: 33 * deg, top: 0.955, len: 0.215, dip: 0.070, grow: 0.024 + (k % 2) * 0.006, flare: 0.020 });
  for (const s of panels) {
    const f = petalCloth(s), at = (u, v) => f(u * 2 - 1, v);
    L.push(sheet(at, 14, 14, { outside: outTorso, sway, ink: 0 }));
    // 金のふち: 布の左の辺 → 下の辺 → 右の辺を1本の線でなぞる
    const e = [];
    for (let i = 0; i <= 8; i++) e.push(f(-1, lerp(0.12, 1, i / 8)));
    for (let i = 1; i < 14; i++) e.push(f(i / 7 - 1, 1));
    for (let i = 8; i >= 0; i--) e.push(f(1, lerp(0.12, 1, i / 8)));
    L.push(tube(e, 0.0042, { pal: 'gold', seg: 60, sides: 5, out: outTorso, sway, ink: 0.7 }));
    if (!s.leaf) continue;
    // 葉のもよう: 茎1本と葉5枚を、布から2mmだけ浮かせて置く
    const cloth = petalCloth({ ...s, grow: s.grow + 0.0022 }), ox = s.a < 0.5 ? 0.020 : s.a > 5.5 ? -0.014 : 0, on = (x, y) => cloth((x + ox) / 0.094, 0.93 - y / s.len);   // メートル → 布の上の位置
    const leafCol = { col: C('#6fbd96'), shade: C('#5b9a96'), sway, ink: 0, outside: outTorso };
    const stem = (t) => [0.012 - 0.030 * Math.sin(t * 1.9), t * 0.145], put = (x, y, ang, len, wide) => L.push(sheet((u, v) => {
      const w = Math.pow(Math.sin(Math.pow(v, 0.75) * Math.PI), 0.8) * wide * (u * 2 - 1), d = v * len;
      return on(x + Math.sin(ang) * d + Math.cos(ang) * w, y + Math.cos(ang) * d - Math.sin(ang) * w); }, 2, 7, leafCol));
    L.push(sheet((u, v) => { const [x, y] = stem(v); return on(x + (u - 0.5) * 0.0028, y); }, 1, 8, leafCol));
    for (let i = 0; i < 6; i++) { const [x, y] = stem(0.2 + i * 0.14); put(x, y, (i % 2 ? 1 : -1) * 0.85 - 0.15, 0.042 - i * 0.003, 0.0080); }
    put(...stem(0.97), -0.1, 0.036, 0.0072);
  }
  // 正面の長い緑のリボン。先は三角にとがらせる
  const rib = (g) => (u, v) => { const x = u * 2 - 1, y = lerp(0.945, 0.505 + 0.055 * Math.abs(x), v), w = lerp(0.030, 0.062, Math.pow(v, 0.8));
    const r = readTable(BELL, y)[0]; return skirtPoint(x * w / r, y, 0.062 + g - 0.044 * smoothstep(0.84, 0.965, y) - 0.016 * smoothstep(0.74, 0.62, y) + 0.004 * Math.cos(x * 9)); };
  belt(sheet(rib(0), 10, 18, { pal: 'green', outside: outTorso, sway, col: (u) => (Math.abs(u - 0.5) < 0.06 ? C('#63bd9a') : C('#2f9473')) }));
  const band = (v0, v1) => (u, v) => rib(0.0025)(u, lerp(v0, v1, v));
  belt(sheet(band(0.895, 0.925), 10, 1, { pal: 'gold', outside: outTorso, sway, ink: 0 }));
  const edge = []; for (let i = 0; i <= 8; i++) edge.push(rib(0)(0, i / 8)); for (let i = 1; i < 6; i++) edge.push(rib(0)(i / 6, 1)); for (let i = 8; i >= 0; i--) edge.push(rib(0)(1, i / 8));
  belt(tube(edge, 0.0024, { pal: 'green', col: C('#1f7a62'), seg: 40, sides: 4, out: outTorso, sway }));
  // 布ごとに「体の軸から布までの距離」を覚えておく。歩くとき、足がこれより外へ出たら布を押し出す
  return L.map((g) => rig(g, (x, y, z) => { const p = skirtPoint(Math.atan2(x, z / 0.83), y, -0.020); return [Math.hypot(p.x, p.z), g.userData.belt ? 1 : 0, 0, 3]; }));
}

function outfitParts() {
  const L = [], gold = { pal: 'gold', lift, ink: 0.7 }, green = { pal: 'green', lift };
  // 胸当て。上の線は正面が低く、左右が高いハート形
  const topY = (a) => { const d = Math.abs(((a + Math.PI) % TAU + TAU) % TAU - Math.PI) / deg;   // 正面から何度か
    return 1.150 + 0.022 * Math.exp(-(((d - 34) / 20) ** 2)) - 0.030 * smoothstep(60, 150, d); };
  const bodice = (a, v, g = 0.006) => torsoPoint(a, lerp(0.93, topY(a), v), g);
  L.push(sheet((u, v) => bodice(u * TAU, v), 48, 20, { wrap: true, outside: outTorso, lift }));
  const loop = (fn, n = 40) => Array.from({ length: n }, (_, i) => fn(i / n * TAU));
  L.push(tube(loop((a) => bodice(a, 1, 0.007)), 0.0042, { ...gold, closed: true, seg: 90, sides: 6, out: outTorso }));
  for (const s of [-1, 1]) {
    // 胸から腰へ流れる金の線 / 首へつながる細い肩ひも
    const line = [[33, 0.97], [30, 0.8], [25, 0.55], [18, 0.3], [13, 0.05]].map(([a, v]) => bodice(s * a * deg, v, 0.0075));
    L.push(tube(line, 0.0036, { ...gold, seg: 18, sides: 5, out: outTorso }));
    L.push(tube([[34, 1.172], [30, 1.205], [30, 1.235], [38, 1.262], [46, 1.283]].map(([a, y]) => torsoPoint(s * a * deg, y, 0.004)), 0.0026, { ...gold, seg: 12, sides: 5, out: outTorso }));
  }
  // 胸の飾り: 小さな白い花と金の台（宝石は別に光らせる）
  const c = bodice(0, 0.93, 0.012);
  L.push(...place(flower({ n: 5, wide: 0.0105, cup: 0.002, seg: 7, stamen: 0, turn: -Math.PI / 2, core: '#f3e6b0', ink: 0.7, path: [[0.002, 0], [0.012, 0.004], [0.022, 0.004], [0.029, 0.000]] }), c, V(0, 0.12, 1)));
  L.push(ball(c, 0.0085, 0.0105, 0.007, gold, 8));
  L.push(tube([c.clone().add(V(0, 0.012, 0)), c.clone().add(V(0, 0.030, 0.0))], (t) => 0.005 * (1 - t), { ...gold, seg: 3, sides: 5 }));
  // 首の飾り
  const neck = (g, y0, y1) => (u, v) => torsoPoint(u * TAU, lerp(y0, y1, v), g);
  L.push(sheet(neck(0.0035, 1.284, 1.300), 20, 1, { ...green, wrap: true, outside: outTorso }));
  for (const y of [1.283, 1.301]) L.push(tube(loop((a) => torsoPoint(a, y, 0.004), 16), 0.0019, { ...gold, closed: true, seg: 28, sides: 4, out: outTorso }));
  L.push(ball(torsoPoint(0, 1.286, 0.006), 0.006, 0.009, 0.004, gold, 8));

  // 腰の帯。横じわを波で付ける
  const sash = (u, v) => torsoPoint(u * TAU, lerp(0.912, 1.000, v), lerp(0.030, 0.012, v) + 0.004 * Math.sin(v * Math.PI) + 0.0022 * Math.sin(v * 15 + Math.sin(u * TAU * 3) * 1.4));
  L.push(sheet(sash, 48, 14, { pal: 'green', wrap: true, outside: outTorso }));
  // 帯の結び目の輪（左右）。しずく形の道を、幅のある布が通る
  const bow = (at, s, size, dirX, dirZ, tilt) => sheet((u, v) => {
    const a = v * TAU, r = Math.sin(v * Math.PI), along = r * size, thick = Math.sin(a) * 0.020 * r;
    const h = (0.014 + 0.028 * Math.pow(r, 0.7)) * (u * 2 - 1) * (1 + 0.1 * Math.sin(a * 2));
    return at.clone().add(V(dirX * s * along - dirZ * thick * s, h + tilt * along + 0.003 * Math.sin(u * 9 + v * 5) * r, dirZ * along + dirX * thick));
  }, 8, 22, { pal: 'green', outside: (p) => p.clone().sub(at.clone().add(V(dirX * s * size * 0.5, 0, dirZ * size * 0.5))) });
  // 正面は、花から左右へ扇のように広がる布
  for (const s of [-1, 1]) L.push(sheet((u, v) => {
    const h = lerp(0.012, 0.046, smoothstep(0, 0.75, v)), k = u * 2 - 1, fold = 0.0035 * Math.cos(k * 8.5) * (1 - 0.3 * v);
    const p = torsoPoint(s * (v * 62 + 5 * (1 - k * k) * v) * deg, 0.957, 0.030 + 0.014 * Math.sin(Math.min(1, v * 1.05) * Math.PI * 0.9) + fold);
    p.y += k * h + 0.004 * v; return p;
  }, 16, 14, { ...green, outside: outTorso }));
  L.push(...place(flower({ n: 5, wide: 0.0165, cup: 0.003, seg: 8, stamen: 0.016, turn: 0.3, core: '#e9e3a8', path: [[0.003, 0], [0.018, 0.008], [0.034, 0.010], [0.046, 0.004]] }), V(0, 0.957, 0.102), V(0, 0.05, 1)));
  // 背中の大きな結び目と、長く垂れる2本の帯
  const back = V(0, 0.955, -0.082);
  for (const s of [-1, 1]) {
    L.push(bow(back, s, 0.085, 0.95, -0.30, 0.12));
    const P = [[0.01, 0.95, -0.095], [0.05, 0.84, -0.170], [0.10, 0.68, -0.235], [0.135, 0.52, -0.275], [0.185, 0.37, -0.285], [0.215, 0.27, -0.31]].map(([x, y, z]) => V(s * x, y, z));
    const w = (t) => 0.016 + 0.030 * Math.pow(t, 0.7), sw = (u, t) => 0.034 * t * t, o = (p, t) => V(s * 0.35 + 0.5 * Math.sin(t * 6), 0.1, -1);
    for (const g of [tube(P, w, { pal: 'green', th: 0.0018, out: o, seg: 22, sides: 8, sway: sw, ease: (t) => t * 0.985 }),
      tube(P, (t) => w(t) + 0.0025, { pal: 'gold', th: 0.0026, out: o, seg: 3, sides: 8, sway: 0.031, ease: (t) => 0.94 + t * 0.035 })]) L.push(rig(g, () => [0, 0, 0, 4]));
  }

  // 白いブーツ
  const BOOT = [[0.000, 0.030, 0.098, 0.036], [0.012, 0.033, 0.104, 0.038], [0.030, 0.034, 0.100, 0.038], [0.050, 0.032, 0.078, 0.036], [0.070, 0.030, 0.052, 0.034],
    [0.095, 0.029, 0.035, 0.033], [0.15, 0.032, 0.033, 0.036], [0.21, 0.039, 0.038, 0.047], [0.235, 0.042, 0.042, 0.050]];
  for (const s of [-1, 1]) {
    const boot = [], at = legAt(s), axis = (p) => V(p.x - legX(s, p.y), 0.2 * (p.y - 0.02), p.z - 0.02);
    const toe = (x, y, z) => at(x * (z > 0.05 ? 1 - (z - 0.05) * 4 : 1), y, z);    // つま先を細く
    boot.push(limb(BOOT, toe, { outside: axis }, 20, 26));
    boot.push(sheet((u, v) => { const a = u * TAU, c = Math.cos(a); return toe(Math.sin(a) * 0.031 * v, 0.001, c > 0 ? c * 0.1 * v : c * 0.036 * v); }, 14, 1, { wrap: true, outside: () => V(0, -1, 0) }));
    const ring = (y, k, dy = () => 0) => Array.from({ length: 18 }, (_, i) => { const a = i / 18 * TAU, c = Math.cos(a), yy = y + dy(a), [w, f, b] = readTable(BOOT, yy);
      return toe(Math.sin(a) * w * k, yy, c > 0 ? c * f * k : c * b * k); });
    boot.push(tube(ring(0.013, 1.0), 0.0045, { pal: 'gold', closed: true, seg: 36, sides: 5, out: V(0, 1, 0.01), ink: 0.7 }));
    boot.push(tube(ring(0.222, 1.03, (a) => 0.012 * Math.cos(a) - 0.004), 0.0048, { pal: 'gold', closed: true, seg: 36, sides: 5, out: V(0, 1, 0.01), ink: 0.7 }));
    boot.push(tube(ring(0.098, 1.08), 0.0048, { pal: 'green', closed: true, seg: 30, sides: 6, out: V(0, 1, 0.01), ink: 0.7 }));
    boot.push(ball(at(0, 0.098, 0.040), 0.007, 0.009, 0.005, { pal: 'gold', ink: 0.7 }, 8));
    L.push(...boot.map((g) => rig(g, legBones(s))));
  }
  return L;
}

/* ───────── 腕（関節が原点、骨は -Y へのびる） ───────── */
const outArm = (p) => V(p.x, 0, p.z);
const loft = (rows, o, nu = 14, nv = 14) => limb(rows, (x, y, z) => V(x, y, z), { outside: outArm, ...o }, nu, nv);

function upperArmParts() {
  const L = [loft([[-UPPER - 0.004, 0.0235, 0.0235, 0.0235], [-0.12, 0.028, 0.027, 0.028], [-0.05, 0.032, 0.031, 0.032], [0.0, 0.0322, 0.0315, 0.0322]], { pal: 'skin', part: 1 }, 18, 16)];
  L.push(ball(V(0, 0, 0), 0.0323, 0.0300, 0.0320, { pal: 'skin', part: 1 }, 18));   // 丸い肩先
  L.push(ball(V(0, -UPPER, 0), 0.0238, 0.0238, 0.0238, { pal: 'skin', part: 1 }, 12));
  // 肩を出した袖。上は金の輪で止める
  L.push(loft([[-UPPER - 0.012, 0.0325, 0.0325, 0.0325], [-0.15, 0.034, 0.034, 0.034], [-0.082, 0.037, 0.036, 0.037]], { part: 2 }, 16, 10));
  L.push(ball(V(0, -UPPER, 0), 0.0325, 0.0325, 0.0325, { part: 2 }, 14));
  const ring = (y, r) => Array.from({ length: 16 }, (_, i) => V(Math.sin(i / 16 * TAU) * r, y + 0.006 * Math.cos(i / 16 * TAU), Math.cos(i / 16 * TAU) * r));
  L.push(tube(ring(-0.080, 0.0375), 0.0055, { pal: 'gold', closed: true, seg: 26, sides: 6, out: V(0, 1, 0.01) }));
  return L;
}
/** 前腕とつり鐘形の袖。ローカルの -Z が「下」なので、袖口はそちらへ長く垂れる */
function foreArmParts() {
  const L = [loft([[-FORE - 0.01, 0.0160, 0.0135, 0.0135], [-0.12, 0.0200, 0.0195, 0.0195], [0, 0.0235, 0.0235, 0.0235]], { pal: 'skin', part: 1 }, 12, 8)];
  const bell = (g) => (u, v) => {
    const a = u * TAU, t = Math.pow(v, 1.0), down = (1 - Math.cos(a)) / 2;             // down: 上側0、垂れる側1
    const r = (0.0325 + 0.040 * Math.pow(t, 1.7) + 0.0045 * t * Math.cos(a * 6)) + g;
    const drop = 0.120 * Math.pow(t, 2.1) * down * down;
    const y = 0.004 - t * (FORE * 0.80 - 0.020 * Math.cos(a * 6) * t * t + 0.030 * down * t);
    return V(Math.sin(a) * r * 0.86, y, Math.cos(a) * r - drop);
  };
  const sway = (u, v) => 0.012 * v * v * (1 - Math.cos(u * TAU)) / 2;
  L.push(sheet(bell(0), 48, 16, { wrap: true, sway, part: 2, outside: (p, u) => V(Math.sin(u * TAU), 0, Math.cos(u * TAU)) }));
  L.push(sheet(bell(-0.0045), 48, 16, { pal: 'green', wrap: true, sway, part: 2, ink: 0, outside: (p, u) => V(-Math.sin(u * TAU), 0, -Math.cos(u * TAU)) }));
  for (const [v, r] of [[1, 0.0036], [0.90, 0.0020]]) L.push(tube(Array.from({ length: 48 }, (_, i) => bell(v < 1 ? 0.0012 : 0)(i / 48, v)), r, { pal: 'gold', closed: true, seg: 96, sides: 5, out: V(0, 1, 0.01), sway: () => 0.006, part: 2, ink: 0.7 }));
  const cuff = Array.from({ length: 12 }, (_, i) => V(Math.sin(i / 12 * TAU) * 0.0175, -FORE + 0.012, Math.cos(i / 12 * TAU) * 0.0155));
  L.push(tube(cuff, 0.0030, { pal: 'gold', closed: true, seg: 20, sides: 5, out: V(0, 1, 0.01), part: 2, ink: 0.7 }));
  return L;
}
/** 開いた手。手のひらは +Z を向く */
function openHandParts() {
  const o = { pal: 'skin', part: 1, ink: 0.7 }, y0 = -FORE, L = [];
  L.push(tube([V(0, y0 + 0.012, 0), V(0, y0 - 0.018, 0.001), V(0.001, y0 - 0.048, 0.003), V(0.001, y0 - 0.060, 0.004)], (t) => 0.0155 + 0.010 * Math.sin(Math.min(1, t * 1.25) * Math.PI / 2), { ...o, th: (t) => 0.0125 - 0.003 * t, seg: 10, sides: 10 }));
  const F = [[-0.0185, 0.044, -0.13], [-0.0065, 0.054, -0.04], [0.0060, 0.056, 0.04], [0.0175, 0.050, 0.13]];   // 小指 → 人さし指
  F.forEach(([x, len, fan], i) => { const b = V(x, y0 - 0.052, 0.003), curl = 0.012 + (3 - i) * 0.005;
    L.push(tube([b, b.clone().add(V(fan * len * 0.5, -len * 0.55, curl * 0.25)), b.clone().add(V(fan * len, -len, curl))], (t) => 0.0070 - 0.0022 * t, { ...o, seg: 8, sides: 7 })); });
  L.push(tube([V(0.014, y0 - 0.010, 0.004), V(0.030, y0 - 0.030, 0.010), V(0.037, y0 - 0.055, 0.014)], (t) => 0.0088 - 0.0032 * t, { ...o, seg: 8, sides: 7 }));
  return L;
}
/** 杖をにぎる手。杖と同じ座標で作り、杖といっしょに動かす → 手が杖から離れない */
const WRIST = V(0.066, GRIP - 0.006, -0.016);
function gripHandParts() {
  const o = { pal: 'skin', part: 1, ink: 0.7 }, L = [], y = GRIP;
  L.push(tube([V(0.076, y - 0.008, -0.018), WRIST.clone(), V(0.042, y, -0.012), V(0.017, y + 0.001, -0.010)], (t) => 0.015 + 0.018 * smoothstep(0.1, 0.65, t), { ...o, out: V(-0.25, 0, 1), th: 0.0115, seg: 10, sides: 10 }));
  for (let i = 0; i < 4; i++) {
    const fy = y + 0.0255 - i * 0.0165, r = 0.0205, a1 = [215, 225, 220, 205][i];
    const P = Array.from({ length: 7 }, (_, k) => { const a = lerp(-18, a1, k / 6) * deg, q = k === 0 ? 0.032 : r; return V(Math.cos(a) * q, fy - k * 0.0008, Math.sin(a) * q); });
    L.push(tube(P, (t) => 0.0092 - 0.0016 * t, { ...o, seg: 14, sides: 7 }));
  }
  L.push(tube([V(0.040, y + 0.018, -0.016), V(0.022, y + 0.036, -0.018), V(-0.002, y + 0.043, -0.018), V(-0.017, y + 0.041, -0.004)], (t) => 0.0100 - 0.003 * t, { ...o, seg: 10, sides: 7 }));
  return L;
}

/* ───────── 髪 ───────── */

/** 頭をおおう髪の表面。a = 向き、f = てっぺんからの角度（90度 = 横） */
const scalp = (a, f, g = 0) => V(HEAD.x + Math.sin(f) * Math.sin(a) * (0.1065 + g), HEAD.y + 0.010 + Math.cos(f) * (0.128 + g), HEAD.z - 0.008 + Math.sin(f) * Math.cos(a) * (0.112 + g));
/** 肩から腰へ流れる後ろ髪の表面。[高さ, 横の広がり, 後ろへの厚み]。a = 0 が真後ろ */
const MANE = [[0.66, 0.150, 0.215], [0.78, 0.178, 0.205], [0.90, 0.190, 0.185], [1.05, 0.184, 0.160], [1.18, 0.160, 0.140], [1.28, 0.130, 0.122], [1.36, 0.114, 0.116], [1.452, 0.1065, 0.120]];
const mane = (a, y, g = 0) => { const [w, d] = readTable(MANE, y); return V(Math.sin(a) * (w + g), y, -0.004 - Math.cos(a) * (d + g)); };
const outHead = (p) => (p.y > HEAD.y ? p.clone().sub(HEAD) : V(p.x, 0, p.z + 0.01));
const hairSway = (y) => 0.026 * Math.pow(smoothstep(1.32, 0.75, y), 1.4);

/** 髪の房1つ。まん中が太く、先は細くとがる */
function lock(pts, wide, o = {}) {
  const id = Math.floor((o.rand ?? 0.5) * 16);
  return tube(pts, (t) => wide * lerp(o.root ?? 0.6, 1, smoothstep(0, 0.35, t)) * Math.pow(1 - Math.pow(t, o.sharp ?? 3), 0.8) + 0.0006, {
    out: outHead, th: (t) => (o.thick ?? 0.0075) * lerp(0.7, 1, smoothstep(0, 0.3, t)) * Math.pow(1 - t ** 3, 0.7) + 0.0005,
    seg: 18, sides: 8, pal: 'hair', part: 3, kind: 1, ka: (u, v, p) => p.y - HEAD.y, kb: (u) => Math.cos(u * TAU) + 4 * id,
    sway: (u, v, p) => hairSway(p.y), ink: (u, v) => 1 - 0.55 * smoothstep(0.7, 1, v),
    col: (u, v, p) => mixC('#c0aede', '#a892cf', smoothstep(1.35, 0.8, p.y)), ...o });
}

function hairParts() {
  const L = [], R = seeded(7), rnd = (a, b) => lerp(a, b, R());
  const inner = { pal: 'hairIn', part: 3, sway: (u, v, p) => hairSway(p.y) };
  // すき間が見えないように、まず頭をぴったりおおう下地
  L.push(sheet((u, v) => { const a = u * TAU, back = (1 - Math.cos(a)) / 2;
    return scalp(a, v * lerp(66, 108, smoothstep(0.12, 0.42, back)) * deg, -0.006); }, 36, 14, { ...inner, wrap: true, outside: (p) => p.clone().sub(HEAD), ink: 0 }));
  // 後ろ髪の下地。波打つカーテン
  L.push(sheet((u, v) => { const a = (u * 2 - 1) * 104 * deg, y = lerp(1.47, 0.80 + 0.03 * Math.sin(u * 40), v);
    return mane(a * lerp(1, 0.78, smoothstep(1.36, 1.22, y)) + 0.05 * v * Math.sin(v * 14 + u * 9), y, -0.012 + 0.006 * v * Math.cos(u * 60)); }, 60, 24, { ...inner, outside: (p) => V(p.x, 0, p.z), ink: 0 }));

  // 後ろの長い房。つむじから頭にそって下り、肩の下から波打つ
  const back = (a0, end, wave, phase, wide, g) => {
    const P = [];
    for (const f of [3, 28, 57, 84]) P.push(scalp(Math.PI - a0 * lerp(1.0, 1, f / 84), f * deg, g * f / 84));
    for (let y = 1.36; y > end - 0.03; y -= 0.075) {
      const k = smoothstep(1.42, 0.95, y);
      P.push(mane(a0 * lerp(1, 0.78, smoothstep(1.36, 1.22, y)) + Math.sin((1.36 - y) * 15 + phase) * wave * k, y, g + 0.018 * k * Math.cos((1.36 - y) * 15 + phase)));
    }
    const e = P[P.length - 1]; e.x += Math.sign(a0 || 1) * 0.022; e.z -= 0.012; // 毛先は外へはねる
    L.push(lock(P, wide, { rand: R(), seg: 34, thick: 0.011, sharp: 2.4, root: 0.35 }));
  };
  for (let i = 0; i < 11; i++) back((-100 + i * 20) * deg, rnd(0.76, 0.84), 0.17, i * 1.9, 0.034, 0.000);
  for (let i = 0; i < 10; i++) back((-90 + i * 20) * deg, rnd(0.70, 0.80), 0.22, i * 2.3 + 1, 0.026, 0.009);
  // 横へふわっと広がる細い房
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const x0 = 0.100 + i * 0.004, P = [[x0, 1.44, -0.02 - i * 0.03], [x0 + 0.016, 1.35, -0.05 - i * 0.03], [x0 + 0.028, 1.26, -0.090 - i * 0.02], [x0 + 0.080, 1.15, -0.095 - i * 0.02],
      [x0 + 0.112, 1.04, -0.065 - i * 0.02], [x0 + 0.090, 0.94, -0.075 - i * 0.02], [x0 + 0.112 - i * 0.012, 0.85 - i * 0.03, -0.085], [x0 + 0.165 - i * 0.02, 0.79 - i * 0.03, -0.09], [x0 + 0.186 - i * 0.02, 0.80 - i * 0.03, -0.09]];
    L.push(lock(P.map(([x, y, z]) => V(s * (x + rnd(-0.004, 0.004)), y, z)), 0.026 - i * 0.003, { rand: R(), seg: 26, thick: 0.011, sharp: 2.3 }));
  }

  // 前髪。分け目から左右へ流す [根もとの向き, 先の向き, 先の角度, 太さ, 浮かせる量]
  const BANGS = [
    [-66, -82, 122, 0.019, 0.004], [-50, -68, 113, 0.024, 0.007], [-34, -52, 97, 0.012, 0.003], [-28, -50, 103, 0.025, 0.010], [-10, -33, 92, 0.012, 0.004],
    [-8, -30, 99, 0.024, 0.013], [6, -14, 105, 0.013, 0.006], [4, -9, 97, 0.020, 0.010], [12, 8, 90, 0.011, 0.004], [16, 17, 103, 0.022, 0.012],
    [30, 33, 94, 0.012, 0.004], [32, 42, 100, 0.024, 0.010], [50, 56, 110, 0.013, 0.004], [54, 65, 108, 0.022, 0.008], [66, 80, 121, 0.020, 0.005],
  ];
  for (const [a0, a1, f1, wide, g] of BANGS) {
    const P = [0, 0.2, 0.42, 0.64, 0.84, 1].map((t) => scalp(lerp(a0, a1, t * t) * deg, lerp(10, f1, t) * deg, 0.001 + g * Math.sin(t * 2.7)));
    L.push(lock(P, wide, { rand: R(), seg: 18, root: 0.6, sharp: 1.9 }));
  }
  // ほおの横の短い房、肩の前へ流れる長い房
  for (const s of [-1, 1]) {
    const f = (rows) => rows.map(([x, y, z]) => V(s * x, y, z));
    L.push(lock(f([[0.072, 1.545, 0.045], [0.100, 1.485, 0.052], [0.1035, 1.43, 0.052], [0.096, 1.38, 0.052], [0.080, 1.338, 0.056]]), 0.016, { rand: R(), sharp: 2.4 }));
    L.push(lock(f([[0.070, 1.550, 0.020], [0.103, 1.490, 0.028], [0.112, 1.42, 0.034], [0.103, 1.35, 0.040], [0.108, 1.285, 0.056], [0.132, 1.225, 0.074], [0.122, 1.165, 0.100], [0.083, 1.110, 0.116], [0.082, 1.060, 0.118], [0.112, 1.030, 0.112], [0.126, 1.048, 0.106]]),
      0.021, { rand: R(), seg: 34, thick: 0.013, sharp: 2.8 }));
    L.push(lock(f([[0.075, 1.545, -0.005], [0.106, 1.480, 0.000], [0.118, 1.40, -0.004], [0.112, 1.32, -0.040], [0.124, 1.255, -0.090], [0.168, 1.190, -0.102], [0.200, 1.110, -0.096], [0.178, 1.035, -0.086], [0.186, 0.965, -0.075], [0.224, 0.925, -0.075]]),
      0.023, { rand: R(), seg: 34, thick: 0.013, sharp: 3 }));
    // 長い房に寄りそう細い毛
    L.push(lock(f([[0.080, 1.535, 0.030], [0.106, 1.470, 0.040], [0.110, 1.39, 0.042], [0.098, 1.32, 0.050], [0.106, 1.26, 0.070], [0.122, 1.205, 0.092], [0.104, 1.150, 0.110], [0.082, 1.115, 0.118], [0.070, 1.085, 0.116]]),
      0.010, { rand: R(), seg: 30, thick: 0.008, sharp: 2.5 }));
  }
  // 頭のてっぺんを通る三つ編み。3本の管を、位相を1/3ずつずらして交差させる
  const arc = (t) => { const f = lerp(-88, 88, t) * deg; return { p: V(Math.sin(f) * 0.109, HEAD.y + 0.010 + Math.cos(f) * 0.131, HEAD.z + 0.012 - 0.022 * Math.abs(Math.sin(f)) ** 3), n: V(Math.sin(f), Math.cos(f), 0.15).normalize() }; };
  for (let k = 0; k < 3; k++) {
    const P = Array.from({ length: 61 }, (_, i) => { const t = i / 60, q = arc(t), a = t * TAU * 6 + k * TAU / 3;
      return q.p.addScaledVector(V(0, 0, 1), Math.sin(a) * 0.0120).addScaledVector(q.n, 0.007 + Math.sin(a * 2) * 0.0042); });
    L.push(tube(P, 0.0104, { pal: 'hair', th: 0.0080, seg: 110, sides: 6, part: 3, kind: 1, ka: -1, kb: 4 * k, out: (p) => p.clone().sub(HEAD), ink: 0.8 }));
  }
  // 髪飾り: 白ゆりと緑のリボン（本人の右 = 画面の左）
  const at = V(-0.112, 1.500, 0.036);
  for (const [dx, dy, dz, w] of [[-0.075, -0.135, -0.006, 0.013], [-0.045, -0.175, 0.012, 0.012]]) L.push(tube([at.clone(), at.clone().add(V(dx * 0.5, dy * 0.25, dz)), at.clone().add(V(dx * 0.65, dy * 0.62, dz + 0.012)), at.clone().add(V(dx * 1.1, dy, dz))],
    (t) => w * (0.5 + t), { pal: 'green', col: C('#4fb592'), th: 0.0014, out: (p, t) => V(-0.5 + t, 0.2, 1), seg: 14, sides: 6, part: 3, sway: (u, t) => 0.018 * t, ink: 0.7 }));
  for (const [dx, dy] of [[-0.062, 0.022], [-0.050, -0.040]]) L.push(tube([at.clone(), at.clone().add(V(dx * 0.6, dy * 1.5, 0.004)), at.clone().add(V(dx * 1.1, dy, -0.008)), at.clone().add(V(dx * 0.6, dy * 0.2, -0.012)), at.clone().add(V(0, 0, -0.008))],
    (t) => 0.007 + 0.008 * Math.sin(t * Math.PI), { pal: 'green', th: 0.0014, out: V(-0.3, 0.2, 1), seg: 16, sides: 6, part: 3, ink: 0.7 }));
  L.push(...place(flower({ n: 6, wide: 0.0155, cup: 0.004, seg: 9, stamen: 0.026, turn: 0.2, core: '#cfe0a0', part: 3, ink: 0.7, path: [[0.002, 0], [0.013, 0.016], [0.032, 0.026], [0.050, 0.020], [0.058, 0.010]] }), at.clone().add(V(-0.004, 0.004, 0.004)), V(-0.62, 0.22, 0.75)));
  return L;
}

/* ───────── 材質 ───────── */
const CLAY = hex('#CDB99A'), FRESH = hex('#E8963C');

export const CHARACTER_STEPS = [
  { title: '骨組みと頭身を決める', file: 'character.js', code: 'const SHOULDER = 0.138, SHOULDER_Y = 1.212;', note: '身長1.6mを頭6つ強に分け、肩・ひじ・ひざの位置を先に決めます。骨組みの比率が決まっていると、後から服や髪を足しても形が崩れません。' },
  { title: '体のかたまりを作る', file: 'character.js', code: '[1.13, 0.105, 0.088, -0.064]', note: '「高さ・横幅・前・後ろ」の数を並べた表です。その高さで体を輪切りにした形を表し、輪切りどうしをなめらかにつなぐと胴や足になります。' },
  { title: '服を重ねる', file: 'character.js', code: 'y = top - v * (len - dip * Math.pow(Math.abs(u), 2.2));', note: 'u は布の左右の位置です。端へ行くほど丈を短くすると、花びらの形になります。同じ布を向きだけ変えて、ぐるりと並べてスカートにします。' },
  { title: '髪の房を植える', file: 'character.js', code: 'Math.pow(1 - Math.pow(t, o.sharp ?? 3), 0.8)', note: '髪は1本ずつではなく「房」で作ります。曲線にそって平たい管をのばし、この式で先を細くとがらせます。約50の房を重ねています。' },
  { title: '色を塗り、顔を描く', file: 'face.js', code: 'c.scale(s * EYE.size, EYE.size);', note: '顔は1枚の絵を正面から映しています。s を1と-1に変えて同じ目を2回描くと、鏡に映したように左右がぴったりそろいます。' },
  { title: '光と輪郭線で仕上げる', file: 'character.js', code: 'paint = mix(shadeCol, paint, light);', note: '日かげを黒くせず、肌は桃色、白い布は薄紫という「別の色」に変えます。最後に細い輪郭線を足すと、アニメの絵のように見えてきます。' },
  { title: '歩かせる', file: 'character.js', code: 'phase += speed * dt / stride;', note: '時間ではなく「進んだ距離」で足の動きを進めます。地面に着いた足は体と同じ速さで後ろへ動くので、足がすべっているように見えません。' },
];

/* ───────── 組み立て ───────── */
export function createCharacter({ blinkSeed = 3 } = {}) {
  const uStep = { value: 5 }, uBreath = { value: 0 };
  const list = (n, make) => ({ value: Array.from({ length: n }, make) });
  /* 歩くための値。毎コマここだけを書きかえ、頂点を動かす計算は GPU にまかせる */
  const uLeg = list(8, () => new THREE.Matrix4());                      // 右 [もも,すね,足,つま先]、左 [同じ] の動き
  const uHip = list(2, () => V()), uKnee = list(2, () => V());          // スカートが足をよけるための、足のつけ根とひざ
  const uDrag = { value: V() }, uTwist = { value: 0 }, uPush = { value: 0 };   // 風に引かれる向き・胴のひねり・スカートを押す強さ
  const uniforms = { uStep, uBreath, uLeg, uHip, uKnee, uDrag, uTwist, uPush };
  const DECL = 'uniform float uBreath, uTwist, uPush; uniform mat4 uLeg[8]; uniform vec3 uHip[2], uKnee[2], uDrag; attribute vec3 aMove; attribute vec4 aLeg;';
  const move = (turnNormal = '') => /* glsl */ `
    transformed.y += uBreath * aMove.y;
    float ph_ = position.y * 5.0 + position.z * 3.0;
    transformed.x += aMove.x * uWind * (0.5 * sin(uTime * 1.5 + ph_) + 0.35 * sin(uTime * 0.7 + position.x * 4.0));
    transformed.z += aMove.x * uWind * 0.45 * cos(uTime * 1.2 + ph_ + position.x * 6.0);
    if (aLeg.w > 5.5) {                                    // 胴: 腰から上を少しひねる
      float a_ = uTwist * smoothstep(0.95, 1.18, position.y);
      transformed.xz = vec2(transformed.x * cos(a_) + transformed.z * sin(a_), transformed.z * cos(a_) - transformed.x * sin(a_));
    } else if (aLeg.w > 4.5) {                             // 髪: 後ろへなびく。胸の前の房は、体にめりこむので少しだけ
      float free_ = 1.0 - smoothstep(-0.04, 0.05, position.z);
      transformed += uDrag * aMove.x * mix(0.10, 1.0, free_);
      free_ *= uPush * smoothstep(-0.04, -0.20, position.y); transformed.x *= 1.0 - 0.20 * free_; transformed.z -= 0.050 * free_;   // 歩くときは腕のじゃまにならないよう後ろへまとめる
    } else if (aLeg.w > 3.5) {                             // 背中の長い帯
      transformed += uDrag * aMove.x;
    } else if (aLeg.w > 2.5) {                             // スカート: なびかせてから、足より内側へ来た布を外へ押し出す
      vec3 pull_ = uDrag * aMove.x * 0.7; transformed += pull_;
      vec2 dir_ = normalize(transformed.xz); float need_ = 0.0;
      for (int i = 0; i < 2; i++) {
        vec3 h_ = uHip[i], k_ = uKnee[i]; float fall_ = max(h_.y - k_.y, 0.05);
        vec2 leg_ = mix(h_.xz, k_.xz, clamp((h_.y - transformed.y) / fall_, 0.0, 1.0));     // この高さでの、ももの中心
        float wide_ = 0.062 * min(1.7, sqrt(1.0 + dot(k_.xz - h_.xz, k_.xz - h_.xz) / (fall_ * fall_)));
        need_ = max(need_, dot(dir_, leg_) + wide_);
      }
      float over_ = need_ - aLeg.x - dot(dir_, pull_.xz);
      over_ = 0.5 * (over_ + sqrt(over_ * over_ + 0.0009)) * uPush * smoothstep(0.90, 0.70, position.y);   // 角が立たないよう丸くつなぐ
      transformed.xz += mix(dir_ * over_, vec2(0.0, over_ * 1.04), aLeg.y);                // 正面のリボンは真っすぐ前へ（横に広げない）
      transformed.y += over_ * 0.22;
    } else if (aLeg.w > 0.5) {                             // 足: 4本の骨の動きを、割合どおりに混ぜる
      int b_ = aLeg.w > 1.5 ? 4 : 0;
      mat4 bone_ = uLeg[b_] * aLeg.x + uLeg[b_ + 1] * aLeg.y + uLeg[b_ + 2] * aLeg.z + uLeg[b_ + 3] * (1.0 - aLeg.x - aLeg.y - aLeg.z);
      transformed = (bone_ * vec4(transformed, 1.0)).xyz;
      ${turnNormal}
    }`;
  const MOVE = move();
  // 体・服・髪・杖は、この1つの材質で全部描く。色は頂点が持っている
  const cloth = toon({
    vertexColors: true, side: THREE.DoubleSide, soft: [0.15, 0.25], uniforms,
    vertPars: DECL + 'attribute vec3 aShade; attribute vec4 aKind; varying vec3 vShade; varying vec4 vKind;',
    vertMove: `${move('objectNormal = normalize(mat3(bone_) * objectNormal); transformedNormal = normalMatrix * objectNormal; vNormal = normalize(transformedNormal);')}\nvShade = aShade; vKind = aKind;`,
    fragPars: 'uniform float uStep; varying vec3 vShade; varying vec4 vKind;',
    paint: /* glsl */ `
      light = smoothstep(0.3, 0.7, light);
      if (uStep < 3.5) {                                   // 途中: 粘土色。いま足した部分だけ橙
        paint = abs(vKind.w - uStep) < 0.5 ? ${FRESH} : ${CLAY}; light = 0.35 + 0.65 * light;
      } else {
        vec3 shadeCol = vShade;
        if (vKind.x > 0.5 && vKind.x < 1.5) {              // 髪: 細い毛の筋と、輪のようなつや
          float c_ = mod(vKind.z + 2.0, 4.0) - 2.0, id_ = floor((vKind.z + 2.0) / 4.0);
          float hair_ = smoothstep(0.10, 0.02, abs(fract(c_ * 1.3 + id_ * 0.37) - 0.5)) * 0.10;
          paint *= 1.0 - hair_; shadeCol *= 1.0 - hair_;
          float mid_ = 0.060 + 0.012 * abs(c_) + 0.004 * sin(id_ * 2.7);
          float shine_ = smoothstep(0.0025, 0.0, abs(vKind.y - mid_) - 0.0080 * (1.0 - 0.80 * abs(c_)));
          paint = mix(paint, ${hex('#f1e9fb')}, shine_ * 0.85); shadeCol = mix(shadeCol, ${hex('#a99ad0')}, shine_ * 0.7);
        } else if (vKind.x > 1.5) {                        // 金: 明るい反射を1本
          float r_ = dot(normal, normalize(vec3(-0.35, 0.55, 0.75)));
          paint = mix(paint, ${hex('#fff0b8')}, smoothstep(0.86, 0.92, r_));
          shadeCol = mix(shadeCol, ${hex('#d99a44')}, smoothstep(0.3, 0.4, r_));
        }
        if (!gl_FrontFacing) { light = 0.0; shadeCol *= 0.72; }   // 布や髪の内側はいつも暗く
        if (uStep < 4.5) light = 1.0;                      // 4番目の手順は、光なしの平らな色
        vec3 calm_ = mix(vec3(1.0), 1.0 / uSunTint, 0.65); paint *= calm_; shadeCol *= calm_;       // 太陽の黄色を少し打ち消し、白と薄紫をにごらせない
        paint = mix(shadeCol, paint, light); light = 1.0;  // 日かげは「黒」ではなく「別の色」へ
      }`,
  });
  const faces = faceTextures();                             // まばたき用の3枚の絵
  const faceMat = toon({
    map: faces[0], soft: [-0.36, -0.30], uniforms,
    fragPars: 'uniform float uStep;',
    paint: /* glsl */ `
      if (uStep < 3.5) { paint = abs(uStep - 1.0) < 0.5 ? ${FRESH} : ${CLAY}; light = 0.35 + 0.65 * light; }
      else { if (uStep < 4.5) light = 1.0; paint *= mix(${hex('#f2c4b8')}, mix(vec3(1.0), 1.0 / uSunTint, 0.65), light); light = 1.0; }`,
  });

  /** 影を描くときも同じ動きをさせる（これがないと、影だけ立ったままになる） */
  const shade = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  shade.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, AIR, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform float uTime, uWind; ${DECL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${MOVE}`);
  };
  shade.customProgramCacheKey = () => 'chara-shadow';

  /** 部品リストを1つの形にまとめる。体→服→髪の順に並べ、途中の手順では後ろを描かない */
  const meshes = [];
  const build = (parts, { shadow = true, receive = true, ink = 0.0030, at = null, bone = 0 } = {}) => {
    for (const g of parts) if (!g.attributes.aLeg) rig(g, () => [0, 0, 0, bone]);
    parts.sort((a, b) => a.attributes.aKind.getW(0) - b.attributes.aKind.getW(0));
    const cut = [0, 0, 0, 0];
    for (const g of parts) for (let k = g.attributes.aKind.getW(0); k < 4; k++) cut[k] += g.index.count;
    const geo = mergeGeometries(parts); parts.forEach((g) => g.dispose());
    if (at) geo.translate(-at.x, -at.y, -at.z);
    const mesh = new THREE.Mesh(geo, cloth);
    mesh.castShadow = shadow; mesh.receiveShadow = receive; mesh.customDepthMaterial = shade;
    // 輪郭線: air.js の線に「揺れ」「太さの強弱」「場所ごとの色」を足す
    const line = outline(mesh, 0.001), base = line.material.onBeforeCompile;
    line.material.onBeforeCompile = (sh, r) => {
      base(sh, r); Object.assign(sh.uniforms, AIR, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime, uWind; ' + DECL + ' attribute vec3 aShade; varying vec3 vInk;')
        .replace(/vec3 transformed = [^;]*;/, `vec3 transformed = position + normalize(normal) * ${ink.toFixed(4)} * aMove.z;\n${MOVE}\nvInk = aShade; if (aMove.z < 0.001) transformed = vec3(0.0);   // 太さ0 = 線を描かない`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vInk;')
        .replace('#include <color_fragment>', `diffuseColor.rgb = mix(vInk * vInk * 0.45, ${hex('#3d2c48')}, 0.45);`);
    };
    line.material.customProgramCacheKey = () => `chara-ink${ink}`;
    mesh.userData.bones = uLeg.value; meshes.push({ mesh, line, cut });
    return mesh;
  };

  const group = new THREE.Group(), model = new THREE.Group(); group.name = 'character'; group.add(model);
  const body = build([...bodyParts(), ...outfitParts(), ...skirtParts()], { bone: 6 }); model.add(body);

  // 頭: 首を軸に少しかしげる
  const head = new THREE.Group(); head.position.copy(NECK); model.add(head);
  const face = new THREE.Mesh(headGeometry(), faceMat); face.position.copy(HEAD).sub(NECK); face.castShadow = true;   // receiveShadow は付けない
  const faceLine = outline(face, 0.0028, '#8a5560');
  const hair = build(hairParts(), { receive: false, at: NECK, bone: 5 }); head.add(face, hair);

  // 腕と杖
  const arms = [-1, 1].map((s) => {
    const upper = build(upperArmParts()), fore = build([...foreArmParts(), ...(s > 0 ? openHandParts() : [])]);
    model.add(upper, fore);
    return { s, upper, fore };
  });
  const staff = new THREE.Group(); model.add(staff);
  staff.add(build([...staffParts(), ...gripHandParts()], { receive: false }));

  // 宝石と浮かぶ結晶（自分で光る。面ごとに明るさを変えてガラスらしく）
  const gemMat = toon({ color: '#53d8b4', emissive: '#1b7f68', emissiveIntensity: 0.9, side: THREE.DoubleSide, uniforms,
    paint: /* glsl */ `float f_ = dot(normal, normalize(vec3(-0.5, 0.6, 0.62)));
      paint = mix(${hex('#2fa98f')}, ${hex('#c9ffe6')}, smoothstep(-0.3, 0.9, f_)); light = 1.0;` });
  const tip = new THREE.Object3D(); tip.position.y = 1.690; staff.add(tip);
  const gem = new THREE.Mesh(crystal(0.033, 0.120, 0.075), gemMat); gem.castShadow = true; tip.add(gem);
  const gemLine = outline(gem, 0.0022, '#1d6b60');
  const small = mergeGeometries([crystal(0.016, 0.028, 0.028, 4).applyMatrix4(new THREE.Matrix4().makeScale(1, 1, 0.6)).translate(0, 1.368, 0)]);
  const staffGem = new THREE.Mesh(small, gemMat); staff.add(staffGem);
  const chest = torsoPoint(0, 1.142, 0.020);
  const bodyGem = new THREE.Mesh(mergeGeometries([crystal(0.0065, 0.010, 0.012, 4).translate(chest.x, chest.y, chest.z), crystal(0.0036, 0.006, 0.006, 4).translate(0, 1.286, 0.036)]), gemMat); model.add(bodyGem);
  // ぼんやりした光: 中心が明るい円の絵を、足し算で重ねる
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const ctx = cv.getContext('2d'), grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(215,255,150,.75)'); grad.addColorStop(0.3, 'rgba(170,255,120,.28)'); grad.addColorStop(1, 'rgba(150,255,110,0)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 128, 128);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.scale.setScalar(0.42); tip.add(glow);

  /* ── ポーズ ── */
  const X = V(), Y = V(), Z = V(), M = new THREE.Matrix4();
  /** 骨を a から b へ向ける。up = ローカル +Z を寄せたい方向 */
  const aim = (obj, a, b, up) => {
    Y.copy(a).sub(b).normalize(); Z.copy(up).addScaledVector(Y, -up.dot(Y)).normalize(); X.crossVectors(Y, Z);
    obj.position.copy(a); obj.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z));
  };
  /** 肩と手首の位置から、ひじの位置を三角形の計算（余弦定理）で求める */
  const UP = V(0, 1, 0);
  const reach = (arm, wrist, hint, up = V(arm.s * 0.25, 1, 0.15)) => {
    const S = V(arm.s * SHOULDER, SHOULDER_Y + uBreath.value, -0.008).applyAxisAngle(UP, uTwist.value), d = wrist.clone().sub(S), len = Math.min(d.length(), UPPER + FORE - 0.002);
    d.normalize();
    const along = (UPPER ** 2 - FORE ** 2 + len ** 2) / (2 * len), high = Math.sqrt(Math.max(0, UPPER ** 2 - along ** 2));
    const side = hint.clone().addScaledVector(d, -hint.dot(d)).normalize();
    const E = S.clone().addScaledVector(d, along).addScaledVector(side, high);
    aim(arm.upper, S, E, V(0, 0, 1)); aim(arm.fore, E, S.clone().addScaledVector(d, len), up);
  };

  /* ── 歩く・走る ── */
  // 速さごとの歩き方の表 [速さ m/s, 1周期（左右1歩ずつ）で進む m, 足が地面に着いている割合]。走ると着く時間が短くなり、体が宙に浮く
  const GAIT = [[0, 0.56, 0.68], [0.8, 0.84, 0.64], [1.7, 1.20, 0.60], [2.7, 1.62, 0.45], [3.8, 2.10, 0.34]];
  const frac = (x) => x - Math.floor(x), ease = (rate, dt) => 1 - Math.exp(-rate * dt);
  let wish = 0, demo = false, soft = 0, phase = 0, going = false;       // soft = ゆっくり追いかける速さ（姿勢用）
  let m = 0, r = 0, bob = 0, side = 0, swing = 0, wave = 0, drop = 0;                       // m: 0 立つ 1 歩く / r: 0 歩く 1 走る / swing: 左足が前なら +
  const pull = V(), goal = V();
  const feet = [-1, 1].map((s, i) => {
    const hip = hipAt(s), knee = kneeAt(s), rest = soleAt(s), ankle = V(rest.x, ANKLE_Y, rest.z);
    const f = { s, i, rest, hip, thigh: hip.distanceTo(knee), shin: knee.distanceTo(ankle), at: rest.clone(), yaw: s * TURN, pitch: 0, toe: 0,
      down: true, u: 0, liftAt: 0, from: rest.clone(), fromYaw: 0, fromPitch: 0, back: [] };
    // 立ち姿の骨の向きを逆算しておく。「今の向き × 立ち姿の逆」= 頂点をどれだけ動かすか
    f.back = [boneAt(new THREE.Matrix4(), hip, knee).invert(), boneAt(new THREE.Matrix4(), knee, ankle).invert(), new THREE.Matrix4().makeRotationY(s * TURN).setPosition(rest).invert()];
    return f;
  });
  /** a から b へのびる骨の、位置と向き。横向きの軸を先に決めると、ももが水平になっても裏返らない */
  function boneAt(out, a, b) {
    Y.copy(a).sub(b).normalize(); X.set(1, 0, 0).addScaledVector(Y, -Y.x).normalize(); Z.crossVectors(X, Y);
    return out.makeBasis(X, Y, Z).setPosition(a);
  }
  const liftOff = (f, at) => { f.down = false; f.u = 0; f.liftAt = at; f.from.copy(f.at); f.fromYaw = f.yaw; f.fromPitch = f.pitch; };

  /** 足の裏を dt 秒ぶん動かす。speed = 今の速さ */
  function stepFeet(speed, dt) {
    const mix = readTable(GAIT, soft), duty = mix[1], stride = Math.max(mix[0], readTable(GAIT, speed)[0] * 0.6);
    const front = stride * duty * lerp(0.44, 0.40, r);                  // 足を着く場所（体からどれだけ前か）
    if (speed > 0.02) {
      if (!going) {                                                     // 歩き始め: 浮いている足か、後ろの足から出す
        going = true;
        const [a, b] = feet, first = a.down !== b.down ? (a.down ? b : a) : a.at.z < b.at.z - 0.01 ? a : b;
        phase = duty + 1e-4 + (first.s < 0 ? 0.5 : 0);
        for (const f of feet) if (!f.down) liftOff(f, frac(phase + (f.s < 0 ? 0.5 : 0)));
      }
      const was = phase;
      phase += speed * dt / stride;                                     // 時間ではなく「進んだ距離」で進める
      for (const f of feet) {
        const shift = f.s < 0 ? 0.5 : 0, p = frac(phase + shift), landed = Math.floor(phase + shift) > Math.floor(was + shift);
        if (f.down) {
          f.at.z -= speed * dt;                                         // 着いている足は、体と同じ速さで後ろへ = 地面では動かない
          const q = p / duty;
          if (p >= duty && !landed) liftOff(f, p);
          else f.pitch = f.fromPitch * (1 - smoothstep(0, 0.22, q)) + lerp(0.80, 0.90, r) * m * smoothstep(0.48, 1, q);   // かかと → 足裏 → つま先
        } else if (landed) {
          f.down = true; f.at.set(f.s * lerp(0.062, 0.036, m), 0, front - p * stride); f.yaw = f.s * lerp(TURN, 0.05, m); f.fromPitch = f.pitch;
        } else {
          const u = f.u = Math.min(1, (p - f.liftAt) / (1 - f.liftAt)), u2 = u * u, u3 = u2 * u, slide = -stride * (1 - f.liftAt) * 0.6;
          // 前後はエルミート曲線: 出発も着地も、地面と同じ速さで後ろへ動きながら → つながりがなめらか
          f.at.z = (2 * u3 - 3 * u2 + 1) * f.from.z + (u3 - 2 * u2 + u) * slide + (3 * u2 - 2 * u3) * front + (u3 - u2) * slide;
          f.at.x = lerp(f.from.x, f.s * lerp(0.062, 0.036, m), smoothstep(0, 1, u));
          f.at.y = f.from.y * (1 - u) ** 2 + lerp(0.032, 0.125, r) * m * Math.sin(Math.PI * u);
          f.yaw = lerp(f.fromYaw, f.s * lerp(TURN, 0.05, m), smoothstep(0, 1, u));
          f.pitch = lerp(lerp(f.fromPitch, lerp(0.95, 1.55, r) * m, smoothstep(0, 0.35, u)), -lerp(0.30, 0.10, r) * m, smoothstep(0.30, 0.95, u));
        }
      }
    } else {                                                            // 止まる: 片足ずつ、小さく踏んで立ち姿へ戻す
      if (going) { going = false; for (const f of feet) if (!f.down) liftOff(f, 0); }
      const busy = feet.some((f) => !f.down);
      for (const f of feet) {
        const off = f.at.distanceTo(f.rest);
        if (f.down) { if (!busy && feet.every((g) => g.down) && (off > 0.003 || Math.abs(f.pitch) > 0.01)) liftOff(f, 0); if (f.down) continue; }
        const u = f.u = Math.min(1, f.u + dt / 0.24), e = smoothstep(0, 1, u);
        f.at.lerpVectors(f.from, f.rest, e); f.at.y = f.from.y * (1 - e) + 0.03 * Math.min(1, f.from.distanceTo(f.rest) / 0.15) * Math.sin(Math.PI * u);
        f.yaw = lerp(f.fromYaw, f.s * TURN, e); f.pitch = f.fromPitch * (1 - e);
        if (u >= 1) { f.down = true; f.at.copy(f.rest); f.pitch = f.fromPitch = 0; }
      }
    }
    // 着いている間、つま先は地面にぺたんと残る。浮いたら足といっしょに向く
    for (const f of feet) f.toe = f.pitch < 0 ? f.pitch : f.down ? 0 : f.pitch * smoothstep(0, 0.3, f.u);
  }

  const inv = new THREE.Matrix4(), foot = new THREE.Matrix4(), toe = new THREE.Matrix4(), T = new THREE.Matrix4(), RX = new THREE.Matrix4();
  const hipW = V(), ankle = V(), kneeP = V(), dirP = V(), bend = V();
  /** 足の裏の位置と傾き → 足の行列。かかと（または指のつけ根）を中心に回す */
  const footMatrix = (out, f, pitch, pivot) => out.makeRotationY(f.yaw).setPosition(f.at)
    .multiply(T.makeTranslation(0, 0, pivot)).multiply(RX.makeRotationX(pitch)).multiply(T.makeTranslation(0, 0, -pivot));

  function moveBody(dt) {
    const speed = demo ? 1.7 : wish;
    // コマ落ちしても足がとばないよう、細かく分けて進める
    const parts = Math.max(1, Math.ceil(dt * 60 - 0.01));
    for (let i = 0; i < parts; i++) {
      soft += (speed - soft) * ease(8, dt / parts); if (speed === 0 && soft < 0.002) soft = 0;
      m = smoothstep(0.02, 1.0, soft); r = smoothstep(1.9, 3.6, soft);
      stepFeet(speed, dt / parts);
    }
    const [R_, L_] = feet, duty = readTable(GAIT, soft)[1];
    swing = clamp((L_.at.z - R_.at.z) / lerp(0.62, 0.72, r), -1.1, 1.1);
    // 腰の上下: 歩くと片足で立ったとき一番高く、走ると宙にいるとき一番高い
    const beat = Math.cos(4 * Math.PI * (phase - duty / 2)), was = bob;
    side += (0.013 * m * (1 - 0.6 * r) * Math.cos(TAU * (phase - duty / 2)) - side) * ease(16, dt);
    wave += (m * lerp(-0.028 + 0.014 * beat, -0.050 - 0.026 * beat, r) - wave) * ease(28, dt);
    drop *= 1 - ease(13, dt); bob = wave + drop;                        // drop = 足が届くように追加で腰を下げる量。ゆっくり戻す
    // 上半身ごと、腰を中心に少し前へかたむける
    const lean = lerp(0.035 * m, 0.17, r); model.rotation.set(lean, 0, -side * 1.2);
    const place = () => { model.position.set(side, HIP_Y + bob, 0).sub(hipW.set(0, HIP_Y, 0).applyEuler(model.rotation)); model.updateMatrix(); };
    place();
    let low = 0;
    for (const f of feet) {
      footMatrix(foot, f, f.pitch, f.pitch < 0 ? HEEL : BALL); f.ankle ??= V(); f.ankle.set(0, ANKLE_Y, 0).applyMatrix4(foot);
      // 着いている足に届く高さまで、腰を下げる。もうすぐ着く足の分も、少しずつ下げ始めて急に沈まないようにする
      const slack = f.down ? 0 : 0.16 * (1 - smoothstep(0.35, 1, f.u));
      hipW.copy(f.hip).applyMatrix4(model.matrix); const reachMax = (f.thigh + f.shin) * 0.9985;
      low = Math.min(low, f.ankle.y + Math.sqrt(Math.max(0, reachMax ** 2 - (hipW.x - f.ankle.x) ** 2 - (hipW.z - f.ankle.z) ** 2)) - hipW.y + slack);
    }
    if (low < 0) { low = Math.max(low, -0.14); drop += low; bob += low; place(); }
    inv.copy(model.matrix).invert();
    for (const f of feet) {
      const b = f.i * 4, max = (f.thigh + f.shin) * 0.9985;
      footMatrix(foot, f, f.pitch, f.pitch < 0 ? HEEL : BALL); footMatrix(toe, f, f.toe, f.pitch < 0 ? HEEL : BALL);
      foot.premultiply(inv); toe.premultiply(inv);
      ankle.set(0, ANKLE_Y, 0).applyMatrix4(foot);
      dirP.copy(ankle).sub(f.hip); let len = dirP.length(); dirP.divideScalar(len);
      if (len > max) { T.makeTranslation(dirP.x * (max - len), dirP.y * (max - len), dirP.z * (max - len)); foot.premultiply(T); toe.premultiply(T); ankle.addScaledVector(dirP, max - len); len = max; }
      // ひざ: 腕と同じ三角形の計算。いつも前へ曲げる
      const along = (f.thigh ** 2 - f.shin ** 2 + len ** 2) / (2 * len), high = Math.sqrt(Math.max(0, f.thigh ** 2 - along ** 2));
      bend.set(0, 0, 1).addScaledVector(dirP, -dirP.z).normalize();
      kneeP.copy(f.hip).addScaledVector(dirP, along).addScaledVector(bend, high);
      boneAt(uLeg.value[b], f.hip, kneeP).multiply(f.back[0]); boneAt(uLeg.value[b + 1], kneeP, ankle).multiply(f.back[1]);
      uLeg.value[b + 2].multiplyMatrices(foot, f.back[2]); uLeg.value[b + 3].multiplyMatrices(toe, f.back[2]);
      uHip.value[f.i].copy(f.hip); uKnee.value[f.i].copy(kneeP);
    }
    uPush.value = m; uTwist.value = m * lerp(0.10, 0.15, r) * swing;
    // 髪と布は「ばね」で引く。体より少し遅れてついてくるので、止まったときも自然にゆれもどる
    const rise = dt > 0 ? (bob - was) / dt : 0; goal.set(-1.0 * m * swing, 0.35 * soft - clamp(rise, -0.6, 0.6) * 5.0, -1.75 * soft);
    const n = Math.min(12, Math.ceil(dt * 90)), h = n ? Math.min(dt, 0.13) / n : 0;
    for (let i = 0; i < n; i++) { pull.addScaledVector(bend.copy(goal).sub(uDrag.value).multiplyScalar(70).addScaledVector(pull, -10), h); uDrag.value.addScaledVector(pull, h); }
  }

  let clock = 0, castAt = -99, blinkAt = 2.2, blinkFrame = 0; const R = seeded(blinkSeed);
  const grip = V(), carry = V(), turn = new THREE.Euler();
  function pose(t) {
    uBreath.value = 0.0032 * Math.sin(t * 1.7);
    const c = t - castAt, k = smoothstep(0, 0.45, c) * (1 - smoothstep(2.0, 2.7, c));       // 0 = ふだん、1 = 杖をかかげた姿
    const over = Math.sin(Math.min(1, Math.max(0, c) / 0.6) * Math.PI) * 0.03 * (c < 0.6 ? 1 : 0);
    // 杖: 歩くときは少し持ち上げて前へかたむける。にぎる点を決め、そこから杖の位置を逆算する
    const go = m * (1 - k), step = Math.cos(2 * TAU * phase);
    staff.rotation.set(lerp(0.10 * k, lerp(0.13, 0.30, r) + 0.02 * step, go), 0.25, lerp(lerp(0.015, 0.03, k), 0.05, go));
    staff.position.set(lerp(-0.385, -0.330, k), k * 0.235 + over + uBreath.value * 0.3 * k, lerp(0.130, 0.175, k));
    grip.set(0, GRIP, 0).applyEuler(turn.set(0.10 * k, 0.25, lerp(0.015, 0.03, k))).add(staff.position);
    grip.lerp(carry.set(lerp(-0.345, -0.310, r), lerp(1.045, 1.075, r) + 0.008 * step, lerp(0.135, 0.150, r) + lerp(0.030, 0.050, r) * swing), go);
    staff.position.copy(grip).sub(carry.set(0, GRIP, 0).applyEuler(staff.rotation)); staff.updateMatrix();
    const end = grip.copy(staff.position).applyMatrix4(model.matrix).y, floor = 0.035 * m;   // 杖の下端が地面にもぐらないように
    if (m > 0 && end < floor) { staff.position.y += floor - end; staff.updateMatrix(); }
    reach(arms[0], WRIST.clone().applyMatrix4(staff.matrix), V(-0.55, -0.8, -0.45));
    // 左腕: 左足と逆に振る。走るときはひじを曲げる
    const calm = Math.sin(t * 0.9) * 0.006, w = V(lerp(0.330, 0.400, k), lerp(0.985, 1.17, k) + calm, lerp(0.150, 0.13, k));
    w.lerp(V(lerp(0.265, 0.235, r), lerp(0.905, 1.010, r) + lerp(0.015, 0.075, r) * -swing, lerp(0.070, 0.085, r) - lerp(0.130, 0.170, r) * swing), go);
    reach(arms[1], w, V(0.45 + 0.35 * go, -1 + 0.4 * go, -0.5 - 0.2 * go), V(0.25, 1 - 0.4 * go, 0.15 + 0.65 * go));
    head.position.y = NECK.y + uBreath.value;
    head.rotation.set(0.02 - 0.09 * k + 0.010 * Math.sin(t * 0.8) - model.rotation.x * 0.75, -0.05 * k + 0.02 * Math.sin(t * 0.47), 0.030 + 0.012 * Math.sin(t * 0.6) - model.rotation.z);
    bodyGem.rotation.y = uTwist.value;
    gem.position.y = 0.006 * Math.sin(t * 1.8); gem.rotation.y = t * 0.6;
    glow.scale.setScalar(0.42 + 0.03 * Math.sin(t * 2.3) + 0.35 * k); glow.material.opacity = 0.75 + 0.25 * k;
  }

  let bones = null;
  /** 手順0: 骨と関節を橙の線で描く（見るときに初めて作る） */
  const skeleton = () => {
    if (bones) return bones;
    const p = [], seg = (a, b) => p.push(...a.toArray(), ...b.toArray());
    const ring = (c, r, ry = r, mode = 'xyz') => { for (let i = 0; i < 28; i++) { const q = (k) => [Math.cos(k / 28 * TAU), Math.sin(k / 28 * TAU)], [a, b] = q(i), [d, e] = q(i + 1);
      if (mode.includes('x')) seg(V(c.x, c.y + a * ry, c.z + b * r), V(c.x, c.y + d * ry, c.z + e * r));
      if (mode.includes('y')) seg(V(c.x + a * r, c.y, c.z + b * r), V(c.x + d * r, c.y, c.z + e * r));
      if (mode.includes('z')) seg(V(c.x + a * r, c.y + b * ry, c.z), V(c.x + d * r, c.y + e * ry, c.z)); } };
    ring(HEAD, 0.098, 0.125); ring(V(0, 1.12, 0), 0.10, 0.115); ring(V(0, 0.84, 0), 0.105, 0.075);
    const chain = (...a) => a.forEach((q, i) => { ring(q, 0.014); if (i) seg(a[i - 1], q); });
    chain(V(0, 1.33, 0), V(0, 1.235, 0), V(0, 0.975, 0), V(0, 0.84, 0));
    for (const { s, upper, fore } of arms) {
      const e = fore.position.clone(), w = V(0, -FORE, 0).applyQuaternion(fore.quaternion).add(e);
      chain(V(0, 1.235, 0), upper.position.clone(), e, w); chain(V(0, 0.84, 0), V(s * 0.06, 0.80, 0), V(s * 0.06, 0.43, 0), V(s * 0.062, 0.07, 0), V(s * 0.08, 0.01, 0.09));
    }
    seg(V(0, 0, 0).applyMatrix4(staff.matrix), V(0, 1.84, 0).applyMatrix4(staff.matrix));
    for (let y = 0; y <= 1.6; y += 0.25) seg(V(0.46, y, 0), V(y % 0.5 ? 0.50 : 0.54, y, 0));       // 頭1つぶん(25cm)ごとの目盛り
    seg(V(0.46, 0, 0), V(0.46, 1.6, 0));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    bones = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#E8963C' })); group.add(bones);
    return bones;
  };

  function setStep(i) {
    i = Math.min(6, Math.max(0, i)); demo = i === 6; i = Math.min(5, i); uStep.value = i;   // 6 = 完成の姿で足ぶみ
    if (i === 0) skeleton();
    if (bones) bones.visible = i === 0;
    model.visible = i > 0;
    const last = Math.min(3, Math.max(1, i));
    for (const { mesh, line, cut } of meshes) { mesh.geometry.setDrawRange(0, cut[last]); mesh.visible = cut[last] > 0; line.visible = i === 5; }
    faceLine.visible = gemLine.visible = i === 5;
    gem.visible = staffGem.visible = bodyGem.visible = i >= 4; glow.visible = i === 5;
  }

  /** t = 時刻（秒）、dt = 前のコマからの秒数（なければ t の差から求める） */
  function update(t, dt) {
    if (!(dt > 0)) dt = Math.max(0, t - clock);
    dt = Math.min(dt, 0.25); clock = t;
    moveBody(dt);
    pose(t);
    if (t > blinkAt + 0.20) { blinkAt = t + 2 + R() * 3.5; }
    const b = t - blinkAt, frame = b < 0 ? 0 : b < 0.05 ? 1 : b < 0.13 ? 2 : b < 0.19 ? 1 : 0;   // 半分 → 閉じる → 半分 → 開く
    if (frame !== blinkFrame) { blinkFrame = frame; faceMat.map = faces[frame]; }
  }

  setStep(5); moveBody(0); pose(0);
  return {
    group, steps: CHARACTER_STEPS, setStep, update, staffTip: tip, feet, body,
    cast() { castAt = clock; },
    /** 地面を進む速さ（m/s）。0 = 立つ、1.7 = 歩く、3.8 = 走る。毎コマ update の前に呼ぶ */
    walk(speed = 0) { wish = Math.max(0, speed) || 0; },
  };
}
