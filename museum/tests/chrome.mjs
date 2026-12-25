// 手元の Chrome を画面なしで動かす小道具（DevTools の通信を直接使う。追加の依存なし）
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// Chrome は、まれに起動の途中で固まる。15 秒待って通信口が開かなければ、終わらせてもう一度だけ起動する
async function launch(args, retry = true) {
  const dir = await mkdtemp(join(tmpdir(), 'museum-chrome-'));
  const child = spawn(CHROME, ['--headless=new', `--user-data-dir=${dir}`, '--no-first-run', '--hide-scrollbars',
    '--remote-debugging-port=0', ...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  process.once('exit', () => child.kill()); // 途中で失敗しても、GPU を使い続ける Chrome を残さない
  const port = await new Promise((resolve, reject) => {
    let log = '';
    child.stderr.on('data', (d) => {
      log += d;
      const m = /ws:\/\/127\.0\.0\.1:(\d+)\//.exec(log);
      if (m) resolve(m[1]);
    });
    child.on('exit', () => reject(new Error('Chrome を起動できません')));
    setTimeout(resolve, 15000).unref();
  });
  if (port) return { dir, child, port };
  child.stderr.destroy();
  child.kill('SIGKILL');
  if (!retry) throw new Error('Chrome が起動の途中で止まりました');
  return launch(args, false);
}

export async function openChrome(args = []) {
  const { dir, child, port } = await launch(args);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));

  let id = 0;
  const waiting = new Map();
  const errors = [];
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) waiting.get(m.id)?.(m);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.description ?? a.value).join(' '));
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    id += 1;
    const timer = setTimeout(() => reject(new Error(`${method}: Chrome から返事がない`)), 20000);
    waiting.set(id, (m) => { clearTimeout(timer); return m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  await send('Runtime.enable');
  await send('Page.enable');

  return {
    send, evaluate, errors,
    // 開いて、読み込みの結果（data-state）が決まるまで待つ
    async open(url, { width = 1000, height = 600, mobile = false, scale = 1 } = {}) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
      if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
      await send('Page.navigate', { url });
      for (let i = 0; i < 150; i++) {
        await sleep(100);
        const state = await evaluate('document.querySelector("#retry") && document.documentElement.dataset.state');
        if (state && state !== 'loading') return state;
      }
      return 'timeout';
    },
    async close() {
      ws.close();
      child.stderr.destroy(); // Chrome が起動した更新プログラムが残っていると、これを握ったままでテストが終わらない
      const gone = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      const stubborn = setTimeout(() => child.kill('SIGKILL'), 3000); // ふつうの終了に応じないことがある
      await gone;
      clearTimeout(stubborn);
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

// serve.mjs を起動して URL を返す
export async function serve(blocked = '') {
  const child = spawn(process.execPath, [new URL('serve.mjs', import.meta.url).pathname, blocked], { stdio: ['ignore', 'pipe', 'inherit'] });
  process.once('exit', () => child.kill());
  const url = await new Promise((resolve) => child.stdout.once('data', (d) => resolve(String(d).trim())));
  return { url, close: () => child.kill() };
}
