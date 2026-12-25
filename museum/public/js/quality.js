// 重い機種で画素の細かさを下げる。毎秒 30 コマを 2 秒続けて下回ったら 0.25 ずつ、1 まで。

const SLOW = 1 / 30;
const STEP = 0.25;

export function createQuality(max) {
  let slowFor = 0;
  const q = {
    ratio: max,
    // 1 コマの時間（秒）を渡す。画素の細かさを変えたら true
    tick(dt) {
      if (dt > 0.5) return false; // タブに戻った直後など。重さとは関係ない
      slowFor = dt > SLOW ? slowFor + dt : 0;
      if (slowFor < 2 || q.ratio <= 1) return false;
      slowFor = 0;
      q.ratio = Math.max(1, q.ratio - STEP);
      return true;
    },
  };
  return q;
}
