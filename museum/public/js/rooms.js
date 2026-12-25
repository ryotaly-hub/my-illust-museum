// 絵の数から、どの部屋を開けるか、増築を何室つなぐかを決める。3D の部品に依存しない。

import { findPath } from './route.js';

const HALF_WALL = 0.15;
export const VISIBLE_STEPS = 3;   // 扉をこの数まで通った先の部屋なら、扉やガラス越しに見えることがある

const shiftX = (dx) => (o) => ({ ...o, x: o.x + dx });
const shiftRect = (dx) => (c) => ({ ...c, minX: c.minX + dx, maxX: c.maxX + dx });
const shiftBox = (b, dx) => ({ min: [b.min[0] + dx, b.min[1], b.min[2]], max: [b.max[0] + dx, b.max[1], b.max[2]] });

// 扉をふさぐ長方形
function block(door, low) {
  const [a, b] = [door.at - HALF_WALL, door.at + HALF_WALL];
  return door.axis === 'x'
    ? { minX: door.u0, maxX: door.u1, minZ: a, maxZ: b, low }
    : { minX: a, maxX: b, minZ: door.u0, maxZ: door.u1, low };
}

// slots … 絵を掛ける場所（順路の順。増築の分も含む）。open … 開いている部屋の名前。
// closed … 閉じた扉。kind は gate（真鍮の柵。向こうが見える）か plug（増築への扉）
export function planRooms(layout, count) {
  const { annex } = layout;
  const annexes = Math.max(0, Math.ceil((count - layout.slots.length) / annex.slots.length));
  const slots = [...layout.slots];
  const colliders = [...layout.colliders];
  const { annex: annexBox, ...boxes } = layout.rooms;
  const doors = layout.doors.map((d) => (d.b === 'annex' ? { ...d, b: 'annex1', kind: 'plug' } : { ...d, kind: 'gate' }));
  for (let k = 0; k < annexes; k++) {
    const dx = annex.step * k;
    const name = `annex${k + 1}`;
    slots.push(...annex.slots.map(shiftX(dx)).map((s, i) => ({ ...s, id: `${name}-${i + 1}`, room: name })));
    colliders.push(...annex.colliders.map(shiftRect(dx)));
    boxes[name] = shiftBox(annexBox, dx);
    doors.push({ ...annex.end, id: `${name}-end`, a: name, b: `annex${k + 2}`, at: annex.end.at + dx, kind: 'plug' });
  }

  // 中庭へは第1展示室を通るので、絵が 0 点でも第1展示室は開けておく
  const open = new Set(['entrance', 'michan', 'court', 'room1', ...slots.slice(0, count).map((s) => s.room)]);
  const closed = doors.filter((d) => !(open.has(d.a) && open.has(d.b)));
  colliders.push(...closed.map((d) => block(d, d.kind === 'gate')));
  return { slots, colliders, boxes, doors, closed, open, annexes };
}

// 順路。開いている部屋を順に通り、小展示室か中庭を抜けて玄関へ戻る折れ線
export function tour(layout, plan) {
  const at = (id) => {
    const d = plan.doors.find((x) => x.id === id);
    const u = (d.u0 + d.u1) / 2;
    return d.axis === 'x' ? { x: u, z: d.at } : { x: d.at, z: u };
  };
  const last = ['room4', 'room3', 'room2', 'room1'].find((r) => plan.open.has(r));
  const n = Number(last.at(-1));
  const stops = [at('hall')];
  for (let k = 1; k < n; k++) stops.push(at(`${k}-${k + 1}`));
  if (plan.open.has('small')) stops.push(at('4-small'), at('small-hall'));
  else if (n > 1) stops.push(at(`court-${n}`), at('court-1'), at('hall'));
  else stops.push({ x: layout.rooms.room1.min[0] + 3, z: (layout.rooms.room1.min[2] + layout.rooms.room1.max[2]) / 2 }, at('hall'));
  stops.push({ x: layout.spawn.x, z: layout.spawn.z - 1.5 });

  const points = [{ x: layout.spawn.x, z: layout.spawn.z }];
  for (const stop of stops) points.push(...findPath(points.at(-1), stop, plan.colliders));
  return points;
}

const within = (p, b, m) => p.x > b.min[0] - m && p.x < b.max[0] + m && p.z > b.min[2] - m && p.z < b.max[2] + m;

// いまいる部屋。扉の境目で行ったり来たりしないよう、0.4m はみ出すまでは前の部屋のままにする
export function roomAt(plan, pos, current) {
  if (current && within(pos, plan.boxes[current], 0.4)) return current;
  return Object.keys(plan.boxes).find((name) => within(pos, plan.boxes[name], 0)) ?? current ?? 'entrance';
}

// from の部屋から、開いた扉をいくつ通れば着くか（部屋の名前 → 数）
export function roomSteps(plan, from) {
  const steps = new Map([[from, 0]]);
  const passable = plan.doors.filter((d) => !plan.closed.includes(d));
  for (const [room, n] of steps) { // 足しながら回す
    for (const { a, b } of passable) {
      const next = a === room ? b : b === room ? a : null;
      if (next && !steps.has(next)) steps.set(next, n + 1);
    }
  }
  return steps;
}

// 順路の折れ線に沿って、step ごとに置く床の印。通り道が重なる所には重ねて置かない
export function marks(points, step) {
  const out = [];
  let left = step;
  points.slice(1).forEach((p, i) => {
    const a = points[i];
    const length = Math.hypot(p.x - a.x, p.z - a.z);
    for (; left <= length + 1e-9; left += step) {
      const m = { x: a.x + ((p.x - a.x) * left) / length, z: a.z + ((p.z - a.z) * left) / length, yaw: Math.atan2(a.x - p.x, a.z - p.z) };
      if (out.every((o) => Math.hypot(o.x - m.x, o.z - m.z) > step / 2 + 0.1)) out.push(m);
    }
    left -= length;
  });
  return out;
}
