// 絵の数で変わる館内の物：閉じた部屋の柵、床の順路の印、案内のパネル。

import * as THREE from 'three';
import { titlePlate } from './artworks.js';
import { marks } from './rooms.js';

export const SIGNS = { gate: '次の作品を制作中', michan: 'みっちゃんの間', empty: '開館準備中' };

export function furnish(layout, plan, route, frame, env, count) {
  const group = new THREE.Group();
  const near = (room) => env[room] ?? env.annex;
  const lit = (source, probe) => Object.assign(source.clone(), { envMap: probe.map, envMapIntensity: probe.scale });

  // 柵は入口の真ん中に立てる。札は両側から読める
  for (const door of plan.closed.filter((d) => d.kind === 'gate')) {
    const gate = new THREE.Group();
    const middle = (door.u0 + door.u1) / 2;
    gate.position.set(door.axis === 'x' ? middle : door.at, 0, door.axis === 'x' ? door.at : middle);
    if (door.axis === 'z') gate.rotation.y = Math.PI / 2;
    const probe = near(door.a);
    for (const name of ['gate_posts', 'gate_rope']) {
      const part = frame.getObjectByName(name);
      gate.add(new THREE.Mesh(part.geometry, lit(part.material, probe)));
    }
    for (const side of [0, Math.PI]) {
      const holder = new THREE.Group();
      holder.rotation.y = side;
      const plate = titlePlate(SIGNS.gate, 1.3, probe);
      plate.position.y = 0.6;
      holder.add(plate);
      gate.add(holder);
    }
    group.add(gate);
  }

  // 床の印：真鍮の細い矢じり。進む向きを指す
  const list = marks(route, 2);
  const arrow = new THREE.ShapeGeometry(new THREE.Shape([[-0.06, -0.12], [0, -0.075], [0.06, -0.12], [0, 0.14]].map(([x, y]) => new THREE.Vector2(x, y))));
  arrow.rotateX(-Math.PI / 2);
  const brass = lit(frame.getObjectByName('gate_posts').material, env.room1);
  brass.color.multiplyScalar(0.55); // 明るい床で見えるように、いぶした色にする
  const inlay = new THREE.InstancedMesh(arrow, brass, list.length);
  list.forEach((m, k) => inlay.setMatrixAt(k, new THREE.Matrix4().makeRotationY(m.yaw).setPosition(m.x, 0.004, m.z)));
  group.add(inlay);

  // 玄関のパネル
  const hall = layout.rooms.entrance;
  const door = layout.doors.find((d) => d.id === 'michan');
  const panel = (text, x, z, yaw) => {
    const holder = new THREE.Group();
    holder.position.set(x, 1.6, z);
    holder.rotation.y = yaw;
    holder.add(titlePlate(text, 1.6, env.entrance));
    holder.scale.set(2, 2, 1);
    group.add(holder);
  };
  panel(SIGNS.michan, hall.min[0] + 0.15, door.u1 + 1, Math.PI / 2);
  if (!count) panel(SIGNS.empty, 2.2, hall.min[2] + 0.15, 0);
  return group;
}
