// 写真の読み込み・縮小・書き出し。ブラウザの canvas を使う。

const KEEP = 3200; // 元の写真を残しておく大きさ（長い辺の画素）

function canvasOf(width, height) {
  return Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) });
}

export function shrink(source, max) {
  const [w, h] = [source.naturalWidth || source.width, source.naturalHeight || source.height];
  const k = Math.min(1, max / Math.max(w, h));
  const canvas = canvasOf(w * k, h * k);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; // 透けている画像は、白い紙に置く
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// 描き直すので、向きは見たとおりになり、撮った場所などの情報は残らない
export async function loadPicture(blob, max = KEEP) {
  const image = new Image();
  image.src = URL.createObjectURL(blob);
  try {
    await image.decode();
    return shrink(image, max);
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

export const pixels = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);

export function draw({ data, width, height }, canvas = canvasOf(width, height)) {
  Object.assign(canvas, { width, height });
  canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
  return canvas;
}

export const toBlob = (canvas, type, quality) => new Promise((resolve) => { canvas.toBlob(resolve, type, quality); });

// Safari は WebP で書き出せず、大きな PNG になるので、そのときは JPEG にする
export async function encode(canvas, quality) {
  const webp = await toBlob(canvas, 'image/webp', quality);
  const blob = webp?.type === 'image/webp' ? webp : await toBlob(canvas, 'image/jpeg', quality);
  if (!blob) throw new Error('画像を書き出せませんでした');
  return blob;
}
