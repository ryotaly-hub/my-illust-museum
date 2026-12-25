import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBlink } from '../public/js/cat.js';

test('黒猫は、たまにまばたきする。必ず閉じきり、また開く', () => {
  let seed = 7;
  const blink = createBlink(() => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; });
  const lids = Array.from({ length: 120 * 60 }, (_, i) => blink(500 + i / 60)); // 2 分間。時刻は途中から始まる
  assert.ok(lids.every((v) => v >= 0 && v <= 1));
  assert.equal(lids[0], 0);
  const starts = lids.flatMap((v, i) => (v > 0 && lids[i - 1] === 0 ? [i] : []));
  assert.ok(starts.length >= 12 && starts.length <= 40, `2 分間に ${starts.length} 回`);
  for (const [k, i] of starts.slice(0, -1).entries()) assert.equal(Math.max(...lids.slice(i, starts[k + 1])), 1, '閉じきらない');
  assert.ok(lids.filter((v) => v > 0).length / lids.length < 0.08, '目を閉じている時間が長い');
});
