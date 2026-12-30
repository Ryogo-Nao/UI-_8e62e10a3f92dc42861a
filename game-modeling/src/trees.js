// trees.js ── 木と低木。
// 作り方: 幹の輪を積む → 枝をのばす → だ円のかたまりを置く → 表面に「葉の束の絵を貼った板」をちりばめる。
// 板は平らだが、光の計算には「かたまりの丸み」の向きを使う。だから全体が ふっくら した立体に見える。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded, lerp, clamp, smoothstep } from './wave.js';
import { toon, SUN } from './air.js';

const CLAY = '#CDB99A', NEW = '#E8963C';   // 作り途中の色: 粘土色 / いま足した部分の橙

// ───────── 木の種類ごとの「かたまり」の表 [x, y, z, 横の半径, たての半径] ─────────
const OAK = [
  [0.1, 5.7, 0.0, 2.0, 1.55],
  [2.35, 4.85, 0.35, 1.55, 1.08],
  [1.0, 4.70, 2.15, 1.50, 1.00],
  [-1.45, 4.95, 1.85, 1.45, 1.10],
  [-2.50, 4.75, -0.35, 1.55, 1.02],
  [-0.95, 5.00, -2.20, 1.45, 1.10],
  [1.45, 4.80, -1.90, 1.50, 1.05],
  [1.20, 6.55, 0.95, 1.35, 1.10],
  [-1.25, 6.60, 0.55, 1.40, 1.15],
  [0.15, 6.50, -1.30, 1.35, 1.05],
  [0.05, 7.35, 0.05, 1.30, 0.95],
];
/** 段ごとに輪の形へ並べる。rows = [高さ, 中心からの距離, 個数, 横半径, たて半径] */
const tiers = (rows) => rows.flatMap(([y, d, n, rh, rv], k) => Array.from({ length: n }, (_, i) => {
  const a = (i + k * 0.5) / n * Math.PI * 2 + 0.6;
  return [Math.cos(a) * d, y + (i % 2 ? 0.14 : -0.1), Math.sin(a) * d, rh, rv];
}));

// 種類ごとの設定。height = 表の数字のままの高さ、fork = 枝分かれの高さ、colors = [影, 中間, 日なた]
const KINDS = {
  oak: { height: 8.3, trunk: 0.40, fork: 2.0, limbs: 6, blobs: OAK, colors: ['#36984A', '#4FA23A', '#78C042'] },
  gold: { height: 6.7, trunk: 0.21, fork: 1.55, limbs: 4, colors: ['#D98A3A', '#DE9A2E', '#F4BC48'],
    blobs: tiers([[2.60, 0.78, 5, 1.00, 0.88], [3.45, 0.82, 5, 0.98, 0.92], [4.45, 0.60, 4, 0.88, 0.88], [5.35, 0.28, 3, 0.70, 0.76], [6.02, 0, 1, 0.52, 0.68]]) },
  tall: { height: 8.2, trunk: 0.27, fork: 2.0, limbs: 5, colors: ['#4B8040', '#7FA03C', '#B9C44A'],
    blobs: tiers([[3.20, 0.85, 5, 1.12, 1.02], [4.40, 1.02, 5, 1.18, 1.12], [5.60, 0.78, 4, 1.08, 1.05], [6.55, 0.42, 3, 0.86, 0.90], [7.35, 0, 1, 0.74, 0.85]]) },
  young: { height: 4.6, trunk: 0.13, fork: 1.15, limbs: 4, colors: ['#3F8F45', '#6BB03E', '#A6D450'],
    blobs: tiers([[2.55, 0.72, 5, 0.95, 0.80], [3.30, 0.62, 4, 0.98, 0.82], [3.85, 0, 1, 0.90, 0.75]]) },
};

// ───────── 葉の束の絵（canvas に描いて全部の木で使い回す） ─────────
let leafTex;
function leafTexture() {
  if (leafTex) return leafTex;
  const n = 512, rnd = seeded(7);
  const layer = () => { const c = document.createElement('canvas'); c.width = c.height = n; return c.getContext('2d', { willReadFrequently: true }); };
  const cut = layer(), ink = layer();       // cut = 切り抜きの形、ink = 葉1枚ごとの明るさ
  ink.fillStyle = '#d0d0d0'; ink.fillRect(0, 0, n, n);
  const leaf = (g, len, fill, vein) => {          // 先のとがった葉を1枚。2本の曲線をつなぐ
    g.beginPath(); g.moveTo(0, 0);
    g.quadraticCurveTo(len * 0.36, -len * 0.42, len, 0);
    g.quadraticCurveTo(len * 0.36, len * 0.42, 0, 0);
    g.fillStyle = fill; g.fill();
    if (vein) { g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.9, 0); g.strokeStyle = vein; g.lineWidth = len * 0.05; g.stroke(); }
  };
  const count = 84;
  for (let i = 0; i < count; i++) {
    // 外側から内側の順に描くと、内側の葉が上に重なって束らしくなる
    const r = Math.sqrt(1 - i / count) * n * 0.36, a = i * 2.39996;
    const x = n / 2 + Math.cos(a) * r, y = n / 2 + Math.sin(a) * r;
    const turn = a + (rnd() - 0.5) * 1.9, len = n * lerp(0.15, 0.20, rnd());
    const v = Math.round(255 * lerp(0.45, 1.0, rnd()));
    const dim = Math.round(v * 0.72);                         // 葉のまん中のすじ
    for (const [g, fill, vein] of [[cut, '#fff'], [ink, `rgb(${v},${v},${v})`, `rgb(${dim},${dim},${dim})`]]) {
      g.save(); g.translate(x, y); g.rotate(turn); g.translate(-len * 0.3, 0); leaf(g, len, fill, vein); g.restore();
    }
  }
  // 明るさと切り抜きを1枚にまとめる（こうすると葉のふちに黒い線が出ない）
  const px = new Uint8Array(ink.getImageData(0, 0, n, n).data.buffer), alpha = cut.getImageData(0, 0, n, n).data;
  for (let i = 3; i < px.length; i += 4) px[i] = alpha[i];
  leafTex = new THREE.DataTexture(px, n, n);
  leafTex.magFilter = THREE.LinearFilter; leafTex.minFilter = THREE.LinearMipmapLinearFilter;
  leafTex.generateMipmaps = true; leafTex.anisotropy = 4; leafTex.needsUpdate = true;
  return leafTex;
}

// ───────── 材質（同じ色の木どうしは同じ材質を使い回す） ─────────
const MODE = { done: 0, flat: 1, clay: 2, ghost: 3 };
const cache = new Map();
const once = (key, make) => cache.get(key) ?? cache.set(key, make()).get(key);

// 葉と、中の芯で共通の塗り。light(0〜1)に合わせて 影→中間→日なた の3色をつなぐ
const FOLIAGE_PAINT = /* glsl */ `
  float leaf = paint.r;
  if (uMode < 0.5) {
    light = clamp(light * vInfo.x + (vInfo.y - 0.5) * 0.19, 0.0, 1.0);   // 束ごとに少しだけ明るさを変える
    paint = mix(uDeep, uMid, smoothstep(0.0, 0.5, light));
    float sunny = smoothstep(0.4, 1.0, light);
    paint = mix(paint, uHigh, sunny);
    paint *= mix(0.80, 1.0, vInfo.y) * mix(0.42, 1.18, leaf);
  } else if (uMode < 1.5) { paint = uMid * mix(0.55, 1.15, leaf) * mix(0.8, 1.1, vInfo.y); light = 1.0; }
  else if (uMode < 2.5) { paint = uClay * mix(0.7, 1.05, leaf); light = mix(0.35, 1.0, light * vInfo.x); }
  else { float edge = 1.0 - abs(normal.z); paint = vec3(0.013 + 0.010 * leaf + 0.05 * edge * edge * edge); light = 1.0; }`;
const foliageUniforms = (colors, mode) => ({
  uDeep: { value: new THREE.Color(colors[0]) }, uMid: { value: new THREE.Color(colors[1]) },
  uHigh: { value: new THREE.Color(colors[2]) }, uClay: { value: new THREE.Color(CLAY) }, uMode: { value: MODE[mode] },
});
const FOLIAGE_PARS = 'uniform vec3 uDeep, uMid, uHigh, uClay; uniform float uMode; varying vec2 vInfo;';

const leafMaterial = (colors, mode) => once(`leaf${colors}${mode}`, () => toon({ peek: true,
  map: leafTexture(), alphaTest: 0.45, side: THREE.DoubleSide, noFlip: true, soft: [-0.30, 0.95],
  uniforms: foliageUniforms(colors, mode),
  vertPars: 'attribute vec4 aBlob; attribute vec4 aInfo; attribute vec3 aCrown; varying vec2 vInfo; uniform float uMode;',
  vertMove: /* glsl */ `
    // 真横を向いた板は細長い線に見えてしまうので、小さくちぢめる
    vec3 eye = normalize((modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz - cameraPosition);
    transformed *= smoothstep(0.08, 0.38, abs(dot(normalize(mat3(modelMatrix) * instanceMatrix[2].xyz), eye)));
    vec3 at = (instanceMatrix * vec4(transformed, 1.0)).xyz;
    // 光の向きの計算には、板の向きではなく「かたまりの中心から外へ」の向きを使う
    vec3 e = (at - aBlob.xyz) / (vec3(aBlob.w, aInfo.x, aBlob.w) * vec3(aBlob.w, aInfo.x, aBlob.w));
    vNormal = normalize(normalMatrix * (normalize(e) * 0.72 + aCrown * 0.42));
    vInfo = aInfo.yz;
    // 風。世界での動きを、板の座標に直してから足す
    vec3 push = windAt((modelMatrix * vec4(at, 1.0)).xyz, aInfo.w);
    // 薄い下絵は、画面での見た目を変えずに奥へ遠ざける → 枝やかたまりを かくさない
    if (uMode > 2.5) push = ((modelMatrix * vec4(at, 1.0)).xyz - cameraPosition) * 0.5;
    push = push * mat3(modelMatrix) / dot(modelMatrix[0].xyz, modelMatrix[0].xyz);
    transformed += push * mat3(instanceMatrix) / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz);`,
  fragPars: FOLIAGE_PARS,
  paint: FOLIAGE_PAINT,
}));
const coreMaterial = (colors, mode) => once(`core${colors}${mode}`, () => toon({ peek: true,
  soft: [-0.30, 0.95], uniforms: foliageUniforms(colors, mode),
  vertPars: 'attribute vec2 aShade; varying vec2 vInfo;', vertMove: 'vInfo = aShade;',
  fragPars: FOLIAGE_PARS, paint: `paint = vec3(0.22);${FOLIAGE_PAINT}`,
}));
const barkMaterial = (clay) => once(`bark${clay}`, () => toon({ peek: true,
  soft: [-0.05, 0.55], uniforms: { uDark: { value: new THREE.Color('#6E5A48') }, uPale: { value: new THREE.Color('#9E866B') },
    uClay: { value: new THREE.Color(CLAY) }, uIsClay: { value: clay ? 1 : 0 } },
  vertPars: 'attribute vec3 aBark; varying vec3 vBark;', vertMove: 'vBark = aBark;',
  fragPars: 'uniform vec3 uDark, uPale, uClay; uniform float uIsClay; varying vec3 vBark;',
  paint: /* glsl */ `
    // たてに長く引きのばしたノイズ = 木の皮のすじ
    float streak = noise2(vec2(vBark.x + 0.35 * noise2(vBark.xy * vec2(0.5, 2.0)), vBark.y * 0.9));
    float bark = smoothstep(0.35, 0.75, streak);
    paint = mix(uDark, uPale, bark);
    paint *= 1.0 - 0.62 * smoothstep(0.42, 0.20, noise2(vBark.xy * vec2(1.3, 0.7) + 30.0));
    paint *= 1.0 - 0.6 * vBark.z;                            // 葉のすぐ下は暗く
    paint = mix(paint * mix(vec3(1.7, 0.80, 0.42), vec3(0.95, 0.75, 0.60), light), uClay, uIsClay);`,
}));

// ───────── 幹と枝 ─────────
/** 通り道 path(t) にそって輪を並べ、輪どうしをつないだ管を作る。dimAt = [暗くなり始める高さ, 一番暗い高さ] */
function tube(path, radii, sides, dimAt, flare = 0) {
  const rings = radii.length - 1, pos = [], bark = [], idx = [];
  const p = new THREE.Vector3(), q = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(0, 0, -1), other = new THREE.Vector3();
  const grain = Math.max(5, Math.round(radii[0] * 45));     // 太い所ほど皮のすじを増やす
  let run = 0;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings; path(t, p); path(Math.min(1, t + 0.01), dir); path(Math.max(0, t - 0.01), q); dir.sub(q).normalize();
    side.addScaledVector(dir, -side.dot(dir)).normalize(); other.crossVectors(dir, side);
    if (i) run += radii[i - 1] * 1.5;
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      // 根もとは5方向に張り出させる（根の広がり）
      const root = flare * Math.exp(-p.y / (radii[0] * 0.75)) * (0.45 + 0.55 * Math.cos(a * 5 + 0.7));
      const r = radii[i] * (1 + root + (flare ? 0.05 * Math.sin(a * 7 + p.y * 1.3) : 0));
      const c = Math.cos(a) * r, s = Math.sin(a) * r;
      pos.push(p.x + side.x * c + other.x * s, p.y + side.y * c + other.y * s, p.z + side.z * c + other.z * s);
      bark.push((j / sides) * grain, flare ? p.y * 1.4 : run * 1.4, smoothstep(dimAt[0], dimAt[1], p.y));
      if (i && j) { const b = i * (sides + 1) + j, d = b - sides - 1; idx.push(d - 1, d, b - 1, d, b, b - 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aBark', new THREE.Float32BufferAttribute(bark, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** 幹1本と、かたまりへ向かう枝。戻り値の radius / trunkPath は手順0の輪でも使う。 */
function buildWood(K, blobs, s, rnd, fine) {
  const top = blobs.reduce((a, b) => (b[1] > a[1] ? b : a)), R = K.trunk * s, fork = K.fork * s, parts = [];
  const base = Math.min(...blobs.map((b) => b[1] - b[4])), dimAt = [fork * 0.9, base + 0.35 * s];   // base = 葉の下の端
  const lean = (rnd() - 0.5) * 0.25 * s;
  const trunkPath = (t, out) => out.set(top[0] * t + Math.sin(t * 5) * lean * 0.5, top[1] * t, top[2] * t + Math.sin(t * 4) * lean * 0.3);
  const radius = [], n = fine ? 18 : 9, forkT = fork / top[1];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // 根もとが一番太く、枝分かれのあとは急に細くなる
    const thick = R * lerp(1, 0.78, t / forkT);
    radius.push(thick * (1 - smoothstep(forkT * 1.2, 1, t) * 0.93));
  }
  parts.push(tube(trunkPath, radius, fine ? 20 : 9, dimAt, 0.55));
  // 下のほうの外側にあるかたまりから順に、太い枝を1本ずつ向ける
  const outer = blobs.filter((b) => b !== top && Math.hypot(b[0], b[2]) > 0.3 * s).sort((a, b) => a[1] - b[1]);
  outer.forEach((b, i) => {
    const main = i < K.limbs, start = new THREE.Vector3(), t0 = main ? forkT * lerp(0.66, 1.15, (i * 0.618) % 1) : forkT * 1.75;
    if (!main && !fine) return;
    trunkPath(t0, start);
    const end = new THREE.Vector3(b[0], b[1] + b[4] * 0.25, b[2]), up = start.clone().lerp(end, 0.09), mid = start.clone().lerp(end, 0.52);
    up.y = lerp(start.y, end.y, 0.26); mid.y = lerp(start.y, end.y, 0.56);                       // はじめは幹にそって上へ、だんだん外へ
    const curve = new THREE.CubicBezierCurve3(start, up, mid, end);
    const r0 = R * (main ? 0.56 : 0.26);
    const thin = (from, to, k) => Array.from({ length: k + 1 }, (_, j) => lerp(from, to, Math.pow(j / k, 0.75)));
    const girth = thin(r0, R * 0.05, fine ? 9 : 4);
    girth[0] *= 0.5; girth[1] *= 0.92;                        // 付け根を細くして幹の中に隠し、切り口が見えないようにする
    parts.push(tube((t, o) => curve.getPoint(t, o), girth, fine ? 9 : 5, dimAt));
    if (!main || !fine) return;
    for (const sign of [-1, 1]) {                             // 枝の先を2本に分ける
      const from = curve.getPoint(lerp(0.45, 0.6, rnd())), a = Math.atan2(b[2], b[0]) + sign * lerp(0.2, 0.4, rnd());
      const d = Math.hypot(b[0], b[2]) * lerp(0.8, 1.05, rnd());
      const to = new THREE.Vector3(Math.cos(a) * d, b[1] + b[4] * lerp(0.2, 0.6, rnd()), Math.sin(a) * d);
      const bend = from.clone().lerp(to, 0.5); bend.y -= 0.12 * s;
      const twig = new THREE.QuadraticBezierCurve3(from, bend, to);
      parts.push(tube((t, o) => twig.getPoint(t, o), thin(R * 0.2, R * 0.03, 5), 6, dimAt));
    }
  });
  return { geometry: mergeGeometries(parts), radius, trunkPath, fork, top };
}

// ───────── 葉 ─────────
/** 点 p が、ほかのかたまりの陰に入る度合い。sun = 太陽がさえぎられる量、fold = 谷間の暗さ（どちらも 0〜1） */
function shadeAt(p, blobs, self) {
  let sun = 0, fold = 0;
  blobs.forEach((b, k) => {
    if (k === self) return;
    // だ円を「半径1の球」に縮めた世界で考えると計算がかんたん
    const o = [(p.x - b[0]) / b[3], (p.y - b[1]) / b[4], (p.z - b[2]) / b[3]], d = [SUN.x / b[3], SUN.y / b[4], SUN.z / b[3]];
    const dd = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, along = -(o[0] * d[0] + o[1] * d[1] + o[2] * d[2]), oo = Math.hypot(...o);
    if (along > 0) sun = Math.max(sun, smoothstep(1.0, 0.55, Math.sqrt(Math.max(0, oo * oo - along * along / dd))));
    fold = Math.max(fold, smoothstep(1.28, 0.95, oo));
  });
  return { sun, fold };
}

let quad;
/** かたまりの表面に葉の板をちりばめる。戻り値 = { leaves, core }（core は向こう側が透けないための暗い芯） */
function buildFoliage(blobs, count, rnd, colors, { ground = -Infinity, sway = 0.10 } = {}) {
  quad ??= new THREE.PlaneGeometry(1, 1);
  // 木全体の中心。ここから外への向きも少し混ぜると、木全体で1つの大きな丸みが出る
  const box = new THREE.Box3();
  blobs.forEach((b) => { box.expandByPoint(new THREE.Vector3(b[0] - b[3], b[1] - b[4], b[2] - b[3])); box.expandByPoint(new THREE.Vector3(b[0] + b[3], b[1] + b[4], b[2] + b[3])); });
  const mid = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  mid.y -= half.y * 0.2;
  const crownDir = (p) => new THREE.Vector3((p.x - mid.x) / half.x ** 2, (p.y - mid.y) / half.y ** 2, (p.z - mid.z) / half.z ** 2).normalize();

  // 表面の点を、ほぼ等間隔に選ぶ（2.399ラジアンずつ回しながら上から下へ）。ほかのかたまりに埋まった点は捨てる
  const area = blobs.map((b) => b[3] * (b[3] + b[4])), total = area.reduce((a, b) => a + b, 0);
  const scatter = (all) => blobs.flatMap((b, k) => {
    const n = Math.round(all * area[k] / total), list = [], a0 = k * 1.7;
    for (let i = 0; i < n; i++) {
      const y = clamp(1 - 2 * (i + rnd()) / n, -1, 1), a = a0 + i * 2.39996 + (rnd() - 0.5) * 0.25, c = Math.sqrt(1 - y * y);
      const out = new THREE.Vector3(Math.cos(a) * c, y, Math.sin(a) * c);
      const p = new THREE.Vector3(b[0] + out.x * b[3], b[1] + out.y * b[4], b[2] + out.z * b[3]);
      const buried = blobs.some((o, j) => j !== k && Math.hypot((p.x - o[0]) / o[3], (p.y - o[1]) / o[4], (p.z - o[2]) / o[3]) < 0.88);
      if (!buried && p.y >= ground) list.push({ p, out, k });
    }
    return list;
  });
  const kept = scatter(1000).length / 1000;          // 何割が残るかを先に試してから、本番の数を決める
  const spots = scatter(count / kept);
  // 見えている広さ ÷ 枚数 から板の大きさを決める → 枚数を減らしても すかすか にならない
  const seen = 2 * Math.PI * total * kept, size = 1.98 * Math.sqrt(seen / count);

  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index; for (const k of ['position', 'normal', 'uv']) geo.setAttribute(k, quad.attributes[k]);
  const aBlob = new Float32Array(spots.length * 4), aInfo = new Float32Array(spots.length * 4), aCrown = new Float32Array(spots.length * 3);
  const leaves = new THREE.InstancedMesh(geo, leafMaterial(colors, 'done'), spots.length);
  const m = new THREE.Matrix4(), turn = new THREE.Quaternion(), spin = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1), scale = new THREE.Vector3(), face = new THREE.Vector3();
  spots.forEach(({ p, out, k }, i) => {
    const b = blobs[k], { sun, fold } = shadeAt(p, blobs, k), w = size * lerp(0.8, 1.2, rnd());
    // 板は だいたい外向き＋でたらめに傾ける。輪郭で葉先が飛び出し、葉のぎざぎざになる
    face.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.65).add(out).normalize();
    turn.setFromUnitVectors(Z, face).multiply(spin.setFromAxisAngle(Z, rnd() * Math.PI * 2));
    p.addScaledVector(out, -w * 0.18);
    scale.setScalar(w);
    leaves.setMatrixAt(i, m.compose(p, turn, scale));
    aBlob.set([b[0], b[1], b[2], b[3]], i * 4);
    aInfo.set([b[4], (1 - sun * 0.72) * (1 - fold * 0.42), rnd(), sway], i * 4);
    const c = crownDir(p); aCrown.set([c.x, c.y, c.z], i * 3);
  });
  geo.setAttribute('aBlob', new THREE.InstancedBufferAttribute(aBlob, 4));
  geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(aInfo, 4));
  geo.setAttribute('aCrown', new THREE.InstancedBufferAttribute(aCrown, 3));
  leaves.castShadow = true; leaves.name = 'leaves';

  const shrink = 1 - clamp(size * 0.30, 0.16, 0.26), wide = count > 700 ? 16 : 10;
  const core = new THREE.Mesh(mergeGeometries(blobs.map((b, k) => {
    const g = new THREE.SphereGeometry(1, wide, wide * 0.65 | 0), P = g.attributes.position, N = g.attributes.normal, shade = [];
    g.deleteAttribute('uv');
    const v = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) {
      const out = new THREE.Vector3().fromBufferAttribute(P, i);
      v.set(b[0] + out.x * b[3] * shrink, Math.max(ground, b[1] + out.y * b[4] * shrink), b[2] + out.z * b[3] * shrink);
      P.setXYZ(i, v.x, v.y, v.z);
      const c = crownDir(v), { sun, fold } = shadeAt(v, blobs, k);
      out.y *= b[3] / b[4]; out.normalize().multiplyScalar(0.72).addScaledVector(c, 0.42).normalize();
      N.setXYZ(i, out.x, out.y, out.z);
      shade.push((1 - sun * 0.72) * (1 - fold * 0.42), 0.5);
    }
    g.setAttribute('aShade', new THREE.Float32BufferAttribute(shade, 2));
    return g;
  })), coreMaterial(colors, 'done'));
  core.castShadow = true; core.name = 'core';
  return { leaves, core };
}

// ───────── 手順の説明 ─────────
const TREE_STEPS = [
  { title: '幹の輪を積む', file: 'trees.js', code: 'const thick = R * lerp(1, 0.78, t / forkT);',
    note: '幹は、丸い輪を下から上へ積んで作ります。根もとの半径は0.40m。上の輪ほど少しずつ細くすると、木の幹らしい形になります。' },
  { title: '輪をつないで枝をのばす', file: 'trees.js', code: 'new THREE.CubicBezierCurve3(start, up, mid, end)',
    note: '輪と輪のあいだに面を張ると、幹の管ができます。枝も同じ作り方で、4つの点から曲線を作り、それにそって細い輪を並べていきます。' },
  { title: 'だ円のかたまりを1つ置く', file: 'trees.js', code: '[0.1, 5.7, 0.0, 2.0, 1.55],',
    note: '数字は左から、横・高さ・奥行きの位置、横の半径、たての半径です。この5つの数だけで、葉のかたまり1つの場所と大きさが決まります。' },
  { title: 'かたまりを11個に増やす', file: 'trees.js', code: '[2.35, 4.85, 0.35, 1.55, 1.08],',
    note: '同じ書き方の行を11個並べます。大きさと位置を少しずつ変えて重ねると、もこもこした木の形になります。橙の線は、だ円の輪郭です。' },
  { title: '葉の板を1500枚はる', file: 'trees.js', code: 'leaves.setMatrixAt(i, m.compose(p, turn, scale));',
    note: '葉の束を描いた四角い板を、かたまりの表面に1枚ずつ置きます。向きをばらばらに傾けるので、輪郭に葉先らしいぎざぎざが出ます。' },
  { title: '緑と木の皮の色をぬる', file: 'trees.js', code: 'paint = mix(uDark, uPale, bark);',
    note: '葉を緑に、幹を2色の茶色のすじ模様にします。まだ光を計算していないので、葉はどこも同じ明るさで、のっぺりと平らに見えます。' },
  { title: '光と影をつける', file: 'trees.js', code: 'paint = mix(paint, uHigh, sunny);',
    note: '太陽を向いた所は明るい黄緑、反対側は青みのある深い緑に。板の向きではなく丸みの向きで計算するので、ふっくらと立体的に見えます。' },
];

// ───────── 外から使う関数 ─────────
/** 木を1本作る。
 *  kind: 'oak' 大きな木 / 'gold' 黄色い木 / 'tall' 背の高い木 / 'young' 若い木
 *  seed: 形を変える番号（oak の 1 は表のまま） height: 高さ(m) leaves: 葉の板の枚数。遠い木は 300 ほどでよい
 *  turn: かたまりの並びを回す角度。影は太陽の向きで計算ずみなので、group.rotation よりこちらを使う
 *  colors: [影, 中間, 日なた] の色を変えたいとき */
export function createTree({ kind = 'oak', seed = 1, height, leaves = 1500, turn = 0, colors } = {}) {
  const K = KINDS[kind], rnd = seeded(seed * 977 + kind.length), s = (height ?? K.height) / K.height, exact = kind === 'oak' && seed === 1;
  const hue = colors ?? K.colors, cos = Math.cos(turn), sin = Math.sin(turn);
  const wob = (k) => (exact ? 1 : 1 + (rnd() - 0.5) * k);
  const blobs = K.blobs.map(([x, y, z, rh, rv]) => {
    x *= wob(0.4); z *= wob(0.4); const r = wob(0.22);
    return [(x * cos + z * sin) * s, y * wob(0.05) * s, (z * cos - x * sin) * s, rh * r * s, rv * r * s];
  });
  const wood = buildWood(K, blobs, s, rnd, leaves > 700);
  const trunk = new THREE.Mesh(wood.geometry, barkMaterial(false));
  trunk.castShadow = trunk.receiveShadow = true; trunk.name = 'trunk';
  const { leaves: cards, core } = buildFoliage(blobs, leaves, rnd, hue);
  const group = new THREE.Group(); group.name = `tree-${kind}`; group.add(trunk, core, cards);

  // 途中の姿だけで使う部品。setStep が呼ばれたときに初めて作る
  let extra;
  const makeExtra = () => {
    const orange = new THREE.MeshBasicMaterial({ color: NEW }), at = new THREE.Vector3();
    const rings = new THREE.Group(), n = 13;
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * (wood.fork * 1.1 / wood.top[1]), y = t * wood.top[1];
      const r = lerp(wood.radius[0], wood.radius[0] * 0.78, i / (n - 1)) * (1.04 + 0.4 * Math.exp(-y / (wood.radius[0] * 0.75)));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.014 * s, 6, 40).rotateX(Math.PI / 2), orange);
      wood.trunkPath(t, at); ring.position.copy(at); ring.position.y += 0.02; rings.add(ring);
    }
    const ellipsoid = (b, mat) => {
      const e = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), mat);
      e.position.set(b[0], b[1], b[2]); e.scale.set(b[3], b[4], b[3]); e.castShadow = e.receiveShadow = true; return e;
    };
    // 赤道とたての輪。だ円の形をわかりやすくする線
    const lines = (b, mat, thick) => {
      const g = new THREE.Group(); g.position.set(b[0], b[1], b[2]); g.scale.set(b[3], b[4], b[3]);
      for (const [rx, ry] of [[Math.PI / 2, 0], [0, 0], [0, Math.PI / 2]]) {
        const l = new THREE.Mesh(new THREE.TorusGeometry(1.003, thick, 6, 72), mat); l.rotation.set(rx, ry, 0); g.add(l);
      }
      return g;
    };
    const one = new THREE.Group(), all = new THREE.Group();
    const glass = new THREE.MeshBasicMaterial({ color: NEW, transparent: true, opacity: 0.22, depthWrite: false });
    const shell = ellipsoid(blobs[0], glass); shell.castShadow = shell.receiveShadow = false;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.16 * s, 20, 14), orange); dot.position.set(blobs[0][0], blobs[0][1], blobs[0][2]);
    one.add(shell, lines(blobs[0], orange, 0.009), dot);
    const clay = toon({ color: CLAY, soft: [-0.2, 0.8] });
    blobs.forEach((b) => all.add(ellipsoid(b, clay), lines(b, orange, 0.005)));
    group.add(rings, one, all);
    return { rings, one, all };
  };
  const setStep = (i) => {
    const done = i >= TREE_STEPS.length - 1;
    if (!done) extra ??= makeExtra();
    if (extra) { extra.rings.visible = i === 0; extra.one.visible = i === 2; extra.all.visible = i === 3; }
    const mode = done ? 'done' : i === 5 ? 'flat' : i === 4 ? 'clay' : 'ghost';
    trunk.visible = i >= 1; trunk.material = barkMaterial(i < 5);
    core.visible = i >= 4; core.castShadow = cards.castShadow = i >= 4;
    cards.material = leafMaterial(hue, mode); core.material = coreMaterial(hue, mode === 'ghost' ? 'clay' : mode);
  };
  return { group, steps: TREE_STEPS, setStep, update() {} };
}

const BUSH = [[0, 0.42, 0, 0.72, 0.52], [0.72, 0.30, 0.12, 0.55, 0.42], [-0.70, 0.32, 0.10, 0.58, 0.44], [0.22, 0.28, 0.55, 0.52, 0.38], [-0.30, 0.30, -0.50, 0.55, 0.42], [-0.28, 0.26, 0.58, 0.46, 0.34]];
/** 低木。size = だいたいの半径(m)、tint = 葉の中間の色、leaves = 葉の板の枚数 */
export function createBush({ seed = 1, size = 1, tint = '#4F8F3C', leaves = 220 } = {}) {
  const rnd = seeded(seed * 613 + 5), a = rnd() * 6.28, cos = Math.cos(a), sin = Math.sin(a), s = size * 0.82;
  const blobs = BUSH.map(([x, y, z, rh, rv]) => {
    const k = lerp(0.82, 1.2, rnd()) * s; x *= lerp(0.8, 1.25, rnd());
    return [(x * cos + z * sin) * s, y * k, (z * cos - x * sin) * s, rh * k, rv * k];
  });
  // 1色から影の色（青みへ）と日なたの色（黄みへ）を作る
  const shift = (h, l) => { const c = new THREE.Color(tint); c.offsetHSL(h, 0.02, l); return `#${c.getHexString()}`; };
  const { leaves: cards, core } = buildFoliage(blobs, leaves, rnd, [shift(0.06, -0.06), tint, shift(-0.03, 0.12)], { ground: 0.02, sway: 0.04 });
  const group = new THREE.Group(); group.name = 'bush'; group.add(core, cards);
  return { group, steps: [], setStep() {}, update() {} };
}
