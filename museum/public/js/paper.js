// 紙に描いた絵の写真を、まっすぐで白い紙の絵に直す計算。画像は { data（RGBA）, width, height }。ブラウザの部品に依存しない。
// 四隅は、左上・右上・右下・左下の順で、写真の幅と高さを 1 とした値。

export const WHOLE = [[0, 0], [1, 0], [1, 1], [0, 1]];

// 4 点を 4 点へ移す変換（遠近のゆがみ）
export function homography(from, to) {
  const m = from.flatMap(([x, y], i) => {
    const [u, v] = to[i];
    return [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]];
  });
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const k = m[r][c] / m[c][c];
      for (let j = c; j < 9; j++) m[r][j] -= k * m[c][j];
    }
  }
  const h = m.map((row, i) => row[8] / row[i]);
  return (x, y) => {
    const w = h[6] * x + h[7] * y + 1;
    return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
  };
}

// 紙の四隅を探す。自信がなければ写真全体。img は長い辺 400 くらいに縮めた物でよい
export function findPaper({ data, width, height }) {
  const bright = new Uint8Array(width * height); // 明るくて色の薄い所ほど大きい
  const plain = new Uint8Array(width * height);  // 色の薄い所ほど大きい。影の中でも変わらない
  for (let i = 0; i < bright.length; i++) {
    const [r, g, b] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
    const high = Math.max(r, g, b);
    const low = Math.min(r, g, b);
    bright[i] = Math.max(0, low - 0.5 * (high - low));
    plain[i] = high < 24 ? 0 : (255 * low) / high;
  }
  // 2 通りで探し、紙の端らしさと広さがまさるほうを選ぶ
  const found = [bright, plain].map((score) => quad(score, width, height)).filter(Boolean).sort((a, b) => b.good * b.area - a.good * a.area);
  if (!found.length) return WHOLE;
  // 机がふちに写り込まないよう、ほんの少し内側にする
  const { corners } = found[0];
  const [mx, my] = [0, 1].map((k) => corners.reduce((sum, c) => sum + c[k], 0) / 4);
  return corners.map(([x, y]) => [(x + (mx - x) * 0.012) / width, (y + (my - y) * 0.012) / height]);
}

function quad(score, width, height) {
  const n = score.length;
  const bins = new Array(256).fill(0);
  for (const v of score) bins[v]++;
  const paper = biggest(score, otsu(bins, n), width, height);
  if (paper.length < n * 0.15) return null;
  // 四隅は、斜めの方向にいちばん遠い点
  const best = [[-Infinity], [-Infinity], [-Infinity], [-Infinity]];
  for (const i of paper) {
    const [x, y] = [i % width, Math.floor(i / width)];
    [-x - y, x - y, x + y, y - x].forEach((d, k) => { if (d > best[k][0]) best[k] = [d, x, y]; });
  }
  const corners = best.map(([, x, y], k) => [x + (k === 1 || k === 2 ? 1 : 0), y + (k > 1 ? 1 : 0)]);
  const area = Math.abs(corners.reduce((s, [x, y], i) => { const [u, v] = corners[(i + 1) % 4]; return s + x * v - u * y; }, 0)) / 2 / n;
  if (area < 0.2 || area > 0.96) return null;
  // 四辺が、本当に紙の端か（すぐ内と外で急に変わる）。影のなだらかな境目を、端と間違えない
  const back = homography(WHOLE, corners);
  const value = (u, v) => { const [x, y] = back(u, v).map(Math.floor); return x >= 0 && y >= 0 && x < width && y < height ? score[y * width + x] : 255; };
  let good = 0;
  for (let k = 1; k < 20; k++) {
    for (const [inner, outer] of [[[k / 20, 0.025], [k / 20, -0.025]], [[k / 20, 0.975], [k / 20, 1.025]], [[0.025, k / 20], [-0.025, k / 20]], [[0.975, k / 20], [1.025, k / 20]]]) {
      if (value(...outer) < value(...inner) * 0.8) good += 1 / 76;
    }
  }
  return good < 0.75 ? null : { corners, area, good };
}

// 明るい組と暗い組に、いちばんよく分かれる境目
function otsu(bins, n) {
  const total = bins.reduce((s, c, v) => s + c * v, 0);
  let [best, limit, count, sum] = [-1, 128, 0, 0];
  for (let v = 0; v < 255; v++) {
    count += bins[v];
    sum += bins[v] * v;
    if (!count || count === n) continue;
    const gap = sum / count - (total - sum) / (n - count);
    const between = count * (n - count) * gap * gap;
    if (between > best) [best, limit] = [between, v];
  }
  return limit;
}

// limit より明るい所のうち、つながった、いちばん大きいかたまり
function biggest(score, limit, width, height) {
  const seen = new Uint8Array(score.length);
  let best = [];
  for (let start = 0; start < score.length; start++) {
    if (seen[start] || score[start] <= limit) continue;
    const list = [start];
    seen[start] = 1;
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      const x = i % width;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j >= 0 && j < score.length && !seen[j] && score[j] > limit) { seen[j] = 1; list.push(j); }
      }
    }
    if (list.length > best.length) best = list;
  }
  return best;
}

// 直したあとの大きさ。写真の細かさより引き伸ばさない
export function outputSize(corners, width, height, max) {
  const p = corners.map(([x, y]) => [x * width, y * height]);
  const side = (a, b) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]);
  const w = Math.max(side(0, 1), side(3, 2));
  const h = Math.max(side(0, 3), side(1, 2));
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

// corners で囲んだ所を、width × height の長方形に直す
export function warp(img, corners, width, height) {
  const from = homography([[0, 0], [width, 0], [width, height], [0, height]], corners.map(([x, y]) => [x * img.width, y * img.height]));
  const data = new Uint8ClampedArray(width * height * 4);
  const { data: src, width: sw, height: sh } = img;
  for (let y = 0, o = 0; y < height; y++) {
    for (let x = 0; x < width; x++, o += 4) {
      const [px, py] = from(x + 0.5, y + 0.5);
      const fx = Math.min(sw - 1, Math.max(0, px - 0.5));
      const fy = Math.min(sh - 1, Math.max(0, py - 0.5));
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const a = fx - x0;
      const b = fy - y0;
      const i = (y0 * sw + x0) * 4;
      const right = x0 < sw - 1 ? 4 : 0;
      const down = y0 < sh - 1 ? sw * 4 : 0;
      for (let k = 0; k < 3; k++) {
        data[o + k] = (src[i + k] * (1 - a) + src[i + right + k] * a) * (1 - b) + (src[i + down + k] * (1 - a) + src[i + down + right + k] * a) * b;
      }
      data[o + 3] = 255;
    }
  }
  return { data, width, height };
}

// 紙とみなして白へ寄せる条件（標準・強め）。light … 寄せ始める明るさと、真っ白にする明るさ。tint … これより色が付いていたら弱め、これ以上なら寄せない
const LEVELS = [null, { light: [0.80, 0.94], tint: [0.04, 0.09] }, { light: [0.66, 0.86], tint: [0.06, 0.12] }];
const smooth = (v, [a, b]) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// 影と黄ばみを消して紙を白くする。strength は 0（なし）・1（標準）・2（強め）
export function whiten(img, strength) {
  if (!strength) return img;
  const { data, width, height } = img;
  const cell = Math.max(4, Math.ceil(Math.max(width, height) / 48));
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  // ます目ごとに、明るいほうから 1 割の所の色を調べる。紙が少しでも見えていれば、紙の色になる
  const cells = [];
  const step = Math.max(1, Math.floor(cell / 12));
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const list = [];
      for (let y = cy * cell; y < Math.min(height, (cy + 1) * cell); y += step) {
        for (let x = cx * cell; x < Math.min(width, (cx + 1) * cell); x += step) {
          const i = (y * width + x) * 4;
          list.push([data[i], data[i + 1], data[i + 2]]);
        }
      }
      list.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
      cells.push(list[Math.floor(list.length * 0.9)] ?? list.at(-1));
    }
  }
  const light = cells.map((c) => (c[0] + c[1] + c[2]) / 3);
  // 紙の色合い：いちばん明るい所の色。ここから色が離れたます目は、塗った所とみなす
  const order = light.map((_, i) => i).sort((a, b) => light[b] - light[a]).slice(0, Math.max(3, Math.floor(cells.length * 0.1)));
  const paper = [0, 1, 2].map((k) => order.reduce((s, i) => s + cells[i][k] / light[i], 0) / order.length);
  const spread = Math.max(...paper) - Math.min(...paper);
  const top = light[order[0]];
  const grayish = spread < 0.35 && top > 60;
  const like = cells.map((c, i) => grayish && light[i] > top * 0.3 && [0, 1, 2].every((k) => Math.abs(c[k] / light[i] - paper[k]) < 0.06));
  const known = reach(like, light, order, cols, rows);
  if (known.filter(Boolean).length < cells.length * 0.06) return img; // 紙が見えない
  const field = spreadOut(cells, known, cols, rows);

  const level = LEVELS[strength];
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0, o = 0; y < height; y++) {
    const gy = Math.min(rows - 1, Math.max(0, (y + 0.5) / cell - 0.5));
    const y0 = Math.floor(gy);
    const y1 = Math.min(rows - 1, y0 + 1);
    const b = gy - y0;
    for (let x = 0; x < width; x++, o += 4) {
      const gx = Math.min(cols - 1, Math.max(0, (x + 0.5) / cell - 0.5));
      const x0 = Math.floor(gx);
      const x1 = Math.min(cols - 1, x0 + 1);
      const a = gx - x0;
      const c = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        const lit = (field[(y0 * cols + x0) * 3 + k] * (1 - a) + field[(y0 * cols + x1) * 3 + k] * a) * (1 - b)
          + (field[(y1 * cols + x0) * 3 + k] * (1 - a) + field[(y1 * cols + x1) * 3 + k] * a) * b;
        c[k] = data[o + k] / lit;
      }
      const low = Math.min(c[0], c[1], c[2]);
      const w = smooth(low, level.light) * (1 - smooth(Math.max(c[0], c[1], c[2]) - low, level.tint));
      for (let k = 0; k < 3; k++) out[o + k] = 255 * (Math.min(1, c[k]) * (1 - w) + w);
      out[o + 3] = 255;
    }
  }
  return { data: out, width, height };
}

// いちばん明るい紙から、となりへ少しずつ広げていって届くます目だけを紙とみなす。
// 影はなだらかに暗くなるので届き、塗った所は急に暗くなるので届かない。囲まれた所は、まわりから埋める
function reach(like, light, seeds, cols, rows) {
  const known = like.map(() => false);
  const list = seeds.filter((i) => like[i]);
  for (const i of list) known[i] = true;
  for (let k = 0; k < list.length; k++) {
    const i = list[k];
    const x = i % cols;
    for (const j of [x > 0 ? i - 1 : -1, x < cols - 1 ? i + 1 : -1, i - cols, i + cols]) {
      if (j >= 0 && j < cols * rows && !known[j] && like[j] && light[j] > light[i] * 0.86) { known[j] = true; list.push(j); }
    }
  }
  return known;
}

// わかっているます目の色を、わからないます目へなだらかに広げる
function spreadOut(cells, known, cols, rows) {
  const field = new Float32Array(cells.length * 3);
  const done = Uint8Array.from(known, Number);
  cells.forEach((c, i) => { if (known[i]) field.set(c, i * 3); });
  const around = (i) => {
    const x = i % cols;
    return [x > 0 ? i - 1 : -1, x < cols - 1 ? i + 1 : -1, i - cols, i + cols].filter((j) => j >= 0 && j < cells.length);
  };
  const mean = (list, k) => list.reduce((s, j) => s + field[j * 3 + k], 0) / list.length;
  for (let left = true; left;) { // 端から順に埋める
    left = false;
    const next = [];
    for (let i = 0; i < cells.length; i++) {
      if (done[i]) continue;
      const list = around(i).filter((j) => done[j]);
      if (list.length) next.push([i, [0, 1, 2].map((k) => mean(list, k))]);
      else left = true;
    }
    for (const [i, c] of next) { field.set(c, i * 3); done[i] = 1; }
  }
  for (let round = 0; round < 60; round++) { // 埋めた所をならす
    for (let i = 0; i < cells.length; i++) if (!known[i]) for (let k = 0; k < 3; k++) field[i * 3 + k] = mean(around(i), k);
  }
  return field;
}
