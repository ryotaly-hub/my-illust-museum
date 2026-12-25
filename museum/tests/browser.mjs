// 実際の Chrome での確認。npm run test:museum:browser で動かす（手元だけ。CI では動かさない）
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { openChrome, serve } from './chrome.mjs';

const normal = await serve('portrait/'); // 目の位置が決まっている、見本の肖像で確かめる
const broken = await serve('models/');
const noLibrary = await serve('vendor/');
const noPicture = await serve('sample/2');
const noOutside = await serve('models/exterior');
const noCat = await serve('models/cat');
const home = `${normal.url}?view=entrance`; // オープニングを出さずに、玄関から始める
after(() => { for (const s of [normal, broken, noLibrary, noPicture, noOutside, noCat]) s.close(); });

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
test('ブラウザでの確認', { concurrency: 6, timeout: 240000 }, async (t) => {
  await Promise.all([
    t.test('館内を読み込める。エラーは出ない', () => withChrome([], async (c) => {
      assert.equal(await c.open(home), 'ready');
      assert.deepEqual(c.errors, []);
    })),
    t.test('建物を読めなければ、文面とやり直しのボタンを出す', () => withChrome([], async (c) => {
      assert.equal(await c.open(broken.url), 'error');
      assert.match(await c.evaluate(message), /美術館を読み込めませんでした/);
      assert.equal(await c.evaluate(retryShown), true);
    })),
    t.test('3D が使えなければ、理由を文章で出す', () => withChrome(['--disable-3d-apis'], async (c) => {
      assert.equal(await c.open(home), 'unsupported');
      assert.match(await c.evaluate(message), /お使いのブラウザでは3Dを表示できません/);
    })),
    t.test('表示が途中で失われたら、やり直しのボタンを出す', () => withChrome([], async (c) => {
      assert.equal(await c.open(home), 'ready');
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
      assert.equal(await c.open(home), 'error');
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
      assert.equal(await c.open(home), 'unsupported');
      assert.match(await c.evaluate(message), /お使いのブラウザでは3Dを表示できません/);
    })),
    t.test('絵が1枚読めなくても、入館できる', () => withChrome([], async (c) => {
      assert.equal(await c.open(`${noPicture.url}?view=entrance`), 'ready');
    })),
    t.test('スティックを長押ししても、文字の選択が始まらない', () => withChrome([], async (c) => {
      await c.open(home, { width: 390, height: 844, mobile: true });
      assert.deepEqual(await c.evaluate(`['.stick', '.stick span', '.hint'].map((s) => getComputedStyle(document.querySelector(s)).userSelect)`), ['none', 'none', 'none']);
    })),
    t.test('絵を押すと正面まで歩いて解説が出る。もう一度押すと絵が大きくなり、前後の絵へ移れる', () => withChrome([], async (c) => {
      assert.equal(await c.open(`${normal.url}?view=room1&perf`, { width: 1000, height: 563 }), 'ready');
      assert.equal(await captionTitle(c), null);
      await click(c, 156, 290);
      assert.ok(await until(async () => await captionTitle(c) === 'キリンのティータイム', 12000), '解説が出ない');
      assert.ok(await until(async () => /2023年11月[\s\S]*コンセプト[\s\S]*込めた思い/.test(await c.evaluate('document.getElementById("caption").innerText')), 2000), '解説の中身が見えない');
      assert.equal(await c.evaluate('document.getElementById("prev").disabled'), false);

      await drawnOut(c);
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
    t.test('花は1人1輪だと知らせてから贈る。別の絵へ移せる。紹介には贈れない', () => withChrome([], async (c) => {
      const give = () => c.evaluate(`(() => { const b = document.getElementById('give'); b.click(); return b.textContent; })()`);
      const seen = () => c.evaluate(`['give', 'caption-roses', 'rose-message'].map((id) => document.getElementById(id).textContent)`);
      await c.open(`${normal.url}?view=art&perf`, { width: 390, height: 780, mobile: true });
      assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 4000));
      await give();
      assert.deepEqual(await seen(), ['ここに贈る', '', '贈れるのは1人1輪。あとで移せます。']);
      await give();
      assert.ok(await until(async () => (await seen())[1] === 'バラ 1輪', 2000), '贈れない');
      assert.deepEqual(await seen(), ['贈りました', 'バラ 1輪', '見本の絵なので、この花は記録に残りません。']);
      const [cap, buttons] = await c.evaluate(`['#caption', '.caption-buttons'].map((s) => document.querySelector(s)).map((e) => ({ right: e.getBoundingClientRect().right, inner: e.scrollWidth, width: e.clientWidth }))`);
      assert.ok(cap.right <= 390 && buttons.inner <= buttons.width, JSON.stringify([cap, buttons]));
      await sleep(1500);
      assert.equal(await captionTitle(c), 'しあわせサイクリング', '花を見下ろしても、解説は出したまま');
      await c.evaluate('document.getElementById("next").click()');
      assert.ok(await until(async () => await captionTitle(c) === 'キリンのティータイム', 12000));
      assert.deepEqual(await seen(), ['花を移す', '', '']);
      await give();
      assert.ok(await until(async () => (await seen())[1] === 'バラ 1輪', 2000), '移せない');
      await c.evaluate('document.getElementById("prev").click()');
      assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 12000));
      assert.deepEqual(await seen(), ['花を移す', '', ''], '前の絵から花が消えていない');
      assert.deepEqual(c.errors, []);
    })),
    t.test('初めて絵の前に立つと、明かりが落ちて絵が描かれる。押すとすぐ描き上がり、もう一度押すと拡大する。二度は描かない', () => withChrome([], async (c) => {
      const drawing = () => c.evaluate('document.documentElement.classList.contains("drawing")');
      await c.open(`${normal.url}?view=art`, { width: 1000, height: 563 });
      assert.ok(await until(drawing, 4000), '描き始めない');
      const start = Date.now();
      assert.ok(await until(async () => !await drawing(), 9000), '描き終わらない');
      assert.ok(Date.now() - start > 3000, `${Date.now() - start}`);
      await c.evaluate('document.getElementById("next").click()');
      assert.ok(await until(drawing, 12000), '次の絵を描き始めない');
      await sleep(1200);
      await click(c, 390, 280);
      assert.deepEqual([await drawing(), await c.evaluate('document.getElementById("zoom").open')], [false, false]);
      await click(c, 390, 280);
      assert.equal(await c.evaluate('document.getElementById("zoom").open'), true);
      await key(c, 'Escape', 'Escape');
      await c.evaluate('document.getElementById("prev").click()');
      assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 12000));
      await sleep(5000);
      assert.equal(await drawing(), false, '見た絵をもう一度描いている');
      assert.deepEqual(c.errors, []);
    })),
    t.test('描いている途中でほかの部屋へ移っても、動きを減らす設定でも、エラーは出ない', () => withChrome([], async (c) => {
      const drawing = () => c.evaluate('document.documentElement.classList.contains("drawing")');
      await c.open(`${normal.url}?view=art`, { width: 1000, height: 563 });
      assert.ok(await until(drawing, 4000));
      await sleep(1000);
      await c.evaluate(`document.getElementById('map-open').click(); [...document.querySelectorAll('#map-sheet button')].find((b) => b.textContent.includes('第3')).click()`);
      assert.ok(await until(async () => !await drawing(), 3000), '離れた部屋で描き続けている');
      await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await c.open(`${normal.url}?view=art`, { width: 1000, height: 563 });
      await sleep(1500);
      assert.equal(await drawing(), false);
      assert.deepEqual(c.errors, []);
    })),
    t.test('音声ガイドを聞ける。字幕が出て、もう一度押すか、次の絵へ行くと止まる。日本語の声がなければボタンは出ない', () => withChrome([], async (c) => {
      const voices = (list) => c.send('Page.addScriptToEvaluateOnNewDocument', { source: `
        window.said = []; window.cancels = 0;
        Object.defineProperty(window, 'speechSynthesis', { value: Object.assign(new EventTarget(), { getVoices: () => ${JSON.stringify(list)}, speak(u) { said.push(u.text); }, cancel() { cancels++; } }) });
        window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };` });
      const look = () => c.evaluate(`['guide', 'guide-line'].map((id) => document.getElementById(id).textContent).concat(document.getElementById('guide').hidden, cancels)`);
      await voices([{ name: 'Kyoko', lang: 'ja-JP', localService: true }]);
      for (const [width, height] of [[1000, 563], [390, 664], [667, 375], [320, 568]]) {
        await c.open(`${normal.url}?view=art`, { width, height, mobile: width < 1000 });
        assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 4000));
        assert.deepEqual(await look(), ['聞く', '', false, 0]);
        await c.evaluate('document.getElementById("guide").click()');
        const [label, line] = await look();
        assert.deepEqual([label, line], ['止める', '「しあわせサイクリング」。2024年5月3日の作品です。']);
        const [cap, sub, stick, map] = await c.evaluate(`['#caption', '#guide-line', '#stick', '#map-open'].map((s) => document.querySelector(s).getBoundingClientRect().toJSON())`);
        const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        assert.ok([cap, stick, map].every((r) => apart(r, sub)) && sub.left >= 0 && sub.right <= width && sub.bottom <= height, `${width}×${height} 字幕が重なる ${JSON.stringify([cap, sub, stick, map])}`);
      }
      assert.ok((await c.evaluate('said')).includes('行き先は決めていません。'));
      await c.evaluate('document.getElementById("guide").click()');
      assert.deepEqual(await look(), ['聞く', '', false, 1]);
      await c.evaluate('document.getElementById("guide").click(); document.getElementById("next").click()');
      assert.ok(await until(async () => await captionTitle(c) === 'キリンのティータイム', 12000));
      assert.deepEqual(await look(), ['聞く', '', false, 2]);
      await voices([{ name: 'Samantha', lang: 'en-US', localService: true }]);
      await c.open(`${normal.url}?view=art`);
      assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 4000));
      assert.equal((await look())[2], true);
      assert.deepEqual(c.errors, []);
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
      const [cap, stick, text] = await c.evaluate(`['#caption', '#stick', '#caption-scroll'].map((s) => {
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
      const boxes = () => c.evaluate(`['#caption', '#stick', '#give'].map((s) => document.querySelector(s).getBoundingClientRect().toJSON())`);
      const [cap, stick] = await boxes();
      assert.ok(cap.left > stick.right && cap.top >= 0 && cap.bottom <= 390, JSON.stringify(cap));
      await c.send('Emulation.setDeviceMetricsOverride', { width: 667, height: 375, deviceScaleFactor: 2, mobile: true });
      await sleep(300);
      const [small, , give] = await boxes();
      assert.ok(give.right < small.right - 10 && small.bottom <= 375, `小さい画面で、ボタンがはみ出す ${JSON.stringify([small, give])}`);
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
      assert.equal(await c.evaluate('document.getElementById("caption-roses").textContent'), '');
      await click(c, 390, 280);
      assert.equal(await c.evaluate('document.getElementById("zoom").open'), false);
      assert.deepEqual(c.errors, []);
    })),
    ...[0, 7, 100].map((n) => t.test(`絵が ${n} 点でも入館できる。エラーは出ない`, () => withChrome([], async (c) => {
      assert.equal(await c.open(`${home}&works=${n}`), 'ready');
      await sleep(1500);
      assert.deepEqual(c.errors, []);
    }))),
    t.test('W キーで第1展示室へ歩き、押したまま画面を離れると止まる', () => withChrome([], async (c) => {
      assert.equal(await c.open(`${home}&perf`), 'ready');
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
      assert.equal(await c.open(`${home}&perf`, { width: 390, height: 844, mobile: true, scale: 2 }), 'ready');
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
    t.test('外観から始まり、読み込みの途中で「入館する」を押しても、扉を通って玄関に着く。同じタブで開き直すと玄関から始まる', () => withChrome([], async (c) => {
      const url = `${normal.url}?perf`;
      assert.equal(await c.open(url), 'outside');
      const seen = () => c.evaluate(`['.outside h1', '#enter', '#stick', '#map-open', '#skip'].map((s) => getComputedStyle(document.querySelector(s)).visibility).join()`);
      assert.ok(await until(async () => await seen() === 'visible,visible,hidden,hidden,hidden', 2000), await seen());
      await c.evaluate('document.getElementById("enter").click()');
      assert.match(await c.evaluate('document.getElementById("enter").textContent'), /準備しています/);
      assert.ok(await until(async () => await state(c) === 'entering', 30000), '歩き出さない');
      const from = Date.now();
      assert.ok(await until(async () => await state(c) === 'ready', 30000), '玄関に着かない');
      const seconds = (Date.now() - from) / 1000;
      assert.ok(seconds > 5 && seconds < 15, `${seconds} 秒`);
      assert.ok(await until(async () => (await at(c)).z === -1, 3000));
      const drawn = () => c.evaluate(`/三角形 ([\\d,]+)/.exec(document.getElementById('perf').textContent)?.[1]`);
      const count = await drawn();
      assert.deepEqual(c.errors, []);

      assert.equal(await c.open(url), 'ready');
      assert.ok(await until(drawn, 3000));
      assert.equal(await drawn(), count, '入館したあとも外観を描いている');
    })),
    t.test('歩いている途中でスキップすると、すぐ玄関に着く。館内図から外へ出ると、また外観から始まる', () => withChrome([], async (c) => {
      assert.equal(await c.open(`${normal.url}?perf`, { width: 390, height: 844, mobile: true }), 'outside');
      await c.evaluate('document.getElementById("enter").click()');
      assert.ok(await until(async () => await state(c) === 'entering', 30000));
      await sleep(1500);
      await c.evaluate('document.getElementById("skip").click()');
      assert.ok(await until(async () => await state(c) === 'ready', 1500), 'スキップできない');
      assert.ok(await until(async () => (await at(c)).z === -1, 3000));
      await c.evaluate('document.getElementById("map-open").click()');
      await c.evaluate('document.getElementById("leave").click()');
      assert.ok(await until(async () => await state(c) === 'outside', 15000), '外観に戻らない');
      assert.deepEqual(c.errors, []);
    })),
    t.test('外観だけ読めなければ、玄関から始める', () => withChrome([], async (c) => {
      assert.equal(await c.open(noOutside.url), 'ready');
    })),
    t.test('動きを減らす設定では、歩く場面を出さずに玄関へ入る', () => withChrome([], async (c) => {
      await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      assert.equal(await c.open(normal.url), 'outside');
      await c.evaluate(`window.states = []; new MutationObserver(() => states.push(document.documentElement.dataset.state)).observe(document.documentElement, { attributeFilter: ['data-state'] }); document.getElementById('enter').click()`);
      assert.ok(await until(async () => await state(c) === 'ready', 30000));
      assert.deepEqual(await c.evaluate('states'), ['ready']);
    })),
    t.test('みっちゃんの間の黒猫が動く。動きを減らす設定では、じっとしている', () => withChrome([], async (c) => {
      const frames = async () => {
        assert.equal(await c.open(`${normal.url}?view=michan`), 'ready');
        await sleep(1500);
        const shot = async () => (await c.send('Page.captureScreenshot', { format: 'png' })).data;
        const first = await shot();
        await sleep(700);
        return first === await shot();
      };
      assert.equal(await frames(), false);
      await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      assert.equal(await frames(), true);
      assert.deepEqual(c.errors, []);
    })),
    t.test('肖像の顔の前でカーソルを10回まわすと、ログインの画面が出る。閉じるとまた歩け、回数は初めから', () => withChrome([], async (c) => {
      await c.open(`${normal.url}?view=michan&perf`, { width: 1280, height: 720 });
      const spin = (turns, x = 525, y = 215) => circles(turns, x, y, (px, py) => c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px, y: py }));
      await spin(11, 710, 330); // まだ正面に立っていない
      await click(c, 710, 330);
      assert.ok(await until(async () => await captionTitle(c) === 'みっちゃん', 9000));
      await sleep(800);
      await spin(9);
      await sleep(1600);
      assert.equal(await loginOpen(c), false);
      await spin(1.5);
      assert.ok(await until(() => loginOpen(c), 4000));
      await c.evaluate(`document.getElementById('login-password').value = 'x'; document.querySelector('#login-form [type=submit]').click()`);
      assert.ok(await until(async () => /見本の美術館/.test(await c.evaluate('document.getElementById("login-message").textContent')), 4000));
      assert.equal(await c.evaluate('document.getElementById("login-password").value'), '');
      await click(c, ...await c.evaluate(`(() => { const r = document.getElementById('login-close').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`));
      assert.equal(await loginOpen(c), false);
      await spin(3);
      await sleep(1600);
      assert.equal(await loginOpen(c), false);
      const place = () => c.evaluate('document.getElementById("perf").textContent.match(/位置.*/)[0]');
      const before = await place();
      await key(c, 'KeyS', 's', 700);
      await sleep(700);
      assert.notEqual(await place(), before);
      assert.deepEqual(c.errors, []);
    })),
    t.test('スマホでは、顔の上で指を回すとログインの画面が出る。その間は見回さない。ほかの所をなぞれば見回せる', () => withChrome([], async (c) => {
      await c.open(`${normal.url}?view=michan&perf`, { width: 390, height: 780, mobile: true });
      await click(c, 215, 350);
      assert.ok(await until(async () => await captionTitle(c) === 'みっちゃん', 9000));
      await sleep(1200);
      const facingNow = async () => { await sleep(700); return c.evaluate('document.getElementById("perf").textContent.match(/向き (.*)）/)[1]'); };
      const touch = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ id: 1, x, y }] });
      const before = await facingNow();
      await touch('touchStart', 255, 385);
      await circles(5, 195, 385, (x, y) => touch('touchMove', x, y));
      assert.equal(await facingNow(), before);
      await circles(5.5, 195, 385, (x, y) => touch('touchMove', x, y));
      await touch('touchEnd');
      assert.ok(await until(() => loginOpen(c), 4000));
      await c.evaluate('document.getElementById("login").close()');
      await touch('touchStart', 200, 720);
      await touch('touchMove', 260, 720);
      await touch('touchEnd');
      assert.notEqual(await facingNow(), before);
      assert.deepEqual(c.errors, []);
    })),
    t.test('黒猫を読めなくても、入館できる', () => withChrome([], async (c) => {
      assert.equal(await c.open(noCat.url), 'outside');
      assert.equal(await c.open(`${noCat.url}?view=michan`), 'ready');
    })),
    t.test('館内図で、今いる部屋がわかり、選んだ部屋へ移れる。自動の歩きは残らない', () => withChrome([], async (c) => {
      await c.open(`${home}&perf`, { width: 1000, height: 563 });
      await click(c, 500, 420); // 床を押して歩き出す
      await sleep(400);
      const box = await c.evaluate('document.getElementById("map-open").getBoundingClientRect().toJSON()');
      await click(c, box.left + 10, box.top + 10);
      assert.equal(await c.evaluate('document.getElementById("map").open'), true);
      assert.equal(await c.evaluate(`document.querySelector('.map-room[aria-current="location"]').textContent`), '玄関');
      const room = await c.evaluate(`[...document.querySelectorAll('.map-room')].find((b) => b.textContent === '第3展示室').getBoundingClientRect().toJSON()`);
      await click(c, room.left + room.width / 2, room.top + room.height / 2);
      assert.ok(await until(async () => (await at(c)).z < -22, 4000), '第3展示室へ移らない');
      const a = await at(c);
      await sleep(1200);
      assert.deepEqual(await at(c), a);
      await key(c, 'KeyW', 'w', 700);
      assert.ok(await until(async () => (await at(c)).x !== a.x, 2000), '移ったあと歩けない');
      assert.deepEqual(c.errors, []);
    })),
    t.test('館内図は、スマホでも画面に収まる。閉じた部屋は押せず、増築が多くても横に動かして見られる', () => withChrome([], async (c) => {
      for (const [n, width, height] of [[7, 390, 844], [100, 390, 844], [100, 844, 390]]) {
        await c.open(`${home}&works=${n}`, { width, height, mobile: true });
        await c.evaluate('document.getElementById("map-open").click()');
        const r = await c.evaluate(`(() => {
          const rect = (s) => document.querySelector(s).getBoundingClientRect().toJSON();
          const s = document.querySelector('.map-scroll');
          const rooms = [...document.querySelectorAll('.map-room')];
          return { map: rect('#map'), close: rect('#map-close'), scroll: [s.scrollWidth, s.clientWidth], closed: rooms.filter((b) => b.disabled).map((b) => b.textContent), cut: rooms.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent) };
        })()`);
        assert.ok(r.map.left >= 0 && r.map.right <= width && r.map.top >= 0 && r.map.bottom <= height && r.close.bottom <= height, JSON.stringify(r));
        assert.deepEqual(r.cut, []);
        assert.deepEqual(r.closed, n === 7 ? ['第3展示室制作中', '第4展示室制作中', '小展示室制作中'] : []);
        if (n === 100) assert.ok(r.scroll[0] > r.scroll[1]);
      }
    })),
    t.test('タップでもダブルクリックでも、拡大した絵がすぐ閉じない。少したってから絵を押すと閉じる', () => withChrome([], async (c) => {
      const zoomed = () => c.evaluate('document.getElementById("zoom").open');
      await c.open(`${normal.url}?view=art`, { width: 1000, height: 563 });
      assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 4000));
      await drawnOut(c);
      for (const clickCount of [1, 2]) {
        for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: 390, y: 280, button: 'left', clickCount });
      }
      await sleep(600);
      assert.equal(await zoomed(), true, 'ダブルクリック');
      await click(c, 390, 280);
      assert.equal(await zoomed(), false);

      await c.open(`${normal.url}?view=art`, { width: 390, height: 664, mobile: true, scale: 2 });
      assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 4000));
      await drawnOut(c);
      await c.send('Input.synthesizeTapGesture', { x: 195, y: 395, duration: 60, gestureSourceType: 'touch' });
      await sleep(600);
      assert.equal(await zoomed(), true, 'タップ');
    })),
    t.test('小さい画面で題名が長くても、解説を最後まで読めて、ボタンも押せる', () => withChrome([], async (c) => {
      for (const [width, height] of [[390, 664], [375, 553], [320, 568], [667, 331]]) {
        await c.open(`${normal.url}?view=art`, { width, height, mobile: true, scale: 2 });
        assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 4000));
        const r = await c.evaluate(`(() => {
          document.getElementById('caption-title').textContent = 'とても長い題名の絵。'.repeat(5);
          const rect = (e) => e.getBoundingClientRect().toJSON();
          const last = document.querySelector('.caption-text p:last-child');
          let box = last;
          while (getComputedStyle(box).overflowY !== 'auto') box = box.parentElement;
          box.scrollTop = box.scrollHeight;
          return { caption: rect(document.getElementById('caption')), box: rect(box), last: rect(last), next: rect(document.getElementById('next')) };
        })()`);
        const at = `${width}×${height} ${JSON.stringify(r)}`;
        assert.ok(r.box.height >= 90, at);
        assert.ok(r.last.bottom <= r.box.bottom + 1, at);
        assert.ok(r.next.bottom <= r.caption.bottom && r.next.top >= r.box.bottom && r.caption.top >= 0 && r.caption.bottom <= height, at);
      }
    })),
    t.test('館内図の部屋をダブルクリックしても、移った先で歩き出さない。図の余白を押しても閉じない', () => withChrome([], async (c) => {
      for (const reduce of ['no-preference', 'reduce']) {
        await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduce }] });
        await c.open(`${normal.url}?view=room1&perf`, { width: 1000, height: 563 });
        await c.evaluate('document.getElementById("map-open").click()');
        const [box, room] = await c.evaluate(`[document.getElementById('map'), [...document.querySelectorAll('.map-room')].find((b) => b.textContent === '玄関')].map((e) => e.getBoundingClientRect().toJSON())`);
        await click(c, box.left + 12, box.top + 12);
        assert.equal(await c.evaluate('document.getElementById("map").open'), true, '余白で閉じた');
        for (const clickCount of [1, 2]) {
          for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: room.left + 40, y: room.top + 40, button: 'left', clickCount });
          await sleep(150);
        }
        await sleep(2500);
        const p = await at(c);
        assert.deepEqual([p.x, p.z, p.yaw], [0, -1, 0], reduce);
      }
      await c.evaluate('document.getElementById("map-open").click()');
      await click(c, 5, 300);
      assert.equal(await c.evaluate('document.getElementById("map").open'), false, '図の外を押しても閉じない');
    })),
    t.test('歩いている途中で表示が失われても、やり直しのボタンを出したままにする', () => withChrome([], async (c) => {
      await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('click', (e) => { if (e.target.id === 'enter') window.pressed = true; }, true);
        new MutationObserver(() => { if (window.pressed && document.documentElement.dataset.state === 'entering') document.getElementById('view').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); }).observe(document, { subtree: true, attributeFilter: ['data-state'] });` });
      assert.equal(await c.open(normal.url), 'outside');
      await c.evaluate('document.getElementById("enter").click()');
      assert.ok(await until(async () => await state(c) === 'error', 30000));
      await c.evaluate('document.getElementById("skip").click()');
      await sleep(1500);
      assert.equal(await state(c), 'error');
      assert.equal(await c.evaluate(retryShown), true);
    })),
    t.test('準備の途中で表示が失われたら、歩く場面に進まない', () => withChrome([], async (c) => {
      await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `
        window.states = [];
        new MutationObserver(() => window.states.push(document.documentElement.dataset.state)).observe(document, { subtree: true, attributeFilter: ['data-state'] });
        const link = WebGL2RenderingContext.prototype.linkProgram;
        WebGL2RenderingContext.prototype.linkProgram = function (p) {
          link.call(this, p);
          if (!window.lost && document.getElementById('enter')?.textContent.includes('100%')) { window.lost = true; setTimeout(() => this.getExtension('WEBGL_lose_context').loseContext(), 0); }
        };` });
      assert.equal(await c.open(normal.url), 'outside');
      await c.evaluate('document.getElementById("enter").click()');
      assert.ok(await until(async () => await state(c) === 'error', 30000));
      await sleep(3000);
      assert.equal(await state(c), 'error');
      assert.equal((await c.evaluate('states')).at(-1), 'error');
    })),
    t.test('絵の前で画面を回しても、絵が画面の中に収まる', () => withChrome([], async (c) => {
      await c.open(`${normal.url}?view=art&perf`, { width: 844, height: 390, mobile: true });
      assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 4000));
      await c.evaluate('document.getElementById("next").click()');
      assert.ok(await until(async () => await captionTitle(c) === 'キリンのティータイム', 12000));
      await sleep(9000); // 着くまで
      await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await sleep(1500);
      const turned = await at(c);
      await c.open(`${normal.url}?view=art&perf`, { width: 390, height: 844, mobile: true });
      assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 4000));
      await c.evaluate('document.getElementById("next").click()');
      await sleep(9000);
      const direct = await at(c); // はじめから縦で見に行ったときと、同じ所に立つ
      assert.ok(Math.hypot(turned.x - direct.x, turned.z - direct.z) < 0.15, JSON.stringify([turned, direct]));
    })),
    t.test('「次の絵」を続けて押すと、その回数だけ先の絵へ行く。キーボードの位置も失わない', () => withChrome([], async (c) => {
      await c.open(`${normal.url}?view=art`, { width: 390, height: 844, mobile: true });
      assert.ok(await until(async () => await captionTitle(c) === 'しあわせサイクリング', 4000));
      await c.evaluate('document.fonts.ready.then(() => true)'); // 書体が届くと、ボタンの位置が変わる
      await sleep(300);
      const b = await c.evaluate('document.getElementById("next").getBoundingClientRect().toJSON()');
      await c.evaluate('document.getElementById("next").focus()');
      for (let i = 0; i < 2; i++) { await click(c, b.left + 20, b.top + 20); await sleep(250); }
      assert.equal(await c.evaluate('document.activeElement.id'), 'next');
      assert.ok(await until(async () => await captionTitle(c) === '朝ごはんの大行進', 1000));
      await sleep(9000);
      assert.equal(await captionTitle(c), '朝ごはんの大行進');
    })),
  ]);
});

// ?perf の表示から、今いる場所と向きを読む
async function at(c) {
  const m = /位置 (-?[\d.]+), (-?[\d.]+)（向き (-?[\d.]+)）/.exec(await c.evaluate('document.getElementById("perf").textContent'));
  return m ? { x: Number(m[1]), z: Number(m[2]), yaw: Number(m[3]) } : { x: NaN, z: NaN, yaw: NaN };
}

const state = (c) => c.evaluate('document.documentElement.dataset.state');

async function until(ok, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await ok()) return true;
  return false;
}

// 出ている解説の題名（出ていなければ null）
const captionTitle = (c) => c.evaluate('document.getElementById("caption")?.classList.contains("open") ? document.getElementById("caption-title").textContent : null');

// 絵が描き上がるまで待つ（描いている間に絵を押すと、拡大せずに描き上がる）
async function drawnOut(c) {
  const drawing = () => c.evaluate('document.documentElement.classList.contains("drawing")');
  assert.ok(await until(drawing, 4000), '描き始めない');
  assert.ok(await until(async () => !await drawing(), 9000), '描き終わらない');
}

const loginOpen = (c) => c.evaluate('document.getElementById("login").open');

// (x, y) のまわりを回る
async function circles(turns, x, y, move) {
  for (let i = 0; i <= turns * 12; i++) await move(x + Math.cos((i * Math.PI) / 6) * 60, y + Math.sin((i * Math.PI) / 6) * 60);
}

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
