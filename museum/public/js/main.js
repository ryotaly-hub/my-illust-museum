// 美術館の組み立てと描画。
// 確認用の URL: ?view=entrance|room1〜4|court|small|michan|annex|art でその地点に立つ。?perf で重さの目安を出す。
// ?works=数 で、飾る絵の数を変える（仮の絵をくり返す）。?roses=数 で、どの見本の絵にも花を置いておく。

import * as THREE from 'three';
import { loadMuseum, loadOutside, loadCat } from './loader.js';
import { hangArtworks, loadFont } from './artworks.js';
import { createCat, belowPortrait } from './cat.js';
import { furnish, SIGNS } from './furnish.js';
import { createRoses } from './roses.js';
import { planRooms, tour, roomAt, roomSteps } from './rooms.js';
import { createControls } from './controls.js';
import { createQuality } from './quality.js';
import { stepWalker, inputDir, steer } from './walker.js';
import { standAt, aimFrom, freeView, facing, pick, onWall } from './viewing.js';
import { findPath, createAutoWalk } from './route.js';
import { createCaption } from './caption.js';
import { createMap } from './map.js';
import { createEyes, createSpinner, TURNS } from './eyes.js';
import { exhibits, send } from './api.js';
import { opening, DURATION } from './opening.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const params = new URLSearchParams(location.search);
const canvas = $('view');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// AgX の仕上げに、少しだけ濃淡と鮮やかさを足す（Blender の「Medium High Contrast」に近い見た目）
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
    vec3 c = pow(AgXToneMapping(color), vec3(1.10)) * 1.07;
    return clamp(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.10), 0.0, 1.0);
  }`);

const STICK_TURN = 1.4; // スティックを真横に倒しきったときの、向きを変える速さ（ラジアン／秒）
const ENTERED = 'museum-entered'; // 同じタブで入館したことがある印
const SAMPLE_COUNT = 28; // サーバーがないときは、6 点の見本をくり返して、増築を除く全部の部屋を埋める

function show(state, message = '') {
  if (root.dataset.state === 'error') return; // やり直しのボタンを、あとから終わった準備で消さない
  root.dataset.state = state;
  $('message').textContent = message;
}

const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
if (!gl) {
  show('unsupported', 'お使いのブラウザでは3Dを表示できません。別のブラウザか、新しい機種でお試しください。');
} else {
  start(gl).catch((err) => {
    console.error(err);
    show('error', '美術館を読み込めませんでした。通信の状態を確かめて、もう一度お試しください。');
  });
}

async function start(context) {
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.toneMapping = THREE.CustomToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 200);
  camera.rotation.order = 'YXZ';

  canvas.addEventListener('webglcontextlost', () => {
    renderer.setAnimationLoop(null);
    show('error', '表示が途切れました。もう一度読み込んでください。');
  });

  const json = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  };
  const layout = await json('models/layout.json');
  renderer.toneMappingExposure = layout.exposure;
  scene.background = new THREE.Color(0.88, 0.98, 1.15);
  const quality = createQuality(Math.min(2, devicePixelRatio));
  function resize() {
    renderer.setPixelRatio(quality.ratio);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = camera.aspect < 1 ? 76 : layout.fov; // 縦長の画面では、横が狭くなりすぎないように広げる
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  // 先に外観を出し、眺めている間に館内を読み込む。外観が読めないときは、玄関から始める
  const bar = (p) => { $('bar').style.width = `${p * 100}%`; };
  const optional = (loading) => loading.catch((err) => { console.warn(err); return null; });
  const [outside, greeter] = params.has('view') || stored(ENTERED) ? []
    : await Promise.all([optional(loadOutside(renderer, bar)), optional(loadCat())]);
  if (context.isContextLost()) return;
  const intro = outside && createOpening({ renderer, scene, camera, outside, greeter, layout, onTick: (dt) => { if (quality.tick(dt)) resize(); } });

  const [{ group, frame, env, addAnnexes }, { live, sample, works: shown, artist, rose }, pet] = await Promise.all([
    loadMuseum(renderer, layout, intro ? intro.progress : bar),
    exhibits({ sample: params.has('works') }),
    optional(loadCat()), // 猫がいなくても、見学はできる
  ]);
  const count = live && !sample ? shown.length : params.has('works') ? Math.min(200, Math.max(0, Math.floor(Number(params.get('works'))) || 0)) : SAMPLE_COUNT;
  const works = [...Array.from({ length: count }, (_, i) => shown[i % shown.length]), artist];
  const plan = planRooms(layout, count);
  const { colliders } = plan;
  const slots = [...plan.slots.slice(0, count), layout.portrait]; // works と同じ順。最後がみっちゃんの紹介
  addAnnexes(plan.annexes);
  await loadFont([...works.map((w) => w.title), artist.note, ...Object.values(SIGNS)].join(''));
  const hung = hangArtworks(works, slots, frame, env);
  // 花は 1 人 1 輪。見本の絵に贈った花は、この画面の中だけのもの
  const gifts = {
    counts: works.map((w) => (sample ? Math.floor(Number(params.get('roses'))) || 0 : w.roses ?? 0)),
    mine: sample ? -1 : works.findIndex((w) => w.id && w.id === rose),
  };
  const roses = createRoses(frame.getObjectByName('rose'), slots, hung.sizes, gifts.counts.slice(0, count), env);
  const inside = new THREE.Group();
  inside.add(group, hung.group, roses.group, furnish(layout, plan, tour(layout, plan), frame, env, count));
  const cat = pet && createCat(pet, layout.cat, env[layout.cat.room]);
  if (cat) {
    inside.add(cat.root);
    const size = hung.sizes.at(-1);
    size.below = belowPortrait(layout.portrait, size.h); // 肖像の前に立ったとき、猫まで見える所に立つ
  }
  const portrait = works.length - 1;
  const eyes = artist.eyes && await createEyes(artist, layout.portrait, hung.sizes[portrait])
    .catch((err) => { console.warn(err); return null; }); // 瞳がなくても、見学はできる
  if (eyes) inside.add(eyes.root);
  if (context.isContextLost()) return; // 読み込み中に失われた。エラーの画面を出したままにする

  const from = layout.views[params.get('view')] ?? layout.spawn;
  let pos = { x: from.x, z: from.z };
  let room = roomAt(plan, pos);
  const focus = (name) => {
    const steps = roomSteps(plan, name);
    cat?.focus(steps.get(layout.cat.room));
    roses.focus(steps);
    return hung.focus(steps);
  };
  await focus(room);
  if (context.isContextLost()) return;
  if (intro) {
    await intro.play(inside, ['front_door', 'front_handle'].map((n) => group.getObjectByName(n)));
    if (context.isContextLost()) return;
  }
  scene.add(inside);
  const controls = createControls(canvas, { stickEl: $('stick') });
  controls.yaw = from.yaw;
  controls.pitch = from.pitch ?? 0;

  // 絵を見る：押すと正面まで歩き、解説を出す。その絵をもう一度押すと拡大する
  const auto = createAutoWalk();
  let turnedAt = -Infinity;
  let guide = -1; // 解説の「前の絵」「次の絵」で向かっている絵。着く前から解説を出し、続けて押せるようにする
  function visit(i, jump = calm) {
    const view = freeView(innerWidth, innerHeight, camera.fov);
    const end = standAt(slots[i], hung.sizes[i], view, layout.eye);
    const path = findPath(pos, end, colliders);
    if (!path) return;
    end.yaw = aimFrom(slots[i], path.at(-1), view); // ベンチなどでふさがっていると、少しずれた所に立つ
    controls.release();
    guide = -1;
    if (!jump) {
      auto.go(path, end, colliders);
      return;
    }
    auto.cancel();
    pos = path.at(-1);
    velocity.x = velocity.z = 0;
    controls.yaw = end.yaw;
    controls.pitch = end.pitch;
  }
  // 絵の前に立ったまま、額の下に置いた花へ目を落とす
  function lookDown(i) {
    const view = freeView(innerWidth, innerHeight, camera.fov);
    const away = Math.max(0.5, Math.hypot(pos.x - slots[i].x, pos.z - slots[i].z));
    const pitch = Math.atan((0.5 - layout.eye) / away) + Math.atan((view.top - view.bottom) * Math.tan((view.fov * Math.PI) / 360));
    controls.release();
    guide = i;
    if (calm) controls.pitch = pitch;
    else auto.go([{ ...pos }], { yaw: aimFrom(slots[i], pos, view), pitch });
  }
  // 初めて絵の前に立ち止まると、明かりが落ち、白い紙に絵が描かれていく
  const drawn = new Set();
  let still = 0;    // 絵の前で止まっている秒数
  let stage = null; // 描いている間 { i, t, sketch }
  function finishDrawing() {
    stage?.sketch?.finish();
    stage = null;
    root.classList.remove('dark', 'drawing');
  }
  function drawArtwork(dt) {
    const i = caption.shown;
    const waiting = !calm && i >= 0 && i < count && !drawn.has(i) && !auto.active && !controls.paused && Math.hypot(velocity.x, velocity.z) < 0.2;
    still = waiting ? still + dt : 0;
    if (still > 0.3 && hung.sharp(i)) {
      finishDrawing();
      drawn.add(i);
      stage = { i, t: 0, sketch: null };
      root.classList.add('dark', 'drawing');
    }
    if (!stage) return;
    stage.t += dt;
    if (stage.t < 0.4) return;
    if (!stage.sketch) {
      if (!hung.sharp(stage.i)) { finishDrawing(); return; } // 暗くなる間に、離れた部屋へ移った
      stage.sketch = hung.sketch(stage.i);
      root.classList.remove('dark');
    }
    if (stage.t > 0.75 && !stage.sketch.update(dt)) finishDrawing();
  }
  const caption = createCaption(works, gifts, {
    onVisit: (i) => {
      visit(i);
      guide = i;
      turnedAt = performance.now();
    },
    onTurn: (i) => {
      drawn.add(i);
      visit(i, true);
    },
    onGive: async (i) => {
      if (!sample) await send('PUT', 'rose', { work: works[i].id });
      if (gifts.mine >= 0) roses.set(gifts.mine, --gifts.counts[gifts.mine]);
      gifts.mine = i;
      roses.set(i, ++gifts.counts[i], !calm);
      roses.focus(roomSteps(plan, room));
      if (caption.shown === i) lookDown(i);
      return sample ? '見本の絵なので、この花は記録に残りません。' : 'お気に入りの1輪を贈りました。';
    },
    onZoom: (open) => {
      if (open) {
        drawn.add(caption.shown); // 大きく見たあとで、白紙に戻さない
        finishDrawing();
      }
      controls.release();
      controls.paused = open;
    },
  });
  let width = innerWidth;
  addEventListener('resize', () => { // 画面を回したら、絵が収まる所に立ち直す
    if (innerWidth === width) return; // スマホのアドレスバーが出入りしただけ
    width = innerWidth;
    if (caption.shown >= 0) visit(caption.shown, !auto.active);
  });
  let moving = false; // 館内図で部屋を移っている間
  createMap(layout, plan, {
    onOpen: () => {
      auto.cancel();
      controls.release();
      controls.paused = true;
      return { pos, yaw: controls.yaw, room };
    },
    onClose: () => { controls.paused = moving; },
    onGo: async ({ name, view }) => {
      moving = controls.paused = true;
      $('light').classList.add('on');
      const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
      const ready = focus(name);
      await wait(300);
      await Promise.race([ready, wait(2000)]); // 絵の読み込みが遅いときは、待たずに移る
      auto.cancel();
      pos = { x: view.x, z: view.z };
      room = name;
      velocity.x = velocity.z = 0;
      controls.yaw = view.yaw;
      controls.pitch = view.pitch ?? 0;
      root.classList.add('walked');
      $('light').classList.remove('on');
      await wait(300); // 続けて押した分で歩き出さない
      moving = false;
      controls.paused = $('map').open;
    },
  });
  $('leave').addEventListener('click', () => {
    store(ENTERED, '');
    params.delete('view');
    location.replace(`${location.pathname}?${params}`);
  });
  controls.onInput = () => auto.cancel();
  // 画面の (x, y) が指す向き
  const ray = (x, y) => new THREE.Vector3((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(camera).sub(camera.position);
  controls.onTap = (x, y) => {
    if (performance.now() - turnedAt < 600) return; // 解説の長さが変わってボタンが動き、続けて押した分が館内に当たった
    const hit = pick(camera.position, ray(x, y), slots, hung.sizes, colliders);
    if (!hit) return;
    if (stage && hit.work === stage.i) finishDrawing(); // 待たずに、すぐ描き上げる
    else if (hit.work === caption.shown && !auto.active) caption.open(hit.work);
    else if ('work' in hit) visit(hit.work);
    else {
      const path = findPath(pos, hit.floor, colliders);
      guide = -1;
      if (path) auto.go(path, {}, colliders);
    }
  };

  // 肖像の目：カーソルや指を追う。正面に立って顔の前で続けて回すと、目を回してログインの画面を出す
  let pointer = null;
  const spinner = createSpinner();
  const login = $('login');
  const onPortrait = (x, y) => { // 正面に立っているときの、肖像の上の位置。外れていれば null
    if (!eyes || eyes.dizzy || controls.paused || auto.active || caption.shown !== portrait) return null;
    const p = onWall(camera.position, ray(x, y), layout.portrait);
    const { w, h } = hung.sizes[portrait];
    return p && Math.abs(p.x) < w / 2 && Math.abs(p.y) < h / 2 ? p : null;
  };
  controls.grabs = (x, y) => !!onPortrait(x, y);
  const follow = (e) => {
    if ($('stick').contains(e.target)) return; // 歩いている指は追わない
    pointer = { x: e.clientX, y: e.clientY };
    const p = onPortrait(pointer.x, pointer.y);
    if (!p) return;
    spinner.add(p.x - eyes.center.x, p.y - eyes.center.y, e.timeStamp);
    if (spinner.turns < TURNS) return;
    eyes.dizzy = true;
    controls.release();
    controls.paused = true;
    const known = fetch('api/admin').then((r) => r.ok, () => false); // 前のログインが続いていれば、聞かずに通す
    setTimeout(async () => { if (await known) location.href = 'admin'; else login.showModal(); }, calm ? 0 : 1300);
  };
  addEventListener('pointerdown', follow);
  addEventListener('pointermove', follow);
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, (e) => { if (e.pointerType !== 'mouse') pointer = null; });
  root.addEventListener('pointerleave', () => { pointer = null; });
  login.addEventListener('close', () => {
    $('login-form').reset();
    $('login-message').textContent = '';
    spinner.reset();
    eyes.dizzy = false;
    controls.paused = false;
  });
  $('login-close').addEventListener('click', () => login.close());
  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = $('login-password').value;
    $('login-form').reset();
    $('login-message').textContent = '確かめています…';
    try {
      await send('POST', 'login', { password });
      location.href = 'admin';
    } catch (err) {
      $('login-message').textContent = live ? err.message : 'ここは見本の美術館なので、ログインできません。';
    }
  });
  // 瞳の見る先。カーソルも指もなければ、見ている人のほうを向く
  const gaze = () => {
    const p = pointer && onWall(camera.position, ray(pointer.x, pointer.y), layout.portrait);
    if (p) return p;
    const dx = camera.position.x - layout.portrait.x;
    const dz = camera.position.z - layout.portrait.z;
    const [nx, nz] = [Math.sin(layout.portrait.yaw), Math.cos(layout.portrait.yaw)];
    const k = 0.12 / Math.max(0.3, dx * nx + dz * nz); // 正面からずれているほど、瞳が寄る
    return { x: eyes.center.x + (dx * nz - dz * nx) * k, y: eyes.center.y + (camera.position.y - layout.portrait.y) * k };
  };

  const perf = params.has('perf') ? createPerf(renderer) : null;
  const velocity = { x: 0, z: 0 };
  let spin = 0; // スティックで向きを変えている速さ
  let last = performance.now();
  let steps = 0;

  function draw(now) {
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    const ease = 1 - Math.exp(-Math.min(dt, 0.1) * 10); // 動き出しと止まるときをなめらかに
    spin = auto.active ? 0 : spin + (steer(controls.stick).turn * STICK_TURN - spin) * ease;
    controls.yaw -= spin * Math.min(dt, 0.1);
    let want = inputDir(controls.keys, controls.stick, controls.yaw);
    if (auto.active) {
      const s = auto.step(pos, controls.yaw, controls.pitch, Math.min(dt, 0.1));
      want = s.dir;
      controls.yaw = s.yaw;
      controls.pitch = s.pitch;
    }
    velocity.x += (want.x - velocity.x) * ease;
    velocity.z += (want.z - velocity.z) * ease;
    const next = stepWalker(pos, velocity, dt, colliders);
    const moved = Math.hypot(next.x - pos.x, next.z - pos.z);
    pos = next;
    steps += moved;
    const here = roomAt(plan, pos, room);
    if (here !== room) {
      room = here;
      focus(room);
    }
    if (steps > 1.5) root.classList.add('walked');
    const bob = calm ? 0 : Math.sin(steps * 4.2) * 0.012 * Math.min(1, Math.hypot(velocity.x, velocity.z));
    camera.position.set(pos.x, layout.eye + bob, pos.z);
    camera.rotation.set(controls.pitch, controls.yaw, 0);
    // 自動で歩いている間は、通りすがりの絵の解説を出さない
    caption.show(auto.active ? guide : facing(pos, controls.yaw, slots, caption.shown, colliders));
    drawArtwork(Math.min(dt, 0.1));
    if (caption.shown >= 0) root.classList.add('walked'); // 絵の前まで来られたら、操作の案内は消す
    if (cat?.root.visible && !calm) cat.update(now / 1000, Math.min(dt, 0.1), camera.position);
    roses.update(Math.min(dt, 0.1));
    if (eyes) {
      eyes.root.visible = hung.shows(portrait);
      if (eyes.root.visible) eyes.update(Math.min(dt, 0.1), gaze(), spinner.turns);
    }
    renderer.render(scene, camera);
    if (quality.tick(dt)) resize();
    perf?.(dt, quality.ratio, pos, controls.yaw);
  }
  draw(last);
  show('ready');
  store(ENTERED, '1');
  renderer.setAnimationLoop(draw);
}

// 保存が禁止されている設定でも、ふつうに見られるようにする
function stored(key) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}
function store(key, value) {
  try { sessionStorage.setItem(key, value); } catch { /* 次もオープニングから始まるだけ */ }
}

// 外観を見せて待ち、「入館する」で玄関まで歩く
function createOpening({ renderer, scene, camera, outside, greeter, layout, onTick }) {
  const enter = $('enter');
  // 扉の右で迎える黒猫。外観といっしょに捨てる。tint は、映り込む空の青で紺色に見えるのを打ち消す
  const cat = greeter && createCat(greeter, layout.doorCat, outside.env.yard, { light: 1.3, tint: 0xffb878, greets: true });
  if (cat) {
    outside.group.add(cat.root);
    cat.focus(1);
  }
  const render = (now, dt) => {
    if (cat && !calm) cat.update(now / 1000, Math.min(dt, 0.1), camera.position);
    renderer.render(scene, camera);
  };
  const look = (v) => {
    camera.position.set(v.x, layout.eye, v.z);
    camera.rotation.set(v.pitch ?? 0, v.yaw, 0);
    renderer.toneMappingExposure = layout.exposure * v.bright;
  };
  const start = opening(0, outside.view, layout.spawn);
  scene.add(outside.group);
  look(start);
  let before = performance.now();
  renderer.setAnimationLoop((now) => {
    render(now, Math.max(0, (now - before) / 1000));
    before = now;
  });
  show('outside');

  let loaded = 0;
  let waiting = false;
  const label = () => { if (waiting) enter.textContent = `準備しています… ${Math.floor(loaded * 100)}%`; };
  const pressed = new Promise((resolve) => {
    enter.addEventListener('click', () => {
      waiting = true;
      enter.disabled = true;
      label();
      resolve();
    }, { once: true });
  });

  return {
    progress(p) { loaded = p; label(); },
    // innerDoor … 館内側から見た扉。外の扉が開いて見えるので、着くまで隠す
    async play(inside, innerDoor) {
      for (const o of innerDoor) o.visible = false;
      await renderer.compileAsync(inside, camera, scene);
      if (renderer.getContext().isContextLost()) return;
      // 玄関の画像や形を先に送っておき、歩き出しで引っかからないようにする。すぐ外観を描き直すので、画面には出ない
      scene.add(inside);
      look(opening(DURATION, outside.view, layout.spawn));
      renderer.render(scene, camera);
      scene.remove(inside);
      look(start);
      renderer.render(scene, camera);
      await pressed;
      if (renderer.getContext().isContextLost()) return;

      scene.add(inside);
      if (!calm) await walk(inside);
      inside.visible = true;
      outside.dispose();
      renderer.toneMappingExposure = layout.exposure;
      for (const o of innerDoor) o.visible = true;
    },
  };

  function walk(inside) {
    show('entering');
    const leaves = [['l', 1], ['r', -1]].flatMap(([side, turn]) => ['door', 'handle'].map((part) => [outside.group.getObjectByName(`ext_${part}_${side}`), turn]));
    let time = 0;
    let last = performance.now();
    $('skip').addEventListener('click', () => { time = DURATION; }, { once: true });
    return new Promise((resolve) => {
      renderer.setAnimationLoop((now) => {
        const dt = Math.max(0, (now - last) / 1000);
        last = now;
        time += Math.min(dt, 0.1); // 一瞬止まっても、景色が飛ばないようにする
        const s = opening(time, outside.view, layout.spawn);
        look(s);
        for (const [leaf, turn] of leaves) leaf.rotation.y = turn * s.door * 1.5;
        inside.visible = s.door > 0; // 閉じている間は、壁の上に天窓がはみ出して見えるので出さない
        render(now, dt);
        onTick(dt);
        if (s.done) resolve();
      });
    });
  }
}

function createPerf(renderer) {
  const el = $('perf');
  el.hidden = false;
  let frames = 0;
  let time = 0;
  return (dt, ratio, pos, yaw) => {
    frames += 1;
    time += dt;
    if (time < 0.5) return;
    const { render } = renderer.info;
    const mb = performance.getEntriesByType('resource').reduce((n, r) => n + (r.encodedBodySize || 0), 0) / 1048576;
    el.textContent = `毎秒 ${Math.round(frames / time)} コマ｜三角形 ${render.triangles.toLocaleString()}｜描画 ${render.calls} 回｜読み込み ${mb.toFixed(1)}MB｜細かさ ${ratio}｜位置 ${pos.x.toFixed(2)}, ${pos.z.toFixed(2)}（向き ${yaw.toFixed(2)}）`;
    frames = 0;
    time = 0;
  };
}
