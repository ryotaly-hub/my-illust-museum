// 管理画面を、手元のサーバー（worker/）と実際の Chrome で確かめる。npm run test:admin で動かす（手元だけ）
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { deflateSync, crc32 } from 'node:zlib';
import { openChrome } from './chrome.mjs';
import { startWorker } from '../../worker/testing.mjs';

const PASSWORD = 'test-password';
const dir = mkdtempSync(join(tmpdir(), 'museum-admin-'));
let w;
let c;
before(async () => { [w, c] = await Promise.all([startWorker(PASSWORD), openChrome()]); });
after(async () => { await Promise.all([w?.close(), c?.close()]); rmSync(dir, { recursive: true, force: true }); });

// 茶色い机に白い紙を置いた写真（赤い丸は紙の左上寄り）
function photo(name, width = 800, height = 600) {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const paper = x > 150 && x < 650 && y > 100 && y < 450;
      const color = !paper ? [120, 85, 60] : Math.hypot(x - 280, y - 200) < 60 ? [200, 40, 40] : [235, 228, 210];
      color.forEach((v, k) => { rows[y * (width * 3 + 1) + 1 + x * 3 + k] = v; });
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const file = join(dir, name);
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]));
  return file;
}

const run = (code) => c.evaluate(`(async () => { const $ = (id) => document.getElementById(id); ${code} })()`);
const until = async (code, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(80)) if (await run(`return !!(${code})`)) return;
  assert.fail(`待っても、こうならない：${code}\n${await run('return document.body.innerText.slice(0, 900)')}`);
};
const go = async (path) => { await c.send('Page.navigate', { url: new URL(path, w.url).href }); await sleep(250); };
const press = (id) => run(`$('${id}').click()`);
const fill = (values) => run(`for (const [id, v] of Object.entries(${JSON.stringify(values)})) { $(id).value = v; $(id).dispatchEvent(new Event('input', { bubbles: true })); }`);
const choose = async (id, file) => {
  const { result } = await c.send('Runtime.evaluate', { expression: `document.getElementById('${id}')` });
  await c.send('DOM.setFileInputFiles', { objectId: result.objectId, files: [file] });
};
const login = async (password = PASSWORD) => { await fill({ 'login-password': password }); await run(`$('login-form').requestSubmit()`); };
const list = () => run(`return [...document.querySelectorAll('#works b')].map((b) => b.textContent)`);
const museum = async () => (await fetch(new URL('api/museum', w.url))).json();
const confirmNext = (accept) => run(`window.confirm = () => ${accept}`);
async function add(title, values = {}) {
  await press('add');
  await choose('file', join(dir, 'a.png'));
  await until(`!$('fix').hidden && $('result').width > 1`);
  await fill({ title, ...values });
  await press('save');
  await until(`$('editor').hidden`);
}

test('管理画面', async (t) => {
  photo('a.png');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 1, mobile: true });

  await t.test('パスワードを入れるまで、中は見えない', async () => {
    await go('admin');
    await until(`$('login').open`);
    assert.equal(await run(`return $('home').hidden && $('editor').hidden`), true);
    await login('ちがうパスワード');
    await until(`$('login-message').textContent.includes('違います')`);
    await login();
    await until(`!$('home').hidden`);
    assert.match(await run(`return $('list-message').textContent`), /まだ絵がありません/);
  });

  await t.test('まだ 1 点もないうちは、一覧に見本の絵が出る', async () => {
    const { exhibits } = await run(`const { exhibits } = await import('/js/api.js'); const r = await exhibits(); return { exhibits: [r.live, r.sample, r.works.length] }`);
    assert.deepEqual(exhibits, [true, true, 6]);
    assert.equal((await museum()).works.length, 0);
  });

  await t.test('写真を選ぶと紙の四隅を見つけ、白く直して展示できる', async () => {
    await press('add');
    await choose('file', join(dir, 'a.png'));
    await until(`!$('fix').hidden && $('result').width > 1`);
    const corners = await run(`return [...document.querySelectorAll('.corner')].map((b) => [parseFloat(b.style.left) * 8, parseFloat(b.style.top) * 6])`);
    [[150, 100], [650, 100], [650, 450], [150, 450]].forEach(([x, y], i) => assert.ok(Math.hypot(corners[i][0] - x, corners[i][1] - y) < 14, JSON.stringify(corners)));
    await press('save'); // 題名がない
    await sleep(200);
    assert.equal((await museum()).works.length, 0);
    await fill({ title: 'あかい丸', year: '2024', concept: '<img src=x onerror="window.broken = 1">' });
    await press('save');
    await until(`$('editor').hidden`);
    const [work] = (await museum()).works;
    assert.deepEqual([work.title, work.date, work.concept], ['あかい丸', '2024', '<img src=x onerror="window.broken = 1">']);
    assert.ok(Math.abs(work.width / work.height - 500 / 350) < 0.02, `${work.width}×${work.height}`);
    const px = await run(`const i = new Image(); i.src = '${work.image}'; await i.decode(); const k = document.createElement('canvas'); k.width = i.width; k.height = i.height; const g = k.getContext('2d'); g.drawImage(i, 0, 0);
      return [[.9, .9], [.26, .28]].map(([x, y]) => [...g.getImageData(i.width * x, i.height * y, 1, 1).data])`);
    assert.ok(px[0].every((v) => v > 246), `紙 ${px[0]}`);
    assert.ok(px[1][0] > 170 && px[1][1] < 90, `丸 ${px[1]}`);
  });

  await t.test('年だけ・年月・不明の作成日。年がないのに月だけなら、送らずに知らせる', async () => {
    await add('ふるい絵', { year: '2001', month: '05' });
    await add('いつかの絵');
    assert.deepEqual(await list(), ['あかい丸', 'ふるい絵', 'いつかの絵']);
    await run(`document.querySelector('#works li:nth-child(3) .buttons button:last-child').click()`);
    await fill({ month: '03' });
    await press('save');
    await until(`$('work-message').textContent.includes('年')`);
    await confirmNext(true);
    await press('cancel');
  });

  await t.test('並べ替え：ボタンでも、つまんで動かしても、館内の順が変わる', async () => {
    await run(`document.querySelector('#works li:nth-child(3) .buttons button').click()`);
    assert.deepEqual(await list(), ['あかい丸', 'いつかの絵', 'ふるい絵']);
    await run(`document.querySelector('#works li:nth-child(1)').scrollIntoView()`);
    const [x, y, to] = await run(`const r = (n) => document.querySelector('#works li:nth-child(' + n + ')').getBoundingClientRect(); return [r(1).left + 20, r(1).top + 40, r(3).bottom - 5]`);
    const mouse = (type, my, buttons) => c.send('Input.dispatchMouseEvent', { type, x, y: my, button: 'left', buttons, clickCount: 1 });
    await mouse('mousePressed', y, 1);
    for (let i = 1; i <= 8; i++) await mouse('mouseMoved', y + ((to - y) * i) / 8, 1);
    await mouse('mouseReleased', to, 0);
    assert.deepEqual(await list(), ['いつかの絵', 'ふるい絵', 'あかい丸']);
    await sleep(400);
    assert.deepEqual((await museum()).works.map((x2) => x2.title), ['いつかの絵', 'ふるい絵', 'あかい丸']);
  });

  await t.test('文だけ直しても画像はそのまま。補正をやり直すと、前の四隅と強さから始まる', async () => {
    const before = (await museum()).works[2];
    const open = () => run(`document.querySelector('#works li:nth-child(3) .buttons button:last-child').click()`);
    await open();
    await fill({ title: 'まっかな丸' });
    await press('save');
    await until(`$('editor').hidden`);
    assert.deepEqual((await museum()).works[2], { ...before, title: 'まっかな丸' });
    await open();
    await press('redo');
    await until(`!$('fix').hidden && $('result').width > 1`);
    await press('rotate');
    await run(`document.querySelector('[name=strength][value="2"]').click()`);
    await press('save');
    await until(`$('editor').hidden`);
    const turned = (await museum()).works[2];
    assert.ok(turned.height > turned.width);
    await open();
    await press('redo');
    await until(`!$('fix').hidden && $('result').width > 1`);
    assert.equal(await run(`return document.querySelector('[name=strength]:checked').value`), '2');
    assert.equal(await run(`return $('result').height > $('result').width`), true);
    await press('cancel');
  });

  await t.test('送信の途中で通信が切れても、内容が残り、送り直しても 1 点だけ増える', async () => {
    await run(`const real = window.fetch; window.uploads = 0; window.fetch = (url, o) => {
      if (String(url).startsWith('api/images')) window.uploads++;
      if (window.cut && String(url).startsWith('api/works/')) return window.cut === 'after' ? real(url, o).then(() => { throw new TypeError('切れた'); }) : Promise.reject(new TypeError('切れた'));
      return real(url, o); }; window.cut = 'before';`);
    await press('add');
    await choose('file', join(dir, 'a.png'));
    await until(`!$('fix').hidden && $('result').width > 1`);
    await fill({ title: 'とちゅうの絵', thoughts: '消えないで' });
    await press('save');
    await until(`$('work-message').textContent.includes('通信できません')`);
    assert.equal(await run(`return $('thoughts').value + $('editor').hidden`), '消えないでfalse');
    await run(`window.cut = 'after'`); // 届いたのに、返事だけ届かなかった
    await press('save');
    await until(`!$('save').disabled`);
    await run(`window.cut = null`);
    await press('save');
    await until(`$('editor').hidden`);
    assert.equal(await run('return window.uploads'), 3, '画像は 1 回ずつしか送らない');
    assert.equal((await museum()).works.length, 4);
  });

  await t.test('ログインが切れていても、入れ直せばそのまま保存できる', async () => {
    await press('add');
    await choose('file', join(dir, 'a.png'));
    await until(`!$('fix').hidden && $('result').width > 1`);
    await fill({ title: '五まいめ' });
    await c.send('Network.clearBrowserCookies');
    await press('save');
    await until(`$('login').open`);
    await login();
    await until(`$('editor').hidden`);
    assert.equal((await museum()).works.length, 5);
  });

  await t.test('控えを書き出し、すべて消してから戻すと、元どおりになる。前の形式も足せる', async () => {
    await c.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
    const before = await run(`return (await fetch('api/admin')).json()`);
    await press('export');
    await until(`$('backup-message').textContent.includes('5 点を書き出しました')`);
    await sleep(500);
    const file = join(dir, readdirSync(dir).find((f) => /^michans-museum-.*\.json$/.test(f)));
    const saved = JSON.parse(readFileSync(file));
    assert.ok(saved.works.every((x) => x.imageData.startsWith('data:image/') && x.originalData.startsWith('data:image/')));
    await run(`for (const x of ${JSON.stringify(before.works.slice(0, 4).map((x) => x.id))}) await fetch('api/works/' + x, { method: 'DELETE' })`);
    await confirmNext(true);
    await choose('import', file);
    await until(`!$('import-choice').hidden`);
    await press('import-replace');
    await until(`$('backup-message').textContent.includes('5 点を読み込みました')`, 15000);
    const after = await run(`return (await fetch('api/admin')).json()`);
    const plain = ({ image, thumb, original, ...rest }) => rest;
    assert.deepEqual(after.works.map(plain), before.works.map(plain));

    const old = join(dir, 'old.json');
    writeFileSync(old, JSON.stringify({ format: 'my-illust-museum-backup', version: 1, works: [
      { id: 'wold1', title: 'むかしの絵', description: '前の説明', date: '2020-01-02T10:30', image: '/assets/x.png', frame: 'portrait-1', imageData: saved.works[0].imageData },
      { id: 'wold2', title: '画像なし', description: '', date: '2020-01-02', imageData: null },
      { ...saved.works[0] },
    ] }));
    await choose('import', old);
    await until(`$('import-summary').textContent.includes('画像のない 1 点')`);
    await press('import-merge');
    await until(`$('backup-message').textContent.includes('1 点を読み込みました')`, 15000);
    const got = (await museum()).works.find((x) => x.id === 'wold1');
    assert.deepEqual([got.concept, got.date], ['前の説明', '2020-01-02']);
    writeFileSync(old, '{"format":"x"}');
    await choose('import', old);
    await until(`$('backup-message').textContent.includes('書き出したファイルではありません')`);
  });

  await t.test('絵を消せる。確認でやめれば消えない', async () => {
    const open = () => run(`document.querySelector('#works li:nth-child(1) .buttons button:last-child').click()`);
    await confirmNext(false);
    await open();
    await press('remove');
    await sleep(300);
    assert.equal((await museum()).works.length, 6);
    await confirmNext(true);
    await press('remove');
    await until(`$('editor').hidden`);
    assert.equal((await museum()).works.length, 5);
  });

  await t.test('一覧のページに、絵と解説が文字のまま出る', async () => {
    await go('list.html');
    await until(`document.querySelectorAll('article').length === 5`);
    assert.match(await run(`return $('list').innerText`), /<img src=x onerror=/);
    assert.equal(await run('return window.broken'), undefined);
    assert.equal(await run('return document.documentElement.scrollWidth <= innerWidth'), true);
  });

  await t.test('館内に、登録した絵だけが飾られる', async () => {
    assert.equal(await c.open(`${w.url}?view=room1`), 'ready');
    const names = await run(`return performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /images\\/full-|sample\\/[0-9]/.test(n))`);
    assert.equal(names.length, 5);
    assert.ok(names.every((n) => n.includes('images/full-')));
    // 肖像の目を回したあとの画面。間違えれば理由が出て、正しければ管理画面へ移る
    await c.send('Network.clearBrowserCookies');
    await run(`$('login').showModal()`);
    await login('ちがうパスワード');
    await until(`$('login-message').textContent.includes('違います')`);
    await login();
    await until(`location.pathname === '/admin' && $('home') && !$('home').hidden`);
  });

  await t.test('館内で贈った花が、サーバーと管理画面の本数に出る。開き直しても残り、通信が切れたら花は動かない', async () => {
    const ready = `document.documentElement.dataset.state === 'ready' && $('caption').classList.contains('open')`;
    const counts = async () => (await museum()).works.map((x) => x.roses);
    const none = await counts();
    await go('?view=art');
    await until(ready, 15000);
    await press('give');
    await press('give');
    await until(`$('caption-roses').textContent === 'バラ 1輪' && $('give').disabled`);
    assert.deepEqual(await counts(), none.with(0, 1));
    await go('?view=art');
    await until(ready, 15000);
    assert.deepEqual(await run(`return [$('caption-roses').textContent, $('give').textContent, $('give').disabled]`), ['バラ 1輪', '贈りました', true]);
    await press('next');
    await until(`$('give').textContent === '花を移す'`);
    await run(`window.fetch = () => Promise.reject(new TypeError('offline'))`);
    await press('give');
    await until(`$('rose-message').textContent.includes('通信できませんでした')`);
    assert.deepEqual(await run(`return [$('caption-roses').textContent, $('give').textContent, $('give').disabled]`), ['', '花を移す', false]);
    assert.deepEqual(await counts(), none.with(0, 1));
    await go('admin');
    await until(`document.querySelector('#works .roses')`);
    assert.deepEqual(await run(`return [...document.querySelectorAll('#works .roses')].map((e) => e.textContent)`), ['バラ 1輪']);
  });
  assert.deepEqual(c.errors, []);
});
