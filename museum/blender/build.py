"""美術館を Blender で作って書き出す入口。

使い方（リポジトリの一番上で）:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 \
    -P museum/blender/build.py -- --out museum/public/models --quality final [--only layout|building|frame|exterior|cat]

--bake 名前,名前  … その物だけ焼き直す。部屋の名前なら、その部屋の映り込み（ほかのファイルには触らない。空文字なら全部使い回す）
--reference フォルダ … 見本画像も描く
"""
import argparse
import json
import sys
from pathlib import Path

import bpy

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True

import bake  # noqa: E402
import building  # noqa: E402
import cat  # noqa: E402
import dims  # noqa: E402
import exterior  # noqa: E402
import frame  # noqa: E402
import images  # noqa: E402
import materials  # noqa: E402
import rose  # noqa: E402
import studio  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument('--out', required=True)
parser.add_argument('--quality', choices=['draft', 'final'], default='draft')
parser.add_argument('--only', choices=['layout', 'building', 'frame', 'exterior', 'cat'])
parser.add_argument('--bake')
parser.add_argument('--reference')
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
out = Path(args.out).resolve()
out.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)

final = args.quality == 'final'

if args.only == 'layout':
    # 光と映り込みの情報は、前回の書き出しのものを残す
    old = json.loads((out / 'layout.json').read_text(encoding='utf8')) if (out / 'layout.json').exists() else {}
    dims.write_layout(out / 'layout.json', **{k: old[k] for k in ('fov', 'exposure', 'probes', 'lightmaps', 'vertexLight', 'surfaces') if k in old})
    sys.exit()

only = None if args.bake is None else set(filter(None, args.bake.split(',')))
FONT = materials.TEX / 'CormorantGaramond.ttf'


def previous(name):
    """前回の書き出しの情報。一部だけ焼き直すときに引き継ぐ"""
    return {} if only is None else json.loads((out / f'{name}.json').read_text(encoding='utf8'))


def write_scene(name, extra, old):
    """光を焼き付けて GLB に書き出す。extra に、ブラウザへ渡す情報を足して返す"""
    bake.setup(final)
    extra['lightmaps'] = bake.lightmaps(out, final, only, old.get('lightmaps'))
    extra['lightmaps'] |= bake.paint(out, final, only, old.get('lightmaps'))
    for obj in [o for o in bpy.data.objects if o.get('painted')]:
        studio.strip(obj)
    extra['vertexLight'] = bake.tree_light()
    things = [o for o in bpy.data.objects if o.get('material')]
    extra['surfaces'] = {o.name: {'probe': o['probe'], 'box': bool(o['box']), 'vertex': bool(o.get('vertex_light')), 'painted': bool(o.get('painted'))} for o in things}
    bake.export([o for o in things if not o.get('vertex_light')], out / f'{name}.glb')
    bake.export([o for o in things if o.get('vertex_light')], out / f'{name}_trees.glb', trees=True)
    return extra


if args.only in (None, 'cat'):
    cat.export(out / 'cat.glb')
    bpy.ops.wm.read_factory_settings(use_empty=True)

mats = materials.make_all()

if args.only in (None, 'frame'):
    parts = [*frame.build(mats), rose.build()]
    bake.export(parts, out / 'frame.glb')
    for obj in parts:
        bpy.data.objects.remove(obj)

if args.only in (None, 'building'):
    building.build(FONT)
    materials.assign(mats)
    studio.build()
    bake.setup(final)
    bake.lights()
    if args.reference:
        bake.references(Path(args.reference).resolve(), final)
    old = previous('layout')
    extra = {'fov': bake.FOV, 'exposure': 2 ** bake.EXPOSURE, 'probes': bake.probes(out, final, only=only, before=old.get('probes'))}
    dims.write_layout(out / 'layout.json', **write_scene('building', extra, old))

if args.only in (None, 'exterior'):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = materials.make_all()
    exterior.build(FONT)
    materials.assign(mats)
    bake.setup(final)
    sky, turn = bake.outside_lights()
    if args.reference:
        bake.references(Path(args.reference).resolve(), final, dims.outside_views())
    x0, x1, near = dims.YARD
    old = previous('exterior')
    extra = {'view': dims.OPENING_VIEW, 'probes': bake.probes(out, final, {'yard': (x0, x1, dims.MASS[2], near, 40.0)}, only, old.get('probes'))}
    window = {'azimuth': 75, 'low': -3, 'high': 68}
    extra['sky'] = {**window, 'file': 'sky.webp', 'scale': round(bake.SKY * images.encode_hdr(
        exterior.sky_window(sky, turn, **window), out / 'sky.webp', 86, 99.5), 5)}
    (out / 'exterior.json').write_text(json.dumps(write_scene('exterior', extra, old), ensure_ascii=False, indent=1) + '\n', encoding='utf8')
