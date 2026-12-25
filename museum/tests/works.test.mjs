import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validDate, placeFor, checkWork } from '../public/js/works.js';

test('作成日は、年だけ・年月・年月日・不明を受け付け、ない日付は断る', () => {
  for (const d of ['', '2019', '2019-05', '2019-05-31', '2024-02-29']) assert.ok(validDate(d), d);
  for (const d of ['2019-13', '2019-00', '2019-02-30', '2023-02-29', '2019-5', '19', '2019-05-01T10:00', null, 2019]) assert.ok(!validDate(d), String(d));
});

test('新しい絵は、自分より古い絵の直前に入る。不明なら最後', () => {
  const dates = ['2024-05-03', '2023-11', '2022', ''];
  for (const [date, at] of [['2025', 0], ['2024-05-03', 0], ['2024-01-01', 1], ['2023-11-02', 1], ['2023-10-31', 2], ['2022-06', 2], ['2020', 3], ['', 4]]) {
    assert.equal(placeFor(date, dates), at, date);
  }
  assert.equal(placeFor('2023', ['2019', '2024']), 0, '手で並べ替えたあとも、先頭から見て最初の古い絵の前');
  assert.equal(placeFor('2020', []), 0);
});

test('題名は必ず要り、長すぎる文は断る', () => {
  assert.equal(checkWork({ title: 'ねこ', date: '' }), null);
  assert.match(checkWork({ title: '  ', date: '' }), /題名/);
  assert.match(checkWork({ title: 'あ'.repeat(101), date: '' }), /題名/);
  assert.match(checkWork({ title: 'ねこ', date: '2019-13' }), /作成日/);
  assert.match(checkWork({ title: 'ねこ', date: '', thoughts: 'あ'.repeat(2001) }), /2000/);
  assert.match(checkWork({ title: 'ねこ', date: '', concept: 3 }), /文字/);
});
