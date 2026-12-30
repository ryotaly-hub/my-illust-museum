// Michan's Museum のサーバー（Cloudflare Workers）。作品情報は D1、画像は KV。
// 無料枠では 1 回の計算時間が 10 ミリ秒なので、画像は開かずに流すだけにする（加工はブラウザ側）。

import { checkWork, placeFor } from '../../museum/public/js/works.js';
import { isLoggedIn, login, changePassword, LOGOUT } from './auth.js';

const KINDS = ['full', 'thumb', 'original'];
const TYPES = ['image/webp', 'image/jpeg', 'image/png', 'image/gif'];
const MAX_IMAGE = 25 * 1024 * 1024;   // KV の 1 件の上限
const UNUSED = 24 * 60 * 60 * 1000;   // 登録に使われなかった画像を残しておく時間

const fail = (status, message, more) => Object.assign(new Error(message), { status, more });
const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers } });

async function body(request) {
  const data = await request.json().catch(() => null);
  if (!data || typeof data !== 'object') throw fail(400, 'リクエストが正しくありません');
  return data;
}

const url = (key) => (key ? `images/${key}` : '');
const publicWork = ({ id, title, date, concept, thoughts, image, thumb, width, height, roses }) => (
  { id, title, date, concept, thoughts, image: url(image), thumb: url(thumb), width, height, roses });
const allWorks = async (env) => (await env.DB.prepare('SELECT *, (SELECT COUNT(*) FROM roses WHERE work = works.id) AS roses FROM works ORDER BY position').all()).results;
const artistOf = async (env) => JSON.parse(await env.DB.prepare("SELECT value FROM settings WHERE key = 'artist'").first('value') ?? 'null');

// ---------- 画像 ----------

async function saveImage(request, env, kind) {
  const type = request.headers.get('Content-Type') ?? '';
  const size = Number(request.headers.get('Content-Length'));
  if (!KINDS.includes(kind) || !TYPES.includes(type) || !size) throw fail(400, '画像を読み取れませんでした');
  if (size > MAX_IMAGE) throw fail(413, '画像が大きすぎます（25MB まで）');
  const key = `${kind}-${crypto.randomUUID()}`;
  await env.DB.prepare('INSERT INTO uploads VALUES (?, ?)').bind(key, Date.now()).run();
  try {
    await env.IMAGES.put(key, request.body, { metadata: { type } });
  } catch (err) {
    console.error(err);
    throw fail(503, '画像を保存できませんでした。1 日に保存できる回数か、置き場所の空きを使い切ったのかもしれません');
  }
  return json({ key });
}

async function showImage(request, env, key) {
  if (key.startsWith('original-') && !(await isLoggedIn(request, env))) throw fail(401, 'ログインしてください');
  const { value, metadata } = await env.IMAGES.getWithMetadata(key, { type: 'stream', cacheTtl: 86400 });
  if (!value) throw fail(404, '画像がありません');
  return new Response(value, { headers: {
    'Content-Type': metadata.type,
    'Cache-Control': key.startsWith('original-') ? 'private, no-store' : 'public, max-age=31536000, immutable', // 替えると名前も変わる
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'X-Robots-Tag': 'noindex',
  } });
}

const removeImages = (env, keys) => Promise.all(keys.filter(Boolean).map((key) => env.IMAGES.delete(key)));

// 登録の途中でやめた画像を消す。1 回に使える通信の数に限りがあるので、少しずつ
async function sweep(env) {
  const { results } = await env.DB.prepare('SELECT key FROM uploads WHERE at < ? LIMIT 10').bind(Date.now() - UNUSED).all();
  if (!results.length) return;
  await removeImages(env, results.map((r) => r.key));
  await env.DB.batch(results.map((r) => env.DB.prepare('DELETE FROM uploads WHERE key = ?').bind(r.key)));
}

// ---------- 作品 ----------

// 登録と編集。id はブラウザが作るので、送り直しても二重に増えない。画像は、替えるときだけ送られてくる。
// 画像のない新しい作品は「作業中」（image が空）。管理画面にだけ出て、美術館には出さない
async function saveWork(env, id, data) {
  const wrong = checkWork(data);
  if (wrong) throw fail(400, wrong);
  const old = await env.DB.prepare('SELECT * FROM works WHERE id = ?').bind(id).first();
  const work = {
    title: data.title.trim(), date: data.date, concept: (data.concept ?? '').trim(), thoughts: (data.thoughts ?? '').trim(),
    ...(old ? { image: old.image, thumb: old.thumb, original: old.original, edit: old.edit, width: old.width, height: old.height }
      : { image: '', thumb: '', original: '', edit: '', width: 0, height: 0 }),
  };
  const fresh = [];
  if (data.image !== undefined) {
    const { width, height } = data;
    if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 20000)) throw fail(400, '画像の大きさがわかりません');
    const edit = data.edit ? JSON.stringify(data.edit) : '';
    if (edit.length > 2000) throw fail(400, '補正の値が正しくありません');
    for (const [name, kind] of [['image', 'full'], ['thumb', 'thumb'], ['original', 'original']]) {
      const key = data[name] || '';
      if (!key && kind === 'original') continue; // 前の形式の控えには、元の写真がない
      if (typeof key !== 'string' || !key.startsWith(`${kind}-`)) throw fail(400, '画像がありません');
      if (key !== old?.[name]) fresh.push(key);
    }
    const found = fresh.length ? (await env.DB.prepare(`SELECT key FROM uploads WHERE key IN (${fresh.map(() => '?')})`).bind(...fresh).all()).results : [];
    if (found.length < fresh.length) throw fail(400, '画像をもう一度送ってください', { reupload: true });
    Object.assign(work, { image: data.image, thumb: data.thumb, original: data.original || '', edit, width, height });
  }

  const columns = Object.keys(work);
  const steps = fresh.map((key) => env.DB.prepare('DELETE FROM uploads WHERE key = ?').bind(key));
  if (old) {
    steps.push(env.DB.prepare(`UPDATE works SET ${columns.map((c) => `${c} = ?`)} WHERE id = ?`).bind(...Object.values(work), id));
  } else {
    const { results } = await env.DB.prepare('SELECT position, date FROM works ORDER BY position').all();
    const position = results[placeFor(work.date, results.map((r) => r.date))]?.position ?? (results.at(-1)?.position ?? 0) + 1;
    steps.push(
      env.DB.prepare('UPDATE works SET position = position + 1 WHERE position >= ?').bind(position),
      env.DB.prepare(`INSERT INTO works (id, position, ${columns}) VALUES (?, ?, ${columns.map(() => '?')})`).bind(id, position, ...Object.values(work)),
    );
  }
  await env.DB.batch(steps);
  if (old) await removeImages(env, ['image', 'thumb', 'original'].filter((k) => old[k] !== work[k]).map((k) => old[k]));
  return json({ ok: true });
}

async function removeWork(env, id) {
  const [{ results: [old] }] = await env.DB.batch([
    env.DB.prepare('DELETE FROM works WHERE id = ? RETURNING image, thumb, original').bind(id),
    env.DB.prepare('DELETE FROM roses WHERE work = ?').bind(id), // 贈った人は、別の絵にまた贈れる
  ]);
  if (old) await removeImages(env, Object.values(old));
  return json({ ok: true });
}

async function saveOrder(env, { ids }) {
  const now = new Set((await env.DB.prepare('SELECT id FROM works').all()).results.map((r) => r.id));
  if (!Array.isArray(ids) || ids.length !== now.size || new Set(ids).size !== now.size || !ids.every((id) => now.has(id))) {
    throw fail(409, '一覧が古くなっています。読み込み直してください');
  }
  await env.DB.prepare('UPDATE works SET position = j.key FROM json_each(?) AS j WHERE works.id = j.value').bind(JSON.stringify(ids)).run();
  return json({ ok: true });
}

async function saveArtist(env, { title, about }) {
  if (typeof title !== 'string' || !title.trim() || title.length > 100) throw fail(400, '名前は 1〜100 文字で入れてください');
  if (typeof about !== 'string' || about.length > 2000) throw fail(400, '自己紹介は 2000 文字までにしてください');
  await env.DB.prepare("INSERT OR REPLACE INTO settings VALUES ('artist', ?)").bind(JSON.stringify({ title: title.trim(), about: about.trim() })).run();
  return json({ ok: true });
}

// ---------- 花 ----------

// 花を 1 人 1 輪にするための番号。館内を開いたときに渡す（贈るときに渡すと、送り直しで 2 輪になりうる）。
// shortcut: Cookie を消せば、また贈れる。URL を知る人だけの美術館なので、いたずらが起きてから考える
const visitorOf = (request) => /(?:^|;\s*)visitor=([0-9a-f-]{36})(?:;|$)/.exec(request.headers.get('Cookie') ?? '')?.[1];

async function museum(request, env) {
  const known = visitorOf(request);
  const visitor = known ?? crypto.randomUUID();
  const [works, artist, rose] = await Promise.all([
    allWorks(env), artistOf(env), known ? env.DB.prepare('SELECT work FROM roses WHERE visitor = ?').bind(known).first('work') : null]);
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return json({ works: works.filter((w) => w.image).map(publicWork), artist, rose }, 200, {
    'Set-Cookie': `visitor=${visitor}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${400 * 86400}${secure}` }); // 400 日はブラウザの上限
}

// 贈る。もう贈っていれば、その 1 輪を移す
async function giveRose(request, env, { work }) {
  const visitor = visitorOf(request);
  if (!visitor) throw fail(400, 'Cookie を使えない設定なので、花を贈れません');
  const given = await env.DB.prepare("INSERT INTO roses SELECT ?, id FROM works WHERE id = ? AND image != '' ON CONFLICT (visitor) DO UPDATE SET work = excluded.work RETURNING work")
    .bind(visitor, String(work)).first();
  if (!given) throw fail(404, 'この絵は見つかりませんでした。開き直してください');
  return json({ ok: true });
}

// ---------- 振り分け ----------

async function route(request, env, ctx) {
  const { pathname, searchParams, host } = new URL(request.url);
  const at = `${request.method} ${pathname}`;
  const image = /^GET \/images\/([\w-]+)$/.exec(at);
  if (image) return showImage(request, env, image[1]);
  if (at === 'GET /api/museum') return museum(request, env);

  const origin = request.headers.get('Origin');
  if (request.method !== 'GET' && origin && new URL(origin).host !== host) throw fail(403, 'このページからは操作できません');
  if (at === 'POST /api/login') return json({ ok: true }, 200, { 'Set-Cookie': await login(request, env, (await body(request)).password) });
  if (at === 'PUT /api/rose') return giveRose(request, env, await body(request));
  if (at === 'POST /api/logout') return json({ ok: true }, 200, { 'Set-Cookie': LOGOUT });

  if (!(await isLoggedIn(request, env))) throw fail(401, 'ログインしてください');
  if (at === 'GET /api/admin') {
    ctx.waitUntil(sweep(env));
    const works = (await allWorks(env)).map((w) => ({ ...publicWork(w), original: url(w.original), edit: w.edit ? JSON.parse(w.edit) : null }));
    return json({ works, artist: await artistOf(env) });
  }
  if (at === 'POST /api/images') return saveImage(request, env, searchParams.get('kind'));
  const work = /^(PUT|DELETE) \/api\/works\/([\w-]{1,64})$/.exec(at);
  if (work) return work[1] === 'PUT' ? saveWork(env, work[2], await body(request)) : removeWork(env, work[2]);
  if (at === 'PUT /api/order') return saveOrder(env, await body(request));
  if (at === 'PUT /api/artist') return saveArtist(env, await body(request));
  if (at === 'POST /api/password') {
    const { current, next } = await body(request);
    return json({ ok: true }, 200, { 'Set-Cookie': await changePassword(request, env, current, next) });
  }
  throw fail(404, '見つかりません');
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await route(request, env, ctx);
    } catch (err) {
      if (!err.status) console.error(err);
      return json({ error: err.status ? err.message : 'サーバーでエラーが起きました', ...err.more }, err.status ?? 500);
    }
  },
};
