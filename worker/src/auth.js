// パスワードとログイン。名前はなく、パスワード 1 つだけ。

const DAYS = 30;
const LIMIT = 5;                    // 続けてこの数だけ間違えたら
const WAIT = 15 * 60 * 1000;        // この間は受け付けない
const ITERATIONS = 6000;            // パスワードの変更では 2 回計算しても、1 回 10 ミリ秒の無料枠に収まる強さ（20000 では 1 回 5〜8 ミリ秒だった）。SESSION_SECRET も混ぜるので、データベースだけ漏れても総当たりできない

const text = new TextEncoder();
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function hmac(secret, message) {
  if (!secret) throw new Error('SESSION_SECRET がありません');
  const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', key, text.encode(message));
}

// 違いのある場所が、かかった時間からわからないように比べる
function same(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % b.length);
  return diff === 0;
}

export async function hashPassword(password, secret, { salt = hex(crypto.getRandomValues(new Uint8Array(16))), iterations = ITERATIONS } = {}) {
  const key = await crypto.subtle.importKey('raw', await hmac(secret, `password:${password}`), 'PBKDF2', false, ['deriveBits']);
  const hash = hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text.encode(salt), iterations }, key, 256));
  return { salt, hash, iterations };
}

const stored = async (env) => JSON.parse(await env.DB.prepare("SELECT value FROM settings WHERE key = 'password'").first('value') ?? 'null');

async function matches(env, saved, password) {
  return typeof password === 'string' && password.length <= 200 && same((await hashPassword(password, env.SESSION_SECRET, saved)).hash, saved.hash);
}

// IPv6 は同じ家の中でも後ろ半分が変わるので、前半分だけで見分ける
function network(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::').map((s) => s.split(':').filter(Boolean));
  const groups = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return groups.slice(0, 4).join(':');
}

const fail = (status, message) => Object.assign(new Error(message), { status });

// 署名にパスワードの salt を混ぜるので、パスワードを変えると、前のログインはすべて無効になる
const sign = async (env, expires, salt) => hex(await hmac(env.SESSION_SECRET, `session:${expires}:${salt}`));

async function cookie(request, env, salt) {
  const expires = Date.now() + DAYS * 86400000;
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''; // 手元では http で動かす
  return `session=${expires}.${await sign(env, expires, salt)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${DAYS * 86400}${secure}`;
}
export const LOGOUT = 'session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0';

export async function isLoggedIn(request, env) {
  const [, expires, signature] = /(?:^|;\s*)session=(\d+)\.([0-9a-f]+)/.exec(request.headers.get('Cookie') ?? '') ?? [];
  if (!signature || Number(expires) < Date.now()) return false;
  const saved = await stored(env);
  return !!saved && same(await sign(env, expires, saved.salt), signature);
}

// 正しければ Cookie を返す
export async function login(request, env, password) {
  const saved = await stored(env);
  if (!saved) throw fail(503, 'まだパスワードが設定されていません');
  const who = network(request.headers.get('CF-Connecting-IP') ?? 'unknown');
  const now = Date.now();
  // 先に数えてから確かめる（同時にたくさん送られても、数え漏らさない）
  const count = await env.DB.prepare(`INSERT INTO attempts VALUES (?1, 1, ?2) ON CONFLICT (who) DO UPDATE SET
    count = CASE WHEN at < ?3 THEN 1 ELSE count + 1 END, at = CASE WHEN at >= ?3 AND count >= ?4 THEN at ELSE ?2 END RETURNING count`)
    .bind(who, now, now - WAIT, LIMIT).first('count');
  if (count > LIMIT) throw fail(429, '続けて間違えたので、しばらく受け付けません。15 分ほどたってから、もう一度お試しください');
  if (!(await matches(env, saved, password))) throw fail(401, 'パスワードが違います');
  await env.DB.prepare('DELETE FROM attempts WHERE who = ?1 OR at < ?2').bind(who, now - WAIT).run();
  return cookie(request, env, saved.salt);
}

export async function changePassword(request, env, current, next) {
  if (!(await matches(env, await stored(env), current))) throw fail(400, '今のパスワードが違います');
  if (typeof next !== 'string' || next.length < 8 || next.length > 200) throw fail(400, '新しいパスワードは 8 文字以上にしてください');
  const saved = await hashPassword(next, env.SESSION_SECRET);
  await env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'password'").bind(JSON.stringify(saved)).run();
  return cookie(request, env, saved.salt);
}
