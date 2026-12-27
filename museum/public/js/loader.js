// Blender で書き出した建物・光・映り込みを読み込む。

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const BASE = 'models/';

// 外観と前庭。入館したら dispose() で捨てる
export async function loadOutside(renderer, onProgress) {
  const data = await (await fetchOk(`${BASE}exterior.json`)).json();
  const { group, env, files: [sky], dispose } = await loadScene(renderer, 'exterior', data, [loadTexture(BASE + data.sky.file)], onProgress);
  const { azimuth, low, high, scale } = data.sky; // 見える範囲だけを切り出した空。左右 ±azimuth 度、上下 low〜high 度
  const rad = THREE.MathUtils.degToRad;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(90, 48, 24, 1.5 * Math.PI - rad(azimuth), 2 * rad(azimuth), rad(90 - high), rad(high - low)),
    new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide, color: new THREE.Color().setScalar(scale) }),
  );
  dome.scale.x = -1; // 内側から見ると左右が逆になるので、戻す
  group.add(dome);
  return { group, env, view: data.view, dispose };
}

export async function loadMuseum(renderer, layout, onProgress) {
  const gltf = new GLTFLoader();
  const { group, env, textures, files: [frame] } = await loadScene(renderer, 'building', layout, [gltf.loadAsync(`${BASE}frame.glb`)], onProgress);
  return { group, frame: frame.scene, env, addAnnexes: (n) => addAnnexes(group, n, layout, textures, env, renderer) };
}

export const loadCat = () => new GLTFLoader().loadAsync(`${BASE}cat.glb`);

// 焼き付けた建物 1 つ分（形・木・光の画像・映り込み）。others … いっしょに待つ、ほかのファイル
async function loadScene(renderer, name, data, others, onProgress) {
  const files = [...Object.values(data.lightmaps), ...Object.values(data.probes)].map((x) => x.file);
  const total = files.length + others.length + 2;
  let done = 0;
  const count = (x) => {
    done += 1;
    onProgress(done / total);
    return x;
  };

  const textures = new Map();
  const gltf = new GLTFLoader();
  const [main, trees, ...loaded] = await Promise.all([
    gltf.loadAsync(`${BASE}${name}.glb`).then(count),
    gltf.loadAsync(`${BASE}${name}_trees.glb`).then(count),
    ...others.map((x) => x.then(count)),
    ...files.map(async (file) => textures.set(file, count(await loadTexture(BASE + file)))),
  ]);

  const env = makeEnvironments(renderer, data, textures);
  const group = main.scene;
  group.add(...trees.scene.children);
  const meshes = [];
  group.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const mesh of meshes) light(mesh, data, textures, env, renderer);
  const dispose = () => {
    group.removeFromParent();
    group.traverse((o) => {
      if (!o.isMesh) return;
      o.skeleton?.dispose();
      o.geometry.dispose();
      for (const v of Object.values(o.material)) if (v?.isTexture) v.dispose();
      o.material.dispose();
    });
    for (const { target } of Object.values(env)) target.dispose();
  };
  return { group, env, textures, files: loaded, dispose };
}

// 増築は 1 室だけ作ってあるので、必要な数だけ東へ並べる。端は扉（annex_plug）で閉じる
function addAnnexes(group, n, layout, textures, env, renderer) {
  const parts = group.children.filter((o) => o.name.startsWith('annex_'));
  const place = (part, dx) => {
    const mesh = part.clone();
    mesh.position.x += dx;
    group.add(mesh);
    light(mesh, layout, textures, env, renderer, dx);
  };
  const { step } = layout.annex;
  for (const part of parts) {
    if (part.name === 'annex_plug') place(part, step * (n - 1));
    else for (let k = 0; k < n; k++) place(part, step * k);
    part.removeFromParent();
  }
}

async function fetchOk(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res;
}

async function loadTexture(url) {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.colorSpace = THREE.SRGBColorSpace; // 明るさを scale で割り、sRGB で保存してある
  t.generateMipmaps = false;           // なめらかな画像なので縮小版は要らない（スマホのメモリの節約）
  t.minFilter = THREE.LinearFilter;
  return t;
}

function makeEnvironments(renderer, layout, textures) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = {};
  for (const [name, probe] of Object.entries(layout.probes)) {
    const source = textures.get(probe.file);
    source.mapping = THREE.EquirectangularReflectionMapping;
    const target = pmrem.fromEquirectangular(source);
    env[name] = { ...probe, target, map: target.texture };
    source.dispose();
  }
  pmrem.dispose();
  return env;
}

// dx … 増築を並べるときに、映り込みの箱を横へずらす量
function light(mesh, layout, textures, env, renderer, dx = 0) {
  const name = mesh.name;
  // 同じ質感を複数の物で使っていても、光の画像は物ごとに違う
  const material = mesh.material.clone();
  mesh.material = material;
  if (material.map) material.map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const surface = layout.surfaces[name];
  if (surface.vertex) { // 木は光を頂点の色に焼き付けてある
    mesh.material = new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.DoubleSide, color: new THREE.Color().setScalar(layout.vertexLight),
    });
    return;
  }

  if (surface.painted) { // アトリエの備品は、色もつやも影も 1 枚の画像に焼き付けてある
    const { file, scale } = layout.lightmaps[name];
    const map = textures.get(file);
    map.flipY = false;
    map.generateMipmaps = true; // 細かい柄があるので、離れたときにちらつかないようにする
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    mesh.material = new THREE.MeshBasicMaterial({ map, color: new THREE.Color().setScalar(scale) });
    return;
  }

  const probe = env[surface.probe];
  material.envMap = probe.map;
  // 館名は真上の照明を照り返す。映り込みの画像には照明の強い光が入っていないので、その分を足す
  material.envMapIntensity = probe.scale * ({ sign: 8, ext_sign: 3 }[name] ?? 1);
  const baked = layout.lightmaps[name];
  if (baked) {
    material.lightMap = textures.get(baked.file);
    material.lightMap.channel = 1;
    material.lightMap.flipY = false;
    material.lightMapIntensity = baked.scale * Math.PI;
  }
  patch(material, surface.box ? probe : null, dx);
}

// 標準の計算を 2 か所だけ変える。
// 1. 拡散光は焼き付けた画像だけから取る（映り込みの画像からも足すと、光が二重になる）
// 2. 映り込みを部屋の箱の形に合わせる（しないと、床に映る天窓が歩くたびについてくる）
function patch(material, probe, dx) {
  material.onBeforeCompile = (shader) => {
    if (material.lightMap) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>',
        swap(THREE.ShaderChunk.lights_fragment_maps, 'irradiance += getIBLIrradiance( geometryNormal );', ''));
    }
    if (!probe) return;
    const shift = new THREE.Vector3(dx, 0, 0);
    shader.uniforms.boxMin = { value: new THREE.Vector3(...probe.box.min).add(shift) };
    shader.uniforms.boxMax = { value: new THREE.Vector3(...probe.box.max).add(shift) };
    shader.uniforms.probeAt = { value: new THREE.Vector3(...probe.position).add(shift) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBoxPosition;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvBoxPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    const line = 'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );';
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBoxPosition;\nuniform vec3 boxMin, boxMax, probeAt;')
      .replace('#include <envmap_physical_pars_fragment>', swap(THREE.ShaderChunk.envmap_physical_pars_fragment, line, `${line}
        vec3 toWall = max((boxMax - vBoxPosition) / reflectVec, (boxMin - vBoxPosition) / reflectVec);
        reflectVec = vBoxPosition + reflectVec * min(min(toWall.x, toWall.y), toWall.z) - probeAt;`));
  };
  material.customProgramCacheKey = () => `museum-${!!material.lightMap}-${!!probe}`;
}

// Three.js を上げて中身が変わったとき、気づかずに見た目が崩れるのを防ぐ
function swap(source, from, to) {
  if (!source.includes(from)) throw new Error('Three.js の内部が変わっています（loader.js の patch を見直す）');
  return source.replace(from, to);
}
