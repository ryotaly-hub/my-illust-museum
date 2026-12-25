// 絵を額に入れて壁に掛ける。額・ライトはまとめて描く（InstancedMesh）ので、絵が増えても描画回数はほとんど増えない。

import * as THREE from 'three';
import { fitArtwork, frameParts, RAIL, MAT, EDGE } from './fit.js';

export async function hangArtworks(works, slots, frame, env, exposure) {
  const group = new THREE.Group();
  const sizes = []; // 額を含む大きさ。works と同じ順
  const loader = new THREE.TextureLoader();
  const parts = { corner: [], edge: [], lamp: [], lamp_glow: [] };
  const matBoard = new THREE.MeshBasicMaterial({ color: 0xf1ece2, toneMapped: false });
  const shadow = new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, toneMapped: false });

  await Promise.all(works.slice(0, slots.length).map(async (work, i) => {
    const slot = slots[i];
    const texture = await loader.loadAsync(work.image).catch(() => null); // 読めない絵の場所は、空の額にする
    const { w, h } = fitArtwork(texture?.image.width, texture?.image.height, slot.maxW, slot.maxH);
    const outerW = w + 2 * (RAIL + MAT);
    const outerH = h + 2 * (RAIL + MAT);
    sizes[i] = { w: outerW, h: outerH };

    const wall = new THREE.Group();
    wall.position.set(slot.x, slot.y, slot.z);
    wall.rotation.y = slot.yaw;
    wall.updateMatrixWorld();
    group.add(wall);

    // 絵の色は変えたくないので、画面の明るさ調整（AgX）を通さない。上のライトに近いほうをわずかに明るくする
    if (texture) {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      const art = plane(w, h, new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, vertexColors: true }), 0.016);
      const c = art.geometry.attributes.position;
      art.geometry.setAttribute('color', new THREE.Float32BufferAttribute(
        Array.from({ length: c.count }, (_, k) => (c.getY(k) > 0 ? [1, 0.985, 0.955] : [0.90, 0.875, 0.835])).flat(), 3));
      wall.add(art);
    }
    wall.add(plane(w + 2 * MAT + 0.04, h + 2 * MAT + 0.04, matBoard, 0.012));
    const dark = plane(outerW + 0.5, outerH + 0.5, shadow, 0.003);
    dark.position.y = -0.07;
    dark.renderOrder = 1;
    wall.add(dark);

    const at = (x, y, rot, sx, sy) => wall.matrixWorld.clone().multiply(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rot), new THREE.Vector3(sx, sy, sy)));
    const { corners, edges } = frameParts(w, h);
    for (const p of corners) parts.corner.push(at(p.x, p.y, p.rot, p.scale, p.scale));
    for (const e of edges) {
      const step = e.length / e.count;
      for (let k = 0; k < e.count; k++) {
        parts.edge.push(at(e.x + Math.cos(e.rot) * step * k, e.y + Math.sin(e.rot) * step * k, e.rot, step / EDGE, e.scale));
      }
    }
    for (const name of ['lamp', 'lamp_glow']) parts[name].push(at(0, outerH / 2 + 0.1, 0, 1, 1));
  }));

  for (const [name, matrices] of Object.entries(parts)) {
    const source = frame.getObjectByName(name);
    const material = source.material.clone();
    if (name === 'lamp_glow') material.emissiveIntensity = 14 / exposure;
    else Object.assign(material, { envMap: env.map, envMapIntensity: env.scale });
    if (material.roughnessMap) material.aoMap = material.roughnessMap; // 赤の成分に、彫りのくぼみの暗さが入っている
    const mesh = new THREE.InstancedMesh(source.geometry, material, matrices.length);
    matrices.forEach((m, k) => mesh.setMatrixAt(k, m));
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return { group, sizes };
}

function plane(w, h, material, z) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  mesh.position.z = z;
  return mesh;
}

// 額が壁に落とす、やわらかい影
function shadowTexture() {
  const size = 256;
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const g = canvas.getContext('2d');
  g.shadowColor = 'rgba(38, 26, 14, .75)';
  g.shadowBlur = 26;
  g.shadowOffsetX = size; // 影だけを画面の中に落とす
  g.fillRect(34 - size, 34, size - 68, size - 68);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
