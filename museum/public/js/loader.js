// Blender で書き出した建物・光・映り込みを読み込む。

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const BASE = 'models/';

// 映り込みをどの部屋の画像から取るか（名前の始まり）。ほかは第1展示室
const ENTRANCE_SIDE = /^(entrance|michan|sign|wood)/;
const COURT_SIDE = /^court/;
// 部屋の形に合わせて映り込みを補正する面（部屋の内側の平らな面だけ）
const BOX_PROJECTED = /^(entrance|room1)_(floor|walls|ceiling)|^court/;

export async function loadMuseum(renderer, onProgress = () => {}) {
  const layout = await (await fetchOk(`${BASE}layout.json`)).json();
  const files = [...Object.values(layout.lightmaps), ...Object.values(layout.probes)].map((x) => x.file);
  const total = files.length + 2;
  let done = 0;
  const count = (x) => {
    done += 1;
    onProgress(done / total);
    return x;
  };

  const textures = new Map();
  const gltf = new GLTFLoader();
  const [building, frame] = await Promise.all([
    gltf.loadAsync(`${BASE}building.glb`).then(count),
    gltf.loadAsync(`${BASE}frame.glb`).then(count),
    ...files.map(async (file) => textures.set(file, count(await loadTexture(BASE + file)))),
  ]);

  const env = makeEnvironments(renderer, layout, textures);
  const group = building.scene;
  const meshes = [];
  group.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const mesh of meshes) light(mesh, layout, textures, env, renderer);
  return { group, layout, frame: frame.scene, env };
}

async function fetchOk(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res;
}

async function loadTexture(url) {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.colorSpace = THREE.SRGBColorSpace; // 明るさを scale で割り、sRGB で保存してある
  return t;
}

function makeEnvironments(renderer, layout, textures) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = {};
  for (const [name, probe] of Object.entries(layout.probes)) {
    const source = textures.get(probe.file);
    source.mapping = THREE.EquirectangularReflectionMapping;
    env[name] = { ...probe, map: pmrem.fromEquirectangular(source).texture };
    source.dispose();
  }
  pmrem.dispose();
  return env;
}

function light(mesh, layout, textures, env, renderer) {
  const name = mesh.name;
  // 同じ質感を複数の物で使っていても、光の画像は物ごとに違う
  const material = mesh.material.clone();
  mesh.material = material;
  if (material.map) material.map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  if (layout.vertexLight && name.startsWith('olive')) { // 木は光を頂点の色に焼き付けてある
    mesh.material = new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.DoubleSide, color: new THREE.Color().setScalar(layout.vertexLight),
    });
    return;
  }

  const probe = env[ENTRANCE_SIDE.test(name) ? 'entrance' : COURT_SIDE.test(name) ? 'court' : 'room1'];
  material.envMap = probe.map;
  // 館名は真上の照明を照り返す。映り込みの画像には照明の強い光が入っていないので、その分を足す
  material.envMapIntensity = probe.scale * (name === 'sign' ? 2.2 : 1);
  const baked = layout.lightmaps[name];
  if (baked) {
    material.lightMap = textures.get(baked.file);
    material.lightMap.channel = 1;
    material.lightMap.flipY = false;
    material.lightMapIntensity = baked.scale * Math.PI;
  }
  patch(material, BOX_PROJECTED.test(name) ? probe : null);
}

// 標準の計算を 2 か所だけ変える。
// 1. 拡散光は焼き付けた画像だけから取る（映り込みの画像からも足すと、光が二重になる）
// 2. 映り込みを部屋の箱の形に合わせる（しないと、床に映る天窓が歩くたびについてくる）
function patch(material, probe) {
  material.onBeforeCompile = (shader) => {
    if (material.lightMap) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>',
        swap(THREE.ShaderChunk.lights_fragment_maps, 'irradiance += getIBLIrradiance( geometryNormal );', ''));
    }
    if (!probe) return;
    shader.uniforms.boxMin = { value: new THREE.Vector3(...probe.box.min) };
    shader.uniforms.boxMax = { value: new THREE.Vector3(...probe.box.max) };
    shader.uniforms.probeAt = { value: new THREE.Vector3(...probe.position) };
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
