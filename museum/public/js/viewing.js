// 絵を見るための計算。3D の部品に依存しない。

import { sees } from './route.js';

const MARGIN = 1.12;            // 額のまわりに残す余白
const NEAR = 1.2;
const FAR = 4.5;

// 作成日。わかっているところまで（年だけ・年月・年月日）を表示する
export function formatDate(date) {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(date ?? '');
  if (!m) return '';
  const [year, month, day] = m.slice(1).map(Number);
  if (m[2] && (month < 1 || month > 12)) return '';
  if (m[3] && (day < 1 || day > 31)) return '';
  return `${year}年${m[2] ? `${month}月` : ''}${m[3] ? `${day}日` : ''}`;
}

export function captionOf(work) {
  return {
    title: work.title,
    date: formatDate(work.date),
    sections: [['自己紹介', work.about], ['コンセプト', work.concept], ['込めた思い', work.thoughts]]
      .filter(([, text]) => text?.trim())
      .map(([label, text]) => ({ label, text: text.trim() })),
  };
}

// 額ごと画面に収まる、正面の位置。size は額を含む大きさで、below はその下の題名のパネルの分。
// view の left・right・top・bottom は、解説や操作の丸でふさがる割合（0〜1）
export function standAt(slot, { w, h, below = 0 }, view, eye) {
  const t = Math.tan((view.fov * Math.PI) / 360);
  const d = Math.min(FAR, Math.max(NEAR,
    (w * MARGIN) / (2 * t * view.aspect * (1 - view.left - view.right)),
    ((h + below) * MARGIN) / (2 * t * (1 - view.top - view.bottom))));
  const side = (view.right - view.left) * d * t * view.aspect; // 絵を空いている側の真ん中へ
  return {
    x: slot.x + Math.sin(slot.yaw) * d + Math.cos(slot.yaw) * side,
    z: slot.z + Math.cos(slot.yaw) * d - Math.sin(slot.yaw) * side,
    yaw: slot.yaw,
    pitch: Math.atan((slot.y - below / 2 - eye) / d) + Math.atan((view.top - view.bottom) * t),
  };
}

// ずれた所（pos）に立ったときも、絵が空いている側の真ん中に見える向き。standAt の位置なら slot.yaw と同じ
export function aimFrom(slot, pos, view) {
  const t = Math.tan((view.fov * Math.PI) / 360);
  return Math.atan2(pos.x - slot.x, pos.z - slot.z) - Math.atan((view.right - view.left) * t * view.aspect);
}

// 解説とスティックでふさがる割合。style.css の .caption と .stick の大きさに合わせる
export function freeView(width, height, fov) {
  const tall = width < height;
  const right = tall ? 0 : Math.min(340, width * 0.4) + 40;
  // 幅に余裕がない画面では、絵の下のほうがスティックに少し重なってもよいことにして、絵を小さくしすぎない
  const left = tall ? 0 : Math.max(0, Math.min(150, width - right - height * 0.6));
  return { fov, aspect: width / height, left: left / width, right: right / width, top: tall ? 0.38 : 0, bottom: tall ? 0.2 : 0 };
}

// いま、どの絵の前にいるか（いなければ -1）。見ている絵（current）は少し広い条件で保ち、境目でちらつかせない
export function facing(pos, yaw, slots, current, colliders) {
  let best = -1;
  let bestScore = Infinity;
  slots.forEach((slot, i) => {
    const dx = pos.x - slot.x;
    const dz = pos.z - slot.z;
    const depth = dx * Math.sin(slot.yaw) + dz * Math.cos(slot.yaw);
    const side = Math.abs(dx * Math.cos(slot.yaw) - dz * Math.sin(slot.yaw));
    const turn = Math.abs(angle(Math.atan2(dx, dz) - yaw));
    const within = (far, wide, turned) => depth > 0.3 && depth < far && side < slot.maxW / 2 + wide && turn < turned;
    const strict = within(4.8, 0.8, 0.65);
    if (!strict && !(i === current && within(5.4, 1.3, 0.9))) return;
    if (!sees(pos, slot, colliders)) return;
    const score = turn + depth * 0.05 + (strict ? 0 : 10) - (i === current ? 0.15 : 0);
    if (score < bestScore) [best, bestScore] = [i, score];
  });
  return best;
}

// 角度の差を -π〜π に直す
export function angle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// origin から direction へ進んだ先が、絵の面のどこに当たるか。x・y は絵の真ん中から右・上へ（メートル）、t は進んだ割合。裏側からなら null
export function onWall(origin, direction, slot) {
  const [nx, nz] = [Math.sin(slot.yaw), Math.cos(slot.yaw)];
  const toward = direction.x * nx + direction.z * nz;
  if (toward >= -1e-6) return null;
  const t = ((slot.x - origin.x) * nx + (slot.z - origin.z) * nz) / toward;
  if (t <= 0) return null;
  const dx = origin.x + direction.x * t - slot.x;
  const dz = origin.z + direction.z * t - slot.z;
  return { x: dx * nz - dz * nx, y: origin.y + direction.y * t - slot.y, t };
}

// 画面を押した先。見えている絵なら { work: 番号 }、床なら { floor: { x, z } }、ほかは null。
// direction は origin（目の位置）から押した所への向き
export function pick(origin, direction, slots, sizes, colliders) {
  const hit = (t) => ({ x: origin.x + direction.x * t, y: origin.y + direction.y * t, z: origin.z + direction.z * t });
  let work = -1;
  let nearest = Infinity;
  sizes.forEach((size, i) => {
    const p = onWall(origin, direction, slots[i]);
    if (!p || p.t >= nearest || Math.abs(p.x) > size.w / 2 || Math.abs(p.y) > size.h / 2) return;
    if (sees(origin, hit(p.t * 0.999), colliders)) [work, nearest] = [i, p.t];
  });
  if (work >= 0) return { work };
  if (direction.y >= 0) return null;
  const { x, z } = hit(-origin.y / direction.y);
  return sees(origin, { x, z }, colliders) ? { floor: { x, z } } : null;
}
