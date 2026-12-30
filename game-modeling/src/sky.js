// sky.js ── 空・すじ雲・入道雲・遠くの丘と山。
// 空と雲はカメラに付いて動く「大きな玉の内側の絵」、丘と山は本当に遠くに置いた立体。
import * as THREE from 'three';
import { seeded, fbm2, noise2, clamp, lerp, smoothstep, NOISE_GLSL } from './wave.js';
import { AIR, hex } from './air.js';
import { heightAt } from './land.js';

const RAD = Math.PI / 180;

// ───────── 1. 空の玉（青いグラデーション + すじ雲） ─────────
function createDome(uStep) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { uTime: AIR.uTime, uMist: AIR.uMist, uSunDir: AIR.uSunDir, uStep },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime, uStep; uniform vec3 uMist, uSunDir; varying vec3 vDir;
      ${NOISE_GLSL}
      void main(){
        vec3 d = normalize(vDir);
        float up = max(d.y, 0.0);                       // 0 = 地平線、1 = 真上
        vec3 top = mix(${hex('#0F62B8')}, ${hex('#3C9FE0')}, exp(-up * 5.0));
        vec3 sky = mix(top, ${hex('#D3EEF7')}, exp(-up * 8.5) * 0.95);
        sky += vec3(0.05, 0.07, 0.05) * pow(max(dot(d, uSunDir), 0.0), 6.0);   // 太陽の側を少し明るく
        if (uStep > 0.5 && d.y > 0.02) {
          // 高い所にある天井に模様を描き、下から見上げる。平行な線が遠くへ集まって見える
          vec2 p = d.xz / (d.y + 0.12);
          vec2 q = vec2(p.x * 0.92 - p.y * 0.39, p.x * 0.39 + p.y * 0.92) + uTime * vec2(0.0015, 0.004);
          float band = noise2(vec2(q.x * 9.0, q.y * 0.45)) * 0.6 + noise2(vec2(q.x * 26.0, q.y * 0.8 + 4.0)) * 0.4;
          float area = smoothstep(0.22, 0.66, noise2(q * vec2(0.9, 0.7) + vec2(5.3, 1.1)));     // ある所とない所
          float wisp = smoothstep(0.40, 0.88, band) * area * smoothstep(0.15, 0.32, d.y);
          sky = mix(sky, ${hex('#E4F2FC')}, wisp * 0.32);
        }
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 20), mat);
  dome.renderOrder = -10; dome.name = 'dome';
  return dome;
}

// ───────── 2. 雲（丸をたくさん重ねて1枚の絵にする） ─────────
/** 大きな丸のふちに中くらいの丸、そのふちに小さな丸…と付けていくと、もくもくの形になる */
function puffsOf(lumps, rand, flat) {
  const out = [];
  const add = (x, y, r, z, px, py, level) => {
    out.push({ x, y, r, z, px, py });
    if (level === 0) return;
    const count = level === 2 ? 13 : 6;
    for (let i = 0; i < count; i++) {
      const a = lerp(-0.18, 1.18, (i + rand()) / count) * Math.PI;      // 上半分にだけ付ける
      const far = r * lerp(0.6, 0.92, rand()), small = r * lerp(0.18, 0.52, rand() ** 1.3);
      const nx = Math.cos(a), ny = Math.sin(a);
      add(x + nx * far, y + ny * far * flat, small, z + r * lerp(0.05, 0.4, rand()), lerp(px, nx, 0.6), lerp(py, ny, 0.6), level - 1);
    }
  };
  for (const [x, y, r] of lumps) add(x, y, r, rand() * r * 0.4, 0, 0.5, 2);
  return out;
}

/** 雲を1つ、絵(px)の box=[左, 上, 幅, 高さ] の中に描く。flat が小さいほど平たい雲 */
function paintCloud(px, W, box, lumps, seed, flat = 1, soft = 0.3) {
  const [bx, by, w, h] = box, n = w * h;
  const high = new Float32Array(n).fill(-1e9), alpha = new Float32Array(n), lit = new Float32Array(n);
  for (const c of puffsOf(lumps, seeded(seed), flat)) {
    const ry = c.r * lerp(flat, 1, 0.25), rx = c.r * lerp(3.2, 1, flat);         // 平たい雲は丸を横長にする
    const x0 = Math.max(0, Math.floor(c.x - rx)), x1 = Math.min(w - 1, Math.ceil(c.x + rx));
    const y0 = Math.max(0, Math.floor(h - c.y - ry)), y1 = Math.min(h - 1, Math.ceil(h - c.y + ry));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const nx = (x - c.x) / rx, ny = (h - y - c.y) / ry, dd = nx * nx + ny * ny;
      if (dd >= 1) continue;
      const k = y * w + x, nz = Math.sqrt(1 - dd), z = c.z + nz * c.r;
      alpha[k] = Math.max(alpha[k], clamp((1 - Math.sqrt(dd)) * ry / 1.6));   // ふちはくっきり
      if (z < high[k]) continue;                                             // 手前の丸が勝つ
      high[k] = z;
      const own = nx * -0.55 + ny * 0.72 + nz * 0.32, whole = c.px * -0.45 + c.py * 0.8;
      lit[k] = own * 0.3 + whole * 0.7;
    }
  }
  const white = [255, 255, 255], pale = [214, 230, 246], blue = [150, 184, 222];
  const top = new Float32Array(w).fill(h);                      // 列ごとの雲のてっぺん
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (alpha[y * w + x] > 0.5) { top[x] = y; break; }
  const span = Math.round(w * 0.02), near = new Float32Array(w);
  for (let x = 0; x < w; x++) { let s = 0, m = 0; for (let i = -span; i <= span; i += 2) { const v = top[x + i]; if (v !== undefined) { s += v; m++; } } near[x] = s / m; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, up = 1 - y / h;
    const wash = (fbm2(x * 0.02 + seed, y * 0.03, 3) - 0.5) * 0.34;           // 筆のにじみ
    const rim = Math.exp(-Math.max(0, y - near[x]) / (h * 0.17));             // 上のふちほど白い
    const l = lit[k] * 0.62 + rim * 0.62 + up * 0.16 + wash - 0.04;
    const a1 = smoothstep(0.16, 0.42, l), a2 = smoothstep(0.42, 0.68, l);
    const o = ((by + y) * W + bx + x) * 4, hit = alpha[k] > 0;
    for (let i = 0; i < 3; i++) px[o + i] = hit ? lerp(lerp(blue[i], pale[i], a1), white[i], a2) : 236;
    const foot = smoothstep(0.0, soft, up + wash * 0.25 * soft);              // 下はかすんで消える
    px[o + 3] = alpha[k] * foot * 255;
  }
}

/** 5種類の雲を1枚の絵にまとめて描く（1枚なら描画命令も1回ですむ） */
const BOX = { tower: [0, 0, 1024, 700], bank: [1024, 0, 1024, 480], long: [0, 704, 1024, 320], low: [1024, 480, 1024, 270], puff: [1024, 754, 640, 270] };
function cloudTexture() {
  const W = 2048, H = 1024, px = new Uint8Array(W * H * 4).fill(236);
  for (let i = 3; i < px.length; i += 4) px[i] = 0;
  paintCloud(px, W, BOX.tower, [[395, 430, 150], [290, 330, 130], [500, 330, 140], [400, 230, 190], [640, 260, 110], [220, 190, 120], [760, 165, 105], [560, 150, 150], [870, 90, 80], [130, 90, 80], [350, 70, 160], [680, 60, 140]], 11);
  paintCloud(px, W, BOX.bank, [[330, 260, 105], [230, 170, 105], [440, 190, 110], [570, 150, 95], [690, 105, 85], [130, 80, 85], [800, 60, 70], [900, 30, 55], [380, 60, 130], [560, 40, 110]], 23);
  paintCloud(px, W, BOX.long, [[430, 130, 72], [545, 140, 70], [340, 100, 55], [640, 115, 55], [730, 98, 38], [810, 88, 24], [255, 82, 32], [190, 74, 17], [480, 90, 58], [600, 88, 42]], 37, 0.72, 0.24);
  paintCloud(px, W, BOX.low, [[300, 100, 70], [420, 120, 80], [560, 90, 70], [180, 60, 55], [690, 60, 60], [800, 35, 45], [900, 20, 32], [90, 25, 40], [430, 40, 90]], 41);
  paintCloud(px, W, BOX.puff, [[300, 105, 58], [215, 88, 44], [385, 92, 46], [460, 78, 26], [140, 70, 21]], 53, 0.75, 0.26);
  const t = new THREE.DataTexture(px, W, H);
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.anisotropy = 4;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

// [種類, 方角(度。0 = 正面奥、プラスが右), 下の高さ(度), 横幅(度), 左右反転, 流れる速さ]
const CUMULUS = [
  ['tower', 9, 1.6, 20, 0, 1], ['bank', 24, 2.4, 18, 0, 1], ['low', -29, 7.4, 13, 0, 1], ['low', -13, 3.0, 15, 1, 1],
  ['bank', 52, 1.5, 24, 1, 1], ['tower', 84, 0, 26, 1, 1], ['bank', 122, 0, 30, 0, 1], ['tower', 165, 0, 30, 0, 1],
  ['bank', -158, 0, 28, 1, 1], ['tower', -112, 0, 28, 1, 1], ['bank', -72, 1, 26, 0, 1],
  ['long', 24.5, 15.6, 13, 0, 3], ['puff', 33.5, 13.6, 7, 0, 3], ['puff', -27, 19.6, 8, 0, 3], ['long', -16, 21.5, 11, 1, 3],
  ['long', 66, 19, 15, 1, 3], ['puff', 100, 24, 10, 0, 3], ['long', 150, 21, 16, 0, 3], ['long', -140, 23, 16, 1, 3], ['puff', -95, 19, 10, 0, 3], ['long', -58, 24, 14, 0, 3],
];
function createClouds() {
  const pos = [], uv = [], speed = [], index = [], R = 285;
  for (const [kind, az, el, wide, flip, go] of CUMULUS) {
    const [bx, by, w, h] = BOX[kind], tall = wide * h / w, b = pos.length / 3;
    // 雲の板を玉の内側に貼る。uv は絵のどこを使うか
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const a = (az + (i - 0.5) * wide) * RAD, e = (el + j * tall) * RAD;
      pos.push(R * Math.sin(a), R * Math.tan(e), -R * Math.cos(a)); speed.push(go);
      uv.push((bx + 1 + (flip ? 1 - i : i) * (w - 2)) / 2048, (by + 1 + (1 - j) * (h - 2)) / 1024);
    }
    index.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aSpeed', new THREE.Float32BufferAttribute(speed, 1));
  geo.setIndex(index);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uMap: { value: cloudTexture() }, uDrift: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aSpeed; uniform float uDrift; varying vec2 vUv; varying float vEl;
      void main(){
        vUv = uv; float a = uDrift * aSpeed, c = cos(a), s = sin(a);      // 自分のまわりをゆっくり回す = 流れる
        vec3 p = vec3(c * position.x - s * position.z, position.y, s * position.x + c * position.z);
        vEl = position.y / ${R.toFixed(1)}; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; varying vec2 vUv; varying float vEl;
      void main(){
        vec4 c = texture2D(uMap, vUv); if (c.a < 0.004) discard;
        c.rgb = mix(c.rgb, ${hex('#CDE7F4')}, exp(-max(vEl, 0.0) * 16.0) * 0.6);   // 地平線に近いほど空に溶ける
        gl_FragColor = c;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -9; mesh.name = 'clouds';
  return mesh;
}

// ───────── 3. 遠くの丘と山 ─────────
// 丘 [x, z, 高さ, 横の広がり, 奥の広がり]
const HILLS = [
  [52, -136, 15, 19, 26], [106, -126, 12, 26, 26], [82, -185, 8, 50, 18], [5, -165, 5, 60, 20],
  [-86, -122, 17, 30, 28], [-46, -165, 9, 36, 20], [-120, -50, 16, 34, 45], [135, -40, 15, 36, 40],
  [-130, 50, 18, 40, 50], [130, 60, 17, 40, 45], [60, 140, 18, 50, 34], [-50, 135, 15, 50, 32],
];
export function hillAt(x, z) {
  const out = Math.max(Math.abs(x), Math.abs(z)) - 80;          // 野原(±80m)の端からどれだけ外か
  let y = 0;
  for (const [hx, hz, h, w, d] of HILLS) y += h * Math.exp(-(((x - hx) / w) ** 2) - ((z - hz) / d) ** 2);
  y += (fbm2(x * 0.02 + 30, z * 0.02 + 7, 3) - 0.35) * 4;
  // 野原の端では野原と同じ高さ。内側では少しもぐらせて、重なってちらつくのを防ぐ
  return heightAt(x, z) + y * smoothstep(-2, 48, out) - 1.6 * smoothstep(1, -7, out);
}

function createFar() {
  const pos = [], kind = [], index = [];
  const grid = (rows, cols, at, k) => {
    const b = pos.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { pos.push(...at(i / cols * Math.PI * 2, j / rows)); kind.push(k, j / rows); }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const a = b + j * (cols + 1) + i, c = a + cols + 1; index.push(a, a + 1, c, c, a + 1, c + 1);
    }
  };
  // 丘：野原を囲むドーナツ形の地形
  grid(26, 176, (a, v) => { const r = lerp(72, 214, v ** 1.15), x = Math.sin(a) * r, z = -Math.cos(a) * r; return [x, hillAt(x, z), z]; }, 0);
  // 山：びょうぶのように立てた2枚の帯。左右を高く、正面は低くする
  const ridge = (a, base, seed) => {
    const side = 0.32 + 0.68 * smoothstep(0.16, 0.55, Math.abs(Math.atan2(Math.sin(a), Math.cos(a))));
    const u = Math.cos(a) * 5 + seed, w = Math.sin(a) * 5 + seed;
    return base * side * (0.45 + 0.9 * fbm2(u, w, 3)) + (0.5 - Math.abs(noise2(u * 2.3, w * 2.3) - 0.5)) * base * 0.28;
  };
  for (const [r, base, seed, k] of [[262, 48, 3, 2], [238, 22, 21, 1]])
    grid(4, 300, (a, v) => [Math.sin(a) * (r + v * 9), lerp(-6, ridge(a, base, seed), v), -Math.cos(a) * (r + v * 9)], k);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 2));
  geo.setIndex(index); geo.computeVertexNormals();
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uMist: AIR.uMist, uFog: AIR.uFog, uSunDir: AIR.uSunDir, uSunTint: AIR.uSunTint, uShade: AIR.uShade },
    vertexShader: /* glsl */ `
      attribute vec2 aKind; varying vec3 vWorld, vNor; varying vec2 vKind;
      void main(){ vWorld = (modelMatrix * vec4(position, 1.0)).xyz; vNor = normal; vKind = aKind;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uMist, uSunDir, uSunTint, uShade; uniform float uFog;
      varying vec3 vWorld, vNor; varying vec2 vKind;
      ${NOISE_GLSL}
      void main(){
        vec2 q = vWorld.xz; float far = length(vWorld - cameraPosition);
        vec3 n = normalize(vNor); if (n.y < 0.0) n = -n;
        vec3 col; float haze;
        if (vKind.x < 0.5) {
          // 地形の向きに沿って引きのばしたノイズ = 筆で横に塗った帯
          float wide = noise2(vec2(q.x * 0.035 + vWorld.y * 0.12, q.y * 0.11 + vWorld.y * 0.35));
          float brush = noise2(vec2(q.x * 0.16, q.y * 0.5 + vWorld.y * 1.1));
          vec3 green = mix(${hex('#5FA548')}, ${hex('#A6D05A')}, smoothstep(0.25, 0.75, wide * 0.65 + brush * 0.35));
          green = mix(green, ${hex('#3F8A48')}, smoothstep(0.48, 0.70, noise2(q * vec2(0.05, 0.09) + 40.0)) * 0.75);
          float light = smoothstep(0.42, 0.86, dot(n, uSunDir) + (brush - 0.5) * 0.12);
          col = green * mix(uShade * 1.25, uSunTint, light);
          haze = smoothstep(84.0, 235.0, far) * 0.6;
          // 谷にたまる白いもや
          haze += 0.20 * smoothstep(12.0, 2.0, vWorld.y) * smoothstep(95.0, 170.0, far);
        } else {
          float fold = noise2(vec2(atan(q.x, -q.y) * 26.0 + vWorld.y * 0.10, vWorld.y * 0.09));
          vec3 a = vKind.x < 1.5 ? ${hex('#4C8590')} : ${hex('#5C8FBC')}, b = vKind.x < 1.5 ? ${hex('#79B09A')} : ${hex('#86B4D6')};
          col = mix(a, b, smoothstep(0.35, 0.65, fold));
          haze = (vKind.x < 1.5 ? 0.16 : 0.26) + 0.6 * smoothstep(0.75, 0.1, vKind.y);   // ふもとほど白くかすむ
        }
        float fog = 1.0 - exp(-pow(far * uFog, 1.5));                       // 全体のかすみ設定にも合わせる
        float air = clamp(max(haze, min(fog, 0.9)), 0.0, 1.0);
        col = mix(col, uMist, air);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'far'; mesh.frustumCulled = false;
  return mesh;
}

/** 空・雲・遠景をまとめて作る */
export function createSky({ drift = 0.0006 } = {}) {
  const group = new THREE.Group(), uStep = { value: 3 };
  const dome = createDome(uStep), clouds = createClouds(), far = createFar();
  for (const m of [dome, clouds]) {
    m.frustumCulled = false;
    // 描く直前にカメラの位置へ移す。どれだけ歩いても空には近づけない
    m.onBeforeRender = (r, s, camera) => {
      m.position.setFromMatrixPosition(camera.matrixWorld);
      m.matrixWorld.makeTranslation(m.position);
      m.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, m.matrixWorld);
    };
  }
  group.add(dome, clouds, far);
  const steps = [
    { title: '空を青く塗る', file: 'sky.js', code: 'float up = max(d.y, 0.0);', note: '大きな玉の内側に色を塗ります。見上げるほど up が1に近づき、水色から深い青へなめらかに変わって、広い空に見えます。下の方の白さは空気のかすみです。' },
    { title: 'すじ雲を流す', file: 'sky.js', code: 'vec2 p = d.xz / (d.y + 0.12);', note: '空の高い所に平らな天井があると考え、細長くのばしたノイズを描きます。平行な線が遠くで集まるので奥行きが出ます。時間とともにゆっくり流れます。' },
    { title: '丸を重ねて入道雲', file: 'sky.js', code: 'if (z < high[k]) continue;', note: '大きな丸のふちに小さな丸を何百個も付け、手前の丸だけを残します。上は白、下は青く塗るともくもくに見えます。平たい雲も同じ作り方です。' },
    { title: '丘と山を置く', file: 'sky.js', code: 'col = mix(col, uMist, air);', note: '野原の外側に丘、その奥に青い山を立てます。遠いほど空の色を混ぜると、空気のかすみで何百メートルも先に見えます。野原との境目は高さをそろえています。' },
  ];
  return {
    group, steps,
    setStep(i) { uStep.value = i; clouds.visible = i >= 2; far.visible = i >= 3; },
    update(t) { clouds.material.uniforms.uDrift.value = t * drift; },
  };
}
