import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { lookAt, createSpinner, TURNS } from '../public/js/eyes.js';

// 中心のまわりを turns 周する。step はミリ秒
function circle(spinner, turns, { from = 0, r = 0.3, step = 16, at = 0 } = {}) {
  const n = Math.ceil(Math.abs(turns) * 20);
  let t = at;
  for (let i = 0; i <= n; i++, t += step) {
    const a = from + (turns * 2 * Math.PI * i) / n;
    spinner.add(Math.cos(a) * r, Math.sin(a) * r, t);
  }
  return t;
}

test('瞳は見る先へ寄るが、白目からはみ出さない', () => {
  assert.deepEqual(lookAt({ x: 1, y: 1 }, { x: 1.02, y: 1 }, 0.1), { x: 0.020000000000000018, y: 0 });
  const far = lookAt({ x: 0, y: 0 }, { x: -30, y: 40 }, 0.1);
  assert.ok(Math.abs(far.x + 0.06) < 1e-9 && Math.abs(far.y - 0.08) < 1e-9);
  assert.deepEqual(lookAt({ x: 0, y: 0 }, { x: 0, y: 0 }, 0.1), { x: 0, y: 0 });
});

test('どちら向きでも、回した数を数える', () => {
  for (const way of [1, -1]) {
    const s = createSpinner();
    circle(s, way * (TURNS - 0.5));
    assert.ok(s.turns < TURNS && s.turns > TURNS - 0.6);
    circle(s, way * 0.6, { from: -way * Math.PI, at: 3000 + 20 });
    assert.ok(s.turns >= TURNS, String(s.turns));
  }
});

test('往復したり横切ったりしただけでは、増えていかない', () => {
  const s = createSpinner();
  for (let i = 0; i < 400; i++) s.add(Math.sin(i / 5) * 0.4, 0.06, i * 16);
  assert.ok(s.turns < 1, String(s.turns));
});

test('少し休んでも続きから数え、長く休むと初めから数える', () => {
  const s = createSpinner();
  const t = circle(s, 5);
  s.add(0.3, 0, t + 1000);
  assert.ok(s.turns > 4.9);
  s.add(0.3, 0, t + 4000);
  assert.equal(s.turns, 0);
  circle(s, 3, { at: t + 4000 });
  s.reset();
  assert.equal(s.turns, 0);
});

test('中心のすぐ近くの細かい揺れは数えない', () => {
  const s = createSpinner();
  circle(s, 8, { r: 0.02 });
  assert.equal(s.turns, 0);
});

const own = new URL('../public/portrait/artist.json', import.meta.url); // git に入れないので、手元にだけある
for (const [name, file] of [['仮', new URL('../public/sample/artist.json', import.meta.url)], ['本物', own]]) test(`${name}の肖像の目は左右にあり、瞳が中に収まる`, { skip: !existsSync(file) }, () => {
  const { eyes, pupil, width, height, image } = JSON.parse(readFileSync(file));
  assert.ok(image && width > 0 && height > 0);
  assert.equal(eyes.length, 2);
  assert.ok(eyes[0].x + eyes[0].r < eyes[1].x - eyes[1].r);
  for (const e of eyes) {
    assert.ok(pupil.r < e.r);
    assert.ok(e.x - e.r > 0 && e.x + e.r < 1 && e.y - e.r > 0 && e.y + e.r < height / width);
  }
});
