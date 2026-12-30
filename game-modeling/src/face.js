// face.js ── 顔。頭の形（輪切りの表）と、目・眉・口を canvas に描いた絵。
// 絵は正面からスライドのように頭へ映す。だから絵の1点は「頭の (x, y)」にそのまま対応する。
import * as THREE from 'three';
import { smoothstep } from './wave.js';

/** 表 [[y, 値, 値…], …] の間を、なめらかな曲線でつないで読む（体・頭・スカートの太さに使う） */
export function readTable(table, y) {
  const n = table.length;
  if (y <= table[0][0]) return table[0].slice(1);
  if (y >= table[n - 1][0]) return table[n - 1].slice(1);
  let i = 0; while (table[i + 1][0] < y) i++;
  const a = table[Math.max(0, i - 1)], b = table[i], c = table[i + 1], d = table[Math.min(n - 1, i + 2)];
  const h = c[0] - b[0], t = (y - b[0]) / h, t2 = t * t, t3 = t2 * t;
  return b.slice(1).map((_, k) => {
    const m0 = (c[k + 1] - a[k + 1]) / (c[0] - a[0]) * h, m1 = (d[k + 1] - b[k + 1]) / (d[0] - b[0]) * h;
    return (2 * t3 - 3 * t2 + 1) * b[k + 1] + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * c[k + 1] + (t3 - t2) * m1;
  });
}

/** 頭の輪切り: [高さ, 横幅の半分, 前の端 z, 後ろの端 z]。原点は頭の中心、あご先 = -0.115 */
const HEAD = [
  [-0.115, 0.008, 0.074, 0.058], [-0.110, 0.022, 0.082, 0.044], [-0.099, 0.039, 0.087, 0.020],
  [-0.080, 0.057, 0.090, -0.012], [-0.056, 0.075, 0.091, -0.048], [-0.030, 0.087, 0.090, -0.082],
  [0.000, 0.092, 0.090, -0.100], [0.030, 0.094, 0.094, -0.110], [0.060, 0.092, 0.090, -0.110],
  [0.090, 0.078, 0.072, -0.094], [0.110, 0.055, 0.046, -0.068], [0.121, 0.028, 0.018, -0.040], [0.125, 0.002, -0.009, -0.013],
];
/** 頭の表面の1点。a = 向き（0 = 正面、+で左手側）、y = 高さ */
export function headPoint(a, y, grow = 0) {
  const [w, zf, zb] = readTable(HEAD, y), c = Math.cos(a), s = Math.sin(a);
  const zc = zf * 0.35 + zb * 0.65 + (zf - zb) * 0.12;
  // 前側は cos を 0.8 乗して少し平らに。平らなほうが目の絵がゆがまない
  const x = (w + grow) * Math.sign(s) * Math.pow(Math.abs(s), 0.92);
  let z = c > 0 ? zc + (zf + grow - zc) * Math.pow(c, 0.8) : zc + (zc - zb + grow) * c;
  if (c > 0) z += 0.0105 * Math.exp(-((x / 0.0085) ** 2)) * smoothstep(-0.072, -0.060, y) * smoothstep(-0.012, -0.056, y);  // 小さな鼻
  return new THREE.Vector3(x, y, z);
}

/** 頭全体の形。法線（面の向き）は丸い玉に近づけて、鼻やほおに細かい影が出ないようにする。 */
export function headGeometry() {
  const nu = 72, nv = 60, pos = [], uv = [], nor = [], idx = [];
  for (let j = 0; j <= nv; j++) {
    const y = 0.005 - 0.120 * Math.cos(j / nv * Math.PI);
    for (let i = 0; i <= nu; i++) {
      const p = j ? headPoint((i / nu * 2 - 1) * Math.PI, y) : new THREE.Vector3(0, y - 0.0005, 0.068);   // あご先は1点に閉じる
      pos.push(p.x, p.y, p.z);
      uv.push((p.x + 0.1) / 0.2, (p.y + 0.14) / 0.2);
      const n = new THREE.Vector3(p.x / 0.0088, (p.y + 0.02) / 0.022, (p.z + 0.01) / 0.0098).normalize();
      nor.push(n.x, n.y, n.z);
      if (i < nu && j < nv) { const k = j * (nu + 1) + i, m = k + nu + 1; idx.push(k, k + 1, m, k + 1, m + 1, m); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const PX = 1024, K = PX / 0.2;                                  // 1m あたりの画素数
const X = (x) => (x + 0.1) * K, Y = (y) => PX - (y + 0.14) * K;   // 頭の座標 → 絵の座標
export const EYE = { x: 0.0408, y: -0.029, size: 1.33 };

/** 白目の形（外側が +x）。lid = 0 で全開、1 で閉じる */
const lidTop = (lid) => -74 + 112 * lid;
function eyeShape(c, lid, fresh = true) {
  const top = lidTop(lid);
  if (fresh) c.beginPath();
  c.moveTo(-82, 20);
  c.bezierCurveTo(-72, top * 0.66, -34, top * 1.08, 8, top);
  c.bezierCurveTo(52, top * 0.95, 84, -40 + 66 * lid, 90, -4 + 34 * lid);
  c.bezierCurveTo(86, 44, 52, 74, 4, 76);
  c.bezierCurveTo(-40, 76, -70, 54, -82, 20);
  c.closePath();
}
/** 上まつげ。内側は細く、外側は太く、目じりを少しはねる */
function upperLash(c, lid) {
  const top = lidTop(lid);
  c.beginPath();
  c.moveTo(-92, 26);
  c.bezierCurveTo(-80, top * 0.66 - 12, -36, top * 1.08 - 20, 8, top - 22);
  c.bezierCurveTo(52, top * 0.95 - 24, 82, -60 + 66 * lid, 122, -62 + 74 * lid);   // 目じりのはね
  c.bezierCurveTo(112, -44 + 62 * lid, 108, -20 + 46 * lid, 98, 14 + 30 * lid);
  c.bezierCurveTo(88, -16 + 48 * lid, 56, top * 0.88 + 12, 8, top + 9);
  c.bezierCurveTo(-34, top * 1.06 + 5, -68, top * 0.55 + 6, -92, 26);
  c.closePath(); c.fill();
}

/** 顔の絵を描く。lid = まぶたの閉じ具合 0〜1 */
function drawFace(lid) {
  const cv = document.createElement('canvas'); cv.width = cv.height = PX;
  const c = cv.getContext('2d');
  c.fillStyle = '#ffe9da'; c.fillRect(0, 0, PX, PX);

  // ほおの赤み
  for (const s of [-1, 1]) {
    const x = X(s * 0.058), y = Y(-0.060), g = c.createRadialGradient(0, 0, 0, 0, 0, 92);
    g.addColorStop(0, 'rgba(255,130,125,.30)'); g.addColorStop(0.5, 'rgba(255,140,135,.15)'); g.addColorStop(1, 'rgba(255,150,140,0)');
    c.save(); c.translate(x, y); c.scale(1, 0.58); c.fillStyle = g; c.fillRect(-100, -100, 200, 200); c.restore();
  }
  // 前髪が落とす影。ぎざぎざの形にすると髪の房の影に見える
  c.fillStyle = '#f3c3b2'; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, Y(-0.06));
  const zig = [[-0.088, -0.062], [-0.080, -0.022], [-0.066, 0.002], [-0.052, -0.010], [-0.041, 0.006], [-0.028, -0.008], [-0.014, 0.004], [-0.003, -0.016],
    [0.008, 0.006], [0.022, -0.007], [0.036, 0.007], [0.050, -0.008], [0.066, 0.002], [0.080, -0.022], [0.088, -0.062]];
  for (const [x, y] of zig) c.lineTo(X(x), Y(y));
  c.lineTo(PX, Y(-0.06)); c.lineTo(PX, 0); c.fill();

  for (const s of [-1, 1]) {
    c.save(); c.translate(X(s * EYE.x), Y(EYE.y)); c.scale(s * EYE.size, EYE.size);   // 左右は同じ絵を鏡に映すだけ → 必ず対称になる
    if (lid < 0.95) {
      c.save(); eyeShape(c, lid); c.clip();
      c.fillStyle = '#fffdfc'; c.fillRect(-130, -130, 260, 260);
      // 虹彩: 上は深い緑、下へ行くほど明るい
      const iy = 3, g = c.createLinearGradient(0, iy - 82, 0, iy + 80);
      g.addColorStop(0, '#0a3c39'); g.addColorStop(0.34, '#126b55'); g.addColorStop(0.62, '#2fbd88'); g.addColorStop(1, '#ccffcf');
      c.fillStyle = '#0c3b38'; c.beginPath(); c.ellipse(-2, iy, 67, 82, 0, 0, 7); c.fill();
      c.fillStyle = g; c.beginPath(); c.ellipse(-2, iy, 60, 76, 0, 0, 7); c.fill();
      // 虹彩の放射もよう
      c.strokeStyle = 'rgba(210,255,220,.35)'; c.lineWidth = 3;
      for (let i = 0; i < 15; i++) { const a = 0.35 + i / 14 * 2.44; c.beginPath(); c.moveTo(-2 + Math.cos(a) * 28, iy + Math.sin(a) * 38); c.lineTo(-2 + Math.cos(a) * 47, iy + Math.sin(a) * 63); c.stroke(); }
      c.fillStyle = '#062a2b'; c.beginPath(); c.ellipse(-2, iy - 6, 26, 36, 0, 0, 7); c.fill();
      // まぶたの影
      c.save(); c.translate(0, 17); c.globalCompositeOperation = 'multiply'; c.fillStyle = 'rgba(150,140,190,.75)';
      c.beginPath(); c.rect(-140, -220, 280, 440); eyeShape(c, lid, false); c.fill('evenodd'); c.restore();
      c.restore();
    }
    c.fillStyle = '#35233f'; upperLash(c, lid);
    c.strokeStyle = '#6b4a5e'; c.lineCap = 'round';
    if (lid < 0.9) { c.lineWidth = 5; c.beginPath(); c.moveTo(86, 32); c.quadraticCurveTo(68, 72, 22, 81); c.stroke(); }          // 下まつげ
    c.strokeStyle = '#c98f86'; c.lineWidth = 4.5; c.beginPath(); c.moveTo(-66, -66 + 40 * lid); c.quadraticCurveTo(4, -124 + 66 * lid, 88, -78 + 40 * lid); c.stroke();  // 二重
    // 眉
    c.fillStyle = '#806a9c'; c.beginPath(); c.moveTo(-78, -134); c.quadraticCurveTo(14, -160, 104, -112); c.quadraticCurveTo(14, -147, -78, -124); c.fill();
    c.restore();
    if (lid < 0.6) {   // 光の点は鏡に映さず、両目とも同じ側に置く
      c.save(); c.translate(X(s * EYE.x), Y(EYE.y)); c.scale(s * EYE.size, EYE.size); eyeShape(c, lid); c.clip(); c.scale(s, 1);
      c.fillStyle = '#ffffff';
      c.beginPath(); c.ellipse(-25, -32 + lid * 40, 20, 25, 0.3, 0, 7); c.fill();
      c.beginPath(); c.ellipse(22, 36, 9, 11, 0, 0, 7); c.fill();
      c.restore();
    }
  }
  // 鼻先の小さな影と、ほほえんだ口
  c.lineCap = 'round';
  c.fillStyle = '#eeb29d'; c.beginPath(); c.ellipse(X(0.0015), Y(-0.0640), 8, 4, 0, 0, 7); c.fill();
  c.strokeStyle = '#a4504f'; c.lineWidth = 6; c.beginPath(); c.moveTo(X(-0.0125), Y(-0.0788)); c.quadraticCurveTo(X(0), Y(-0.0872), X(0.0125), Y(-0.0788)); c.stroke();
  c.strokeStyle = '#f0b3a2'; c.lineWidth = 6; c.beginPath(); c.moveTo(X(-0.005), Y(-0.0905)); c.quadraticCurveTo(X(0), Y(-0.0918), X(0.005), Y(-0.0905)); c.stroke();

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
/** まばたき用の3枚: 開いた目・半分・閉じた目 */
export const faceTextures = () => [0, 0.5, 1].map(drawFace);
