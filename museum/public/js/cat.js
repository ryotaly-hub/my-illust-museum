// みっちゃんの間の黒猫。ぬいぐるみに毛並みを付け、骨を動かして生きているように見せる。

import * as THREE from 'three';

const LAYERS = 9;      // 毛並みの層の数
const FAR_LAYERS = 3;  // 離れた部屋から見るときの層の数
const LENGTH = 0.0052; // 毛足（m）
const LIGHT = 4;       // 天井のスポットの分（館内）。映り込みの画像には、照らされた所の明るさが入っていない

// いる部屋から猫の部屋までの扉の数で、毛並みの層の数を決める。null なら見えないので描かない
export const layersFor = (steps) => (steps === 0 ? LAYERS : steps <= 2 ? FAR_LAYERS : null);

const wave = (t, speed, shift = 0) => Math.sin(t * speed + shift);

// まばたき。時刻を渡すと、まぶたの閉じ具合（0 開く〜1 閉じる）を返す。ときどき、ゆっくり閉じる（猫のあいさつ）
export function createBlink(random = Math.random) {
  let start = null;
  let length = 0;
  const plan = (t) => {
    start = t + 3 + random() * 5;
    length = random() < 0.25 ? 0.6 : 0.15;
  };
  return (t) => {
    if (start === null) plan(t);
    const p = (t - start) / length;
    if (p >= 1) plan(t);
    return p > 0 && p < 1 ? Math.min(1, 1.5 * Math.sin(p * Math.PI)) : 0;
  };
}

// 目を閉じたときの形：下へふくらむ細い線。瞳も、目（box）と同じ線へつぶす
function closedEye(mesh, { min, max }) {
  const closed = mesh.geometry.attributes.position.clone();
  const middle = (min.y + max.y) / 2;
  for (let i = 0; i < closed.count; i++) {
    const s = (2 * closed.getX(i) - min.x - max.x) / (max.x - min.x);
    closed.setY(i, middle - 0.007 * (1 - s * s) + (closed.getY(i) - middle) * 0.09);
  }
  mesh.geometry.morphAttributes.position = [closed];
  mesh.updateMorphTargets();
}

// 毛は、少しずつふくらませた同じ形を重ね、外の層ほど細い点だけを残して見せる
function pile(source, level) {
  const material = source.clone();
  material.specularIntensity = 0.25; // つやを抑えて、黒く見せる
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRest = position;
        float lift = ${level.toFixed(4)};
        transformed += (normal + vec3(0.0, -0.45, 0.0) * lift) * lift * ${LENGTH};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRest;
        float hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          const float level = ${level.toFixed(4)};
          vec3 grid = vRest * 820.0;
          float strand = hash3(floor(grid) + 200.0);
          float thick = 1.0 - length(fract(grid) - 0.5) * 1.25;
          if (level > 0.0 && (strand < level * 0.92 || thick < level * 0.75)) discard;
          diffuseColor.rgb *= mix(0.35, 1.5, level) * mix(0.8, 1.25, strand);
        }`);
  };
  material.customProgramCacheKey = () => `pile${level}`;
  return material;
}

// 肖像の下に空けて見せる高さ。床までに、手前に座っている分を足す。h … 額を含む高さ
export const belowPortrait = (portrait, h) => portrait.y - h / 2 + 0.3;

// place … 位置と向き（layout.cat）、probe … 部屋の映り込み、light … 映り込みに掛ける明るさ、tint … 照り返しに掛ける色、greets … よそ見をせず、来る人を見続ける
export function createCat(gltf, place, probe, { light = LIGHT, tint = 0xffffff, greets = false } = {}) {
  const root = new THREE.Group();
  root.position.set(place.x, 0, place.z);
  root.rotation.y = place.yaw;
  const body = gltf.scene;
  body.updateMatrixWorld(true);
  const bones = {};
  body.traverse((o) => {
    if (o.isBone) bones[o.name] = { bone: o, rest: o.quaternion.clone(), parent: o.parent.getWorldQuaternion(new THREE.Quaternion()) };
    if (!o.isMesh) return;
    o.frustumCulled = false; // 骨で動くと、もとの大きさからはみ出す
    if (o.name.startsWith('pupil')) o.material = new THREE.MeshPhysicalMaterial({ color: 0x050405, roughness: 0.5, specularIntensity: 0.12 });
    for (const shine of ['specularColor', 'sheenColor']) o.material[shine]?.multiply(new THREE.Color(tint)); // 毛は黒いので、見える色はほとんど照り返しの色
    Object.assign(o.material, { envMap: probe.map, envMapIntensity: probe.scale * light });
  });
  const eyes = ['l', 'r'].map((side) => {
    const [eye, pupil] = ['eye', 'pupil'].map((part) => body.getObjectByName(`${part}_${side}`));
    eye.geometry.computeBoundingBox();
    for (const o of [eye, pupil]) closedEye(o, eye.geometry.boundingBox);
    return { eye, pupil };
  });
  const fur = body.getObjectByName('fur');
  const plain = fur.material;
  fur.material = pile(plain, 0);
  const shells = Array.from({ length: LAYERS }, (_, i) => {
    const shell = new THREE.SkinnedMesh(fur.geometry, pile(plain, (i + 1) / LAYERS));
    shell.bind(fur.skeleton, fur.bindMatrix);
    shell.frustumCulled = false;
    fur.parent.add(shell);
    return shell;
  });
  root.add(body, contactShadow());
  root.visible = false;

  const turn = new THREE.Quaternion();
  const back = new THREE.Quaternion();
  const euler = new THREE.Euler();
  // 立ち姿のときの、猫から見た上下左右の向きで回す
  const pose = (name, x, y, z) => {
    const { bone, rest, parent } = bones[name];
    turn.setFromEuler(euler.set(x, y, z, 'YXZ'));
    bone.quaternion.copy(back.copy(parent).invert()).multiply(turn).multiply(parent).multiply(rest);
  };
  const look = { x: 0, y: 0 };
  const blink = createBlink();
  const twitch = { l: 0, r: 0, next: 1.5, side: 'l' };

  // eye … 見ている人の目の位置。しばらくそちらを見て、しばらくよそ見をする
  function update(t, dt, eye) {
    const dx = eye.x - place.x;
    const dz = eye.z - place.z;
    const side = Math.atan2(dx, dz) - place.yaw;
    const target = greets || t % 14 < 9 ? { yaw: Math.atan2(Math.sin(side), Math.cos(side)), pitch: Math.atan2(eye.y - 0.34, Math.hypot(dx, dz)) } : null;
    const idle = { y: 0.28 * wave(t, 0.31) + 0.12 * wave(t, 0.83, 1), x: 0.05 * wave(t, 0.47, 2) };
    const aim = target && Math.abs(target.yaw) < 1.5
      ? { y: THREE.MathUtils.clamp(target.yaw, -0.75, 0.75), x: THREE.MathUtils.clamp(-target.pitch, -0.8, 0.3) } : idle;
    const ease = 1 - Math.exp(-dt * 2.6);
    look.y += (aim.y - look.y) * ease;
    look.x += (aim.x - look.x) * ease;
    pose('head', look.x + 0.012 * wave(t, 1.7), look.y, 0.07 * wave(t, 0.53) - look.y * 0.12);
    pose('body', Math.min(0, look.x + 0.3) * 0.25, 0.03 * wave(t, 0.41), 0.012 * wave(t, 0.6));
    const breath = 0.009 * wave(t, 1.7);
    bones.body.bone.scale.set(1 + breath, 1 + breath * 0.4, 1 + breath);
    const lid = blink(t);
    for (const { eye, pupil } of eyes) {
      eye.morphTargetInfluences[0] = pupil.morphTargetInfluences[0] = lid;
      pupil.visible = lid < 0.95; // 閉じきったら、線だけにする
    }
    // 耳は、ときどき片方だけぴくっと動く
    if (t > twitch.next) {
      twitch.side = Math.random() < 0.5 ? 'l' : 'r';
      twitch[twitch.side] = 1;
      twitch.next = t + 1.6 + Math.random() * 4;
    }
    for (const [side, s] of [['l', 1], ['r', -1]]) {
      twitch[side] = Math.max(0, twitch[side] - dt * 2.4);
      const k = twitch[side] * Math.sin(twitch[side] * Math.PI * 4);
      pose(`ear_${side}`, 0.16 * k, 0, s * (0.24 * k + 0.02 * wave(t, 0.9, s)));
    }
    // しっぽは床の上をゆっくり払い、先のほうほど遅れて大きく動く
    for (let i = 0; bones[`tail${i}`]; i++) {
      const tip = i / 6;
      pose(`tail${i}`, 0, (0.03 + 0.13 * tip) * wave(t, 1.5, -i * 0.55) + 0.05, tip > 0.6 ? 0.16 * tip * (1 + wave(t, 1.5, -i * 0.6)) : 0);
    }
  }
  update(0, 0, { x: place.x, y: 0.34, z: place.z + 1 });
  return {
    root,
    update,
    focus(steps) {
      const layers = layersFor(steps);
      root.visible = layers !== null;
      shells.forEach((shell, i) => { shell.visible = root.visible && (i + 1) % (LAYERS / layers) === 0; });
    },
  };
}

// 床に落ちる、やわらかい影
function contactShadow() {
  const size = 128;
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const g = canvas.getContext('2d');
  const fade = g.createRadialGradient(size / 2, size / 2, size * 0.12, size / 2, size / 2, size / 2);
  fade.addColorStop(0, 'rgba(24, 14, 8, .8)');
  fade.addColorStop(0.55, 'rgba(24, 14, 8, .38)');
  fade.addColorStop(1, 'rgba(24, 14, 8, 0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, size, size);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.56), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0.03, 0.005, 0);
  return shadow;
}
