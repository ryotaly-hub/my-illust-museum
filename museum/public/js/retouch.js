// 写真の紙を切り出して白くする画面（管理画面の「紙の四隅」と「仕上がり」）。計算は paper.js

import { findPaper, outputSize, warp, whiten, WHOLE } from './paper.js';
import { shrink, pixels, draw, encode } from './picture.js';

const $ = (id) => document.getElementById(id);
const FULL = 2400;    // 展示する絵の、長い辺の画素
const THUMB = 512;
const PREVIEW = 1000;

// onChange … 四隅か強さか向きを変えたとき
export function createRetouch({ onChange }) {
  const handles = [...document.querySelectorAll('.corner')];
  let photo = null;   // 元の写真（canvas）
  let small = null;   // 画面で試すための、小さい写真の画素
  let corners = WHOLE;
  let turn = 0;       // 90 度ずつ回した数
  let waiting = 0;

  const strength = () => Number(document.querySelector('[name=strength]:checked').value);
  const turned = () => corners.map((_, i) => corners[(i - turn + 4) % 4]); // 角の順をずらすと、絵が回る

  function place() {
    corners.forEach(([x, y], i) => Object.assign(handles[i].style, { left: `${x * 100}%`, top: `${y * 100}%` }));
    $('outline').setAttribute('points', corners.map((c) => c.join()).join(' '));
  }
  function make(img, max) {
    const size = outputSize(turned(), img.width, img.height, max);
    return whiten(warp(img, turned(), size.width, size.height), strength());
  }
  function refresh() {
    place();
    cancelAnimationFrame(waiting);
    waiting = requestAnimationFrame(() => { if (small) draw(make(small, 800), $('result')); });
  }
  function change() {
    refresh();
    onChange();
  }
  const guess = () => { corners = findPaper(pixels(shrink(photo, 400))); };

  function move(i, x, y) {
    const next = corners.with(i, [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))]);
    if (convex(next)) corners = next; // 角どうしが入れ替わる所へは動かさない
    change();
  }
  handles.forEach((handle, i) => {
    let grab = null;
    handle.addEventListener('pointerdown', (e) => {
      if (grab || e.button > 0) return;
      const box = $('photo').getBoundingClientRect();
      grab = { id: e.pointerId, box, dx: corners[i][0] - (e.clientX - box.left) / box.width, dy: corners[i][1] - (e.clientY - box.top) / box.height };
      handle.setPointerCapture(e.pointerId);
      showLoupe(i);
    });
    handle.addEventListener('pointermove', (e) => {
      if (e.pointerId !== grab?.id) return;
      const box = $('photo').getBoundingClientRect();
      move(i, (e.clientX - box.left) / box.width + grab.dx, (e.clientY - box.top) / box.height + grab.dy);
      showLoupe(i);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      handle.addEventListener(type, (e) => { if (e.pointerId === grab?.id) { grab = null; $('loupe').hidden = true; } });
    }
    handle.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault();
      move(i, corners[i][0] + d[0] * 0.004, corners[i][1] + d[1] * 0.004);
    });
  });

  // 指でかくれる角のまわりを、反対側の上に大きく見せる
  function showLoupe(i) {
    const loupe = $('loupe');
    const g = loupe.getContext('2d');
    const [x, y] = [corners[i][0] * photo.width, corners[i][1] * photo.height];
    const r = Math.max(photo.width, photo.height) * 0.045;
    g.fillStyle = '#222';
    g.fillRect(0, 0, 240, 240);
    g.drawImage(photo, x - r, y - r, r * 2, r * 2, 0, 0, 240, 240);
    g.strokeStyle = '#d03a34';
    g.lineWidth = 3;
    g.beginPath();
    for (const j of [(i + 1) % 4, (i + 3) % 4]) {
      g.moveTo(120, 120);
      g.lineTo(120 + (corners[j][0] * photo.width - x) * (120 / r), 120 + (corners[j][1] * photo.height - y) * (120 / r));
    }
    g.stroke();
    const right = corners[i][0] < 0.5;
    Object.assign(loupe.style, { left: right ? 'auto' : '8px', right: right ? '8px' : 'auto' });
    loupe.hidden = false;
  }

  $('auto').addEventListener('click', () => { guess(); change(); });
  $('whole').addEventListener('click', () => { corners = WHOLE; change(); });
  $('rotate').addEventListener('click', () => { turn = (turn + 1) % 4; change(); });
  for (const input of document.querySelectorAll('[name=strength]')) input.addEventListener('change', change);

  return {
    get on() { return !!photo; },
    get edit() { return { corners, turn, strength: strength() }; },
    // edit … 前に補正したときの値。なければ紙を探す
    open(canvas, edit) {
      photo = canvas;
      const view = shrink(photo, PREVIEW);
      small = pixels(view);
      Object.assign($('photo'), { width: view.width, height: view.height });
      $('photo').getContext('2d').drawImage(view, 0, 0);
      turn = edit?.turn ?? 0;
      document.querySelector(`[name=strength][value="${[0, 1, 2].includes(edit?.strength) ? edit.strength : 1}"]`).checked = true;
      if (Array.isArray(edit?.corners) && edit.corners.length === 4) corners = edit.corners;
      else guess();
      refresh();
    },
    close() { photo = small = null; $('loupe').hidden = true; },
    // 展示する絵、小さい絵、元の写真を書き出す
    async finish() {
      const canvas = draw(make(pixels(photo), FULL));
      return {
        width: canvas.width, height: canvas.height, edit: this.edit,
        full: await encode(canvas, 0.9), thumb: await encode(shrink(canvas, THUMB), 0.85), original: await encode(photo, 0.88),
      };
    },
  };
}

function convex(p) {
  return p.every(([x, y], i) => {
    const [bx, by] = p[(i + 1) % 4];
    const [cx, cy] = p[(i + 2) % 4];
    return (bx - x) * (cy - by) - (by - y) * (cx - bx) > 0.002;
  });
}

// もう直してある絵（控えから読み込んだ物）の、小さい絵を作る
export const makeThumb = (canvas) => encode(shrink(canvas, THUMB), 0.85);
