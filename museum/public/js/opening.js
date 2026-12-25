// オープニングの動き。時間（秒）だけから決まるので、途中で止まっても飛んでも、必ず玄関に着く。

export const DURATION = 9;

const clamp = (v) => Math.max(0, Math.min(1, v));
const smooth = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// 前庭（from）から玄関（to）まで。door … 扉の開き 0〜1、glow … 館内からあふれる光の強さ、
// bright … 館内を 1 としたときの明るさ（日なたから入って、目が慣れていく）
export function opening(time, from, to) {
  const t = clamp(time / DURATION);
  if (t === 1) return { ...pick(to), door: 1, glow: 0, bright: 1, done: true };
  // 歩き出しと止まるときだけゆっくりにして、間は同じ速さで進む
  const ease = 0.18;
  const walked = (t < ease ? t * t / (2 * ease) : t > 1 - ease ? 1 - ease - (1 - t) ** 2 / (2 * ease) : t - ease / 2) / (1 - ease);
  const z = mix(from.z, to.z, walked);
  const turn = smooth(walked / 0.72); // 扉に着く前に、正面へ寄る
  return {
    x: mix(from.x, to.x, turn),
    z,
    yaw: mix(from.yaw, to.yaw, turn),
    pitch: mix(from.pitch ?? 0, to.pitch ?? 0, turn),
    door: smooth((9 - z) / 6.5),
    glow: 0.6 * (z > 0.2 ? smooth((3.4 - z) / 3.2) : smooth((z - to.z) / (0.2 - to.z))),
    bright: 1 + 0.25 * smooth(z / 5),
    done: false,
  };
}

const pick = ({ x, z, yaw, pitch = 0 }) => ({ x, z, yaw, pitch });
