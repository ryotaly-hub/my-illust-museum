// 絵と解説の一覧。文は管理画面から入るので、必ず textContent で入れる。

import { captionOf } from './viewing.js';
import { exhibits } from './api.js';

const $ = (id) => document.getElementById(id);
const make = (tag, props) => Object.assign(document.createElement(tag), props);

function label(work) {
  const { title, date, sections } = captionOf(work);
  const box = make('div', { className: 'label' });
  box.append(make('h2', { textContent: title }));
  if (date) box.append(make('time', { textContent: date }));
  for (const s of sections) box.append(make('h3', { textContent: s.label }), make('p', { textContent: s.text }));
  return box;
}

exhibits().then(({ works, artist }) => {
  $('artist').append(label(artist));
  $('list').append(...works.map((work, i) => {
    const article = make('article', {});
    article.append(make('img', { loading: i ? 'lazy' : 'eager', width: work.width, height: work.height, src: work.image, alt: work.title }), label(work));
    return article;
  }));
  $('message').textContent = works.length ? '' : '開館準備中です。もうしばらくお待ちください。';
}).catch((err) => {
  console.error(err);
  $('message').textContent = '読み込めませんでした。通信の状態を確かめて、開き直してください。';
});
