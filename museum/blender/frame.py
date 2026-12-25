"""額と、入口の柵。額は金茶の木の、平らで細い枠。角と辺の部品に分け、ブラウザで絵の大きさに合わせて並べる。

部品の原点は外側の左上の角。右が +x、下が -y、手前が +z（額を壁に掛けたときの向き）。
"""
import math

import building
import dims as D
import materials

# 断面：外側からの距離と、壁からの高さ。内側に一段低い縁を付ける
PROFILE = [(0, 0), (0, 0.040), (0.003, 0.044), (0.037, 0.044), (0.040, 0.041), (0.040, 0.030), (D.RAIL, 0.027), (D.RAIL, 0.010)]


def _part(name, mat, runs):
    """runs … 断面の点ごとの (始点, 終点) を返す関数。木目は長い向きにそろえる"""
    b = building.Builder(name, 'frame_wood')
    for run in runs:
        across = 0
        for (d0, h0), (d1, h1) in zip(PROFILE, PROFILE[1:]):
            step = math.hypot(d1 - d0, h1 - h0)
            (a, b0), (c, e) = run(d0), run(d1)
            pts = [(*a, h0), (*c, h1), (*e, h1), (*b0, h0)]
            length = lambda p: abs(p[0]) + abs(p[1])
            uv = [(across, length(a)), (across + step, length(c)), (across + step, length(e)), (across, length(b0))]
            if a == b0 or c == e:   # 角の先はとがる
                keep = [i for i, p in enumerate(pts) if p not in pts[:i]]
                pts, uv = [pts[i] for i in keep], [uv[i] for i in keep]
            if len(pts) >= 3:
                b.quad(pts, [(u / 0.6, v / 0.6) for u, v in uv])
            across += step
    obj = b.finish(lightmap=False)
    obj.data.color_attributes.remove(obj.data.color_attributes['Color'])
    obj.data.materials.append(mat)
    return obj


def _gate(mats):
    """閉じた部屋の入口に立てる、真鍮の柱と赤いロープ。原点は入口の真ん中の床。x が入口の幅の向き"""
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
    c, wood = D.CORNER, mats['frame_wood']
    top = lambda d: ((d, -d), (c, -d))          # 角の上の辺（留め継ぎ）
    left = lambda d: ((d, -c), (d, -d))         # 角の左の辺
    return [
        _part('corner', wood, [top, left]),
        _part('edge', wood, [lambda d: ((0, -d), (D.EDGE, -d))]),
        *_gate(mats),
    ]
