// 歩く計算。3D の部品に依存しない。単位はメートル、奥が -Z。

const MAX_DT = 0.1;  // タブに戻った直後など、間が空いたコマでも 0.1 秒分しか進めない
const EPS = 1e-6;

// 1 コマ分歩いた位置を返す。colliders は床から見た壁などの長方形
export function stepWalker(pos, dir, dt, colliders, { speed = 2, radius = 0.35 } = {}) {
  const dist = speed * Math.min(dt, MAX_DT);
  const n = Math.max(1, Math.ceil(dist / radius));
  const p = { x: pos.x, z: pos.z };
  for (let i = 0; i < n; i++) {
    // 縦と横を別々に動かすと、斜めに当たったとき壁沿いに滑る
    for (const axis of ['x', 'z']) {
      const move = (dir[axis] * dist) / n;
      if (move) p[axis] = blockAt(p, axis, p[axis] + move, move, colliders, radius);
    }
  }
  return p;
}

function blockAt(p, axis, next, move, colliders, radius) {
  const [min, max, other, oMin, oMax] = axis === 'x'
    ? ['minX', 'maxX', 'z', 'minZ', 'maxZ']
    : ['minZ', 'maxZ', 'x', 'minX', 'maxX'];
  for (const c of colliders) {
    if (p[other] <= c[oMin] - radius + EPS || p[other] >= c[oMax] + radius - EPS) continue;
    if (move > 0 && p[axis] <= c[min] - radius + EPS) next = Math.min(next, c[min] - radius);
    if (move < 0 && p[axis] >= c[max] + radius - EPS) next = Math.max(next, c[max] + radius);
  }
  return next;
}

const held = (keys, ...codes) => (codes.some((c) => keys.has(c)) ? 1 : 0);

// スティックの倒し方を、前後の歩き（ahead）と向きの変化（turn。右が正）に分ける。どちらも -1〜1。
// 横はその場で旋回、上下はまっすぐ、斜めは曲がりながら進む。真横・真上から少しずれた分は無視する
export function steer({ x, y }) {
  const len = Math.hypot(x, y);
  if (len === 0) return { ahead: 0, turn: 0 };
  const part = (v, ignore) => Math.sign(v) * Math.max(0, (Math.abs(v) / len - ignore) / (1 - ignore));
  const side = part(x, 0.15);
  return { ahead: part(y, 0.3) * len || 0, turn: side * Math.abs(side) * len || 0 }; // 斜めでは曲がりすぎないよう、2 乗で弱める
}

// キーとスティックの入力を、向いている方向に合わせた進む向き（長さ 0〜1）にする
export function inputDir(keys, stick, yaw) {
  const right = held(keys, 'KeyD', 'ArrowRight') - held(keys, 'KeyA', 'ArrowLeft');
  const ahead = held(keys, 'KeyW', 'ArrowUp') - held(keys, 'KeyS', 'ArrowDown') + steer(stick).ahead;
  const len = Math.hypot(right, ahead);
  if (len === 0) return { x: 0, z: 0 };
  const k = 1 / Math.max(1, len);
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return { x: (right * cos - ahead * sin) * k, z: (-right * sin - ahead * cos) * k };
}
