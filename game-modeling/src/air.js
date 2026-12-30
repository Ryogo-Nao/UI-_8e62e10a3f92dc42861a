// air.js ── 太陽の向き・日なたと日かげの色・遠くのかすみ。
// 全部のモデルがこの1か所を見るので、ここを変えると世界全体の雰囲気が変わる。
import * as THREE from 'three';
import { NOISE_GLSL } from './wave.js';

/** 太陽がある方向（左・上・手前） */
export const SUN = new THREE.Vector3(-0.60, 0.70, 0.38).normalize();

/** 全モデルで共有する値。uTime を1回進めれば、草も葉も一緒に揺れる。 */
export const AIR = {
  uTime:    { value: 0 },
  uSunDir:  { value: SUN },
  uSunTint: { value: new THREE.Color('#fff6dc') },  // 日なたに掛ける色（少し黄色い白）
  uShade:   { value: new THREE.Color('#5f7fa3') },  // 日かげに掛ける色（黒ではなく青。アニメ調の決め手）
  uMist:    { value: new THREE.Color('#a9d3e6') },  // 遠くのかすみの色
  uFog:     { value: 0.0 },                         // かすみの濃さ。0 = なし
  uWind:    { value: 1.0 },
  uHero:    { value: new THREE.Vector3(0, -99, 0) },  // キャラの足もと。草がよける（-99 = いない）
  uPeek:    { value: new THREE.Vector4(0, 0, 1, 0) },  // カメラから見たキャラの位置 xyz と、透かす強さ w（0 = 透かさない）
};

/** "#6CAD42" を GLSL の vec3(...) に変える（計算に合う明るさへの変換こみ） */
export function hex(code) {
  const c = new THREE.Color(code);
  return `vec3(${c.r.toFixed(5)}, ${c.g.toFixed(5)}, ${c.b.toFixed(5)})`;
}

/** 風。根もと(sway=0)は動かず、先(sway=1)ほど大きく揺れる。 */
export const WIND_GLSL = /* glsl */ `
vec3 windAt(vec3 world, float sway){
  float gust = noise2(world.xz * 0.18 + vec2(-uTime * 0.55, uTime * 0.2));
  float flutter = sin(uTime * 2.6 + world.x * 1.7 + world.z * 1.3);
  return vec3(0.75, -0.12, 0.35) * uWind * sway * (gust * 0.9 + flutter * 0.16 - 0.25);
}`;

/** アニメ調の材質を作る。すべてのモデルがこれを使う。
 *  仕組み: 色(paint) × 「日かげの色〜日なたの色」。間をくっきり切り替えるとアニメ塗りになる。
 *
 *  o.color / map / alphaMap / alphaTest / side / vertexColors / transparent … three.js の通常の設定
 *  o.uniforms : 追加で GPU に渡す値 {uName:{value}}
 *  o.vertPars / o.vertMove : 頂点シェーダーの宣言 / `transformed`(vec3, ローカル座標)を動かすコード
 *  o.fragPars / o.paint    : 断片シェーダーの宣言 / `paint`(vec3)を変えるコード。vWorld(vec3)・vUp(世界での法線)が使える
 *  o.normal   : `normal`(vec3, 視点から見た向き)を変えるコード
 *  o.lightMod : `light`(float 0〜1)を変えるコード
 *  o.soft     : [lo, hi] 日かげ→日なたが切り替わる範囲。狭いほどくっきり
 *  o.noFlip   : true なら裏面でも法線を反転しない（葉・草向け）
 */
// キャラの手前にある木や岩に、画面で見て丸い「のぞき穴」を開ける。
// 半透明にすると描く順番の問題が出るので、点々に捨てて（discard）透けて見せる。
const PEEK = /* glsl */ `
  if (uPeek.w > 0.0) {
    vec3 at = -vViewPosition;                                   // このドットの、カメラから見た位置
    if (at.z > uPeek.z + 0.45) {                                // キャラより手前にある
      vec2 off = at.xy / -at.z - uPeek.xy / -uPeek.z;           // 画面の上での、キャラとのずれ
      float hole = uPeek.w * (1.0 - smoothstep(0.75, 1.0, length(off * vec2(1.35, 1.0)) * -uPeek.z / 1.45));
      vec2 px = mod(gl_FragCoord.xy, 4.0);                      // 4×4 のモザイク模様で、まばらに捨てる
      float grain = fract((px.x * 5.0 + px.y * 7.0 + floor(px.x * 0.5) * 3.0) / 16.0);
      if (grain < hole * 0.95) discard;
    }
  }`;

export function toon(o = {}) {
  const { uniforms = {}, vertPars = '', vertMove = '', fragPars = '', paint = '', normal = '',
          lightMod = '', soft = [0.05, 0.35], noFlip = false, peek = false, ...rest } = o;
  const mat = new THREE.MeshLambertMaterial(rest);
  const f = (n) => Number(n).toFixed(4);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, AIR, uniforms);
    const shared = `uniform float uTime, uFog, uWind; uniform vec3 uSunDir, uSunTint, uShade, uMist, uHero; uniform vec4 uPeek;
      varying vec3 vWorld; varying vec3 vUp;\n${NOISE_GLSL}\n${WIND_GLSL}\n`;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${shared}${vertPars}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertMove}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wp_ = vec4(transformed, 1.0); vec3 up_ = objectNormal;
        #ifdef USE_INSTANCING
          wp_ = instanceMatrix * wp_; up_ = mat3(instanceMatrix) * up_;
        #endif
        vWorld = (modelMatrix * wp_).xyz; vUp = normalize(mat3(modelMatrix) * up_);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${shared}${fragPars}
        vec3 sunlit(vec3 paint, float light){ return paint * mix(uShade, uSunTint, light); }`)
      // three.js 標準の光の計算を「どれだけ太陽を向いているか × 影でないか」だけに置きかえる
      .replace('#include <lights_lambert_pars_fragment>', `
        varying vec3 vViewPosition;
        struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
        void RE_Direct_Toon(const in IncidentLight dl, const in vec3 gp, const in vec3 gn, const in vec3 gv,
          const in vec3 cn, const in LambertMaterial m, inout ReflectedLight r){
          r.directDiffuse += dl.color * smoothstep(${f(soft[0])}, ${f(soft[1])}, dot(gn, dl.direction)); }
        void RE_IndirectDiffuse_Toon(const in vec3 ir, const in vec3 gp, const in vec3 gn, const in vec3 gv,
          const in vec3 cn, const in LambertMaterial m, inout ReflectedLight r){}
        #define RE_Direct RE_Direct_Toon
        #define RE_IndirectDiffuse RE_IndirectDiffuse_Toon`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${noFlip ? 'normal = normalize(vNormal);' : ''}\n${normal}`)
      .replace('#include <opaque_fragment>', `
        ${peek ? PEEK : ''}
        vec3 paint = diffuseColor.rgb; float light = clamp(reflectedLight.directDiffuse.r, 0.0, 1.0);
        ${paint}\n${lightMod}
        outgoingLight = sunlit(paint, light) + totalEmissiveRadiance;
        float far_ = length(vViewPosition);
        outgoingLight = mix(outgoingLight, uMist, 1.0 - exp(-pow(far_ * uFog, 1.5)));
        #include <opaque_fragment>`);
  };
  const key = JSON.stringify([vertPars, vertMove, fragPars, paint, normal, lightMod, soft, noFlip, peek]);
  mat.customProgramCacheKey = () => key;
  return mat;
}

/** 輪郭線。少し太らせた形を「裏面だけ」黒っぽく描くと、はみ出た分が線に見える。
 *  元の mesh の子として足す。 */
export function outline(mesh, width = 0.012, color = '#4a3b52') {
  const mat = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>',
      `vec3 transformed = position + normalize(normal) * ${width.toFixed(5)};`);
  };
  mat.customProgramCacheKey = () => `outline${width}`;
  const line = new THREE.Mesh(mesh.geometry, mat);
  line.name = 'outline';
  mesh.add(line);
  return line;
}

/** 太陽の光（影つき）。radius は影をつける範囲。 */
export function createSun(radius = 14, size = 2048) {
  const sun = new THREE.DirectionalLight(0xffffff, 1);   // 白・強さ1 で固定（色は AIR で付ける）
  sun.position.copy(SUN).multiplyScalar(40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(size, size);
  Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 1, far: 90 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 2;
  return sun;
}
