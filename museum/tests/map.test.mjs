import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planMap } from '../public/js/map.js';
import { planRooms, roomAt } from '../public/js/rooms.js';
import { findPath } from '../public/js/route.js';

const layout = JSON.parse(readFileSync(new URL('../public/models/layout.json', import.meta.url)));
const make = (count) => { const plan = planRooms(layout, count); return { plan, map: planMap(layout, plan) }; };

test('全部の部屋が、図の中に重ならずに並ぶ', () => {
  for (const count of [0, 28, 29, 60]) {
    const { plan, map } = make(count);
    assert.equal(map.rooms.length, Object.keys(plan.boxes).length);
    assert.equal(new Set(map.rooms.map((r) => r.label)).size, map.rooms.length);
    map.rooms.forEach((a, i) => {
      assert.ok(a.left >= 0 && a.top >= 0 && a.left + a.width <= 100.001 && a.top + a.height <= 100.001, a.name);
      for (const b of map.rooms.slice(i + 1)) {
        const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
        const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
        assert.ok(w < 0.01 || h < 0.01, `${a.name} と ${b.name}`);
      }
    });
  }
});

test('入口が下、奥が上。左右は館内と同じ', () => {
  const { map } = make(28);
  const room = (n) => map.rooms.find((r) => r.name === n);
  assert.ok(room('entrance').top > room('room1').top && room('room1').top > room('room2').top);
  assert.ok(room('michan').left < room('entrance').left && room('entrance').left < room('small').left);
});

test('開いている部屋を選ぶと、その部屋の歩ける所に立つ。閉じた部屋は選べない', () => {
  for (const count of [0, 7, 28, 29, 60]) {
    const { plan, map } = make(count);
    for (const r of map.rooms) {
      assert.equal(r.open, plan.open.has(r.name), `${count} 点のとき ${r.name}`);
      if (!r.open) continue;
      assert.equal(roomAt(plan, r.view), r.name);
      const end = findPath(layout.spawn, r.view, plan.colliders)?.at(-1);
      assert.ok(end && Math.hypot(end.x - r.view.x, end.z - r.view.z) < 0.01, `${count} 点のとき ${r.name} に立てない`);
    }
  }
});

test('今いる場所と、開いた扉の位置が、図の部屋と合う', () => {
  const { plan, map } = make(29);
  const p = map.at({ x: 17, z: -14 });
  const annex = map.rooms.find((r) => r.name === 'annex1');
  assert.ok(p.left > annex.left && p.left < annex.left + annex.width && p.top > annex.top && p.top < annex.top + annex.height);
  assert.equal(map.doors.length, plan.doors.length - plan.closed.length + 1); // 正面の入口も入れる
});
