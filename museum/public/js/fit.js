// 絵と額の寸法。3D の部品に依存しない。単位はメートル。
// RAIL・CORNER・EDGE は museum/blender/dims.py の額の寸法と同じ値にする。

export const RAIL = 0.16;   // 額の幅
export const MAT = 0.06;    // 絵と額の間の余白（マット）
export const CORNER = 0.224; // 額の角の部品の 1 辺
export const EDGE = 0.192;   // 額の辺の部品の長さ（くり返して並べる）

// 額を含む外寸が maxW × maxH に収まる、いちばん大きい絵の寸法
export function fitArtwork(pxW, pxH, maxW, maxH) {
  const ratio = pxW > 0 && pxH > 0 ? pxW / pxH : 1; // 大きさがわからない絵は正方形として扱う
  const innerW = maxW - 2 * (RAIL + MAT);
  const innerH = maxH - 2 * (RAIL + MAT);
  const w = Math.min(innerW, innerH * ratio);
  return { w, h: w / ratio };
}

// 額の部品の置き方。絵の中心が原点。どの部品も左上（外側の角）を基準に、右と下へ伸びる向きが回転 0。
// 角どうしが重なる細い絵では、部品全体を scale で縮める
export function frameParts(w, h) {
  const W = w + 2 * (RAIL + MAT);
  const H = h + 2 * (RAIL + MAT);
  const scale = Math.min(1, W / (2 * CORNER), H / (2 * CORNER));
  const c = CORNER * scale;
  const q = Math.PI / 2;
  const lenX = Math.max(0, W - 2 * c);
  const lenY = Math.max(0, H - 2 * c);
  const count = (len) => (len > 0 ? Math.max(1, Math.round(len / (EDGE * scale))) : 0);
  return {
    corners: [
      { x: -W / 2, y: H / 2, rot: 0, scale },
      { x: W / 2, y: H / 2, rot: -q, scale },
      { x: W / 2, y: -H / 2, rot: 2 * q, scale },
      { x: -W / 2, y: -H / 2, rot: q, scale },
    ],
    edges: [
      { x: -W / 2 + c, y: H / 2, rot: 0, length: lenX, count: count(lenX), scale },
      { x: W / 2, y: H / 2 - c, rot: -q, length: lenY, count: count(lenY), scale },
      { x: W / 2 - c, y: -H / 2, rot: 2 * q, length: lenX, count: count(lenX), scale },
      { x: -W / 2, y: -H / 2 + c, rot: q, length: lenY, count: count(lenY), scale },
    ],
  };
}
