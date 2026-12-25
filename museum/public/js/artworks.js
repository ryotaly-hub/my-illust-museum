// 絵を額に入れて壁に掛ける。額・ライト・影は部屋ごとにまとめて描く（InstancedMesh）ので、絵が増えても描画回数はあまり増えない。
// いる部屋だけ、細かい額と大きい画像を使う。離れた部屋は軽い額と小さい画像、見えないほど遠い部屋は何も描かない。

import * as THREE from 'three';
import { fitArtwork, fitPlate, frameParts, RAIL, MAT, EDGE, PLATE_H, PLATE_GAP } from './fit.js';
import { VISIBLE_STEPS } from './rooms.js';

const PLATE_FONT = "'Plus Jakarta Sans', 'Noto Sans JP', sans-serif";
const THUMB = 512;        // 離れた部屋の絵の、長い辺の画素
const NONE = 0;
const SMALL = 1;
const FULL = 2;

// works … { title, image, width, height }。slots と同じ順
export function hangArtworks(works, slots, frame, env, exposure) {
  const group = new THREE.Group();
  const rooms = new Map();
  const matBoard = new THREE.MeshBasicMaterial({ color: 0xf1ece2, toneMapped: false });
  const shadow = new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, toneMapped: false });

  const items = works.map((work, i) => {
    const slot = slots[i];
    const probe = env[slot.room] ?? env.annex;
    if (!rooms.has(slot.room)) rooms.set(slot.room, { probe, items: [], parts: { corner: [], edge: [], lamp: [], mat: [], shadow: [] } });
    const { parts, items: here } = rooms.get(slot.room);

    const { w, h } = fitArtwork(work.width, work.height, slot.maxW, slot.maxH);
    const outerW = w + 2 * (RAIL + MAT);
    const outerH = h + 2 * (RAIL + MAT);
    const wall = new THREE.Group();
    wall.position.set(slot.x, slot.y, slot.z);
    wall.rotation.y = slot.yaw;
    wall.updateMatrixWorld();
    group.add(wall);

    const at = (x, y, z, rot, sx, sy, sz = 1) => wall.matrixWorld.clone().multiply(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rot), new THREE.Vector3(sx, sy, sz)));
    const { corners, edges } = frameParts(w, h);
    for (const p of corners) parts.corner.push(at(p.x, p.y, 0, p.rot, p.scale, p.scale, p.scale));
    for (const e of edges) {
      const step = e.length / e.count;
      for (let k = 0; k < e.count; k++) {
        parts.edge.push(at(e.x + Math.cos(e.rot) * step * k, e.y + Math.sin(e.rot) * step * k, 0, e.rot, step / EDGE, e.scale, e.scale));
      }
    }
    parts.lamp.push(at(0, outerH / 2 + 0.1, 0, 0, 1, 1));
    parts.mat.push(at(0, 0, 0.012, 0, w + 2 * MAT + 0.04, h + 2 * MAT + 0.04));
    parts.shadow.push(at(0, -0.07, 0.003, 0, outerW + 0.5, outerH + 0.5));

    const item = { work, wall, probe, w, h, outerW, outerH, level: NONE, loading: null, art: null, plate: null };
    here.push(item);
    return item;
  });

  for (const room of rooms.values()) {
    room.all = new THREE.Group();
    group.add(room.all);
    const add = (name, matrices, material, geometry) => {
      const source = frame.getObjectByName(name);
      const mesh = new THREE.InstancedMesh(geometry ?? source.geometry, material ?? metal(source.material, room.probe), matrices.length);
      matrices.forEach((m, k) => mesh.setMatrixAt(k, m));
      room.all.add(mesh);
      return mesh;
    };
    const gold = metal(frame.getObjectByName('corner').material, room.probe);
    const glow = frame.getObjectByName('lamp_glow').material.clone();
    glow.emissiveIntensity = 14 / exposure;
    const square = new THREE.PlaneGeometry(1, 1);
    room.near = ['corner', 'edge'].map((name) => add(name, room.parts[name], gold));
    room.far = ['corner', 'edge'].map((name) => add(`${name}_far`, room.parts[name], gold));
    add('lamp', room.parts.lamp);
    add('lamp_glow', room.parts.lamp, glow);
    add(null, room.parts.mat, matBoard, square);
    add(null, room.parts.shadow, shadow, square).renderOrder = 1;
  }

  return {
    group,
    sizes: items.map((o) => ({ w: o.outerW, h: o.outerH, below: PLATE_GAP + PLATE_H })), // 額を含む大きさ。works と同じ順
    // steps … いる部屋から各部屋までの扉の数。いる部屋と隣の部屋の絵がそろったら完了する
    async focus(steps) {
      const soon = [];
      for (const [name, room] of rooms) {
        const n = steps.get(name) ?? Infinity;
        room.all.visible = n <= VISIBLE_STEPS;
        room.near.forEach((m) => { m.visible = n === 0; });
        room.far.forEach((m) => { m.visible = n !== 0; });
        for (const item of room.items) {
          const loading = setLevel(item, n === 0 ? FULL : n <= VISIBLE_STEPS ? SMALL : NONE);
          if (n <= 1) soon.push(loading);
        }
      }
      await Promise.all(soon);
    },
  };
}

function metal(source, probe) {
  const material = source.clone();
  Object.assign(material, { envMap: probe.map, envMapIntensity: probe.scale });
  if (material.roughnessMap) material.aoMap = material.roughnessMap; // 赤の成分に、彫りのくぼみの暗さが入っている
  return material;
}

function setLevel(item, level) {
  if (item.level !== level) {
    item.level = level;
    item.loading = level === NONE ? clear(item) : fill(item, level);
  }
  return item.loading;
}

function clear(item) {
  for (const mesh of [item.art, item.plate]) {
    if (!mesh) continue;
    mesh.removeFromParent();
    mesh.geometry.dispose();
    mesh.material.map.dispose();
    mesh.material.dispose();
  }
  item.art = item.plate = null;
}

async function fill(item, level) {
  const { work, wall, w, h } = item;
  if (!item.plate) {
    item.plate = titlePlate(work.title, item.outerW, item.probe);
    item.plate.position.y = -item.outerH / 2 - PLATE_GAP - PLATE_H / 2;
    wall.add(item.plate);
  }
  let source = work.note && noteCanvas(work.note, w, h);
  if (!source) {
    const image = new Image();
    image.src = work.image;
    try {
      await image.decode();
    } catch {
      return; // 読めない絵の場所は、空の額にする
    }
    if (item.level !== level) return; // 読んでいる間に、別の部屋へ移った
    source = level === SMALL ? shrink(image) : image;
  }
  const map = new THREE.Texture(source);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.needsUpdate = true;
  if (item.art) { // 小さい画像と大きい画像の入れ替え
    item.art.material.map.dispose();
    item.art.material.map = map;
    return;
  }
  // 絵の色は変えたくないので、画面の明るさ調整（AgX）を通さない。上のライトに近いほうをわずかに明るくする
  item.art = plane(w, h, new THREE.MeshBasicMaterial({ map, toneMapped: false, vertexColors: true }), 0.016);
  const c = item.art.geometry.attributes.position;
  item.art.geometry.setAttribute('color', new THREE.Float32BufferAttribute(
    Array.from({ length: c.count }, (_, k) => (c.getY(k) > 0 ? [1, 0.985, 0.955] : [0.90, 0.875, 0.835])).flat(), 3));
  wall.add(item.art);
}

function shrink(image) {
  const k = Math.min(1, THUMB / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * k));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * k));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// 絵がまだない額に入れる、お知らせの紙
function noteCanvas(note, w, h) {
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(w * 512), height: Math.round(h * 512) });
  const g = canvas.getContext('2d');
  g.fillStyle = '#faf7f0';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#7a6a54';
  g.font = `700 ${canvas.width * 0.062}px ${PLATE_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(note, canvas.width / 2, canvas.height / 2);
  return canvas;
}

// 書体が届く前に描くと、パネルの字だけ別の書体になる。届かなければ 3 秒であきらめる
export function loadFont(text) {
  return Promise.race([
    Promise.allSettled(["'Plus Jakarta Sans'", "'Noto Sans JP'"].map((name) => document.fonts.load(`700 100px ${name}`, text))),
    new Promise((resolve) => { setTimeout(resolve, 3000); }),
  ]);
}

// 題名を彫った真鍮のパネル
export function titlePlate(title, maxW, env) {
  const SCALE = 1024; // 1m あたりの画素
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d');
  g.font = `700 100px ${PLATE_FONT}`;
  const { text, font, w } = fitPlate(title, maxW, (t) => g.measureText(t).width / 100);
  const W = canvas.width = Math.round(w * SCALE);
  const H = canvas.height = Math.round(PLATE_H * SCALE);

  const brass = g.createLinearGradient(0, 0, W * 0.25, H);
  [[0, '#f0d08c'], [0.45, '#e2bb6c'], [1, '#cfa355']].forEach(([k, color]) => brass.addColorStop(k, color));
  g.fillStyle = brass;
  g.fillRect(0, 0, W, H);
  const line = (inset, width, color) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.strokeRect(inset, inset, W - 2 * inset, H - 2 * inset);
  };
  line(2, 5, '#8a6428');   // ふち
  line(6, 3, '#fbe6b4');
  line(15, 2, '#94702f');  // 内側の細い線
  for (const x of [34, W - 34]) { // 左右の留めねじ
    g.fillStyle = '#7d5a22';
    g.beginPath(); g.arc(x, H / 2, 8, 0, 7); g.fill();
    g.fillStyle = '#f2d798';
    g.beginPath(); g.arc(x - 1, H / 2 - 1.5, 6, 0, 7); g.fill();
  }
  g.font = `700 ${font * SCALE}px ${PLATE_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(255, 240, 200, .8)'; // 彫った字の下側の照り
  g.fillText(text, W / 2, H / 2 + 4);
  g.fillStyle = '#2e1f0a';
  g.fillText(text, W / 2, H / 2 + 2);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return plane(w, PLATE_H, new THREE.MeshStandardMaterial({ map, metalness: 1, roughness: 0.38, envMap: env.map, envMapIntensity: env.scale }), 0.014);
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
