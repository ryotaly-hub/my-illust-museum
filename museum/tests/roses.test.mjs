import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOST, rosePlace } from '../public/js/roses.js';

test('最初の花は絵の真ん中。何輪でも額の幅と壁ぎわに収まり、同じ所に重ならない', () => {
  for (const w of [0.6, 1.2, 2.6]) {
    const places = Array.from({ length: MOST }, (_, k) => rosePlace(k, w));
    assert.ok(Math.abs(places[0].x) < 0.05, `${places[0].x}`);
    for (const p of places) {
      const [headX, headZ] = [p.x + Math.sin(p.yaw) * 0.55, p.z + Math.cos(p.yaw) * 0.55];
      assert.ok(Math.abs(p.x) <= w / 2 && Math.abs(headX) <= w / 2 + 0.4, `${w}: ${JSON.stringify(p)}`);
      assert.ok(p.z > 0.02 && headZ < 0.8, `${w}: ${JSON.stringify(p)}`); // 歩く人は壁から 0.35m より近づけない
    }
    for (const [i, a] of places.entries()) for (const b of places.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 0.01, `${w}: ${i}`);
  }
});
