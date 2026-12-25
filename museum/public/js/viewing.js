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
    sections: [['コンセプト', work.concept], ['込めた思い', work.thoughts]]
      .filter(([, text]) => text?.trim())
      .map(([label, text]) => ({ label, text: text.trim() })),
  };
}

// 額ごと画面に収まる、正面の位置。size は額を含む大きさ。
// view の left・right・top・bottom は、解説や操作の丸でふさがる割合（0〜1）
export function standAt(slot, size, view, eye) {
  const t = Math.tan((view.fov * Math.PI) / 360);
  const d = Math.min(FAR, Math.max(NEAR,
    (size.w * MARGIN) / (2 * t * view.aspect * (1 - view.left - view.right)),
    (size.h * MARGIN) / (2 * t * (1 - view.top - view.bottom))));
  const side = (view.right - view.left) * d * t * view.aspect; // 絵を空いている側の真ん中へ
  return {
    x: slot.x + Math.sin(slot.yaw) * d + Math.cos(slot.yaw) * side,
    z: slot.z + Math.cos(slot.yaw) * d - Math.sin(slot.yaw) * side,
    yaw: slot.yaw,
    pitch: Math.atan((slot.y - eye) / d) + Math.atan((view.top - view.bottom) * t),
  };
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
