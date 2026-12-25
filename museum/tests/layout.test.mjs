import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stepWalker } from '../public/js/walker.js';
import { standAt, freeView } from '../public/js/viewing.js';
import { belowPortrait } from '../public/js/cat.js';
import { opening, DURATION } from '../public/js/opening.js';

import { planRooms } from '../public/js/rooms.js';

const base = JSON.parse(readFileSync(new URL('../public/models/layout.json', import.meta.url)));
const plan = planRooms(base, 36); // 増築を 1 室つないだ、全部の部屋が開いた状態
const layout = { ...base, colliders: plan.colliders, slots: plan.slots };
const RADIUS = 0.35;
const rooms = Object.values(plan.boxes);

const distance = (p, c) => Math.hypot(
  Math.max(c.minX - p.x, 0, p.x - c.maxX),
  Math.max(c.minZ - p.z, 0, p.z - c.maxZ),
);
const canStand = (p) => layout.colliders.every((c) => distance(p, c) >= RADIUS - 1e-6);
const inRooms = (p, m = 0) => rooms.some((r) => p.x >= r.min[0] - m && p.x <= r.max[0] + m && p.z >= r.min[2] - m && p.z <= r.max[2] + m);
const walk = (p, dir, seconds) => {
  for (let t = 0; t < seconds; t += 0.05) {
    p = stepWalker(p, dir, 0.05, layout.colliders);
    assert.ok(inRooms(p, 0.2), `館の外に出た: ${JSON.stringify(p)}`);
  }
  return p;
};

test('開始位置と確認用の地点に立てる', () => {
  assert.equal(layout.eye, 1.6);
  for (const p of [layout.spawn, ...Object.values(layout.views)]) {
    assert.ok(canStand(p) && inRooms(p), JSON.stringify(p));
  }
});

test('絵は増築を含めて36点。id が重複せず、部屋の中にあり、同じ壁の額が重ならない', () => {
  const { slots } = layout;
  assert.equal(slots.length, 36);
  assert.equal(new Set(slots.map((s) => s.id)).size, 36);
  for (const s of slots) {
    assert.ok(inRooms(s, 0.01));
    assert.ok(s.y - s.maxH / 2 > 0.3 && s.y + s.maxH / 2 < 4);
  }
  for (const a of slots) for (const b of slots) {
    if (a.id >= b.id || a.yaw !== b.yaw || a.room !== b.room) continue;
    const gap = Math.hypot(a.x - b.x, a.z - b.z) - (a.maxW + b.maxW) / 2;
    assert.ok(gap > 0.3, `${a.id} と ${b.id} が近すぎる`);
  }
});

test('どの絵も正面 1.8m に立てる', () => {
  for (const s of layout.slots) {
    const p = { x: s.x + Math.sin(s.yaw) * 1.8, z: s.z + Math.cos(s.yaw) * 1.8 };
    assert.ok(canStand(p) && inRooms(p), s.id);
  }
});

test('玄関からまっすぐ進むと第1展示室に入る', () => {
  assert.ok(walk(layout.spawn, { x: 0, z: -1 }, 6).z < -6.5);
});

test('みっちゃんの間の入口を通れる', () => {
  assert.ok(walk({ x: 0, z: -3 }, { x: -1, z: 0 }, 6).x < -4.5);
});

test('黒猫は、みっちゃんの肖像の下の床にいて、通り抜けられない', () => {
  const { cat, portrait } = layout;
  assert.equal(cat.room, 'michan');
  assert.ok(portrait.z - cat.z > 0.5 && portrait.z - cat.z < portrait.maxW / 2, '肖像の右端のあたりにいる'); // 肖像に向かって右が -z
  assert.ok(cat.x - portrait.x > 0.25 && cat.x - portrait.x < 0.8, '壁のすぐ前にいる');
  assert.ok(!canStand(cat));
  const end = walk({ x: -6, z: cat.z }, { x: -1, z: 0 }, 8);
  assert.ok(end.x > cat.x + 0.4, `猫に重なった: ${end.x}`);
});

test('オープニングの黒猫は、入口の扉の右に座り、歩く人とぶつからない', () => {
  const { doorCat } = layout;
  assert.ok(doorCat.x > 1.3 && doorCat.x < 2.1, '扉の枠と、入口の右の壁の間にいる');
  assert.ok(doorCat.z > 0.3 && doorCat.z < 1.7, '軒下にいる');
  const view = JSON.parse(readFileSync(new URL('../public/models/exterior.json', import.meta.url))).view;
  for (let t = 0; t <= DURATION; t += 0.05) {
    const s = opening(t, view, layout.spawn);
    assert.ok(Math.hypot(s.x - doorCat.x, s.z - doorCat.z) > 1, `${t.toFixed(2)} 秒`);
  }
});

test('みっちゃんの肖像の前に立つと、下にいる黒猫も画面に入り、スティックと重ならない', () => {
  const { cat, portrait } = layout;
  for (const [name, w, h, fov] of [['パソコン', 1280, 720, 60], ['iPad 横', 1180, 820, 60], ['iPhone 縦', 390, 844, 76]]) {
    const size = { w: 1.9, h: portrait.maxH };
    const p = standAt(portrait, { ...size, below: belowPortrait(portrait, size.h) }, freeView(w, h, fov), layout.eye);
    const t = Math.tan((fov * Math.PI) / 360);
    const depth = p.x - cat.x;                                    // 肖像は東を向いているので、正面に立つと奥が -x
    const across = (p.z - cat.z) / (depth * t * (w / h));         // 画面の右端が 1
    const up = Math.tan(Math.atan((0.02 - layout.eye) / depth) - p.pitch) / t; // 足元。画面の下端が -1
    assert.ok(up > -1, `${name}: 足元が切れる（${up.toFixed(2)}）`);
    const left = ((across + 1) / 2) * w - (0.2 / (depth * t * 2)) * h; // 猫の左端（画素）
    assert.ok(left > 24 + 120, `${name}: スティックに重なる（${left.toFixed(0)}）`);
  }
});

test('どちらへ歩き続けても館の外に出ない', () => {
  const d = Math.SQRT1_2;
  const dirs = [[0, -1], [0, 1], [1, 0], [-1, 0], [d, d], [d, -d], [-d, d], [-d, -d]];
  for (const start of [layout.spawn, layout.views.room1, layout.views.art, { x: -5.5, z: -3 }, ...Object.values(layout.views)]) {
    for (const [x, z] of dirs) walk(walk(start, { x, z }, 20), { x: -z, z: x }, 20);
  }
});
