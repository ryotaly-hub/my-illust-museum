"""美術館を Blender で作って書き出す入口。

使い方（リポジトリの一番上で）:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 \
    -P museum/blender/build.py -- --out museum/public/models --quality final [--only layout|building|frame]
"""
import argparse
import sys
from pathlib import Path

import bpy

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True

import building  # noqa: E402
import dims  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument('--out', required=True)
parser.add_argument('--quality', choices=['draft', 'final'], default='draft')
parser.add_argument('--only', choices=['layout', 'building', 'frame'])
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
out = Path(args.out).resolve()
out.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)

if args.only == 'layout':
    building.build()
    dims.write_layout(out / 'layout.json')
    print('面の数:', sum(len(o.data.loop_triangles) or len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'))
