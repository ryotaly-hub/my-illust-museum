"""美術館を Blender で作って書き出す入口。

使い方（リポジトリの一番上で）:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 \
    -P museum/blender/build.py -- --out museum/public/models --quality final [--only layout|building|frame]

--bake 名前,名前  … その物だけ焼き直す（ほかは前回の結果を使う。空文字なら全部使い回す）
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
import dims  # noqa: E402
import frame  # noqa: E402
import materials  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument('--out', required=True)
parser.add_argument('--quality', choices=['draft', 'final'], default='draft')
parser.add_argument('--only', choices=['layout', 'building', 'frame'])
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

mats = materials.make_all()

if args.only != 'building':
    parts = frame.build(mats)
    bake.export(parts, out / 'frame.glb')
    for obj in parts:
        bpy.data.objects.remove(obj)

if args.only != 'frame':
    building.build(materials.TEX / 'CormorantGaramond.ttf')
    materials.assign(mats)
    bake.setup(final)
    bake.lights()
    if args.reference:
        bake.references(Path(args.reference).resolve(), final)
    only = None if args.bake is None else set(filter(None, args.bake.split(',')))
    extra = {'fov': bake.FOV, 'exposure': 2 ** bake.EXPOSURE, 'probes': bake.probes(out, final)}
    bake.setup(final)
    extra['lightmaps'] = bake.lightmaps(out, final, only)
    extra['vertexLight'] = bake.tree_light()
    extra['surfaces'] = {o.name: {'probe': o['probe'], 'box': bool(o['box'])} for o in bpy.data.objects if o.get('material')}
    bake.export([o for o in bpy.data.objects if o.get('material')], out / 'building.glb')
    dims.write_layout(out / 'layout.json', **extra)
