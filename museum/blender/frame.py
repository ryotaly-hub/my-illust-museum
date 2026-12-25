"""額。1 枚の彫刻の画像（relief/relief.png）から、角と辺の部品を作る。

画像は額の左上の角。帯の幅が画像の半分 = RAIL なので、画像全体は RAIL*2 四方にあたる。
左から CUT までを角の部品、CUT から右端まで（中央飾りの左半分）を鏡写しにしたものを辺の部品にする。
部品の原点は外側の左上の角。右が +x、下が -y、手前が +z（額を壁に掛けたときの向き）。
"""
import math
from pathlib import Path

import bpy
import numpy as np

import dims as D
import images
import materials

SIZE = D.RAIL * 2                 # 画像 1 枚の実寸
CUT = D.CORNER / SIZE             # 0.70
BASE, RELIEF = 0.024, 0.070       # 台の厚み、彫刻の高さ
assert abs((1 - CUT) * SIZE * 2 - D.EDGE) < 1e-6

TEX = 1024


def _height():
    h = images.load(Path(__file__).resolve().parent / 'relief' / 'relief.png', TEX).mean(axis=2)
    # 対角線をはさんで対称にする（右上の半分を使う）
    i, j = np.indices(h.shape)
    return np.where(j >= i, h, h.T)


def _textures(h):
    """細かい彫りの法線・色（くぼみは黒ずんだ古い金）・粗さと金属"""
    detail = h - images.blur(h, 14)
    px = SIZE / TEX
    gy, gx = np.gradient(detail * RELIEF, px)
    n = np.stack([-gx, gy, np.ones_like(gx)], axis=2)   # 画像の下向きが -y なので gy は符号が逆
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    cavity = np.clip(0.62 + (h - images.blur(h, 22)) * 3.2 + (h - images.blur(h, 5)) * 5, 0, 1)
    grain = images.blur(np.random.default_rng(3).random(h.shape), 6)
    grain = (grain - grain.mean()) / grain.std()
    wear = np.clip(cavity + grain * 0.05, 0, 1)[..., None]
    gold, dark = np.array([0.84, 0.50, 0.15]), np.array([0.075, 0.03, 0.01])
    color = dark + (gold - dark) * wear ** 1.3
    rough = np.clip(0.62 - 0.34 * wear[..., 0] + grain * 0.03, 0.18, 0.8)
    metal = np.clip(0.25 + wear[..., 0] * 1.1, 0, 1)
    shade = np.clip(0.12 + wear[..., 0] * 1.0, 0, 1)   # くぼみに光が届かない度合い（ブラウザで aoMap に使う）
    w = materials.WORK
    return (images.save_webp(images.to_srgb(color), w / 'frame_color.webp', 90),
            images.save_webp(np.stack([shade, rough, metal], axis=2), w / 'frame_orm.webp', 88),
            images.save_webp(n * 0.5 + 0.5, w / 'frame_normal.webp', 92))


def _grid(name, xs, ys, height, mat, mirror=False, corner=False):
    """画像の座標 xs × ys（0〜1）の格子を立体にする。外側と内側の縁は壁まで下ろす"""
    verts, faces, uvs = [], [], []
    index = {}

    def z_at(u, v):
        return BASE + RELIEF * height[min(int(v * TEX), TEX - 1), min(int(u * TEX), TEX - 1)]

    def vert(x, u, v, z):
        key = (round(x, 6), round(v, 6), round(z, 6))
        if key not in index:
            index[key] = len(verts)
            verts.append((x * SIZE, -v * SIZE, z))
            # 外側の側面では、壁に近いほど内側の柄を使う（縁の 1 列を引き伸ばすと木目のように見えるため）
            su = 0.16 if z == 0 and corner and u == 0 else u
            sv = 0.16 if z == 0 and v == 0 else v
            uvs.append((su, 1 - sv))
        return index[key]

    def quad(a, b, c, d):
        ids = [vert(*p) for p in (a, b, c, d)]
        if len(set(ids)) >= 3:
            faces.append(ids)

    cols = [(x - CUT, x) for x in xs] if mirror else [(x, x) for x in xs]
    if mirror:   # 右半分は鏡写し
        cols += [(2 * (1 - CUT) - x, u) for x, u in reversed(cols[:-1])]
    inside = lambda u, v: corner and u > 0.5 - 1e-6 and v > 0.5 - 1e-6
    for i in range(len(cols) - 1):
        for j in range(len(ys) - 1):
            (xa, ua), (xb, ub), va, vb = cols[i], cols[i + 1], ys[j], ys[j + 1]
            if inside(min(ua, ub), va):
                continue
            p = [(xa, ua, vb), (xb, ub, vb), (xb, ub, va), (xa, ua, va)]
            quad(*[(x, u, v, z_at(u, v)) for x, u, v in p])
            for (x0, u0, v0), (x1, u1, v1), edge in (
                    ((xb, ub, va), (xa, ua, va), va == 0),                                     # 上の外側
                    ((xa, ua, va), (xa, ua, vb), corner and xa == 0),                          # 左の外側
                    ((xa, ua, vb), (xb, ub, vb), vb == 0.5 and (not corner or ua >= 0.5 - 1e-6)),  # 内側（横）
                    ((xb, ub, vb), (xb, ub, va), corner and ub == 0.5 and va >= 0.5 - 1e-6)):  # 内側（縦）
                if edge:
                    quad((x0, u0, v0, 0), (x1, u1, v1, 0), (x1, u1, v1, z_at(u1, v1)), (x0, u0, v0, z_at(u0, v0)))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    layer = mesh.uv_layers.new(name='UVMap')
    for loop in mesh.loops:
        layer.uv[loop.index].vector = uvs[loop.vertex_index]
    mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
    mesh.materials.append(mat)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    # 書き出しで (x, y, z) → (x, z, -y) になるので、先に起こしておく
    obj.data.transform(__import__('mathutils').Matrix.Rotation(math.pi / 2, 4, 'X'))
    return obj


def _lamp(brass, glow):
    """額の上に付くピクチャーライト。原点は額の上端の中央の壁側"""
    import building
    b = building.Builder('lamp', 'brass')
    b.cylinder((0, -0.06, 0.0), (0, 0, 1), 0.035, 0.012, 20)
    b.cylinder((0, -0.06, 0.012), (0, 0.55, 0.83), 0.007, 0.24, 10)
    b.cylinder((-0.24, 0.072, 0.212), (1, 0, 0), 0.02, 0.48, 18)
    lamp = b.finish(lightmap=False)
    lamp.data.color_attributes.remove(lamp.data.color_attributes['Color'])
    lamp.data.materials.append(brass)
    g = building.Builder('lamp_glow', 'glow')
    g.quad([(-0.22, 0.0515, 0.202), (0.22, 0.0515, 0.202), (0.22, 0.0545, 0.224), (-0.22, 0.0545, 0.224)][::-1], [(0, 0)] * 4)
    tube = g.finish(lightmap=False)
    tube.data.color_attributes.remove(tube.data.color_attributes['Color'])
    tube.data.materials.append(glow)
    return lamp, tube


def _gate(mats):
    """閉じた部屋の入口に立てる、真鍮の柱と赤いロープ。原点は入口の真ん中の床。x が入口の幅の向き"""
    import building
    posts, rope = building.Builder('gate_posts', 'brass'), building.Builder('gate_rope', 'velvet')
    for x in (-0.82, 0.82):
        posts.cylinder((x, 0, 0), (0, 1, 0), 0.15, 0.02, 32)
        posts.cylinder((x, 0.02, 0), (0, 1, 0), 0.11, 0.015, 32)
        posts.cylinder((x, 0.03, 0), (0, 1, 0), 0.02, 0.92, 20)
        posts.cylinder((x, 0.95, 0), (0, 1, 0), 0.036, 0.03, 24)
        posts.cylinder((x, 0.98, 0), (0, 1, 0), 0.022, 0.025, 20)
    n = 18
    point = lambda i: (-0.80 + 1.60 * i / n, 0.90 - 0.20 * (1 - (2 * i / n - 1) ** 2), 0)
    for i in range(n):
        a, b = point(i), point(i + 1)
        d = [q - p for p, q in zip(a, b)]
        rope.cylinder(a, d, 0.019, math.hypot(*d) + 0.002, 12)
    out = []
    for b, mat in ((posts, mats['brass']), (rope, mats['velvet'])):
        obj = b.finish(lightmap=False)
        obj.data.color_attributes.remove(obj.data.color_attributes['Color'])
        obj.data.materials.append(mat)
        out.append(obj)
    return out


def build(mats):
    h = _height()
    color, orm, normal = _textures(h)
    gold = materials.textured('gold', color, orm, normal, 1.0, metallic=1)
    soft = images.blur(h, 9)
    line = lambda a, b, n: [a + (b - a) * i / n for i in range(n + 1)]
    corner_axis = line(0, 0.5, 24) + line(0.5, CUT, 8)[1:]
    glow, nodes, links, bsdf = materials.principled('glow')
    bsdf.inputs['Base Color'].default_value = (0, 0, 0, 1)
    bsdf.inputs['Emission Color'].default_value = (1, 0.78, 0.52, 1)
    bsdf.inputs['Emission Strength'].default_value = 1
    return [
        _grid('corner', corner_axis, corner_axis, soft, gold, corner=True),
        _grid('edge', line(CUT, 1, 6), line(0, 0.5, 12), soft, gold, mirror=True),
        # 離れた部屋で使う軽い額。細かい彫りは法線の画像に任せる
        _grid('corner_far', [0, 0.12, 0.3, 0.5, CUT], [0, 0.12, 0.3, 0.5, CUT], soft, gold, corner=True),
        _grid('edge_far', [CUT, 1], [0, 0.12, 0.3, 0.5], soft, gold, mirror=True),
        *_lamp(mats['brass'], glow),
        *_gate(mats),
    ]
