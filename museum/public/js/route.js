// 道順と、自動の歩き。3D の部品に依存しない。

const RADIUS = 0.35;  // 歩く人の半径。walker.js の初期値と同じ
const CELL = 0.25;
const SLACK = 0.08;   // 曲がり角は壁からこれだけ余分に離す。ぴったりだと、少しずれただけで角に引っかかる
const EPS = 1e-6;

// 線分 a-b が、広げた長方形の内側を通るか
function crosses(a, b, c, grow) {
  let from = 0;
  let to = 1;
  for (const [k, min, max] of [['x', c.minX - grow, c.maxX + grow], ['z', c.minZ - grow, c.maxZ + grow]]) {
    const d = b[k] - a[k];
    if (Math.abs(d) < EPS) {
      if (a[k] <= min + EPS || a[k] >= max - EPS) return false;
      continue;
    }
    const t = [(min + EPS - a[k]) / d, (max - EPS - a[k]) / d].sort((p, q) => p - q);
    from = Math.max(from, t[0]);
    to = Math.min(to, t[1]);
  }
  return from < to;
}

// 体の幅をぶつけずに、まっすぐ歩けるか
export function clearLine(a, b, colliders, radius = RADIUS) {
  return !colliders.some((c) => crosses(a, b, c, radius));
}

// 目の高さから見えるか。low（ベンチなど）の向こうは見える
export function sees(a, b, colliders) {
  return !colliders.some((c) => !c.low && crosses(a, b, c, 0));
}

// 歩く道順（曲がり角の並び。最後が行き先）。行き先がふさがっていれば 1m 以内の空いた所へ。届かなければ null
export function findPath(from, to, colliders, radius = RADIUS) {
  const free = (p, r = radius) => !colliders.some((c) => p.x > c.minX - r + EPS && p.x < c.maxX + r - EPS
    && p.z > c.minZ - r + EPS && p.z < c.maxZ + r - EPS);
  if (free(to) && clearLine(from, to, colliders, radius)) return [{ x: to.x, z: to.z }];

  const minX = Math.min(...colliders.map((c) => c.minX));
  const minZ = Math.min(...colliders.map((c) => c.minZ));
  const cols = Math.ceil((Math.max(...colliders.map((c) => c.maxX)) - minX) / CELL) + 1;
  const rows = Math.ceil((Math.max(...colliders.map((c) => c.maxZ)) - minZ) / CELL) + 1;
  const at = (i) => ({ x: minX + (i % cols) * CELL, z: minZ + Math.floor(i / cols) * CELL });
  const open = Array.from({ length: cols * rows }, (_, i) => free(at(i), radius + SLACK));

  // 今いる場所からまっすぐ行けるマスを出発点にして、行ける所すべてに広げる
  const before = new Int32Array(cols * rows).fill(-2);
  const queue = [];
  for (let i = 0; i < open.length; i++) {
    const p = at(i);
    if (open[i] && Math.hypot(p.x - from.x, p.z - from.z) < CELL * 1.5 && clearLine(from, p, colliders, radius)) {
      before[i] = -1;
      queue.push(i);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const [c, r] = [i % cols, Math.floor(i / cols)];
    const can = (dc, dr) => c + dc >= 0 && c + dc < cols && r + dr >= 0 && r + dr < rows && open[i + dc + dr * cols];
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const next = i + dc + dr * cols;
      if (!can(dc, dr) || before[next] !== -2 || (dc && dr && !(can(dc, 0) && can(0, dr)))) continue;
      before[next] = i;
      queue.push(next);
    }
  }

  let goal = -1;
  let gap = 1;
  for (const i of queue) {
    const p = at(i);
    const d = Math.hypot(p.x - to.x, p.z - to.z);
    if (d < gap) [goal, gap] = [i, d];
  }
  if (goal < 0) return null;

  const cells = [];
  for (let i = goal; i >= 0; i = before[i]) cells.unshift(at(i));
  if (free(to) && clearLine(cells.at(-1), to, colliders, radius)) cells.push({ x: to.x, z: to.z });

  // まっすぐ行ける所はまとめる
  const path = [];
  let here = from;
  for (let k = 0; k < cells.length;) {
    let far = k;
    for (let j = cells.length - 1; j > k; j--) if (clearLine(here, cells[j], colliders, k > 0 && j < cells.length - 1 ? radius + SLACK : radius)) { far = j; break; }
    path.push(cells[far]);
    here = cells[far];
    k = far + 1;
  }
  return path;
}

const TURN = 1.4;       // 向きを変える速さの上限（ラジアン／秒）
const TURN_UP = 4;      // 回り始めと終わりのゆるやかさ（ラジアン／秒²）
const SIDESTEP = 4.5;   // これより近く（m）、向きも近い行き先へは、振り返らずに横へ移る
const GIVE_UP = 1.5;    // これだけの秒数、近づけなければやめる

// a から見て b へ向く角度（近い回り方）
const turnTo = (b, a) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export function createAutoWalk() {
  let path = [];
  let end = null;
  let walls = [];
  let best = Infinity;
  let stuck = 0;
  let spin = 0;        // いま回っている速さ
  let glide = null;    // 振り返らずに横へ移るか（最初の 1 コマで決める）
  const auto = {
    active: false,
    // end に yaw・pitch があれば、着くころにそちらを向く。colliders は、角を曲がりきったかを確かめるため
    go(points, facingEnd = {}, colliders = []) {
      path = [...points];
      end = facingEnd;
      walls = colliders;
      best = Infinity;
      stuck = 0;
      spin = 0;
      glide = null;
      auto.active = path.length > 0;
    },
    cancel() { auto.active = false; },
    step(pos, yaw, pitch, dt) {
      const stay = { dir: { x: 0, z: 0 }, yaw, pitch };
      if (!auto.active) return stay;
      let d = Math.hypot(path[0].x - pos.x, path[0].z - pos.z);
      // 角の少し手前で次へ向かう。ただし、まだ角に引っかかる所なら、角まで行ききる
      while (path.length > 1 && (d < 0.03 || (d < 0.2 && clearLine(pos, path[1], walls)))) {
        path.shift();
        best = Infinity;
        d = Math.hypot(path[0].x - pos.x, path[0].z - pos.z);
      }
      const last = path.length === 1;
      const arrived = last && d < 0.08;

      if (d < best - 0.01) [best, stuck] = [d, 0];
      else stuck += dt;

      const heading = Math.atan2(pos.x - path[0].x, pos.z - path[0].z);
      glide ??= last && d < SIDESTEP && end.yaw !== undefined && Math.abs(turnTo(end.yaw, yaw)) < 1;
      const near = glide || (last && d < 2.2);
      const wantYaw = near ? end.yaw ?? yaw : heading;
      const wantPitch = near ? end.pitch ?? pitch : 0;
      const ease = 1 - Math.exp(-dt * 5);
      const diff = turnTo(wantYaw, yaw);
      const wantSpin = Math.max(-TURN, Math.min(TURN, diff * 2.5));
      spin += Math.max(-TURN_UP * dt, Math.min(TURN_UP * dt, wantSpin - spin));
      const settled = Math.abs(diff) < 0.01 && Math.abs(spin) < 0.05 && Math.abs(wantPitch - pitch) < 0.01;
      if ((arrived && settled) || (stuck > GIVE_UP && !(arrived && stuck < 4))) {
        auto.active = false;
        return stay;
      }
      // 進む向きへ振り向ききるまでは、ゆっくり歩く
      const facing = near ? 1 : Math.max(0.25, Math.cos(diff));
      const pace = arrived ? 0 : facing * (last ? Math.min(1, Math.max(0.12, d / 0.6)) : Math.min(1, Math.max(0.12, d / 0.2)));
      return {
        dir: d > EPS ? { x: ((path[0].x - pos.x) / d) * pace, z: ((path[0].z - pos.z) / d) * pace } : { x: 0, z: 0 },
        yaw: yaw + spin * dt,
        pitch: pitch + (wantPitch - pitch) * ease,
      };
    },
  };
  return auto;
}
