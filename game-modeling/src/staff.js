// staff.js ── 形を作る道具（面・管・花）と、それで組み立てた杖。
// キャラの服も髪も、ここの sheet() と tube() だけでできている。
import * as THREE from 'three';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const TAU = Math.PI * 2;
const colors = {};
export const C = (code) => (colors[code] ??= new THREE.Color(code));
export const mixC = (a, b, t) => C(a).clone().lerp(C(b), t);

/** 色の組: [日なたの色, 日かげの色]。かげを「黒」ではなく「別の色」にするのがアニメ塗りのこつ */
export const PAL = {
  skin: ['#ffe9da', '#efb7a4'], white: ['#fbf7f2', '#b7a9cf'], green: ['#2f9473', '#1c5f5a'],
  mint: ['#8fd9b4', '#4fa287'], gold: ['#eebf52', '#a8692c'], hair: ['#bcaadb', '#7f6cab'],
  hairIn: ['#9582bd', '#6a5896'], lily: ['#fffaf0', '#dcd7e8'], teal: ['#5fe0bd', '#238a7a'],
};
const val = (v, ...args) => (typeof v === 'function' ? v(...args) : v);

/** 1枚の面。fn(u,v) が返す点を縦横に並べて三角形でつなぐ。u,v は 0〜1。
 *  o.wrap: u の両端をつないで筒にする / o.outside(p): 外の向き（面の表裏をそろえる）
 *  o.pal, o.col, o.shade: 色 / o.sway: 揺れる幅(m) / o.lift: 呼吸で上下する割合
 *  o.ink: 輪郭線の太さの倍率 / o.kind: 0 ふつう, 1 髪, 2 金 / o.part: 1 体, 2 服, 3 髪 */
export function sheet(fn, nu, nv, o = {}) {
  const cols = o.wrap ? nu : nu + 1, pos = [], idx = [], pts = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i < cols; i++) {
    const p = fn(i / nu, j / nv); pts.push(p); pos.push(p.x, p.y, p.z);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * cols + i, b = j * cols + (i + 1) % cols;
    idx.push(a, b, a + cols, b, b + cols, a + cols);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  if (o.outside) {   // 面が内側を向いていたら裏返す
    let sum = 0; const n = g.attributes.normal;
    pts.forEach((p, k) => { const d = o.outside(p, (k % cols) / nu, Math.floor(k / cols) / nv); sum += d.x * n.getX(k) + d.y * n.getY(k) + d.z * n.getZ(k); });
    if (sum < 0) { for (let k = 0; k < idx.length; k += 3) { const t = idx[k]; idx[k] = idx[k + 1]; idx[k + 1] = t; } g.setIndex(idx); g.computeVertexNormals(); }
  }
  // 色・揺れ・種類を頂点ごとに持たせる。こうすると材質1つで全部描ける
  const n = pts.length, col = new Float32Array(n * 3), sh = new Float32Array(n * 3), mv = new Float32Array(n * 3), kd = new Float32Array(n * 4);
  const [lit, dark] = PAL[o.pal ?? 'white'];
  pts.forEach((p, k) => {
    const u = (k % cols) / nu, v = Math.floor(k / cols) / nv;
    val(o.col ?? C(lit), u, v, p).toArray(col, k * 3); val(o.shade ?? C(dark), u, v, p).toArray(sh, k * 3);
    mv.set([val(o.sway ?? 0, u, v, p), val(o.lift ?? 0, u, v, p), val(o.ink ?? 1, u, v, p)], k * 3);
    kd.set([o.kind ?? (o.pal === 'gold' ? 2 : 0), val(o.ka ?? 0, u, v, p), val(o.kb ?? 0, u, v, p), o.part ?? 2], k * 4);
  });
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aShade', new THREE.BufferAttribute(sh, 3));
  g.setAttribute('aMove', new THREE.BufferAttribute(mv, 3)); g.setAttribute('aKind', new THREE.BufferAttribute(kd, 4));
  return g;
}

/** 曲線にそった管。w(t) = 横幅の半分、th(t) = 厚みの半分（w より小さくすると平たい房やリボンになる）。
 *  o.out: 平たい面が向く方向（ベクトルか関数） / o.side: 横幅の方向を固定 / o.cup: 両端を持ち上げる量 */
export function tube(pts, w, o = {}) {
  const curve = new THREE.CatmullRomCurve3(pts, o.closed, 'centripetal'), seg = o.seg ?? 16, sides = o.sides ?? 7;
  const rings = [];
  for (let j = 0; j <= seg; j++) {
    const t = o.ease ? o.ease(j / seg) : j / seg, p = curve.getPoint(t), T = curve.getTangent(t);
    const out = val(o.out ?? V(0.01, 0, 1), p, t);
    const W = o.side ? val(o.side, t).clone() : T.clone().cross(out).normalize();
    const N = W.clone().cross(T).normalize();
    const end = o.closed || o.open ? 1 : (j === 0 || j === seg ? 0.02 : 1);   // 両端はとじる
    const hw = val(w, t) * end, th = (o.th ? val(o.th, t) : val(w, t)) * end;
    rings.push({ p, W, N, hw, th, cup: (o.cup ? val(o.cup, t) : 0) * end, t });
  }
  const mid = (v) => rings[Math.round(v * seg)];
  return sheet((u, v) => {
    const r = mid(v), c = Math.cos(u * TAU), s = Math.sin(u * TAU);
    return r.p.clone().addScaledVector(r.W, c * r.hw).addScaledVector(r.N, s * r.th + r.cup * c * c);
  }, sides, seg, { ...o, wrap: true, outside: (p, u, v) => p.clone().sub(mid(v).p).addScaledVector(mid(v).N, -mid(v).cup * Math.cos(u * TAU) ** 2) });
}

/** だ円の玉 */
export const ball = (p, rx, ry, rz, o = {}, n = 14) => sheet((u, v) => {
  const a = u * TAU, b = v * Math.PI;
  return V(p.x + Math.sin(b) * Math.cos(a) * rx, p.y + Math.cos(b) * ry, p.z + Math.sin(b) * Math.sin(a) * rz);
}, n, Math.round(n * 0.7), { ...o, wrap: true, outside: (q) => q.clone().sub(p) });

/** 花。path は1枚の花びらを横から見た線 [[中心からの距離, 高さ], …]。これを n 枚、輪に並べる */
export function flower({ n = 6, path, wide = 0.03, cup = 0.006, seg = 12, turn = 0, base = '#fffaf0', tip = '#fffaf0', core = '#d8e8a8', stamen = 0.03, part = 2, sway = 0, ink = 1 }) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = turn + i / n * TAU, dx = Math.cos(a), dz = Math.sin(a), low = i % 2 ? 1 : 0.94;
    const pts = path.map(([r, y]) => V(dx * r * low, y + (i % 2) * 0.002, dz * r * low));
    out.push(tube(pts, (t) => wide * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * Math.pow(t, 0.85))), 0.75) + 0.0005, {
      side: V(-dz, 0, dx), th: 0.0016, cup: (t) => cup * (1 - t * 0.6), seg, sides: 8, part, sway, ink, pal: 'lily',
      col: (u, t) => { const c = C(core).clone().lerp(C(base), Math.min(1, t * 2.6)).lerp(C(tip), Math.max(0, t * 1.6 - 0.6));
        return c.lerp(C('#c9d6b4'), Math.max(0, 0.35 - Math.abs(Math.cos(u * TAU)) * 1.4) * (1 - t)); },
      shade: (u, t) => C(core).clone().multiplyScalar(0.62).lerp(C('#dcd7e8'), Math.min(1, t * 2.2)) }));   // 中央のすじ
  }
  for (let i = 0; i < 5 && stamen; i++) {
    const a = turn + 0.5 + i / 5 * TAU, b = path[0], r = stamen * 0.42;
    const tipP = V(Math.cos(a) * r, b[1] + stamen, Math.sin(a) * r);
    out.push(tube([V(0, b[1], 0), V(Math.cos(a) * r * 0.4, b[1] + stamen * 0.6, Math.sin(a) * r * 0.4), tipP], stamen * 0.03, { seg: 4, sides: 4, pal: 'mint', part, sway, ink: 0 }));
    out.push(ball(tipP, stamen * 0.09, stamen * 0.06, stamen * 0.09, { pal: 'gold', part, sway, ink: 0 }, 6));
  }
  return out;
}
/** 花などを、別の場所・向きへ動かす（axis = 花の中心が向く方向） */
export function place(list, at, axis = V(0, 1, 0), scale = 1) {
  const m = new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), axis.clone().normalize()), V(scale, scale, scale));
  return list.map((g) => g.applyMatrix4(m));
}

/** とがった宝石（上下にとんがりを持つ n 角柱）。面をくっきりさせるため頂点を共有しない */
export function crystal(r, up, down, n = 6) {
  const g = new THREE.BufferGeometry(), pos = [], P = (i, k) => [Math.cos((i + k * 0) / n * TAU) * r, 0, Math.sin(i / n * TAU) * r];
  for (let i = 0; i < n; i++) pos.push(...P(i + 1, 0), ...P(i, 0), 0, up, 0, ...P(i, 0), ...P(i + 1, 0), 0, -down, 0);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
}

export const GRIP = 1.0;   // 手が握る高さ（杖の下端から）
/** 杖の形のリスト。原点は下端、上が +Y */
export function staffParts() {
  const gold = { pal: 'gold', part: 2 }, L = [];
  const ringsAt = (rows) => sheet((u, v) => { const k = v * (rows.length - 1), i = Math.min(rows.length - 2, Math.floor(k)), f = k - i;
    const r = rows[i][1] + (rows[i + 1][1] - rows[i][1]) * f, y = rows[i][0] + (rows[i + 1][0] - rows[i][0]) * f;
    return V(Math.cos(u * TAU) * r, y, Math.sin(u * TAU) * r); }, 10, rows.length - 1, { ...gold, wrap: true, outside: (p) => V(p.x, 0, p.z) });
  L.push(ringsAt([[0, 0.002], [0.004, 0.013], [0.03, 0.015], [0.036, 0.011], [0.6, 0.011], [1.24, 0.0105],
    [1.245, 0.017], [1.257, 0.017], [1.262, 0.012], [1.285, 0.013], [1.29, 0.019], [1.303, 0.019], [1.308, 0.011], [1.325, 0.006]]));
  // ひし形の飾り: 4つの角をつないだ金の枠
  const d = (s) => [V(0, 1.315, 0), V(s * 0.034, 1.368, 0), V(0, 1.422, 0)];
  for (const s of [-1, 1]) { const [a, b, c] = d(s); for (const [p, q] of [[a, b], [b, c]]) L.push(tube([p, p.clone().lerp(q, 0.5), q], 0.0062, { ...gold, seg: 3, sides: 6 })); }
  // 花を受ける、くるりと巻いた2本の枝
  for (const s of [-1, 1]) for (const z of [0]) {
    const P = [[0, 1.418], [0.018, 1.440], [0.046, 1.478], [0.056, 1.520], [0.046, 1.560], [0.030, 1.572], [0.022, 1.560], [0.028, 1.549], [0.036, 1.552]];
    L.push(tube(P.map(([x, y]) => V(s * x, y, z)), (t) => 0.0066 - 0.003 * t, { ...gold, seg: 26, sides: 6 }));
  }
  L.push(ball(V(0, 1.425, 0), 0.012, 0.009, 0.012, gold, 8));
  // 大きな白ゆり: 下はすぼまって緑、上で外へ反って先が下を向く
  L.push(...place(flower({ n: 6, turn: 0.35, wide: 0.046, cup: 0.013, seg: 18, core: '#5fa050', stamen: 0,
    path: [[0.004, 0], [0.018, 0.045], [0.036, 0.090], [0.072, 0.136], [0.120, 0.164], [0.162, 0.156], [0.188, 0.122]] }), V(0, 1.435, 0)));
  return L;
}
