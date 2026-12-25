// 公開（更新）する: npm run museum:publish
import { execFileSync } from 'node:child_process';
import { here, publicConfig, wrangler } from './public-config.mjs';

const { secret, args } = publicConfig();
const run = (...rest) => execFileSync(process.execPath, [wrangler, ...rest, ...args], { cwd: here, stdio: ['pipe', 'inherit', 'inherit'], env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' }, input: `${secret}\n` });
run('d1', 'execute', 'museum', '--remote', '--yes', '--file', 'schema.sql');
run('deploy');
run('secret', 'put', 'SESSION_SECRET');
