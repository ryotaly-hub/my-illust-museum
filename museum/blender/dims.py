"""建物の寸法・扉・絵の位置（元データ）。bpy を使わない。

座標はブラウザ（Three.js）と同じ：x 右、y 上、奥が -z。単位はメートル。
壁は部屋の境目の線を中心に、厚さ WALL で立てる。

第1〜第4展示室は 16×7m の同じ形を、中庭の中心 C のまわりに 90 度ずつ回して風車形に組む。
部屋の中の物は「第1展示室だったらどこか」の座標（以下、第1の座標）で書き、turn() で回す。
"""
import json
import math

EYE = 1.6
WALL = 0.3
H = WALL / 2

# 額の寸法。museum/public/js/fit.js と同じ値にする
RAIL = 0.05      # 額の幅
CORNER = 0.05    # 角の部品の 1 辺
EDGE = 0.3       # 辺の部品の長さ

C = (-0.5, -17.5)  # 中庭の中心


def turn(k, x, z):
    """第1の座標を、k 部屋ぶん（時計回りに 90 度ずつ）回す"""
    dx, dz = x - C[0], z - C[1]
    for _ in range(k % 4):
        dx, dz = -dz, dx
    return round(C[0] + dx, 6), round(C[1] + dz, 6)


def turn_rect(k, x0, x1, z0, z1):
    (ax, az), (bx, bz) = turn(k, x0, z0), turn(k, x1, z1)
    return min(ax, bx), max(ax, bx), min(az, bz), max(az, bz)


# 部屋（壁の中心線）: x0, x1, z0（奥）, z1（手前）, 高さ
ENTRANCE = (-4.0, 4.0, -6.0, 0.0, 4.5)
ROOM1 = (-12.0, 4.0, -13.0, -6.0, 5.0)
GALLERIES = [(*turn_rect(k, *ROOM1[:4]), ROOM1[4]) for k in range(4)]
COURT = (-5.0, 4.0, -22.0, -13.0, 5.9)
MICHAN = (-10.0, -4.0, -6.0, 0.0, 3.8)
SMALL = (4.0, 11.0, -6.0, 0.0, 4.4)
ANNEX = (11.0, 23.0, -17.4, -10.4, 5.0)
ANNEX_STEP = ANNEX[1] - ANNEX[0]   # 増築を増やすとき、東へずらす長さ

ROOMS = {
    'entrance': ENTRANCE, **{f'room{k + 1}': r for k, r in enumerate(GALLERIES)},
    'court': COURT, 'small': SMALL, 'michan': MICHAN, 'annex': ANNEX,
}

DOOR_H = 3.0

# 壁の色。部屋ごとに変え、突き当たりの 1 面だけ別の色にする部屋もある（accent は北 n・南 s・西 w・東 e の壁）
RED = '#7f3230'
WALLS = {
    'entrance': dict(color='#5b554b', accent=('n', RED)),
    'room1': dict(color='#72867c'),
    'room2': dict(color='#57534a', accent=('n', RED)),
    'room3': dict(color='#435767'),
    'room4': dict(color='#7f5747'),
    'small': dict(color='#98835a'),
    'michan': dict(color='#a08780'),
    'annex': dict(color='#72867c'),
    'court': dict(color='#a58d70'),
}
BAND, BAND_COLOR = 0.45, '#cdc6b8'       # 壁の上に回す、白っぽい帯の高さ
SKIRT, SKIRT_COLOR = 0.05, '#2a2622'     # 壁の足元の、濃い線の高さ
OUTSIDE = dict(mass='#4d4942', wing='#626d5c', back='#8a5440', garden='#a88c64', door='#7d2c25', path='#a89e8e', curb='#5b554b')


def rgb(code):
    """'#rrggbb' を、光の計算に使うリニアの値にする"""
    v = [int(code[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v)


def _door(id, a, b, axis, at, u0, u1):
    return dict(id=id, a=a, b=b, axis=axis, at=at, u0=u0, u1=u1)


def _door_turned(id, a, b, k, z, x0, x1):
    """第1の座標で、北か南の壁（z）にある扉を回す"""
    ax, bx, az, bz = turn_rect(k, x0, x1, z, z)
    return _door(id, a, b, 'x', az, ax, bx) if abs(az - bz) < 1e-6 else _door(id, a, b, 'z', ax, az, bz)


FRONT_DOOR = (-1.0, 1.0)      # 正面の扉（x の範囲、z = 0。閉じている）

# 外観と前庭。オープニングだけで使う（入館したら捨てる）
MASS = (-5.0, 5.0, 1.9, 6.6)          # 正面に張り出した石の塊: x0, x1, 前の面の z, 高さ
PORTAL = (-2.3, 2.3, 3.9)             # そこに開けた、木を張った入口: x0, x1, 高さ
YARD = (-12.0, 12.0, 24.0)            # 前庭: x0, x1, 手前の z
WING_H, GARDEN_H = 4.4, 2.6           # 左右の壁と、前庭を囲む塀の高さ
PATH = 1.8                            # 石の通路の幅の半分
BASIN = (2.7, 5.3, 4.8, 15.6)         # 左右対称の水盤: x0, x1, z0, z1（左は x の符号が逆）
SUN_OUT = (0.6, -0.85, -0.66)         # 外の日差しの進む向き。館内の日差しは建物の裏から差すので、別にする
OPENING_VIEW = {'x': 2.4, 'z': 18.5, 'yaw': 0.09, 'pitch': 0.07}   # 最初に立つ所
DOORS = [
    _door('hall', 'entrance', 'room1', 'x', -6.0, -1.0, 1.0),
    _door('michan', 'entrance', 'michan', 'z', -4.0, -4.0, -2.0),
    _door('small-hall', 'entrance', 'small', 'z', 4.0, -4.0, -2.0),
    *[_door_turned(f'{k + 1}-{k + 2}', f'room{k + 1}', f'room{k + 2}', k, -13.0, -7.7, -5.7) for k in range(3)],
    _door('4-small', 'room4', 'small', 'x', -6.0, 8.2, 10.2),
    _door('4-annex', 'room4', 'annex', 'z', 11.0, -14.9, -12.9),
]
ANNEX_END = _door('annex-end', 'annex', 'annex', 'z', ANNEX[1], -14.9, -12.9)   # 次の増築への扉

# 中庭側のガラス（第1の座標で x の範囲と高さ）。真ん中の 1 枚分は開いていて通れる
GLASS = (-4.0, 3.0, 3.8)
GLASS_DOOR = (-1.45, 0.45)
GLASSES = []
for _k in range(4):
    _w = _door_turned(f'glass-{_k + 1}', f'room{_k + 1}', 'court', _k, -13.0, GLASS[0], GLASS[1])
    _d = _door_turned(f'court-{_k + 1}', f'room{_k + 1}', 'court', _k, -13.0, *GLASS_DOOR)
    GLASSES.append(dict(wall=_w, door=_d))

# 天窓: x0, x1, z0, z1, 立ち上がりの高さ
SKYLIGHTS = {
    'entrance': (-0.6, 2.6, -5.2, -2.6, 0.6),
    **{f'room{k + 1}': (*turn_rect(k, -11.0, 3.0, -10.25, -8.75), 0.8) for k in range(4)},
    'small': (5.4, 9.6, -3.7, -2.3, 0.6),
    'annex': (12.5, 21.5, -14.65, -13.15, 0.8),
}

# ベンチ: x0, x1, z0, z1。絵の正面に立つ位置をふさがない
BENCH_H = 0.44
BENCHES = [turn_rect(0, -5.8, -4.0, -9.8, -9.2), turn_rect(1, -4.9, -3.1, -9.8, -9.2),
           turn_rect(2, -4.9, -3.1, -9.8, -9.2), turn_rect(3, -0.25, 1.55, -9.8, -9.2)]

POOL = (-2.5, 1.5, -19.5, -15.5)        # 水盤
PLANTER = (-1.2, 0.2, -18.2, -16.8)     # 水盤の真ん中の植え込み
STUDIO = (-9.85, -4.15, -1.85, -0.15)   # みっちゃんの間の、アトリエの備品を並べた所（studio.py）。扉は z = -2 から

SUN_DIR = (-5.0, -5.8, 3.0)   # 日差しの進む向き

ART_Y = 1.65
EAST, WEST, SOUTH, NORTH = -math.pi / 2, math.pi / 2, math.pi, 0.0   # 絵の正面の向き（その壁に掛けたとき）


def _slot(room, n, x, z, yaw, w, h):
    return dict(id=f'{room}-{n}', room=room, x=x, y=ART_Y, z=z, yaw=yaw, maxW=w, maxH=h)


def _gallery_slots(k, items):
    """第1の座標の (x, z, yaw, 幅, 高さ) を回して並べる"""
    out = []
    for n, (x, z, yaw, w, h) in enumerate(items):
        wx, wz = turn(k, x, z)
        out.append(_slot(f'room{k + 1}', n + 1, wx, wz, math.remainder(yaw - k * math.pi / 2, 2 * math.pi), w, h))
    return out


_S, _N, _W, _E = ROOM1[3] - H, ROOM1[2] + H, ROOM1[0] + H, ROOM1[1] - H
_outer = lambda *xs: [(x, _S, SOUTH, 1.9, 1.9) for x in xs]
_far, _inner = (_W, -9.5, WEST, 2.6, 2.2), (-10.0, _N, NORTH, 1.9, 1.9)
# 順路の順（この順に、新しい絵から飾る）
SLOTS = [
    *_gallery_slots(0, [(_E, -9.5, EAST, 2.6, 2.2), *_outer(-3.4, -6.4, -9.4), _far, _inner]),
    *_gallery_slots(1, [*_outer(2.0, -2.0, -6.0, -10.0), _far, _inner]),
    *_gallery_slots(2, [*_outer(2.0, -2.0, -6.0, -10.0), _far, _inner]),
    *_gallery_slots(3, [*_outer(2.2, -0.9, -7.2, -10.2)]),
    _slot('room4', 5, 5.7, -6 - H, SOUTH, 1.9, 1.9),
    _slot('room4', 6, 4 + H, -8.0, WEST, 1.9, 1.9),
    _slot('small', 1, 11 - H, -3.0, EAST, 2.2, 1.9),
    _slot('small', 2, 9.2, -H, SOUTH, 1.9, 1.9),
    _slot('small', 3, 6.2, -H, SOUTH, 1.9, 1.9),
    _slot('small', 4, 6.0, -6 + H, NORTH, 1.9, 1.9),
]
ANNEX_SLOTS = [
    *[_slot('annex', n + 1, x, ANNEX[2] + H, NORTH, 1.9, 1.9) for n, x in enumerate((12.9, 15.6, 18.4, 21.1))],
    *[_slot('annex', n + 5, x, ANNEX[3] - H, SOUTH, 1.9, 1.9) for n, x in enumerate((21.1, 18.4, 15.6, 12.9))],
]
PORTRAIT = dict(_slot('michan', 1, MICHAN[0] + H, -3.0, WEST, 1.9, 2.3), y=1.75)   # みっちゃんの肖像

CAT = dict(room='michan', x=MICHAN[0] + H + 0.45, z=-3.65, yaw=math.pi / 2 + 0.3)   # 肖像の右端の下に居ついた黒猫。正面を yaw へ向ける
CAT_BOX = (-9.7, -9.1, -3.95, -3.35)
DOOR_CAT = dict(x=1.62, z=0.75, yaw=-0.12)   # オープニングで、扉の右に座って迎える黒猫


def _rect(a, b, c, d, **more):
    return dict(minX=a, maxX=b, minZ=c, maxZ=d, **more)


def _walls(rooms, doors):
    """部屋の四方の壁の当たり判定。同じ線の上にある扉とガラスの分は空ける"""
    out = []
    gaps = doors + [g['wall'] for g in GLASSES]
    for x0, x1, z0, z1, _ in rooms:
        for axis, at, lo, hi in (('x', z0, x0, x1), ('x', z1, x0, x1), ('z', x0, z0, z1), ('z', x1, z0, z1)):
            u = lo - H
            here = sorted((g['u0'], g['u1']) for g in gaps
                          if g['axis'] == axis and abs(g['at'] - at) < 1e-6 and lo <= g['u0'] and g['u1'] <= hi)
            for g0, g1 in [*here, (hi + H, None)]:
                r = (u, g0, at - H, at + H) if axis == 'x' else (at - H, at + H, u, g0)
                out.append(_rect(*(round(v, 6) for v in r)))
                u = g1
    return out


def colliders():
    out = _walls([r for n, r in ROOMS.items() if n not in ('annex', 'court')], DOORS)
    # low … 通れないが、向こうは見える物
    for g in GLASSES:
        w, d = g['wall'], g['door']
        for u0, u1 in ((w['u0'], d['u0']), (d['u1'], w['u1'])):
            r = (u0, u1, w['at'] - 0.06, w['at'] + 0.06) if w['axis'] == 'x' else (w['at'] - 0.06, w['at'] + 0.06, u0, u1)
            out.append(_rect(*r, low=True))
    out += [_rect(*b, low=True) for b in (*BENCHES, POOL, STUDIO, CAT_BOX)]
    unique = []
    for c in out:
        if c not in unique:
            unique.append(c)
    return unique


def _box(r):
    return {'min': [r[0], 0, r[2]], 'max': [r[1], r[4], r[3]]}


def outside_views():
    """見本画像を描く地点（オープニングの始め・途中・扉の前）"""
    return {'outside': OPENING_VIEW, 'outside-mid': dict(x=0.6, z=10.5, yaw=0.03, pitch=0.05), 'outside-door': dict(x=0, z=5.0, yaw=0, pitch=0.03)}


def layout():
    q = math.pi / 2
    view = lambda x, z, yaw, pitch=0.03: dict(x=x, z=z, yaw=yaw, pitch=pitch)
    return {
        'version': 2,
        'eye': EYE,
        'spawn': {'x': 0, 'z': -1, 'yaw': 0},
        'views': {
            'entrance': view(0, -1, 0, 0.04),
            'room1': view(2.6, -7.4, 1.16),
            'art': view(1.0, -9.5, -q, 0.02),
            'court': view(-4.2, -13.8, -0.75, 0.05),
            'room2': view(-6.4, -14.2, 0.35),
            'room3': view(-3.4, -27.4, -q - 0.35),
            'room4': view(9.6, -20.6, math.pi - 0.35),
            'small': view(5.0, -1.2, -1.1),
            'michan': view(-4.8, -4.7, 2.0, -0.02),
            'annex': view(12.0, -13.9, -q),
        },
        'doorHeight': DOOR_H,
        'colliders': colliders(),
        'doors': DOORS + [g['door'] for g in GLASSES],
        'slots': SLOTS,
        'portrait': PORTRAIT,
        'cat': CAT,
        'doorCat': DOOR_CAT,
        'annex': {'step': ANNEX_STEP, 'colliders': _walls([ANNEX], [d for d in DOORS if d['id'] == '4-annex'] + [ANNEX_END]),
                  'slots': ANNEX_SLOTS, 'end': ANNEX_END},
        'rooms': {name: _box(r) for name, r in ROOMS.items()},
        'lightmaps': {},
        'probes': {},
        'surfaces': {},
    }


def write_layout(path, **extra):
    data = {**layout(), **extra}
    with open(path, 'w', encoding='utf8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write('\n')
