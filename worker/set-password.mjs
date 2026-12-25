// 管理画面のパスワードを設定し直す（忘れたときも、これで直す）。前のログインはすべて切れる。
// 使い方: npm run museum:password（この Mac の中のデータ）、npm run museum:password -- --remote（公開している方）
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { hashPassword } from './src/auth.js';
import { here, publicConfig, wrangler } from './public-config.mjs';

const remote = process.argv.includes('--remote') && publicConfig();
const vars = `${here}.dev.vars`;
const secretIn = () => (existsSync(vars) ? /^SESSION_SECRET="?([^"\n]+)/m.exec(readFileSync(vars, 'utf8'))?.[1] : null);
if (!remote && !secretIn()) appendFileSync(vars, `SESSION_SECRET="${randomBytes(32).toString('hex')}"\n`, { mode: 0o600 });

process.stdout.write(`${remote ? '公開している美術館' : 'この Mac の中の美術館'}の、新しいパスワード（8 文字以上。画面には出ません）: `);
const hidden = new Writable({ write: (chunk, encoding, done) => done() });
const input = createInterface({ input: process.stdin, output: hidden, terminal: process.stdin.isTTY });
const password = await input.question('');
input.close();
console.log();
if (password.length < 8) {
  console.error('8 文字以上にしてください。何も変えていません。');
  process.exit(1);
}

const run = (...args) => execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'museum', ...(remote ? ['--remote', '--yes', ...remote.args] : ['--local']), ...args],
  { cwd: here, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } });
run('--file', 'schema.sql');
run('--command', `INSERT OR REPLACE INTO settings VALUES ('password', '${JSON.stringify(await hashPassword(password, remote ? remote.secret : secretIn()))}'); DELETE FROM attempts;`);
console.log('パスワードを設定しました。');
