import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepWalker, inputDir } from '../public/js/walker.js';

const wall = [{ minX: -5, maxX: 5, minZ: -3.2, maxZ: -3 }];

test('何もなければ速さどおり進む', () => {
  const p = stepWalker({ x: 0, z: 0 }, { x: 0, z: -1 }, 0.05, []);
  assert.ok(Math.abs(p.z + 0.1) < 1e-9);
});

test('壁の手前で、体の半径を残して止まる', () => {
  let p = { x: 0, z: -2 };
  for (let i = 0; i < 200; i++) p = stepWalker(p, { x: 0, z: -1 }, 0.016, wall);
  assert.ok(p.z >= -2.65 - 1e-6 && p.z < -2.55);
});

test('斜めに当たると壁沿いに滑る', () => {
  const p = stepWalker({ x: 0, z: -2.65 }, { x: 0.7, z: -0.7 }, 0.05, wall);
  assert.ok(p.x > 0.05 && p.z >= -2.65 - 1e-6);
});

test('1コマが10秒空いても壁を抜けない', () => {
  const p = stepWalker({ x: 0, z: 0 }, { x: 0, z: -1 }, 10, wall);
  assert.ok(p.z >= -0.2 - 1e-9); // 1回に進むのは 0.1 秒分まで
});

test('斜め入力でも速くならない', () => {
  const d = inputDir(new Set(['KeyW', 'KeyD']), { x: 0, y: 0 }, 0);
  assert.ok(Math.abs(Math.hypot(d.x, d.z) - 1) < 1e-9 && d.x > 0 && d.z < 0);
});

test('矢印キーは WASD と同じ。左90度を向けば前は -X', () => {
  const d = inputDir(new Set(['ArrowUp']), { x: 0, y: 0 }, Math.PI / 2);
  assert.ok(Math.abs(d.x + 1) < 1e-9 && Math.abs(d.z) < 1e-9);
});

test('入力がなければ止まる', () => {
  assert.deepEqual(inputDir(new Set(), { x: 0, y: 0 }, 1), { x: 0, z: 0 });
});
