// Three.js のうち使うファイルだけを museum/public/vendor/three/ に写す（ビルドなしで配信するため）。
// three のバージョンを上げたら実行する: node scripts/vendor-three.js
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'node_modules', 'three');
const OUT = path.join(__dirname, '..', 'museum', 'public', 'vendor', 'three');
const FILES = {
  'build/three.module.js': 'three.module.js',
  'build/three.core.js': 'three.core.js',
  'examples/jsm/loaders/GLTFLoader.js': 'addons/loaders/GLTFLoader.js',
  'examples/jsm/utils/BufferGeometryUtils.js': 'addons/utils/BufferGeometryUtils.js',
  'examples/jsm/utils/SkeletonUtils.js': 'addons/utils/SkeletonUtils.js',
  LICENSE: 'LICENSE',
};

fs.rmSync(OUT, { recursive: true, force: true });
for (const [from, to] of Object.entries(FILES)) {
  fs.mkdirSync(path.dirname(path.join(OUT, to)), { recursive: true });
  fs.copyFileSync(path.join(SRC, from), path.join(OUT, to));
}
console.log(`Three.js を写しました: ${OUT}`);
