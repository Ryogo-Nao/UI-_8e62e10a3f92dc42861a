// walk.js ── キャラを歩かせる計算。「入力」「移動」「ぶつかり判定」の3つに分けてある。
// ここでは絵を描かない。数字（位置・向き・速さ）だけを決めて、main.js がそれをキャラに伝える。
import * as THREE from 'three';
import { clamp, lerp } from './wave.js';

export const WALK = 1.7, RUN = 3.8;   // 歩く・走る速さ（1秒に何メートル）
const BODY = 0.28;                    // キャラの体の半径（m）。この分だけ物から離れて止まる

// ───────── 1. 入力：キーボードとスティックを、同じ形 {x, y} にそろえる ─────────

const KEYS = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };

/** x = 右へ、y = 奥へ。どちらも -1〜1。長さ1で走り、0.7で歩き。 */
export function createInput(stick) {
  const held = new Set(), lever = { x: 0, y: 0 }, knob = stick.firstElementChild;
  let shift = false, finger = null;
  /** スティック: 円の中心からの指のずれを、-1〜1 に直す */
  const pull = (e) => {
    const b = stick.getBoundingClientRect(), r = b.width / 2;
    let x = (e.clientX - b.left - r) / (r * 0.72), y = -(e.clientY - b.top - r) / (r * 0.72);
    const len = Math.hypot(x, y); if (len > 1) { x /= len; y /= len; }
    lever.x = x; lever.y = y; knob.style.transform = `translate(${x * r * 0.55}px, ${-y * r * 0.55}px)`;
  };
  const letGo = (e) => { if (e && e.pointerId !== finger) return; finger = null; lever.x = lever.y = 0; knob.style.transform = ''; };
  stick.addEventListener('pointerdown', (e) => { if (finger !== null) return; finger = e.pointerId; stick.setPointerCapture(finger); pull(e); e.preventDefault(); });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === finger) pull(e); });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) stick.addEventListener(name, letGo);
  addEventListener('keyup', (e) => {
    held.delete(e.code); shift = e.shiftKey;
    if (e.key === 'Meta') held.clear();   // Mac は Cmd を押している間、ほかのキーを離したことを知らせてくれない
  });
  const clear = () => { held.clear(); shift = false; letGo(); };
  addEventListener('blur', clear);    // 別の画面へ移ったとき、押しっぱなし扱いにしない
  return {
    clear,
    /** 移動のキーなら覚えて true を返す */
    press(e) { shift = e.shiftKey; if (!KEYS[e.code]) return false; if (!e.repeat) held.add(e.code); return true; },
    read() {
      let x = 0, y = 0;
      for (const k of held) { x += KEYS[k][0]; y += KEYS[k][1]; }
      const len = Math.hypot(x, y);
      if (!len) return { ...lever };
      const size = shift ? 1 : 0.7;   // ななめでも速くならないよう、長さをそろえる
      return { x: x / len * size, y: y / len * size };
    },
  };
}

// ───────── 2. ぶつかるもの ─────────

/** 岩の形を上から見て、24方向それぞれの「中心からふちまでの距離」を測る。いびつな形でも沿って歩ける。 */
export function outlineOf(object) {
  const far = new Array(24).fill(0), v = new THREE.Vector3(), at = object.position;
  object.updateMatrixWorld(true);
  object.traverse((m) => {
    const p = m.visible && m.isMesh && m.geometry.attributes.position; if (!p) return;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).sub(at);
      if (v.y < 0.12) continue;       // 地面すれすれの部分はまたげる
      const k = Math.floor((Math.atan2(v.z, v.x) / Math.PI + 1) * 12) % 24;
      far[k] = Math.max(far[k], Math.hypot(v.x, v.z));
    }
  });
  return far;
}
/** 物の中心から見て、角度 a の方向のふちまでの距離 */
function edge(block, a) {
  if (!block.far) return block.r;
  const k = (a / Math.PI + 1) * 12 - 0.5, i = Math.floor(k), f = block.far;
  return lerp(f[(i + 24) % 24], f[(i + 25) % 24], k - i);
}

// ───────── 3. 移動 ─────────

/** 角度の差を -π〜π に直す（350度→10度 を「20度」と数えるため） */
export const turnBetween = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** blocks = [{x, z, r} または {x, z, far}]、area = 歩ける範囲 [左, 右, 奥, 手前] */
export function createWalker({ x, z, yaw, blocks, area }) {
  const home = { x, z, yaw };
  const me = {
    x, z, yaw, speed: 0, pace: 0,   // speed = 出そうとしている速さ / pace = 実際に進めた速さ（足の動きに使う）
    /** はじめの場所へ戻す */
    reset() { Object.assign(me, home, { speed: 0, pace: 0 }); },
    /** 今、いちばん深く何 m めりこんでいるか（0 = ぶつかっていない） */
    overlap() { let deep = 0; for (const b of blocks) { const ox = me.x - b.x, oz = me.z - b.z; deep = Math.max(deep, edge(b, Math.atan2(oz, ox)) + BODY - Math.hypot(ox, oz)); } return deep; },
    /** dt 秒だけ進める。(dx, dz) = 行きたい向き（世界の向き）、長さ 0〜1 */
    step(dt, dx, dz) {
      const want = clamp(Math.hypot(dx, dz)), goal = want < 0.08 ? 0 : want <= 0.7 ? WALK * want / 0.7 : lerp(WALK, RUN, (want - 0.7) / 0.3);
      // 速さも向きも、いきなり変えずに少しずつ近づける。1 - e^(-速さ×時間) なら、コマ数が違っても同じ動きになる
      me.speed += (goal - me.speed) * (1 - Math.exp(-(goal > me.speed ? 7 : 11) * dt));
      if (goal === 0 && me.speed < 0.03) me.speed = 0;
      if (goal) me.yaw += turnBetween(me.yaw, Math.atan2(dx, dz)) * (1 - Math.exp(-10 * dt));
      me.pace = 0; if (!me.speed || !dt) return;
      const wasX = me.x, wasZ = me.z, before = me.overlap();
      me.x += Math.sin(me.yaw) * me.speed * dt; me.z += Math.cos(me.yaw) * me.speed * dt;
      // めりこんだ分だけ外へ押し出す。正面なら止まり、ななめなら沿ってすべる
      for (let pass = 0; pass < 4; pass++) for (const b of blocks) {
        const ox = me.x - b.x, oz = me.z - b.z, d = Math.hypot(ox, oz) || 0.001, keep = edge(b, Math.atan2(oz, ox)) + BODY;
        if (d < keep) { me.x = b.x + ox / d * keep; me.z = b.z + oz / d * keep; }
      }
      me.x = clamp(me.x, area[0], area[1]); me.z = clamp(me.z, area[2], area[3]);
      // 2つの物のせまいすき間では、押し出しても片方にめりこむ。そのときは進まず、元の場所にとどまる
      const after = me.overlap(); if (after > 0.02 && after >= before) { me.x = wasX; me.z = wasZ; }
      // 実際に進めた速さ。物に押し返されて進めないとき、足だけ動くのを防ぐ
      me.pace = Math.min(me.speed, Math.hypot(me.x - wasX, me.z - wasZ) / dt);
      me.speed = Math.min(me.speed, me.pace + 0.6);
    },
  };
  return me;
}

/** カメラとキャラの間に物があるとき、どこまで近づけば見えるかを 0〜1 で返す。
 *  screens = [{x, z, r, low, high}] 高さ low〜high の円柱として調べる */
export function clearView(from, to, screens) {
  const far = from.distanceTo(to), N = Math.ceil(far / 0.15);   // 15cm ごとに調べる（荒いと、細い幹を見落とす）
  for (let i = Math.ceil(0.5 / 0.15); i <= N; i++) {
    const t = i / N, x = lerp(from.x, to.x, t), y = lerp(from.y, to.y, t), z = lerp(from.z, to.z, t);
    for (const s of screens) if (y > s.low && y < s.high && (x - s.x) ** 2 + (z - s.z) ** 2 < s.r * s.r) return (i - 1) / N;
  }
  return 1;
}
