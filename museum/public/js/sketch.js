// 額の中の絵を、白い紙から描いていく見せ方。順番は drawing.js が決める。

import * as THREE from 'three';
import { drawingOrder } from './drawing.js';

const SIZE = 384;  // 順番を決めるときの、長い辺の画素
const TIME = 4.4;  // 描き上がるまでの秒数

// mesh … 絵の面。描き終わるか finish() で、元の質感に戻す
export function startSketch(mesh) {
  const plain = mesh.material;
  const { image } = plain.map;
  const [W, H] = [image.naturalWidth ?? image.width, image.naturalHeight ?? image.height];
  const k = Math.min(1, SIZE / Math.max(W, H));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(W * k)), height: Math.max(1, Math.round(H * k)) });
  const { width, height } = canvas;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0, width, height);
  const { order, paper } = drawingOrder(g.getImageData(0, 0, width, height).data, width, height);

  const texture = new THREE.DataTexture(order, width, height, THREE.RedFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  const at = { value: 0 };
  const sheet = { value: new THREE.Color().setRGB(...paper.map((v) => v / 255), THREE.SRGBColorSpace) };
  const material = plain.clone();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { order: { value: texture }, at, sheet });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D order;\nuniform float at;\nuniform vec3 sheet;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float turn = texture2D(order, vec2(vMapUv.x, 1.0 - vMapUv.y)).r;
        diffuseColor.rgb = mix(sheet, diffuseColor.rgb, smoothstep(turn, turn + 0.02, at));`);
  };
  material.customProgramCacheKey = () => 'sketch';
  mesh.material = material;

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    mesh.material = plain;
    material.dispose();
    texture.dispose();
  };
  return {
    finish,
    // 続きがあれば true
    update(dt) {
      at.value += (dt / TIME) * 1.03; // 1.03 … いちばん最後の紙まで、色が変わりきる
      if (at.value >= 1.03) finish();
      return !done;
    },
  };
}
