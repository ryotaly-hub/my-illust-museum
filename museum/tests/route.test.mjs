import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clearLine, sees, findPath, createAutoWalk } from '../public/js/route.js';
import { stepWalker } from '../public/js/walker.js';
import { standAt } from '../public/js/viewing.js';

const layout = JSON.parse(readFileSync(new URL('../public/models/layout.json', import.meta.url)));
const { colliders, slots, spawn } = layout;
const R = 0.35;
const inside = (p) => colliders.some((c) => p.x > c.minX - R + 1e-6 && p.x < c.maxX + R - 1e-6 && p.z > c.minZ - R + 1e-6 && p.z < c.maxZ + R - 1e-6);

// 実際に 1 コマずつ歩かせる
function walk(from, path, end, seconds = 40) {
  const auto = createAutoWalk();
  auto.go(path, end, colliders);
  let pos = { x: from.x, z: from.z };
  let yaw = from.yaw ?? 0;
  let pitch = 0;
  let t = 0;
  let widest = 0;  // いちばん大きく振り向いた角度
  const rates = [];
  for (; auto.active && t < seconds; t += 1 / 60) {
    const s = auto.step(pos, yaw, pitch, 1 / 60);
    rates.push(Math.abs(s.yaw - yaw) * 60);
    widest = Math.max(widest, Math.abs(s.yaw - (from.yaw ?? 0)));
    pos = stepWalker(pos, s.dir, 1 / 60, colliders);
    assert.ok(!inside(pos), `壁の中 ${pos.x}, ${pos.z}`);
    ({ yaw, pitch } = s);
  }
  return { pos, yaw, t, active: auto.active, rates, widest };
}

test('玄関から、どの絵の正面にも壁を抜けずに歩いて着き、絵を向く', () => {
  for (const slot of slots) {
    const end = standAt(slot, { w: slot.maxW, h: slot.maxH }, { fov: 60, aspect: 1.6, left: 0, right: 0.27, top: 0, bottom: 0 }, layout.eye);
    const r = walk(spawn, findPath(spawn, end, colliders), end);
    assert.equal(r.active, false, `${slot.id} に着かない`);
    assert.ok(Math.hypot(r.pos.x - end.x, r.pos.z - end.z) < 0.2, slot.id);
    assert.ok(Math.abs(Math.sin((r.yaw - end.yaw) / 2)) < 0.02, `${slot.id} を向いていない`);
    assert.ok(r.t < (slot.room === 'room1' ? 15 : 30), `${slot.id} まで ${r.t} 秒`);
  }
});

test('ベンチの向こうへは、よけて歩く', () => {
  const from = { x: -4.9, z: -8 };
  const to = { x: -4.9, z: -11.8 };
  assert.equal(clearLine(from, to, colliders, R), false);
  const path = findPath(from, to, colliders);
  assert.ok(path.length >= 2);
  assert.ok(Math.hypot(...['x', 'z'].map((k) => walk(from, path).pos[k] - to[k])) < 0.2);
});

test('まっすぐ行けるなら、寄り道しない', () => {
  assert.deepEqual(findPath(spawn, { x: 0, z: -4 }, colliders), [{ x: 0, z: -4 }]);
});

test('壁のきわを押したら近くまで行き、届かない所なら動かない', () => {
  const p = findPath(spawn, { x: 3.9, z: -3 }, colliders).at(-1);
  assert.ok(!inside(p) && Math.hypot(p.x - 3.9, p.z + 3) < 1);
  assert.equal(findPath(spawn, { x: 0, z: -18 }, colliders), null);
  assert.equal(findPath(spawn, { x: 0, z: 40 }, colliders), null);
});

test('壁の向こうは見えない。低いベンチの向こうは見える', () => {
  assert.equal(sees({ x: 0, z: -4 }, { x: 0, z: -9 }, colliders), true); // 扉枠を通して
  assert.equal(sees({ x: 3, z: -4 }, { x: 3, z: -9 }, colliders), false);
  assert.equal(sees({ x: -4.9, z: -8 }, { x: -4.9, z: -11.8 }, colliders), true);
});

test('何かに引っかかって進めないときは、自動の歩きをやめる', () => {
  const auto = createAutoWalk();
  auto.go([{ x: 5, z: 0 }]);
  for (let t = 0; t < 3; t += 1 / 60) auto.step({ x: 0, z: 0 }, 0, 0, 1 / 60);
  assert.equal(auto.active, false);
});

test('取り消すと、すぐ止まる', () => {
  const auto = createAutoWalk();
  auto.go([{ x: 5, z: 0 }]);
  auto.cancel();
  assert.equal(auto.active, false);
});

const desk = { fov: 60, aspect: 1.6, left: 0, right: 0.27, top: 0, bottom: 0 };
const front = (slot) => standAt(slot, { w: slot.maxW, h: slot.maxH }, desk, layout.eye);

test('同じ壁の隣の絵へは、振り返らずに横へ移る', () => {
  const [a, b] = [front(slots[1]), front(slots[2])];
  for (const [from, to] of [[a, b], [b, a]]) {
    const r = walk(from, findPath(from, to, colliders), to);
    assert.ok(Math.hypot(r.pos.x - to.x, r.pos.z - to.z) < 0.2);
    assert.ok(r.widest < 0.1, `${r.widest} ラジアン振り向いた`);
  }
});

test('向きを変えるときは、ゆっくり動き出し、速く回りすぎない', () => {
  for (const [i, j] of [[0, 1], [1, 5], [5, 1], [3, 0]]) {
    const [from, to] = [front(slots[i]), front(slots[j])];
    const { rates, t } = walk(from, findPath(from, to, colliders), to);
    assert.ok(Math.max(...rates) < 1.45, `最大 ${Math.max(...rates)}`);
    assert.ok(rates[5] < 0.5, `0.1 秒後に ${rates[5]}`);
    assert.ok(t < 12, `${t} 秒かかる`);
  }
});
