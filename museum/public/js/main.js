// 美術館の組み立てと描画。
// 確認用の URL: ?view=entrance|room1|art でその地点に立つ。?perf で重さの目安を出す。

import * as THREE from 'three';
import { loadMuseum } from './loader.js';
import { hangArtworks } from './artworks.js';
import { createControls } from './controls.js';
import { createQuality } from './quality.js';
import { stepWalker, inputDir } from './walker.js';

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

// 仮の絵。本物は段階3で、管理画面から登録したものに替わる
const SAMPLES = [1, 2, 3, 1, 3, 2].map((n) => ({ image: `sample/${n}.webp` }));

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
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 80);
  camera.rotation.order = 'YXZ';

  canvas.addEventListener('webglcontextlost', () => {
    renderer.setAnimationLoop(null);
    show('error', '表示が途切れました。もう一度読み込んでください。');
  });

  const { group, layout, frame, env } = await loadMuseum(renderer, (p) => { $('bar').style.width = `${p * 100}%`; });
  renderer.toneMappingExposure = layout.exposure;
  scene.background = new THREE.Color(0.88, 0.98, 1.15);
  scene.add(group, await hangArtworks(SAMPLES, layout.slots, frame, env.room1, layout.exposure));
  if (context.isContextLost()) return; // 読み込み中に失われた。エラーの画面を出したままにする

  const controls = createControls(canvas, { stickEl: $('stick') });
  const from = layout.views[params.get('view')] ?? layout.spawn;
  let pos = { x: from.x, z: from.z };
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

  const perf = params.has('perf') ? createPerf(renderer) : null;
  const velocity = { x: 0, z: 0 };
  let last = performance.now();
  let steps = 0;

  function draw(now) {
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    const want = inputDir(controls.keys, controls.stick, controls.yaw);
    const ease = 1 - Math.exp(-Math.min(dt, 0.1) * 10); // 歩き出しと止まるときをなめらかに
    velocity.x += (want.x - velocity.x) * ease;
    velocity.z += (want.z - velocity.z) * ease;
    const next = stepWalker(pos, velocity, dt, layout.colliders);
    const moved = Math.hypot(next.x - pos.x, next.z - pos.z);
    pos = next;
    steps += moved;
    if (steps > 1.5) root.classList.add('walked');
    const bob = calm ? 0 : Math.sin(steps * 4.2) * 0.012 * Math.min(1, Math.hypot(velocity.x, velocity.z));
    camera.position.set(pos.x, layout.eye + bob, pos.z);
    camera.rotation.set(controls.pitch, controls.yaw, 0);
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
