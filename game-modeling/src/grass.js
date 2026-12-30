// grass.js ── 草と花。葉1本 → 5本で1株 → 株をマス目に並べて草原、の順に組み立てる。
// 同じ形を何千個も描くので InstancedMesh（1つの形を「判子」のように押す仕組み）を使い、軽くしている。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded, smoothstep } from './wave.js';
import { hex, toon } from './air.js';
import { stageSoilAt } from './land.js';

const ORANGE = '#E8963C';
const UP = new THREE.Vector3(0, 1, 0);

// ───────── 1. 草の形 ─────────

/** 1株の中の葉の「設計値」。形づくり（GPU）と、説明用の点や線（CPU）の両方がこの表を使う。
 *  長さの単位は「株の高さ = 1」。実際の大きさは、並べるときの拡大率で決まる。 */
function tuftPlan({ blades = 5, wide = 0.30, seed = 3 } = {}) {
  const rand = seeded(seed), plan = [];
  for (let b = 0; b < blades; b++) {
    // 2.399ラジアン（約137度）ずつ回すと、ひまわりの種と同じで葉どうしが重なりにくい
    const a = b * 2.399 + 0.4;
    const r = wide * Math.sqrt((b + 0.35) / blades);
    plan.push({
      x: Math.cos(a) * r, z: Math.sin(a) * r,       // 根もとの位置
      lean: a + (rand() - 0.5) * 1.1,               // 倒れる向き（だいたい外側）
      high: b === 0 ? 1 : 0.58 + rand() * 0.36,     // 葉の長さ。まん中の1本がいちばん高い
      bend: b === 0 ? 0.42 : 0.26 + rand() * 0.34,                 // 曲がりの強さ
      twist: (rand() < 0.5 ? -1 : 1) * (0.6 + rand() * 0.5), // 葉のねじれ。真横から見ても細くなりすぎない
    });
  }
  return plan;
}

/** 葉の帯。t = 根もと0〜先1、s = 左-1・右+1。曲げる・細くするのは GPU にまかせる。 */
function tuftGeometry(plan, rows = 3) {
  const position = [], normal = [], aRoot = [], aBend = [], index = [];
  for (const p of plan) {
    const first = position.length / 3;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      for (const s of i === rows ? [0] : [-1, 1]) {  // 先っぽだけは点が1つ
        position.push(s, t, 0);
        // 向きはほぼ真上。地面と同じ明るさになるので、草と地面がなじむ
        normal.push(Math.cos(p.lean) * 0.18 * t, 1, Math.sin(p.lean) * 0.18 * t);
        aRoot.push(p.x, p.z, p.lean, p.high);
        aBend.push(p.bend, p.twist);
      }
      const k = first + i * 2;
      if (i < rows - 1) index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      else if (i < rows) index.push(k, k + 1, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('aRoot', new THREE.Float32BufferAttribute(aRoot, 4));
  g.setAttribute('aBend', new THREE.Float32BufferAttribute(aBend, 2));
  g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 1.3);
  return g;
}

const WIDTH = 0.050;                                             // 葉の幅の半分（株の高さ = 1 のとき）
const widthAt = (t) => WIDTH * Math.pow(1 - t, 0.8) * (0.72 + 1.1 * t);
/** 下の GLSL と同じ計算の JS 版。説明用の点を葉の上にぴったり置くために使う。 */
function bladePoint(p, s, t, bent = 1, fat = 1) {
  const push = p.bend * bent * t * t * p.high, w = s * widthAt(t) * fat;
  return new THREE.Vector3(
    p.x + Math.cos(p.lean) * push - Math.sin(p.lean + p.twist) * w,
    t * p.high - p.bend * p.bend * bent * 0.4 * t * t * t * p.high,
    p.z + Math.sin(p.lean) * push + Math.cos(p.lean + p.twist) * w);
}

/** 草の材質。sway = 風の効き、fat = 葉の太さの倍率、tint = 説明用の色の強さ（0 なら本来の緑） */
function grassMaterial({ sway = 1, tint = 0, bent = 1, rib = 0.35, fat = 1 } = {}) {
  return toon({
    side: THREE.DoubleSide, noFlip: true, soft: [0.0, 0.5],
    uniforms: { uSway: { value: sway }, uTint: { value: tint }, uBent: { value: bent }, uRib: { value: rib }, uFat: { value: fat } },
    vertPars: /* glsl */ `attribute vec4 aRoot; attribute vec2 aBend; uniform float uSway, uBent, uFat;
      varying vec3 vGreen; varying vec2 vLeaf; varying float vLuck;`,
    vertMove: /* glsl */ `
      float s = position.x, t = position.y, lean = aRoot.z, high = aRoot.w;
      vec2 push = vec2(cos(lean), sin(lean)) * aBend.x * uBent;
      float w = uFat * ${WIDTH.toFixed(3)} * pow(1.0 - t, 0.8) * (0.72 + 1.1 * t);
      transformed = vec3(aRoot.x, t * high, aRoot.y);
      transformed += vec3(push.x, 0.0, push.y) * t * t * high;    // 先ほど大きく曲がる
      transformed.y -= aBend.x * aBend.x * uBent * 0.4 * t * t * t * high;
      transformed.xz += vec2(-sin(lean + aBend.y), cos(lean + aBend.y)) * s * w;
      // 風。世界の向きで吹くので、株の回転と拡大を打ち消してから足す
      mat3 turn = mat3(instanceMatrix); float big2 = dot(turn[1], turn[1]);
      vec3 root = (modelMatrix * instanceMatrix * vec4(aRoot.x, 0.0, aRoot.y, 1.0)).xyz;
      vec3 move = windAt(root, t * t * high * 0.62) * uSway;
      // キャラのまわりの草は、外へたおれてよける
      vec2 away_ = root.xz - uHero.xz;
      float near_ = smoothstep(0.62, 0.12, length(away_)) * step(abs(root.y - uHero.y), 0.8);
      move += vec3(normalize(away_ + 1e-4) * 0.55, -0.45).xzy * near_ * t * high;
      transformed += move * turn / sqrt(big2);
      // 地面(land.js)とまったく同じ模様で根もとの緑を決める → 草が地面に溶けこむ
      vec2 q = root.xz;
      float tone = mix(noise2(q * vec2(0.7, 2.2)), noise2(q * vec2(2.2, 0.7) + 9.0), smoothstep(0.35, 0.65, noise2(q * 0.45 + 3.0)));
      vGreen = mix(${hex('#6CAD42')}, ${hex('#AAD152')}, smoothstep(0.28, 0.72, tone));
      vLeaf = vec2(s, t); vLuck = hash1(floor(root.xz * 97.0));`,
    fragPars: 'uniform float uTint, uRib; varying vec3 vGreen; varying vec2 vLeaf; varying float vLuck;',
    paint: /* glsl */ `
      float t = vLeaf.y, away = length(vViewPosition);
      vec3 tip = mix(vGreen * 1.3, mix(${hex('#B4DA5C')}, ${hex('#D8EE84')}, vLuck), 0.62);
      // 遠い草は先の色を弱めて、ちらつきを防ぐ
      float glow = smoothstep(0.15, 1.0, t) * mix(0.85, 0.40, smoothstep(9.0, 32.0, away));
      paint = mix(vGreen * (0.86 + 0.14 * smoothstep(0.0, 0.4, t)), tip, glow);
      paint = mix(paint, ${hex(ORANGE)} * (0.72 + 0.5 * t), uTint);
      // 葉のまん中の筋と、左右のわずかな明るさの差
      paint *= 1.0 + uRib * (0.35 * smoothstep(0.22, 0.0, abs(vLeaf.x)) * (1.0 - t) - 0.22 * smoothstep(-0.1, 0.1, vLeaf.x));`,
  });
}

// ───────── 2. 並べる ─────────

/** 見本台で草を生やすか。0 = 生やさない、それ以外 = 草の高さの倍率（土のきわほど短い） */
const stageGrass = (x, z) => {
  const soil = stageSoilAt(x, z);
  return Math.hypot(x, z) < 6.93 && soil < 0.9 ? 1 - 0.6 * soil : 0;
};

/** 四角い範囲をマス目に分け、1マスに1つずつ、少しずらした位置を返す関数を作る。
 *  完全なでたらめより「かたまり」や「すき間」ができにくい。ok(x,z) は生やすかどうか。
 *  数を返すと高さの倍率にもなる。jitter = マスの中でずらす量（1 = マスいっぱい）。 */
export function gridArea({ x = 0, z = 0, size = 14, side = 100, jitter = 1, ok = stageGrass } = {}) {
  const cell = size / side, total = side * side;
  let step = Math.floor(total * 0.618) | 1, n = 0;               // とびとびに回り、途中で止めても全体に散らばる
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  while (gcd(step, total) > 1) step += 2;
  return (rand) => {
    const k = (n++ * step) % total;
    const shift = () => 0.5 + (rand() - 0.5) * jitter;
    const px = x - size / 2 + ((k % side) + shift()) * cell;
    const pz = z - size / 2 + (Math.floor(k / side) + shift()) * cell;
    const tall = Number(ok(px, pz));
    return tall ? { x: px, z: pz, tall } : null;
  };
}

/** 花畑用。[x, z, 半径] の円の中だけに散らす（中心ほど多い）。 */
export function patchArea(patches, ok = () => true) {
  return (rand) => {
    const [cx, cz, r] = patches[Math.floor(rand() * patches.length)];
    const a = rand() * Math.PI * 2, d = r * Math.pow(rand(), 0.75);
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    return ok(x, z) ? { x, z } : null;
  };
}

/** 位置を count 個集めて判子を押す。area が {x, z, tall} を返すと、その株だけ高さを tall 倍にできる。 */
function plant(geometry, material, { count, area, ground, rand, scale, tilt = 0 }) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const pos = new THREE.Vector3(), big = new THREE.Vector3();
  let made = 0;
  for (let tries = 0; made < count && tries < count * 30; tries++) {
    const spot = area(rand);
    if (!spot) continue;
    pos.set(spot.x, ground(spot.x, spot.z), spot.z);
    q.setFromEuler(e.set((rand() - 0.5) * tilt, rand() * Math.PI * 2, (rand() - 0.5) * tilt));
    mesh.setMatrixAt(made++, m.compose(pos, q, big.setScalar(scale(rand) * (spot.tall ?? 1))));
  }
  mesh.count = made;
  if (made) mesh.computeBoundingSphere();
  mesh.receiveShadow = true;
  return mesh;
}

/** 草原。count を減らすと軽くなる（スマホなら 5000 前後）。作ったあとでも setCount で減らせる。
 *  rows = 葉1本の段数。3 なら1株25枚、4 なら35枚の三角形。 */
export function createGrass({ count = 11000, height = 0.42, rows = 3, area = gridArea({ side: 180 }), ground = () => 0, seed = 7 } = {}) {
  const mesh = plant(tuftGeometry(tuftPlan(), rows), grassMaterial(), {
    count, area, ground, rand: seeded(seed),
    scale: (rand) => height * (0.62 + 0.6 * Math.pow(rand(), 1.4)),
  });
  mesh.name = 'grass';
  const made = mesh.count;
  return { group: mesh, full: made, setCount(n) { mesh.count = Math.min(made, n); }, update() {} };
}

// ───────── 3. 花 ─────────

/** 形に「色」と「風で揺れる強さ(aSway)」「光る強さ(aGlow)」を焼きこむ。upward は法線を上へ寄せる量。 */
function dye(geo, color, { sway = null, glow = 0, upward = 0.6 } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count;
  g.deleteAttribute('uv');
  const c = new THREE.Color(color);
  c.b *= 1.14;                                                   // 日なたの色が黄色いぶん青を足し、白い花を白く見せる
  const rgb = new Float32Array(n * 3), sw = new Float32Array(n), gl = new Float32Array(n).fill(glow);
  const p = g.attributes.position, nor = g.attributes.normal, v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    c.toArray(rgb, i * 3);
    sw[i] = sway ?? p.getY(i) * p.getY(i);
    v.fromBufferAttribute(nor, i).lerp(UP, upward).normalize(); nor.setXYZ(i, v.x, v.y, v.z);
  }
  g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  g.setAttribute('aSway', new THREE.BufferAttribute(sw, 1));
  g.setAttribute('aGlow', new THREE.BufferAttribute(gl, 1));
  return g;
}

/** 三角形の頂点の並びから形を作る */
function tris(list) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3));
  g.computeVertexNormals();
  return g;
}
/** 根もと(x0,z0)から (x,y,z) までの細い三角の茎 */
const stem = (x0, z0, x, y, z, w, color) => dye(tris([
  [x0 - w, 0, z0], [x0 + w, 0, z0], [x, y, z], [x0, 0, z0 - w], [x0, 0, z0 + w], [x, y, z]]), color, { upward: 0.95 });

/** 花びらを円く並べる。cup = 花びらの先の持ち上がり */
function petals(n, r, wide, cup) {
  const list = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, at = (d, side, y) => [Math.cos(a) * d - Math.sin(a) * side, y, Math.sin(a) * d + Math.cos(a) * side];
    const o = at(0, 0, 0), l = at(r * 0.62, wide, cup), rr = at(r * 0.62, -wide, cup), el = at(r, wide * 0.6, cup), er = at(r, -wide * 0.6, cup);
    list.push(o, l, rr, l, el, rr, el, er, rr);
  }
  return tris(list);
}

function flowerGeometry(kind) {
  const parts = [], rand = seeded(kind.length * 31);
  const put = (geo, x, y, z, tx = 0, tz = 0) => geo.rotateX(tx).rotateZ(tz).translate(x, y, z);
  if (kind === 'daisy' || kind === 'blue') {
    const blue = kind === 'blue';
    // 1株に3輪。高さと傾きを変えて、判で押した感じをなくす
    for (let i = 0; i < 3; i++) {
      const a = i * 2.399 + 0.8, r = blue ? 0.22 : 0.27, y = [1, 0.82, 0.68][i];
      const x = Math.cos(a) * r, z = Math.sin(a) * r, tx = 0.35 + (rand() - 0.5) * 0.5, tz = (rand() - 0.5) * 0.6 + 0.15;
      parts.push(stem(x * 0.3, z * 0.3, x, y, z, 0.014, '#6FA83E'));
      parts.push(dye(put(blue ? petals(5, 0.105, 0.044, 0.03) : petals(9, 0.13, 0.029, 0.02), x, y, z, tx, tz),
        blue ? ['#8DBBFF', '#A6CCFF', '#79ABFA'][i] : ['#FFFFFF', '#FBF8EE', '#FFFDF6'][i], { sway: y * y, upward: 0.85 }));
      parts.push(dye(put(new THREE.ConeGeometry(blue ? 0.026 : 0.040, 0.034, 6, 1, true).translate(0, 0.036, 0), x, y, z, tx, tz),
        blue ? '#FFF3B8' : '#F6C22F', { sway: y * y, upward: 0.7 }));
    }
  } else if (kind === 'orange') {
    // とがった葉が放射状に開く。根もとは緑、先は明るい橙
    for (let i = 0; i < 9; i++) {
      const a = i * 2.399, high = 1 - i * 0.075, out = 0.12 + i * 0.045, w = 0.055;
      const at = (d, side, y) => [Math.cos(a) * d - Math.sin(a) * side, y, Math.sin(a) * d + Math.cos(a) * side];
      const o = at(0.02, 0, 0), l = at(out * 0.5, w, high * 0.5), r = at(out * 0.5, -w, high * 0.5), e = at(out * 1.5, 0, high);
      parts.push(dye(tris([o, l, r]), '#5C8A36', { upward: 0.8 }), dye(tris([l, e, r]), i % 3 ? '#F0752E' : '#F79A3C', { upward: 0.8 }));
    }
  } else {
    // きのこ3本。かさは半球をつぶした形で、ふちが光る
    for (const [x, z, y, r] of [[0, 0, 0.8, 0.36], [0.34, 0.16, 0.5, 0.25], [-0.24, 0.26, 0.38, 0.19]]) {
      parts.push(dye(new THREE.CylinderGeometry(r * 0.17, r * 0.26, y, 6, 1, true).translate(x, y / 2, z), '#DDEBF2', { sway: 0, glow: 0.35, upward: 0.3 }));
      const dome = new THREE.SphereGeometry(r, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.72, 1).translate(x, y - r * 0.1, z);
      parts.push(dye(dome, '#4FA3EE', { sway: 0, glow: 0.55, upward: 0.25 }));
      const under = new THREE.ConeGeometry(r, r * 0.22, 10, 1, true).rotateX(Math.PI).translate(x, y - r * 0.21, z);
      parts.push(dye(under, '#BDEBFF', { sway: 0, glow: 1, upward: 0 }));
    }
  }
  return mergeGeometries(parts);
}

const FLOWER_HEIGHT = { daisy: 0.50, blue: 0.40, orange: 0.52, mushroom: 0.52 };

/** 花。1種類につき描画命令は1回。 */
export function createFlowers({ count = 120, area = gridArea({ side: 40 }), ground = () => 0, seed = 11, kind = 'daisy', height = FLOWER_HEIGHT[kind] } = {}) {
  const material = toon({
    vertexColors: true, side: THREE.DoubleSide, noFlip: true, soft: [0.0, 0.5],
    vertPars: 'attribute float aSway, aGlow; varying float vGlow;',
    vertMove: /* glsl */ `
      mat3 turn = mat3(instanceMatrix); vGlow = aGlow;
      vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      transformed += windAt(root, aSway * 0.40) * turn / length(turn[1]);`,
    fragPars: 'varying float vGlow;',
    lightMod: 'light = max(light, vGlow); paint *= 1.0 + vGlow * 0.25;',
  });
  const mesh = plant(flowerGeometry(kind), material, {
    count, area, ground, rand: seeded(seed), tilt: 0.25, scale: (rand) => height * (0.75 + 0.5 * rand()),
  });
  mesh.name = `flowers-${kind}`;
  mesh.castShadow = kind === 'mushroom';
  return { group: mesh, update() {} };
}

// ───────── 4. 作り方を見せる ─────────

export const GRASS_STEPS = [
  { title: '葉1本の点を打つ', file: 'grass.js', code: 'position.push(s, t, 0);',
    note: '葉の左右に点を打ちます。s は左右（-1 と 1）、t は高さ（根もと0、先1）です。先だけ点を1つにすると、とがった形になります。' },
  { title: '面を張って曲げる', file: 'grass.js', code: 'vec3(push.x, 0.0, push.y) * t * t * high',
    note: '点を三角形でつなぎ、横へずらして曲げます。t を2回掛けるので根もとはほぼ動かず、先ほど大きく曲がって自然なカーブになります。' },
  { title: '5本で1株にする', file: 'grass.js', code: 'const a = b * 2.399 + 0.4;',
    note: '葉を2.399ラジアン（約137度）ずつ回して置きます。ひまわりの種と同じ並び方で、少ない本数でも重なりにくくなります。' },
  { title: 'マス目に株を置く', file: 'grass.js', code: '((k % side) + shift()) * cell',
    note: '地面をマス目に分け、1マスに1株ずつ置きます。マスの中の位置と向きを乱数でずらすと、整列した感じが消えて自然に見えます。' },
  { title: '草原にする', file: 'grass.js', code: 'return tall ? { x: px, z: pz, tall } : null;',
    note: '同じ株を約1万個、土でない場所にだけ置きます。根もとは地面と同じ緑、先は明るい黄緑です。最後に花を足し、風で揺らします。' },
];

/** 棒と玉。画面の「1ピクセルの線」はスマホで見えにくいので、細い立体で線を描く。 */
function rod(a, b, r) {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r, d.length(), 5, 1, true);
  return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
const flat = (geos, color, opacity = 1) => new THREE.Mesh(mergeGeometries(geos),
  new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity }));
const path = (pts, r, color, opacity) => flat(pts.slice(1).map((p, i) => rod(pts[i], p, r)), color, opacity);
const dots = (pts, r, color) => flat(pts.map((p) => new THREE.SphereGeometry(r, 10, 8).translate(p.x, p.y, p.z)), color);

/** 説明中だけ地面を暗くする円。草の緑と橙を目立たせる。 */
function dimDisc(radius) {
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 v; void main(){ v = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 v; void main(){ gl_FragColor = vec4(0.012, 0.028, 0.014, mix(0.80, 0.95, smoothstep(0.3, 1.0, length(v)))); }' });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 64).rotateX(-Math.PI / 2).translate(0, 0.006, 0), mat);
  disc.renderOrder = -1;
  return disc;
}

/** 作り方の見本。size = 手順0〜2で見せる株の高さ(m)、dim = 説明中に地面を暗くするか */
export function createGrassStudy({ size = 1.6, count = 11000, dim = true, seed = 7 } = {}) {
  const group = new THREE.Group(), plan = tuftPlan(), made = [], rows = 3;
  const big = (p) => p.multiplyScalar(size);
  const one = (geo, mat) => {                                    // 大きな見本を1つだけ置く
    const mesh = new THREE.InstancedMesh(geo, mat, 1);
    mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(size, size, size));
    mesh.frustumCulled = false;
    return mesh;
  };
  // 1本目の葉が画面の左へ倒れて見える向きに、見本ごと回す
  const facing = () => { const g = new THREE.Group(); g.rotation.y = plan[0].lean - Math.PI; return g; };
  const FAT = 1.5, still = { sway: 0, rib: 1, fat: FAT };         // 見本は少し太くして見やすく
  const levels = Array.from({ length: rows + 1 }, (_, i) => i / rows);
  const ring = (bent) => levels.map((t) => (t === 1 ? [0] : [-1, 1]).map((s) => big(bladePoint(plan[0], s, t, bent, FAT))));

  const build = [
    () => {   // 0 点と線
      const g = facing(), rowsOf = ring(0), lines = [];
      rowsOf.forEach((row, i) => {
        if (row[1]) lines.push(rod(row[0], row[1], 0.006));
        const next = rowsOf[i + 1];
        if (next) { lines.push(rod(row[0], next[0], 0.006), rod(row[1], next[1] ?? next[0], 0.006)); if (next[1]) lines.push(rod(row[1], next[0], 0.006)); }
      });
      g.add(flat(lines, ORANGE), dots(rowsOf.flat(), 0.026, '#FFD9A0'));
      return g;
    },
    () => {   // 1 面を張って曲げる。橙の線 = まっすぐな位置からのずれ（t*t に比例）
      const g = facing(), mid = (t, bent) => big(bladePoint(plan[0], 0, t, bent));
      g.add(one(tuftGeometry([plan[0]], 10), grassMaterial(still)));
      g.add(path([mid(0, 0), mid(1, 0)], 0.005, '#ffffff', 0.55));
      g.add(flat(levels.slice(1).map((t) => rod(mid(t, 0), mid(t, 1), 0.008)), ORANGE));
      g.add(dots(ring(1).flat(), 0.022, '#ffffff'));
      return g;
    },
    () => {   // 2 5本を回しながら置く
      const g = facing(), y = 0.02;
      const at = (b) => { const a = b * 2.399 + 0.4, r = 0.30 * Math.sqrt((b + 0.35) / 5) * size; return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r); };
      const curve = (from, to) => Array.from({ length: 25 * Math.ceil(to - from) + 1 }, (_, i, l = 25 * Math.ceil(to - from)) => at(from + (to - from) * i / l));
      g.add(one(tuftGeometry([plan[0]], 10), grassMaterial(still)));
      g.add(one(tuftGeometry(plan.slice(1), 10), grassMaterial({ ...still, tint: 0.85 })));
      g.add(path(curve(0, 3), 0.006, '#ffffff', 0.7), path(curve(3, 4), 0.012, ORANGE));
      g.add(flat(plan.map((_, b) => rod(new THREE.Vector3(0, y, 0), at(b), 0.004)), '#ffffff', 0.45));
      g.add(dots([new THREE.Vector3(0, y, 0), ...plan.map((_, b) => at(b))], 0.024, '#ffffff'));
      return g;
    },
    () => {   // 3 マス目
      const g = new THREE.Group(), side = 5, cell = 0.9, half = side * cell / 2, lines = [], y = 0.012;
      const p = (i, j) => new THREE.Vector3(i * cell - half, y, j * cell - half);
      for (let i = 0; i <= side; i++) lines.push(rod(p(i, 0), p(i, side), 0.006), rod(p(0, i), p(side, i), 0.006));
      g.add(flat(lines, '#ffffff', 0.6));
      const hot = [[1, 3], [3, 4], [4, 1]], isHot = (x, z) => hot.some(([i, j]) => Math.floor((x + half) / cell) === i && Math.floor((z + half) / cell) === j);
      g.add(flat(hot.flatMap(([i, j]) => [rod(p(i, j), p(i + 1, j), 0.013), rod(p(i + 1, j), p(i + 1, j + 1), 0.013), rod(p(i + 1, j + 1), p(i, j + 1), 0.013), rod(p(i, j + 1), p(i, j), 0.013)]), ORANGE));
      // 緑の株と橙の株。同じ種なので、2回に分けて置いても位置は変わらない
      for (const orange of [false, true]) {
        const area = gridArea({ size: half * 2, side, jitter: 0.5, ok: () => true }), rand = seeded(5), spots = [];
        for (let k = 0; k < side * side; k++) { const s = area(rand); if (isHot(s.x, s.z) === orange) spots.push(s); }
        let n = 0;
        g.add(plant(tuftGeometry(tuftPlan(), 5), grassMaterial({ rib: 0.8, tint: orange ? 0.85 : 0 }), {
          count: spots.length, area: () => spots[n++] ?? null, ground: () => 0, rand: seeded(orange ? 8 : 9), scale: (r) => 0.5 + 0.2 * r() }));
      }
      return g;
    },
    () => {   // 4 完成
      const g = new THREE.Group();
      g.add(createGrass({ count, seed }).group);
      const add = (kind, n, patches) => g.add(createFlowers({ kind, count: n, seed: seed + n, area: patchArea(patches, stageGrass) }).group);
      add('daisy', 80, [[-3.6, 1.2, 1.2], [-0.6, -2.6, 1.3], [1.6, -4.4, 1.2], [-2, -1, 4]]);
      add('blue', 45, [[-2.2, 0.2, 0.7], [0.6, -3.6, 0.6]]);
      add('orange', 9, [[-1.6, -2.9, 0.5]]);
      add('mushroom', 5, [[-4.2, -1.8, 0.6]]);
      return g;
    },
  ];

  const dark = dim ? [dimDisc(7)] : [];
  dark.forEach((d) => group.add(d));
  function setStep(i) {
    i = Math.max(0, Math.min(build.length - 1, i));
    if (!made[i]) group.add(made[i] = build[i]());               // 初めて見る手順だけ、その場で作る
    made.forEach((g, k) => { g.visible = k === i; });
    dark.forEach((d) => { d.visible = i < 4; });
  }
  // 呼ばれなければ完成の姿。途中の手順から始めるときに草原を無駄に作らないよう、最初の update まで待つ
  let chosen = false;
  const pick = (i) => { chosen = true; setStep(i); };
  dark.forEach((d) => { d.visible = false; });
  return { group, steps: GRASS_STEPS, setStep: pick, update() { if (!chosen) pick(build.length - 1); } };
}
