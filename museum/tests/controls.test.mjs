import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createControls } from '../public/js/controls.js';
import { createQuality } from '../public/js/quality.js';

function setup() {
  const el = () => Object.assign(new EventTarget(), {
    setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 120, height: 120 }),
    firstElementChild: { style: {} },
  });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const canvas = el();
  const stickEl = el();
  const fire = (target, type, props = {}) => target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), props));
  return { win, doc, canvas, stickEl, fire, c: createControls(canvas, { win, doc, stickEl }) };
}

for (const [name, leave] of [
  ['画面を離れる', ({ fire, win }) => fire(win, 'blur')],
  ['タブが隠れる', ({ fire, doc }) => { doc.hidden = true; fire(doc, 'visibilitychange'); }],
  ['画面を回転する', ({ fire, win }) => fire(win, 'orientationchange')],
]) {
  test(`キーとスティックを押したまま${name}と、歩きが止まる`, () => {
    const s = setup();
    s.fire(s.win, 'keydown', { code: 'KeyW' });
    s.fire(s.stickEl, 'pointerdown', { pointerId: 1, clientX: 60, clientY: 0 });
    assert.ok(s.c.keys.has('KeyW') && s.c.stick.y > 0.9);
    leave(s);
    assert.equal(s.c.keys.size, 0);
    assert.deepEqual({ ...s.c.stick }, { x: 0, y: 0 });
  });
}

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  test(`スティックの指が離れたら止まる（${type}）`, () => {
    const s = setup();
    s.fire(s.stickEl, 'pointerdown', { pointerId: 1, clientX: 120, clientY: 60 });
    assert.ok(s.c.stick.x > 0.9);
    s.fire(s.stickEl, type, { pointerId: 1 });
    assert.deepEqual({ ...s.c.stick }, { x: 0, y: 0 });
  });
}

test('スティックを倒しながら、別の指で見回せる', () => {
  const s = setup();
  s.fire(s.stickEl, 'pointerdown', { pointerId: 1, clientX: 60, clientY: 0 });
  s.fire(s.canvas, 'pointerdown', { pointerId: 2, clientX: 300, clientY: 200 });
  s.fire(s.canvas, 'pointermove', { pointerId: 2, clientX: 200, clientY: 200 });
  assert.ok(s.c.yaw !== 0 && s.c.stick.y > 0.9);
});

test('上下の見回しは60度まで', () => {
  const s = setup();
  s.fire(s.canvas, 'pointerdown', { pointerId: 1, clientX: 0, clientY: 0 });
  s.fire(s.canvas, 'pointermove', { pointerId: 1, clientX: 0, clientY: 99999 });
  assert.ok(Math.abs(Math.abs(s.c.pitch) - Math.PI / 3) < 1e-9);
});

test('Cmd などと同時に押したキーでは歩かない', () => {
  const s = setup();
  s.fire(s.win, 'keydown', { code: 'KeyW', metaKey: true });
  assert.equal(s.c.keys.size, 0);
});

test('30コマを2秒下回ったら画素を粗くし、1より下げない', () => {
  const q = createQuality(2);
  const run = (fps, seconds) => { for (let t = 0; t < seconds; t += 1 / fps) q.tick(1 / fps); };
  run(60, 5);
  assert.equal(q.ratio, 2);
  run(20, 4); // 2 秒ごとに平均を見るので、遅くとも 4 秒で 1 段下がる
  assert.ok(q.ratio < 2);
  run(20, 60);
  assert.equal(q.ratio, 1);
});

test('タブに戻った直後の長い空白では画質を下げない', () => {
  const q = createQuality(2);
  for (let i = 0; i < 20; i++) { q.tick(5); for (let k = 0; k < 60; k++) q.tick(1 / 60); }
  assert.equal(q.ratio, 2);
});

// 60Hz の画面では 1 コマが 16.7ms の倍数になり、重い機種では速いコマと遅いコマが混ざる
for (const [name, frames, expected] of [
  ['33ms と 50ms が交互（平均24コマ）', [1 / 30, 1 / 20], 1],
  ['17ms と 67ms が交互（平均24コマ）', [1 / 60, 1 / 15], 1],
  ['30コマに制限された機種', [1 / 30], 2],
]) {
  test(`画質の調整: ${name}`, () => {
    const q = createQuality(2);
    for (let t = 0, i = 0; t < 60; i++) { const dt = frames[i % frames.length]; q.tick(dt); t += dt; }
    assert.equal(q.ratio, expected);
  });
}
