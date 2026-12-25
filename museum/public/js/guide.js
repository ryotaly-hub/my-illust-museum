// 大げさな音声ガイド。作者の言葉を、大まじめな決まり文句ではさんで読み上げる。声は端末の読み上げ機能を使う。

import { formatDate } from './viewing.js';

// 絵の番号で順に使う。数を変えて、同じ組み合わせが続かないようにしている
const OPENINGS = [
  'まずは、三歩下がってご覧ください。近づきすぎると、心を持っていかれます。',
  '静かに、息を整えてください。本館が誇る、一点でございます。',
  'この絵の前で足を止めた、あなたの目は確かです。',
  'お気づきでしょうか。額縁のほうが、少し緊張しております。',
  '一本のサインペンが、ついにここまで来ました。',
];
const CLOSINGS = [
  '名画とは何か。その答えは、いま、あなたの目の前にあります。',
  '消しゴムの効かないサインペンで、これを描く。その勇気に、どうぞ心の中で拍手を。',
  'なお、今夜の夢に出てくることがございます。あらかじめご了承ください。',
  '解説は、ここまでです。あとは、絵がすべてを語ってくれます。',
  'お帰りの際は、口元がゆるんだままになっていないか、ご確認ください。',
  '次の絵へ進むのは、もうしばらく余韻を味わってからでも、遅くはありません。',
];
const SOLEMN = { rate: 0.92, pitch: 0.85 }; // ゆっくり、低めに
const ODD = /eddy|flo\b|grandma|grandpa|reed|rocko|sandy|shelley|おばあさん|おじいさん/i; // Apple の、機械らしい声

// 1 文ずつに分ける。長い文をまとめて渡すと、途中で止まるブラウザがある
const sentences = (text) => (text ?? '').match(/[^。！？!?\n]+[。！？!?]*/g)?.map((t) => t.trim()).filter(Boolean) ?? [];

// i … 絵の番号（0 から）
export function guideScript(work, i) {
  if (work.about) {
    return [`音声ガイド、特別解説。この美術館の主、${work.title}。`, 'ここに並ぶすべての名画は、この人物の手から生まれました。',
      '本人は、自らをこう語っています。', ...sentences(work.about), 'どうぞ、肖像の瞳にもご注目ください。先ほどから、あなたを見ています。'];
  }
  const date = formatDate(work.date);
  const [concept, thoughts] = [sentences(work.concept), sentences(work.thoughts)];
  return [
    `音声ガイド、${i + 1}番。「${work.title}」。${date ? `${date}の作品です。` : '制作の時期は、いまも謎に包まれています。'}`,
    OPENINGS[i % OPENINGS.length],
    ...(concept.length ? ['作者はこの作品の着想を、こう語っています。', ...concept] : []),
    ...(thoughts.length ? ['そして、筆に込めた思いを、こう明かしています。', ...thoughts] : []),
    ...(concept.length || thoughts.length ? [] : ['作者は、この作品について多くを語っていません。その沈黙もまた、作品の一部なのでしょう。']),
    CLOSINGS[i % CLOSINGS.length],
  ];
}

// 端末の中にある日本語の声。文を外のサーバーへ送って読む声は使わない。なければ null
export function pickVoice(voices) {
  const score = (v) => (/拡張|プレミアム|enhanced|premium|siri/i.test(v.name) ? 2 : 0) - (ODD.test(v.name) ? 1 : 0);
  return voices.filter((v) => /^ja([-_]|$)/i.test(v.lang) && v.localService).sort((a, b) => score(b) - score(a))[0] ?? null;
}

// onChange(文): いま読んでいる文。終わったら null
export function createGuide({ synth = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance, onChange }) {
  let queue = null; // 読んでいる間の文。ここで持っておかないと、途中で捨てられて終わりの知らせが来ないブラウザがある
  const voice = () => (synth && Utterance ? pickVoice(synth.getVoices()) : null);
  const end = () => {
    queue = null;
    onChange(null);
  };
  return {
    get ready() { return !!voice(); },
    get playing() { return !!queue; },
    // iPhone では、ボタンを押したその場で呼ばないと声が出ない
    start(lines) {
      const mine = lines.map((line) => Object.assign(new Utterance(line), { voice: voice(), lang: 'ja-JP', ...SOLEMN }));
      queue = mine;
      mine.forEach((u, k) => {
        u.onstart = () => { if (queue === mine) onChange(lines[k]); };
        u.onend = () => { if (queue === mine && k === mine.length - 1) end(); };
        u.onerror = () => { if (queue === mine) { synth.cancel(); end(); } };
      });
      onChange(lines[0]);
      for (const u of mine) synth.speak(u);
    },
    stop() {
      if (!queue) return;
      end();
      synth.cancel();
    },
  };
}
