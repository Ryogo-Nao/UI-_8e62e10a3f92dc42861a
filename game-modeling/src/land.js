// land.js ── 地面。草地と土の道。「どこが土か」を1枚の表(マスク)にして、見た目と草の生え方で共用する。
import * as THREE from 'three';
import { fbm2, noise2, smoothstep } from './wave.js';
import { hex, toon } from './air.js';

/** 地面の高さ。中央はほぼ平らで、遠くほどゆるやかに盛り上がる。 */
export function heightAt(x, z) {
  const far = Math.hypot(x, z * 0.9);
  const bumps = (fbm2(x * 0.09 + 5, z * 0.09 + 3) - 0.5) * 0.7 * smoothstep(5, 16, far);
  const rise = smoothstep(16, 62, far) * 5.5 * (0.45 + fbm2(x * 0.03, z * 0.03 + 8));
  return bumps + rise;
}

/** 道の中心の x。手前の広場から右奥へ曲がっていく。 */
const pathX = (z) => (z > 3 ? 3.2 - 5 * smoothstep(12, 34, z) : 3.2 + Math.pow(3 - z, 1.25) * 0.42 + Math.sin(z * 0.22) * 0.9);
/** 土なら1、草地なら0。境目はノイズでぎざぎざにする。 */
export function soilAt(x, z) {
  const half = 1.35 + 5.0 * smoothstep(-2.5, 7, z) * (1 - smoothstep(17, 28, z));   // 広場の所だけ広い
  const edge = (fbm2(x * 0.55 + 2, z * 0.55) - 0.5) * 2.6 + (noise2(x * 2.6, z * 2.6) - 0.5) * 0.5;
  let s = smoothstep(0.12, -0.12, Math.abs(x - pathX(z)) - half + edge);
  if (noise2(x * 0.62 + 40, z * 0.62 + 11) > 0.86) s = 0;     // 土の中にぽつんと残る草
  return s;
}

/** 円い見本台での土の分かれ方（右手前が土） */
export function stageSoilAt(x, z) {
  const edge = (fbm2(x * 0.6 + 1, z * 0.6 + 4) - 0.5) * 3.2 + (noise2(x * 2.6, z * 2.6) - 0.5) * 0.5;
  return smoothstep(-0.12, 0.12, x * 0.72 + z * 0.62 - 0.6 + edge);
}

function maskTexture(fn, half, n) {
  const px = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = fn((i / (n - 1) * 2 - 1) * half, (j / (n - 1) * 2 - 1) * half) * 255, k = (j * n + i) * 4;
    px[k] = px[k + 1] = px[k + 2] = v; px[k + 3] = 255;
  }
  const t = new THREE.DataTexture(px, n, n);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/** 地面の塗り。uStep で作り方の途中を見せられる: 0 でたらめな数 → 1 ノイズ → 2 草の緑 → 3 土 → 4 細かい描きこみ */
function landMaterial(mask, half, uStep, uDim = { value: 1 }) {
  return toon({
    soft: [0.0, 0.5],
    uniforms: { uSoil: { value: mask }, uHalf: { value: half }, uStep, uDim },
    fragPars: 'uniform sampler2D uSoil; uniform float uHalf, uStep, uDim;',
    paint: /* glsl */ `
      vec2 q = vWorld.xz;
      float soil = texture2D(uSoil, (q / uHalf) * 0.5 + 0.5).r;
      // 2方向に引きのばしたノイズを混ぜると、筆で塗ったような模様になる
      float tone = mix(noise2(q * vec2(0.7, 2.2)), noise2(q * vec2(2.2, 0.7) + 9.0), smoothstep(0.35, 0.65, noise2(q * 0.45 + 3.0)));
      // 遠くは模様が細かくつぶれてちらつくので、大きくゆるい模様に切りかえる
      tone = mix(tone, 0.2 + 0.6 * noise2(q * vec2(0.05, 0.16)), smoothstep(16.0, 45.0, length(vViewPosition)));
      vec3 green = mix(${hex('#6CAD42')}, ${hex('#AAD152')}, smoothstep(0.28, 0.72, tone));
      vec3 earth = mix(${hex('#DAC388')}, ${hex('#ECDAA2')}, smoothstep(0.25, 0.75, noise2(q * vec2(0.5, 1.6) + 20.0)));
      if (uStep > 3.5) {
        float fine = fbm2(q * 3.2);
        green = mix(green, ${hex('#4E8C36')}, smoothstep(0.45, 0.72, fine) * 0.55);
        green *= 0.92 + 0.16 * noise2(q * vec2(24.0, 9.0));
        earth = mix(earth, ${hex('#C9A765')}, smoothstep(0.5, 0.75, fine) * 0.6);
        earth *= 0.95 + 0.09 * noise2(q * 26.0);
        float pebble = smoothstep(0.93, 0.97, noise2(q * 5.5 + 7.0));
        earth = mix(earth, ${hex('#B9A98A')}, pebble * 0.7);
        // 草の縁を少し暗くして、段差があるように見せる
        earth *= 1.0 - 0.28 * smoothstep(0.98, 0.5, soil);
      }
      if (uStep < 0.5)      paint = vec3(hash1(floor(q * 1.1)));
      else if (uStep < 1.5) paint = vec3(smoothstep(0.1, 0.9, tone));
      else if (uStep < 2.5) paint = green;
      else                  paint = mix(green, earth, soil);
      paint *= uDim;`,
  });
}

/** 広い野原（全景用） */
export function createField() {
  const half = 80, uStep = { value: 4 };
  const geo = new THREE.PlaneGeometry(half * 2, half * 2, 220, 220).rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, landMaterial(maskTexture(soilAt, half, 1024), half, uStep));
  mesh.receiveShadow = true; mesh.name = 'field';
  return { group: mesh, update() {} };
}

export const LAND_STEPS = [
  { title: 'マスごとに数を決める', file: 'wave.js', code: 'return fract((q.x + q.y) * q.z);', note: '地面をマス目に分け、0〜1のでたらめな数を割り当てます。白いほど1に近い数です。' },
  { title: '数の間をなめらかにする', file: 'land.js', code: 'noise2(q * vec2(0.7, 2.2))', note: 'となり合う数をぼかしてつなぐと「ノイズ」になります。横とたてに引きのばして混ぜると、筆の跡のようになります。' },
  { title: '数を緑に置きかえる', file: 'land.js', code: 'vec3 green = mix(..., smoothstep(0.28, 0.72, tone));', note: '0は濃い緑、1は明るい緑。mix は2つの色を混ぜる命令です。' },
  { title: '土の部分を塗り分ける', file: 'land.js', code: 'mix(green, earth, soil)', note: 'soil が1の場所だけ土の色にします。境目もノイズでぎざぎざにしています。' },
  { title: '細かい汚れと小石', file: 'land.js', code: 'earth *= 1.0 - 0.28 * smoothstep(0.98, 0.5, soil);', note: '小さな色ムラ・小石・草の縁の影を重ねると、平らな板が地面に見えてきます。' },
];

/** 円い見本台（作り方を見せるとき用）。step は LAND_STEPS の番号。 */
export function createStage(radius = 7) {
  const group = new THREE.Group(), uStep = { value: 4 }, uDim = { value: 1 };
  const top = new THREE.Mesh(new THREE.CircleGeometry(radius, 96).rotateX(-Math.PI / 2),
    landMaterial(maskTexture(stageSoilAt, radius, 512), radius, uStep, uDim));
  top.receiveShadow = true;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.985, 0.7, 96, 1, true).translate(0, -0.35, 0), toon({
    uniforms: { uDim }, fragPars: 'uniform float uDim;',
    paint: /* glsl */ `
      float ang = atan(vWorld.z, vWorld.x) * 7.0; vec2 q = vec2(ang * 1.4, vWorld.y * 4.0);
      paint = mix(${hex('#8A5A2E')}, ${hex('#B98246')}, smoothstep(0.3, 0.7, noise2(q * vec2(0.5, 1.6))));
      paint = mix(paint, ${hex('#D8C49A')}, smoothstep(0.88, 0.92, noise2(q * 1.3 + 3.0)));
      paint = mix(paint, ${hex('#4E7F2C')}, smoothstep(-0.10, -0.05, vWorld.y + 0.05 * noise2(vec2(ang * 3.0, 0.0))));
      paint *= uDim;`,
  }));
  group.add(top, rim);
  return { group, steps: LAND_STEPS, setStep: (i) => { uStep.value = i; }, dim: (v) => { uDim.value = v; }, update() {} };
}
