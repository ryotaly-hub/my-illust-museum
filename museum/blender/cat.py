"""みっちゃんの間の黒猫（ぬいぐるみ）。形は距離の式で作り、頭・耳・しっぽに骨を入れて GLB に書き出す。

座標は Web と同じ（x 右、y 上、手前 z）。長さの単位は頭の幅の半分で、最後に SCALE を掛けてメートルにする。
動きと毛並みはブラウザ側（cat.js）で付ける。
"""
import math

import bpy
import numpy as np

SCALE = 0.15          # 頭の幅 30cm、高さ 50cm ほど
CELL = 0.065
HEAD = np.array([0, 2.27, 0.06])
TAIL = np.array([(0.10, .24, -.78), (.62, .17, -1.06), (1.12, .15, -.78), (1.36, .15, -.22), (1.36, .17, .34), (1.16, .30, .78), (1.02, .56, .92)])
FELT = 0.045          # 目や鼻のフェルトの浮き。毛足より少し高くする


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def ellipsoid(p, c, r, n=2.0):
    q = np.abs((p - c) / r)
    g = np.sqrt((q[..., 0] ** n + q[..., 1] ** n) ** (2 / n) + q[..., 2] ** 2)
    return (g - 1) * min(r)


def capsule(p, a, b, ra, rb, flat=1.0):
    """太さの変わる棒。flat で前後につぶす"""
    s = np.array([1, 1, flat])
    a, b, p = np.array(a) * s, np.array(b) * s, p * s
    t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * (b - a), axis=-1) - (ra + (rb - ra) * t)


def curve(points, n):
    """点を通る、なめらかな曲線（Catmull-Rom）"""
    q = np.vstack([2 * points[0] - points[1], points, 2 * points[-1] - points[-2]])
    out = []
    for u in np.linspace(0, len(points) - 1 - 1e-9, n):
        i, t = int(u), u % 1
        a, b, c, d = q[i:i + 4]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(out)


TAIL_LINE = curve(TAIL, 40)


def parts(p):
    m = np.stack([np.abs(p[..., 0]), p[..., 1], p[..., 2]], -1)     # 左右対称
    q = p - HEAD
    jaw = 1 + .16 * np.clip(-q[..., 1] / .6, 0, 1) ** 1.5           # あごに向かって少し細くする
    top = np.where(q[..., 1] > 0, 1.07, 1.0)                         # 頭の上は平たい
    skull = ellipsoid(np.stack([q[..., 0] * jaw, q[..., 1] * top, q[..., 2]], -1), np.zeros(3), np.array([1.0, .60, .68]), 2.6)
    cheek = ellipsoid(m, HEAD + [.42, -.10, .16], np.array([.50, .42, .52]))
    ear = capsule(m, HEAD + [.53, .36, -.02], HEAD + [.635, .82, -.04], .33, .11, 1.35)
    dent = ellipsoid(m, HEAD + [.585, .62, .30], np.array([.13, .22, .15]))
    ear = -smin(-ear, dent, .05)
    body = capsule(p, (0, .66, -.16), (0, 1.62, .02), .76, .36)
    body = smin(body, ellipsoid(m, np.array([.56, .44, .06]), np.array([.40, .44, .58])), .14)       # もも
    body = smin(body, capsule(m, (.20, 1.25, .20), (.25, .18, .64), .24, .175), .20)                    # 前足
    body = smin(body, ellipsoid(m, np.array([.25, .13, .80]), np.array([.20, .16, .27])), .07)
    body = smin(body, ellipsoid(m, np.array([.70, .12, .56]), np.array([.19, .15, .30])), .07)         # 後ろ足
    tail = np.full(p.shape[:-1], 9.0)
    for i, (a, b) in enumerate(zip(TAIL_LINE, TAIL_LINE[1:])):
        tail = np.minimum(tail, capsule(p, a, b, .135, .135))
    return smin(skull, cheek, .20), ear, body, tail


def field(p):
    skull, ear, body, tail = parts(p)
    d = smin(smin(skull, ear, .10), body, .06)
    d = smin(d, tail, .08)
    return -smin(-d, p[..., 1] - 0.0, .05)      # 床で平らにする


def gradient(p):
    e = 1e-3
    g = np.stack([field(p + np.eye(3)[i] * e) - field(p - np.eye(3)[i] * e) for i in range(3)], -1)
    return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-9)


def surface():
    """距離の式から面を取り出す（surface nets）。頂点と四角形を返す"""
    lo, hi = np.array([-1.35, -.12, -1.45]), np.array([1.68, 3.35, 1.3])
    axes = [np.arange(a, b, CELL) for a, b in zip(lo, hi)]
    grid = np.stack(np.meshgrid(*axes, indexing='ij'), -1)
    d = field(grid)
    corners = np.array([(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)])
    n = np.array(d.shape) - 1
    at = lambda c: d[c[0]:c[0] + n[0], c[1]:c[1] + n[1], c[2]:c[2] + n[2]]
    vals = np.stack([at(c) for c in corners], -1)
    active = (vals.min(-1) < 0) & (vals.max(-1) >= 0)
    total, count = np.zeros((*n, 3)), np.zeros(n)
    for a in range(8):
        for b in range(a + 1, 8):
            if np.abs(corners[a] - corners[b]).sum() != 1:
                continue
            va, vb = vals[..., a], vals[..., b]
            cross = (va < 0) != (vb < 0)
            t = np.where(cross, va / np.where(cross, va - vb, 1), 0)
            total += cross[..., None] * (corners[a] + t[..., None] * (corners[b] - corners[a]))
            count += cross
    index = np.full(n, -1)
    index[active] = np.arange(active.sum())
    cells = np.argwhere(active)
    verts = lo + (cells + total[active] / count[active][:, None]) * CELL
    for _ in range(3):                          # 面の上へ寄せる
        verts -= gradient(verts) * np.clip(field(verts), -CELL, CELL)[:, None]
    quads = []
    for axis in range(3):
        u, v = (axis + 1) % 3, (axis + 2) % 3
        step = np.eye(3, dtype=int)
        inner = [slice(1, n[i]) if i != axis else slice(0, n[i]) for i in range(3)]
        a = d[tuple(inner)]
        b = d[tuple(slice(s.start + step[axis][i], s.stop + step[axis][i]) for i, s in enumerate(inner))]
        for flip in (False, True):
            hit = np.argwhere((a < 0) & (b >= 0) if not flip else (a >= 0) & (b < 0)) + [s.start for s in inner]
            q = np.stack([index[tuple((hit - o).T)] for o in (step[u] + step[v], step[v], 0 * step[u], step[u])], 1)
            quads.append(q[:, ::-1] if flip else q)
    return verts, np.vstack(quads)


def on_face(xy, lift):
    """正面から見た位置（頭の中心から）を、顔の表面から lift だけ浮かせた点にする"""
    xy = np.asarray(xy, float)
    lo, hi = np.full(len(xy), .1), np.full(len(xy), 1.6)
    point = lambda z: np.column_stack([xy[:, 0], xy[:, 1] + HEAD[1], z])
    for _ in range(40):
        mid = (lo + hi) / 2
        inside = field(point(mid)) < 0
        lo, hi = np.where(inside, mid, lo), np.where(inside, hi, mid)
    p = point(hi)
    return p + gradient(p) * np.reshape(lift, (-1, 1))


def patch(outline, center, lift, rings=7):
    """顔に貼るフェルト。ふちは毛の中へ沈める"""
    outline, center = np.array(outline), np.array(center)
    n = len(outline)
    levels = [(r / rings, lift) for r in range(1, rings)] + [(.97, lift * .97), (1.0, lift * .8), (1.0, 0)]
    xy = np.vstack([center[None]] + [center + (outline - center) * s for s, _ in levels])
    pts = on_face(xy, np.concatenate([[lift]] + [np.full(n, h) for _, h in levels]))
    faces = [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)]
    for r in range(len(levels) - 1):
        a, b = 1 + r * n, 1 + (r + 1) * n
        faces += [(a + i, b + i, b + (i + 1) % n, a + (i + 1) % n) for i in range(n)]
    if np.cross(pts[1] - pts[0], pts[2] - pts[0])[2] < 0:
        faces = [f[::-1] for f in faces]
    return pts, faces


def thread(line, radius, lift):
    """縫い糸。線に沿った管"""
    c = on_face(line, lift)
    tangent = np.gradient(c, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    up = np.array([0, 0, 1.0])
    side = np.cross(tangent, up); side /= np.linalg.norm(side, axis=1, keepdims=True)
    other = np.cross(tangent, side)
    k = 7
    pts = np.vstack([c + radius * (math.cos(a) * side + math.sin(a) * other) for a in np.linspace(0, 2 * math.pi, k, endpoint=False)])
    m = len(c)
    faces = [(i * m + j, ((i + 1) % k) * m + j, ((i + 1) % k) * m + j + 1, i * m + j + 1) for i in range(k) for j in range(m - 1)]
    return pts, faces


def eye(side):
    s = np.linspace(-1, 1, 26)
    arch = np.cos(s * math.pi / 2) ** .92
    tilt = .035 * s + .02 * s ** 3
    top, bottom = np.column_stack([.262 * s, .168 * arch + tilt]), np.column_stack([.262 * s, -.166 * arch + tilt])
    line = np.vstack([top, bottom[-2:0:-1]])
    return (line * [side, 1]) + [side * .455, .0]


def pupil(side):
    a = np.linspace(0, 2 * math.pi, 28, endpoint=False)
    return np.column_stack([.070 * np.cos(a) + side * .447, .152 * np.sin(a) + .004])


def nose():
    p = np.array([(-.092, .034), (0, .040), (.092, .034), (.035, -.030), (0, -.046), (-.035, -.030)])
    for _ in range(3):      # 角を丸める
        n = np.roll(p, -1, 0)
        p = np.stack([p * .8 + n * .2, p * .2 + n * .8], 1).reshape(-1, 2)
    return p + [0, -.262]


SMILE = curve(np.array([(0, -.445), (.055, -.472), (.12, -.476), (.20, -.448), (.257, -.395), (.288, -.322)]), 30)


def web(p):
    return (p[0] * SCALE, -p[2] * SCALE, p[1] * SCALE)


def material(name, color, rough, sheen=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    if sheen:
        b.inputs['Sheen Weight'].default_value = sheen
        b.inputs['Sheen Roughness'].default_value = .45
        b.inputs['Sheen Tint'].default_value = (.050, .062, .088, 1)
    return m


def add(name, pts, faces, mat, weights, rig):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([web(p) for p in pts], [], [tuple(int(i) for i in f) for f in faces])
    mesh.materials.append(mat)
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    for bone, w in weights.items():
        g = obj.vertex_groups.new(name=bone)
        for i in np.nonzero(w > .004)[0]:
            g.add([int(i)], float(w[i]), 'REPLACE')
    obj.parent = rig
    obj.modifiers.new('rig', 'ARMATURE').object = rig
    return obj


def skeleton():
    data = bpy.data.armatures.new('rig')
    rig = bpy.data.objects.new('cat', data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    def bone(name, a, b, parent=None):
        e = data.edit_bones.new(name)
        e.head, e.tail = web(a), web(b)
        e.parent = data.edit_bones[parent] if parent else None
    bone('body', (0, 0, 0), (0, 1.0, 0))
    bone('head', (0, 1.72, 0), (0, 2.6, 0), 'body')
    for name, s in (('ear_l', -1), ('ear_r', 1)):
        bone(name, HEAD + [s * .53, .42, 0], HEAD + [s * .635, .9, 0], 'head')
    joints = TAIL_LINE[np.linspace(0, len(TAIL_LINE) - 1, TAILS + 1).astype(int)]
    for i in range(TAILS):
        bone(f'tail{i}', joints[i], joints[i + 1], f'tail{i - 1}' if i else 'body')
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


TAILS = 7


def weigh(v):
    step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
    skull, ear, body, tail = parts(v)
    w = {}
    on_tail = step(-.05, .05, np.minimum(body, skull) - tail)
    head = step(-.07, .07, body - np.minimum(skull, ear)) * (1 - on_tail)
    ears = step(.44, .66, v[:, 1] - HEAD[1]) * head
    w['ear_l'], w['ear_r'] = ears * (v[:, 0] < 0), ears * (v[:, 0] > 0)
    w['head'] = head - ears
    near = np.argmin(np.linalg.norm(v[:, None] - TAIL_LINE[None], axis=-1), axis=1) / (len(TAIL_LINE) - 1) * TAILS - .5
    for i in range(TAILS):
        w[f'tail{i}'] = on_tail * np.clip(1 - np.abs(np.clip(near, 0, TAILS - 1) - i), 0, 1)
    w['body'] = 1 - on_tail - head
    return w


def build():
    rig = skeleton()
    v, q = surface()
    fur = material('fur', (.0040, .0050, .0075), .95, 1.0)   # 部屋の照り返しが赤いので、少し青に寄せて黒く見せる
    felt = material('felt', (.68, .50, .40), .9)
    black = material('pupil', (.003, .0025, .003), .7)
    pink = material('nose', (.62, .36, .32), .85)
    yarn = material('thread', (.42, .36, .35), .8)
    add('fur', v, q, fur, weigh(v), rig)
    def face(name, shape, mat):
        add(name, *shape, mat, {'head': np.ones(len(shape[0]))}, rig)
    for s, n in ((-1, 'l'), (1, 'r')):
        face(f'eye_{n}', patch(eye(s), (s * .455, 0), FELT), felt)
        face(f'pupil_{n}', patch(pupil(s), (s * .447, .004), FELT + .012, 4), black)
    face('nose', patch(nose(), (0, -.262), FELT + .03, 4), pink)
    for s, n in ((-1, 'l'), (1, 'r')):
        face(f'mouth_{n}', thread(SMILE * [s, 1] + [s * 1e-4, 0], .0125, FELT * .95), yarn)
    t = np.linspace(0, 1, 26)
    face('mouth', thread(np.column_stack([0 * t + 1e-4, np.linspace(-.29, -.448, 26)]), .0125, FELT * .95), yarn)
    print(f'頂点 {len(v)}　三角形 {len(q) * 2}　高さ {v[:, 1].max() * SCALE:.3f}m　幅 {np.ptp(v[:, 0]) * SCALE:.3f}m')
    return rig


def export(path):
    build()
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_animations=False, export_skins=True, export_texcoords=False, export_yup=True)
