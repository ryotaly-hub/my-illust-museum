import { test } from 'node:test';
import assert from 'node:assert/strict';
import { opening, DURATION } from '../public/js/opening.js';

const from = { x: 2.4, z: 18.5, yaw: 0.09, pitch: 0.07 };
const to = { x: 0, z: -1, yaw: 0, pitch: 0 };
const at = (t) => opening(t, from, to);
const times = Array.from({ length: 401 }, (_, i) => (DURATION * i) / 400);

test('始めの場所から玄関まで、15 秒以内に着く', () => {
  assert.ok(DURATION <= 15);
  const a = at(0);
  assert.deepEqual([a.x, a.z, a.yaw, a.pitch, a.door, a.glow, a.done], [2.4, 18.5, 0.09, 0.07, 0, 0, false]);
  for (const t of [DURATION, DURATION + 100]) { // 別のタブを見ていて、時間が大きく飛んだとき
    const b = at(t);
    assert.deepEqual([b.x, b.z, b.yaw, b.pitch, b.glow, b.done], [0, -1, 0, 0, 0, true]);
  }
});

test('後戻りも急な動きもなく進む', () => {
  for (let i = 1; i < times.length; i++) {
    const [a, b] = [at(times[i - 1]), at(times[i])];
    assert.ok(b.z <= a.z && b.door >= a.door, `${times[i]} 秒`);
    assert.ok((a.z - b.z) / (times[i] - times[i - 1]) < 4, `${times[i]} 秒で速すぎる`);
  }
});

test('扉は、着く前に開ききり、通り抜けるときに体が枠や扉にぶつからない', () => {
  for (const p of times.map(at)) {
    if (p.z < 1.6) assert.equal(p.door, 1, `z ${p.z}`);
    if (p.z < 2.2) assert.ok(Math.abs(p.x) < 0.3, `z ${p.z} で x ${p.x}`);
  }
});

test('外は明るく、玄関に着くまでに館内の明るさになる', () => {
  assert.ok(at(0).bright > 1.1);
  assert.equal(at(DURATION).bright, 1);
  for (const p of times.map(at)) if (p.z < 0) assert.equal(p.bright, 1);
});

test('光は敷居のあたりで強まり、画面を真っ白にはしない', () => {
  const list = times.map(at);
  const peak = list.reduce((a, b) => (b.glow > a.glow ? b : a));
  assert.ok(peak.z < 1 && peak.z > -0.6 && peak.glow > 0.3 && peak.glow < 0.8, JSON.stringify(peak));
  for (const p of list) if (p.z > 4) assert.equal(p.glow, 0);
});
