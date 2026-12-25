// 絵の解説と、絵だけを大きく見せる画面。文は管理画面から入るので、必ず textContent で入れる。

import { captionOf } from './viewing.js';

const $ = (id) => document.getElementById(id);

// onVisit(番号): その絵の前へ行く。onZoom(開いているか): 拡大の開け閉め。onTurn(番号): 拡大したまま別の絵へ移った
export function createCaption(works, { onVisit, onZoom, onTurn }) {
  const box = $('caption');
  const text = $('caption-text');
  const zoom = $('zoom');
  let shown = -1;  // 解説を出している絵
  let zoomed = -1; // 拡大している絵

  const setEnds = (prev, next, i) => {
    prev.disabled = i <= 0;
    next.disabled = i >= works.length - 1;
  };
  // 続きがあるときだけ、下をぼかして知らせる
  const markMore = () => text.classList.toggle('more', text.scrollTop + text.clientHeight < text.scrollHeight - 2);

  function show(i) {
    if (i === shown) return;
    shown = i;
    box.classList.toggle('open', i >= 0);
    box.inert = i < 0;
    if (i < 0) return; // 消えていく間は中身を残す
    const { title, date, sections } = captionOf(works[i]);
    $('caption-title').textContent = title;
    $('caption-date').textContent = date;
    text.replaceChildren(...sections.flatMap(({ label, text: body }) => {
      const h = document.createElement('h3');
      h.textContent = label;
      const p = document.createElement('p');
      p.textContent = body;
      return [h, p];
    }));
    text.scrollTop = 0;
    text.tabIndex = text.scrollHeight > text.clientHeight ? 0 : -1;
    markMore();
    setEnds($('prev'), $('next'), i);
  }

  function fillZoom(i) {
    zoomed = i;
    $('zoom-image').src = works[i].image;
    $('zoom-image').alt = works[i].title;
    $('zoom-title').textContent = works[i].title;
    setEnds($('zoom-prev'), $('zoom-next'), i);
  }
  function open(i) {
    fillZoom(i);
    zoom.showModal();
    onZoom(true);
  }
  function turn(step) {
    const i = zoomed + step;
    if (i < 0 || i >= works.length) return;
    fillZoom(i);
    onTurn(i);
  }

  text.addEventListener('scroll', markMore, { passive: true });
  addEventListener('resize', markMore);
  $('prev').addEventListener('click', () => onVisit(shown - 1));
  $('next').addEventListener('click', () => onVisit(shown + 1));
  $('enlarge').addEventListener('click', () => open(shown));
  $('zoom-prev').addEventListener('click', () => turn(-1));
  $('zoom-next').addEventListener('click', () => turn(1));
  $('zoom-close').addEventListener('click', () => zoom.close());
  $('zoom-image').addEventListener('click', () => zoom.close());
  zoom.addEventListener('close', () => onZoom(false));
  zoom.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') turn(-1);
    else if (e.key === 'ArrowRight') turn(1);
  });

  return { show, open, get shown() { return shown; } };
}
