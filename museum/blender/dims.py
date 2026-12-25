"""建物の寸法と絵の位置（元データ）。bpy を使わない。

座標はブラウザ（Three.js）と同じ：x 右、y 上、奥が -z。単位はメートル。
壁は部屋の境目の線を中心に、厚さ WALL で立てる。
"""
import json
import math

EYE = 1.6
WALL = 0.3
H = WALL / 2

# 額の寸法。museum/public/js/fit.js と同じ値にする
RAIL = 0.16      # 額の幅
CORNER = 0.224   # 角の部品の 1 辺
EDGE = 0.192     # 辺の部品の長さ

# 部屋（壁の中心線）: x0, x1, z0（奥）, z1（手前）, 高さ
ENTRANCE = (-4.0, 4.0, -6.0, 0.0, 4.5)
ROOM1 = (-10.0, 4.0, -13.0, -6.0, 5.0)
MICHAN = (-7.5, -4.0, -5.0, -1.0, 3.6)   # みっちゃんの間（試作では仮の小部屋）

DOOR_H = 3.0
HALL_DOOR = (-1.0, 1.0)       # 玄関 → 第1展示室（x の範囲、z = -6）
MICHAN_DOOR = (-4.0, -2.0)    # 玄関 → みっちゃんの間（z の範囲、x = -4）
FRONT_DOOR = (-1.0, 1.0)      # 正面の扉（x の範囲、z = 0。閉じている）
GLASS = (-2.0, 3.0, 3.8)      # 中庭側のガラス（x の範囲と高さ、z = -13）

# 天窓: x0, x1, z0, z1, 立ち上がりの高さ
ROOM1_SKYLIGHT = (-9.0, 3.0, -10.25, -8.75, 0.8)
ENTRANCE_SKYLIGHT = (-0.6, 2.6, -5.2, -2.6, 0.6)

BENCH = (-5.2, -3.4, -10.2, -9.6, 0.44)   # x0, x1, z0, z1, 高さ

SUN_DIR = (-5.0, -5.8, 3.0)   # 日差しの進む向き

ART_Y = 1.65
WEST, SOUTH, NORTH = math.pi / 2, math.pi, 0.0   # 絵の正面の向き（その壁に掛けたとき）
SLOTS = [
    # id, x, z, yaw, 最大の幅, 最大の高さ（額を含む）
    ('r1-1', ROOM1[0] + H, -9.9, WEST, 2.6, 2.2),
    ('r1-2', -8.0, ROOM1[3] - H, SOUTH, 1.8, 1.8),
    ('r1-3', -5.5, ROOM1[3] - H, SOUTH, 1.8, 1.8),
    ('r1-4', -3.0, ROOM1[3] - H, SOUTH, 1.8, 1.8),
    ('r1-5', -5.0, ROOM1[2] + H, NORTH, 1.8, 1.8),
    ('r1-6', -8.0, ROOM1[2] + H, NORTH, 1.8, 1.8),
]


def _wall_x(x0, x1, z, gaps=()):
    """x 方向に伸びる壁。gaps は通れる開口の x の範囲"""
    out, at = [], x0 - H
    for g0, g1 in sorted(gaps):
        out.append((at, g0, z - H, z + H))
        at = g1
    out.append((at, x1 + H, z - H, z + H))
    return out


def _wall_z(z0, z1, x, gaps=()):
    """z 方向に伸びる壁。gaps は通れる開口の z の範囲"""
    return [(c, d, a, b) for a, b, c, d in _wall_x(z0, z1, x, gaps)]


def colliders():
    ex0, ex1, ez0, ez1, _ = ENTRANCE
    rx0, rx1, rz0, rz1, _ = ROOM1
    mx0, mx1, mz0, mz1, _ = MICHAN
    rects = [
        *_wall_x(rx0, rx1, rz0),
        *_wall_x(rx0, rx1, rz1, [HALL_DOOR]),
        *_wall_z(rz0, rz1, rx0),
        *_wall_z(rz0, rz1, rx1),
        *_wall_x(ex0, ex1, ez1),
        *_wall_z(ez0, ez1, ex0, [MICHAN_DOOR]),
        *_wall_z(ez0, ez1, ex1),
        *_wall_x(mx0, mx1, mz0),
        *_wall_x(mx0, mx1, mz1),
        *_wall_z(mz0, mz1, mx0),
    ]
    low = [BENCH[:4]]   # 通れないが、向こうは見える物
    box = lambda a, b, c, d: dict(minX=a, maxX=b, minZ=c, maxZ=d)
    return [box(*r) for r in rects] + [{**box(*r), 'low': True} for r in low]


def _room(r):
    return {'min': [r[0], 0, r[2]], 'max': [r[1], r[4], r[3]]}


def layout():
    q = math.pi / 2
    return {
        'version': 1,
        'eye': EYE,
        'spawn': {'x': 0, 'z': -1, 'yaw': 0},
        'views': {
            'entrance': {'x': 0, 'z': -1, 'yaw': 0, 'pitch': 0.04},
            'room1': {'x': 2.6, 'z': -7.4, 'yaw': 1.16, 'pitch': 0.03},
            'art': {'x': -7.2, 'z': -9.9, 'yaw': q, 'pitch': 0.02},
        },
        'colliders': colliders(),
        'slots': [dict(id=i, x=x, y=ART_Y, z=z, yaw=yaw, maxW=w, maxH=h) for i, x, z, yaw, w, h in SLOTS],
        'rooms': {'entrance': _room(ENTRANCE), 'room1': _room(ROOM1), 'michan': _room(MICHAN)},
        'lightmaps': {},
        'probes': {},
    }


def write_layout(path, **extra):
    data = {**layout(), **extra}
    with open(path, 'w', encoding='utf8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write('\n')
