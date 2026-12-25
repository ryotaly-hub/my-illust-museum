// 管理画面のパスワードを設定し直す（忘れたときも、これで直す）。前のログインはすべて切れる。
// 使い方: npm run museum:password（この Mac の中のデータだけ。公開した方は段階5で対応する）
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './src/auth.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const vars = `${here}.dev.vars`;
const secretIn = () => (existsSync(vars) ? /^SESSION_SECRET="?([^"\n]+)/m.exec(readFileSync(vars, 'utf8'))?.[1] : null);
if (!secretIn()) appendFileSync(vars, `SESSION_SECRET="${randomBytes(32).toString('hex')}"\n`, { mode: 0o600 });

process.stdout.write('新しいパスワード（8 文字以上。画面には出ません）: ');
const hidden = new Writable({ write: (chunk, encoding, done) => done() });
const input = createInterface({ input: process.stdin, output: hidden, terminal: process.stdin.isTTY });
const password = await input.question('');
input.close();
console.log();
if (password.length < 8) {
  console.error('8 文字以上にしてください。何も変えていません。');
  process.exit(1);
}

const wrangler = (...args) => execFileSync(process.execPath, [fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url)), 'd1', 'execute', 'museum', '--local', ...args],
  { cwd: here, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } });
wrangler('--file', 'schema.sql');
wrangler('--command', `INSERT OR REPLACE INTO settings VALUES ('password', '${JSON.stringify(await hashPassword(password, secretIn()))}'); DELETE FROM attempts;`);
console.log('パスワードを設定しました。');
