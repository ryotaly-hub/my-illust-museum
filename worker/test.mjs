// サーバー（worker/）のテスト。手元の Cloudflare（wrangler dev）を空のデータで動かして確かめる。npm run test:worker
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './testing.mjs';

let w;
let cookie;
const PASSWORD = 'test-password';
before(async () => { w = await startWorker(PASSWORD); });
after(() => w?.close());

const call = async (method, path, { body, as = cookie, ip = '10.0.0.1', headers = {} } = {}) => {
  const res = await fetch(new URL(path, w.url), {
    method,
    headers: { 'CF-Connecting-IP': ip, ...(as ? { Cookie: as } : {}), ...(body && !(body instanceof Uint8Array) ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body instanceof Uint8Array ? body : body && JSON.stringify(body),
  });
  const type = res.headers.get('Content-Type') || '';
  return { status: res.status, headers: res.headers, data: type.includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer()) };
};
const login = async (password, ip) => call('POST', '/api/login', { body: { password }, as: '', ip });
const cookieOf = (r) => r.headers.get('Set-Cookie')?.split(';')[0];
const picture = (n) => new Uint8Array(2000).fill(n);
const upload = async (kind, n = 1, type = 'image/webp') => (await call('POST', `/api/images?kind=${kind}`, { body: picture(n), headers: { 'Content-Type': type } })).data.key;
const newWork = async (over = {}) => ({
  title: 'ねこ', date: '2024', concept: '', thoughts: '', width: 1200, height: 900, edit: { strength: 1 },
  image: await upload('full'), thumb: await upload('thumb'), original: await upload('original'), ...over,
});
const titles = async () => (await call('GET', '/api/museum', { as: '' })).data.works.map((x) => x.title);

test('サーバー', async (t) => {
  await t.test('最初は 0 点。ログインしていないと、直せないし見えない', async () => {
    const r = await call('GET', '/api/museum', { as: '' });
    assert.deepEqual([r.status, r.data], [200, { works: [], artist: null, rose: null }]);
    for (const [method, path] of [['GET', '/api/admin'], ['PUT', '/api/works/a'], ['DELETE', '/api/works/a'], ['PUT', '/api/order'], ['PUT', '/api/artist'], ['POST', '/api/password'], ['POST', '/api/images?kind=full']]) {
      assert.equal((await call(method, path, { as: '', body: method === 'GET' ? undefined : {} })).status, 401, path);
      assert.equal((await call(method, path, { as: 'session=9999999999999.abcd', body: method === 'GET' ? undefined : {} })).status, 401, path);
    }
  });

  await t.test('パスワードでログインできる。Cookie はプログラムから読めない', async () => {
    assert.equal((await login('0000', '10.0.0.2')).status, 401);
    const r = await login(PASSWORD);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('Set-Cookie'), /HttpOnly/);
    assert.match(r.headers.get('Set-Cookie'), /SameSite=Strict/);
    assert.match(r.headers.get('Set-Cookie'), /Max-Age=2592000/);
    cookie = cookieOf(r);
    assert.equal((await call('GET', '/api/admin')).status, 200);
    assert.equal((await call('GET', '/api/nothing')).status, 404);
  });

  await t.test('5 回続けて間違えると、その相手だけ、正しいパスワードでも受け付けない', async () => {
    for (let i = 0; i < 5; i++) assert.equal((await login('wrong-password', '10.0.0.3')).status, 401);
    assert.equal((await login(PASSWORD, '10.0.0.3')).status, 429);
    assert.equal((await login(PASSWORD, '10.0.0.4')).status, 200);
    // 途中で成功したら数え直す
    for (let i = 0; i < 4; i++) await login('wrong-password', '10.0.0.5');
    await login(PASSWORD, '10.0.0.5');
    assert.equal((await login('wrong-password', '10.0.0.5')).status, 401);
    assert.equal((await login(PASSWORD, '10.0.0.5')).status, 200);
    // IPv6 は、同じ家の中で変わる後ろ半分を見ない
    for (let i = 0; i < 5; i++) await login('wrong-password', `2001:db8:1:2::${i + 1}`);
    assert.equal((await login(PASSWORD, '2001:db8:1:2:9:9:9:9')).status, 429);
  });

  await t.test('絵を登録すると、作成日に合う位置に並び、画像が出る。元の写真と補正の値は、だれにでもは見せない', async () => {
    const first = await newWork({ title: '  ねこ ', concept: '<b>太字</b>' });
    assert.equal((await call('PUT', '/api/works/w1', { body: first })).status, 200);
    await call('PUT', '/api/works/w2', { body: await newWork({ title: 'きりん', date: '2025-03' }) });
    await call('PUT', '/api/works/w3', { body: await newWork({ title: '不明', date: '' }) });
    await call('PUT', '/api/works/w4', { body: await newWork({ title: 'ぞう', date: '2023-12-31' }) });
    assert.deepEqual(await titles(), ['きりん', 'ねこ', 'ぞう', '不明']);
    const work = (await call('GET', '/api/museum', { as: '' })).data.works[1];
    assert.deepEqual(work, { id: 'w1', title: 'ねこ', date: '2024', concept: '<b>太字</b>', thoughts: '', image: `images/${first.image}`, thumb: `images/${first.thumb}`, width: 1200, height: 900, roses: 0 });
    const image = await call('GET', `/${work.image}`, { as: '' });
    assert.equal(image.headers.get('Content-Type'), 'image/webp');
    assert.match(image.headers.get('X-Robots-Tag'), /noindex/);
    assert.equal(image.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.deepEqual(image.data, picture(1));
    assert.equal((await call('GET', `/images/${first.original}`, { as: '' })).status, 401);
    assert.equal((await call('GET', `/images/${first.original}`)).status, 200);
    const mine = (await call('GET', '/api/admin')).data.works[1];
    assert.deepEqual([mine.original, mine.edit], [`images/${first.original}`, { strength: 1 }]);
  });

  await t.test('同じ登録を送り直しても増えない。編集しても並びは変わらず、替えた画像の前の分は消える', async () => {
    const again = await newWork({ title: 'ねこ2', date: '2000' });
    for (let i = 0; i < 2; i++) assert.equal((await call('PUT', '/api/works/w1', { body: again })).status, 200);
    const before = (await call('GET', '/api/admin')).data.works[1];
    const { image, thumb, original, width, height, edit, ...text } = again;
    assert.equal((await call('PUT', '/api/works/w1', { body: { ...text, title: 'ねこ3' } })).status, 200);
    assert.deepEqual(await titles(), ['きりん', 'ねこ3', 'ぞう', '不明']);
    assert.equal((await call('GET', '/api/admin')).data.works[1].image, before.image);
    await call('PUT', '/api/works/w1', { body: await newWork({ title: 'ねこ4' }) });
    assert.equal((await call('GET', `/${before.image}`)).status, 404);
    assert.equal((await call('GET', `/${before.original}`)).status, 404);
  });

  await t.test('花は1人1輪。別の絵へ移すと、前の絵からは消える。絵が消えたら、また贈れる', async () => {
    const enter = async () => (await call('GET', '/api/museum', { as: '' })).headers.get('Set-Cookie');
    const give = (as, work) => call('PUT', '/api/rose', { as, body: { work } });
    const look = async (as) => { const { works, rose } = (await call('GET', '/api/museum', { as })).data; return [works.map((x) => x.roses), rose]; }; // w2, w1, w4, w3 の順
    const header = await enter();
    assert.match(header, /^visitor=[0-9a-f-]{36}; .*HttpOnly.*SameSite=Strict/);
    const [a, b] = [header, await enter()].map((h) => h.split(';')[0]);
    assert.notEqual(a, b);
    assert.equal((await call('GET', '/api/museum', { as: a })).headers.get('Set-Cookie').split(';')[0], a, '来るたびに同じ番号を延ばす');

    for (let i = 0; i < 2; i++) assert.equal((await give(a, 'w1')).status, 200);
    assert.equal((await give(b, 'w1')).status, 200);
    assert.deepEqual(await look(a), [[0, 2, 0, 0], 'w1']);
    await give(a, 'w2');
    assert.deepEqual(await look(a), [[1, 1, 0, 0], 'w2']);
    assert.deepEqual((await call('GET', '/api/admin')).data.works.map((x) => x.roses), [1, 1, 0, 0]);

    assert.equal((await give(a, 'nothing')).status, 404);
    assert.deepEqual((await look(a))[1], 'w2', '贈れなかったときは、前の花が残る');
    for (const as of ['', 'visitor=1']) assert.equal((await give(as, 'w1')).status, 400, 'Cookie が使えないと、何輪でも贈れてしまう');
    assert.equal((await call('PUT', '/api/rose', { as: a, body: { work: 'w1' }, headers: { Origin: 'https://example.com' } })).status, 403);

    await call('PUT', '/api/works/w9', { body: await newWork({ title: 'すぐ消す', date: '1990' }) });
    await give(b, 'w9');
    await call('DELETE', '/api/works/w9');
    assert.deepEqual(await look(b), [[1, 0, 0, 0], null]);
  });

  await t.test('並べ替え。数が合わないときは断る。あとから足しても、手で決めた順は崩れない', async () => {
    assert.equal((await call('PUT', '/api/order', { body: { ids: ['w4', 'w3', 'w2', 'w1'] } })).status, 200);
    assert.deepEqual(await titles(), ['ぞう', '不明', 'きりん', 'ねこ4']);
    for (const ids of [['w4', 'w3', 'w2'], ['w4', 'w4', 'w2', 'w1'], ['w4', 'w3', 'w2', 'x'], 'w1']) {
      assert.equal((await call('PUT', '/api/order', { body: { ids } })).status, 409);
    }
    await call('PUT', '/api/works/w5', { body: await newWork({ title: 'とり', date: '2023' }) });
    assert.deepEqual(await titles(), ['ぞう', 'とり', '不明', 'きりん', 'ねこ4']);
  });

  await t.test('正しくない登録は断る', async () => {
    const ok = await newWork();
    for (const over of [{ title: '' }, { date: '2024-02-30' }, { width: 0 }, { height: 'x' }, { image: 'full-nothing' }, { image: ok.original }, { original: ok.image }, { thumb: undefined }]) {
      assert.equal((await call('PUT', '/api/works/bad', { body: { ...ok, ...over } })).status, 400, JSON.stringify(over));
    }
    assert.equal((await call('PUT', '/api/works/a%2Fb', { body: ok })).status, 404);
    // ほかの作品の画像は使えない（消したときに巻き添えになるため）
    const used = (await call('GET', '/api/admin')).data.works[0].image.replace('images/', '');
    assert.equal((await call('PUT', '/api/works/bad', { body: { ...ok, image: used } })).status, 400);
    for (const type of ['text/html', 'image/svg+xml']) assert.equal((await call('POST', '/api/images?kind=full', { body: picture(1), headers: { 'Content-Type': type } })).status, 400);
    assert.equal((await call('POST', '/api/images?kind=other', { body: picture(1), headers: { 'Content-Type': 'image/webp' } })).status, 400);
    assert.equal((await call('POST', '/api/images?kind=full', { body: new Uint8Array(26 * 1024 * 1024), headers: { 'Content-Type': 'image/webp' } })).status, 413);
  });

  await t.test('画像のない作品は「作業中」。管理画面にだけ出て、花も贈れない。画像を入れると、同じ位置に展示される', async () => {
    const text = { title: '作業中の絵', date: '2030', concept: 'これから', thoughts: '' };
    for (let i = 0; i < 2; i++) assert.equal((await call('PUT', '/api/works/draft', { body: text })).status, 200);
    const [draft, ...rest] = (await call('GET', '/api/admin')).data.works;
    assert.deepEqual([draft.id, draft.image, draft.thumb, draft.original, draft.width, rest.length], ['draft', '', '', '', 0, 5]);
    assert.ok(!(await titles()).includes('作業中の絵'));
    assert.equal((await call('PUT', '/api/rose', { as: `visitor=${crypto.randomUUID()}`, body: { work: 'draft' } })).status, 404);
    assert.equal((await call('PUT', '/api/works/draft', { body: await newWork(text) })).status, 200);
    assert.equal((await titles())[0], '作業中の絵');
    await call('DELETE', '/api/works/draft');
  });

  await t.test('登録に使われないまま 1 日たった画像は、管理画面を開くと消える', async () => {
    await call('GET', '/api/admin');
    await new Promise((r) => setTimeout(r, 200)); // 返事のあとで消す
    const r = await call('PUT', '/api/works/bad', { body: await newWork({ image: 'full-forgotten' }) });
    assert.deepEqual([r.status, r.data.reupload], [400, true]);
  });

  await t.test('ほかのサイトからの書き込みは断る', async () => {
    assert.equal((await call('DELETE', '/api/works/w1', { headers: { Origin: 'https://example.com' } })).status, 403);
    assert.equal((await titles()).length, 5);
  });

  await t.test('消すと、画像も消える', async () => {
    const work = (await call('GET', '/api/admin')).data.works.find((x) => x.id === 'w5');
    assert.equal((await call('DELETE', '/api/works/w5')).status, 200);
    assert.equal((await call('DELETE', '/api/works/w5')).status, 200, '送り直しても失敗にしない');
    for (const key of [work.image, work.thumb, work.original]) assert.equal((await call('GET', `/${key}`)).status, 404);
    assert.equal((await titles()).length, 4);
  });

  await t.test('みっちゃんの紹介を変えられる', async () => {
    assert.equal((await call('PUT', '/api/artist', { body: { title: 'みっちゃん', about: 'こんにちは' } })).status, 200);
    assert.deepEqual((await call('GET', '/api/museum', { as: '' })).data.artist, { title: 'みっちゃん', about: 'こんにちは' });
    assert.equal((await call('PUT', '/api/artist', { body: { title: '', about: '' } })).status, 400);
  });

  await t.test('パスワードを変えると、ほかの端末はログアウトし、変えた端末はそのまま使える', async () => {
    const other = cookieOf(await login(PASSWORD));
    assert.equal((await call('POST', '/api/password', { body: { current: 'ちがう', next: 'new-password' } })).status, 400);
    assert.equal((await call('POST', '/api/password', { body: { current: PASSWORD, next: 'short' } })).status, 400);
    const r = await call('POST', '/api/password', { body: { current: PASSWORD, next: 'new-password' } });
    assert.equal(r.status, 200);
    assert.equal((await call('GET', '/api/admin', { as: other })).status, 401);
    cookie = cookieOf(r);
    assert.equal((await call('GET', '/api/admin')).status, 200);
    assert.equal((await login(PASSWORD)).status, 401);
    assert.equal((await login('new-password')).status, 200);
  });

  await t.test('画面にも noindex が付き、/admin で管理画面が開く', async () => {
    for (const path of ['/', '/admin', '/js/main.js']) {
      const r = await call('GET', path, { as: '' });
      assert.equal(r.status, 200, path);
      assert.match(r.headers.get('X-Robots-Tag') || '', /noindex/, path);
    }
  });
});
