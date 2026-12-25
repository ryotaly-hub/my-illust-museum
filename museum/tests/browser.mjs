// 実際の Chrome での確認。npm run test:museum:browser で動かす（手元だけ。CI では動かさない）
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { openChrome, serve } from './chrome.mjs';

const normal = await serve();
const broken = await serve('models/');
const noLibrary = await serve('vendor/');
const noPicture = await serve('sample/2');
after(() => { for (const s of [normal, broken, noLibrary, noPicture]) s.close(); });

const message = 'document.getElementById("message").textContent';
const retryShown = 'getComputedStyle(document.getElementById("retry")).display !== "none"';

async function withChrome(args, fn) {
  const chrome = await openChrome(args);
  try {
    await fn(chrome);
  } finally {
    await chrome.close();
  }
}

test('ブラウザでの確認', { concurrency: true }, async (t) => {
  await Promise.all([
    t.test('館内を読み込める。エラーは出ない', () => withChrome([], async (c) => {
      assert.equal(await c.open(normal.url), 'ready');
      assert.deepEqual(c.errors, []);
    })),
    t.test('建物を読めなければ、文面とやり直しのボタンを出す', () => withChrome([], async (c) => {
      assert.equal(await c.open(broken.url), 'error');
      assert.match(await c.evaluate(message), /美術館を読み込めませんでした/);
      assert.equal(await c.evaluate(retryShown), true);
    })),
    t.test('3D が使えなければ、理由を文章で出す', () => withChrome(['--disable-3d-apis'], async (c) => {
      assert.equal(await c.open(normal.url), 'unsupported');
      assert.match(await c.evaluate(message), /お使いのブラウザでは3Dを表示できません/);
    })),
    t.test('表示が途中で失われたら、やり直しのボタンを出す', () => withChrome([], async (c) => {
      assert.equal(await c.open(normal.url), 'ready');
      await c.evaluate('document.getElementById("view").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext()');
      await sleep(300);
      assert.equal(await c.evaluate('document.documentElement.dataset.state'), 'error');
      assert.equal(await c.evaluate(retryShown), true);
    })),
    t.test('読み込みの途中で表示が失われたら、読み込みが終わってもやり直しのボタンを出したままにする', () => withChrome([], async (c) => {
      await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `{
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (...args) {
          const gl = original.apply(this, args);
          if (this.id === 'view') setTimeout(() => gl.getExtension('WEBGL_lose_context').loseContext(), 0);
          return gl;
        };
      }` });
      assert.equal(await c.open(normal.url), 'error');
      await sleep(4000);
      assert.equal(await c.evaluate('document.documentElement.dataset.state'), 'error');
      assert.equal(await c.evaluate(retryShown), true);
    })),
    t.test('プログラムを読めなければ、文面とやり直しのボタンを出す', () => withChrome([], async (c) => {
      assert.equal(await c.open(noLibrary.url), 'error');
      assert.match(await c.evaluate(message), /美術館を読み込めませんでした/);
      assert.equal(await c.evaluate(retryShown), true);
      await c.evaluate('window.before = true; document.getElementById("retry").click()');
      assert.ok(await until(() => c.evaluate('window.before === undefined'), 3000), 'ボタンを押しても読み込み直さない');
    })),
    t.test('古いブラウザなら、理由を文章で出す', () => withChrome([], async (c) => {
      await c.send('Page.addScriptToEvaluateOnNewDocument', { source: 'HTMLScriptElement.supports = () => false;' });
      assert.equal(await c.open(normal.url), 'unsupported');
      assert.match(await c.evaluate(message), /お使いのブラウザでは3Dを表示できません/);
    })),
    t.test('絵が1枚読めなくても、入館できる', () => withChrome([], async (c) => {
      assert.equal(await c.open(noPicture.url), 'ready');
    })),
    t.test('スティックを長押ししても、文字の選択が始まらない', () => withChrome([], async (c) => {
      await c.open(normal.url, { width: 390, height: 844, mobile: true });
      assert.deepEqual(await c.evaluate(`['.stick', '.stick span', '.hint'].map((s) => getComputedStyle(document.querySelector(s)).userSelect)`), ['none', 'none', 'none']);
    })),
    t.test('W キーで第1展示室へ歩き、押したまま画面を離れると止まる', () => withChrome([], async (c) => {
      assert.equal(await c.open(`${normal.url}?perf`), 'ready');
      await c.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w' });
      const inside = await until(async () => (await at(c)).z < -6.5, 12000);
      assert.ok(inside, '第1展示室に着かない');
      await c.evaluate('window.dispatchEvent(new Event("blur"))');
      await sleep(1200);
      const a = await at(c);
      await sleep(1200);
      assert.deepEqual(await at(c), a);
      assert.ok(a.z > -13);
    })),
    t.test('スマホでは、スティックで歩きながら別の指で見回せる。スティックと案内が重ならない', () => withChrome([], async (c) => {
      assert.equal(await c.open(`${normal.url}?perf`, { width: 390, height: 844, mobile: true, scale: 2 }), 'ready');
      const box = (sel) => c.evaluate(`(({left,top,width,height}) => ({left,top,width,height}))(document.querySelector('${sel}').getBoundingClientRect())`);
      const s = await box('#stick');
      const hint = await box('.hint');
      assert.ok(s.width > 0 && hint.top + hint.height <= s.top && hint.left >= 0 && hint.left + hint.width <= 390);
      const x = s.left + s.width / 2;
      const y = s.top + s.height / 2;
      const touch = (type, touchPoints) => c.send('Input.dispatchTouchEvent', { type, touchPoints });
      assert.ok(await until(async () => Number.isFinite((await at(c)).z), 3000), '位置が表示されない'); // 表示は 0.5 秒ごと
      const start = await at(c);
      await touch('touchStart', [{ id: 1, x, y }]);
      await touch('touchMove', [{ id: 1, x, y: y - 55 }]);
      await touch('touchStart', [{ id: 1, x, y: y - 55 }, { id: 2, x: 300, y: 300 }]);
      await touch('touchMove', [{ id: 1, x, y: y - 55 }, { id: 2, x: 260, y: 300 }]);
      assert.ok(await until(async () => {
        const p = await at(c);
        return p.z < start.z - 0.5 && p.yaw !== start.yaw;
      }, 6000), '歩きながら見回せない');
      await touch('touchEnd', []);
      await sleep(1200);
      const a = await at(c);
      await sleep(1200);
      assert.deepEqual(await at(c), a);
    })),
  ]);
});

// ?perf の表示から、今いる場所と向きを読む
async function at(c) {
  const m = /位置 (-?[\d.]+), (-?[\d.]+)（向き (-?[\d.]+)）/.exec(await c.evaluate('document.getElementById("perf").textContent'));
  return m ? { x: Number(m[1]), z: Number(m[2]), yaw: Number(m[3]) } : { x: NaN, z: NaN, yaw: NaN };
}

async function until(ok, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await ok()) return true;
  return false;
}
