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

    def __init__(self, name, material):
        self.name, self.material = name, material
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        self.col = self.bm.loops.layers.color.new('Color')
        self.rng = random.Random(name)

    def quad(self, pts, uvs, shade=1.0, smooth=False):
        face = self.bm.faces.new([self.bm.verts.new(web(p)) for p in pts])
        face.smooth = smooth
        for loop, uv in zip(face.loops, uvs):
            loop[self.uv].uv = uv
            loop[self.col] = (shade, shade, shade, 1)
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

    def cylinder(self, base, axis, radius, length, sides=20):
        base, axis = Vector(base), Vector(axis).normalized()
        side = axis.cross(Vector((0, 1, 0)) if abs(axis.y) < 0.9 else Vector((1, 0, 0))).normalized()
        other = axis.cross(side)
        ring = [side * math.cos(2 * math.pi * i / sides) * radius + other * math.sin(2 * math.pi * i / sides) * radius
                for i in range(sides)]
        for i in range(sides):
            a, b = ring[i], ring[(i + 1) % sides]
            self.quad([base + a, base + b, base + b + axis * length, base + a + axis * length],
                      [(i / sides, 0), ((i + 1) / sides, 0), ((i + 1) / sides, length), (i / sides, length)], smooth=True)
            for end, order in ((base, (b, a)), (base + axis * length, (a, b))):
                face = self.bm.faces.new([self.bm.verts.new(web(p)) for p in (end, end + order[0], end + order[1])])
                for loop in face.loops:
                    loop[self.uv].uv = (0, 0)
                    loop[self.col] = (1, 1, 1, 1)

    def finish(self, lightmap=True):
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts[:], dist=0.0004)
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj['material'] = self.material
        obj['lightmap'] = lightmap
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
    bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=0.004)
    bpy.ops.object.mode_set(mode='OBJECT')
    obj.data.uv_layers['UVMap'].active_render = True


X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def room_shell(prefix, room, openings, skylight=None, wall='travertine_wall', floor='travertine_floor', panel=(1.2, 0.8)):
    """部屋の内側の面。openings は {'n','s','w','e'} ごとの (始まり, 終わり, 下, 上)（x か z の座標）"""
    x0, x1, z0, z1, top = room
    x0, x1, z0, z1 = x0 + H, x1 - H, z0 + H, z1 - H
    walls = Builder(f'{prefix}_walls', wall)
    joint = JOINT if wall.startswith('travertine') else 0

    def side(key, origin, u, length, to_u):
        ops = []
        for a, b, lo, hi in openings.get(key, ()):
            ua, ub = sorted((to_u(a), to_u(b)))
            ops.append((ua, ub, lo, hi))
        walls.panels(origin, u, Y, length, top, *panel, openings=ops, joint=joint)

    side('n', (x0, 0, z0), X, x1 - x0, lambda x: x - x0)
    side('s', (x1, 0, z1), -X, x1 - x0, lambda x: x1 - x)
    side('w', (x0, 0, z1), -Z, z1 - z0, lambda z: z1 - z)
    side('e', (x1, 0, z0), Z, z1 - z0, lambda z: z - z0)
    walls.finish()

    ground = Builder(f'{prefix}_floor', floor)
    ground.panels((x0, 0, z1), X, -Z, x1 - x0, z1 - z0, 1.2, 1.2, joint=0.003)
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
    ground.finish()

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
    ceiling.finish()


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


def front_door(wood, brass):
    """正面の両開き扉（内側から見た面）。縦に溝を入れたオークと、長い真鍮の取っ手"""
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


def skylight_fins(metal, skylight, top, step=1.5):
    x0, x1, z0, z1, rise = skylight
    n = max(1, round((x1 - x0) / step))
    for i in range(1, n):
        x = x0 + (x1 - x0) * i / n
        metal.box((x - 0.035, top + rise - 0.30, z0), (x + 0.035, top + rise, z1), 0.004)
    if x1 - x0 < 4:   # 玄関の小さな天窓は奥行きの方向にも桟を入れる
        z = (z0 + z1) / 2
        metal.box((x0, top + rise - 0.12, z - 0.025), (x1, top + rise, z + 0.025), 0.004)


def glass_wall(metal, glass):
    x0, x1, top = D.GLASS
    z = D.ROOM1[2]
    n = 4
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        metal.box((x - 0.025, 0, z - 0.06), (x + 0.025, top, z + 0.06), 0.003)
    for y in (0.0, top - 0.05):
        metal.box((x0, y, z - 0.06), (x1, y + 0.05, z + 0.06), 0.003)
    glass.quad([(x0, 0, z), (x1, 0, z), (x1, top, z), (x0, top, z)], [(0, 0), (1, 0), (1, 1), (0, 1)])


def glass_reveal(plaster):
    """ガラスの開口の、壁の厚みの分の面"""
    x0, x1, top = D.GLASS
    a, b = D.ROOM1[2] - H, D.ROOM1[2] + H
    plaster.panels((x0, 0, b), -Z, Y, b - a, top, 9, 9, joint=0)
    plaster.panels((x1, 0, a), Z, Y, b - a, top, 9, 9, joint=0)
    plaster.panels((x0, top, a), X, Z, x1 - x0, b - a, 9, 9, joint=0)


def bench(leather, brass):
    x0, x1, z0, z1, h = D.BENCH
    n = 3
    w = (x1 - x0) / n
    for i in range(n):
        leather.box((x0 + i * w + 0.004, h - 0.12, z0), (x0 + (i + 1) * w - 0.004, h, z1), 0.025)
    brass.box((x0 + 0.03, h - 0.15, z0 + 0.03), (x1 - 0.03, h - 0.12, z1 - 0.03), 0.003)
    for x in (x0 + 0.12, x1 - 0.15):
        for z in (z0 + 0.05, z1 - 0.08):
            brass.box((x, 0, z), (x + 0.03, h - 0.15, z + 0.03), 0.003)


COURT = (-9.0, 10.0, -24.0, D.ROOM1[2] - H)   # ガラス越しに見える中庭（試作では眺めるだけ）


def courtyard():
    x0, x1, z0, z1 = COURT
    floor = Builder('court_floor', 'travertine_wall')
    pool = (-3.4, 1.2, -18.5, -15.4)
    floor.panels((x0, 0, z1), X, -Z, x1 - x0, z1 - z0, 1.2, 1.2, joint=0.004,
                 openings=[(pool[0] - x0, pool[1] - x0, z1 - pool[3], z1 - pool[2])])
    # 水盤の内側の縁
    px0, px1, pz0, pz1 = pool
    for origin, u, w in (((px0, -0.3, pz0), X, px1 - px0), ((px1, -0.3, pz1), -X, px1 - px0),
                         ((px0, -0.3, pz1), -Z, pz1 - pz0), ((px1, -0.3, pz0), Z, pz1 - pz0)):
        floor.panels(origin, u, Y, w, 0.3, 9, 9, joint=0)
    floor.finish()
    walls = Builder('court_walls', 'travertine_wall')
    walls.panels((x0, 0, z0), X, Y, x1 - x0, 5.6, 1.2, 0.8)
    walls.panels((x0, 0, z1), -Z, Y, z1 - z0, 5.6, 1.2, 0.8)
    walls.panels((x1, 0, z0), Z, Y, z1 - z0, 5.6, 1.2, 0.8)
    walls.box((2.0, 0, -19.6), (4.4, 0.5, -17.2), 0.02)     # オリーブの植え込みの縁
    walls.finish()
    water = Builder('court_water', 'water')
    water.panels((pool[0], -0.04, pool[3]), X, -Z, pool[1] - pool[0], pool[3] - pool[2], 99, 99, joint=0)
    water.finish()
    olive_tree((3.2, 0.5, -18.4))


def olive_tree(base):
    """幹と枝は細くなる筒、葉は小さなひし形。光は頂点の色に焼き付ける"""
    rng = random.Random(7)
    bark, leaf = Builder('olive_bark', 'bark'), Builder('olive_leaf', 'leaf')
    tips = []

    def limb(p, d, r, length, depth):
        steps = 4
        for _ in range(steps):
            d = (d + Vector((rng.uniform(-.28, .28), rng.uniform(-.08, .16), rng.uniform(-.28, .28)))).normalized()
            q = p + d * length / steps
            r2 = r * 0.88
            side = d.cross(Vector((0.3, 0.1, 1))).normalized()
            other = d.cross(side)
            n = 9 if depth < 2 else 5
            ring = [(side * math.cos(2 * math.pi * i / n) + other * math.sin(2 * math.pi * i / n)) for i in range(n)]
            for i in range(n):
                a, b = ring[i], ring[(i + 1) % n]
                bark.quad([p + a * r, p + b * r, q + b * r2, q + a * r2],
                          [(i / n, 0), ((i + 1) / n, 0), ((i + 1) / n, 1), (i / n, 1)], smooth=True)
            p, r = q, r2
            if depth >= 2:
                tips.append((p.copy(), d.copy()))
        if depth < 4:
            for _ in range(3 if depth else 4):
                spread = Vector((rng.uniform(-1, 1), rng.uniform(0.0, 0.8), rng.uniform(-1, 1)))
                limb(p, (d * 0.55 + spread * 0.8).normalized(), r * 0.68, length * rng.uniform(.62, .82), depth + 1)

    limb(Vector(base) - Vector((0, 0.05, 0)), Vector((0.08, 1, 0.05)).normalized(), 0.15, 1.25, 0)
    for p, d in tips:
        for _ in range(7):
            c = p + Vector((rng.gauss(0, .11), rng.gauss(0, .09), rng.gauss(0, .11)))
            along = (d + Vector((rng.uniform(-1, 1), rng.uniform(-.6, .8), rng.uniform(-1, 1)))).normalized()
            across = along.cross(Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))).normalized()
            ln, wd = rng.uniform(.055, .085), rng.uniform(.012, .018)
            leaf.quad([c - along * ln / 2, c + across * wd, c + along * ln / 2, c - across * wd],
                      [(0, .5), (.5, 1), (1, .5), (.5, 0)], rng.uniform(.75, 1.1))
    bark.finish(lightmap=False)['vertex_light'] = True
    leaf.finish(lightmap=False)['vertex_light'] = True


def sign(font_path):
    """玄関の正面、開口の上に掛ける真鍮の館名"""
    curve = bpy.data.curves.new('sign', 'FONT')
    curve.body = "Michan's Museum"
    if font_path:
        curve.font = bpy.data.fonts.load(str(font_path))
    curve.size, curve.align_x, curve.align_y = 0.42, 'CENTER', 'CENTER'
    curve.space_character = 1.08
    curve.extrude, curve.bevel_depth, curve.bevel_resolution, curve.resolution_u = 0.012, 0.0025, 1, 6
    tmp = bpy.data.objects.new('sign_curve', curve)
    bpy.context.scene.collection.objects.link(tmp)
    mesh = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp)
    obj = bpy.data.objects.new('sign', mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.rotation_euler = (math.pi / 2, 0, 0)
    obj.location = web((0, 3.72, D.ENTRANCE[2] + H + 0.035))
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if not mesh.uv_layers:
        mesh.uv_layers.new(name='UVMap')
    mesh.uv_layers[0].name = 'UVMap'
    obj['material'], obj['lightmap'] = 'brass', True
    unwrap_for_light(obj)


def build(font_path=None):
    hall = (*D.HALL_DOOR, 0, D.DOOR_H)
    michan = (*D.MICHAN_DOOR, 0, D.DOOR_H)
    front = (*D.FRONT_DOOR, 0, D.DOOR_H)
    room_shell('entrance', D.ENTRANCE, {'n': [hall], 'w': [michan], 's': [front]}, D.ENTRANCE_SKYLIGHT)
    room_shell('room1', D.ROOM1, {'s': [hall], 'n': [(D.GLASS[0], D.GLASS[1], 0, D.GLASS[2])]}, D.ROOM1_SKYLIGHT)
    room_shell('michan', D.MICHAN, {'e': [michan]}, wall='plaster', floor='oak_floor')

    wood, brass, metal = Builder('wood', 'oak'), Builder('brass', 'brass'), Builder('metal', 'dark_metal')
    leather, glass, reveal = Builder('leather', 'leather'), Builder('glass', 'glass'), Builder('reveal', 'plaster')
    door_lining(wood, 'x', D.ENTRANCE[2], D.HALL_DOOR, D.DOOR_H)
    door_lining(wood, 'z', D.ENTRANCE[0], D.MICHAN_DOOR, D.DOOR_H)
    door_lining(wood, 'x', D.ENTRANCE[3], D.FRONT_DOOR, D.DOOR_H)
    front_door(wood, brass)
    skylight_fins(metal, D.ROOM1_SKYLIGHT, D.ROOM1[4])
    skylight_fins(metal, D.ENTRANCE_SKYLIGHT, D.ENTRANCE[4])
    glass_wall(metal, glass)
    glass_reveal(reveal)
    bench(leather, brass)
    for b in (wood, brass, metal, leather, reveal):
        b.finish()
    glass.finish(lightmap=False)
    sign(font_path)
    courtyard()
