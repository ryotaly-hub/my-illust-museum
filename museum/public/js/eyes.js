// 肖像の瞳。カーソルや指を目で追い、顔の前で続けて回すと目を回す（管理者のログインへの隠し扉）。
// 位置は、肖像の真ん中を原点にした壁の上の座標（メートル）。

import * as THREE from 'three';
import { RAIL, MAT } from './fit.js';
import { angle } from './viewing.js';

export const TURNS = 10;   // これだけ回すと目を回す
const REST = 2000;         // これより長く（ミリ秒）止まったら、初めから数え直す
const CORE = 0.04;         // 中心のすぐ近くは、少し動いただけで角度が大きく変わるので数えない
const WHIRL = 13;          // 目を回している間の、瞳の速さ（ラジアン／秒）

// 目（eye）から見る先（target）への瞳のずれ。reach までに収める
export function lookAt(eye, target, reach) {
  const x = target.x - eye.x;
  const y = target.y - eye.y;
  const k = Math.min(1, reach / Math.max(1e-9, Math.hypot(x, y)));
  return { x: x * k, y: y * k };
}

// 中心のまわりを何周したか。戻した分は差し引くので、往復では増えない
export function createSpinner() {
  let total = 0;
  let before = null;
  let last = -Infinity;
  const s = {
    get turns() { return Math.abs(total) / (2 * Math.PI); },
    reset() { total = 0; before = null; },
    add(x, y, now) {
      if (now - last > REST) s.reset();
      if (Math.hypot(x, y) < CORE) return;
      const a = Math.atan2(y, x);
      if (before !== null) total += angle(a - before);
      before = a;
      last = now;
    },
  };
  return s;
}

// artist … { eyes: [{ x, y, r }], pupil: { image, r } }。どれも絵の横幅を 1 とした、左上からの位置と大きさ。size は額を含む大きさ
export async function createEyes({ eyes, pupil }, slot, size) {
  const map = await new THREE.TextureLoader().loadAsync(pupil.image);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const w = size.w - 2 * (RAIL + MAT);
  const h = size.h - 2 * (RAIL + MAT);
  const root = new THREE.Group();
  root.position.set(slot.x, slot.y, slot.z);
  root.rotation.y = slot.yaw;
  const geometry = new THREE.PlaneGeometry(2 * pupil.r * w, 2 * pupil.r * w);
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false });
  const parts = eyes.map((e) => {
    const mesh = new THREE.Mesh(geometry, material);
    const at = { x: (e.x - 0.5) * w, y: h / 2 - e.y * w };
    mesh.position.set(at.x, at.y, 0.018); // 絵のすぐ手前
    root.add(mesh);
    return { mesh, at, reach: (e.r - pupil.r) * w * 0.92, x: 0, y: 0 };
  });
  let phase = 0;
  return {
    root,
    dizzy: false,
    center: { x: (parts[0].at.x + parts[1].at.x) / 2, y: (parts[0].at.y + parts[1].at.y) / 2 },
    // target … 見る先。turns … 回された数。回されるほど瞳が小さくなる
    update(dt, target, turns) {
      phase += dt * WHIRL;
      const ease = 1 - Math.exp(-dt * 14);
      parts.forEach((p, i) => {
        const to = this.dizzy
          ? { x: Math.cos(phase) * p.reach * (i ? -1 : 1), y: Math.sin(phase) * p.reach } // 左右で逆に回る
          : lookAt(p.at, target, p.reach);
        p.x += (to.x - p.x) * ease;
        p.y += (to.y - p.y) * ease;
        p.mesh.position.x = p.at.x + p.x;
        p.mesh.position.y = p.at.y + p.y;
        const size = 1 - 0.45 * Math.min(1, turns / TURNS);
        p.mesh.scale.setScalar(p.mesh.scale.x + (size - p.mesh.scale.x) * ease);
      });
    },
  };
}
