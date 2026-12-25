import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPaper, homography, outputSize, warp, whiten, WHOLE } from '../public/js/paper.js';

// 机の上に斜めに置いた紙を、影のある部屋で撮った写真を作る。draw(u, v) は紙の上（0〜1）の色か null（白い所）
const PAPER = [[60, 40], [330, 70], [310, 270], [30, 240]];
function photo({ width = 400, height = 300, corners = PAPER, desk = [120, 85, 60], shade = (x) => 1 - 0.45 * (x / 400), tint = [1, 0.96, 0.86], draw = () => null } = {}) {
  const toPaper = homography(corners, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [u, v] = toPaper(x + 0.5, y + 0.5);
      const on = u >= 0 && u <= 1 && v >= 0 && v <= 1;
      const color = on ? (draw(u, v) ?? [250, 250, 250]).map((c, k) => c * tint[k]) : desk;
      const noise = ((x * 7919 + y * 104729) % 7) - 3;
      for (let k = 0; k < 3; k++) data[(y * width + x) * 4 + k] = color[k] * shade(x, y) + noise;
      data[(y * width + x) * 4 + 3] = 255;
    }
  }
  return { data, width, height };
}
const at = ({ data, width, height }, u, v) => [...data.slice((Math.floor(v * height) * width + Math.floor(u * width)) * 4).slice(0, 3)];
const near = (a, b, d) => assert.ok(Math.abs(a - b) <= d, `${a} と ${b} の差が ${d} より大きい`);

test('四隅から四隅への変換が合う', () => {
  const f = homography(PAPER, [[0, 0], [300, 0], [300, 200], [0, 200]]);
  [[0, 0], [300, 0], [300, 200], [0, 200]].forEach(([x, y], i) => {
    const [a, b] = f(...PAPER[i]);
    near(a, x, 1e-6);
    near(b, y, 1e-6);
  });
});

test('机の上の紙の四隅を見つける。影が強くても、絵が紙いっぱいでも', () => {
  for (const draw of [undefined, (u, v) => (Math.hypot(u - 0.5, v - 0.5) < 0.3 ? [200, 60, 60] : null), (u, v) => (u > 0.1 && u < 0.9 && v > 0.1 && v < 0.9 && (Math.floor(u * 20) % 2) ? [30, 30, 30] : null)]) {
    const found = findPaper(photo({ draw }));
    found.forEach(([x, y], i) => {
      near(x * 400, PAPER[i][0], 6);
      near(y * 300, PAPER[i][1], 6);
    });
  }
});

test('濃い影が紙の角にかかっていても、影の境目ではなく紙の角を見つける', () => {
  const found = findPaper(photo({ shade: (x, y) => (x > 220 && y > 190 ? 0.38 : 1) }));
  found.forEach(([x, y], i) => {
    near(x * 400, PAPER[i][0], 6);
    near(y * 300, PAPER[i][1], 6);
  });
});

test('紙が見つからなければ、写真全体にする', () => {
  assert.deepEqual(findPaper(photo({ corners: [[-10, -10], [410, -10], [410, 310], [-10, 310]] })), WHOLE); // 紙だけが写っている
  assert.deepEqual(findPaper(photo({ corners: [[10, 10], [40, 10], [40, 30], [10, 30]] })), WHOLE);          // 小さすぎる
  assert.deepEqual(findPaper(photo({ desk: [250, 240, 215] })), WHOLE);                                       // 白い机
});

test('まっすぐに直した絵は、紙の縦横比に近く、上限を超えない', () => {
  const size = outputSize([[0, 0], [1, 0], [1, 1], [0, 1]], 4000, 3000, 2400);
  assert.deepEqual(size, { width: 2400, height: 1800 });
  assert.deepEqual(outputSize([[0, 0], [1, 0], [1, 1], [0, 1]], 800, 600, 2400), { width: 800, height: 600 }, '小さい写真を引き伸ばさない');
  const img = photo({ draw: (u, v) => (u < 0.5 && v < 0.5 ? [200, 0, 0] : null) });
  const corners = PAPER.map(([x, y]) => [x / 400, y / 300]);
  const flat = warp(img, corners, 270, 200);
  assert.deepEqual([flat.width, flat.height], [270, 200]);
  assert.ok(at(flat, 0.45, 0.45)[1] < 30 && at(flat, 0.55, 0.45)[1] > 90 && at(flat, 0.45, 0.55)[1] > 90, '左上だけ赤い');
});

const ink = (u, v) => (Math.abs(v - 0.3) < 0.02 ? [25, 25, 28] : Math.hypot(u - 0.7, v - 0.7) < 0.12 ? [240, 150, 160] : Math.hypot(u - 0.3, v - 0.7) < 0.2 ? [215, 160, 40] : null);
const flatPhoto = (over) => warp(photo({ draw: ink, ...over }), PAPER.map(([x, y]) => [x / 400, y / 300]), 270, 200);

test('影と黄ばみを消して紙を白くし、線は黒く、色は色のまま残す', () => {
  for (const strength of [1, 2]) {
    const out = whiten(flatPhoto(), strength);
    for (const [u, v] of [[0.05, 0.1], [0.95, 0.1], [0.5, 0.5], [0.95, 0.95], [0.05, 0.95]]) for (const c of at(out, u, v)) assert.ok(c >= 246, `紙が白くない ${at(out, u, v)}`);
    for (const u of [0.1, 0.9]) for (const c of at(out, u, 0.3)) assert.ok(c < 60, `線が薄い ${at(out, u, 0.3)}`);
    const [r, g, b] = at(out, 0.7, 0.7);
    assert.ok(r - g > 60 && b > g - 10 && r > 215, `ピンクが変わった ${[r, g, b]}`);
    const [y1, y2, y3] = at(out, 0.3, 0.7);
    assert.ok(y1 > 190 && y2 > 130 && y2 < 200 && y3 < 90, `黄土色が変わった ${[y1, y2, y3]}`);
  }
});

test('淡い色と、広く塗ったくすんだ色を、紙と間違えて白くしない', () => {
  const pale = [252, 214, 210];
  const green = (u) => [150, 172, 146].map((c) => c + (Math.floor(u * 40) % 3) * 14); // 濃さにむらのある緑
  const img = warp(photo({ draw: (u, v) => (u > 0.1 && u < 0.4 && v > 0.2 && v < 0.8 ? pale : u > 0.5 && u < 0.95 && v > 0.15 && v < 0.85 ? green(u) : null) }), PAPER.map(([x, y]) => [x / 400, y / 300]), 270, 200);
  for (const strength of [1, 2]) {
    const out = whiten(img, strength);
    const [r, g] = at(out, 0.25, 0.5);
    assert.ok(r - g > 20, `淡いピンクが消えた ${at(out, 0.25, 0.5)}`);
    for (const u of [0.6, 0.72, 0.85]) {
      const [a, b, c] = at(out, u, 0.5);
      assert.ok(b < 222 && b - a > 8 && b - c > 8, `緑が消えた ${[a, b, c]}`);
    }
  }
});

test('「なし」では何も変えない。紙が見えないほど塗った絵の色も壊さない', () => {
  const img = flatPhoto();
  assert.equal(whiten(img, 0), img);
  const full = warp(photo({ draw: () => [60, 90, 160], shade: () => 1, tint: [1, 1, 1] }), PAPER.map(([x, y]) => [x / 400, y / 300]), 270, 200);
  const [r, g, b] = at(whiten(full, 1), 0.5, 0.5);
  near(r, 60, 12);
  near(g, 90, 12);
  near(b, 160, 12);
});
