"""壁・床・天井・扉・天窓・ベンチ・中庭の形を作る。

寸法は dims.py。座標はブラウザと同じ (x, y 上, 奥が -z) で書き、web() で Blender の座標に直す。
1 つのオブジェクト = 1 つの質感 = 1 枚の光の画像。
UV は 2 つ：UVMap（質感用、1m = 1 目盛り）と Lightmap（光の焼き付け用、重なりなし）。
"""
import math
import random

import bmesh
import bpy
from mathutils import Vector

import dims as D

JOINT = 0.004            # 石の目地の幅
JOINT_SHADE = 0.62       # 目地の暗さ（頂点カラー）
H = D.H


def web(p):
    return Vector((p[0], -p[2], p[1]))


class Builder:
    """同じ質感の面を 1 つのオブジェクトにまとめる"""

    def __init__(self, name, material, color=None):
        """color … 頂点の色に掛ける '#rrggbb'（paint と travertine で効く）"""
        self.name, self.material = name, material
        self.paint(color)
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        self.col = self.bm.loops.layers.float_color.new('Color')
        self.rng = random.Random(name)

    def paint(self, color):
        self.tint = D.rgb(color) if color else (1, 1, 1)

    def quad(self, pts, uvs, shade=1.0, smooth=False):
        face = self.bm.faces.new([self.bm.verts.new(web(p)) for p in pts])
        face.smooth = smooth
        for loop, uv in zip(face.loops, uvs):
            loop[self.uv].uv = uv
            loop[self.col] = (*shade, 1) if isinstance(shade, tuple) else (*(shade * c for c in self.tint), 1)
        return face

    def panels(self, origin, u, v, width, height, pu, pv, openings=(), joint=JOINT, first=(0, 0)):
        """石板を張った平面。origin から u・v 方向に広がり、表は u × v の向き。

        openings は (u0, u1, v0, v1)。板ごとに石の柄をずらして、繰り返しを目立たせない。
        joint=0 なら目地のない 1 枚の面（しっくい）になる。
        """
        origin, u, v = Vector(origin), Vector(u), Vector(v)

        def cuts(length, step, offset, edges):
            marks, seams = {0.0, length}, []
            at = offset or step
            while joint and at < length - 0.02:
                seams.append((at - joint / 2, at + joint / 2))
                at += step
            for a, b in seams:
                if not any(a < e < b for e in edges):
                    marks.update((a, b))
            marks.update(e for e in edges if 0 < e < length)
            return sorted(marks), seams

        us, useams = cuts(width, pu, first[0], [e for o in openings for e in o[:2]])
        vs, vseams = cuts(height, pv, first[1], [e for o in openings for e in o[2:]])
        offsets = {}
        for i in range(len(us) - 1):
            for j in range(len(vs) - 1):
                u0, u1, v0, v1 = us[i], us[i + 1], vs[j], vs[j + 1]
                cu, cv = (u0 + u1) / 2, (v0 + v1) / 2
                if any(a < cu < b and c < cv < d for a, b, c, d in openings):
                    continue
                seam = any(a <= cu <= b for a, b in useams) or any(a <= cv <= b for a, b in vseams)
                key = (sum(cu > b for _, b in useams), sum(cv > b for _, b in vseams))
                ox, oy = offsets.setdefault(key, (self.rng.random() * 7, self.rng.random() * 7)) if joint else (0, 0)
                corners = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
                self.quad([origin + u * a + v * b for a, b in corners],
                          [(a + ox, b + oy) for a, b in corners], JOINT_SHADE if seam else 1.0)

    def box(self, lo, hi, bevel=0.008, grain=None):
        """面取りした箱。grain は木目の向き（'x' 'y' 'z'。なければいちばん長い辺）"""
        lo, hi = Vector(lo), Vector(hi)
        size = hi - lo
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1)
        for vert in tmp.verts:
            vert.co = Vector(((vert.co.x + 0.5) * size.x, (vert.co.y + 0.5) * size.y, (vert.co.z + 0.5) * size.z)) + lo
        if bevel:
            bmesh.ops.bevel(tmp, geom=tmp.edges[:], offset=min(bevel, min(size) / 3), segments=2, affect='EDGES', profile=0.5)
        axis = 'xyz'.index(grain) if grain else max(range(3), key=lambda i: size[i])
        off = (self.rng.random() * 5, self.rng.random() * 5)
        tmp.normal_update()
        for f in tmp.faces:
            n = max(range(3), key=lambda i: abs(f.normal[i]))
            a = axis if axis != n else (n + 1) % 3
            b = 3 - n - a
            pts = [vert.co.copy() for vert in f.verts]
            # 座標の置き換えで裏返らないよう、並びはそのまま（web() は回転だけで鏡像にならない）
            self.quad(pts, [(p[b] + off[0], p[a] + off[1]) for p in pts], smooth=False)
        tmp.free()

    def cylinder(self, base, axis, radius, length, sides=20, shade=1.0):
        base, axis = Vector(base), Vector(axis).normalized()
        side = axis.cross(Vector((0, 1, 0)) if abs(axis.y) < 0.9 else Vector((1, 0, 0))).normalized()
        other = axis.cross(side)
        ring = [side * math.cos(2 * math.pi * i / sides) * radius + other * math.sin(2 * math.pi * i / sides) * radius
                for i in range(sides)]
        for i in range(sides):
            a, b = ring[i], ring[(i + 1) % sides]
            self.quad([base + a, base + b, base + b + axis * length, base + a + axis * length],
                      [(i / sides, 0), ((i + 1) / sides, 0), ((i + 1) / sides, length), (i / sides, length)], shade, smooth=True)
            for end, order in ((base, (b, a)), (base + axis * length, (a, b))):
                face = self.bm.faces.new([self.bm.verts.new(web(p)) for p in (end, end + order[0], end + order[1])])
                for loop in face.loops:
                    loop[self.uv].uv = (0, 0)
                    loop[self.col] = (*shade, 1) if isinstance(shade, tuple) else (shade, shade, shade, 1)

    def finish(self, lightmap=True, probe='room1', box=False):
        """probe … 映り込みをどの部屋の画像から取るか。box … 部屋の形に合わせて補正する（内側の平らな面だけ）"""
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts[:], dist=0.0004)
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj['material'] = self.material
        obj['lightmap'] = lightmap
        obj['probe'], obj['box'] = probe, box
        if lightmap:
            unwrap_for_light(obj)
        return obj


def unwrap_for_light(obj):
    layer = obj.data.uv_layers.new(name='Lightmap')
    obj.data.uv_layers.active = layer
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=0.004, shape_method='AABB')   # ほかの方法は、同じ詰まり具合で 3 分以上かかる
    bpy.ops.object.mode_set(mode='OBJECT')
    obj.data.uv_layers['UVMap'].active_render = True


X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def openings_of(name):
    """部屋の四方の壁にある開口。{'n','s','w','e'} ごとの (始まり, 終わり, 下, 上)（x か z の座標）"""
    x0, x1, z0, z1, _ = D.ROOMS[name]
    gaps = [(d, D.DOOR_H) for d in [*D.DOORS, D.ANNEX_END, dict(axis='x', at=D.ENTRANCE[3], u0=D.FRONT_DOOR[0], u1=D.FRONT_DOOR[1])]]
    gaps += [(g['wall'], D.GLASS[2]) for g in D.GLASSES]
    out = {}
    for key, axis, at, lo, hi in (('n', 'x', z0, x0, x1), ('s', 'x', z1, x0, x1), ('w', 'z', x0, z0, z1), ('e', 'z', x1, z0, z1)):
        out[key] = [(g['u0'], g['u1'], 0, top) for g, top in gaps
                    if g['axis'] == axis and abs(g['at'] - at) < 1e-6 and lo <= g['u0'] and g['u1'] <= hi]
    return out


def room_shell(prefix, floor='carpet', floor_color=None, roof=True, hole=None):
    """部屋の内側の面。壁は下から、足元の線・色の壁・白っぽい帯。hole は床に空ける穴（水盤）"""
    openings, skylight = openings_of(prefix), D.SKYLIGHTS.get(prefix)
    x0, x1, z0, z1, top = D.ROOMS[prefix]
    x0, x1, z0, z1 = x0 + H, x1 - H, z0 + H, z1 - H
    walls = Builder(f'{prefix}_walls', 'paint')
    look = D.WALLS[prefix]
    edge = top - D.BAND if roof else top

    def side(key, origin, u, length, to_u):
        ops = []
        for a, b, lo, hi in openings.get(key, ()):
            ua, ub = sorted((to_u(a), to_u(b)))
            ops.append((ua, ub, lo, hi))
        side_name, accent = look.get('accent', (None, None))
        for y0, y1, color in ((0, D.SKIRT, D.SKIRT_COLOR), (D.SKIRT, edge, accent if key == side_name else look['color']), (edge, top, D.BAND_COLOR)):
            if y1 > y0:
                walls.paint(color)
                walls.panels(Vector(origin) + Y * y0, u, Y, length, y1 - y0, 99, 99, joint=0,
                             openings=[(a, b, lo - y0, hi - y0) for a, b, lo, hi in ops if hi > y0])

    side('n', (x0, 0, z0), X, x1 - x0, lambda x: x - x0)
    side('s', (x1, 0, z1), -X, x1 - x0, lambda x: x1 - x)
    side('w', (x0, 0, z1), -Z, z1 - z0, lambda z: z1 - z)
    side('e', (x1, 0, z0), Z, z1 - z0, lambda z: z - z0)
    walls.finish(probe=prefix, box=True)

    ground = Builder(f'{prefix}_floor', floor, floor_color)
    holes = [(hole[0] - x0, hole[1] - x0, z1 - hole[3], z1 - hole[2])] if hole else []
    ground.panels((x0, 0, z1), X, -Z, x1 - x0, z1 - z0, 1.2, 1.2, joint=0.003 if floor.startswith('travertine') else 0, openings=holes)
    if hole:   # 水盤の内側の縁
        a, b, c, d = hole
        for origin, u, w in (((a, -0.3, c), X, b - a), ((b, -0.3, d), -X, b - a), ((a, -0.3, d), -Z, d - c), ((b, -0.3, c), Z, d - c)):
            ground.panels(origin, u, Y, w, 0.3, 9, 9, joint=0)
    # 開口の下（壁の厚みの分）の床
    for key, items in openings.items():
        for a, b, lo, _ in items:
            if lo > 0:
                continue
            if key == 'n':
                ground.panels((a, 0, z0), X, -Z, b - a, H, 9, 9, joint=0)
            elif key == 's':
                ground.panels((a, 0, z1 + H), X, -Z, b - a, H, 9, 9, joint=0)
            elif key == 'w':
                ground.panels((x0 - H, 0, b), X, -Z, H, b - a, 9, 9, joint=0)
            elif key == 'e':
                ground.panels((x1, 0, b), X, -Z, H, b - a, 9, 9, joint=0)
    ground.finish(probe=prefix, box=True)
    if not roof:
        return

    ceiling = Builder(f'{prefix}_ceiling', 'plaster')
    ops = []
    if skylight:
        sx0, sx1, sz0, sz1, rise = skylight
        ops = [(sx0 - x0, sx1 - x0, sz0 - z0, sz1 - z0)]
        # 天窓の立ち上がり（内向きの 4 面）
        ceiling.panels((sx0, top, sz0), X, Y, sx1 - sx0, rise, 99, 99, joint=0)
        ceiling.panels((sx1, top, sz1), -X, Y, sx1 - sx0, rise, 99, 99, joint=0)
        ceiling.panels((sx0, top, sz1), -Z, Y, sz1 - sz0, rise, 99, 99, joint=0)
        ceiling.panels((sx1, top, sz0), Z, Y, sz1 - sz0, rise, 99, 99, joint=0)
    ceiling.panels((x0, top, z0), X, Z, x1 - x0, z1 - z0, 99, 99, openings=ops, joint=0)
    ceiling.finish(probe=prefix, box=True)


def door_lining(wood, axis, at, span, top, depth=D.WALL, lip=0.09, proud=0.02):
    """開口の内側に回す木の枠。axis は壁の伸びる向き"""
    a0, a1 = span
    lo, hi = at - depth / 2 - proud, at + depth / 2 + proud

    def add(u0, u1, y0, y1):
        if axis == 'x':
            wood.box((u0, y0, lo), (u1, y1, hi), 0.006)
        else:
            wood.box((lo, y0, u0), (hi, y1, u1), 0.006)
    add(a0 - lip, a0 + 0.03, 0, top + lip)
    add(a1 - 0.03, a1 + lip, 0, top + lip)
    add(a0 + 0.03, a1 - 0.03, top - 0.03, top + lip)


def front_door():
    """正面の両開き扉（内側から見た面）。縦に溝を入れたオークと、長い真鍮の取っ手。
    オープニングの間は隠すので、ほかの木や真鍮とは別の物にする"""
    wood, brass = Builder('front_door', 'paint', D.OUTSIDE['door']), Builder('front_handle', 'brass')
    x0, x1 = D.FRONT_DOOR
    z = D.ENTRANCE[3] - H
    for a, b in ((x0 + 0.03, -0.004), (0.004, x1 - 0.03)):
        n = 8
        w = (b - a) / n
        for i in range(n):
            wood.box((a + i * w + 0.002, 0.01, z + 0.02), (a + (i + 1) * w - 0.002, D.DOOR_H - 0.03, z + 0.10), 0.006, 'y')
    # 板のすき間から外の空が漏れないように、裏に当て板を入れる
    wood.box((x0 + 0.03, 0, z + 0.10), (x1 - 0.03, D.DOOR_H - 0.03, z + 0.12), 0, 'y')
    for x in (-0.11, 0.11):
        brass.cylinder((x, 0.75, z - 0.05), (0, 1, 0), 0.016, 1.5)
        for y in (0.9, 2.1):
            brass.cylinder((x, y, z - 0.05), (0, 0, 1), 0.009, 0.08, 12)
    for b in (wood, brass):
        b.finish(probe='entrance')


def skylight_fins(metal, skylight, top, step=1.5):
    x0, x1, z0, z1, rise = skylight
    if z1 - z0 > x1 - x0:   # 南北に長い天窓
        n = max(1, round((z1 - z0) / step))
        for i in range(1, n):
            z = z0 + (z1 - z0) * i / n
            metal.box((x0, top + rise - 0.30, z - 0.035), (x1, top + rise, z + 0.035), 0.004)
        return
    n = max(1, round((x1 - x0) / step))
    for i in range(1, n):
        x = x0 + (x1 - x0) * i / n
        metal.box((x - 0.035, top + rise - 0.30, z0), (x + 0.035, top + rise, z1), 0.004)
    if x1 - x0 < 4:   # 玄関の小さな天窓は奥行きの方向にも桟を入れる
        z = (z0 + z1) / 2
        metal.box((x0, top + rise - 0.12, z - 0.025), (x1, top + rise, z + 0.025), 0.004)


def glass_wall(metal, glass, reveal, g):
    """中庭側のガラス。真ん中の 1 枚分は床から扉の高さまで開いている"""
    w, d, top = g['wall'], g['door'], D.GLASS[2]
    at, flat = w['at'], w['axis'] == 'x'
    spot = lambda u, y, t: (u, y, at + t) if flat else (at + t, y, u)

    def bar(u0, u1, y0, y1, half=0.06):
        a, b = spot(u0, y0, -half), spot(u1, y1, half)
        metal.box([min(p) for p in zip(a, b)], [max(p) for p in zip(a, b)], 0.003)
    marks = [w['u0'], (w['u0'] + d['u0']) / 2, d['u0'], d['u1'], (d['u1'] + w['u1']) / 2, w['u1']]
    for u in marks:
        bar(u - 0.025, u + 0.025, 0, top)
    bar(w['u0'], w['u1'], top - 0.05, top)
    bar(d['u0'], d['u1'], D.DOOR_H - 0.05, D.DOOR_H)
    for u0, u1 in ((w['u0'], d['u0']), (d['u1'], w['u1'])):
        bar(u0, u1, 0, 0.05)
    for i, (u0, u1) in enumerate(zip(marks, marks[1:])):
        low = D.DOOR_H if i == 2 else 0
        glass.quad([spot(u0, low, 0), spot(u1, low, 0), spot(u1, top, 0), spot(u0, top, 0)], [(0, 0), (1, 0), (1, 1), (0, 1)])

    # 開口の、壁の厚みの分の面
    a, b, u0, u1 = at - H, at + H, w['u0'], w['u1']
    if flat:
        reveal.panels((u0, 0, b), -Z, Y, b - a, top, 9, 9, joint=0)
        reveal.panels((u1, 0, a), Z, Y, b - a, top, 9, 9, joint=0)
        reveal.panels((u0, top, a), X, Z, u1 - u0, b - a, 9, 9, joint=0)
    else:
        reveal.panels((a, 0, u0), X, Y, b - a, top, 9, 9, joint=0)
        reveal.panels((b, 0, u1), -X, Y, b - a, top, 9, 9, joint=0)
        reveal.panels((a, top, u0), X, Z, b - a, u1 - u0, 9, 9, joint=0)


def bench(leather, brass, rect):
    x0, x1, z0, z1 = rect
    h, n = D.BENCH_H, 3
    along = x1 - x0 > z1 - z0
    w = (x1 - x0 if along else z1 - z0) / n
    for i in range(n):
        a, b = i * w + 0.004, (i + 1) * w - 0.004
        lo, hi = ((x0 + a, h - 0.12, z0), (x0 + b, h, z1)) if along else ((x0, h - 0.12, z0 + a), (x1, h, z0 + b))
        leather.box(lo, hi, 0.025)
    brass.box((x0 + 0.03, h - 0.15, z0 + 0.03), (x1 - 0.03, h - 0.12, z1 - 0.03), 0.003)
    for x in (x0 + 0.06, x1 - 0.09):
        for z in (z0 + 0.06, z1 - 0.09):
            brass.box((x, 0, z), (x + 0.03, h - 0.15, z + 0.03), 0.003)


def courtyard():
    room_shell('court', floor='travertine_wall', floor_color=D.OUTSIDE['path'], roof=False, hole=D.POOL)
    x0, x1, z0, z1 = D.PLANTER
    planter = Builder('court_planter', 'travertine_wall', D.OUTSIDE['path'])
    planter.box((x0, -0.3, z0), (x1, 0.42, z1), 0.02)
    planter.finish(probe='court')
    px0, px1, pz0, pz1 = D.POOL
    water = Builder('court_water', 'water')
    water.panels((px0, -0.04, pz1), X, -Z, px1 - px0, pz1 - pz0, 99, 99, joint=0)
    water.finish(probe='court', box=True)
    bark, leaf = Builder('olive_bark', 'bark'), Builder('olive_leaf', 'leaf')
    olive_tree(((x0 + x1) / 2, 0.42, (z0 + z1) / 2), bark, leaf)
    for b in (bark, leaf):
        b.finish(lightmap=False, probe='court')['vertex_light'] = True


PEN_COLORS = [(0.62, 0.02, 0.03), (0.85, 0.22, 0.01), (0.85, 0.55, 0.02), (0.03, 0.30, 0.07),
              (0.01, 0.20, 0.55), (0.18, 0.04, 0.35), (0.015, 0.015, 0.018)]


def pen_table(wood, brass):
    """みっちゃんの間：愛用のサインペンを、宝石のように並べる台"""
    x0, x1, z0, z1 = D.PEN_TABLE
    top = 0.92
    wood.box((x0, top - 0.06, z0), (x1, top, z1), 0.006, 'x')
    for x in (x0 + 0.04, x1 - 0.10):
        for z in (z0 + 0.04, z1 - 0.10):
            wood.box((x, 0, z), (x + 0.06, top - 0.06, z + 0.06), 0.004, 'y')
    tray = (x0 + 0.32, x1 - 0.32, z0 + 0.14, z1 - 0.14)
    brass.box((tray[0], top, tray[2]), (tray[1], top + 0.012, tray[3]), 0.004)
    pens = Builder('pens', 'pen')
    n = len(PEN_COLORS)
    for i, color in enumerate(PEN_COLORS):
        x = tray[0] + (tray[1] - tray[0]) * (i + 0.5) / n
        y, z = top + 0.012 + 0.011, tray[3] - 0.045
        white = (0.75, 0.74, 0.70)
        pens.cylinder((x, y, z), (0, 0, -1), 0.0095, 0.095, 16, white)            # 軸
        pens.cylinder((x, y, z - 0.095), (0, 0, -1), 0.011, 0.055, 16, color)     # キャップ
        pens.cylinder((x, y, z + 0.004), (0, 0, -1), 0.0105, 0.012, 16, color)    # 尻の色
    pens.finish(probe='michan')


def olive_tree(base, bark, leaf, seed=7, scale=1.0):
    """幹と枝は細くなる筒、葉は小さなひし形。光は頂点の色に焼き付ける"""
    rng = random.Random(seed)
    tips = []

    def limb(p, d, r, length, depth):
        steps = 4
        n = 9 if depth < 2 else 5
        start = None   # 前の節の終わりの輪。つなげて、曲がり目にすき間を作らない
        sway = 0.13 if depth == 0 else 0.28   # 幹はあまり曲げない
        for _ in range(steps):
            d = (d + Vector((rng.uniform(-sway, sway), rng.uniform(-.08, .16), rng.uniform(-sway, sway)))).normalized()
            q = p + d * length / steps
            r2 = r * 0.88
            side = d.cross(Vector((0.3, 0.1, 1))).normalized()
            other = d.cross(side)
            ring = [(side * math.cos(2 * math.pi * i / n) + other * math.sin(2 * math.pi * i / n)) for i in range(n)]
            start = start or [p + a * r for a in ring]
            end = [q + a * r2 for a in ring]
            for i in range(n):
                k = (i + 1) % n
                bark.quad([start[i], start[k], end[k], end[i]],
                          [(i / n, 0), ((i + 1) / n, 0), ((i + 1) / n, 1), (i / n, 1)], smooth=True)
            p, r, start = q, r2, end
            if depth >= 2:
                tips.append((p.copy(), d.copy()))
        if depth < 4:
            for _ in range(3 if depth else 4):
                spread = Vector((rng.uniform(-1, 1), rng.uniform(0.0, 0.8), rng.uniform(-1, 1)))
                limb(p, (d * 0.55 + spread * 0.8).normalized(), r * 0.68, length * rng.uniform(.62, .82), depth + 1)

    limb(Vector(base) - Vector((0, 0.05, 0)), Vector((0.08, 1, 0.05)).normalized(), 0.15 * scale, 1.25 * scale, 0)
    for p, d in tips:
        for _ in range(7):
            c = p + Vector((rng.gauss(0, .11), rng.gauss(0, .09), rng.gauss(0, .11))) * scale
            along = (d + Vector((rng.uniform(-1, 1), rng.uniform(-.6, .8), rng.uniform(-1, 1)))).normalized()
            across = along.cross(Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))).normalized()
            ln, wd = rng.uniform(.055, .085), rng.uniform(.012, .018)
            leaf.quad([c - along * ln / 2, c + across * wd, c + along * ln / 2, c - across * wd],
                      [(0, .5), (.5, 1), (1, .5), (.5, 0)], rng.uniform(.75, 1.1))


def sign(font_path, name='sign', size=0.42, at=(0, 3.72, D.ENTRANCE[2] + H + 0.035), probe='entrance', bevel=0.0025, material='brass'):
    """館名。玄関の正面と、外観の壁に掛ける"""
    curve = bpy.data.curves.new(name, 'FONT')
    curve.body = "Michan's Museum"
    if font_path:
        curve.font = bpy.data.fonts.load(str(font_path))
    curve.size, curve.align_x, curve.align_y = size, 'CENTER', 'CENTER'
    curve.space_character = 1.08
    curve.extrude, curve.bevel_depth, curve.bevel_resolution, curve.resolution_u = 0.012 * size / 0.42, bevel, 0, 3
    tmp = bpy.data.objects.new('sign_curve', curve)
    bpy.context.scene.collection.objects.link(tmp)
    mesh = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.rotation_euler = (math.pi / 2, 0, 0)
    obj.location = web(at)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if not mesh.uv_layers:
        mesh.uv_layers.new(name='UVMap')
    mesh.uv_layers[0].name = 'UVMap'
    obj['material'], obj['lightmap'], obj['probe'], obj['box'] = material, True, probe, False
    unwrap_for_light(obj)


def spot_of(slot):
    """絵を照らすスポットライトの位置と、絵へ向かう向き"""
    top = D.ROOMS[slot['room']][4]
    out = Vector((math.sin(slot['yaw']), 0, math.cos(slot['yaw'])))
    at = Vector((slot['x'], top - 0.32, slot['z'])) + out * 1.7
    return at, (Vector((slot['x'], 1.7, slot['z'])) - at).normalized()


def spotlights():
    """天井のレールと、絵に向けたスポットライト"""
    for prefix, slots in (('', [*D.SLOTS, D.PORTRAIT]), ('annex_', D.ANNEX_SLOTS)):
        metal, glow = Builder(f'{prefix}spots', 'dark_metal'), Builder(f'{prefix}spot_glow', 'lamp')
        for s in slots:
            top = D.ROOMS[s['room']][4]
            at, d = spot_of(s)
            along = Vector((abs(math.cos(s['yaw'])), 0, abs(math.sin(s['yaw']))))   # 壁に沿う向き
            wide = Vector((0.018, 0, 0.018))
            a, b = at - along * 1.0 - wide, at + along * 1.0 + wide
            metal.box((a.x, top - 0.035, a.z), (b.x, top, b.z), 0)
            metal.cylinder((at.x, top - 0.035, at.z), (0, -1, 0), 0.008, 0.25, 8)
            metal.cylinder(at - d * 0.09, d, 0.05, 0.19, 16)
            glow.cylinder(at + d * 0.0985, d, 0.042, 0.003, 16)
        metal.finish(lightmap=False, probe='annex' if prefix else 'room1')
        glow.finish(lightmap=False)


def laylights():
    """天窓を、光る乳白のガラスでふさぐ。直射日光は入れず、やわらかい明かりだけにする"""
    for name, (x0, x1, z0, z1, rise) in D.SKYLIGHTS.items():
        b = Builder('annex_laylight' if name == 'annex' else f'laylight_{name}', 'laylight')
        b.panels((x0, D.ROOMS[name][4] + rise - 0.02, z0), X, Z, x1 - x0, z1 - z0, 99, 99, joint=0)
        b.finish(lightmap=False, probe=name)


def annex():
    """増築の 1 室。ブラウザで必要な数だけ東へ並べる。名前は annex_ で始める"""
    room_shell('annex')
    metal, wood, plug = Builder('annex_metal', 'dark_metal'), Builder('annex_wood', 'oak'), Builder('annex_plug', 'oak')
    skylight_fins(metal, D.SKYLIGHTS['annex'], D.ANNEX[4])
    e = D.ANNEX_END
    door_lining(wood, 'z', e['at'], (e['u0'], e['u1']), D.DOOR_H)
    # 次の増築が無いときに閉じておく扉（部屋の側から見える面だけ）
    n = 10
    w = (e['u1'] - e['u0'] - 0.06) / n
    for i in range(n):
        z = e['u0'] + 0.03 + i * w
        plug.box((e['at'] - 0.06, 0.005, z + 0.002), (e['at'] + 0.02, D.DOOR_H - 0.03, z + w - 0.002), 0.006, 'y')
    plug.box((e['at'] + 0.02, 0, e['u0'] + 0.03), (e['at'] + 0.04, D.DOOR_H - 0.03, e['u1'] - 0.03), 0, 'y')
    for b in (metal, wood, plug):
        b.finish(probe='annex')


def build(font_path=None):
    room_shell('entrance', floor='travertine_floor', floor_color='#8d8373')
    for name in ('room1', 'room2', 'room3', 'room4', 'small'):
        room_shell(name)
    room_shell('michan', floor='oak_floor')

    wood, brass, metal = Builder('wood', 'oak'), Builder('brass', 'brass'), Builder('metal', 'dark_metal')
    leather, glass, reveal = Builder('leather', 'leather'), Builder('glass', 'glass'), Builder('reveal', 'plaster')
    for d in D.DOORS:
        door_lining(wood, d['axis'], d['at'], (d['u0'], d['u1']), D.DOOR_H)
    door_lining(wood, 'x', D.ENTRANCE[3], D.FRONT_DOOR, D.DOOR_H)
    front_door()
    for name, skylight in D.SKYLIGHTS.items():
        if name != 'annex':
            skylight_fins(metal, skylight, D.ROOMS[name][4])
    for g in D.GLASSES:
        glass_wall(metal, glass, reveal, g)
    for rect in D.BENCHES:
        bench(leather, brass, rect)
    pen_table(wood, brass)
    wood.finish(probe='entrance')
    for b in (brass, metal, leather, reveal):
        b.finish()
    glass.finish(lightmap=False)
    sign(font_path)
    spotlights()
    laylights()
    courtyard()
    annex()
