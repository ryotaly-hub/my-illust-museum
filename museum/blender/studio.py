"""みっちゃんの間の南の壁ぎわに置く、アトリエの備品。

動かない物なので、色・光・影・つやを 1 枚の画像に丸ごと焼き付ける（bake.py の paint）。ブラウザは画像を貼るだけ。
座標は、壁に向かって立った人から見た (u 右, v 上, w 手前)。原点は左の隅の床。単位はメートル。
"""
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

import dims as D
import images
import materials

ART = materials.HERE / 'art'          # 画像生成で作った、絵・パレット・敷布
STUFF = materials.TEX / 'studio'      # Poly Haven の素材
BASE = Matrix(((-1, 0, 0, D.MICHAN[1] - D.H), (0, 0, 1, D.H - D.MICHAN[3]), (0, 1, 0, 0), (0, 0, 0, 1)))

WHITE, BLACK = (0.80, 0.79, 0.76), (0.03, 0.03, 0.03)
TEAL, AQUA, OCHRE, CORAL = (0.01, 0.16, 0.18), (0.25, 0.50, 0.50), (0.56, 0.27, 0.05), (0.75, 0.14, 0.10)
NAVY, GREEN, RED, UMBER = (0.012, 0.03, 0.12), (0.07, 0.16, 0.05), (0.42, 0.02, 0.02), (0.10, 0.05, 0.025)
YELLOW, GREY, CREAM, PINK = (0.74, 0.45, 0.04), (0.30, 0.31, 0.32), (0.70, 0.62, 0.46), (0.66, 0.28, 0.30)
PAINTS = [TEAL, OCHRE, CORAL, NAVY, WHITE, GREEN, AQUA, RED, YELLOW, UMBER, PINK]


def at(u, w, v=0.0, turn=0.0, lean=0.0, roll=0.0):
    """置く場所。turn … 上から見た回転、lean … 奥へ倒す角度、roll … 正面から見た傾き（度）"""
    r = math.radians
    return (BASE @ Matrix.Translation((u, v, w)) @ Matrix.Rotation(r(turn), 4, 'Y')
            @ Matrix.Rotation(r(-lean), 4, 'X') @ Matrix.Rotation(r(roll), 4, 'Z'))


def lying(u, w, v, turn=0.0):
    """y 軸に沿って作った物を、横に寝かせる"""
    return at(u, w, v, turn) @ Matrix.Rotation(math.pi / 2, 4, 'X')


class Kit:
    """色と質感のちがう面を 1 つの物にまとめる。UV は 1m = 1 目盛り。weight … 画像の中で割り当てる細かさ"""

    def __init__(self, name):
        self.name, self.weight, self.mats = name, 1.0, []
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        self.tint = self.bm.loops.layers.float_color.new('Color')
        self.fine = self.bm.faces.layers.float.new('fine')
        self.rng = random.Random(name)

    def _dress(self, face, uvs, mat, tint, smooth=False):
        if mat not in self.mats:
            self.mats.append(mat)
        face.material_index, face.smooth, face[self.fine] = self.mats.index(mat), smooth, self.weight
        for loop, uv in zip(face.loops, uvs):
            loop[self.uv].uv = uv
            loop[self.tint] = (*tint, 1)

    def poly(self, m, pts, mat, tint=(1, 1, 1), uvs=None):
        face = self.bm.faces.new([self.bm.verts.new(m @ Vector(p)) for p in pts])
        self._dress(face, uvs or [p[:2] for p in pts], mat, tint)

    def box(self, m, lo, hi, mat, tint=(1, 1, 1), grain=None, skip=()):
        """grain … 木目の向き（0 1 2。なければ長い辺）。skip … 作らない面（軸, 0 か 1）。角の丸みは質感のほうで付ける"""
        lo, hi = Vector(lo), Vector(hi)
        size = hi - lo
        axis = max(range(3), key=lambda i: size[i]) if grain is None else grain
        off = self.rng.random() * 3, self.rng.random() * 3
        for n in range(3):
            a, b = (n + 1) % 3, (n + 2) % 3
            for side in (0, 1):
                if (n, side) in skip:
                    continue
                pts = []
                for i, j in ((0, 0), (1, 0), (1, 1), (0, 1))[::1 if side else -1]:
                    p = [0.0] * 3
                    p[n], p[a], p[b] = (lo, hi)[side][n], (lo, hi)[i][a], (lo, hi)[j][b]
                    pts.append(p)
                along, across = (axis, 3 - n - axis) if axis != n else (a, b)
                self.poly(m, pts, mat, tint, [(p[across] + off[0], p[along] + off[1]) for p in pts])

    def lathe(self, m, profile, mat, tint=(1, 1, 1), sides=16, squash=None):
        """(半径, 高さ[, 質感, 色]) を y 軸のまわりに回す。質感と色は、その点から次の点までに使う"""
        rings, length = [], 0.0
        for k, p in enumerate(profile):
            r, y = p[:2]
            sx, sz = squash[k] if squash else (1, 1)
            count = sides if r > 1e-6 else 1
            rings.append([self.bm.verts.new(m @ Vector((r * sx * math.sin(2 * math.pi * i / sides), y, r * sz * math.cos(2 * math.pi * i / sides))))
                          for i in range(count)])
        off = self.rng.random() * 3
        for k in range(len(profile) - 1):
            (r0, y0), (r1, y1) = profile[k][:2], profile[k + 1][:2]
            use, color = profile[k][2:] if len(profile[k]) > 2 else (mat, tint)
            step, around = math.hypot(r1 - r0, y1 - y0), 2 * math.pi * max(r0, r1) / sides
            a, b = rings[k], rings[k + 1]
            for i in range(sides):
                j = (i + 1) % sides
                quad = [(a[i % len(a)], i, 0), (a[j % len(a)], i + 1, 0), (b[j % len(b)], i + 1, 1), (b[i % len(b)], i, 1)]
                quad = [q for n, q in enumerate(quad) if q[0] not in [x[0] for x in quad[:n]]]
                face = self.bm.faces.new([q[0] for q in quad])
                self._dress(face, [(q[1] * around + off, length + q[2] * step) for q in quad], use, color, smooth=True)
            length += step
        for k in range(1, len(profile) - 1):   # 折れ曲がりのきつい所は、角を立てる
            p, q, r = (Vector(profile[k + d][:2]) for d in (-1, 0, 1))
            if (q - p).angle(r - q, 0) > math.radians(38) and len(rings[k]) > 1:
                for i in range(sides):
                    self.bm.edges.get((rings[k][i], rings[k][(i + 1) % sides])).smooth = False

    def finish(self, mats):
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for m in self.mats:
            mesh.materials.append(mats[m])
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


# ---- 質感 ----

def _splats():
    """敷布の写真から、絵の具の飛び散りだけを抜き出す（色と、その濃さ）"""
    img = images.load(ART / 'cloth.webp', 1024)
    f = np.fft.fftfreq(1024)
    soft = np.exp(-2 * (np.pi * 70) ** 2 * (f[:, None] ** 2 + f[None, :] ** 2))
    base = np.stack([np.fft.ifft2(np.fft.fft2(img[:, :, c]) * soft).real for c in range(3)], axis=2)
    far = np.abs(img - base).max(axis=2)
    t = np.clip((far - 0.16) / 0.12, 0, 1)
    path = materials.WORK / 'studio_splat.webp'
    return images.save_webp(img, path, 90), images.save_webp(np.repeat((t * t * (3 - 2 * t))[..., None], 3, axis=2), materials.WORK / 'studio_splat_mask.webp', 90)


def make_materials():
    splat, mask = _splats()
    mats = {}

    def make(name, image=None, metres=1.0, tone=None, grey=False, gamma=1.0, rough=0.5, metallic=0.0, bump=0.0, bevel=0.0, dirt=0.0, dirt_scale=1.3, grain=False, extra=None):
        mat, nodes, links, bsdf = materials.principled(f'studio_{name}')
        tint = nodes.new('ShaderNodeVertexColor')
        tint.layer_name = 'Color'
        uv = nodes.new('ShaderNodeUVMap')
        uv.uv_map = 'UVMap'

        def picture(img, scale, data=False):
            node = nodes.new('ShaderNodeTexImage')
            node.image = img
            img.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
            size = nodes.new('ShaderNodeMapping')
            size.inputs['Scale'].default_value = (1 / scale,) * 3
            if grain and not data and img is not splat:   # 板の写真は木目が横向きなので、縦にする
                size.inputs['Rotation'].default_value = (0, 0, math.pi / 2)
            links.new(uv.outputs[0], size.inputs[0])
            links.new(size.outputs[0], node.inputs[0])
            return node.outputs[0]

        def mix(a, b, kind='MULTIPLY', factor=1.0):
            node = nodes.new('ShaderNodeMix')
            node.data_type, node.blend_type = 'RGBA', kind
            for socket, value in ((node.inputs[0], factor), (node.inputs[6], a), (node.inputs[7], b)):
                if isinstance(value, bpy.types.NodeSocket):
                    links.new(value, socket)
                else:
                    socket.default_value = value
            return node.outputs[2]

        color, height = tint.outputs[0], None
        if image:
            photo = height = picture(bpy.data.images.load(str(image)), metres)
            if tone:   # 写真の平均の色を tone に合わせる。gamma が大きいほど、むらが強く出る
                mean = images.to_linear(images.load(image, 256)).reshape(-1, 3)
                if grey:
                    mean = np.repeat(mean @ [[0.2126], [0.7152], [0.0722]], 3, axis=1)
                    flat = nodes.new('ShaderNodeRGBToBW')
                    links.new(photo, flat.inputs[0])
                    photo = flat.outputs[0]
                curve = nodes.new('ShaderNodeGamma')
                curve.inputs[1].default_value = gamma
                links.new(photo, curve.inputs[0])
                photo = mix(curve.outputs[0], (*(np.array(tone) / (mean ** gamma).mean(axis=0)), 1))
            color = mix(photo, color)
        if dirt:
            color = mix(color, picture(splat, dirt_scale), 'MIX', mix((0, 0, 0, 1), picture(mask, dirt_scale, True), 'MIX', dirt))
        links.new(color, bsdf.inputs['Base Color'])
        bsdf.inputs['Roughness'].default_value, bsdf.inputs['Metallic'].default_value = rough, metallic
        if bevel or bump:
            edge = nodes.new('ShaderNodeBevel')
            edge.samples, edge.inputs[0].default_value = 6, bevel or 0.0005
            normal = edge.outputs[0]
            if bump and height:
                relief = nodes.new('ShaderNodeBump')
                relief.inputs['Strength'].default_value, relief.inputs['Distance'].default_value = 1.0, bump
                links.new(height, relief.inputs['Height'])
                links.new(normal, relief.inputs['Normal'])
                normal = relief.outputs[0]
            links.new(normal, bsdf.inputs['Normal'])
        if extra:
            extra(mat, nodes, links, bsdf, uv)
        mats[name] = mat

    make('pine', STUFF / 'olive_veneer_diff.jpg', 0.7, (0.60, 0.42, 0.235), gamma=1.5, rough=0.6, bump=0.0006, bevel=0.0025, grain=True)
    make('beech', STUFF / 'cherry_veneer_diff.jpg', 0.6, (0.44, 0.245, 0.105), gamma=1.7, rough=0.40, bump=0.0006, bevel=0.003, dirt=0.6, dirt_scale=0.9, grain=True)
    make('drawer', STUFF / 'cherry_veneer_diff.jpg', 0.6, (0.20, 0.068, 0.028), gamma=1.8, rough=0.36, bump=0.0005, bevel=0.003, grain=True)
    make('planks', STUFF / 'raw_wooden_floor_01_diff.jpg', 2.0, (0.33, 0.235, 0.155), gamma=1.1, rough=0.72, bump=0.003, bevel=0.004, dirt=0.95, dirt_scale=0.9, grain=True)
    make('timber', STUFF / 'brown_planks_09_diff.jpg', 2.4, (0.29, 0.19, 0.11), rough=0.8, bump=0.002, bevel=0.003, grain=True)
    make('linen', STUFF / 'rough_linen_diff.jpg', 0.42, (0.45, 0.39, 0.31), grey=True, gamma=1.5, rough=0.95, bump=0.0004)
    make('primed', STUFF / 'rough_linen_diff.jpg', 0.42, (0.70, 0.68, 0.63), grey=True, gamma=0.5, rough=0.8, bump=0.0003, bevel=0.004)
    make('iron', STUFF / 'metal_plate_02_diff.jpg', 1.0, (0.05, 0.052, 0.058), rough=0.42, metallic=0.4, bump=0.0004, bevel=0.0025)
    make('steel', None, rough=0.28, metallic=1.0, bevel=0.001)
    make('paint', None, rough=0.22)
    make('plastic', None, rough=0.36, dirt=0.85, dirt_scale=0.55)
    make('gloss', None, rough=0.2, bevel=0.0008)
    make('paper', None, rough=0.85)
    make('bristle', None, rough=0.7)
    # UV が 0〜1 の、1 枚の写真を貼る物
    make('painting', ART / 'painting.webp', 1.0, rough=0.42, bump=0.0016)
    make('palette', ART / 'palette.webp', 1.0, rough=0.32, bump=0.0022)
    make('cloth', ART / 'cloth.webp', 1.0, (0.40, 0.365, 0.315), rough=0.95, bump=0.004)

    def spiral(mat, nodes, links, bsdf, uv):
        """巻いた紙の小口。UV の v が中心からの距離"""
        split, wave, ramp = nodes.new('ShaderNodeSeparateXYZ'), nodes.new('ShaderNodeMath'), nodes.new('ShaderNodeValToRGB')
        links.new(uv.outputs[0], split.inputs[0])
        wave.operation, wave.inputs[1].default_value = 'PINGPONG', 0.0021
        links.new(split.outputs[1], wave.inputs[0])
        links.new(wave.outputs[0], ramp.inputs[0])
        ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (0.08, 0.065, 0.05, 1), (0.74, 0.70, 0.62, 1)
        ramp.color_ramp.elements[1].position = 0.0011
        links.new(ramp.outputs[0], bsdf.inputs['Base Color'])
    make('spiral', None, rough=0.9, extra=spiral)

    # 薄いガラス。影は落とさず、斜めから見た所だけが強く映り込む。
    # 素通し（Transparent）は焼き付けると真っ黒になるので、ほとんど曲がらない屈折で代わりにする
    mat, nodes, links, bsdf = materials.principled('studio_glass')
    clear, shine, slant, curve, both, ray, hole, final = (nodes.new(f'ShaderNode{n}') for n in (
        'BsdfRefraction', 'BsdfGlossy', 'LayerWeight', 'MapRange', 'MixShader', 'LightPath', 'BsdfTransparent', 'MixShader'))
    clear.inputs['Color'].default_value = (0.92, 0.95, 0.93, 1)
    clear.inputs['Roughness'].default_value, clear.inputs['IOR'].default_value = 0.0, 1.03
    shine.inputs['Roughness'].default_value = 0.04
    curve.interpolation_type = 'SMOOTHERSTEP'
    curve.inputs['From Min'].default_value, curve.inputs['To Min'].default_value, curve.inputs['To Max'].default_value = 0.45, 0.05, 0.55
    for a, b in ((slant.outputs['Facing'], curve.inputs[0]), (curve.outputs[0], both.inputs[0]), (clear.outputs[0], both.inputs[1]), (shine.outputs[0], both.inputs[2]),
                 (ray.outputs['Is Shadow Ray'], final.inputs[0]), (both.outputs[0], final.inputs[1]), (hole.outputs[0], final.inputs[2])):
        links.new(a, b)
    links.new(final.outputs[0], next(n for n in nodes if n.type == 'OUTPUT_MATERIAL').inputs[0])
    mats['glass'] = mat
    return mats


# ---- 備品 ----

def canvas_back(k, m, w, h, t=0.036, cross=(1, 1)):
    """裏返して立てかけたキャンバス。木枠、折り返した布、留め金、角のくさび。m は下の辺の真ん中"""
    b, fold, deep = 0.048, 0.017, 0.024
    x0, x1 = -w / 2, w / 2
    k.box(m, (x0, 0, 0), (x1, h, t - 0.0015), 'primed', skip=[(2, 1)])
    face = t
    # 折り返した布の縁と、その内側の木枠（角は 45 度で突き合わせる）
    for d0, d1, z, mat in ((0, fold, face - 0.0015, 'primed'), (fold, b, face, 'pine')):
        a, c = [(x0 + d, d, x1 - d, h - d) for d in (d0, d1)]
        for p, q, r, s in (((a[0], a[1]), (a[2], a[1]), (c[2], c[1]), (c[0], c[1])), ((a[2], a[3]), (a[0], a[3]), (c[0], c[3]), (c[2], c[3])),
                           ((a[0], a[3]), (a[0], a[1]), (c[0], c[1]), (c[0], c[3])), ((a[2], a[1]), (a[2], a[3]), (c[2], c[3]), (c[2], c[1]))):
            upright = abs(p[0] - q[0]) < 1e-6
            off = k.rng.random() * 3
            k.poly(m, [(*v, z) for v in (p, q, r, s)], mat, uvs=[((v[0], v[1] + off) if upright else (v[1], v[0] + off)) for v in (p, q, r, s)])
    a, c, z0 = (x0 + b, b), (x1 - b, h - b), face - deep
    for p, q in (((a[0], a[1]), (c[0], a[1])), ((c[0], a[1]), (c[0], c[1])), ((c[0], c[1]), (a[0], c[1])), ((a[0], c[1]), (a[0], a[1]))):
        n = math.dist(p, q)
        off = k.rng.random() * 3
        k.poly(m, [(*p, face), (*q, face), (*q, z0), (*p, z0)], 'pine', uvs=[(0, off), (0, off + n), (deep, off + n), (deep, off)])
    k.poly(m, [(a[0], a[1], z0), (c[0], a[1], z0), (c[0], c[1], z0), (a[0], c[1], z0)], 'linen')
    for i in range(cross[0]):
        x = a[0] + (c[0] - a[0]) * (i + 1) / (cross[0] + 1)
        k.box(m, (x - 0.022, a[1], z0 + 0.004), (x + 0.022, c[1], face - 0.004), 'pine')
    for i in range(cross[1]):
        y = a[1] + (c[1] - a[1]) * (i + 1) / (cross[1] + 1)
        k.box(m, (a[0], y - 0.022, z0 + 0.003), (c[0], y + 0.022, face - 0.006), 'pine')
    for sx, sy in ((1, 1), (-1, 1), (1, -1), (-1, -1)):   # 角を締めるくさび
        x, y = (a[0] if sx > 0 else c[0]), (a[1] if sy > 0 else c[1])
        pts = [(x, y, face - 0.008), (x + sx * 0.034, y, face - 0.008), (x, y + sy * 0.03, face - 0.008)]
        k.poly(m, pts if sx * sy > 0 else pts[::-1], 'timber')
    for x0_, y0_, x1_, y1_ in ((x0, 0.008, x1, 0.008), (x0, h - 0.008, x1, h - 0.008), (x0 + 0.008, 0, x0 + 0.008, h), (x1 - 0.008, 0, x1 - 0.008, h)):
        n = int(math.dist((x0_, y0_), (x1_, y1_)) / 0.13)
        for i in range(n):
            f = (i + 0.5 + k.rng.uniform(-0.12, 0.12)) / n
            x, y, flat = x0_ + (x1_ - x0_) * f, y0_ + (y1_ - y0_) * f, y0_ == y1_
            dx, dy = (0.006, 0.0009) if flat else (0.0009, 0.006)
            k.poly(m, [(x - dx, y - dy, face), (x + dx, y - dy, face), (x + dx, y + dy, face), (x - dx, y + dy, face)], 'steel', (0.5, 0.5, 0.5))


def easel(k, m):
    """大きなアトリエ用のイーゼルと、描きかけの絵"""
    for x in (-0.29, 0.29):
        k.box(m, (x - 0.028, 0.05, -0.30), (x + 0.028, 0.115, 0.36), 'beech')
        for z in (-0.25, 0.31):
            k.lathe(m @ Matrix.Translation((x - 0.012, 0.025, z)) @ Matrix.Rotation(-math.pi / 2, 4, 'Z'), [(0, 0), (0.025, 0), (0.025, 0.024), (0, 0.024)], 'gloss', BLACK, 12)
    k.box(m, (-0.262, 0.056, 0.25), (0.262, 0.108, 0.29), 'beech')
    k.box(m, (-0.262, 0.056, -0.24), (0.262, 0.108, -0.20), 'beech')
    up = m @ Matrix.Translation((0, 0.115, 0.10)) @ Matrix.Rotation(math.radians(-5), 4, 'X')
    for x in (-0.262, 0.262):
        k.box(up, (x - 0.026, -0.02, -0.02), (x + 0.026, 1.72, 0.022), 'beech')
        k.box(m, (x - 0.02, 0.11, -0.22), (x + 0.02, 0.15, 0.10), 'beech')
    for y in (0.22, 0.62, 1.52):
        k.box(up, (-0.236, y, -0.014), (0.236, y + 0.055, 0.014), 'beech')
    k.box(up, (-0.038, 0.10, 0.018), (0.038, 2.32, 0.046), 'beech')            # 真ん中の柱
    k.box(up, (-0.006, 0.30, 0.0462), (0.006, 0.70, 0.0466), 'steel', (0.06, 0.06, 0.06))
    for i in range(9):
        k.box(up, (-0.005, 0.32 + i * 0.045, 0.0466), (0.005, 0.328 + i * 0.045, 0.049), 'steel', (0.6, 0.55, 0.45))
    # 絵を載せる棚と引き出し
    k.box(up, (-0.31, 0.705, 0.02), (0.31, 0.735, 0.15), 'beech')
    k.box(up, (-0.27, 0.60, 0.03), (0.27, 0.70, 0.135), 'drawer')
    k.box(up, (-0.31, 0.575, 0.02), (0.31, 0.60, 0.15), 'beech')
    for x in (-0.08, 0.08):
        k.lathe(up @ Matrix.Translation((x, 0.65, 0.135)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), [(0.004, 0), (0.004, 0.01), (0.011, 0.014), (0.009, 0.022), (0, 0.024)], 'steel', (0.42, 0.33, 0.2), 10)
    # 上から押さえる金具
    top = 0.735 + 0.88
    k.box(up, (-0.055, top + 0.012, 0.046), (0.055, top + 0.16, 0.064), 'beech')
    k.box(up, (-0.085, top, 0.046), (0.085, top + 0.022, 0.12), 'beech')
    k.lathe(up @ Matrix.Translation((0, top + 0.10, 0.064)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), [(0.007, 0), (0.007, 0.018), (0.022, 0.02), (0.022, 0.034), (0, 0.036)], 'gloss', BLACK, 12)
    # 絵
    old, k.weight = k.weight, 1.7
    w, h, z0, z1 = 1.10, 0.88, 0.058, 0.096
    y0 = 0.736
    k.box(up, (-w / 2, y0, z0), (w / 2, y0 + h, z1), 'primed', (0.92, 0.92, 0.9))
    k.poly(up, [(-w / 2, y0, z1 + 0.0004), (w / 2, y0, z1 + 0.0004), (w / 2, y0 + h, z1 + 0.0004), (-w / 2, y0 + h, z1 + 0.0004)], 'painting', uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
    k.weight = old
    return up


def table(k, m, w=1.18, d=0.52, h=0.56):
    """板を渡しただけの、低い作業台"""
    z = -d / 2
    for i, wide in enumerate((0.135, 0.12, 0.14, 0.119)):
        out = k.rng.uniform(-0.02, 0.02)
        k.box(m, (-w / 2 + out, h - 0.034, z), (w / 2 + out, h + k.rng.uniform(-0.001, 0.001), z + wide - 0.005), 'planks')
        z += wide
    for x in (-w / 2 + 0.17, w / 2 - 0.17):
        k.box(m, (x - 0.03, h - 0.10, -d / 2 + 0.03), (x + 0.03, h - 0.034, d / 2 - 0.03), 'timber')
        for s in (-1, 1):
            leg = m @ Matrix.Translation((x + (0.0 if s > 0 else 0.0), h - 0.04, s * (d / 2 - 0.09))) @ Matrix.Rotation(math.radians(-s * 13), 4, 'X') @ Matrix.Rotation(math.radians(5 if x > 0 else -5), 4, 'Z')
            k.box(leg, (-0.026, -h / math.cos(math.radians(13)) + 0.04, -0.021), (0.026, 0, 0.021), 'timber')
        k.box(m, (x - 0.012, 0.18, -d / 2 + 0.01), (x + 0.012, 0.225, d / 2 - 0.01), 'timber')


def shelf(k, m, w=1.14, d=0.42, heights=(0.12, 0.60, 1.03, 1.44, 1.84)):
    """穴の並んだ L 字の鉄骨と、鉄の棚板"""
    top = heights[-1] + 0.02
    for sx in (-1, 1):
        for sz in (-1, 1):
            x, z = sx * w / 2, sz * d / 2
            k.box(m, (min(x, x - sx * 0.038), 0.07, z - 0.002), (max(x, x - sx * 0.038), top, z + 0.002), 'iron')
            k.box(m, (x - 0.002, 0.07, min(z, z - sz * 0.038)), (x + 0.002, top, max(z, z - sz * 0.038)), 'iron')
            if sz > 0:
                for i in range(int((top - 0.1) / 0.05)):
                    y, cx = 0.11 + i * 0.05, x - sx * 0.022
                    k.poly(m, [(cx - 0.004, y, z + 0.0024), (cx + 0.004, y, z + 0.0024), (cx + 0.004, y + 0.018, z + 0.0024), (cx - 0.004, y + 0.018, z + 0.0024)], 'gloss', (0.004, 0.004, 0.004))
            k.lathe(m @ Matrix.Translation((x - sx * 0.02 - 0.011, 0.032, z - sz * 0.02)) @ Matrix.Rotation(-math.pi / 2, 4, 'Z'), [(0, 0), (0.032, 0), (0.032, 0.022), (0, 0.022)], 'gloss', (0.05, 0.05, 0.05), 14)
            k.box(m, (x - sx * 0.02 - 0.016, 0.03, z - sz * 0.02 - 0.016), (x - sx * 0.02 + 0.016, 0.075, z - sz * 0.02 + 0.016), 'steel', (0.35, 0.35, 0.35))
    for y in heights:
        k.box(m, (-w / 2 + 0.003, y - 0.035, -d / 2 + 0.003), (w / 2 - 0.003, y, d / 2 - 0.003), 'iron')
    return heights


def jar(k, m, r, h, fill, color, lid=None, sides=12):
    """ガラスのびん。中身は塗料か、筆を洗った水"""
    n, top = r * 0.80, h * fill
    glass = [(r * 0.97, 0.0), (r, h * 0.76), (n, h * 0.87), (n, h)]
    k.lathe(m, glass if lid else [*glass, (n - 0.003, h), (r - 0.004, min(top, h * 0.75))], 'glass', (1, 1, 1), sides)
    k.lathe(m, [(r * 0.84, 0.004), (r - 0.004, 0.012), (r - 0.004, top), (0, top - 0.002)], 'paint', color, sides)
    if lid:
        k.lathe(m, [(n + 0.004, h * 0.87), (n + 0.003, h + 0.004), (0, h + 0.006)], 'gloss', lid, sides)


def tub(k, m, r, h, color, lid=True, sides=12):
    """白い樹脂の容器。ふたか、口まで入った塗料が見える"""
    if lid:
        k.lathe(m, [(r * 0.9, 0), (r * 0.98, h * 0.9, 'plastic', color), (r * 1.03, h * 0.905, 'plastic', color), (r * 1.02, h, 'plastic', color), (0, h - 0.002)], 'plastic', WHITE, sides)
    else:
        k.lathe(m, [(r * 0.9, 0), (r, h), (r * 0.94, h), (r * 0.93, h * 0.82, 'paint', color), (0, h * 0.81)], 'plastic', WHITE, sides)


def bottle(k, m, r, h, body, cap, sides=9):
    k.lathe(m, [(r * 0.98, 0), (r, h * 0.66), (r * 0.84, h * 0.76), (r * 0.44, h * 0.83, 'gloss', cap), (r * 0.44, h * 0.92, 'gloss', cap), (r * 0.12, h, 'gloss', cap), (0, h)], 'plastic', body, sides)


def tube(k, m, color, size=1.0, used=0.4):
    """絵の具のチューブ。尻のほうを、使った分だけつぶして平たくする。y の先がふた"""
    s = size
    rows = [(0.017, 0.0, 'steel', (0.62, 0.62, 0.62), 1.15, 0.06), (0.017, 0.012 * s, 'paper', color, 1.12, 0.10), (0.017, 0.035 * s, 'paper', WHITE, 1.08, 1 - used),
            (0.017, 0.085 * s, 'paper', color, 1.0, 0.95), (0.017, 0.098 * s, 'steel', (0.66, 0.66, 0.66), 1.0, 1.0), (0.0095, 0.104 * s, 'gloss', BLACK, 1, 1),
            (0.009, 0.122 * s, 'gloss', BLACK, 1, 1), (0, 0.122 * s, 'gloss', BLACK, 1, 1)]
    k.lathe(m, [r[:4] for r in rows], 'paper', sides=7, squash=[r[4:] for r in rows])


def brush(k, m, length, r, color, tip, flat=1.0):
    """筆。y の先が穂先"""
    f = length * 0.72
    rows = [(r * 0.5, 0.0), (r, f * 0.62), (r * 0.72, f, 'steel', (0.72, 0.70, 0.66)), (r * 0.98, f + length * 0.14, 'bristle', (0.22, 0.12, 0.05)),
            (r * 1.08, f + length * 0.19, 'bristle', tip), (0, length)]
    k.lathe(m, rows, 'gloss', color, 5, [(1, 1)] * 3 + [(1.25 * flat, 1 / flat)] * 2 + [(1, 1)])


def pen(k, m, color):
    """みっちゃんの好きなサインペン"""
    k.lathe(m, [(0, 0), (0.0085, 0.0), (0.0085, 0.008, 'gloss', (0.86, 0.86, 0.85)), (0.0085, 0.09), (0.0098, 0.09), (0.0092, 0.138), (0, 0.142)], 'gloss', color, 8)


def bouquet(k, m, r, base, count, make):
    """びんに挿した筆やペン。底で交わり、口のふちにもたれる"""
    for i in range(count):
        a = 2 * math.pi * (i + k.rng.uniform(-0.3, 0.3)) / count
        make(m @ Matrix.Translation((math.cos(a) * r * -0.35, base, math.sin(a) * r * -0.35)) @ Matrix.Rotation(a, 4, 'Y').inverted()
             @ Matrix.Rotation(-k.rng.uniform(0.10, 0.24), 4, 'Z') @ Matrix.Rotation(k.rng.random() * 6, 4, 'Y'), i)


def roll(k, m, r, length, mat='paper', tint=CREAM, sides=12):
    k.lathe(m, [(0, 0, 'spiral', (1, 1, 1)), (r, 0), (r, length, 'spiral', (1, 1, 1)), (0, length)], mat, tint, sides)


def book(k, m, w, h, t, cover):
    k.box(m, (-w / 2, 0, -h / 2), (w / 2, 0.003, h / 2), 'gloss', cover)
    k.box(m, (-w / 2 + 0.003, 0.003, -h / 2 + 0.003), (w / 2 - 0.003, t - 0.003, h / 2 - 0.003), 'paper', CREAM)
    k.box(m, (-w / 2, t - 0.003, -h / 2), (w / 2, t, h / 2), 'gloss', cover)


def cloth(k, m, w, d, folds, mat='cloth', nx=11, nz=6, tint=(1, 1, 1), heap=0.0):
    """床や台に広げた布。ふちを少しゆがませ、しわを付ける。heap … 真ん中へ寄せて、くしゃっと盛り上げる高さ"""
    rng, grid = k.rng, []
    waves = [(rng.uniform(-34, 34) / w, rng.uniform(11, 34) / w, rng.random() * 6) for _ in range(4)]
    for j in range(nz + 1):
        for i in range(nx + 1):
            x, z = (i / nx - 0.5) * w, (j / nz - 0.5) * d
            edge = i in (0, nx) or j in (0, nz)
            y = 0.002 if edge else 0.003 + folds * max(0, sum(math.sin(a * x + b * z + c) for a, b, c in waves) / 2.2)
            if heap:
                near = max(0, 1 - (2 * x / w) ** 2) * max(0, 1 - (2 * z / d) ** 2)
                ridge = abs(sum(math.sin(a * x + b * z + c) for a, b, c in waves)) / 2
                y += heap * (0.25 * near + near ** 0.5 * ridge)
                x, z = x * (1 - 0.35 * ridge * (1 - near)), z * (1 - 0.35 * ridge * (1 - near))
            e = 0.02 * w if edge else 0
            grid.append((x + rng.uniform(-e, e), y, z + rng.uniform(-e, e)))
    verts = [k.bm.verts.new(m @ Vector(p)) for p in grid]
    for j in range(nz):
        for i in range(nx):
            q = [j * (nx + 1) + i, (j + 1) * (nx + 1) + i, (j + 1) * (nx + 1) + i + 1, j * (nx + 1) + i + 1]
            k._dress(k.bm.faces.new([verts[n] for n in q]), [((n % (nx + 1)) / nx, 1 - (n // (nx + 1)) / nz) for n in q], mat, tint, smooth=True)


def ready_made(name, m, size, tris, weight=1.0, only=None):
    """Poly Haven の物。size … 高さ（m）。tris まで粗くする"""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(STUFF / name / f'{name}.gltf'))
    new = [o for o in bpy.data.objects if o not in before]
    parts = [o for o in new if o.type == 'MESH' and (only is None or any(o.name.startswith(x) for x in only))]
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obj = parts[0]
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    if len(parts) > 1:
        bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o not in parts:
            bpy.data.objects.remove(o)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)   # 質感の継ぎ目で離れていると、粗くしたときに破れる
    bm.to_mesh(obj.data)
    bm.free()
    count = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    if count > tris:
        mod = obj.modifiers.new('fewer', 'DECIMATE')
        mod.ratio = tris / count
        bpy.ops.object.modifier_apply(modifier=mod.name)
    co = np.array([v.co for v in obj.data.vertices])
    lo, hi = co.min(axis=0), co.max(axis=0)
    s = size / (hi[2] - lo[2])
    obj.data.transform(m @ Matrix.Rotation(-math.pi / 2, 4, 'X') @ Matrix.Scale(s, 4) @ Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
    obj.data.uv_layers[0].name = 'UVMap'
    for a in [a.name for a in obj.data.color_attributes]:
        obj.data.color_attributes.remove(obj.data.color_attributes[a])
    obj.data.attributes.new('fine', 'FLOAT', 'FACE').data.foreach_set('value', np.full(len(obj.data.polygons), weight, np.float32))
    return obj


def build():
    """備品を並べる。[大きい物, こまごました物] を返す"""
    mats = make_materials()
    big, small, extra = Kit('studio'), Kit('studio_small'), []
    rng = random.Random(28)

    # 奥の列：立てかけたキャンバス
    big.weight = 0.9
    canvas_back(big, at(1.36, 0.235, 0, 0, 7), 1.72, 1.50)
    canvas_back(big, at(1.66, 0.40, 0, -2, 8), 1.24, 1.02)
    canvas_back(big, at(3.72, 0.225, 0, 0, 8), 1.16, 1.36)
    canvas_back(big, at(3.40, 0.33, 0, 3, 9), 0.72, 0.60, cross=(1, 0))
    # 左の壁ぎわ：小さなキャンバス
    for w, wide, tall, lean, push in ((0.62, 0.52, 0.74, 9, 0.12), (1.02, 0.50, 0.58, 12, 0.13), (1.42, 0.44, 0.46, 13, 0.11)):
        canvas_back(big, at(push + 0.012, w, 0, 90 - (w * 3), lean), wide, tall, cross=(0, 1) if tall > 0.6 else (0, 0))
    # 左の隅：長い角材と、巻いたキャンバス
    big.weight = 0.7
    big.box(at(0.10, 0.10, 0, 20, 3, 1.5), (-0.022, 0, -0.045), (0.022, 2.42, 0.045), 'pine')
    big.box(at(0.20, 0.12, 0, -14, 3, 3), (-0.045, 0, -0.012), (0.045, 2.15, 0.012), 'timber')
    roll(big, at(0.33, 0.17, 0, 0, 4, 4), 0.042, 1.95, 'linen', (1, 1, 1), 16)
    roll(big, at(0.23, 0.27, 0, 0, 5, 3), 0.034, 1.66, 'primed', (1, 1, 1), 16)
    roll(big, at(0.43, 0.24, 0, 0, 5, 5), 0.03, 1.38, 'paper', (0.42, 0.29, 0.17), 14)

    big.weight = 0.55
    cloth(big, at(2.55, 1.06, 0, 2), 2.7, 1.45, 0.012)
    big.weight = 1.0
    easel(big, at(2.72, 0.86, 0, 3))
    table(big, at(1.06, 1.22, 0, 7))
    big.weight = 0.6
    shelf_at = at(4.98, 0.27, 0, 0)
    levels = shelf(big, shelf_at)

    # 作業台の上
    top = at(1.06, 1.22, 0.561, 7)
    on = lambda x, z, y=0.0, turn=0.0: top @ Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(turn), 4, 'Y')
    flat = lambda x, z, y, turn: on(x, z, y, turn) @ Matrix.Rotation(math.pi / 2, 4, 'X')
    small.weight = 1.6
    pal = on(0.10, 0.07, 0.002, -9)
    small.box(pal, (-0.19, 0, -0.14), (0.19, 0.006, 0.14), 'pine')
    small.poly(pal, [(-0.19, 0.0064, 0.14), (0.19, 0.0064, 0.14), (0.19, 0.0064, -0.14), (-0.19, 0.0064, -0.14)], 'palette', uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
    j = on(-0.47, 0.02)
    jar(small, j, 0.048, 0.135, 0.5, (0.20, 0.27, 0.27))
    bouquet(small, j, 0.048, 0.012, 6, lambda m, i: brush(small, m, rng.uniform(0.23, 0.31), rng.uniform(0.0035, 0.0055), (OCHRE, BLACK, RED, (0.30, 0.13, 0.04), NAVY, WHITE)[i], PAINTS[i], rng.choice((1, 1.3))))
    j = on(0.49, -0.11)
    jar(small, j, 0.042, 0.115, 0.42, (0.34, 0.22, 0.15))
    bouquet(small, j, 0.042, 0.012, 5, lambda m, i: brush(small, m, rng.uniform(0.20, 0.28), 0.0045, ((0.30, 0.13, 0.04), TEAL, BLACK, OCHRE, RED)[i], PAINTS[i + 4]))
    j = on(-0.33, -0.13)                                              # サインペン
    tub(small, j, 0.042, 0.095, TEAL, lid=False)
    bouquet(small, j, 0.042, 0.02, 8, lambda m, i: pen(small, m, (CORAL, TEAL, YELLOW, NAVY, GREEN, PINK, BLACK, (0.10, 0.28, 0.62))[i]))
    jar(small, on(-0.20, -0.17), 0.043, 0.10, 0.62, WHITE)
    jar(small, on(-0.08, -0.19), 0.034, 0.075, 0.6, OCHRE, lid=(0.55, 0.53, 0.48))
    jar(small, on(0.02, -0.16), 0.032, 0.07, 0.55, CORAL)
    jar(small, on(0.13, -0.19), 0.036, 0.085, 0.66, TEAL, lid=BLACK)
    tub(small, on(0.28, -0.17), 0.046, 0.075, OCHRE, lid=False)
    tub(small, on(0.39, -0.02), 0.035, 0.05, AQUA, lid=False)
    for x, z, turn, c, s, used in ((-0.37, 0.10, 74, CORAL, 1.1, 0.5), (-0.30, 0.17, 101, TEAL, 1.0, 0.3), (-0.20, 0.19, 28, OCHRE, 1.15, 0.6), (-0.19, 0.03, 140, NAVY, 0.95, 0.4),
                                   (0.36, 0.08, 62, GREEN, 1.1, 0.5), (0.41, 0.16, 100, RED, 1.0, 0.2), (0.50, 0.10, 15, YELLOW, 1.15, 0.6), (-0.52, 0.17, 125, AQUA, 0.95, 0.5), (0.31, 0.19, 160, UMBER, 0.9, 0.3)):
        tube(small, flat(x, z, 0.012, turn), c, s, used)
    for x, z, y, turn, c, t in ((-0.06, 0.03, 0.012, 98, (0.30, 0.13, 0.04), TEAL), (0.02, 0.10, 0.012, 75, BLACK, CORAL), (0.24, 0.20, 0.006, 95, RED, WHITE), (-0.45, 0.21, 0.006, 80, OCHRE, NAVY)):
        brush(small, flat(x, z, y, turn), 0.26, 0.0048, c, t, 1.3)
    small.box(flat(0.17, 0.0, 0.0125, 130), (-0.009, 0.10, -0.0006), (0.009, 0.20, 0.0006), 'steel', (0.7, 0.7, 0.7))   # パレットナイフ
    small.lathe(flat(0.17, 0.0, 0.016, 130), [(0, -0.02), (0.008, -0.015), (0.0065, 0.07), (0.003, 0.075), (0.0025, 0.105), (0, 0.105)], 'gloss', (0.25, 0.09, 0.03), 8)
    small.weight = 1.0
    cloth(small, on(0.43, 0.13, 0.0, 24), 0.27, 0.22, 0, 'linen', nx=7, nz=6, tint=(0.10, 0.22, 0.42), heap=0.04)   # 使い古しの布

    # 床：イーゼルの足もと
    small.weight = 1.2
    for u, w, r, h, fill, c, lid in ((2.02, 1.44, 0.05, 0.12, 0.55, (0.22, 0.30, 0.30), None), (2.17, 1.55, 0.04, 0.095, 0.7, WHITE, None), (3.26, 1.50, 0.045, 0.11, 0.6, OCHRE, None), (1.88, 1.60, 0.036, 0.08, 0.6, CORAL, (0.5, 0.5, 0.48))):
        jar(small, at(u, w, 0.004), r, h, fill, c, lid)
    bouquet(small, at(2.02, 1.44, 0.004), 0.05, 0.012, 3, lambda m, i: brush(small, m, 0.30, 0.006, (BLACK, OCHRE, RED)[i], (TEAL, WHITE, OCHRE)[i], 1.3))
    tub(small, at(3.08, 1.42, 0.004), 0.075, 0.12, TEAL, lid=False)
    tub(small, at(0.70, 1.13, 0), 0.10, 0.19, WHITE)
    tub(small, at(0.95, 1.05, 0), 0.085, 0.15, AQUA)
    bottle(small, at(1.32, 1.12, 0), 0.045, 0.24, WHITE, BLACK)
    tube(small, lying(2.42, 1.62, 0.013, 60), AQUA, 1.3, 0.5)
    tube(small, lying(2.95, 1.62, 0.013, 110), CORAL, 1.3, 0.6)
    brush(small, lying(2.25, 1.68, 0.01, 80), 0.32, 0.007, (0.30, 0.13, 0.04), TEAL, 1.3)

    for u, w, r, h, c, lid in ((3.20, 0.70, 0.07, 0.12, OCHRE, True), (3.86, 1.42, 0.06, 0.09, CORAL, False), (2.28, 0.62, 0.095, 0.18, CREAM, True), (4.33, 0.72, 0.085, 0.16, TEAL, True)):
        tub(small, at(u, w, 0), r, h, c, lid)
    tub(small, at(4.34, 0.73, 0.16), 0.06, 0.08, WHITE)
    bottle(small, at(2.42, 0.70, 0), 0.04, 0.22, OCHRE, WHITE)
    bottle(small, at(0.82, 1.32, 0), 0.04, 0.23, TEAL, WHITE)
    for u, w, turn, c in ((2.66, 1.68, 35, YELLOW), (3.52, 1.62, 40, GREEN)):
        tube(small, lying(u, w, 0.013, turn), c, 1.25, 0.6)
    brush(small, lying(3.10, 1.72, 0.01, 105), 0.30, 0.006, NAVY, CORAL, 1.3)
    cloth(small, at(2.05, 1.02, 0.004, 30), 0.42, 0.38, 0, 'linen', nx=8, nz=7, tint=(0.75, 0.30, 0.22), heap=0.075)
    for i in range(4):   # 床に置いたスケッチブックの山
        book(small, at(4.02 + i * 0.008, 1.36, 0.022 * i, -20 + i * 9), 0.32 - i * 0.025, 0.25 - i * 0.012, 0.021, (NAVY, (0.40, 0.30, 0.18), BLACK, OCHRE)[i])

    # 腰掛けの上
    seat = at(3.62, 1.12, 0.50, 18)
    small.weight = 1.3
    book(small, seat @ Matrix.Translation((0, 0.0, 0)), 0.23, 0.30, 0.018, (0.02, 0.05, 0.06))
    book(small, seat @ Matrix.Translation((0.01, 0.018, -0.01)) @ Matrix.Rotation(0.3, 4, 'Y'), 0.18, 0.25, 0.014, (0.42, 0.20, 0.05))
    jar(small, seat @ Matrix.Translation((-0.02, 0.032, -0.03)), 0.04, 0.10, 0.5, TEAL)
    bouquet(small, seat @ Matrix.Translation((-0.02, 0.032, -0.03)), 0.04, 0.012, 4, lambda m, i: brush(small, m, 0.25, 0.005, (BLACK, RED, OCHRE, WHITE)[i], PAINTS[i]))

    # 鉄の棚。put(段, 左右, 奥行き)
    put = lambda n, x, z=0.0, turn=0.0: shelf_at @ Matrix.Translation((x, levels[n], z)) @ Matrix.Rotation(math.radians(turn), 4, 'Y')
    small.weight = 0.9
    spots = [(-0.46, 0.045), (-0.36, 0.05), (-0.25, 0.048), (-0.145, 0.042), (-0.41, 0.045, 1), (-0.30, 0.05, 1), (-0.19, 0.046, 1), (-0.35, 0.045, 2), (-0.245, 0.04, 2)]
    for s in spots:                                                    # 巻いた紙と布
        x, r, tier = (*s, 0)[:3]
        long = rng.uniform(0.33, 0.44)
        roll(small, shelf_at @ Matrix.Translation((x, levels[0] + r + tier * 0.082, -0.20)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), r, long, rng.choice(('paper', 'paper', 'linen')), rng.choice((CREAM, WHITE, (0.42, 0.29, 0.17))) if tier != 1 else CREAM)
    small.weight = 0.9
    for x, z, r, h, c in ((-0.45, 0.05, 0.085, 0.17, WHITE), (-0.26, 0.08, 0.075, 0.13, TEAL), (-0.26, 0.08, 0.075, 0.13, None), (0.17, 0.09, 0.07, 0.11, OCHRE), (0.33, 0.02, 0.085, 0.20, WHITE), (-0.10, -0.05, 0.08, 0.18, CREAM)):
        if c is None:
            tub(small, put(1, x + 0.005, z) @ Matrix.Translation((0, 0.13, 0)), 0.066, 0.10, CORAL)
        else:
            tub(small, put(1, x, z), r, h, c)
    tub(small, put(1, 0.17, 0.09) @ Matrix.Translation((0, 0.11, 0)), 0.06, 0.08, WHITE)
    for x, z, r, h, c in ((-0.36, -0.10, 0.07, 0.15, CREAM), (0.02, -0.09, 0.075, 0.21, WHITE), (0.27, -0.10, 0.07, 0.24, AQUA)):
        tub(small, put(1, x, z), r, h, c)
    # 3 段目：びん、筆立て
    for x, z, r, h, c, lid in ((-0.50, 0.08, 0.036, 0.10, CORAL, WHITE), (-0.41, 0.03, 0.04, 0.12, NAVY, BLACK), (-0.31, 0.09, 0.034, 0.085, YELLOW, WHITE), (-0.23, 0.02, 0.038, 0.11, GREEN, BLACK), (0.10, 0.10, 0.036, 0.09, AQUA, WHITE)):
        jar(small, put(2, x, z), r, h, 0.68, c, lid, 10)
    j = put(2, -0.10, 0.03)
    tub(small, j, 0.05, 0.12, BLACK, lid=False)
    bouquet(small, j, 0.05, 0.02, 6, lambda m, i: brush(small, m, rng.uniform(0.22, 0.29), rng.uniform(0.004, 0.007), (BLACK, OCHRE, RED, (0.30, 0.13, 0.04))[i % 4], (UMBER, WHITE, TEAL, OCHRE)[i % 4], rng.choice((1, 1.4))))
    for x, z, r, h, c, lid in ((-0.46, -0.08, 0.045, 0.16, WHITE, BLACK), (-0.35, -0.07, 0.042, 0.15, OCHRE, WHITE), (-0.24, -0.09, 0.045, 0.17, RED, BLACK), (0.02, -0.06, 0.042, 0.14, TEAL, WHITE), (0.02, 0.12, 0.03, 0.07, PINK, WHITE), (0.30, -0.08, 0.045, 0.16, UMBER, WHITE), (-0.16, 0.13, 0.028, 0.065, OCHRE, BLACK)):
        jar(small, put(2, x, z), r, h, 0.66, c, lid, 8)
    # 4 段目：洗いびんと、積んだスケッチブック
    for x, z, r, h, body, cap in ((-0.49, 0.05, 0.036, 0.20, WHITE, BLACK), (-0.40, 0.09, 0.032, 0.17, OCHRE, WHITE), (-0.32, 0.03, 0.036, 0.21, TEAL, BLACK), (-0.23, 0.08, 0.032, 0.18, CORAL, WHITE)):
        bottle(small, put(3, x, z), r, h, body, cap)
    y = 0.0
    for w, h, t, c, turn in ((0.30, 0.26, 0.022, NAVY, 2), (0.28, 0.24, 0.016, (0.40, 0.30, 0.18), -4), (0.25, 0.24, 0.024, RED, 5), (0.24, 0.20, 0.014, BLACK, -8), (0.20, 0.17, 0.02, OCHRE, 10)):
        book(small, put(3, 0.05, 0.03, turn) @ Matrix.Translation((0, y, 0)), w, h, t, c)
        y += t

    # 写真から作られた物
    for args in (('painted_wooden_stool', at(3.62, 1.12, 0, 18), 0.50, 340, 1.0),
                 ('wooden_bucket_01', at(4.12, 0.93, 0, 35), 0.42, 480, 1.0),
                 ('cardboard_box_01', put(0, 0.27, 0.0, 4), 0.30, 300, 0.8),
                 ('oil_tin', put(1, 0.49, 0.06, -12), 0.23, 220, 1.0),
                 ('plastic_bottle_gallon', put(1, 0.04, 0.04, 60), 0.24, 260, 1.0),
                 ('cleaner_tin_01', put(2, 0.22, 0.05, 150), 0.125, 200, 1.0),
                 ('can_rusted', put(2, 0.36, 0.08, 170), 0.15, 200, 1.0),
                 ('ceramic_vase_04', put(2, 0.49, 0.02, 20), 0.25, 260, 0.9),
                 ('planter_pot_clay', put(3, 0.29, 0.05, 0), 0.13, 260, 1.0),
                 ('spray_paint_bottles_02', put(3, 0.46, 0.03, 10), 0.21, 320, 1.0),
                 ('marble_bust_01', put(4, 0.30, 0.0, 14), 0.44, 880, 1.1),
                 ('ceramic_vase_02', put(4, -0.42, 0.0, 0), 0.29, 300, 0.8),
                 ('ceramic_pot', put(4, -0.08, 0.0, 10), 0.19, 300, 0.8)):
        extra.append(ready_made(*args))
    # 桶に立てた、定規代わりの木切れと巻紙
    pail = at(4.12, 0.93, 0.03, 35)
    small.weight = 0.8
    bouquet(small, pail, 0.11, 0.0, 5, lambda m, i: roll(small, m, (0.024, 0.02, 0.028, 0.018, 0.022)[i], (0.72, 0.60, 0.66, 0.80, 0.56)[i], ('paper', 'paper', 'linen', 'paper', 'primed')[i], (CREAM, (0.42, 0.29, 0.17), (1, 1, 1), WHITE, (1, 1, 1))[i], 12))

    first, second = big.finish(mats), small.finish(mats)
    bpy.ops.object.select_all(action='DESELECT')
    for o in (second, *extra):
        o.select_set(True)
    bpy.context.view_layer.objects.active = second
    bpy.ops.object.join()
    for obj in (first, second):   # 平らでない四角のままだと、見えるかどうかの判定で自分自身に当たる
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
        bm.to_mesh(obj.data)
        bm.free()
    for obj in (first, second):
        unwrap(obj, seen(obj, (first, second)))
        obj['painted'] = True
    return [first, second]


# ---- 焼き付けの準備と後始末 ----

def eyes():
    """来館者の目が来る所（部屋の中と、入口の外）"""
    x0, x1, z0, _, _ = D.MICHAN
    spots = [(x0 + 0.5 + i * (x1 - x0 - 1) / 8, z) for i in range(9) for z in (D.STUDIO[2] - 0.3, -3.2, -4.4, z0 + 0.5)]
    spots += [(x, z) for x in (x1 + 0.3, x1 + 1.5, x1 + 3.5) for z in (-3.7, -3.0, -2.3, -4.8)]
    return [Vector((x, -z, D.EYE)) for x, z in spots]


def seen(obj, objs):
    """どこかから見える面かどうか。見えない面は、画像の場所も三角形も使わない"""
    points, faces = [], []
    for o in objs:
        faces += [[i + len(points) for i in p.vertices] for p in o.data.polygons]
        points += [v.co.copy() for v in o.data.vertices]
    tree = BVHTree.FromPolygons(points, faces)
    out = np.zeros(len(obj.data.polygons), bool)
    spots = eyes()
    for p in obj.data.polygons:
        corners = [obj.data.vertices[i].co for i in p.vertices]
        middle = sum(corners, Vector()) / len(corners)
        n = 5 if p.area > 0.004 else 1    # 大きい面は、細かく調べる
        samples = [middle, *(middle.lerp(c, 0.94 * i / n) for c in corners for i in range(1, n + 1))]
        samples += [middle.lerp((a + b) / 2, 0.9) for a, b in zip(corners, corners[1:] + corners[:1])] if n > 1 else []
        front = [e for e in spots if (e - middle).dot(p.normal) > 0]
        out[p.index] = any(tree.ray_cast(q + p.normal * 0.0002, (e - q).normalized(), (e - q).length)[0] is None for q in samples for e in front)
    return out


def unwrap(obj, keep):
    """見える面だけを、1 枚の画像に重ならないように広げる（UV の名前は Atlas）"""
    mesh = obj.data
    mesh.attributes.new('seen', 'BOOLEAN', 'FACE').data.foreach_set('value', keep)
    layer = mesh.uv_layers.new(name='Atlas')
    layer.uv.foreach_set('vector', np.zeros(len(mesh.loops) * 2, np.float32))
    mesh.uv_layers.active = layer
    mesh.polygons.foreach_set('select', keep)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.context.tool_settings.mesh_select_mode = (False, False, True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(50), island_margin=0.0, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    fine = np.empty(len(mesh.polygons), np.float32)
    mesh.attributes['fine'].data.foreach_get('value', fine)
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers['Atlas'].uv.foreach_get('vector', uv)
    of_loop = np.repeat(fine, [len(p.vertices) for p in mesh.polygons])
    mesh.uv_layers['Atlas'].uv.foreach_set('vector', (uv.reshape(-1, 2) * of_loop[:, None]).ravel())
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.uv.pack_islands(rotate=True, margin_method='ADD', margin=0.0012, shape_method='AABB')   # FRACTION は、長い物どうしが少し重なる
    bpy.ops.object.mode_set(mode='OBJECT')
    mesh.uv_layers['UVMap'].active_render = True


def strip(obj):
    """焼き付けが済んだら、見える面と画像の貼り方だけを残す"""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    layer = bm.faces.layers.bool['seen']
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not f[layer]], context='FACES')
    bm.to_mesh(obj.data)
    bm.free()
    mesh = obj.data
    for name in [u.name for u in mesh.uv_layers if u.name != 'Atlas']:
        mesh.uv_layers.remove(mesh.uv_layers[name])
    for name in [a.name for a in mesh.color_attributes] + ['fine', 'seen']:
        mesh.attributes.remove(mesh.attributes[name])
    mesh.materials.clear()
    mesh.materials.append(materials.principled('painted')[0])
    mesh.polygons.foreach_set('material_index', np.zeros(len(mesh.polygons), np.int32))
    obj['material'], obj['probe'], obj['box'] = 'painted', 'michan', False
