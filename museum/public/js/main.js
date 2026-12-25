// 美術館の組み立てと描画。
// 確認用の URL: ?view=entrance|room1〜4|court|small|michan|annex|art でその地点に立つ。?perf で重さの目安を出す。
// ?works=数 で、飾る絵の数を変える（仮の絵をくり返す）。

import * as THREE from 'three';
import { loadMuseum } from './loader.js';
import { hangArtworks, loadFont } from './artworks.js';
import { furnish, SIGNS } from './furnish.js';
import { planRooms, tour, roomAt, roomSteps } from './rooms.js';
import { createControls } from './controls.js';
import { createQuality } from './quality.js';
import { stepWalker, inputDir, steer } from './walker.js';
import { standAt, facing, pick } from './viewing.js';
import { findPath, createAutoWalk } from './route.js';
import { createCaption } from './caption.js';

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

// 仮の絵と紹介。段階3で、管理画面から登録したもの（同じ形のデータ）に替わる
const WORKS = 'sample/works.json';
const ARTIST = 'sample/artist.json';
const STICK_TURN = 1.4; // スティックを真横に倒しきったときの、向きを変える速さ（ラジアン／秒）
const SAMPLE_COUNT = 28; // 6 点の見本をくり返して、増築を除く全部の部屋を埋める

function show(state, message = '') {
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
  const [{ group, layout, frame, env, addAnnexes }, samples, artist] = await Promise.all([
    loadMuseum(renderer, (p) => { $('bar').style.width = `${p * 100}%`; }),
    json(WORKS),
    json(ARTIST),
  ]);
  const count = params.has('works') ? Math.min(200, Math.max(0, Math.floor(Number(params.get('works'))) || 0)) : SAMPLE_COUNT;
  const works = [...Array.from({ length: count }, (_, i) => samples[i % samples.length]), artist];
  const plan = planRooms(layout, count);
  const { colliders } = plan;
  const slots = [...plan.slots.slice(0, count), layout.portrait]; // works と同じ順。最後がみっちゃんの紹介
  renderer.toneMappingExposure = layout.exposure;
  scene.background = new THREE.Color(0.88, 0.98, 1.15);
  addAnnexes(plan.annexes);
  await loadFont([...works.map((w) => w.title), artist.note, ...Object.values(SIGNS)].join(''));
  const hung = hangArtworks(works, slots, frame, env, layout.exposure);
  scene.add(group, hung.group, furnish(layout, plan, tour(layout, plan), frame, env, count));
  if (context.isContextLost()) return; // 読み込み中に失われた。エラーの画面を出したままにする

  const controls = createControls(canvas, { stickEl: $('stick') });
  const from = layout.views[params.get('view')] ?? layout.spawn;
  let pos = { x: from.x, z: from.z };
  let room = roomAt(plan, pos);
  await hung.focus(roomSteps(plan, room));
  if (context.isContextLost()) return;
  controls.yaw = from.yaw;
  controls.pitch = from.pitch ?? 0;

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

  // 絵を見る：押すと正面まで歩き、解説を出す。その絵をもう一度押すと拡大する
  const auto = createAutoWalk();
  // 解説と操作の丸でふさがる割合。style.css の .caption の大きさに合わせる
  function freeView() {
    const tall = camera.aspect < 1;
    const touch = matchMedia('(pointer: coarse)').matches;
    return {
      fov: camera.fov, aspect: camera.aspect,
      left: !tall && touch ? 150 / innerWidth : 0,
      right: tall ? 0 : (Math.min(340, innerWidth * 0.4) + 24) / innerWidth,
      top: tall ? 0.38 : 0,
      bottom: tall && touch ? 0.2 : 0,
    };
  }
  function visit(i, jump = calm) {
    const end = standAt(slots[i], hung.sizes[i], freeView(), layout.eye);
    const path = findPath(pos, end, colliders);
    if (!path) return;
    controls.release();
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
  const caption = createCaption(works, {
    onVisit: visit,
    onTurn: (i) => visit(i, true),
    onZoom: (open) => {
      controls.release();
      controls.paused = open;
    },
  });
  controls.onInput = () => auto.cancel();
  controls.onTap = (x, y) => {
    const d = new THREE.Vector3((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(camera).sub(camera.position);
    const hit = pick(camera.position, d, slots, hung.sizes, colliders);
    if (!hit) return;
    if (hit.work === caption.shown && !auto.active) caption.open(hit.work);
    else if ('work' in hit) visit(hit.work);
    else {
      const path = findPath(pos, hit.floor, colliders);
      if (path) auto.go(path, {}, colliders);
    }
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
      hung.focus(roomSteps(plan, room));
    }
    if (steps > 1.5) root.classList.add('walked');
    const bob = calm ? 0 : Math.sin(steps * 4.2) * 0.012 * Math.min(1, Math.hypot(velocity.x, velocity.z));
    camera.position.set(pos.x, layout.eye + bob, pos.z);
    camera.rotation.set(controls.pitch, controls.yaw, 0);
    // 自動で歩いている間は、通りすがりの絵の解説を出さない
    caption.show(auto.active ? -1 : facing(pos, controls.yaw, slots, caption.shown, colliders));
    if (caption.shown >= 0) root.classList.add('walked'); // 絵の前まで来られたら、操作の案内は消す
    renderer.render(scene, camera);
    if (quality.tick(dt)) resize();
    perf?.(dt, quality.ratio, pos, controls.yaw);
  }
  draw(last);
  show('ready');
  renderer.setAnimationLoop(draw);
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
