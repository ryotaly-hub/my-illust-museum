import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawingOrder } from '../public/js/drawing.js';

// 紙の上に四角を並べた絵。[左, 上, 幅, 高さ, 色]
function sheet(w, h, marks, paper = [250, 248, 244]) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let color = paper;
    for (const [l, t, mw, mh, c] of marks) if (x >= l && x < l + mw && y >= t && y < t + mh) color = c;
    px.set([...color, 255], (y * w + x) * 4);
  }
  return px;
}
const INK = [30, 28, 30];
const RED = [205, 40, 45];
const YELLOW = [250, 215, 70];

test('先に線、次に色、紙はいちばん最後', () => {
  const [w, h] = [200, 160];
  // 黒い枠線の中を黄色で塗った四角と、線のない赤い塗り（暗い色でも、広ければ線ではない）
  const { order, paper } = drawingOrder(sheet(w, h, [[20, 20, 80, 80, INK], [23, 23, 74, 74, YELLOW], [120, 40, 60, 60, RED]]), w, h);
  const at = (x, y) => order[y * w + x];
  const line = [at(21, 60), at(60, 21), at(98, 60), at(60, 98)];
  const color = [at(40, 40), at(80, 80), at(150, 70), at(125, 45)];
  assert.ok(Math.min(...line) > 0 && Math.max(...line) < Math.min(...color), JSON.stringify({ line, color }));
  assert.ok(Math.max(...color) < 255);
  assert.equal(at(5, 5), 255);
  assert.ok(paper.every((v, i) => Math.abs(v - [250, 248, 244][i]) <= 3), `${paper}`);
});

test('つながった線は、端から順にたどる。離れた線は、終わってから次へ', () => {
  const [w, h] = [200, 60];
  const { order } = drawingOrder(sheet(w, h, [[10, 20, 180, 3, INK], [60, 45, 40, 3, INK]]), w, h);
  const along = Array.from({ length: 17 }, (_, i) => order[21 * w + 14 + i * 10]);
  const up = along.every((v, i) => !i || v >= along[i - 1]);
  const down = along.every((v, i) => !i || v <= along[i - 1]);
  assert.ok((up || down) && Math.abs(along[0] - along.at(-1)) > 100, `${along}`);
  assert.ok(order[46 * w + 80] > Math.max(...along) - 2, '短い線があと');
});

test('線だけ・色だけ・白紙・真っ黒・1 画素の絵でも、時間いっぱいを使うか、何も起きずに済む', () => {
  const range = (marks, w = 120, h = 90) => {
    const seen = [...drawingOrder(sheet(w, h, marks), w, h).order].filter((v) => v < 255);
    return seen.length ? [Math.min(...seen), Math.max(...seen)] : null;
  };
  for (const marks of [[[10, 10, 100, 3, INK]], [[10, 10, 100, 60, YELLOW]], [[0, 0, 120, 90, INK]]]) {
    const [low, high] = range(marks);
    assert.ok(low < 12 && high > 235, `${low}〜${high}`);
  }
  assert.equal(range([]), null);
  range([[0, 0, 1, 1, INK]], 1, 1);
});
