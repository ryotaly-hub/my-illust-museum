import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fitArtwork, frameParts, RAIL, MAT, CORNER, EDGE, fitPlate } from '../public/js/fit.js';

const outer = ({ w, h }) => [w + 2 * (RAIL + MAT), h + 2 * (RAIL + MAT)];

for (const [pw, ph] of [[2400, 1800], [1800, 2400], [1000, 1000], [10000, 500], [500, 10000]]) {
  test(`${pw}x${ph} は枠に収まり、縦横比を保つ`, () => {
    const a = fitArtwork(pw, ph, 1.8, 1.8);
    const [W, H] = outer(a);
    assert.ok(W <= 1.8 + 1e-9 && H <= 1.8 + 1e-9 && a.w > 0 && a.h > 0);
    assert.ok(Math.abs(a.w / a.h - pw / ph) / (pw / ph) < 1e-6);
  });
}

for (const bad of [0, -1, NaN, undefined]) {
  test(`大きさが ${bad} なら正方形として扱う`, () => {
    const a = fitArtwork(bad, 100, 1.8, 1.8);
    assert.equal(a.w, a.h);
  });
}

test('角と辺の合計が外周と一致する', () => {
  const p = frameParts(1.2, 0.9);
  assert.equal(p.corners.length, 4);
  assert.ok(Math.abs(p.edges[0].length - (1.2 + 2 * (RAIL + MAT) - 2 * CORNER)) < 1e-9);
});

test('細い絵でも辺の長さは負にならない', () => {
  assert.ok(frameParts(0.05, 1.3).edges.every((e) => e.length >= 0));
});

test('細い絵では角の部品を縮め、角どうしが重ならない', () => {
  const p = frameParts(0.05, 1.3);
  assert.ok(2 * CORNER * p.corners[0].scale <= 0.05 + 2 * (RAIL + MAT) + 1e-9);
  assert.equal(frameParts(1.2, 0.9).corners[0].scale, 1);
});

test('辺は部品のくり返しで埋め、1つあたりの伸び縮みは25%以内', () => {
  for (const e of frameParts(1.2, 0.9).edges) {
    assert.ok(Number.isInteger(e.count) && e.count >= 1);
    const stretch = e.length / (e.count * EDGE * e.scale);
    assert.ok(stretch > 0.75 && stretch < 1.25, String(stretch));
  }
});

test('Blender 側の額の寸法と一致する', () => {
  const dims = readFileSync(new URL('../blender/dims.py', import.meta.url), 'utf8');
  for (const [name, value] of Object.entries({ RAIL, CORNER, EDGE })) {
    assert.equal(Number(new RegExp(`^${name} = ([\\d.]+)`, 'm').exec(dims)?.[1]), value, name);
  }
});

test('題名のパネルは題名の長さに合わせ、額の幅を超えない。長い題名は字を小さくし、それでも入らなければ省く', () => {
  const measure = (t) => [...t].length; // 1 文字の幅が字の大きさと同じ場合
  const short = fitPlate('ねこ', 1.8, measure);
  assert.equal(short.text, 'ねこ');
  assert.ok(short.w >= 0.4 && short.w < 0.7);
  const middle = fitPlate('あ'.repeat(24), 1.8, measure);
  assert.ok(middle.w <= 1.8 && middle.font < short.font && middle.text.length === 24);
  const long = fitPlate('あ'.repeat(200), 1.8, measure);
  assert.ok(long.w <= 1.8 && long.text.endsWith('…') && [...long.text].length * long.font < long.w);
});
