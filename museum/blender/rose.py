"""絵に贈る、床に置いたバラ 1 輪。原点は茎の端の床で、花は +z（手前）、上が +y。

何輪も並べるので、500 三角形ほどに抑える。色は頂点に入れ、花びらの奥を暗くしておく。
"""
import math

import bpy
import numpy as np

LENGTH = 0.46
SCALE = 1.2           # 本物より少し大きくして、離れても花だとわかるようにする
PETALS = 14
GREEN = (0.030, 0.068, 0.018)


def _grid(rows, faces, color, points, shade):
    """points … 縦×横×3 の点。隣どうしを四角でつなぐ"""
    m, n = points.shape[:2]
    base = len(rows)
    rows.extend(points.reshape(-1, 3))
    color.extend(shade.reshape(-1, 3))
    faces.extend((base + i * n + j, base + i * n + j + 1, base + (i + 1) * n + j + 1, base + (i + 1) * n + j)
                 for i in range(m - 1) for j in range(n - 1))


def _flower(rows, faces, color):
    """軸を +y にして花を作る。内側の花びらは巻き、外側ほど開いて先が反る"""
    v, u = np.meshgrid(np.linspace(0, 1, 4), np.linspace(-1, 1, 5), indexing='ij')
    for k in range(PETALS):
        o = k / (PETALS - 1)                     # 0 が真ん中、1 が外
        turn = k * 2.39996 + u * (1.50 - 0.62 * o) * (0.60 + 0.40 * np.sin(v * math.pi / 1.7))
        wide = 0.0045 + 0.034 * o ** 0.85
        r = wide * np.sin(np.clip(v * 1.4 + 0.25, 0, math.pi / 2)) * (1 - 0.45 * (1 - o) ** 2 * v ** 2)     # 内側は先をすぼめる
        r = r + 0.016 * o ** 2 * np.clip(v - 0.6, 0, 1) + 0.0035 * u * (0.3 + o)                              # 隣の花びらと互い違いに重ねる
        y = 0.004 + (0.058 - 0.020 * o ** 1.5) * v * (1 - 0.26 * u ** 2 * v) - 0.020 * o ** 2 * np.clip(v - 0.66, 0, 1)
        points = np.stack([r * np.cos(turn), y, r * np.sin(turn)], -1)
        light = 0.10 + 0.90 * v ** 2.2           # 重なりの奥を暗くして、巻きを見せる
        shade = light[..., None] * np.array([0.34, 0.002, 0.008]) + (v ** 6)[..., None] * np.array([0.12, 0.008, 0.012])
        _grid(rows, faces, color, points, shade)
    for k in range(5):                           # がく
        a = k * 2 * math.pi / 5
        side, out = np.array([-math.sin(a), 0, math.cos(a)]), np.array([math.cos(a), 0, math.sin(a)])
        rim = [(0.005, 0.004, -0.004), (0.020, 0.008, 0.004), (0.040, 0.001, 0.002)]
        points = np.array([[out * r + side * w * s + [0, y, 0] for s in (-1, 1)] for r, w, y in rim])
        _grid(rows, faces, color, points, np.full((3, 2, 3), GREEN))


def _stem(rows, faces, color, line):
    ring = np.linspace(0, 2 * math.pi, 6)
    points = np.array([[p + 0.0032 * np.array([math.cos(a), math.sin(a), 0]) for a in ring] for p in line])
    _grid(rows, faces, color, points, np.full((*points.shape[:2], 3), GREEN))


def _leaf(rows, faces, color, at, side, size):
    """茎から side（-1 左、1 右）へ伸びる葉。真ん中の筋で折れる"""
    along = np.array([side * 0.80, 0.10, 0.60])
    across = np.array([-along[2], 0, along[0]])
    points = np.array([[at + along * size * t + across * size * 0.30 * w * s + [0, 0.010 * abs(s) + 0.012 * math.sin(t * math.pi), 0]
                        for s in (-1, 0, 1)] for t, w in ((0, 0.05), (0.35, 1), (0.70, 0.8), (1, 0.02))])
    shade = np.array(GREEN) * np.array([1.25, 0.75, 1.25])[None, :, None] * np.ones((4, 3, 3))
    _grid(rows, faces, color, points, shade)


def build():
    rows, faces, color = [], [], []
    _flower(rows, faces, color)
    lean = 0.62                                  # 花の軸を、手前から少し上へ向ける
    c, s = math.sin(lean), math.cos(lean)
    p = np.array(rows)
    neck = np.array([0, 0.026, LENGTH - 0.05])
    rows = list(np.stack([p[:, 0], p[:, 1] * c - p[:, 2] * s, p[:, 1] * s + p[:, 2] * c], -1) + neck)
    low = min(r[1] for r in rows)
    rows = [r - [0, low, 0] for r in rows]       # いちばん下の花びらを床に付ける
    neck = neck - [0, low, 0]
    t = np.linspace(0, 1, 6)[:, None]
    line = np.array([0, 0.0035, 0]) * (1 - t) + neck * t
    line[:, 1] = 0.0035 + (neck[1] - 0.0035) * t[:, 0] ** 3
    line[:, 0] = 0.012 * np.sin(t[:, 0] * math.pi)
    _stem(rows, faces, color, line)
    for at, side, size in ((2, 1, 0.085), (3, -1, 0.095), (3, 1, 0.060)):
        _leaf(rows, faces, color, line[at], side, size)

    mesh = bpy.data.meshes.new('rose')
    mesh.from_pydata([(float(x), float(-z), float(y)) for x, y, z in np.array(rows) * SCALE], [], faces)
    attr = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    attr.data.foreach_set('color', np.column_stack([np.array(color), np.ones(len(color))]).astype(np.float32).ravel())
    for poly in mesh.polygons:
        poly.use_smooth = True
    mat = bpy.data.materials.new('rose')         # 白。色は頂点の色だけで付ける
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (1, 1, 1, 1)
    bsdf.inputs['Roughness'].default_value = 0.62
    bsdf.inputs['Specular IOR Level'].default_value = 0.12   # 花びらは、つやを抑えて濃く見せる
    mesh.materials.append(mat)
    obj = bpy.data.objects.new('rose', mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj
