// main.js ── 組み立て役。部品を並べて「全景」を作り、部品ごとの「作り方」も見せる。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { AIR, createSun } from './air.js';
import { createField, createStage, heightAt, soilAt } from './land.js';
import { clamp, lerp } from './wave.js';
import { createInput, createWalker, outlineOf, clearView, turnBetween } from './walk.js';

const $ = (id) => document.getElementById(id);
const phone = matchMedia('(pointer: coarse)').matches;          // 指で触る端末は軽めにする
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** ひと息つく。重い計算の合間に、画面（進み具合の棒）を描き直す時間を作る。 */
const breathe = () => new Promise((r) => setTimeout(r, 0));

// ───────── 描く道具 ─────────
function fail(why) { $('loading').firstElementChild.textContent = '3Dを表示できませんでした'; $('what').textContent = why; }
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true }); }
catch (err) { fail('このブラウザでは3D表示（WebGL）が使えないようです。別のブラウザで開いてみてください。'); throw err; }
let sharpness = Math.min(devicePixelRatio, phone ? 1.75 : 2);
renderer.setPixelRatio(sharpness);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;                          // 影は毎コマではなく、下の loop で間引いて描く
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 700);
const controls = new OrbitControls(camera, $('view'));
controls.enableDamping = true; controls.enablePan = false; controls.maxPolarAngle = Math.PI * 0.497;

// ───────── 全景 ─────────
const world = new THREE.Scene();
const sun = createSun(17, phone ? 1536 : 2048);
sun.position.add(new THREE.Vector3(0, 0, -1)); sun.target.position.set(0, 0, -1);
world.add(sun, sun.target);
const alive = [];           // 毎コマ update を呼ぶもの
const growing = [];         // 組み立ての演出で、順番に大きくなるもの
const lawns = [];           // 重いときに株の数を減らせる草
const blocks = [], screens = [];   // 歩くとぶつかるもの / カメラの視線をさえぎるもの
let hero, spell, walker;

/** 地面の高さに合わせて置く。order は組み立ての順番（秒）。 */
function put(part, x, z, { turn = 0, scale = 1, sink = 0, order = 0 } = {}) {
  const g = part.group;
  g.position.set(x, heightAt(x, z) - sink, z); g.rotation.y = turn; g.scale.setScalar(scale);
  world.add(g); alive.push(part); growing.push({ g, scale, order });
  return part;
}

const HERO = [2.4, 4.5];
const TREES = [  // [種類, x, z, 高さ, 葉の枚数, 種]
  ['oak', -2.0, -4.2, 8.1, 1500, 1], ['gold', 6.5, -8, 6.4, 900, 2], ['young', 13.4, -5.5, 6.8, 800, 3],
  ['tall', -9.6, -8, 7.2, 800, 4], ['oak', -6.6, -14, 7.0, 500, 5], ['oak', -13.5, -15, 7.5, 450, 6],
  ['tall', -3.6, -19, 7.0, 420, 7], ['oak', 1.6, -20, 6.6, 420, 8], ['tall', 4.8, -23, 6.6, 400, 9],
  ['gold', 11.5, -22, 5.6, 400, 10], ['oak', -19, -24, 8.0, 400, 11], ['young', 21, -24, 7.0, 400, 12],
  ['oak', -9, -29, 7.5, 350, 13], ['tall', 15.5, -34, 7.0, 320, 14], ['oak', 28, -36, 8.0, 320, 15],
  ['oak', -9, 40, 8.0, 350, 16], ['tall', 4, 46, 7.5, 320, 17], ['young', 15, 41, 7.0, 320, 18],   // うしろ側（振り返ったとき用）
];
const CROWN = { oak: [0.47, 0.44], gold: [0.25, 0.28], tall: [0.27, 0.27], young: [0.33, 0.45] };   // 葉のかたまりの [半径, 下の端の高さ]（木の高さとの比）
const BUSHES = [ // [x, z, 大きさ]
  [-0.9, -3.2, 0.75], [-3.2, -3.5, 0.6], [-6.4, -4.6, 1.0], [-7.7, -5.2, 0.9], [-5.1, -5.6, 0.95], [-9.2, -5.0, 0.9], [-3.9, -6.4, 0.85],
  [-11.2, -5.6, 1.1], [3.0, -8.6, 0.9], [4.3, -9.5, 1.0], [8.6, -9.4, 1.15], [9.9, -10.2, 1.0], [-1.5, -9.5, 1.0], [0.4, -10.4, 1.1],
  [14.5, -11, 1.2], [16, -10, 1.0], [-14, -9, 1.3], [-4, -12, 1.2],
];
const AMBER = ['#C98A1E', '#F0AC2E', '#FFD866'];            // 黄色い木（日かげ・中間・日なた）
const GREENS = ['#4F8F3C', '#3F7F3A', '#6FA544', '#478A45'];   // 低木の色
const ROCKS = [  // [x, z, 半分の幅, 向き, 苔, 細かさ]
  [-5.0, 4.4, 1.5, 0.3, 0.80, 1, 2], [-7.4, 6.0, 0.7, 1.4, 0.80, 0.4, 5], [1.1, -5.4, 1.1, 2.1, 0.86, 0.45, 3],
  [3.0, -6.6, 0.75, 0.6, 0.90, 0.35, 4], [-8.2, -7.2, 1.1, 4.0, 0.86, 0.35, 6], [10.8, -13, 0.9, 1.0, 0.90, 0.3, 7],
];

/** 株を置く場所を決める。手前ほど密に。土・幹・岩・キャラの上は避ける(null)。 */
function meadowArea(nearZ, farZ, bias, wide = 12) {
  const blocks = [...TREES.map(([, x, z]) => [x, z, 0.45]), ...ROCKS.map(([x, z, s]) => [x, z, s * 0.85])];
  return (rand) => {
    const z = nearZ - Math.pow(rand(), bias) * (nearZ - farZ);
    const x = 0.8 + (rand() - 0.5) * (wide + Math.max(0, 15 - z) * 1.25);
    if (soilAt(x, z) > 0.45) return null;
    return blocks.some(([bx, bz, r]) => (x - bx) ** 2 + (z - bz) ** 2 < r * r) ? null : { x, z };
  };
}
/** ある場所のまわりに、かたまって咲かせる */
const patch = (cx, cz, r) => (rand) => {
  const a = rand() * 6.283, d = Math.sqrt(rand()) * r, x = cx + Math.cos(a) * d * 1.5, z = cz + Math.sin(a) * d;
  return soilAt(x, z) > 0.4 ? null : { x, z };
};
const soilOnly = (rand) => { const x = (rand() - 0.35) * 16, z = 11 - rand() * 18; return soilAt(x, z) < 0.6 ? null : { x, z }; };

let mod = {};  // 読みこんだ部品のファイル
async function buildWorld(tell) {
  tell(0.05, '地面');
  alive.push(createField()); world.add(alive[0].group);
  await breathe(); tell(0.12, '空と雲');
  const sky = mod.sky.createSky(); world.add(sky.group); alive.push(sky);
  for (const [i, [kind, x, z, height, leaves, seed]] of TREES.entries()) {
    await breathe(); tell(0.18 + 0.3 * i / TREES.length, `木 ${i + 1} / ${TREES.length}`);
    put(mod.trees.createTree({ kind, height, leaves: phone ? Math.round(leaves * 0.8) : leaves, seed, turn: seed === 1 ? 0 : seed * 1.7, colors: kind === 'gold' ? AMBER : undefined }), x, z, { order: 1.1 + i * 0.08 });
    const y = heightAt(x, z), [wide, low] = CROWN[kind];
    blocks.push({ x, z, r: height * 0.062 });
    screens.push({ x, z, r: height * 0.055, low: -9, high: y + height * low }, { x, z, r: height * wide, low: y + height * low, high: y + height });
  }
  await breathe(); tell(0.5, '低い木');
  BUSHES.forEach(([x, z, size], i) => put(mod.trees.createBush({ seed: 30 + i, size, tint: GREENS[i % 4] }), x, z, { order: 0.9 + i * 0.05 }));
  BUSHES.forEach(([x, z, size]) => { blocks.push({ x, z, r: size * 0.7 }); screens.push({ x, z, r: size * 0.8, low: -9, high: heightAt(x, z) + size * 0.9 }); });
  for (const [i, [x, z, size, turn, moss, detail, seed]] of ROCKS.entries()) {
    await breathe(); tell(0.55 + 0.15 * i / ROCKS.length, `岩 ${i + 1} / ${ROCKS.length}`);
    put(mod.rocks.createRock({ seed, size, moss, detail, tone: 'grey' }), x, z, { turn, sink: size * 0.06, order: 0.7 + i * 0.12 });
    const far = outlineOf(world.children.at(-1)); blocks.push({ x, z, far }); screens.push({ x, z, r: Math.max(...far), low: -9, high: heightAt(x, z) + size * 0.8 });
  }
  await breathe(); tell(0.72, '草と花');
  const lawn = (part, order) => { if (part.setCount) lawns.push(part); world.add(part.group); alive.push(part); growing.push({ g: part.group, scale: 1, order, flat: true }); };
  lawn(mod.grass.createGrass({ count: phone ? 6000 : 16000, height: 0.40, area: meadowArea(12.5, -14, 1.25), ground: heightAt, seed: 1 }), 0.2);
  lawn(mod.grass.createGrass({ count: phone ? 2200 : 6000, height: 0.62, area: meadowArea(-8, -42, 1.1), ground: heightAt, seed: 2 }), 0.2);
  lawn(mod.grass.createGrass({ count: phone ? 900 : 2600, height: 0.5, area: meadowArea(38, 12, 0.8, 30), ground: heightAt, seed: 3 }), 0.2);
  // 歩いて行ける左右の野原。全景には写らないので、まばらでよい
  const sides = (rand) => { const x = (rand() < 0.55 ? 1 : -1) * (10 + rand() * 13), z = 15 - rand() * 26; return soilAt(x, z) > 0.45 ? null : { x, z }; };
  lawn(mod.grass.createGrass({ count: phone ? 1500 : 5000, height: 0.48, area: sides, ground: heightAt, seed: 5 }), 0.2);
  for (const [kind, count, x, z, r] of [['daisy', 90, 0.8, -3.0, 1.7], ['daisy', 60, -6, -2.4, 2.2], ['blue', 60, -3.8, 1.2, 1.3], ['orange', 5, -0.7, -2.2, 0.8], ['daisy', 40, -2.6, 2.4, 1.2], ['daisy', 40, 9.5, -4, 1.6]])
    lawn(mod.grass.createFlowers({ count, kind, area: patch(x, z, r), ground: heightAt, seed: count + x }), 2.0);
  lawn(mod.rocks.createPebbles({ count: 70, area: soilOnly, ground: heightAt, seed: 4 }), 0.5);
  await breathe(); tell(0.85, 'キャラクター');
  hero = put(mod.character.createCharacter(), ...HERO, { turn: -0.12, order: 2.4 });
  walker = createWalker({ x: HERO[0], z: HERO[1], yaw: -0.12, blocks, area: [-13, 15, -27, 30] });
  spell = mod.magic.createMagic({ ground: heightAt });
  spell.group.position.set(HERO[0], heightAt(...HERO), HERO[1]); world.add(spell.group); alive.push(spell);
}

// ───────── 作り方を見せる部屋 ─────────
const room = new THREE.Scene(); room.background = new THREE.Color('#1e1e1e');
room.add(createSun(9, phone ? 1024 : 2048));
const stage = createStage(7); room.add(stage.group);
const PARTS = {  // cam/look: 見る位置と見る点。make: 初めて開いたときに1回だけ作る
  meadow: { name: '全景', cam: [1.5, 2.5, 16.5], look: [0.7, 2.7, 0] },
  tree:   { name: '木', cam: [1, 5.2, 21], look: [0, 3.9, 0], make: () => mod.trees.createTree({ kind: 'oak', height: 8.5, leaves: 1500, seed: 1 }) },
  grass:  { name: '草', cam: [0, 1.7, 5.4], look: [0, 0.7, 0], cams: { 2: [1.6, 2.6, 4.9], 3: [0, 3.4, 6.6], 4: [-2, 3.2, 9.5] }, make: () => mod.grass.createGrassStudy() },
  land:   { name: '地面', cam: [1, 10.5, 20], look: [0, -0.3, 0], make: () => ({ group: new THREE.Group(), steps: stage.steps, setStep: stage.setStep, update() {} }) },
  rock:   { name: '岩', dark: 0.34, cam: [0.5, 2.7, 7.4], look: [0, 0.55, 0], make: () => mod.rocks.createRock({ seed: 1, size: 1.38, moss: 0.86 }) },
  hero:   { name: 'キャラ', dark: 0.34, cam: [0.5, 1.3, 4.6], look: [0, 0.88, 0], make: () => mod.character.createCharacter() },
  magic:  { name: '魔法', dark: 0.34, cam: [0.5, 3, 12.5], look: [0, 1.7, 0], cams: { 2: [0.5, 3.2, 17] }, make: makeMagicStudy },
  sky:    { name: '空', cam: [1, 2.2, 14], look: [0.6, 4.9, 0], bare: true, make: makeSkyStudy },
};
/** 空だけだと下が抜けて見えるので、野原を一緒に置く */
function makeSkyStudy() {
  const sky = mod.sky.createSky(), group = new THREE.Group();
  group.add(sky.group, createField().group);
  return { ...sky, group };
}
function makeMagicStudy() {
  const m = mod.magic.createMagic(), h = mod.character.createCharacter(), group = new THREE.Group();
  group.add(m.group, h.group);
  return { group, steps: m.steps, setStep: (i) => m.setStep(i), update(t, dt) { m.update(t, dt); h.update(t, dt); } };
}

let charge = -1;   // 杖を上げてから魔法が出るまでの残り秒数
/** 縦長の画面では、横がはみ出さないようにカメラを下げる倍率 */
const pullBack = () => (camera.aspect < 1 ? lerp(1.75, 1, clamp((camera.aspect - 0.45) / 0.55)) : 1);
let now = 'meadow', step = 0, near = false, walking = false, flight = null, time = 0, assembling = -1;

/** 見る点を中心にした、カメラの [角度, 水平の距離, 高さ]。まっすぐ飛ぶとキャラを突きぬけるので、回りこませるために使う */
const around = (cam, at) => [Math.atan2(cam.x - at.x, cam.z - at.z), Math.hypot(cam.x - at.x, cam.z - at.z), cam.y - at.y];
/** カメラを今の場所から目的地まで、なめらかに飛ばす */
function fly(cam, look, seconds = 1.1, wide = true) {
  const to = new THREE.Vector3(...cam), at = new THREE.Vector3(...look);
  if (wide) to.sub(at).multiplyScalar(pullBack()).add(at);
  if (calm || !seconds) { camera.position.copy(to); controls.target.copy(at); flight = null; aim(); controls.update(); return; }
  flight = { from: around(camera.position, controls.target), fromAt: controls.target.clone(), to: around(to, at), at, t: 0, seconds };
  aim();
}
function cameraFor(name) {
  const p = PARTS[name];
  if (name === 'meadow' && near) {   // キャラの正面へ回りこむ
    const { x, y, z } = hero.group.position, a = walker.yaw + 0.09;
    return [[x + Math.sin(a) * 3.1, y + 1.35, z + Math.cos(a) * 3.1], [x, y + 1.12, z]];
  }
  const cam = [...(p.cams?.[step] ?? p.cam)], look = [...p.look];
  if (name === 'meadow' && camera.aspect < 1) { cam[0] += 0.6; look[0] += 0.6; }   // 縦長では木とキャラの両方が入るように寄せる
  return [cam, look];
}

function open(name, at) {
  if (walking) stopWalk(false);
  if (!PARTS[name]) name = 'meadow';
  const jump = name !== now, p = PARTS[name];
  if (PARTS[now].it) room.remove(PARTS[now].it.group);
  now = name;
  const study = name !== 'meadow';
  if (study) {
    p.it ??= p.make();
    room.add(p.it.group);
    stage.group.visible = !p.bare; stage.dim(p.dark ?? 1); if (name !== 'land') stage.setStep(4);
    $('dots').innerHTML = p.it.steps.map((s, i) => `<button data-i="${i}" aria-label="手順 ${i + 1}"></button>`).join('');
    go(at ?? 0, false);
  }
  AIR.uFog.value = study ? 0 : 0.0085;
  controls.maxPolarAngle = Math.PI * (p.bare ? 0.64 : 0.497);       // 空だけは見上げられるようにする
  aim();
  document.body.classList.toggle('study', study); $('lesson').hidden = !study; $('acts').hidden = study;
  document.querySelectorAll('#parts button').forEach((b) => { b.setAttribute('aria-current', b.dataset.p === name); if (b.dataset.p === name) b.scrollIntoView({ block: 'nearest', inline: 'center' }); });
  if (location.hash.slice(1) !== name) history.replaceState(null, '', '#' + name);
  resize(); if (jump || at === undefined) fly(...cameraFor(name), jump ? 0 : 1);
}
function go(i, move = true) {
  const p = PARTS[now], list = p.it.steps; step = clamp(i, 0, list.length - 1);
  p.it.setStep(step);
  const s = list[step];
  $('file').textContent = s.file; $('code').textContent = s.code; $('title').textContent = s.title; $('note').textContent = s.note;
  $('prev').disabled = step === 0; $('next').disabled = step === list.length - 1;
  $('dots').childNodes.forEach((d, k) => (k === step ? d.setAttribute('aria-current', 'step') : d.removeAttribute('aria-current')));
  if (move && p.cams) fly(...cameraFor(now));
}

/** 全景では、うしろへ回ると木の中に入ってしまうので、左右の見回せる角度を限る */
function aim() {
  const free = now !== 'meadow' || near || walking || flight;        // 飛んでいる間は制限しない（途中で急に飛ぶのを防ぐ）
  controls.minPolarAngle = walking ? Math.PI * 0.33 : 0;             // 歩くとき、真上から葉の中に入らないようにする
  controls.maxDistance = flight ? Infinity : walking ? 6.5 : (now === 'meadow' ? 19 : 34) * pullBack();
  controls.minAzimuthAngle = free ? -Infinity : -1.2; controls.maxAzimuthAngle = free ? Infinity : 1.2;
}
/** 説明文を下に置く画面か（style.css の条件と同じ） */
const stacked = matchMedia('(max-width: 760px), (orientation: portrait) and (max-width: 1000px)');

function resize() {
  const w = innerWidth, h = innerHeight, turned = (camera.aspect < 1) !== (w / h < 1);
  renderer.setSize(w, h, false); camera.aspect = w / h;
  controls.minDistance = now === 'meadow' ? 2 : now === 'rock' ? 3.5 : 1.6; aim();
  // 作り方を見るときは、文字と重ならないようにモデルを右（スマホでは上）へずらす
  const study = now !== 'meadow';
  if (!study) camera.setViewOffset(w, h, 0, h * 0.05, w, h);          // 下のボタンの分だけ景色を上げる
  else if (!stacked.matches) camera.setViewOffset(w, h, -w * 0.20, 0, w, h);
  else camera.setViewOffset(w, h, 0, h * 0.17, w, h);
  camera.updateProjectionMatrix();
  if (turned && window.ready && !walking) fly(...cameraFor(now), 0);     // 画面の縦横が入れ替わったら、構図を取り直す
}

/** 組み立ての演出: 部品を順番に、少し行きすぎてから元の大きさに戻す */
function assemble(t) {
  let busy = false; spell.group.visible = t > 3;
  for (const { g, scale, order, flat } of growing) {
    const k = clamp((t - order) / 0.75); if (k < 1) busy = true;
    const e = k <= 0 ? 0.0001 : 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2;
    g.visible = k > 0;
    if (flat) g.scale.set(1, Math.max(e, 0.0001), 1); else g.scale.setScalar(scale * Math.max(e, 0.0001));
  }
  return busy;
}

// ───────── 歩く ─────────
const input = createInput($('stick'));
const SHOULDER = 1.2;              // カメラが見る高さ（足もとから何 m か）
let resting = 9, frozen = 0, castLeft = 0, boom = 1;
//  resting = 最後に見回してからの秒数 / frozen = 魔法で足を止める残り秒数 / castLeft = 魔法が出ている残り秒数 / boom = カメラを近づける割合

function startWalk() {
  if (walking || now !== 'meadow') return;
  walking = true; near = false; resting = 9; boom = 1;
  if (assembling >= 0) { assemble(99); assembling = -1; }            // 組み立ての途中なら、すぐ完成させる
  showButtons();
  // 今見ている向きのまま、キャラのうしろへ近づく
  const at = hero.group.position, a = controls.getAzimuthalAngle();
  fly([at.x + Math.sin(a) * 4.8, at.y + 1.95, at.z + Math.cos(a) * 4.8], [at.x, at.y + SHOULDER, at.z], 1.2, false);
}
function stopWalk(move = true) {
  walking = false; input.clear(); hero.walk(0); walker.speed = 0;
  // 全景に写らない所まで行っていたら、はじめの場所へ戻す
  settle(); const home = !inView(); if (home) { walker.reset(); settle(); }
  showButtons();
  // 場所が変わるときは、長く飛ぶと木の中を通るので、場面を切りかえて明るくしていく
  if (move) fly(...cameraFor('meadow'), home ? 0 : 1.6);
  if (move && home) $('view').animate([{ opacity: 0 }, { opacity: 1 }], 500);
}
/** 全景のカメラから見て、キャラが画面の中ほどに入り、木などに隠れないか（スマホとパソコンで写る広さが違うので、実際に映して調べる） */
function inView() {
  const { x, y, z } = hero.group.position; if (z > 9 || z < -7) return false;
  const [cam, look] = cameraFor('meadow'), at = new THREE.Vector3(...look), eye = camera.clone();
  eye.position.set(...cam).sub(at).multiplyScalar(pullBack()).add(at); eye.lookAt(at); eye.updateMatrixWorld();
  const p = new THREE.Vector3(x, y + 0.8, z).project(eye);          // 画面の端が ±1 になる座標
  return Math.abs(p.x) < 0.85 && Math.abs(p.y) < 0.85 && clearView(new THREE.Vector3(x, y + SHOULDER, z), eye.position, screens) === 1;
}
/** 計算した位置と向きを、キャラ・魔法・草に伝える */
function settle() {
  const { x, z, yaw } = walker, y = heightAt(x, z);
  hero.group.position.set(x, y, z); hero.group.rotation.y = yaw;
  if (castLeft <= 0) spell.group.position.set(x, y, z);              // 魔法は、出した場所に残す
}
function showButtons() {
  document.body.classList.toggle('walking', walking);
  $('walk').textContent = walking ? 'やめる' : '歩く';
  for (const id of ['near', 'again']) walking ? $(id).setAttribute('aria-hidden', true) : $(id).removeAttribute('aria-hidden');
  $('near').setAttribute('aria-pressed', near); $('near').textContent = near ? '全体を見る' : '近くで見る';
  $('stick').hidden = !(walking && phone);
  $('tips').hidden = !walking; $('tips').style.opacity = 1;
  $('tips').textContent = phone ? '左の丸で歩く　画面をなぞると見回す' : 'WASD か矢印キーで歩く　Shift で走る　ドラッグで見回す';
  aim(); resize();
}
function walk(dt) {
  const { x: right, y: ahead } = input.read(), a = controls.getAzimuthalAngle();
  resting += dt;
  const go = frozen > 0 ? 0 : 1, was = hero.group.position.clone();
  // 「画面の奥」がどの方角かは、カメラの向き a で決まる
  walker.step(dt, (right * Math.cos(a) - ahead * Math.sin(a)) * go, (-right * Math.sin(a) - ahead * Math.cos(a)) * go);
  settle(); hero.walk(walker.pace);
  if (walker.speed > 1) $('tips').style.opacity = 0;                 // 歩けたら説明は消す
  // キャラが動いた分だけ、カメラも同じだけ動かす
  const moved = hero.group.position.clone().sub(was);
  for (const v of flight ? [camera.position, controls.target, flight.fromAt, flight.at] : [camera.position, controls.target]) v.add(moved);
  // 自分で見回していないときは、ゆっくりうしろへ回りこむ。
  // 真横や手前へ進むときは回さない（回すと「横」の向きも変わり続けて、円をえがいてしまう）
  if (!calm && !flight && resting > 1.2 && walker.speed > 0.5) {
    const turn = Math.sin(turnBetween(a, walker.yaw + Math.PI)) * 0.9 * dt * Math.min(1, walker.speed / 1.7) * Math.max(0, ahead) / (Math.hypot(right, ahead) || 1);
    camera.position.sub(controls.target).applyAxisAngle(camera.up, turn).add(controls.target);
  }
}
/** 影の範囲をキャラの周りへ動かす。影の1粒ぶんずつ動かすと、ふちがちらつかない */
const sunX = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sun.position.clone().sub(sun.target.position)).normalize();
const sunFrom = sun.position.clone().sub(sun.target.position), sunY = sunFrom.clone().normalize().cross(sunX), middle = new THREE.Vector3(0, 0, -1);
function moveSun() {
  const c = walking || near ? hero.group.position : middle, grain = 34 / sun.shadow.mapSize.x, spot = sun.target.position.copy(c);
  for (const side of [sunX, sunY]) { const d = c.dot(side); spot.addScaledVector(side, Math.round(d / grain) * grain - d); }
  sun.position.copy(spot).add(sunFrom);
}
/** 木や岩がキャラを隠すときだけ、カメラを一時的に近づけて描く（見回しの計算には影響させない） */
const seat = new THREE.Vector3();
function duck(dt) {
  seat.copy(camera.position);
  // 近づくのは 2.6m まで。それより手前の木や岩は、uPeek ののぞき穴で透かす
  const open = Math.max(clearView(controls.target, seat, screens), Math.min(1, 2.6 / seat.distanceTo(controls.target)));
  boom += (open - boom) * (1 - Math.exp(-(open < boom ? 14 : 2.5) * dt));
  camera.position.lerpVectors(controls.target, seat, boom);
  camera.position.y = Math.max(camera.position.y, heightAt(camera.position.x, camera.position.z) + 0.35);
}

let last = 0, frames = 0, slow = 0, thin = 1;
function loop(ms) {
  const dt = Math.min((ms - last) / 1000 || 0, 0.1); last = ms; time += dt; frames++;
  tick(dt);
  // 重い端末では、少しずつ画面の細かさを下げて滑らかさを優先する
  slow = lerp(slow, dt, 0.05);
  if (frames > 90 && slow > 0.034 && thin > 0.45) {
    thin *= 0.8; lawns.forEach((g) => g.setCount(Math.round(g.full * thin)));            // まず草を間引く
    if (sharpness > 0.8) { sharpness *= 0.88; renderer.setPixelRatio(sharpness); resize(); }  // 次に画面の細かさを下げる
    frames = 0;
  }
}
function tick(dt) {
  AIR.uTime.value = time; AIR.uWind.value = calm ? 0.25 : 1;
  if (flight) {
    flight.t = Math.min(1, flight.t + dt / flight.seconds);
    const e = flight.t * flight.t * (3 - 2 * flight.t);
    const { from, to } = flight, a = from[0] + turnBetween(from[0], to[0]) * e, far = lerp(from[1], to[1], e);
    controls.target.lerpVectors(flight.fromAt, flight.at, e);
    camera.position.set(Math.sin(a) * far, lerp(from[2], to[2], e), Math.cos(a) * far).add(controls.target);
    if (flight.t === 1) { flight = null; aim(); }
  }
  if (walking) walk(dt);
  castLeft -= dt; frozen -= dt;
  controls.update();
  if (charge > 0 && (charge -= dt) <= 0) { spell.burst(); castLeft = 4; }
  if (assembling >= 0) { assembling += dt; if (!assemble(assembling)) assembling = -1; }
  if (now === 'meadow') { for (const a of alive) a.update?.(time, dt); }
  else PARTS[now].it.update?.(time, dt);
  if (now === 'meadow') { AIR.uHero.value.copy(hero.group.position); moveSun(); } else AIR.uHero.value.y = -99;
  if (frames % 2 === 0) renderer.shadowMap.needsUpdate = true;
  if (walking && !flight) duck(dt);
  const peek = AIR.uPeek.value;                                      // 手前の木を透かすため、カメラから見たキャラの位置を伝える
  if (now === 'meadow' && (walking || near)) {
    camera.updateMatrixWorld(); const p = hero.group.position.clone(); p.y += 0.85; p.applyMatrix4(camera.matrixWorldInverse);
    peek.set(p.x, p.y, p.z, Math.min(1, peek.w + dt * 2));
  } else peek.w = 0;
  renderer.render(now === 'meadow' ? world : room, camera);
  if (walking && !flight) camera.position.copy(seat);
}

// ───────── ボタン ─────────
$('parts').innerHTML = Object.entries(PARTS).map(([k, p]) => `<button data-p="${k}">${p.name}</button>`).join('');
$('parts').onclick = (e) => { const p = e.target.dataset.p; if (p) open(p); };
$('dots').onclick = (e) => { const i = e.target.dataset.i; if (i) go(+i); };
$('prev').onclick = () => go(step - 1);
$('next').onclick = () => go(step + 1);
$('walk').onclick = () => { $('walk').blur(); walking ? stopWalk() : startWalk(); };
$('cast').onclick = () => { castLeft = 0; settle(); hero.cast(); charge = 0.45; frozen = 1.3; };   // 出す間は足を止める
$('near').onclick = () => { near = !near; showButtons(); fly(...cameraFor('meadow'), 1.6); };
$('again').onclick = () => {
  charge = -1; spell.setStep(-1);                 // 出ている魔法は消しておく
  walker.reset(); castLeft = 0; settle();
  if (!calm) assembling = 0;
  if (near) $('near').click(); else fly(...cameraFor('meadow'));
};
addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || !window.ready) return;
  if (now === 'meadow') { if (input.press(e)) { if (!e.repeat) startWalk(); e.preventDefault(); } return; }      // 全景でキーを押したら、そのまま歩き出す
  if (!e.shiftKey) { if (e.key === 'ArrowRight') go(step + 1); if (e.key === 'ArrowLeft') go(step - 1); }
});
addEventListener('hashchange', () => open(location.hash.slice(1) || 'meadow'));
addEventListener('resize', resize);
controls.addEventListener('start', () => { resting = -999; if (flight && now !== 'meadow') { flight = null; aim(); } });
// Shift を押しながらのドラッグは、部品集の決まりでは「平行移動」になる。走りながらでも見回せるように入れかえる
addEventListener('pointerdown', (e) => { controls.mouseButtons.LEFT = e.shiftKey || e.ctrlKey || e.metaKey ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE; }, true);
controls.addEventListener('end', () => { resting = 0; });

// ───────── はじまり ─────────
async function start() {
  const tell = (k, text) => { $('bar').firstElementChild.style.width = `${Math.round(k * 100)}%`; $('what').textContent = text; };
  try {
    const names = ['trees', 'grass', 'rocks', 'character', 'sky', 'magic'];
    await Promise.all(names.map(async (n) => { mod[n] = await import(`./${n}.js`); }));
    await buildWorld(tell);
  } catch (err) {
    console.error(err); fail(String(err.message ?? err)); return;
  }
  const kept = window.claude?.hot?.data ?? {};
  $('parts').hidden = false; window.claude?.hot?.snapshot?.(() => ({ now, step, walking, x: walker.x, z: walker.z, yaw: walker.yaw }));
  open(kept.now ?? (location.hash.slice(1) || 'meadow'), kept.step);
  fly(...cameraFor(now), 0);
  if (kept.walking) { Object.assign(walker, { x: kept.x, z: kept.z, yaw: kept.yaw }); settle(); startWalk(); }   // ページが更新されても、歩いていた場所から続ける
  await breathe(); tell(1, '完成'); $('loading').classList.add('done');
  if (!calm && !walking) { assembling = 0; assemble(0); }
  // 確認用: 自動のコマ送りを止め、決まった秒数だけ進めて描く
  window.meadow = { open, go, fly, walker, camera, controls, blocks, info: () => renderer.info.render, press: (id) => $(id).click(),
    advance(sec) { renderer.setAnimationLoop(null); for (let s = 0; s < sec; s += 1 / 30) { time += 1 / 30; frames++; if (s + 1 / 30 >= sec) tick(1 / 30); else { step30(); } } } };
  renderer.setAnimationLoop(loop);
  window.ready = true;
}
/** 描かずに1コマだけ進める（確認用） */
function step30() { const r = renderer.render; renderer.render = () => {}; tick(1 / 30); renderer.render = r; }
start();
