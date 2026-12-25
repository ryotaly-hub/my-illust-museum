// 入力：キーボード、ドラッグ（なぞり）での見回し、スマホの左下のスティック。
// 押したまま画面を離れても歩き続けないよう、離れるきっかけすべてで release() する。

const LOOK = 0.0032;               // 1px あたりの回転（ラジアン）
const MAX_PITCH = Math.PI / 3;
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export function createControls(canvas, { win = window, doc = document, stickEl = null } = {}) {
  const c = { keys: new Set(), stick: { x: 0, y: 0 }, yaw: 0, pitch: 0, release };
  let look = null;    // 見回し中の指 { id, x, y }
  let stickId = null; // スティックを押している指

  function release() {
    c.keys.clear();
    look = null;
    releaseStick();
  }

  win.addEventListener('keydown', (e) => {
    if (!MOVE_KEYS.has(e.code) || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    c.keys.add(e.code);
  });
  win.addEventListener('keyup', (e) => {
    // Mac では Cmd を押している間、ほかのキーの keyup が来ない
    if (e.key === 'Meta') c.keys.clear();
    else c.keys.delete(e.code);
  });
  win.addEventListener('blur', release);
  win.addEventListener('orientationchange', release);
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) release(); });

  canvas.addEventListener('pointerdown', (e) => {
    if (look) return;
    look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== look?.id) return;
    // つかんだ景色を動かす向き（右へなぞると左を向く）
    c.yaw += (e.clientX - look.x) * LOOK;
    c.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, c.pitch + (e.clientY - look.y) * LOOK));
    look.x = e.clientX;
    look.y = e.clientY;
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, (e) => { if (e.pointerId === look?.id) look = null; });
    stickEl?.addEventListener(type, (e) => { if (e.pointerId === stickId) releaseStick(); });
  }

  function releaseStick() {
    stickId = null;
    c.stick.x = 0;
    c.stick.y = 0;
    moveKnob();
  }
  function moveKnob() {
    if (stickEl) stickEl.firstElementChild.style.transform = `translate(${c.stick.x * 32}px, ${-c.stick.y * 32}px)`;
  }
  function tilt(e) {
    const r = stickEl.getBoundingClientRect();
    const x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    const y = (r.top + r.height / 2 - e.clientY) / (r.height / 2);
    const k = 1 / Math.max(1, Math.hypot(x, y));
    c.stick.x = x * k;
    c.stick.y = y * k;
    moveKnob();
  }
  stickEl?.addEventListener('pointerdown', (e) => {
    if (stickId !== null) return;
    stickId = e.pointerId;
    stickEl.setPointerCapture(e.pointerId);
    tilt(e);
  });
  stickEl?.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) tilt(e); });

  return c;
}
