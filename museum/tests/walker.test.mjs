import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepWalker, inputDir, steer } from '../public/js/walker.js';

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

test('スティック: 横はその場で向きを変え、上下はまっすぐ進む。少しずれても同じ', () => {
  const tilt = (degrees, r = 1) => steer({ x: r * Math.sin(degrees * Math.PI / 180), y: r * Math.cos(degrees * Math.PI / 180) });
  assert.deepEqual(steer({ x: 0, y: 0 }), { ahead: 0, turn: 0 });
  for (const d of [75, 90, 105]) assert.ok(tilt(d).turn > 0.8 && tilt(d).ahead === 0, `${d} 度`);
  for (const d of [-75, -90, -105]) assert.ok(tilt(d).turn < -0.8 && tilt(d).ahead === 0, `${d} 度`);
  for (const d of [-6, 0, 6]) assert.ok(tilt(d).ahead > 0.95 && tilt(d).turn === 0, `${d} 度`);
  assert.ok(tilt(180).ahead < -0.95 && tilt(180).turn === 0);
  assert.ok(tilt(90, 0.5).turn < tilt(90).turn && tilt(0, 0.5).ahead < tilt(0).ahead, '浅く倒せばゆっくり');
});

test('スティック: 斜めでは、そちらへ曲がりながら進む', () => {
  for (const side of [1, -1]) {
    const s = steer({ x: side * Math.SQRT1_2, y: Math.SQRT1_2 });
    assert.ok(s.ahead > 0.4 && s.turn * side > 0.2);
  }
});

test('スティックを横に倒しても、横歩きはしない', () => {
  assert.deepEqual(inputDir(new Set(), { x: 1, y: 0 }, 0.7), { x: 0, z: 0 });
});
