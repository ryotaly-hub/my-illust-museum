// 重い機種で画素の細かさを下げる。2 秒ごとの平均が毎秒 28 コマを下回ったら 0.25 ずつ、1 まで。
// 平均で見るのは、重い機種では速いコマと遅いコマが混ざるため。30 ではなく 28 なのは、30 コマに制限された機種で下げないため。

const SLOW = 28;
const SPAN = 2;
const STEP = 0.25;

export function createQuality(max) {
  let frames = 0;
  let time = 0;
  const q = {
    ratio: max,
    // 1 コマの時間（秒）を渡す。画素の細かさを変えたら true
    tick(dt) {
      if (dt > 0.5) return false; // タブに戻った直後など。重さとは関係ない
      frames += 1;
      time += dt;
      if (time < SPAN) return false;
      const slow = frames / time < SLOW;
      frames = 0;
      time = 0;
      if (!slow || q.ratio <= 1) return false;
      q.ratio = Math.max(1, q.ratio - STEP);
      return true;
    },
  };
  return q;
}
