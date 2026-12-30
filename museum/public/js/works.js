// 作品のデータの決まりごと。画面とサーバー（worker/）の両方で使う。

const DATE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

// '' は「不明」。年だけ・年月でもよい
export function validDate(date) {
  if (date === '') return true;
  const m = typeof date === 'string' && DATE.exec(date);
  if (!m) return false;
  const [year, month = 1, day = 1] = m.slice(1).map((s) => (s === undefined ? undefined : Number(s)));
  return month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// 「年だけ」「年月」は、その年・その月の最初の日として比べる
export const full = (date) => (date ? `${date}-01-01`.slice(0, 10) : '');

// 今の並び（dates … 前からの作成日）の、何番目に入れるか
export function placeFor(date, dates) {
  if (!date) return dates.length;
  const at = dates.findIndex((d) => full(d) <= full(date));
  return at < 0 ? dates.length : at;
}

export const newId = () => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// 入力の間違い。なければ null
export function checkWork({ title, date, concept = '', thoughts = '' }) {
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 100) return '題名は 1〜100 文字で入れてください';
  if (!validDate(date)) return '作成日が正しくありません';
  for (const [name, text] of [['コンセプト', concept], ['込めた思い', thoughts]]) {
    if (typeof text !== 'string') return `${name}は文字で入れてください`;
    if (text.length > 2000) return `${name}は 2000 文字までにしてください`;
  }
  return null;
}
