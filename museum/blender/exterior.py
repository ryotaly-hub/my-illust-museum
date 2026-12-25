"""外観と前庭。オープニングで見る面だけを作る。館内とは別のシーンで焼き付ける。"""
import math

import numpy as np

import dims as D
from building import H, X, Y, Z, Builder, door_lining, olive_tree, sign

STONE = (1.2, 0.8)


def facade(font_path):
    x0, x1, front, top = D.MASS
    p0, p1, ph = D.PORTAL
    a, b, near = D.YARD
    walls = Builder('ext_walls', 'paint', D.OUTSIDE['mass'])
    flat = dict(joint=0)
    walls.panels((x0, 0, front), X, Y, x1 - x0, top, *STONE, **flat, openings=[(p0 - x0, p1 - x0, 0, ph)])
    walls.panels((x0, 0, H), Z, Y, front - H, top, *STONE, **flat)          # 塊の左右
    walls.panels((x1, 0, front), -Z, Y, front - H, top, *STONE, **flat)
    walls.paint(D.OUTSIDE['wing'])
    walls.panels((a, 0, H), X, Y, x0 - a, D.WING_H, *STONE, **flat)         # 左右に伸びる壁
    walls.panels((x1, 0, H), X, Y, b - x1, D.WING_H, *STONE, **flat)
    walls.paint(D.OUTSIDE['garden'])
    walls.panels((a, 0, near), -Z, Y, near - H, D.GARDEN_H, *STONE, **flat)  # 前庭を囲む塀
    walls.panels((b, 0, H), Z, Y, near - H, D.GARDEN_H, *STONE, **flat)
    walls.paint(D.OUTSIDE['back'])
    walls.panels((a, 3.6, D.ENTRANCE[2]), X, Y, b - a, 2.5, *STONE, **flat)  # 奥の展示室
    walls.finish(probe='yard')

    wood, metal, lamp = Builder('ext_wood', 'oak'), Builder('ext_metal', 'dark_metal'), Builder('ext_lamps', 'lamp')
    # 入口の内側：細い板を縦に並べる
    def slats(u0, u1, y0, y1, place):
        n = max(1, round((u1 - u0) / 0.115))
        w = (u1 - u0) / n
        for i in range(n):
            wood.box(*place(u0 + i * w + 0.006, u0 + (i + 1) * w - 0.006, y0, y1), 0.004, 'y')
    back = lambda u0, u1, y0, y1: ((u0, y0, H + 0.005), (u1, y1, H + 0.035))
    d0, d1 = D.FRONT_DOOR[0] - 0.09, D.FRONT_DOOR[1] + 0.09
    slats(p0, d0, 0, ph, back)
    slats(d1, p1, 0, ph, back)
    slats(d0, d1, D.DOOR_H + 0.09, ph, back)
    slats(H, front - 0.06, 0, ph, lambda u0, u1, y0, y1: ((p0, y0, u0), (p0 + 0.03, y1, u1)))
    slats(H, front - 0.06, 0, ph, lambda u0, u1, y0, y1: ((p1 - 0.03, y0, u0), (p1, y1, u1)))
    n = 16
    w = (p1 - p0) / n
    for i in range(n):   # 天井
        wood.box((p0 + i * w + 0.004, ph - 0.03, H), (p0 + (i + 1) * w - 0.004, ph, front - 0.06), 0.004, 'z')
    # 板のすき間から後ろが見えないように、裏に黒い面を入れる
    metal.panels((p0, 0, H + 0.004), X, Y, p1 - p0, ph, 99, 99, openings=[(d0 - p0, d1 - p0, 0, D.DOOR_H + 0.09)], joint=0)
    metal.panels((p0 + 0.001, 0, H), Z, Y, front - H, ph, 99, 99, joint=0)
    metal.panels((p1 - 0.001, 0, front), -Z, Y, front - H, ph, 99, 99, joint=0)
    metal.panels((p0, ph + 0.001, H), X, Z, p1 - p0, front - H, 99, 99, joint=0)
    for lo, hi in (((p0 - 0.05, 0, front - 0.06), (p0 + 0.03, ph + 0.05, front + 0.03)),
                   ((p1 - 0.03, 0, front - 0.06), (p1 + 0.05, ph + 0.05, front + 0.03)),
                   ((p0 + 0.03, ph - 0.03, front - 0.06), (p1 - 0.03, ph + 0.05, front + 0.03))):
        metal.box(lo, hi, 0.004)
    for x in (-1.4, 0, 1.4):
        lamp.cylinder((x, ph - 0.036, 1.05), (0, 1, 0), 0.05, 0.004, 20)
    # 館内側の枠と重ならないよう、わずかに内側へずらす
    door_lining(wood, 'x', 0, (D.FRONT_DOOR[0] + 0.004, D.FRONT_DOOR[1] - 0.004), D.DOOR_H - 0.004, lip=0.094, proud=0.05)
    for builder in (wood, metal, lamp):
        builder.finish(probe='yard')
    sign(font_path, 'ext_sign', 0.60, (0, 5.25, front + 0.045), 'yard', bevel=0)


def doors():
    """開く扉。ちょうつがいを原点にして、ブラウザで回す"""
    edge = D.FRONT_DOOR[1] - 0.034
    for side, name in ((-1, 'l'), (1, 'r')):
        hinge = side * edge
        wood, brass = Builder(f'ext_door_{name}', 'paint', D.OUTSIDE['door']), Builder(f'ext_handle_{name}', 'brass')
        lo, hi = sorted((hinge, side * 0.004))
        wood.box((lo, 0.01, 0.012), (hi, D.DOOR_H - 0.04, 0.058), 0, 'y')
        n = 8
        w = (hi - lo) / n
        for i in range(n):
            wood.box((lo + i * w + 0.002, 0.01, 0.0), (lo + (i + 1) * w - 0.002, D.DOOR_H - 0.04, 0.07), 0.006, 'y')
        for z, out in ((0.13, -1), (-0.06, 1)):
            brass.cylinder((side * 0.11, 0.75, z), (0, 1, 0), 0.016, 1.5)
            for y in (0.9, 2.1):
                brass.cylinder((side * 0.11, y, z), (0, 0, out), 0.009, 0.07, 12)
        for b in (wood, brass):
            obj = b.finish(probe='yard')
            for v in obj.data.vertices:
                v.co.x -= hinge
            obj.location.x = hinge


def yard():
    a, b, near = D.YARD
    front = D.MASS[2]
    apron = front + 1.6
    path = Builder('ext_path', 'travertine_wall', D.OUTSIDE['path'])
    path.panels((D.PORTAL[0], 0, front), X, -Z, D.PORTAL[1] - D.PORTAL[0], front, 1.2, 1.2)
    path.panels((D.MASS[0], 0, apron), X, -Z, D.MASS[1] - D.MASS[0], apron - front, 1.2, 1.2)
    path.panels((-D.PATH, 0, near), X, -Z, 2 * D.PATH, near - apron, 1.2, 1.2)
    path.finish(probe='yard', box=True)

    x0, x1, z0, z1 = D.BASIN
    curb, water = Builder('ext_curb', 'travertine_wall', D.OUTSIDE['curb']), Builder('ext_water', 'water')
    e = 0.22
    holes = [(-D.PATH - a, D.PATH - a, 0, near - H), (D.MASS[0] - a, D.MASS[1] - a, near - apron, near - H)]
    for s in (-1, 1):
        lo, hi = sorted((s * x0, s * x1))
        for r in ((lo, hi, z0, z0 + e), (lo, hi, z1 - e, z1), (lo, lo + e, z0 + e, z1 - e), (hi - e, hi, z0 + e, z1 - e)):
            curb.box((r[0], -0.3, r[2]), (r[1], 0.07, r[3]), 0.008)
        water.panels((lo + e, 0.0, z1 - e), X, -Z, hi - lo - 2 * e, z1 - z0 - 2 * e, 99, 99, joint=0)
        holes.append((lo - a, hi - a, near - z1, near - z0))
    curb.finish(probe='yard')
    water.finish(probe='yard', box=True)
    ground = Builder('ext_ground', 'gravel')
    ground.panels((a, -0.012, near), X, -Z, b - a, near - H, 99, 99, openings=holes, joint=0)
    ground.finish(probe='yard')

    bark, leaf, hedge = Builder('ext_bark', 'bark'), Builder('ext_leaf', 'leaf'), Builder('ext_hedge', 'hedge')
    for x, z, seed, scale in ((-8.2, 5.6, 7, 1.25), (8.0, 6.4, 11, 1.3)):
        olive_tree((x, 0, z), bark, leaf, seed, scale)
    for s in (-1, 1):
        lo, hi = sorted((s * 10.7, s * 11.8))
        _hedge(hedge, leaf, lo, hi, 0.9, 1.4, 21.0)
    for builder in (bark, leaf, hedge):
        builder.finish(lightmap=False, probe='yard')['vertex_light'] = True


def _hedge(core, leaf, x0, x1, top, z0, z1):
    """刈り込んだ生け垣。暗い芯のまわりを、小さな葉でおおう"""
    n = 24
    step = (z1 - z0) / n
    inner = x1 if x0 < 0 else x0   # 通路から見える側
    face = 1 if x0 < 0 else -1
    for i in range(n):
        a, b = z0 + i * step, z0 + (i + 1) * step
        u = [(0, 0)] * 4
        ix = inner - face * 0.05
        core.quad([(ix, 0, b), (ix, 0, a), (ix, top - 0.05, a), (ix, top - 0.05, b)] if face > 0
                  else [(ix, 0, a), (ix, 0, b), (ix, top - 0.05, b), (ix, top - 0.05, a)], u)
        core.quad([(x0, top - 0.05, b), (x1, top - 0.05, b), (x1, top - 0.05, a), (x0, top - 0.05, a)], u)
    rng = leaf.rng
    area = (z1 - z0) * (top + (x1 - x0) * 0.6)
    for _ in range(int(area * 110)):
        z = rng.uniform(z0, z1)
        if rng.random() < top / (top + (x1 - x0) * 0.6):
            c = np.array([inner + rng.gauss(0, .025), rng.uniform(0.02, top), z])
        else:
            c = np.array([inner - face * rng.uniform(0, x1 - x0), top + rng.gauss(0, .025), z])
        d, e = (np.array([rng.gauss(0, 1) for _ in range(3)]) for _ in range(2))
        d /= np.linalg.norm(d)
        e = np.cross(d, e)
        e /= np.linalg.norm(e)
        ln, wd = rng.uniform(.045, .07), rng.uniform(.019, .029)
        leaf.quad([tuple(c - d * ln), tuple(c + e * wd), tuple(c + d * ln), tuple(c - e * wd)],
                  [(0, .5), (.5, 1), (1, .5), (.5, 0)])


def build(font_path):
    facade(font_path)
    doors()
    yard()


def sky_window(px, turn, azimuth=75, low=-3, high=68, size=(1536, 726)):
    """空の写真（全周）から、オープニングで見える範囲だけを切り出す。turn は空を回す角度。
    左右は -z を中心に ±azimuth 度、上下は low〜high 度"""
    w, h = size
    az = np.radians(np.linspace(-azimuth, azimuth, w))
    el = np.radians(np.linspace(high, low, h))
    # 見る向き（Blender の座標）: 正面が +y、右が +x
    phi = np.pi / 2 - az
    u = (-(phi + turn) / (2 * np.pi) + 0.5) % 1
    v = 0.5 - el / np.pi
    H0, W0 = px.shape[:2]
    fx, fy = u * W0 - 0.5, np.clip(v * H0 - 0.5, 0, H0 - 1.001)
    x0, y0 = np.floor(fx).astype(int), np.floor(fy).astype(int)
    tx, ty = (fx - x0)[None, :, None], (fy - y0)[:, None, None]
    at = lambda y, x: px[y][:, x % W0]
    return ((at(y0, x0) * (1 - tx) + at(y0, x0 + 1) * tx) * (1 - ty)
            + (at(y0 + 1, x0) * (1 - tx) + at(y0 + 1, x0 + 1) * tx) * ty)
