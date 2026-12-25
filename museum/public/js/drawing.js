// 絵が描かれていく順番を、できあがった絵から推し量る。写真からは本当の描き順がわからないので、
// 線は、つながりをペンでたどるように、色は、囲まれた所をサインペンで往復して塗るように見せる。3D の部品に依存しない。

const CELL = 2;          // 線をたどるときの升目（画素）
const LINES = 0.58;      // 線にあてる時間の割合。残りが色
const LAST = 250;        // 描き終わりの値。255 は紙（最後まで白いまま）
const AROUND = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

// px … RGBA。order … 画素ごとの、現れる順番（0〜250。255 は紙）、paper … 紙の色
export function drawingOrder(px, w, h) {
  const n = w * h;
  const paper = paperColor(px, n);
  const bright = light(...paper);
  const dark = new Uint8Array(n);
  const tinted = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const [r, g, b] = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
    const l = light(r, g, b) / bright;
    dark[i] = l < 0.5 ? 1 : 0;
    tinted[i] = l < 0.92 || Math.max(r - g, g - b, b - r, g - r, b - g, r - b) - spreadOf(paper) > 22 ? 1 : 0;
  }
  const line = thinParts(dark, w, h, Math.max(3, Math.max(w, h) * 0.024));
  const order = new Uint8Array(n).fill(255);
  const strokes = trace(line, w, h);
  const areas = regions(tinted, line, w, h);
  const split = !strokes.count ? 0 : areas.length ? LINES : 1;

  if (strokes.count) {
    for (let i = 0; i < n; i++) if (line[i]) order[i] = 1 + strokes.at[cellOf(i, w)] / strokes.count * (split * LAST - 1);
    soften(order, line, w, h);
  }
  const weight = areas.map((a) => a.length ** 0.6);
  const total = weight.reduce((a, b) => a + b, 0);
  const band = Math.max(3, Math.max(w, h) * 0.028); // ペンの太さ
  let start = split;
  areas.forEach((area, k) => {
    const span = (1 - split) * weight[k] / total;
    hatch(area, w, band, (i, t) => { order[i] = Math.min(order[i], 1 + (start + span * t) * (LAST - 1)); });
    start += span;
  });
  return { order, paper };
}

const light = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const spreadOf = (c) => Math.max(...c) - Math.min(...c);
const cellOf = (i, w) => Math.floor(Math.floor(i / w) / CELL) * Math.ceil(w / CELL) + Math.floor((i % w) / CELL);

// 明るいほうの 1 割あたりの色。白くない紙でも、線や塗りと見分けられるようにする
function paperColor(px, n) {
  const count = new Uint32Array(256);
  for (let i = 0; i < n; i++) count[Math.floor(light(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]))]++;
  let level = 255;
  for (let sum = count[255]; level > 0 && sum < n * 0.1; sum += count[level]) level--;
  if (level < 128) return [250, 248, 244]; // 紙がほとんど見えない絵
  const sum = [0, 0, 0];
  let found = 0;
  for (let i = 0; i < n; i++) {
    const c = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
    if (light(...c) < level - 1) continue;
    c.forEach((v, k) => { sum[k] += v; });
    found++;
  }
  return sum.map((v) => Math.round(v / found));
}

// 暗い所のうち、線の太さの所だけを残す。広い塗り（暗い赤や黒の面）は、色として塗る
function thinParts(dark, w, h, thick) {
  const depth = distance(dark, w, h);             // 暗い所の、ふちからの深さ
  const outside = new Uint8Array(dark.length);
  for (let i = 0; i < dark.length; i++) outside[i] = depth[i] > thick / 2 ? 0 : 1;
  const near = distance(outside, w, h);           // 太い所の芯からの距離
  return dark.map((d, i) => (d && near[i] > thick / 2 + 1.5 ? 1 : 0));
}

// 1 の画素から、いちばん近い 0 の画素までの距離（およそ）。画像の外は数えない
function distance(mask, w, h) {
  const d = new Float32Array(mask.length);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 1e6 : 0;
  const relax = (i, x, y, dx, dy, cost) => {
    if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) return;
    d[i] = Math.min(d[i], d[i + dy * w + dx] + cost);
  };
  const sweep = (i, s) => {
    if (!d[i]) return;
    const [x, y] = [i % w, Math.floor(i / w)];
    relax(i, x, y, -s, 0, 1);
    relax(i, x, y, 0, -s, 1);
    relax(i, x, y, -s, -s, 1.414);
    relax(i, x, y, s, -s, 1.414);
  };
  for (let i = 0; i < d.length; i++) sweep(i, 1);
  for (let i = d.length - 1; i >= 0; i--) sweep(i, -1);
  return d;
}

// 線を、大きなつながりから順に、1 本のペンでたどる。分かれ道では、まっすぐなほうへ先に進む
function trace(line, w, h) {
  const W = Math.ceil(w / CELL);
  const H = Math.ceil(h / CELL);
  const ink = new Uint8Array(W * H);
  for (let i = 0; i < line.length; i++) if (line[i]) ink[cellOf(i, w)] = 1;
  const next = (c, k) => {
    const [x, y] = [c % W + AROUND[k][0], Math.floor(c / W) + AROUND[k][1]];
    return x >= 0 && x < W && y >= 0 && y < H && ink[y * W + x] ? y * W + x : -1;
  };
  const known = new Uint8Array(W * H);
  const groups = [];
  for (let c = 0; c < ink.length; c++) {
    if (!ink[c] || known[c]) continue;
    const group = [c];
    known[c] = 1;
    for (let q = 0; q < group.length; q++) for (let k = 0; k < 8; k++) {
      const to = next(group[q], k);
      if (to >= 0 && !known[to]) { known[to] = 1; group.push(to); }
    }
    groups.push(group);
  }
  groups.sort((a, b) => b.length - a.length);

  const at = new Uint32Array(W * H);
  const done = new Uint8Array(W * H);
  const painted = new Uint8Array(W * H);
  let count = 0;
  for (const group of groups) {
    const stack = [[end(group, next), 0]];
    while (stack.length) {
      const [c, way] = stack.pop();
      if (done[c]) continue;
      done[c] = 1;
      // ペン先には太さがあるので、隣の升目もいっしょに塗る。塗り終えた所をたどり直す間は、時間を使わない
      const fresh = [c, ...AROUND.map((_, k) => next(c, k))].filter((to) => to >= 0 && !painted[to]);
      for (const to of fresh) { painted[to] = 1; at[to] = count; }
      if (fresh.length) count++;
      for (const turn of [4, 3, -3, 2, -2, 1, -1, 0]) { // あとに積んだほうから先に進む
        const k = (way + turn + 8) % 8;
        const to = next(c, k);
        if (to >= 0 && !done[to]) stack.push([to, k]);
      }
    }
  }
  return { at, count };
}

// 描き始め。適当な所からいちばん遠い升目は、線の端になる
function end(group, next) {
  const seen = new Set([group[0]]);
  const queue = [group[0]];
  for (let q = 0; q < queue.length; q++) for (let k = 0; k < 8; k++) {
    const to = next(queue[q], k);
    if (to >= 0 && !seen.has(to)) { seen.add(to); queue.push(to); }
  }
  return queue.at(-1);
}

// 線のふちの、少し薄い所も線といっしょに出す（あとから線が太るのを防ぐ）
function soften(order, line, w, h) {
  const from = order.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (line[y * w + x]) continue;
    for (const [dx, dy] of AROUND) {
      const [a, b] = [x + dx, y + dy];
      if (a >= 0 && a < w && b >= 0 && b < h && line[b * w + a]) order[y * w + x] = Math.min(order[y * w + x], from[b * w + a]);
    }
  }
}

// 色の付いた所を、つながりごとに分ける。上にある物から順
function regions(tinted, line, w, h) {
  const left = tinted.map((t, i) => (t && !line[i] ? 1 : 0));
  const out = [];
  for (let s = 0; s < left.length; s++) {
    if (!left[s]) continue;
    const area = [s];
    left[s] = 0;
    for (let q = 0; q < area.length; q++) {
      const [x, y] = [area[q] % w, Math.floor(area[q] / w)];
      for (const [ok, to] of [[x > 0, area[q] - 1], [x < w - 1, area[q] + 1], [y > 0, area[q] - w], [y < h - 1, area[q] + w]]) {
        if (ok && left[to]) { left[to] = 0; area.push(to); }
      }
    }
    out.push(area);
  }
  return out;
}

// 斜めの帯に分けて、往復しながら塗る。put(画素, 0〜1)
function hatch(area, w, band, put) {
  let [u0, v0, v1, u1] = [Infinity, Infinity, -Infinity, -Infinity];
  const uv = (i) => { const [x, y] = [i % w, Math.floor(i / w)]; return [(x + y) * Math.SQRT1_2, (x - y) * Math.SQRT1_2]; };
  for (const i of area) {
    const [u, v] = uv(i);
    [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
  }
  const rows = Math.floor((u1 - u0) / band) + 1;
  for (const i of area) {
    const [u, v] = uv(i);
    const row = Math.floor((u - u0) / band);
    const along = (v - v0) / (v1 - v0 || 1);
    put(i, (row + (row % 2 ? 1 - along : along)) / rows);
  }
}
