import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guideScript, pickVoice, createGuide } from '../public/js/guide.js';

const work = { title: 'ねこ', date: '2023-11', concept: '走るねこ。行き先は、ない！\nたぶん', thoughts: '笑ってほしい。' };

test('台本は、番号・題名・作成日で始まり、作者の言葉をそのまま、1 文ずつはさむ', () => {
  const lines = guideScript(work, 2);
  assert.equal(lines[0], '音声ガイド、3番。「ねこ」。2023年11月の作品です。');
  const at = (t) => { const i = lines.indexOf(t); assert.ok(i > 0, `${t}\n${lines.join('\n')}`); return i; };
  assert.deepEqual([at('行き先は、ない！'), at('たぶん')], [at('走るねこ。') + 1, at('走るねこ。') + 2]);
  assert.ok(at('笑ってほしい。') > at('たぶん') + 1, '込めた思いの前に、つなぎの文が入る');
  assert.ok(lines.length > at('笑ってほしい。') + 1, '締めの文がある');
  assert.ok(lines.every((t) => t.trim()));
});

test('作成日や解説がなくても、紹介でも、台本になる。となりの絵とは言い回しが変わる', () => {
  const bare = guideScript({ title: '題名だけ', date: '' }, 0);
  assert.match(bare[0], /題名だけ/);
  assert.match(bare.join(''), /謎に包まれ[\s\S]*多くを語っていません/);
  assert.doesNotMatch(bare.join(''), /undefined|null/);
  const artist = guideScript({ title: 'みっちゃん', about: 'こんにちは。' }, 28);
  assert.ok(artist.includes('こんにちは。'));
  assert.doesNotMatch(artist.join(''), /29番|謎に/);
  for (let i = 0; i < 28; i++) {
    const [a, b] = [guideScript(work, i), guideScript(work, i + 1)];
    assert.notEqual(a[1], b[1]);
    assert.notEqual(a.at(-1), b.at(-1));
  }
});

test('声は、端末の中にある日本語のもの。品質のよい声を先に、おどけた声は後にする', () => {
  const v = (name, lang = 'ja-JP', localService = true) => ({ name, lang, localService });
  assert.equal(pickVoice([]), null);
  assert.equal(pickVoice([v('Samantha', 'en-US'), v('Google 日本語', 'ja-JP', false)]), null, '文を外へ送る声は使わない');
  assert.equal(pickVoice([v('Grandma（日本語（日本））'), v('Rocko'), v('Kyoko')]).name, 'Kyoko');
  assert.equal(pickVoice([v('Kyoko'), v('Kyoko（拡張）')]).name, 'Kyoko（拡張）');
  assert.equal(pickVoice([v('Android', 'ja_JP')]).name, 'Android');
  assert.equal(pickVoice([v('Eddy')]).name, 'Eddy', 'ほかになければ使う');
});

function fake() {
  const synth = Object.assign(new EventTarget(), { queue: [], cancels: 0, getVoices: () => [{ name: 'Kyoko', lang: 'ja-JP', localService: true }], speak(u) { synth.queue.push(u); }, cancel() { synth.cancels++; synth.queue = []; } });
  return synth;
}
class Utterance { constructor(text) { this.text = text; } }

test('押すと読み、終わるか止めると戻る。止めたあとに届いた知らせは無視する', () => {
  const synth = fake();
  const seen = [];
  const guide = createGuide({ synth, Utterance, onChange: (line) => seen.push(line) });
  assert.equal(guide.ready, true);
  guide.start(['一。', '二。']);
  assert.deepEqual([guide.playing, synth.queue.map((u) => u.text), synth.queue[0].lang], [true, ['一。', '二。'], 'ja-JP']);
  const [one, two] = synth.queue;
  one.onstart(); one.onend(); two.onstart(); two.onend();
  assert.deepEqual([guide.playing, seen], [false, ['一。', '一。', '二。', null]], '押した時点から、最初の文を出す');

  guide.start(['三。', '四。']);
  const [three, four] = synth.queue;
  three.onstart();
  guide.stop();
  assert.deepEqual([guide.playing, synth.cancels, seen.at(-1)], [false, 1, null]);
  guide.start(['五。']);
  three.onerror({ error: 'canceled' }); three.onend(); four.onstart(); four.onend();
  assert.deepEqual([guide.playing, seen.at(-1)], [true, '五。']);
  synth.queue[0].onerror({ error: 'synthesis-failed' });
  assert.deepEqual([guide.playing, synth.cancels], [false, 2], '読めなかったら、残りの文もやめる');
  guide.stop();
  assert.equal(synth.cancels, 2, '読んでいないときは、何もしない');
});

test('読み上げ機能のないブラウザでは、使えないとわかる', () => {
  const guide = createGuide({ synth: undefined, Utterance: undefined, onChange() {} });
  assert.equal(guide.ready, false);
  guide.stop();
});
