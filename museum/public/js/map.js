// 館内図。部屋の並びは建物のデータから作るので、部屋が増えても図を直さなくてよい。

import { tour } from './rooms.js';

const LABELS = {
  entrance: '玄関', michan: 'みっちゃん\u200bの間', small: '小展示室', court: '光の中庭',
  room1: '第1展示室', room2: '第2展示室', room3: '第3展示室', room4: '第4展示室',
};
const MARGIN = 0.4; // 図のまわりの余白（m）

// 位置と大きさは、図の全体に対する割合（%）
export function planMap(layout, plan) {
  const boxes = Object.entries(plan.boxes);
  const edge = (side, axis) => Math[side](...boxes.map(([, b]) => b[side][axis])) + (side === 'min' ? -MARGIN : MARGIN);
  const [x0, z0, x1, z1] = [edge('min', 0), edge('min', 2), edge('max', 0), edge('max', 2)];
  const width = x1 - x0;
  const height = z1 - z0;
  const at = ({ x, z }) => ({ left: ((x - x0) / width) * 100, top: ((z - z0) / height) * 100 });
  const rect = (a, b) => ({ ...at({ x: a[0], z: a[1] }), width: ((b[0] - a[0]) / width) * 100, height: ((b[1] - a[1]) / height) * 100 });

  const rooms = boxes.map(([name, box]) => {
    const k = Number(/^annex(\d+)$/.exec(name)?.[1] ?? 0);
    const view = k ? { ...layout.views.annex, x: layout.views.annex.x + layout.annex.step * (k - 1) } : layout.views[name];
    return { name, label: k ? `新館 ${k}` : LABELS[name], open: plan.open.has(name), view, ...rect([box.min[0], box.min[2]], [box.max[0], box.max[2]]) };
  });
  const front = { axis: 'x', at: layout.rooms.entrance.max[2], u0: -1, u1: 1 };
  const t = 0.25; // 壁の線を消す幅の半分
  const doors = [...plan.doors.filter((d) => !plan.closed.includes(d)), front]
    .map((d) => (d.axis === 'x' ? rect([d.u0, d.at - t], [d.u1, d.at + t]) : rect([d.at - t, d.u0], [d.at + t, d.u1])));
  const route = tour(layout, plan).map((p) => `${(p.x - x0).toFixed(2)},${(p.z - z0).toFixed(2)}`).join(' ');
  return { width, height, rooms, doors, route, at };
}

export function createMap(layout, plan, { onOpen, onClose, onGo }) {
  const map = planMap(layout, plan);
  const $ = (id) => document.getElementById(id);
  const dialog = $('map');
  const sheet = $('map-sheet');
  const place = (el, r) => Object.assign(el.style, { left: `${r.left}%`, top: `${r.top}%`, width: `${r.width}%`, height: `${r.height}%` });
  sheet.style.setProperty('--w', map.width);
  sheet.style.setProperty('--h', map.height);

  const buttons = new Map();
  for (const room of map.rooms) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'map-room';
    b.disabled = !room.open;
    b.append(Object.assign(document.createElement('span'), { textContent: room.label }));
    if (!room.open) b.append(Object.assign(document.createElement('small'), { textContent: '制作中' }));
    b.addEventListener('click', () => { dialog.close(); onGo(room); });
    place(b, room);
    buttons.set(room.name, b);
    sheet.append(b);
  }
  for (const door of map.doors) {
    const gap = Object.assign(document.createElement('i'), { className: 'map-door' });
    place(gap, door);
    sheet.append(gap);
  }
  const route = $('map-route');
  route.setAttribute('viewBox', `0 0 ${map.width} ${map.height}`);
  route.firstElementChild.setAttribute('points', map.route);
  const here = $('map-here');
  sheet.append(route, here); // 部屋より上に重ねる

  $('map-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => {
    const r = dialog.getBoundingClientRect();
    const out = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    if (e.target === dialog && out) dialog.close(); // 図の外を押した
  });
  dialog.addEventListener('close', onClose);
  $('map-open').addEventListener('click', () => {
    const { pos, yaw, room } = onOpen();
    const p = map.at(pos);
    Object.assign(here.style, { left: `${p.left}%`, top: `${p.top}%`, rotate: `${-yaw}rad` });
    for (const [name, b] of buttons) b.setAttribute('aria-current', name === room ? 'location' : 'false');
    dialog.showModal();
    here.scrollIntoView({ block: 'center', inline: 'center' });
  });
}
