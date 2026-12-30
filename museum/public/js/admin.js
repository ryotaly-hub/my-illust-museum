// 管理画面。ログイン、絵の追加・編集・並べ替え・削除、紹介、Excel の表、控え、パスワード。

import { send, ApiError } from './api.js';
import { loadPicture } from './picture.js';
import { createRetouch } from './retouch.js';
import { exportAll, readBackup, importAll } from './backup.js';
import { exportSheet, readSheet, importSheet, WORKING } from './sheet.js';
import { newId } from './works.js';
import { formatDate } from './viewing.js';

const $ = (id) => document.getElementById(id);
let data = { works: [], artist: null };

function say(id, text = '', ok = false) {
  $(id).textContent = text;
  $(id).classList.toggle('ok', ok);
}

// 終わるまで押せなくして、二重に送らない
async function busy(button, label, fn) {
  const before = button.textContent;
  button.disabled = true;
  if (label) button.textContent = label;
  try {
    return await fn((text) => { button.textContent = text; });
  } finally {
    button.disabled = false;
    if (label) button.textContent = before;
  }
}

// ---------- ログイン ----------

let asking = null;

// ログインできるまで待つ。書きかけの画面は後ろに残る
function askLogin() {
  asking ??= new Promise((resolve) => {
    $('login').showModal();
    $('login-form').onsubmit = (e) => {
      e.preventDefault();
      say('login-message');
      busy(e.submitter ?? $('login-form').querySelector('button'), '確かめています…', async () => {
        try {
          await send('POST', 'login', { password: $('login-password').value });
          asking = null;
          $('login').close();
          resolve();
        } catch (err) {
          say('login-message', err.message);
        }
        $('login-password').value = '';
      });
    };
  });
  return asking;
}
$('login').addEventListener('cancel', (e) => e.preventDefault());

// ログインが切れていたら、聞き直してから続ける
async function api(method, path, body) {
  for (;;) {
    try {
      return await send(method, path, body);
    } catch (err) {
      if (err.status !== 401) throw err;
      await askLogin();
    }
  }
}

$('logout').addEventListener('click', async () => {
  await send('POST', 'logout').catch(() => {});
  location.href = './';
});

// ---------- 一覧 ----------

async function load() {
  data = await api('GET', 'admin');
  renderList();
  $('home').hidden = !$('editor').hidden;
}

function renderList() {
  const working = data.works.filter((w) => !w.image).length;
  $('count').textContent = data.works.length ? `${data.works.length} 点${working ? `（うち作業中 ${working} 点）` : ''}` : '';
  $('list-note').hidden = data.works.length < 2;
  if (!data.works.length) say('list-message', 'まだ絵がありません。「絵を追加する」から始めてください。', true);
  $('works').replaceChildren(...data.works.map((work, i) => {
    const li = document.createElement('li');
    li.dataset.id = work.id;
    const handle = button('≡', () => {}, 'handle');
    handle.tabIndex = -1; // キーボードでは「前へ」「後ろへ」を使う
    handle.setAttribute('aria-label', 'つまんで並べ替える');
    const image = new Image();
    Object.assign(image, { loading: 'lazy', src: work.thumb || WORKING, alt: '' });
    const text = document.createElement('div');
    text.className = 'text';
    const title = document.createElement('b');
    title.textContent = work.title;
    const time = document.createElement('time');
    time.textContent = formatDate(work.date) || '作成日は不明';
    text.append(title, time);
    if (!work.image) text.append(Object.assign(document.createElement('span'), { className: 'working', textContent: '作業中' }));
    if (work.roses) text.append(Object.assign(document.createElement('span'), { className: 'roses', textContent: `バラ ${work.roses}輪` }));
    const buttons = document.createElement('div');
    buttons.className = 'buttons';
    const [up, down, edit] = [button('前へ', () => shift(i, -1)), button('後ろへ', () => shift(i, 1)), button(work.image ? '直す' : '絵を入れる', () => openEditor(work), work.image ? '' : 'strong')];
    up.disabled = i === 0;
    down.disabled = i === data.works.length - 1;
    [up, down, edit].forEach((b) => b.setAttribute('aria-label', `「${work.title}」を${b.textContent}`));
    buttons.append(up, down, edit);
    li.append(handle, image, text, buttons);
    return li;
  }));
}

function button(text, onClick, className = '') {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text, className });
  b.addEventListener('click', onClick);
  return b;
}

let saving = Promise.resolve();
function saveOrder(ids) {
  const byId = new Map(data.works.map((w) => [w.id, w]));
  data.works = ids.map((id) => byId.get(id));
  renderList();
  say('list-message');
  // 続けて動かしたときに、古い順があとから届いて上書きしないよう、1 つずつ送る
  saving = saving.then(() => api('PUT', 'order', { ids })).catch(async (err) => {
    say('list-message', err.message);
    await load().catch(() => {});
  });
}
function shift(i, step) {
  const ids = data.works.map((w) => w.id);
  [ids[i], ids[i + step]] = [ids[i + step], ids[i]];
  saveOrder(ids);
  const row = $('works').children[i + step].querySelectorAll('.buttons button'); // 続けて押せるように
  (row[step < 0 ? 0 : 1].disabled ? row[step < 0 ? 1 : 0] : row[step < 0 ? 0 : 1]).focus();
}

let drag = null;
$('works').addEventListener('pointerdown', (e) => {
  const handle = e.target.closest('.handle');
  if (!handle || drag || e.button > 0) return;
  e.preventDefault();
  drag = { id: e.pointerId, li: handle.parentElement, y: e.clientY };
  drag.li.classList.add('dragging');
  $('works').setPointerCapture(e.pointerId);
  drag.timer = setInterval(() => { // 画面の端では、一覧を送る
    const edge = drag.y < 90 ? -9 : drag.y > innerHeight - 90 ? 9 : 0;
    if (edge) { scrollBy(0, edge); arrange(); }
  }, 16);
});
function arrange() {
  const next = [...$('works').children].find((li) => {
    const box = li.getBoundingClientRect();
    return li !== drag.li && drag.y < box.top + box.height / 2;
  });
  if ((next ?? null) !== drag.li.nextElementSibling) $('works').insertBefore(drag.li, next ?? null);
}
$('works').addEventListener('pointermove', (e) => {
  if (e.pointerId !== drag?.id) return;
  drag.y = e.clientY;
  arrange();
});
for (const type of ['pointerup', 'pointercancel']) {
  $('works').addEventListener(type, (e) => {
    if (e.pointerId !== drag?.id) return;
    clearInterval(drag.timer);
    drag.li.classList.remove('dragging');
    drag = null;
    const ids = [...$('works').children].map((li) => li.dataset.id);
    if (type === 'pointercancel') renderList();
    else if (ids.some((id, i) => id !== data.works[i].id)) saveOrder(ids);
  });
}

// ---------- 絵の追加と編集 ----------

for (const [id, last] of [['month', 12], ['day', 31]]) {
  $(id).append(new Option('－', ''), ...Array.from({ length: last }, (_, i) => new Option(i + 1, String(i + 1).padStart(2, '0'))));
}

let work = null;       // 直している絵 { id, title, original, edit, image }。新しい絵なら id だけ。作業中なら image が空
let made = null;       // 書き出し終えた画像。変えたら作り直す
let sent = {};         // そのうち、サーバーに届いた物の名前。送り直すときに、もう一度送らない
let dirty = false;
const retouch = createRetouch({ onChange: () => { made = null; sent = {}; dirty = true; } });

async function upload(blobs, done) {
  const names = { full: 'image', thumb: 'thumb', original: 'original' };
  for (const [kind, blob] of Object.entries(blobs)) done[names[kind]] ??= (await api('POST', `images?kind=${kind}`, blob)).key;
  return done;
}

function openEditor(target) {
  work = target ?? { id: newId() };
  made = null;
  sent = {};
  retouch.close();
  $('work-form').reset();
  const [year = '', month = '', day = ''] = (work.date ?? '').split('-');
  for (const [id, value] of Object.entries({ title: work.title, concept: work.concept, thoughts: work.thoughts, year, month, day })) $(id).value = value ?? '';
  $('editor-title').textContent = !target ? '絵を追加する' : target.image ? '絵を直す' : '絵を入れる';
  $('save').textContent = target ? '保存する' : '展示する';
  $('fix').hidden = true;
  $('remove').hidden = !target;
  $('now').hidden = !target?.image;
  if (target?.image) $('now').src = target.image;
  $('photo-note').hidden = !!target?.image;
  $('redo').hidden = !target?.original;
  showPick(!target?.image);
  say('photo-message');
  say('work-message');
  $('home').hidden = true;
  $('editor').hidden = false;
  scrollTo(0, 0);
  dirty = false;
}
function showPick(first) {
  $('file-text').textContent = first ? '写真を撮る・選ぶ' : '別の写真にする';
  $('file-label').classList.toggle('strong', first);
}
function closeEditor() {
  retouch.close();
  dirty = false;
  $('editor').hidden = true;
  $('home').hidden = false;
  scrollTo(0, 0);
}
$('add').addEventListener('click', () => openEditor(null));
$('cancel').addEventListener('click', () => { if (!dirty || confirm('書きかけの内容を捨てて、一覧に戻りますか？')) closeEditor(); });
$('work-form').addEventListener('input', () => { dirty = true; });
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

async function usePhoto(getBlob, edit) {
  say('photo-message', '写真を読み込んでいます…', true);
  try {
    const canvas = await loadPicture(await getBlob());
    $('fix').hidden = false; // 先に出しておかないと、大きさが決まらない
    retouch.open(canvas, edit);
    made = null;
    sent = {};
    dirty = true;
    $('now').hidden = $('redo').hidden = true;
    showPick(false);
    say('photo-message');
  } catch (err) {
    say('photo-message', err instanceof ApiError ? err.message : 'この写真は読み込めませんでした。別の写真でお試しください');
  }
}
$('file').addEventListener('change', () => {
  const file = $('file').files[0];
  $('file').value = ''; // 同じ写真を、もう一度選べるように
  if (file) usePhoto(async () => file);
});
$('redo').addEventListener('click', () => usePhoto(async () => {
  for (;;) {
    const res = await fetch(work.original).catch(() => { throw new ApiError('元の写真を読み込めませんでした。もう一度押してください', 0); });
    if (res.status === 401) await askLogin();
    else if (!res.ok) throw new ApiError('元の写真を読み込めませんでした', res.status);
    else return res.blob();
  }
}, work.edit));

function dateValue() {
  const [y, m, d] = ['year', 'month', 'day'].map((id) => $(id).value.trim());
  if (!y && (m || d)) throw new Error('作成日の「年」を入れてください。わからなければ、月と日も「－」にしてください');
  if (d && !m) throw new Error('作成日の「月」を入れてください。わからなければ、日も「－」にしてください');
  return [y, m, d].filter(Boolean).join('-');
}

$('work-form').addEventListener('submit', (e) => {
  e.preventDefault();
  say('work-message');
  busy($('save'), '準備しています…', async (label) => {
    try {
      const body = { title: $('title').value, date: dateValue(), concept: $('concept').value, thoughts: $('thoughts').value };
      if (!retouch.on && !work.title) throw new Error('写真を選んでください');
      if (retouch.on) {
        await new Promise((r) => { setTimeout(r, 50); }); // 重い計算の前に、ボタンの文字を変えて見せる
        made ??= await retouch.finish();
        label('送っています…');
        const { width, height, edit, ...blobs } = made;
        const keys = await upload(blobs, sent);
        Object.assign(body, keys, { width, height, edit });
      }
      await api('PUT', `works/${work.id}`, body);
      const added = !work.image && !!body.image;
      await load();
      closeEditor();
      say('list-message', added ? `「${body.title.trim()}」を展示しました。` : `「${body.title.trim()}」を保存しました。`, true);
    } catch (err) {
      if (err.data?.reupload) sent = {};
      say('work-message', err.message);
    }
  });
});

$('remove').addEventListener('click', () => {
  if (!confirm(`「${work.title}」を消しますか？ 元に戻せません。`)) return;
  busy($('remove'), '消しています…', async () => {
    try {
      await api('DELETE', `works/${work.id}`);
      const { title } = work;
      await load();
      closeEditor();
      say('list-message', `「${title}」を消しました。`, true);
    } catch (err) {
      say('work-message', err.message);
    }
  });
});

// ---------- 紹介・パスワード ----------

function form(id, message, fn) {
  $(id).addEventListener('submit', (e) => {
    e.preventDefault();
    say(message);
    busy(e.submitter, '送っています…', async () => {
      try {
        say(message, await fn(), true);
      } catch (err) {
        say(message, err.message);
      }
    });
  });
}
form('artist-form', 'artist-message', async () => {
  await api('PUT', 'artist', { title: $('artist-title').value, about: $('artist-about').value });
  return '保存しました。';
});
form('password-form', 'password-message', async () => {
  if ($('password-next').value !== $('password-again').value) throw new Error('新しいパスワードの 2 つが違っています');
  await api('POST', 'password', { current: $('password-current').value, next: $('password-next').value });
  $('password-form').reset();
  return 'パスワードを変えました。ほかの端末では、新しいパスワードでログインし直してください。';
});

// ---------- Excel の表 ----------

function download(blob, extension) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `michans-museum-${new Date().toISOString().slice(0, 10)}.${extension}` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

$('sheet-export').addEventListener('click', () => busy($('sheet-export'), '書き出しています…', async (label) => {
  say('sheet-message');
  try {
    await load();
    download(await exportSheet(data.works, (i, n) => label(`書き出しています… ${i}/${n}`)), 'xlsx');
    say('sheet-message', `${data.works.length} 点を書き出しました。`, true);
  } catch (err) {
    say('sheet-message', err.message);
  }
}));

let plan = null;
function showPlan() {
  const state = (x) => (x.error ? 'wrong' : x.isNew ? 'new' : x.changes.length ? 'change' : 'same');
  const count = (s) => plan.items.filter((x) => state(x) === s).length;
  $('sheet-summary').textContent = `新規 ${count('new')} 点、変更 ${count('change')} 点、そのまま ${count('same')} 点${count('wrong') ? `、間違い ${count('wrong')} 点。赤い行を Excel で直して、もう一度読み込んでください。` : '。'}`;
  $('sheet-rows').replaceChildren(...plan.items.map((x) => {
    const tr = document.createElement('tr');
    tr.className = state(x);
    const words = { wrong: x.error, new: '新規', change: `変更：${x.changes.join('、')}`, same: 'そのまま' }[state(x)];
    const order = plan.ids.indexOf(x.id) + 1; // 登録したあとの順番
    tr.append(...[x.line, words, x.error ? x.order ?? '' : order, x.title, x.error ? x.date : formatDate(x.date) || '不明', x.concept, x.thoughts]
      .map((v) => {
        const td = document.createElement('td');
        td.append(Object.assign(document.createElement('div'), { textContent: v }));
        return td;
      }));
    return tr;
  }));
  $('sheet-save').disabled = !!count('wrong') || !(count('new') + count('change'));
  $('sheet-check').hidden = false;
}
$('sheet-import').addEventListener('change', async () => {
  const file = $('sheet-import').files[0];
  $('sheet-import').value = '';
  if (!file) return;
  $('sheet-check').hidden = true;
  say('sheet-message');
  try {
    await load();
    plan = await readSheet(file, data.works);
    if (!plan.items.length) throw new Error('作品が 1 行も書かれていません');
    showPlan();
  } catch (err) {
    say('sheet-message', err.message);
  }
});
$('sheet-cancel').addEventListener('click', () => { $('sheet-check').hidden = true; });
$('sheet-save').addEventListener('click', async () => {
  $('sheet-cancel').disabled = $('sheet-import').disabled = true;
  await busy($('sheet-save'), '登録しています…', async (label) => {
    try {
      await importSheet(plan, api, (i, n) => label(`登録しています… ${i}/${n}`));
      $('sheet-check').hidden = true;
      const added = plan.items.filter((x) => x.isNew).length;
      say('sheet-message', `登録しました。${added ? `新しい ${added} 点は「作業中」です。上の一覧の「絵を入れる」から、絵を入れてください。` : ''}`, true);
    } catch (err) {
      say('sheet-message', `${err.message}\n途中まで登録した分は残っています。${err.status === 409 ? 'Excel をもう一度読み込んでください。' : 'もう一度「この内容で登録する」を押せば、続きから直せます。'}`);
    }
    await load().catch(() => {});
  });
  $('sheet-cancel').disabled = $('sheet-import').disabled = false;
});

// ---------- 控え ----------

$('export').addEventListener('click', () => busy($('export'), '書き出しています…', async (label) => {
  say('backup-message');
  try {
    data = await api('GET', 'admin');
    download(await exportAll(data, (i, n) => label(`書き出しています… ${i}/${n}`)), 'json');
    say('backup-message', `${data.works.length} 点を書き出しました。`, true);
  } catch (err) {
    say('backup-message', err.message);
  }
}));

let backup = null;
$('import').addEventListener('change', async () => {
  const file = $('import').files[0];
  $('import').value = '';
  if (!file) return;
  $('import-choice').hidden = true;
  say('backup-message');
  try {
    backup = readBackup(await file.text());
    $('import-summary').textContent = `${backup.works.length} 点の絵が入っています。${backup.noPicture ? `画像のない ${backup.noPicture} 点は読み込みません。` : ''}`;
    $('import-choice').hidden = false;
  } catch (err) {
    say('backup-message', err.message);
  }
});
$('import-cancel').addEventListener('click', () => { $('import-choice').hidden = true; });
for (const mode of ['merge', 'replace']) {
  const b = $(`import-${mode}`);
  b.addEventListener('click', () => {
    if (mode === 'replace' && !confirm(`今の ${data.works.length} 点をすべて消して、ファイルの ${backup.works.length} 点に入れ替えます。よろしいですか？`)) return;
    const others = [...$('import-choice').querySelectorAll('button')].filter((x) => x !== b);
    others.forEach((x) => { x.disabled = true; });
    busy(b, '読み込んでいます…', async (label) => {
      try {
        data = await api('GET', 'admin');
        const { added, skipped } = await importAll(backup, mode, data, { upload, send: api }, (i, n) => label(`読み込んでいます… ${i}/${n}`));
        $('import-choice').hidden = true;
        say('backup-message', `${added} 点を読み込みました。${skipped ? `すでにある ${skipped} 点はそのままです。` : ''}`, true);
      } catch (err) {
        say('backup-message', `${err.message}\n途中まで読み込んだ分は残っています。もう一度読み込めば、続きから直せます。`);
      }
      others.forEach((x) => { x.disabled = false; });
      await start().catch(() => {});
    });
  });
}

// ---------- 始まり ----------

async function start() {
  await load();
  const artist = data.artist ?? await fetch('sample/artist.json').then((r) => r.json()).catch(() => null);
  $('artist-title').value = artist?.title ?? '';
  $('artist-about').value = artist?.about ?? '';
}
start().catch((err) => {
  $('home').hidden = false;
  say('list-message', err.message);
});
