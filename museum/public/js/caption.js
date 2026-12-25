// 絵の解説と、絵だけを大きく見せる画面。文は管理画面から入るので、必ず textContent で入れる。

import { captionOf } from './viewing.js';
import { createGuide, guideScript } from './guide.js';

const $ = (id) => document.getElementById(id);

// works の最後に、みっちゃんの紹介（about のある物）を入れてよい。前後の絵と拡大のボタンは出ない
// gifts … { counts: 絵ごとの花の数, mine: 自分が花を贈った絵（なければ -1） }。onGive(番号): 花を贈るか移して、gifts を直す。知らせる文を返す
// onVisit(番号): その絵の前へ行く。onZoom(開いているか): 拡大の開け閉め。onTurn(番号): 拡大したまま別の絵へ移った
export function createCaption(works, gifts, { onVisit, onZoom, onTurn, onGive }) {
  const box = $('caption');
  const text = $('caption-text');
  const scroll = $('caption-scroll');
  const zoom = $('zoom');
  let shown = -1;  // 解説を出している絵
  let zoomed = -1; // 拡大している絵
  let openedAt = 0;

  const give = $('give');
  let asked = false;   // 1 人 1 輪だと知らせたか。最初の 1 輪だけ、知らせてからもう一度押してもらう
  let sending = false;

  const count = works.filter((work) => !work.about).length;
  const setEnds = (prev, next, i) => {
    prev.disabled = i <= 0;
    next.disabled = i >= count - 1;
  };
  // 続きがあるときだけ、下をぼかして知らせる
  const markMore = () => scroll.classList.toggle('more', scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight - 2);

  const listen = $('guide');
  const guide = createGuide({
    onChange(line) {
      $('guide-line').textContent = line ?? '';
      listen.textContent = line ? '止める' : '聞く';
      listen.setAttribute('aria-label', line ? '音声ガイドを止める' : '音声ガイドを聞く');
      listen.classList.toggle('on', !!line);
    },
  });
  // 声の一覧は、あとから届くことがある
  const offer = () => { listen.hidden = !guide.ready; };
  globalThis.speechSynthesis?.addEventListener?.('voiceschanged', offer);
  listen.setAttribute('aria-label', '音声ガイドを聞く');
  listen.addEventListener('click', () => {
    if (guide.playing) guide.stop();
    else guide.start(guideScript(works[shown], shown));
  });
  addEventListener('pagehide', () => guide.stop()); // 閉じても読み続ける機種がある
  document.addEventListener('visibilitychange', () => { if (document.hidden) guide.stop(); });

  function showRoses(message) {
    const n = gifts.counts[shown];
    $('caption-roses').textContent = n && shown < count ? `バラ ${n}輪` : '';
    const given = gifts.mine === shown;
    give.textContent = given ? '贈りました' : gifts.mine >= 0 ? '花を移す' : asked ? 'ここに贈る' : '花を贈る';
    give.disabled = given || sending;
    if (message !== undefined) $('rose-message').textContent = message;
    markMore();
  }
  async function present() {
    const i = shown;
    if (gifts.mine < 0 && !asked) {
      asked = true;
      showRoses('贈れるのは1人1輪。あとで移せます。');
      return;
    }
    sending = true;
    showRoses('');
    const message = await onGive(i).catch((err) => (err.status === 0 ? '通信できませんでした。もう一度押してください。' : err.message));
    sending = false;
    showRoses(i === shown ? message : undefined);
  }

  function show(i) {
    if (i === shown) return;
    shown = i;
    guide.stop();
    offer();
    box.classList.toggle('open', i >= 0);
    box.inert = i < 0;
    if (i < 0) return; // 消えていく間は中身を残す
    box.classList.toggle('about', i >= count);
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
    asked = false;
    showRoses('');
    scroll.scrollTop = 0;
    scroll.tabIndex = scroll.scrollHeight > scroll.clientHeight ? 0 : -1;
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
    if (i >= count) return;
    fillZoom(i);
    zoom.showModal();
    openedAt = performance.now();
    onZoom(true);
  }
  function turn(step) {
    const i = zoomed + step;
    if (i < 0 || i >= count) return;
    fillZoom(i);
    onTurn(i);
  }

  scroll.addEventListener('scroll', markMore, { passive: true });
  addEventListener('resize', markMore);
  $('prev').addEventListener('click', () => onVisit(shown - 1));
  $('next').addEventListener('click', () => onVisit(shown + 1));
  give.addEventListener('click', present);
  $('enlarge').addEventListener('click', () => open(shown));
  $('zoom-prev').addEventListener('click', () => turn(-1));
  $('zoom-next').addEventListener('click', () => turn(1));
  $('zoom-close').addEventListener('click', () => zoom.close());
  // 開いたときのタップやダブルクリックの続きが絵に届いても、閉じない
  $('zoom-image').addEventListener('click', () => { if (performance.now() - openedAt > 500) zoom.close(); });
  zoom.addEventListener('close', () => onZoom(false));
  zoom.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') turn(-1);
    else if (e.key === 'ArrowRight') turn(1);
  });

  return { show, open, get shown() { return shown; } };
}
