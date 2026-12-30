// 控えの書き出しと読み込み。大きなファイルをサーバーで組み立てると無料枠の計算時間を超えるので、ブラウザで行う。
// 形式: { format, version, exportedAt, artist, works: [{ ...作品, imageData, originalData }] }。画像は data URL。
// 作業中の作品は imageData が null。version 1 は前の美術館の形式（説明は description、作成日には時刻が付く。元の写真はない）

import { checkWork } from './works.js';
import { loadPicture, encode } from './picture.js';
import { makeThumb } from './retouch.js';

const FORMAT = 'my-illust-museum-backup';

const toDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

async function picture(url) {
  if (!url) return null;
  const res = await fetch(url);
  if (!res.ok) throw new Error('画像を読み取れない絵があったので、書き出しをやめました。もう一度お試しください');
  return toDataUrl(await res.blob());
}

export async function exportAll({ works, artist }, onStep) {
  const parts = [`{"format":"${FORMAT}","version":2,"exportedAt":${JSON.stringify(new Date().toISOString())},"artist":${JSON.stringify(artist)},"works":[`];
  for (const [i, { image, thumb, original, ...work }] of works.entries()) {
    onStep(i + 1, works.length);
    parts.push(new Blob([i ? ',' : '', JSON.stringify({ ...work, imageData: await picture(image), originalData: await picture(original) })]));
  }
  return new Blob([...parts, ']}\n'], { type: 'application/json' });
}

// ファイルの中身を確かめて、いまの形にそろえる
export function readBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { /* 下で断る */ }
  if (data?.format !== FORMAT || !Array.isArray(data.works)) throw new Error('この美術館で書き出したファイルではありません');
  const ids = new Set();
  const works = [];
  let noPicture = 0;
  for (const w of data.works) {
    const work = {
      id: w?.id, title: w?.title, date: String(w?.date ?? '').slice(0, 10),
      concept: w?.concept ?? w?.description ?? '', thoughts: w?.thoughts ?? '', edit: w?.edit ?? null, imageData: w?.imageData, originalData: w?.originalData,
    };
    const wrong = !/^[\w-]{1,64}$/.test(work.id) || ids.has(work.id) ? '番号が正しくありません' : checkWork(work);
    if (wrong) throw new Error(`読み込めない絵があります：${work.title || '（題名なし）'}（${wrong}）`);
    ids.add(work.id);
    if (work.imageData || data.version === 2) works.push(work);
    else noPicture++;
  }
  return { works, artist: data.artist ?? null, noPicture };
}

// upload と send は admin.js から受け取る（ログインが切れたときに聞き直すため）
export async function importAll(backup, mode, now, { upload, send }, onStep) {
  const have = new Set(now.works.map((w) => w.id));
  const targets = mode === 'merge' ? backup.works.filter((w) => !have.has(w.id)) : backup.works;
  for (const [i, { id, imageData, originalData, ...text }] of targets.entries()) {
    onStep(i + 1, targets.length);
    if (!imageData) { // 作業中
      await send('PUT', `works/${id}`, text);
      continue;
    }
    const blob = (url) => fetch(url).then((r) => r.blob());
    const canvas = await loadPicture(await blob(imageData));
    const keys = await upload({ full: await encode(canvas, 0.92), thumb: await makeThumb(canvas), ...(originalData && { original: await blob(originalData) }) }, {});
    await send('PUT', `works/${id}`, { ...text, ...keys, width: canvas.width, height: canvas.height });
  }
  if (mode === 'replace') { // 新しい分がすべて入ってから、残りを消す
    const keep = new Set(backup.works.map((w) => w.id));
    for (const w of now.works) if (!keep.has(w.id)) await send('DELETE', `works/${w.id}`);
    await send('PUT', 'order', { ids: backup.works.map((w) => w.id) });
    if (backup.artist?.title) await send('PUT', 'artist', { title: backup.artist.title, about: backup.artist.about ?? '' });
  }
  return { added: targets.length, skipped: backup.works.length - targets.length };
}
