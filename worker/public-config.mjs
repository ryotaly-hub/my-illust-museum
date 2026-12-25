// 公開用の設定（worker/wrangler.public.json。git 管理外）を作る。リポジトリは公開なので、アドレスになる名前と番号は .env にだけ置く。
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const here = fileURLToPath(new URL('.', import.meta.url));
export const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));

export function publicConfig() {
  process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
  const { MUSEUM_NAME: name, MUSEUM_D1: d1, MUSEUM_KV: kv, MUSEUM_SECRET: secret } = process.env;
  if (!name || !d1 || !kv || !secret) throw new Error('.env に MUSEUM_NAME・MUSEUM_D1・MUSEUM_KV・MUSEUM_SECRET が要ります');
  const config = JSON.parse(readFileSync(`${here}wrangler.jsonc`, 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  config.name = name;
  config.workers_dev = true;
  config.preview_urls = false;
  config.d1_databases[0].database_id = d1;
  config.kv_namespaces[0].id = kv;
  writeFileSync(`${here}wrangler.public.json`, JSON.stringify(config, null, 2));
  return { secret, args: ['--config', 'wrangler.public.json'] };
}
