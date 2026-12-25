"""質感。画像は textures/ から作り、GLB に入れる大きさに縮めて work/ に置く。"""
from pathlib import Path

import bpy
import numpy as np

import images

HERE = Path(__file__).resolve().parent
TEX = HERE / 'textures'
WORK = TEX / 'work'

# 質感用 UV は 1m = 1 目盛り。画像 1 枚が何 m 分かで割る
METERS = {'travertine_wall': 2.4, 'travertine_floor': 2.4, 'oak': 1.2, 'oak_floor': 1.2, 'gravel': 1.6, 'paint': 1.6, 'carpet': 0.8}

# 数値だけの質感: 色（リニア）, 金属, 粗さ
FLAT = {
    'plaster': ((0.60, 0.57, 0.51), 0, 0.9),
    'brass': ((0.78, 0.50, 0.19), 1, 0.24),
    'dark_metal': ((0.10, 0.085, 0.07), 1, 0.42),
    'leather': ((0.11, 0.04, 0.02), 0, 0.42),
    'water': ((0.012, 0.045, 0.05), 0, 0.02),
    'bark': ((0.20, 0.16, 0.12), 0, 0.9),
    'leaf': ((0.16, 0.20, 0.09), 0, 0.6),
    'hedge': ((0.022, 0.034, 0.012), 0, 0.9),
    'velvet': ((0.20, 0.008, 0.015), 0, 0.85),
}


def _stone(name, mix, gain, rough):
    """トラバーチン。色を白っぽく寄せ、粗さを仕上げに合わせる"""
    size = 1024
    color = images.to_linear(images.load(TEX / 'travertine_Color.jpg', size))
    mean = color.mean(axis=(0, 1))
    target = np.array([0.80, 0.765, 0.70])
    color = (color / mean) ** mix * target * gain
    r = images.load(TEX / 'travertine_Roughness.jpg', size)[:, :, 1]
    r = np.clip(rough + (r - r.mean()) * 0.5, 0.04, 1)
    orm = np.stack([np.ones_like(r), r, np.zeros_like(r)], axis=2)
    return (images.save_webp(images.to_srgb(color), WORK / f'{name}_color.webp', 88),
            images.save_webp(orm, WORK / f'{name}_orm.webp', 85))


def _image_node(nodes, img, data=True):
    node = nodes.new('ShaderNodeTexImage')
    node.image = img
    img.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
    return node


def principled(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    return mat, nodes, links, next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')


def textured(name, color, orm=None, normal=None, normal_strength=1.0, metallic=0, vertex_shade=False, rough=0.5):
    mat, nodes, links, bsdf = principled(name)
    uv = nodes.new('ShaderNodeUVMap')
    uv.uv_map = 'UVMap'
    base = _image_node(nodes, color, data=False)
    links.new(uv.outputs[0], base.inputs[0])
    out = base.outputs[0]
    if vertex_shade:
        attr = nodes.new('ShaderNodeVertexColor')
        attr.layer_name = 'Color'
        mul = nodes.new('ShaderNodeMix')
        mul.data_type, mul.blend_type = 'RGBA', 'MULTIPLY'
        mul.inputs[0].default_value = 1
        links.new(out, mul.inputs[6])
        links.new(attr.outputs[0], mul.inputs[7])
        out = mul.outputs[2]
    links.new(out, bsdf.inputs['Base Color'])
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = rough
    if orm:
        node = _image_node(nodes, orm)
        links.new(uv.outputs[0], node.inputs[0])
        split = nodes.new('ShaderNodeSeparateColor')
        links.new(node.outputs[0], split.inputs[0])
        links.new(split.outputs[1], bsdf.inputs['Roughness'])
        if metallic:
            links.new(split.outputs[2], bsdf.inputs['Metallic'])
    if normal:
        node = _image_node(nodes, normal)
        links.new(uv.outputs[0], node.inputs[0])
        nm = nodes.new('ShaderNodeNormalMap')
        nm.uv_map = 'UVMap'
        nm.inputs[0].default_value = normal_strength
        links.new(node.outputs[0], nm.inputs[1])
        links.new(nm.outputs[0], bsdf.inputs['Normal'])
    return mat


def make_all():
    WORK.mkdir(parents=True, exist_ok=True)
    mats = {}
    color, orm = _stone('wall', 0.75, 1.0, 0.62)
    mats['travertine_wall'] = textured('travertine_wall', color, orm, vertex_shade=True)
    color, orm = _stone('floor', 0.9, 0.86, 0.11)
    mats['travertine_floor'] = textured('travertine_floor', color, orm, vertex_shade=True)

    # 塗り壁：ローラーの細かい凹凸と、ごくうすいむら。色は頂点の色で付ける
    n = images.noise
    tone = 0.93 + 0.016 * n(1024, 60, 1) + 0.010 * n(1024, 14, 2) + 0.008 * n(1024, 1.2, 3)
    warm = 0.006 * n(1024, 90, 4)
    color = images.save_webp(images.to_srgb(np.stack([tone + warm, tone, tone - warm], axis=2)), WORK / 'paint_color.webp', 88)
    relief = images.bumps(0.00022 * n(1024, 1.6, 5) + 0.0005 * n(1024, 9, 6), METERS['paint'] / 1024)
    mats['paint'] = textured('paint', color, None, images.save_webp(relief, WORK / 'paint_normal.webp', 85), 0.7, vertex_shade=True, rough=0.72)

    # カーペット：短い毛足のざらつき
    tone = np.clip(1 + 0.20 * n(1024, 0.9, 7) + 0.06 * n(1024, 3, 8) + 0.025 * n(1024, 60, 9), 0.2, 2)[..., None]
    color = images.save_webp(images.to_srgb(tone * np.array([0.125, 0.092, 0.060])), WORK / 'carpet_color.webp', 80)
    relief = images.bumps(0.0009 * n(1024, 1.3, 7) + 0.0003 * n(1024, 4, 8), METERS['carpet'] / 1024)
    mats['carpet'] = textured('carpet', color, None, images.save_webp(relief[::2, ::2], WORK / 'carpet_normal.webp', 75), 0.8, rough=0.96)

    oak = images.to_linear(images.load(TEX / 'oak_diff.jpg', 1024))
    oak = (oak / oak.mean(axis=(0, 1))) * np.array([0.47, 0.315, 0.19])
    oak_color = images.save_webp(images.to_srgb(oak), WORK / 'oak_color.webp', 88)
    r = images.load(TEX / 'oak_rough.jpg', 1024)[:, :, 1]
    r = np.clip(0.48 + (r - r.mean()) * 0.6, 0.1, 1)
    oak_orm = images.save_webp(np.stack([np.ones_like(r), r, np.zeros_like(r)], axis=2), WORK / 'oak_orm.webp', 85)
    oak_normal = images.save_webp(images.load(TEX / 'oak_nor_gl.jpg', 1024), WORK / 'oak_normal.webp', 85)
    mats['oak'] = textured('oak', oak_color, oak_orm, oak_normal, 0.5)
    mats['oak_floor'] = mats['oak']
    # 額：金茶に仕上げた木
    golden = images.save_webp(images.to_srgb(oak / oak.mean(axis=(0, 1)) * np.array([0.43, 0.215, 0.062]))[:512, :512], WORK / 'frame_wood_color.webp', 88)
    mats['frame_wood'] = textured('frame_wood', golden, rough=0.36)

    gravel = images.to_linear(images.load(TEX / 'gravel_diff.jpg', 512))
    gravel = (gravel / gravel.mean(axis=(0, 1))) ** 0.8 * np.array([0.60, 0.565, 0.50])
    gravel_color = images.save_webp(images.to_srgb(np.clip(gravel, 0, 1)), WORK / 'gravel_color.webp', 80)
    gravel_normal = images.save_webp(images.load(TEX / 'gravel_nor_gl.jpg', 512), WORK / 'gravel_normal.webp', 80)
    mats['gravel'] = textured('gravel', gravel_color, None, gravel_normal, 1.0)

    for name, (rgb, metallic, rough) in FLAT.items():
        mat, nodes, links, bsdf = principled(name)
        bsdf.inputs['Base Color'].default_value = (*rgb, 1)
        bsdf.inputs['Metallic'].default_value = metallic
        bsdf.inputs['Roughness'].default_value = rough
        mats[name] = mat

    mat, nodes, links, bsdf = principled('pen')   # 色は頂点の色から取る
    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Color'
    links.new(attr.outputs[0], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.28
    mats['pen'] = mat

    mat, nodes, links, bsdf = principled('lamp')   # 外の入口の天井に埋めた照明
    bsdf.inputs['Base Color'].default_value = (0, 0, 0, 1)
    bsdf.inputs['Emission Color'].default_value = (1, 0.80, 0.56, 1)
    bsdf.inputs['Emission Strength'].default_value = 9
    mats['lamp'] = mat

    mat, nodes, links, bsdf = principled('laylight')   # 天窓の、光る乳白のガラス
    bsdf.inputs['Base Color'].default_value = (0, 0, 0, 1)
    bsdf.inputs['Emission Color'].default_value = (1, 0.93, 0.83, 1)
    bsdf.inputs['Emission Strength'].default_value = 2
    mats['laylight'] = mat

    mat, nodes, links, bsdf = principled('glass')
    bsdf.inputs['Base Color'].default_value = (0.9, 0.96, 0.95, 1)
    bsdf.inputs['Roughness'].default_value = 0.02
    bsdf.inputs['Alpha'].default_value = 0.08
    mats['glass'] = mat
    return mats


def assign(mats):
    for obj in bpy.data.objects:
        key = obj.get('material')
        if not key:
            continue
        obj.data.materials.clear()
        obj.data.materials.append(mats[key])
        scale = METERS.get(key)
        if scale:
            layer = obj.data.uv_layers['UVMap']
            uv = np.empty(len(layer.uv) * 2, np.float32)
            layer.uv.foreach_get('vector', uv)
            layer.uv.foreach_set('vector', uv / scale)
        if 'Color' in obj.data.color_attributes and not (key.startswith(('travertine', 'pen', 'paint')) or obj.get('vertex_light')):
            obj.data.color_attributes.remove(obj.data.color_attributes['Color'])
