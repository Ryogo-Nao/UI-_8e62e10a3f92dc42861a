// wave.js ── 「でたらめ（乱数）」と「なめらかなでたらめ（ノイズ）」を作る部品。
// 木の葉の位置、草の向き、地面の色ムラなど、自然に見せたい所すべてで使う。

/** 種（seed）を渡すと、毎回同じ順番で 0〜1 の数を返す関数を作る。
 *  Math.random() と違い、開き直しても同じ形の木になる。 */
export function seeded(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
/** lo 以下で 0、hi 以上で 1、間はなめらかにつなぐ */
export function smoothstep(lo, hi, v) {
  const t = clamp((v - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
}

const fract = (v) => v - Math.floor(v);
/** マス目(x,y)ごとに 0〜1 の数を1つ決める */
export function hash1(x, y) {
  let qx = fract(x * 0.1031), qy = fract(y * 0.1031), qz = fract(x * 0.1031);
  const d = qx * (qy + 33.33) + qy * (qz + 33.33) + qz * (qx + 33.33);
  qx += d; qy += d; qz += d;
  return fract((qx + qy) * qz);
}
/** マス目の数どうしをなめらかにつないだもの = ノイズ */
export function noise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  return lerp(lerp(hash1(ix, iy), hash1(ix + 1, iy), ux),
              lerp(hash1(ix, iy + 1), hash1(ix + 1, iy + 1), ux), uy);
}
/** 大きい模様に細かい模様を重ねる（重ねるほど自然な凸凹になる） */
export function fbm2(x, y, octaves = 4) {
  let sum = 0, amp = 0.5, total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x, y); total += amp;
    x = x * 2.03 + 17.1; y = y * 2.03 + 9.2; amp *= 0.5;
  }
  return sum / total;
}

/** 上と同じ計算の GLSL 版（GLSL = 画面の1点ごとの色を決める、GPU用の言語） */
export const NOISE_GLSL = /* glsl */ `
float hash1(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise2(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash1(i), hash1(i + vec2(1,0)), u.x), mix(hash1(i + vec2(0,1)), hash1(i + vec2(1,1)), u.x), u.y); }
float fbm2(vec2 p){ float s = 0.0, a = 0.5; for(int i = 0; i < 4; i++){ s += a * noise2(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; } return s / 0.9375; }
`;
