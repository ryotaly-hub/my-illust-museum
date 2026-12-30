import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrange, parseDate, planImport, sheetRows } from '../public/js/sheet.js';

const HEAD = ['掲載順', '絵', '題名', '作成日', 'コンセプト', '込めた思い', '番号（自動）'];
const work = (id, date, title = id) => ({ id, title, date, concept: '', thoughts: '' });
const NOW = [work('a', '2024'), work('b', '2023-11'), work('c', '2019'), work('d', '')]; // 新しい順
const row = (w, order, over = {}) => { const x = { ...w, ...over }; return [order, , x.title, x.date, x.concept, x.thoughts, x.id]; };

test('表は作成日の古い順で、掲載順の数字は今の順番のまま。不明は最後', () => {
  assert.deepEqual(sheetRows(NOW).map((r) => [r.work.id, r.order]), [['c', 3], ['b', 2], ['a', 1], ['d', 4]]);
  assert.deepEqual(sheetRows([NOW[2], NOW[3], NOW[0], NOW[1]]).map((r) => [r.work.id, r.order]), [['c', 1], ['b', 4], ['a', 3], ['d', 2]]);
});

test('作成日は、Excel でよくある書き方と、日付に変えられた数も読める', () => {
  for (const [value, date] of [['', ''], [undefined, ''], [2019, '2019'], ['2019年', '2019'], ['2019/5', '2019-05'], ['2019年5月', '2019-05'], ['2019-05-31', '2019-05-31'],
    ['2019年5月31日', '2019-05-31'], ['２０１９／５／３', '2019-05-03'], [43616, '2019-05-31'], [45352.5, '2024-03-01']]) assert.equal(parseDate(value), date, String(value));
  for (const value of ['2019-02-30', '去年', '5/31', '2019-05-01-02', 12]) assert.equal(parseDate(value), null, String(value));
});

test('掲載順：書き換えた行だけが、その番号へ動く', () => {
  const to = (orders) => arrange(NOW, Object.entries(orders).map(([id, order]) => ({ ...(NOW.find((w) => w.id === id) ?? { id, date: id }), order }))).join(' ');
  assert.equal(to({ a: 1, b: 2, c: 3, d: 4 }), 'a b c d');
  assert.equal(to({ a: 1, b: 2, c: 1, d: 4 }), 'c a b d', '1 と重なっても、書き換えたほうが先頭');
  assert.equal(to({ a: 3, b: 2, c: 3, d: 4 }), 'b c a d');
  assert.equal(to({ a: 4, b: 3, c: 2, d: 1 }), 'd c b a');
  assert.equal(to({ c: 1, d: 1 }), 'c d a b', '書き換えた物どうしが重なったら、表の上の行が前');
  assert.equal(to({ b: 99 }), 'a c d b');
  assert.equal(to({ a: null }), 'a b c d', '空なら今の位置');
  assert.equal(to({ 2025: null, 2020: null, 2010: 2 }), '2025 2010 a b 2020 c d', '新しい作品は、空なら新しい順の位置');
});

test('新規・変更・そのままを見分け、何度読んでも増えない', () => {
  const rows = [HEAD, row(NOW[2], 3), row(NOW[1], 2, { concept: ' たのしい ' }), row(NOW[0], 1), [], row(NOW[3], 4), [, , ' はじめて ', '2018/4', '一行目\n二行目'], [' ']];
  const { items, ids } = planImport(rows, NOW);
  assert.deepEqual(items.map((x) => [x.line, x.isNew, x.changes, x.error]), [
    [2, false, [], null], [3, false, ['コンセプト'], null], [4, false, [], null], [6, false, [], null], [7, true, [], null]]);
  const added = items.at(-1);
  assert.deepEqual([added.title, added.date, added.concept, added.order], ['はじめて', '2018-04', '一行目\n二行目', null]);
  assert.deepEqual(ids, ['a', 'b', 'c', added.id, 'd']);
  const after = ids.map((id) => ({ ...NOW.find((w) => w.id === id), ...items.find((x) => x.id === id) }));
  const again = planImport(rows, after).items.at(-1);
  assert.deepEqual([again.id, again.isNew, again.changes], [added.id, false, []]);
  // 題名と作成日が同じでも、番号のある行が別にあれば、新しい作品
  assert.equal(planImport([HEAD, row(NOW[3], 4), [, , 'd']], NOW).items[1].isNew, true);
  // 別の美術館で書き出した表なら、番号をそのまま使う
  assert.deepEqual(planImport([HEAD, row(NOW[0], 1)], []).items.map((x) => [x.id, x.isNew]), [['a', true]]);
});

test('間違いのある行は、理由を付けて返す', () => {
  const errors = planImport([HEAD, [1, , '', '2019'], [1, , 'x', '去年'], ['先頭', , 'x'], [0, , 'x'], [1.5, , 'x'], row(NOW[0], 1), row(NOW[0], 1), [, , 'x', '', '', '', '番号 1'], [, , 'x', '', 'あ'.repeat(2001)]], NOW).items.map((x) => x.error);
  [/題名/, /作成日/, /掲載順/, /掲載順/, /掲載順/, null, /ほかの行と同じ/, /番号が正しく/, /2000/].forEach((want, i) => (want ? assert.match(errors[i], want) : assert.equal(errors[i], null)));
});

test('見出しの足りない表は断る。列の順は変わっていてもよい', () => {
  assert.throws(() => planImport([], NOW), /見出しがありません/);
  assert.throws(() => planImport([HEAD.filter((n) => n !== 'コンセプト')], NOW), /コンセプト/);
  assert.equal(planImport([HEAD.toReversed(), row(NOW[0], 1).toReversed()], NOW).items[0].id, 'a');
});
