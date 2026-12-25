import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatDate, captionOf, standAt, facing, pick, onWall, freeView, aimFrom } from '../public/js/viewing.js';

import { planRooms } from '../public/js/rooms.js';
import { findPath } from '../public/js/route.js';

const layout = JSON.parse(readFileSync(new URL('../public/models/layout.json', import.meta.url)));

test('作成日は、わかっているところまで表示する', () => {
  for (const [value, text] of [
    ['2019', '2019年'], ['2019-05', '2019年5月'], ['2019-05-03', '2019年5月3日'],
    ['', ''], [undefined, ''], [null, ''], ['むかし', ''], ['2019-13', ''], ['2019-05-40', ''],
  ]) assert.equal(formatDate(value), text, String(value));
});

test('解説は、空の項目を見出しごと出さない', () => {
  assert.deepEqual(captionOf({ title: 'A', date: '2020', concept: 'こ', thoughts: 'お' }), {
    title: 'A', date: '2020年', sections: [{ label: 'コンセプト', text: 'こ' }, { label: '込めた思い', text: 'お' }],
  });
  assert.deepEqual(captionOf({ title: 'み', about: 'こんにちは' }).sections, [{ label: '自己紹介', text: 'こんにちは' }]);
  assert.deepEqual(captionOf({ title: 'A', concept: '  \n', thoughts: null }), { title: 'A', date: '', sections: [] });
});

// 立った位置から見て、絵の四隅が画面のどこに来るか（左下 -1,-1 〜 右上 1,1）
function onScreen(slot, size, view, at) {
  const t = Math.tan((view.fov * Math.PI) / 360);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const wx = slot.x + Math.cos(slot.yaw) * a * size.w / 2 - at.x;
    const wz = slot.z - Math.sin(slot.yaw) * a * size.w / 2 - at.z;
    const wy = slot.y + b * size.h / 2 - layout.eye;
    const right = wx * Math.cos(at.yaw) - wz * Math.sin(at.yaw);
    const ahead = -wx * Math.sin(at.yaw) - wz * Math.cos(at.yaw);
    const depth = ahead * Math.cos(at.pitch) + wy * Math.sin(at.pitch);
    const up = wy * Math.cos(at.pitch) - ahead * Math.sin(at.pitch);
    return { x: right / (depth * t * view.aspect), y: up / (depth * t) };
  });
}

for (const [name, view] of [
  ['パソコン（解説は右）', { fov: 60, aspect: 1.6, left: 0, right: 0.27, top: 0, bottom: 0 }],
  ['スマホ縦（解説は上）', { fov: 76, aspect: 390 / 844, left: 0, right: 0, top: 0.32, bottom: 0.18 }],
]) {
  test(`正面に立つと、どの絵も額ごと、解説を除いた場所に収まる: ${name}`, () => {
    for (const slot of layout.slots) {
      const size = { w: slot.maxW, h: slot.maxH };
      for (const p of onScreen(slot, size, view, standAt(slot, size, view, layout.eye))) {
        assert.ok(p.x >= -1 + 2 * view.left - 0.02 && p.x <= 1 - 2 * view.right + 0.02, `${slot.id} 横 ${p.x}`);
        assert.ok(p.y >= -1 + 2 * view.bottom - 0.02 && p.y <= 1 - 2 * view.top + 0.02, `${slot.id} 縦 ${p.y}`);
      }
    }
  });
}

test('絵の正面に立って絵を向いているときだけ、その絵の前にいると判断する', () => {
  const view = { fov: 60, aspect: 1.6, left: 0, right: 0.27, top: 0, bottom: 0 };
  layout.slots.forEach((slot, i) => {
    const at = standAt(slot, { w: slot.maxW, h: slot.maxH }, view, layout.eye);
    assert.equal(facing(at, at.yaw, layout.slots, -1, layout.colliders), i, slot.id);
    assert.equal(facing(at, at.yaw + Math.PI, [slot], -1, layout.colliders), -1, `${slot.id} に背を向けている`);
    assert.equal(facing(at, at.yaw + Math.PI * 4, layout.slots, -1, layout.colliders), i, '何周回っても同じ');
  });
  assert.equal(facing(layout.spawn, 0, layout.slots, -1, layout.colliders), -1);
});

test('境目では、いま見ている絵を保つ', () => {
  const slot = { x: 0, y: 1.65, z: 0, yaw: 0, maxW: 1.8, maxH: 1.8 };
  const edge = { x: 0, z: 5 };
  assert.equal(facing(edge, 0, [slot], -1, []), -1);
  assert.equal(facing(edge, 0, [slot], 0, []), 0);
  assert.equal(facing({ x: 0, z: 6 }, 0, [slot], 0, []), -1);
});

test('壁の向こうの絵の前にいるとは判断しない', () => {
  const slot = { x: 0, y: 1.65, z: 0, yaw: 0, maxW: 1.8, maxH: 1.8 };
  const wall = { minX: -5, maxX: 5, minZ: 1, maxZ: 1.3 };
  assert.equal(facing({ x: 0, z: 3 }, 0, [slot], -1, [wall]), -1);
  assert.equal(facing({ x: 0, z: 3 }, 0, [slot], -1, [{ ...wall, low: true }]), 0);
});

test('押した先が絵か床かを見分ける。壁の向こうは押せない', () => {
  const { colliders, eye } = layout;
  const slots = layout.slots.filter((s) => s.room === 'room1');
  const sizes = slots.map((s) => ({ w: s.maxW, h: s.maxH }));
  const press = (from, to) => pick({ x: from.x, y: eye, z: from.z }, { x: to.x - from.x, y: to.y - eye, z: to.z - from.z }, slots, sizes, colliders);
  const middle = { x: -5, z: -8 };
  slots.forEach((slot, i) => assert.deepEqual(press(middle, slot), { work: i }, slot.id));
  const floor = press(middle, { x: -2, y: 0, z: -9 }).floor;
  assert.ok(Math.hypot(floor.x + 2, floor.z + 9) < 1e-6);
  assert.equal(press(middle, { x: -5, y: 4.9, z: -13 }), null);        // 壁の上のほう
  assert.equal(press({ x: 3, z: -3 }, { x: 3, y: 0, z: -9 }), null);   // 壁の向こうの床
  assert.ok(Math.abs(press({ x: 0, z: -9 }, { x: 0, y: 0, z: -14 }).floor.z + 14) < 1e-6); // ガラスの向こうの中庭
  assert.equal(press({ x: 3, z: -3 }, slots[0]), null);                // 壁の向こうの絵
  assert.deepEqual(press({ x: 3.5, z: -4.9 }, slots[4]), { work: 4 });     // 扉枠ごしに見える絵
});

test('額の下のパネルも、画面に収まる', () => {
  const view = { fov: 60, aspect: 1.6, left: 0, right: 0.27, top: 0, bottom: 0 };
  for (const slot of layout.slots) {
    const size = { w: slot.maxW, h: slot.maxH, below: 0.25 };
    const at = standAt(slot, size, view, layout.eye);
    const low = onScreen({ ...slot, y: slot.y - 0.25 }, size, view, at);
    assert.ok(Math.min(...low.map((p) => p.y)) >= -1, slot.id);
  }
});

for (const [width, height] of [[1920, 1080], [1440, 900], [1280, 720], [1024, 768], [1180, 820], [900, 800], [760, 600], [844, 390], [932, 430], [390, 844], [430, 932], [768, 1024], [820, 1180]]) {
  test(`${width}×${height}: ベンチなどでずれて立っても、どの絵も解説の下に隠れない`, () => {
    const plan = planRooms(layout, 36);
    const view = freeView(width, height, width < height ? 76 : layout.fov);
    for (const slot of [...plan.slots, layout.portrait]) {
      const size = { w: slot.maxW, h: slot.maxH, below: 0.2 };
      const end = standAt(slot, size, view, layout.eye);
      const pos = findPath(layout.spawn, end, plan.colliders).at(-1);
      const at = { ...end, ...pos, yaw: aimFrom(slot, pos, view) };
      for (const p of onScreen(slot, { ...size, w: size.w - 0.1 }, view, at)) {
        assert.ok(p.x >= -1.02 && p.x <= 1 - 2 * view.right + 0.04, `${slot.id} 横 ${p.x.toFixed(2)}（右端 ${(1 - 2 * view.right).toFixed(2)}）`);
      }
      assert.equal(facing(pos, at.yaw, plan.slots.concat(layout.portrait), -1, plan.colliders), plan.slots.concat(layout.portrait).indexOf(slot), `${slot.id} の解説が出ない`);
    }
  });
}

test('画面の先が、絵の面のどこに当たるか。裏側や、面と平行な向きなら null', () => {
  const slot = { x: -9.85, y: 1.75, z: -3, yaw: Math.PI / 2 }; // 東を向いた壁。向かって右は -z
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`);
  const p = onWall({ x: -7.85, y: 1.6, z: -3 }, { x: -1, y: 0.1, z: -0.2 }, slot);
  near(p.x, 0.4);
  near(p.y, 0.05);
  near(p.t, 2);
  assert.equal(onWall({ x: -7.85, y: 1.6, z: -3 }, { x: 1, y: 0, z: 0 }, slot), null);
  assert.equal(onWall({ x: -7.85, y: 1.6, z: -3 }, { x: 0, y: 0, z: 1 }, slot), null);
});
