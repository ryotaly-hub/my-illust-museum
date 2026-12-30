// 作品と Excel の表の行き来。1 行が 1 点で、行は作成日の古い順。絵はサムネイルを見せるだけで、読み込みには使わない。

import { checkWork, full, newId, placeFor, validDate } from './works.js';
import { loadPicture, toBlob } from './picture.js';
import { readXlsx, writeXlsx } from './xlsx.js';

export const WORKING = 'working.webp'; // 絵がまだない作品の看板

const COLUMNS = [
  { name: '掲載順', width: 9, number: true }, { name: '絵', width: 20 }, { name: '題名', width: 26 }, { name: '作成日', width: 13 },
  { name: 'コンセプト', width: 44 }, { name: '込めた思い', width: 44 }, { name: '番号（自動）', width: 22 },
];
const [BOX_W, BOX_H] = [132, 96]; // 表の中での絵の大きさ（画素）

// ---------- 書き出し ----------

// works は掲載順
export function sheetRows(works) {
  const age = ({ work }) => full(work.date) || '9999-99'; // 不明は最後
  return works.map((work, i) => ({ work, order: i + 1 })).sort((a, b) => (age(a) < age(b) ? -1 : age(a) > age(b) ? 1 : 0));
}

async function thumbnail(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('画像を読み取れない絵があったので、書き出しをやめました。もう一度お試しください');
  const canvas = await loadPicture(await res.blob(), BOX_W * 2);
  const k = Math.min(BOX_W / canvas.width, BOX_H / canvas.height);
  const jpeg = await toBlob(canvas, 'image/jpeg', 0.85); // Excel は WebP を表示できない
  return { bytes: new Uint8Array(await jpeg.arrayBuffer()), width: canvas.width * k, height: canvas.height * k };
}

export async function exportSheet(works, onStep) {
  const rows = sheetRows(works);
  const sign = await thumbnail(WORKING);
  const images = [];
  for (const [i, { work }] of rows.entries()) {
    onStep(i + 1, rows.length);
    images.push(work.thumb ? await thumbnail(work.thumb) : sign);
  }
  return writeXlsx({
    columns: COLUMNS, images, imageColumn: 1, rowHeight: 78,
    rows: rows.map(({ work, order }) => [order, null, work.title, work.date, work.concept, work.thoughts, work.id]),
  });
}

// ---------- 読み込み ----------

const tidy = (value) => String(value ?? '').trim();
const plain = (value) => tidy(value).normalize('NFKC'); // 全角の数字や記号も受け付ける

// 「2019」「2019/5/31」「2019年5月」や、Excel が日付に変えた数（1900 年からの日数）を、作品の形にそろえる。読めなければ null
export function parseDate(value) {
  const text = plain(value);
  if (/^\d{5}(\.\d+)?$/.test(text)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(text) * 86400000).toISOString().slice(0, 10);
  const m = /^(\d{4})(?:\s*[-/.年]\s*(\d{1,2})(?:\s*[-/.月]\s*(\d{1,2})\s*日?)?\s*月?)?\s*年?$/.exec(text);
  const date = m ? m.slice(1).filter(Boolean).map((s) => s.padStart(2, '0')).join('-') : text;
  return validDate(date) ? date : null;
}

/**
 * 表を読み取り、登録する前に見せる一覧を作る。works は今の作品（掲載順）。
 * 返すのは { items: [{ line, id, order, title, date, concept, thoughts, isNew, changes, error }], ids: 登録したあとの掲載順 }
 */
export function planImport(rows, works) {
  const top = rows.findIndex((r) => r.some((v) => tidy(v) === '題名'));
  const names = (rows[top] ?? []).map(tidy);
  const missing = COLUMNS.map((c) => c.name).filter((n) => n !== '絵' && !names.includes(n)); // 欄がないまま読むと、今の文を空にしてしまう
  if (missing.length) throw new Error(`この美術館で書き出した表ではありません。1 枚目のシートに、次の見出しがありません：${missing.join('・')}`);
  const [orderAt, , titleAt, dateAt, conceptAt, thoughtsAt, idAt] = COLUMNS.map((c) => names.indexOf(c.name));

  const now = new Map(works.map((w, i) => [w.id, { ...w, order: i + 1 }]));
  const lines = rows.slice(top + 1).map((r, i) => ({ r, line: top + i + 2 }))
    .filter(({ r }) => [orderAt, titleAt, dateAt, conceptAt, thoughtsAt, idAt].some((c) => tidy(r[c])));
  const used = new Set(lines.map(({ r }) => tidy(r[idAt])).filter(Boolean));
  const seen = new Set();

  const items = lines.map(({ r, line }) => {
    const [title, concept, thoughts] = [titleAt, conceptAt, thoughtsAt].map((c) => tidy(r[c]));
    const date = parseDate(r[dateAt]);
    const order = plain(r[orderAt]);
    let id = tidy(r[idAt]);
    // 番号が空でも、題名と作成日が同じ作品があればそれとみなす（同じファイルを 2 回読んでも増えない）
    if (!id) {
      id = works.find((w) => !used.has(w.id) && w.title === title && w.date === date)?.id ?? newId();
      used.add(id);
    }
    const error = !/^[\w-]{1,64}$/.test(id) ? '番号が正しくありません。新しい作品なら空にしてください'
      : seen.has(id) ? '番号がほかの行と同じです。新しい作品なら空にしてください'
        : order && !/^[1-9]\d{0,5}$/.test(order) ? '掲載順は 1 からの数字で入れてください'
          : date === null ? '作成日は 2019、2019-05、2019-05-31 のように入れてください'
            : checkWork({ title, date, concept, thoughts });
    seen.add(id);
    const item = { line, id, order: order ? Number(order) : null, title, date: date ?? tidy(r[dateAt]), concept, thoughts, isNew: !now.has(id), error };
    const old = now.get(id);
    item.changes = !old ? [] : [['掲載順', 'order'], ['題名', 'title'], ['作成日', 'date'], ['コンセプト', 'concept'], ['込めた思い', 'thoughts']]
      .filter(([, key]) => item[key] !== old[key] && !(key === 'order' && item.order === null)).map(([name]) => name);
    return item;
  });
  return { items, ids: arrange(works, items) };
}

// 登録したあとの掲載順。今と違う数字の行だけをその番号へ動かし、残りは順に詰める。番号のない新しい作品は、新しい順の位置に入れる
export function arrange(works, items) {
  const now = new Map(works.map((w, i) => [w.id, i + 1]));
  const moved = items.filter((x) => x.order !== null && x.order !== now.get(x.id)).sort((a, b) => a.order - b.order);
  const movedIds = new Set(moved.map((x) => x.id));
  const out = works.filter((w) => !movedIds.has(w.id));
  for (const x of items) if (x.order === null && !now.has(x.id)) out.splice(placeFor(x.date, out.map((w) => w.date)), 0, x);
  let last = -1;
  for (const x of moved) { // 同じ番号が重なったら、表の上の行を前にする
    last = Math.min(Math.max(x.order - 1, last + 1), out.length);
    out.splice(last, 0, x);
  }
  return out.map((x) => x.id);
}

export const readSheet = async (file, works) => planImport(await readXlsx(file), works);

// 途中で止まっても、同じ plan でやり直せば続きから直せる
export async function importSheet({ items, ids }, send, onStep) {
  const targets = items.filter((x) => x.isNew || x.changes.some((c) => c !== '掲載順'));
  for (const [i, { id, title, date, concept, thoughts }] of targets.entries()) {
    onStep(i + 1, targets.length);
    await send('PUT', `works/${id}`, { title, date, concept, thoughts });
  }
  await send('PUT', 'order', { ids });
}
