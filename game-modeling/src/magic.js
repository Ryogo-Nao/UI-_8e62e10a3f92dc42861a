// magic.js ── 魔法。地面に根のような光が走り、星と葉が噴水のように飛び、光の柱が降りる。
// 1粒ずつ JavaScript で動かさず、「出発点と速さ」だけを GPU に渡して位置を計算させるので軽い。
import * as THREE from 'three';
import { seeded, lerp, NOISE_GLSL } from './wave.js';
import { AIR, hex } from './air.js';

const DRAG = 1.3, GRAVITY = -5.5, LOOP = 4;      // 空気の抵抗・重力・1回の長さ(秒)
const SPARKS = 85, LEAVES = 40;
const LIME = hex('#C8F04A'), GOLD = hex('#F9D256'), LEAF = hex('#6FCB2C');

/** t 秒後の位置（JavaScript 版。説明用の線と点に使う） */
function flyAt(from, go, t, out = new THREE.Vector3()) {
  const s = (1 - Math.exp(-DRAG * t)) / DRAG;
  return out.copy(from).addScaledVector(go, s).add(new THREE.Vector3(0, GRAVITY * (t - s) / DRAG, 0));
}
/** 同じ計算の GPU 版。aGo.w = 葉なら1（葉は軽いので重力を弱く、ひらひらさせる） */
const FLY_GLSL = /* glsl */ `
  attribute vec4 aFrom, aGo, aLook;                       // aFrom.w = 出る時刻、aLook = 寿命・大きさ・色・乱数
  uniform float uAge;
  vec3 flyAt(float age){
    float drag = ${DRAG.toFixed(2)}, leaf = aGo.w;
    float decay = exp(-drag * age);
    vec3 p = aFrom.xyz + aGo.xyz * (1.0 - decay) / drag;
    p.y += mix(${GRAVITY.toFixed(2)}, -2.6, leaf) * (age - (1.0 - decay) / drag) / drag;
    p.xz += leaf * age * 0.16 * sin(age * 3.0 + aLook.w * vec2(6.28, 17.0));
    p.y = max(p.y, 0.04);
    return p;
  }`;

/** 光る材質。色に「どれだけ後ろを隠すか」を別に持たせる。
 *  隠す量 0 = 足し算（暗い所で光る）、1 = ふつうの塗り（明るい昼でも見える）。その中間を選べる。 */
function glow({ uniforms, vertex, fragment, side = THREE.DoubleSide }) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: AIR.uTime, ...uniforms }, side, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: vertex,
    fragmentShader: /* glsl */ `uniform float uTime; ${NOISE_GLSL}
      // c = 色、a = 濃さ、hide = 後ろを隠す割合
      void put(vec3 c, float a, float hide){
        a = clamp(a, 0.0, 1.0); if (a < 0.003) discard;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * a, a * hide);
      }
      ${fragment}`,
  });
}
const mesh = (geo, mat, name) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.name = name; m.renderOrder = 5; return m; };
const buffer = (geo, name, list, size) => geo.setAttribute(name, new THREE.Float32BufferAttribute(list, size));

// ───────── 星と葉の粒 ─────────
const SPRITE_FRAG = /* glsl */ `
  varying vec2 vUv; varying vec4 vInfo;                   // vInfo = 濃さ・葉か・色・灰色にするか
  void main(){
    vec2 p = vUv; float r = length(p); vec3 tint = mix(${LIME}, ${GOLD}, step(0.62, vInfo.z)) * 1.08;
    if (vInfo.y > 0.5) {
      float t = p.y * 0.5 + 0.5, wide = 0.62 * pow(max(sin(3.1416 * pow(t, 0.8)), 0.0), 0.8);
      float d = wide - abs(p.x), body = smoothstep(0.0, 0.08, d);
      float vein = smoothstep(0.07, 0.02, abs(p.x)) + smoothstep(0.75, 0.95, sin((p.y - abs(p.x) * 0.9) * 22.0)) * 0.35;
      vec3 c = mix(vInfo.z > 0.8 ? ${GOLD} : ${LEAF}, ${LIME}, step(0.0, p.x) * 0.75);
      c = mix(c, vec3(1.0, 1.0, 0.82), vein * 0.6);
      float edge = body * smoothstep(0.17, 0.04, d);
      put(mix(c, vec3(0.62), vInfo.w), mix(body * vInfo.x, edge * 0.5, vInfo.w), 0.95);
      return;
    }
    // 4つの角を持つ星: |x|^0.5 + |y|^0.5 が小さい所だけ残すと、辺がへこんだひし形になる
    float star = pow(abs(p.x), 0.5) + pow(abs(p.y), 0.5);
    float body = smoothstep(0.98, 0.84, star), core = smoothstep(0.74, 0.46, star), halo = pow(max(1.0 - r, 0.0), 2.6);
    vec3 c = mix(tint, vec3(1.0, 1.0, 0.86), core);
    float a = max(body, halo * 0.5);
    put(mix(c, vec3(0.6), vInfo.w), mix(a * vInfo.x, body * 0.45, vInfo.w), mix(0.35, 1.0, body));
  }`;

function skirtBurst(rand) {
  const from = [], go = [], look = [];
  const push = (a, out, up, leaf, when, life, size) => {
    from.push(Math.cos(a) * 0.3, 0.2, Math.sin(a) * 0.3, when);
    go.push(Math.cos(a) * out, up, Math.sin(a) * out, leaf); look.push(life, size, rand(), rand());
  };
  // 0番は説明用の主役。左上へ飛ぶ
  from.push(-0.35, 0.2, 0.3, 0.15); go.push(-5.7, 6.3, 1.2, 0); look.push(2.1, 0.36, 0.3, 0.5);
  for (let i = 1; i < SPARKS; i++)
    push(i * 2.399, lerp(3.2, 6.6, rand()), lerp(2.6, 6.9, rand()), 0, 0.12 + rand() * 0.24, lerp(1.3, 2.3, rand()), lerp(0.13, 0.33, rand() ** 1.6));
  for (let i = 0; i < LEAVES; i++)
    push(i * 2.399 + 1, lerp(2.2, 6.6, rand()), lerp(3.6, 7.6, rand()), 1, 0.15 + rand() * 0.35, lerp(2.2, 3.5, rand()), lerp(0.11, 0.22, rand()));
  return { from, go, look };
}
function instanced(base, data) {
  const geo = new THREE.InstancedBufferGeometry(); geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  for (const [name, key] of [['aFrom', 'from'], ['aGo', 'go'], ['aLook', 'look']])
    geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(data[key]), 4));
  geo.instanceCount = data.from.length / 4;
  return geo;
}

function createSparks(data, u) {
  return mesh(instanced(new THREE.PlaneGeometry(2, 2), data), glow({
    uniforms: u, fragment: SPRITE_FRAG,
    vertex: /* glsl */ `
      ${FLY_GLSL} uniform float uGray; varying vec2 vUv; varying vec4 vInfo;
      void main(){
        float age = uAge - aFrom.w, life = aLook.x, k = age / life, leaf = aGo.w;
        bool on = age > 0.0 && k < 1.0;
        vec4 view = viewMatrix * modelMatrix * vec4(flyAt(max(age, 0.0)), 1.0);
        float spin = leaf * (aLook.w * 6.28 + age * (aLook.w - 0.5) * 7.0), c = cos(spin), s = sin(spin);
        float flip = mix(1.0, 0.35 + 0.65 * abs(cos(age * 4.0 + aLook.w * 9.0)), leaf);     // 葉が裏返りながら落ちる
        vec2 q = position.xy * vec2(flip, 1.0);
        float size = aLook.y * smoothstep(0.0, 0.10, k) * (1.0 - 0.55 * smoothstep(0.55, 1.0, k));
        size *= 1.0 + (1.0 - leaf) * 0.22 * sin(age * 17.0 + aLook.w * 40.0);                // 星のまたたき
        size = min(size, -view.z * 0.05);                                                    // カメラの目の前で巨大にならないようにする
        view.xy += mat2(c, s, -s, c) * q * (on ? size : 0.0);
        vUv = position.xy; vInfo = vec4(smoothstep(1.0, 0.62, k) * smoothstep(0.8, 2.0, -view.z), leaf, aLook.z, uGray);
        gl_Position = projectionMatrix * view;
      }` }), 'sparks');
}

// ───────── 軌跡：粒が「少し前にいた場所」をつないだ細い帯 ─────────
function createTrails(data, u) {
  return mesh(instanced(new THREE.PlaneGeometry(1, 1, 18, 1), data), glow({
    uniforms: u,
    vertex: /* glsl */ `
      ${FLY_GLSL} varying vec2 vUv; varying float vPow, vTint;
      void main(){
        float age = uAge - aFrom.w, life = aLook.x, t = position.x + 0.5, k = age / life;
        float back = mix(1.05, 0.32, aGo.w) * smoothstep(1.0, 0.5, k);      // 何秒前までさかのぼるか
        float when = max(age - back * (1.0 - t), 0.0);
        vec4 a = viewMatrix * modelMatrix * vec4(flyAt(when), 1.0), b = viewMatrix * modelMatrix * vec4(flyAt(when + 0.03), 1.0);
        vec2 way = b.xy - a.xy; way /= max(length(way), 1e-4);
        a.xy += vec2(-way.y, way.x) * position.y * 0.045 * (0.35 + 0.65 * t);
        vUv = vec2(t, position.y * 2.0); vTint = aLook.z;
        vPow = (age > 0.0 && k < 1.0) ? smoothstep(1.0, 0.55, k) * mix(1.0, 0.5, aGo.w) * smoothstep(0.8, 2.6, -a.z) : 0.0;
        gl_Position = projectionMatrix * a;
      }`,
    fragment: /* glsl */ `varying vec2 vUv; varying float vPow, vTint;
      void main(){ float line = 1.0 - abs(vUv.y);
        put(mix(vec3(1.0, 1.0, 0.80), ${GOLD}, step(0.8, vTint) * 0.8), line * pow(vUv.x, 1.3) * vPow * 0.95, 0.75); }` }), 'trails');
}

// ───────── 地面を走る光（根のような枝分かれ） ─────────
function createCracks(rand, u) {
  const pos = [], info = [], index = [];
  const run = (x, z, dir, len, wide, start, level) => {
    const n = Math.max(4, Math.round(len / 0.22)), step = len / n, twigs = []; let turn = 0;
    for (let i = 0; i <= n; i++) {
      const t = i / n, w = wide * (1 - t) ** 0.7 + 0.012, b = pos.length / 3;
      turn = turn * 0.6 + (rand() - 0.5) * 0.62; dir += turn * 0.55;
      const nx = -Math.sin(dir), nz = Math.cos(dir), at = start + i * step;
      pos.push(x + nx * w, 0.03, z + nz * w, x - nx * w, 0.03, z - nz * w);
      info.push(at, 1, t, at, -1, t);
      if (i < n) index.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
      if (level > 0 && i > 1 && i < n - 1 && rand() < 0.26)
        twigs.push([x, z, dir + (rand() < 0.5 ? -1 : 1) * lerp(0.4, 0.95, rand()), len * (1 - t) * lerp(0.4, 0.75, rand()), w * 0.6, at, level - 1]);
      x += Math.cos(dir) * step; z += Math.sin(dir) * step;
    }
    for (const twig of twigs) run(...twig);                              // 枝は幹を描き終えてから
  };
  for (let i = 0; i < 11; i++) run(0, 0, i / 11 * 6.283 + rand() * 0.3, lerp(3.2, 5.6, rand()), lerp(0.045, 0.085, rand()), 0, 2);
  const geo = new THREE.BufferGeometry();
  buffer(geo, 'position', pos, 3); buffer(geo, 'aInfo', info, 3); geo.setIndex(index);
  return mesh(geo, glow({
    uniforms: u,
    vertex: 'attribute vec3 aInfo; varying vec3 vInfo; void main(){ vInfo = aInfo; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragment: /* glsl */ `uniform float uAge, uGray; varying vec3 vInfo;
      void main(){
        float head = 6.2 * (1.0 - exp(-uAge * 4.2));                       // 光の先端が今どこまで届いたか
        float on = smoothstep(head, head - 0.35, vInfo.x), side = 1.0 - abs(vInfo.y);
        float fade = smoothstep(3.6, 1.7, uAge + vInfo.x * 0.12);           // 外側から消えていく
        float pulse = 0.72 + 0.28 * sin(vInfo.x * 5.0 - uAge * 11.0);
        float core = smoothstep(0.35, 0.95, side) * (1.0 - vInfo.z * 0.6);
        vec3 c = mix(${LIME}, vec3(1.0, 1.0, 0.80), core * (0.55 + 0.45 * smoothstep(1.2, 0.2, uAge)));
        float a = smoothstep(0.0, 0.55, side) * on * fade * pulse;
        put(mix(c, vec3(0.6), uGray), mix(a, a * 0.3, uGray), 0.8);
      }` }), 'cracks');
}

// ───────── 羽のような光のひれ ─────────
function createFins(rand, u) {
  const pos = [], uv = [], info = [], index = [], ROW = 12;
  const v = new THREE.Vector3();
  for (let c = 0; c < 7; c++) {
    const around = c / 7 * 6.283 + 0.35 + rand() * 0.3, dist = lerp(1.4, 2.2, rand()), big = lerp(0.95, 1.35, rand());
    for (let k = 0; k < 3; k++) {
      const a = around + (k - 1) * 0.24, face = a + Math.PI / 2 + (rand() - 0.5) * 0.9, len = big * [1.1, 1.8, 0.85][k];
      const wide = len * 0.23, lean = lerp(0.5, 0.95, rand()), b = pos.length / 3, r0 = dist + (rand() - 0.5) * 0.3;
      for (let j = 0; j <= ROW; j++) for (let i = -1; i <= 1; i++) {
        const t = j / ROW, r = r0 + len * lean * t * t;                  // t*t で先ほど外へ反る
        v.set(Math.cos(a) * r + Math.cos(face) * i * wide, len * t * (1 - 0.18 * t), Math.sin(a) * r + Math.sin(face) * i * wide);
        pos.push(v.x, v.y, v.z); uv.push(i, t); info.push(rand.last ?? (rand.last = 0), 0.12 + k * 0.05 + c * 0.012);
      }
      rand.last = rand();
      for (let j = 0; j < ROW; j++) for (let i = 0; i < 2; i++) { const q = b + j * 3 + i; index.push(q, q + 1, q + 3, q + 3, q + 1, q + 4); }
    }
  }
  const geo = new THREE.BufferGeometry();
  buffer(geo, 'position', pos, 3); buffer(geo, 'uv', uv, 2); buffer(geo, 'aInfo', info, 2); geo.setIndex(index);
  return mesh(geo, glow({
    uniforms: u,
    vertex: /* glsl */ `attribute vec2 aInfo; uniform float uAge; varying vec2 vUv; varying vec2 vInfo;
      void main(){
        vUv = uv; vInfo = aInfo; vec3 p = position;
        float grow = clamp((uAge - aInfo.y) / 0.45, 0.0, 1.0); grow = 1.0 - pow(1.0 - grow, 3.0);
        p.y *= grow; p.xz *= mix(0.62, 1.0, grow) + 0.05 * uv.y * sin(uAge * 3.0 + aInfo.x * 6.28);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragment: /* glsl */ `uniform float uAge, uGray; varying vec2 vUv, vInfo;
      void main(){
        float t = vUv.y, x = abs(vUv.x), gone = smoothstep(1.7, 2.9, uAge + vInfo.x * 0.4);
        float wide = pow(max(sin(3.1416 * pow(t, 0.62)), 0.0), 0.75);
        float barb = t * 7.0 - x * 2.2 + vInfo.x * 7.0;                     // 羽の枝: 中心から斜め上へ伸びる筋
        float cut = noise2(vec2(barb, vInfo.x * 30.0 + step(0.0, vUv.x) * 9.0));
        float d = wide * (0.66 + 0.34 * cut) - x, body = smoothstep(0.0, 0.10, d);
        float rib = smoothstep(0.10, 0.02, x) * smoothstep(1.0, 0.7, t), line = smoothstep(0.55, 0.95, sin(barb * 6.283) * 0.5 + 0.5);
        float eat = smoothstep(gone * 1.15 - 0.15, gone * 1.15, noise2(vUv * vec2(3.0, 9.0) + vInfo.x * 20.0) + 0.001);
        float rim = body * smoothstep(0.16, 0.02, d);
        vec3 c = mix(mix(${hex('#8FD62C')}, ${LIME}, line), vec3(1.0, 1.0, 0.70), clamp(rib * 0.8 + line * 0.15 + rim * 0.45, 0.0, 1.0));
        float a = body * (0.50 + 0.22 * line + 0.35 * rim + 0.4 * rib) * smoothstep(0.0, 0.10, t) * eat * (1.0 - gone);
        put(mix(c, vec3(0.6), uGray), mix(a, a * 0.22, uGray), 0.85);
      }` }), 'fins');
}

// ───────── 上から降りる光の柱 ─────────
function createShafts(rand, u) {
  const n = 16, base = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry(), put = [];
  geo.index = base.index; geo.setAttribute('position', base.attributes.position);
  for (let i = 0; i < n; i++) { const a = i * 2.399, r = 2.9 * Math.sqrt((i + 0.3) / n); put.push(Math.cos(a) * r, Math.sin(a) * r, lerp(0.3, 1.7, rand() ** 1.5), rand()); }
  geo.setAttribute('aPut', new THREE.InstancedBufferAttribute(new Float32Array(put), 4)); geo.instanceCount = n;
  return mesh(geo, glow({
    uniforms: u,
    vertex: /* glsl */ `attribute vec4 aPut; varying vec2 vUv; varying float vSeed;
      void main(){
        vec4 w = modelMatrix * vec4(aPut.x, 0.0, aPut.y, 1.0); vec2 to = normalize(cameraPosition.xz - w.xz);
        w.xz += vec2(to.y, -to.x) * position.x * aPut.z; w.y += (position.y + 0.5) * 9.0;       // いつもカメラを向く縦の板
        vUv = vec2(position.x * 2.0, position.y + 0.5); vSeed = aPut.w;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragment: /* glsl */ `uniform float uAge, uGray; varying vec2 vUv; varying float vSeed;
      void main(){
        float on = smoothstep(0.1 + vSeed * 0.3, 0.7 + vSeed * 0.4, uAge) * smoothstep(3.9, 2.3 + vSeed * 0.5, uAge);
        float soft = 1.0 - vUv.x * vUv.x, streak = 0.45 + 0.75 * noise2(vec2(vUv.x * 5.0 + vSeed * 40.0, uAge * 0.7));
        float drop = smoothstep(1.0 - on * 1.3, 1.15 - on * 1.3, vUv.y);                          // 上から伸びてくる
        float a = soft * soft * streak * drop * on * smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.55, vUv.y) * 0.26;
        put(mix(${LIME}, vec3(1.0, 1.0, 0.62), 0.35), a * (1.0 - uGray), 0.8);
      }` }), 'shafts');
}

// ───────── 広がる金の輪と足もとの光 ─────────
function createRing(u) {
  const geo = new THREE.RingGeometry(0.02, 6.4, 64, 14).rotateX(-Math.PI / 2).translate(0, 0.02, 0);
  return mesh(geo, glow({
    uniforms: u,
    vertex: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragment: /* glsl */ `uniform float uAge, uGray; varying vec2 vP;
      float ring(float r, float t){                                        // t 秒前に出た輪
        if (t < 0.0) return 0.0;
        float at = 5.9 * (1.0 - exp(-t * 2.2)), d = r - at;
        return (smoothstep(0.06, 0.0, abs(d)) + 0.30 * smoothstep(-1.0, 0.0, d) * step(d, 0.0)) * smoothstep(1.5, 0.35, t);
      }
      void main(){
        float r = length(vP), a = ring(r, uAge) + 0.7 * ring(r, uAge - 0.35);
        float pool = exp(-r * r * 0.55) * smoothstep(0.0, 0.2, uAge) * smoothstep(3.2, 1.2, uAge) * 0.35;
        vec3 c = mix(${GOLD}, vec3(1.0, 0.97, 0.72), smoothstep(0.6, 1.0, a));
        put(mix(c, ${LIME}, pool / (a + pool + 0.001)), (a + pool) * (1.0 - uGray), 0.55);
      }` }), 'ring');
}

// ───────── いつも漂っている小さな光 ─────────
function createMotes(rand, count) {
  const from = [], go = [], look = [];
  for (let i = 0; i < count; i++) {
    const a = i * 2.399, r = 2.1 * Math.sqrt((i + 0.5) / count);
    from.push(Math.cos(a) * r, 0.1 + rand() * 0.5, Math.sin(a) * r, rand() * 9); go.push(0, lerp(0.28, 0.6, rand()), 0, 0);
    look.push(lerp(4, 7, rand()), lerp(0.07, 0.15, rand()), rand(), rand());
  }
  return mesh(instanced(new THREE.PlaneGeometry(2, 2), { from, go, look }), glow({
    uniforms: {}, fragment: SPRITE_FRAG,
    vertex: /* glsl */ `attribute vec4 aFrom, aGo, aLook; uniform float uTime; varying vec2 vUv; varying vec4 vInfo;
      void main(){
        float k = fract((uTime + aFrom.w) / aLook.x), age = k * aLook.x;                       // 寿命が来たら下からやり直す
        vec3 p = aFrom.xyz + aGo.xyz * age; p.xz += 0.22 * sin(age * 1.1 + aLook.w * vec2(6.28, 19.0));
        vec4 view = viewMatrix * modelMatrix * vec4(p, 1.0);
        view.xy += position.xy * aLook.y * (0.8 + 0.35 * sin(uTime * 4.0 + aLook.w * 50.0));
        vUv = position.xy; vInfo = vec4(smoothstep(0.0, 0.2, k) * smoothstep(1.0, 0.6, k), 0.0, aLook.z, 0.0);
        gl_Position = projectionMatrix * view;
      }` }), 'motes');
}

// ───────── 作り方を見せるための点・矢印・曲線 ─────────
function createGuide(data) {
  const group = new THREE.Group(), from = new THREE.Vector3(...data.from.slice(0, 3)), go = new THREE.Vector3(...data.go.slice(0, 3));
  const orange = new THREE.MeshBasicMaterial({ color: '#E8963C' }), white = new THREE.MeshBasicMaterial({ color: '#fffbe8' });
  const ball = (at, r, mat) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat); m.position.copy(at); return m; };
  const dot = ball(from, 0.075, orange), start = ball(from, 0.065, white);
  const arrow = new THREE.Group(), len = 1.5;                        // 矢印 = 棒 + とんがり
  arrow.add(new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, len, 8).translate(0, len / 2, 0), orange),
            new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.24, 14).translate(0, len + 0.1, 0), orange));
  arrow.position.copy(from); arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), go.clone().normalize());
  const curve = new THREE.Group(), path = [];
  for (let i = 0; i <= 24; i++) path.push(flyAt(from, go, HERO_AGE * i / 24));
  curve.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 48, 0.02, 6), orange));
  for (let i = 1; i < 7; i++) curve.add(ball(flyAt(from, go, HERO_AGE * i / 7), 0.05, white));     // 同じ時間ごとの点
  group.add(dot, start, arrow, curve);
  return { group, show(i) { group.visible = i >= 0 && i < 3; dot.visible = i === 0; start.visible = i > 0; arrow.visible = i === 1; curve.visible = i === 2; } };
}
const HERO_AGE = 1.05;

/** 魔法を作る。burst() で1回発動。ground(x,z) を渡すと、地面のでこぼこに光を沿わせる */
export function createMagic({ seed = 7, motes = true, ground = null } = {}) {
  const group = new THREE.Group(), cast = new THREE.Group(), rand = seeded(seed);
  const uAge = { value: 99 }, live = { uAge, uGray: { value: 0 } }, ghost = { uAge: { value: HERO_AGE + 0.15 }, uGray: { value: 1 } };
  const data = skirtBurst(rand);
  const ring = createRing(live), cracks = createCracks(rand, live), fins = createFins(rand, live);
  const shafts = createShafts(rand, live), trails = createTrails(data, live), sparks = createSparks(data, live);
  ring.renderOrder = 3; cracks.renderOrder = 4; shafts.renderOrder = 7; trails.renderOrder = 6; sparks.renderOrder = 8;
  cast.add(ring, cracks, fins, shafts, trails, sparks); cast.visible = false; group.add(cast);
  const float = motes ? createMotes(rand, 26) : null; if (float) group.add(float);

  let mode = -1, study = null;                                        // mode: -1 = ふだん、0〜4 = 作り方を見せている
  /** 説明用の部品は、初めて setStep が呼ばれたときだけ作る */
  const openStudy = () => {
    const guide = createGuide(data), one = {};
    for (const k of ['from', 'go', 'look']) one[k] = data[k].slice(0, 4);
    const hero = createSparks(one, { uAge: ghost.uAge, uGray: live.uGray });
    const faint = createSparks(data, ghost), roots = cracks.clone(), wings = fins.clone();
    roots.material = cracks.material.clone(); wings.material = fins.material.clone();
    for (const m of [roots, wings]) { m.material.uniforms.uAge = ghost.uAge; m.material.uniforms.uGray = ghost.uGray; }
    const back = new THREE.Group(); back.add(faint, roots, wings); hero.renderOrder = 9;
    group.add(guide.group, back, hero);
    return { guide, back, hero };
  };
  /** 地面の高さに合わせて、輪とひび割れの頂点を上下させる */
  const drape = () => {
    if (!ground) return;
    const at = group.getWorldPosition(new THREE.Vector3());
    for (const [m, lift] of [[ring, 0.03], [cracks, 0.05]]) {
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, ground(at.x + p.getX(i), at.z + p.getZ(i)) - at.y + lift);
      p.needsUpdate = true;
    }
  };
  const show = () => { cast.visible = uAge.value < LOOP; };

  const steps = [
    { title: '出発点を決める', file: 'magic.js', code: 'vec3 p = aFrom.xyz + aGo.xyz * (1.0 - decay) / drag;', note: 'p は光の粒の位置です。まず出発点 aFrom を足もとに置きます。灰色の星は、これから同じ式で飛ばす仲間の粒です。最初の時刻では、粒は出発点にいます。' },
    { title: '飛ばす向きと速さ', file: 'magic.js', code: 'go.push(-5.7, 6.3, 1.2, 0);', note: '3つの数は、横・上・奥行きへ1秒に何メートル進むかです。左へ5.7、上へ6.3なので、矢印は左上を向きます。数を大きくすると、矢印も飛ぶ距離も長くなります。' },
    { title: '抵抗と重力で曲げる', file: 'magic.js', code: 'float decay = exp(-drag * age);', note: '空気の抵抗でだんだん遅くなり、重力で下へ引かれます。点は同じ時間ごとの位置で、間がせまい所ほどゆっくりです。これで自然な弧になります。' },
    { title: '85個の星を飛ばす', file: 'magic.js', code: 'for (let i = 1; i < SPARKS; i++)', note: '同じ式を85個の星と40枚の葉に使います。向きを少しずつ回すとスカートの形に広がり、通った跡は白い線で残します。はじめの1個が主役の星です。' },
    { title: '地面の光と柱を足す', file: 'magic.js', code: 'gl_FragColor = vec4(gl_FragColor.rgb * a, a * hide);', note: '根のような光・羽・輪・光の柱を重ねます。色を足し算すると光って見え、少し後ろを隠すと明るい昼間でもはっきりします。4秒ごとに繰り返します。' },
  ];

  const api = {
    group, steps,
    /** 魔法を1回発動する（約4秒）。途中で呼ぶと最初からやり直す */
    burst() { mode = -1; if (study) api.setStep(-1); drape(); uAge.value = 0; show(); },
    /** 作り方の手順を表示。-1 を渡すとふだんの状態（何も出ていない）に戻る */
    setStep(i) {
      mode = i; if (i >= 0) { study ??= openStudy(); drape(); }
      if (study) { study.guide.show(i); study.back.visible = i >= 0 && i < 3; study.hero.visible = i === 2; }
      if (float) float.visible = i < 0 || i >= 4;
      for (const m of [ring, cracks, fins, shafts]) m.visible = i < 0 || i >= 4;
      uAge.value = i >= 3 ? 0.95 : 99; show();
    },
    update(t, dt) {
      if (uAge.value < LOOP) uAge.value += dt;
      if (mode >= 3 && uAge.value >= (mode === 3 ? 2.0 : LOOP)) uAge.value = 0;     // 作り方の画面では繰り返す
      show();
    },
  };
  return api;
}
