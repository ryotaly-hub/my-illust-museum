import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { fitArtwork, frameParts } from '../public/js/fit.js';
import { layersFor } from '../public/js/cat.js';
import { planRooms, roomSteps, VISIBLE_STEPS } from '../public/js/rooms.js';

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
const outside = JSON.parse(readFileSync(new URL('exterior.json', MODELS)));
const NO_LIGHTMAP = /^glass$|spots$|spot_glow$|laylight/; // 映り込みか、自分の光だけで見える物
const all = (g) => g.nodes.filter((n) => n.mesh !== undefined).reduce((n, x) => n + triangles(g, x), 0);

test('100点飾っても、どの部屋でも三角形は 300,000 以下', () => {
  const building = glb('building.glb');
  const frame = glb('frame.glb');
  const part = (name) => triangles(frame, frame.nodes.find((n) => n.name === name));
  const plan = planRooms(layout, 100);
  const shell = building.nodes.filter((n) => n.mesh !== undefined)
    .reduce((n, x) => n + triangles(building, x) * (x.name.startsWith('annex_') ? plan.annexes : 1), all(glb('building_trees.glb')));
  const cost = (s) => {
    const a = fitArtwork(4, 3, s.maxW, s.maxH);
    return 4 * part('corner') + frameParts(a.w, a.h).edges.reduce((n, e) => n + e.count, 0) * part('edge') + 8;
  };
  const cat = glb('cat.glb');
  const pet = (steps) => { // 毛並みは、同じ形を何枚も重ねて見せている
    const layers = layersFor(steps);
    return layers === null ? 0 : all(cat) + layers * triangles(cat, cat.nodes.find((n) => n.name === 'fur'));
  };
  const total = (room) => {
    const steps = roomSteps(plan, room);
    return plan.slots.slice(0, 100).filter((s) => steps.get(s.room) <= VISIBLE_STEPS).reduce((n, s) => n + cost(s), shell + pet(steps.get(layout.cat.room)));
  };
  const roses = 100 * part('rose'); // 花は 1 人 1 輪なので、100 人分が同じあたりに集まっても収まるようにする
  for (const room of Object.keys(plan.boxes)) assert.ok(total(room) + roses <= 300000, `${room}: ${total(room)}`);
  // オープニングでは、外観と玄関と、扉の横の黒猫を同時に描く
  const opening = total('entrance') + all(glb('exterior.glb')) + all(glb('exterior_trees.glb')) + pet(1);
  assert.ok(opening <= 300000, `オープニング: ${opening}`);
});

test('建物のメッシュには焼き付け用の UV と光の画像がある', () => {
  for (const [name, data] of [['building', layout], ['exterior', outside]]) {
    const g = glb(`${name}.glb`);
    const nodes = g.nodes.filter((n) => n.mesh !== undefined && !NO_LIGHTMAP.test(n.name));
    assert.ok(nodes.length >= 12);
    for (const n of nodes) {
      const uv = data.surfaces[n.name].painted ? 'TEXCOORD_0' : 'TEXCOORD_1'; // 丸ごと焼いた物は、質感用の UV を持たない
      assert.ok(g.meshes[n.mesh].primitives.every((p) => uv in p.attributes), n.name);
      assert.ok(data.lightmaps[n.name]?.scale > 0, `${n.name} の光の画像がない`);
    }
    for (const n of glb(`${name}_trees.glb`).nodes) assert.equal(data.surfaces[n.name]?.vertex, true, n.name);
  }
});

test('layout が指すファイルがすべてある', () => {
  const files = [layout, outside].flatMap((d) => [...Object.values(d.lightmaps), ...Object.values(d.probes)]).map((x) => x.file).concat(outside.sky.file);
  assert.ok(files.length >= 14);
  for (const f of files) assert.ok(existsSync(new URL(f, MODELS)), f);
});

test('入館までの読み込みは 15MB 以内', () => {
  const size = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile()).reduce((n, e) => n + statSync(`${e.parentPath}/${e.name}`).size, 0);
  const mb = (size(MODELS) + size(new URL('vendor/', PUBLIC))) / 1024 / 1024;
  assert.ok(mb <= 15, `${mb.toFixed(1)}MB`);
});
