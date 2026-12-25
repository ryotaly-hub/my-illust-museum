import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planRooms, tour, roomAt, roomSteps, marks } from '../public/js/rooms.js';
import { findPath, clearLine } from '../public/js/route.js';
import { standAt } from '../public/js/viewing.js';

const layout = JSON.parse(readFileSync(new URL('../public/models/layout.json', import.meta.url)));
const center = (box) => ({ x: (box.min[0] + box.max[0]) / 2, z: (box.min[2] + box.max[2]) / 2 });
const inside = (p, box) => p.x > box.min[0] && p.x < box.max[0] && p.z > box.min[2] && p.z < box.max[2];
const reach = (plan, to) => {
  const p = findPath(layout.spawn, to, plan.colliders)?.at(-1);
  return !!p && Math.hypot(p.x - to.x, p.z - to.z) < 0.01;
};
const GALLERIES = ['room1', 'room2', 'room3', 'room4', 'small'];

test('絵の数に合わせて部屋が開き、増築の数が決まる', () => {
  for (const [count, open, annexes] of [[0, 1, 0], [1, 1, 0], [6, 1, 0], [7, 2, 0], [18, 3, 0], [24, 4, 0], [25, 5, 0], [28, 5, 0], [29, 5, 1], [36, 5, 1], [37, 5, 2], [100, 5, 9]]) {
    const plan = planRooms(layout, count);
    assert.deepEqual(GALLERIES.filter((r) => plan.open.has(r)), GALLERIES.slice(0, open), `${count} 点`);
    assert.equal(plan.annexes, annexes, `${count} 点`);
    assert.ok(plan.slots.length >= count);
    assert.equal(new Set(plan.slots.map((s) => s.id)).size, plan.slots.length);
    for (const r of ['entrance', 'court', 'michan']) assert.ok(plan.open.has(r));
  }
});

test('開いている部屋のすべての絵の前へ行け、閉じた部屋には入れない', () => {
  for (const count of [0, 6, 7, 18, 24, 28, 29, 40]) {
    const plan = planRooms(layout, count);
    plan.slots.slice(0, count).forEach((slot) => {
      const p = { x: slot.x + Math.sin(slot.yaw) * 2, z: slot.z + Math.cos(slot.yaw) * 2 };
      assert.ok(reach(plan, p), `${count} 点のとき ${slot.id} へ行けない`);
    });
    for (const [name, box] of Object.entries(plan.boxes)) {
      const p = { ...center(box) };
      if (name === 'court') p.z += 3.2;
      if (/room/.test(name)) p.x += 0;
      const spot = findPath(layout.spawn, { x: p.x + 0.9, z: p.z + 0.9 }, plan.colliders)?.at(-1);
      assert.equal(!!spot && inside(spot, box), plan.open.has(name), `${count} 点のとき ${name}`);
    }
  }
});

test('どの絵でも、正面の立つ位置がベンチや壁でふさがれていない', () => {
  const plan = planRooms(layout, 36);
  for (const view of [
    { fov: 60, aspect: 1.6, left: 0, right: 0.27, top: 0, bottom: 0 },
    { fov: 76, aspect: 390 / 844, left: 0, right: 0, top: 0.38, bottom: 0.2 },
    { fov: 60, aspect: 844 / 390, left: 0.18, right: 0.43, top: 0, bottom: 0 },
  ]) {
    for (const slot of [...plan.slots, layout.portrait]) {
      const at = standAt(slot, { w: slot.maxW, h: slot.maxH, below: 0.2 }, view, layout.eye);
      assert.ok(clearLine(at, { x: at.x + 0.001, z: at.z }, plan.colliders), `${slot.id} ${view.aspect.toFixed(2)} ${at.x.toFixed(2)}, ${at.z.toFixed(2)}`);
      assert.ok(reach(plan, at), slot.id);
    }
  }
});

test('順路は、開いている部屋を順に通って玄関へ戻る', () => {
  for (const [count, rooms] of [[6, ['room1']], [12, ['room1', 'room2', 'court']], [18, ['room1', 'room2', 'room3', 'court']],
    [24, ['room1', 'room2', 'room3', 'room4', 'court']], [28, ['room1', 'room2', 'room3', 'room4', 'small']]]) {
    const plan = planRooms(layout, count);
    const points = tour(layout, plan);
    points.slice(1).forEach((p, i) => assert.ok(clearLine(points[i], p, plan.colliders), `${count} 点: ${i} 番目が通れない`));
    const seen = [];
    points.slice(1).forEach((p, i) => {
      for (let t = 0; t <= 1; t += 0.05) {
        const q = { x: points[i].x + (p.x - points[i].x) * t, z: points[i].z + (p.z - points[i].z) * t };
        const name = Object.keys(plan.boxes).find((k) => inside(q, plan.boxes[k]));
        if (name && !seen.includes(name)) seen.push(name);
      }
    });
    assert.deepEqual(seen, ['entrance', ...rooms], `${count} 点`);
    assert.ok(Math.hypot(points.at(-1).x - layout.spawn.x, points.at(-1).z - layout.spawn.z) < 2.5);
  }
});

test('閉じた扉は、柵なら向こうが見え、増築の扉なら見えない', () => {
  const plan = planRooms(layout, 6);
  const kinds = Object.fromEntries(plan.closed.map((d) => [d.id, d.kind]));
  assert.deepEqual(kinds, { 'small-hall': 'gate', '1-2': 'gate', '2-3': 'gate', '3-4': 'gate', '4-small': 'gate',
    '4-annex': 'plug', 'court-2': 'gate', 'court-3': 'gate', 'court-4': 'gate' });
  assert.deepEqual(planRooms(layout, 40).closed.map((d) => d.kind), ['plug']);
});

test('いる部屋がわかる。境目を少し越えただけでは変わらない', () => {
  const plan = planRooms(layout, 36);
  assert.equal(roomAt(plan, layout.spawn), 'entrance');
  assert.equal(roomAt(plan, { x: 0, z: -9 }, 'entrance'), 'room1');
  assert.equal(roomAt(plan, { x: 0, z: -6.2 }, 'entrance'), 'entrance');
  assert.equal(roomAt(plan, { x: 0, z: -6.2 }, 'room1'), 'room1');
  assert.equal(roomAt(plan, { x: 0, z: -6.6 }, 'entrance'), 'room1');
  assert.equal(roomAt(plan, { x: 15, z: -14 }, 'room4'), 'annex1');
});

test('開いた扉をいくつ通れば着くかを数える', () => {
  const steps = roomSteps(planRooms(layout, 44), 'room1');
  assert.deepEqual([...steps].filter(([, n]) => n <= 1).map(([r]) => r).sort(), ['court', 'entrance', 'room1', 'room2']);
  assert.equal(steps.get('room4'), 2);
  assert.equal(steps.get('annex2'), 4);
  assert.equal(roomSteps(planRooms(layout, 6), 'room1').has('room2'), false); // 閉じている
});

test('順路の印は、進む向きを向いて、間をあけて並び、重ならない', () => {
  const list = marks([{ x: 0, z: 0 }, { x: 0, z: -6 }, { x: -6, z: -6 }], 2);
  assert.equal(list.length, 6);
  assert.ok(Math.abs(list[0].yaw) < 1e-9 && Math.abs(list[5].yaw - Math.PI / 2) < 1e-9);
  for (const count of [0, 6, 28]) {
    const all = marks(tour(layout, planRooms(layout, count)), 2);
    assert.ok(all.length >= 4);
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 1, `${count} 点: 印が近すぎる`)));
  }
});
