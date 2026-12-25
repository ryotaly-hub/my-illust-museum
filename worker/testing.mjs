// テスト用に、手元の Cloudflare を空のデータで動かす。
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './src/auth.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const SECRET = 'secret-for-tests';

const freePort = () => new Promise((resolve) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

export async function startWorker(password) {
  const dir = mkdtempSync(join(tmpdir(), 'museum-worker-'));
  const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', WRANGLER_LOG_PATH: join(dir, 'log') };
  const setup = join(dir, 'setup.sql');
  const value = JSON.stringify(await hashPassword(password, SECRET));
  writeFileSync(setup, `${readFileSync(join(here, 'schema.sql'), 'utf8')}\nINSERT INTO settings VALUES ('password', '${value}');\nINSERT INTO uploads VALUES ('full-forgotten', 0);`);
  execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'museum', '--local', '--persist-to', dir, '--file', setup], { cwd: here, env, stdio: ['ignore', 'ignore', 'inherit'] });

  const port = await freePort();
  const child = spawn(process.execPath, [wrangler, 'dev', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', dir, '--inspector-port', '0', '--var', `SESSION_SECRET:${SECRET}`], { cwd: here, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { log += d; });
  const close = async () => {
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await gone;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };
  process.once('exit', () => child.kill());
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) break;
    if (await fetch(`${url}api/museum`).then((r) => r.ok, () => false)) return { url, close, get log() { return log; } };
    await new Promise((r) => setTimeout(r, 100));
  }
  if (child.exitCode === null) await close();
  throw new Error(`サーバーを起動できません\n${log}`);
}
