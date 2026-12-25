// 絵に贈られたバラ。額の下の床に、贈られた数だけ並べる。

import * as THREE from 'three';

export const MOST = 30;   // これより多い分は、解説の本数だけを増やす
const NEAR = 1;           // 扉をこの数まで通った先の部屋に並べる。shortcut: 近くに 100 輪を超えると重くなりうる。そうなったら遠くの花の形を簡単にする
const LIGHT = 3;          // 額を照らすスポットの分。映り込みの画像には入っていない
const LAY = 1.3;          // 花を置くのにかかる秒数

const spread = (k, step) => (k * step + 0.5) % 1 - 0.5; // -0.5〜0.5 にまんべんなく散らす。k が 0 なら真ん中

// k 番目に置く花の、茎の端の位置と向き。x … 絵の真ん中から右へ、z … 壁から手前へ。w … 額の幅
export function rosePlace(k, w) {
  const x = spread(k, 0.618034) * w * Math.min(1, 0.35 + k / 12);
  return { x, y: 0.012 * Math.floor(k / 6), z: 0.08 + 0.16 * (spread(k, 0.754878) + 0.5) * Math.min(1, k / 3), yaw: (x / w) * 0.9 + spread(k, 0.41) };
}

// counts … 絵ごとの本数。slots・sizes と同じ順
export function createRoses(model, slots, sizes, counts, env) {
  const group = new THREE.Group();
  const { shape, map } = shadowOf(model.geometry);
  const shade = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false });
  const beds = new Map(); // 絵の番号 → 並べた花
  let laying = null;      // いま置いている花 { bed, k, at }

  const put = (bed, k, up = 0) => {
    const { x, y, z, yaw } = rosePlace(k, bed.w);
    const matrix = new THREE.Matrix4().makeRotationY(yaw);
    bed.shadows.setMatrixAt(k, matrix.setPosition(x, 0.004 + k * 1e-5, z));
    bed.roses.setMatrixAt(k, matrix.setPosition(x, y + up, z));
    bed.roses.instanceMatrix.needsUpdate = bed.shadows.instanceMatrix.needsUpdate = true;
  };
  function bedOf(i) {
    if (beds.has(i)) return beds.get(i);
    const slot = slots[i];
    const probe = env[slot.room] ?? env.annex;
    const material = Object.assign(model.material.clone(), { envMap: probe.map, envMapIntensity: probe.scale * LIGHT });
    const bed = { w: sizes[i].w, room: slot.room, root: new THREE.Group(), roses: new THREE.InstancedMesh(model.geometry, material, MOST), shadows: new THREE.InstancedMesh(shape, shade, MOST) };
    bed.root.position.set(slot.x, 0, slot.z);
    bed.root.rotation.y = slot.yaw;
    bed.shadows.renderOrder = 1;
    bed.root.add(bed.shadows, bed.roses);
    for (let k = 0; k < MOST; k++) put(bed, k);
    for (const mesh of [bed.roses, bed.shadows]) mesh.computeBoundingSphere(); // 全部並べたときの大きさで、映るかを決める
    group.add(bed.root);
    beds.set(i, bed);
    return bed;
  }
  function set(i, count, lay = false) {
    if (!count && !beds.has(i)) return;
    const bed = bedOf(i);
    bed.roses.count = bed.shadows.count = Math.min(count, MOST);
    if (laying?.bed === bed) { put(bed, laying.k); laying = null; }
    if (lay) laying = { bed, k: bed.roses.count - 1, at: 0 };
  }
  counts.forEach((n, i) => set(i, n));

  return {
    group,
    set, // 本数を変える。lay なら、最後の 1 輪を上からそっと置く
    focus(steps) {
      for (const bed of beds.values()) bed.root.visible = (steps.get(bed.room) ?? Infinity) <= NEAR;
    },
    update(dt) {
      if (!laying) return;
      laying.at = Math.min(1, laying.at + dt / LAY);
      put(laying.bed, laying.k, 0.7 * (1 - laying.at) ** 3);
      if (laying.at === 1) laying = null;
    },
  };
}

// 床に落ちる影。花の形を真上から写し取り、床に触れている所の濃い影と、まわりの淡い影を重ねる
function shadowOf(geometry) {
  const SCALE = 700;  // 1m あたりの画素
  const AROUND = 0.07; // ぼかしが広がる分の余白（m）
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const [w, h] = [max.x - min.x + 2 * AROUND, max.z - min.z + 2 * AROUND];
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(w * SCALE), height: Math.round(h * SCALE) });

  const outline = new Path2D();
  const at = geometry.attributes.position;
  const { index } = geometry;
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index.getX(i + k)).map((v) => [(at.getX(v) - min.x + AROUND) * SCALE, (at.getZ(v) - min.z + AROUND) * SCALE]);
    const flip = (b[0] - a[0]) * (c[1] - a[1]) < (b[1] - a[1]) * (c[0] - a[0]); // 回る向きをそろえないと、重なった所が抜ける
    outline.moveTo(...a);
    outline.lineTo(...(flip ? c : b));
    outline.lineTo(...(flip ? b : c));
    outline.closePath();
  }
  const g = canvas.getContext('2d');
  g.translate(-canvas.width, 0); // 形は画面の外に描き、影だけを中に落とす（Safari は filter のぼかしに対応していない）
  g.shadowOffsetX = canvas.width;
  for (const [blur, alpha] of [[0.012, 0.62], [0.05, 0.5]]) {
    g.shadowBlur = blur * SCALE;
    g.shadowColor = `rgba(22, 13, 7, ${alpha})`;
    g.fill(outline);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const shape = new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2).translate((min.x + max.x) / 2, 0, (min.z + max.z) / 2);
  return { shape, map };
}
