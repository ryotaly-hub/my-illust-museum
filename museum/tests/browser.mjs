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

// 館内が大きく、全部を一度に開くと描画の順番待ちで止まるので、6 件ずつ動かす
test('ブラウザでの確認', { concurrency: 6, timeout: 180000 }, async (t) => {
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
    t.test('絵を押すと正面まで歩いて解説が出る。もう一度押すと絵が大きくなり、前後の絵へ移れる', () => withChrome([], async (c) => {
      assert.equal(await c.open(`${normal.url}?view=room1&perf`, { width: 1000, height: 563 }), 'ready');
      assert.equal(await captionTitle(c), null);
      await click(c, 156, 290);
      assert.ok(await until(async () => await captionTitle(c) === 'キリンのティータイム', 12000), '解説が出ない');
      assert.ok(await until(async () => /2023年11月[\s\S]*コンセプト[\s\S]*込めた思い/.test(await c.evaluate('document.getElementById("caption").innerText')), 2000), '解説の中身が見えない');
      assert.equal(await c.evaluate('document.getElementById("prev").disabled'), false);

      await click(c, 390, 280);
      assert.equal(await c.evaluate('document.getElementById("zoom").open'), true);
      const before = await at(c);
      await key(c, 'KeyW', 'w', 600);
      await key(c, 'ArrowLeft', 'ArrowLeft');
      assert.equal(await c.evaluate('document.getElementById("zoom-title").textContent'), 'しあわせサイクリング');
      assert.equal(await c.evaluate('document.getElementById("zoom-prev").disabled'), true);
      await key(c, 'Escape', 'Escape');
      assert.equal(await c.evaluate('document.getElementById("zoom").open'), false);
      assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 3000), '閉じたあと、最後に見た絵の前にいない');
      assert.ok(await until(async () => (await at(c)).yaw !== before.yaw, 2000), '別の壁の絵へ移っていない'); // 位置の表示は 0.5 秒ごと
      assert.deepEqual(c.errors, []);
    })),
    t.test('自動で歩いている途中に自分で動かすと、自動の歩きをやめる', () => withChrome([], async (c) => {
      await c.open(`${normal.url}?view=room1&perf`, { width: 1000, height: 563 });
      await click(c, 156, 290);
      await sleep(900);
      await key(c, 'KeyS', 's', 200);
      await sleep(1200);
      const a = await at(c);
      await sleep(1200);
      assert.deepEqual(await at(c), a);
      assert.ok(a.x > -1, `絵の前まで行ってしまった ${a.x}`);
    })),
    t.test('床を押すとそこまで歩き、なぞっただけでは歩かない', () => withChrome([], async (c) => {
      await c.open(`${normal.url}?view=entrance&perf`, { width: 1000, height: 563 });
      await sleep(700);
      const start = await at(c);
      await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 500, y: 480, button: 'left', buttons: 1, clickCount: 1 });
      await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 540, y: 480, button: 'left', buttons: 1 });
      await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 540, y: 480, button: 'left', clickCount: 1 });
      await sleep(1200);
      assert.equal((await at(c)).z, start.z);
      await click(c, 500, 420);
      assert.ok(await until(async () => (await at(c)).z < start.z - 1, 4000), '床を押しても歩かない');
    })),
    t.test('スマホの縦画面では、長い解説でもスティックと重ならず、画面に収まり、最後まで読める', () => withChrome([], async (c) => {
      await c.open(`${normal.url}?view=art`, { width: 390, height: 844, mobile: true, scale: 2 });
      assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 4000));
      for (const title of ['キリンのティータイム', '朝ごはんの大行進']) {
        await c.evaluate('document.getElementById("next").click()');
        assert.ok(await until(async () => await captionTitle(c) === title, 12000), title);
      }
      const [cap, stick, text] = await c.evaluate(`['#caption', '#stick', '#caption-text'].map((s) => {
        const e = document.querySelector(s); const r = e.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, inner: e.scrollHeight, height: e.clientHeight, y: getComputedStyle(e).overflowY };
      })`);
      assert.ok(cap.left >= 0 && cap.right <= 390 && cap.top >= 0 && cap.bottom < stick.top, JSON.stringify(cap));
      assert.ok(text.inner > text.height && text.height > 60 && text.y === 'auto', JSON.stringify(text));
    })),
    t.test('解説が出たら操作の案内を消し、横向きのスマホでも解説とスティックが重ならない', () => withChrome([], async (c) => {
      await c.open(`${normal.url}?view=art`, { width: 844, height: 390, mobile: true, scale: 2 });
      assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 4000));
      assert.ok(await until(async () => await c.evaluate('getComputedStyle(document.querySelector(".hint")).opacity') === '0', 3000));
      const [cap, stick] = await c.evaluate(`['#caption', '#stick'].map((s) => document.querySelector(s).getBoundingClientRect().toJSON())`);
      assert.ok(cap.left > stick.right && cap.top >= 0 && cap.bottom <= 390, JSON.stringify(cap));
    })),
    t.test('題名しかない絵では、題名だけを出す', () => withChrome([], async (c) => {
      await c.open(`${normal.url}?view=art`, { width: 1000, height: 563 });
      await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await c.open(`${normal.url}?view=art`, { width: 1000, height: 563 });
      await until(async () => await captionTitle(c) === 'しあわせサイクリング', 4000);
      for (const title of ['キリンのティータイム', '朝ごはんの大行進', '題名だけの絵']) { // 動きを減らす設定では、歩かずにすぐ移る
        await c.evaluate('document.getElementById("next").click()');
        assert.ok(await until(async () => await captionTitle(c) === title, 2000), title);
      }
      assert.equal(await c.evaluate('document.getElementById("caption-text").childElementCount'), 0);
      assert.equal(await c.evaluate('getComputedStyle(document.getElementById("caption-date")).display'), 'none');
    })),
    t.test('みっちゃんの間では紹介が出る。絵ではないので、前後の絵と拡大のボタンは出ない', () => withChrome([], async (c) => {
      await c.open(`${normal.url}?view=michan`, { width: 1000, height: 563 });
      await click(c, 555, 255);
      assert.ok(await until(async () => await captionTitle(c) === 'みっちゃん', 9000));
      assert.ok(await until(async () => /自己紹介/.test(await c.evaluate('document.getElementById("caption").innerText')), 2000));
      assert.equal(await c.evaluate('getComputedStyle(document.querySelector(".caption-buttons")).display'), 'none');
      await click(c, 390, 280);
      assert.equal(await c.evaluate('document.getElementById("zoom").open'), false);
      assert.deepEqual(c.errors, []);
    })),
    ...[0, 7, 100].map((n) => t.test(`絵が ${n} 点でも入館できる。エラーは出ない`, () => withChrome([], async (c) => {
      assert.equal(await c.open(`${normal.url}?works=${n}`), 'ready');
      await sleep(1500);
      assert.deepEqual(c.errors, []);
    }))),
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
    t.test('スティックを横に倒すとその場で右を向き、斜めに倒すと右へ曲がりながら進む', () => withChrome([], async (c) => {
      await c.open(`${normal.url}?view=room1&perf`, { width: 390, height: 844, mobile: true });
      assert.ok(await until(async () => Number.isFinite((await at(c)).z), 3000));
      const s = await c.evaluate('document.getElementById("stick").getBoundingClientRect().toJSON()');
      const [x, y] = [s.left + s.width / 2, s.top + s.height / 2];
      const hold = async (dx, dy, ms) => {
        await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x, y }] });
        await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: x + dx, y: y + dy }] });
        await sleep(ms);
        await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await sleep(1100);
        return at(c);
      };
      const a = await at(c);
      const b = await hold(55, 0, 700);
      assert.ok(b.yaw < a.yaw - 0.4, `右を向かない ${a.yaw} → ${b.yaw}`);
      assert.deepEqual([b.x, b.z], [a.x, a.z]);
      const d = await hold(40, -40, 900);
      assert.ok(d.yaw < b.yaw - 0.1 && Math.hypot(d.x - b.x, d.z - b.z) > 0.4, JSON.stringify([b, d]));
    })),
    t.test('パソコンでも、丸をマウスで倒して歩け、放すと止まる。案内や絵と重ならない', () => withChrome([], async (c) => {
      for (const width of [700, 1000]) {
        await c.open(`${normal.url}?view=entrance&perf`, { width, height: 563 });
        const [s, h] = await c.evaluate(`['.stick', '.hint'].map((q) => document.querySelector(q).getBoundingClientRect().toJSON())`);
        assert.ok(s.width > 0 && (h.left >= s.right || h.bottom <= s.top), JSON.stringify([width, s, h]));
      }
      assert.ok(await until(async () => Number.isFinite((await at(c)).z), 3000));
      const start = await at(c);
      const s = await c.evaluate('document.getElementById("stick").getBoundingClientRect().toJSON()');
      const [x, y] = [s.left + s.width / 2, s.top + s.height / 2];
      const mouse = (type, my, buttons, button = 'left') => c.send('Input.dispatchMouseEvent', { type, x, y: my, button, buttons, clickCount: 1 });
      await mouse('mousePressed', y, 1);
      await mouse('mouseMoved', y - 90, 1); // 丸の外まで引っぱっても続く
      assert.ok(await until(async () => (await at(c)).z < start.z - 1, 4000), '歩かない');
      await mouse('mouseReleased', y - 90, 0);
      await sleep(1100);
      const a = await at(c);
      await sleep(1100);
      assert.deepEqual(await at(c), a);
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

// 出ている解説の題名（出ていなければ null）
const captionTitle = (c) => c.evaluate('document.getElementById("caption")?.classList.contains("open") ? document.getElementById("caption-title").textContent : null');

async function click(c, x, y) {
  for (const [type, buttons] of [['mousePressed', 1], ['mouseReleased', 0]]) {
    await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
  }
}

async function key(c, code, name, hold = 0) {
  const windowsVirtualKeyCode = { Escape: 27, ArrowLeft: 37, ArrowRight: 39 }[code];
  await c.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: name, windowsVirtualKeyCode });
  await sleep(hold);
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: name, windowsVirtualKeyCode });
}
