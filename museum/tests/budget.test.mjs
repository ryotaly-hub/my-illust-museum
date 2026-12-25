import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { fitArtwork, frameParts } from '../public/js/fit.js';

const PUBLIC = new URL('../public/', import.meta.url);
const MODELS = new URL('models/', PUBLIC);
const layout = JSON.parse(readFileSync(new URL('layout.json', MODELS)));

// GLB の先頭にある JSON 部分を読む
function glb(name) {
  const buf = readFileSync(new URL(name, MODELS));
  assert.equal(buf.toString('latin1', 0, 4), 'glTF');
  return JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12)));
}
const triangles = (g, node) => g.meshes[node.mesh].primitives
  .reduce((n, p) => n + g.accessors[p.indices ?? p.attributes.POSITION].count / 3, 0);
const NO_LIGHTMAP = new Set(['glass', 'olive_bark', 'olive_leaf']);

test('建物と額6枚の三角形は 300,000 以下', () => {
  const building = glb('building.glb');
  const frame = glb('frame.glb');
  const part = (name) => triangles(frame, frame.nodes.find((n) => n.name === name));
  let total = building.nodes.filter((n) => n.mesh !== undefined).reduce((n, x) => n + triangles(building, x), 0);
  for (const s of layout.slots) {
    const a = fitArtwork(4, 3, s.maxW, s.maxH);
    total += 4 * part('corner') + frameParts(a.w, a.h).edges.reduce((n, e) => n + e.count, 0) * part('edge')
      + part('lamp') + part('lamp_glow');
  }
  assert.ok(total <= 300000, `${total}`);
});

test('建物のメッシュには焼き付け用の UV と光の画像がある', () => {
  const g = glb('building.glb');
  const nodes = g.nodes.filter((n) => n.mesh !== undefined && !NO_LIGHTMAP.has(n.name));
  assert.ok(nodes.length >= 12);
  for (const n of nodes) {
    assert.ok(g.meshes[n.mesh].primitives.every((p) => 'TEXCOORD_1' in p.attributes), n.name);
    assert.ok(layout.lightmaps[n.name]?.scale > 0, `${n.name} の光の画像がない`);
  }
});

test('layout が指すファイルがすべてある', () => {
  const files = [...Object.values(layout.lightmaps), ...Object.values(layout.probes)].map((x) => x.file);
  assert.ok(files.length >= 14);
  for (const f of files) assert.ok(existsSync(new URL(f, MODELS)), f);
});

test('入館までの読み込みは 15MB 以内', () => {
  const size = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile()).reduce((n, e) => n + statSync(`${e.parentPath}/${e.name}`).size, 0);
  const mb = (size(MODELS) + size(new URL('vendor/', PUBLIC))) / 1024 / 1024;
  assert.ok(mb <= 15, `${mb.toFixed(1)}MB`);
});
