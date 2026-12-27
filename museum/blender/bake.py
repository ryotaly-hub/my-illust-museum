"""光の設定・焼き付け・映り込み画像・見本画像・GLB の書き出し。"""
import math
import time

import bpy
import numpy as np
from mathutils import Vector

import building
import dims as D
import images
import materials

FOV = 60          # 縦の画角（ブラウザと同じ）
EXPOSURE = 0.35   # 明るさの調整（段）。ブラウザには 2^EXPOSURE を渡す

METAL = {'brass', 'metal', 'sign', 'annex_metal', 'front_handle', 'ext_metal', 'ext_sign', 'ext_handle_l', 'ext_handle_r'}
SMALL = METAL | {'court_water', 'leather', 'reveal', 'annex_wood', 'annex_plug', 'court_planter', 'ext_lamps'}
LARGE = {'ext_walls', 'ext_ground', 'ext_path', 'ext_wood'}   # 外観は入館したら捨てるので、大きくしてよい
WARM = (1.0, 0.76, 0.50)
SKY = 1.0        # 外の空の明るさ
SOFT = (1.0, 0.90, 0.78)   # 木の床の照り返しで部屋ごと橙になるみっちゃんの間は、白めの光にする


def light_size(name, final):
    # 部屋が多いので、iPhone のメモリに収まるよう壁と床で 1024 にする
    size = 2048 if name in LARGE else 256 if name in SMALL else 1024 if name == 'wood' or name.endswith(('_walls', '_floor')) else 512
    return size if final else max(128, size // 2)


def setup(final):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type == 'METAL'
    c = scene.cycles
    c.device = 'GPU'
    c.samples = 160 if final else 64
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces = 10, 6, 3
    c.caustics_reflective = c.caustics_refractive = False
    c.sample_clamp_indirect = 8
    c.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'   # ブラウザの main.js の contrast と同じ考え方
    scene.view_settings.exposure = EXPOSURE


def lamp(name, kind, position, energy, color=(1, 1, 1), aim=None, **props):
    data = bpy.data.lights.new(name, kind)
    data.energy, data.color = energy, color
    for key, value in props.items():
        setattr(data, key, value)
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = building.web(position)
    if aim is not None:
        obj.rotation_euler = Vector(building.web(aim)).to_track_quat('-Z', 'Y').to_euler()
    return obj


def lights():
    world = bpy.data.worlds.new('sky')
    bpy.context.scene.world = world
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    background = next(n for n in nodes if n.type == 'BACKGROUND')
    # 上ほど青く、地平線は白っぽい、晴れた昼の空
    geo, sep = nodes.new('ShaderNodeTexCoord'), nodes.new('ShaderNodeSeparateXYZ')
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.0, (0.92, 0.95, 1.0, 1)
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.9, (0.36, 0.58, 0.95, 1)
    links.new(geo.outputs['Generated'], sep.inputs[0])
    links.new(sep.outputs[2], ramp.inputs[0])
    links.new(ramp.outputs[0], background.inputs[0])
    background.inputs[1].default_value = 2.2

    lamp('sun', 'SUN', (0, 20, 0), 11, (1.0, 0.92, 0.80), aim=D.SUN_DIR, angle=math.radians(0.9))
    for s in [*D.SLOTS, *D.ANNEX_SLOTS, D.PORTRAIT]:
        at, d = building.spot_of(s)
        lamp(f"art_{s['id']}", 'SPOT', at + d * 0.2, 400, WARM, aim=d, spot_size=math.radians(84), spot_blend=1.0, shadow_soft_size=0.05)
    # 部屋全体にまわる、やわらかい明かり。上と下から同じように当てて、壁に境目を作らない
    for name, (x0, x1, z0, z1, top) in D.ROOMS.items():
        if name in ('court', 'michan'):
            continue
        w, d = x1 - x0 - 0.4, z1 - z0 - 0.4
        for y, way, power in ((top - 0.03, -1, 2.2), (0.03, 1, 1.6)):
            fill = lamp(f'fill_{name}', 'AREA', ((x0 + x1) / 2, y, (z0 + z1) / 2), power * w * d, SOFT, aim=(0, way, 0.0001),
                        shape='RECTANGLE', size=w, size_y=d)
            fill.visible_camera = fill.visible_glossy = False
    # 玄関：壁を洗う光と、館名を照らす光
    x0, x1, z0, z1, top = D.ENTRANCE
    for x, aim in ((x0 + 0.75, (-0.45, -3, 0)), (x1 - 0.75, (0.45, -3, 0))):
        for z in (-1.3, -4.7):
            lamp('wash', 'SPOT', (x, top - 0.03, z), 260, WARM, aim=aim, spot_size=math.radians(85),
                 spot_blend=1.0, shadow_soft_size=0.05)
    for x in (-1.3, 1.3):
        lamp('name', 'SPOT', (x, top - 0.03, z0 + 1.3), 90, WARM, aim=(-x * 0.5, -0.75, -1.1),
             spot_size=math.radians(70), spot_blend=1, shadow_soft_size=0.05)
    mx0, mx1, mz0, mz1, mtop = D.MICHAN
    lamp('michan', 'AREA', ((mx0 + mx1) / 2, mtop - 0.05, (mz0 + mz1) / 2), 150, SOFT, aim=(0, -1, 0), size=2.4)
    window_light((mx1 - 0.5, mtop - 0.15, -3.9), (-3.0, -3.0, 3.6), 650)


def window_light(position, aim, energy):
    """アトリエの備品に斜めに差す、格子窓を通ったような光（窓の形は照明の側で作る）"""
    obj = lamp('studio', 'SPOT', position, energy, (1.0, 0.86, 0.66), aim=aim, spot_size=math.radians(100), spot_blend=0.1, shadow_soft_size=0.02)
    obj.data.use_nodes = True
    nodes, links = obj.data.node_tree.nodes, obj.data.node_tree.links
    emit = next(n for n in nodes if n.type == 'EMISSION')
    coord, split = nodes.new('ShaderNodeTexCoord'), nodes.new('ShaderNodeSeparateXYZ')
    links.new(coord.outputs['Normal'], split.inputs[0])

    def math_node(kind, a, b=None, c=None, smooth=None):
        node = nodes.new('ShaderNodeMapRange' if smooth else 'ShaderNodeMath')
        if smooth:
            node.interpolation_type = 'SMOOTHSTEP'
            node.inputs['From Min'].default_value, node.inputs['From Max'].default_value = smooth
        else:
            node.operation = kind
        for socket, value in zip(node.inputs, (a, b, c)):
            if isinstance(value, bpy.types.NodeSocket):
                links.new(value, socket)
            elif value is not None and not smooth:
                socket.default_value = value
        return node.outputs[0]

    depth, light = math_node('ABSOLUTE', split.outputs[2]), None
    for axis, half, step in ((0, 0.62, 0.31), (1, 0.42, 0.28)):
        at = math_node('DIVIDE', split.outputs[axis], depth)
        inside = math_node(None, math_node('SUBTRACT', half, math_node('ABSOLUTE', at)), smooth=(0.0, 0.025))
        bar = math_node(None, math_node('PINGPONG', math_node('ADD', at, half), step / 2), smooth=(0.012, 0.03))
        both = math_node('MULTIPLY', inside, bar)
        light = both if light is None else math_node('MULTIPLY', light, both)
    links.new(light, emit.inputs['Strength'])


def outside_lights():
    """外観の光。空の写真から太陽を取り除き、代わりに向きを決めた日差しを置く。空を回した角度を返す"""
    sky = bpy.data.images.load(str(materials.TEX / 'sky.hdr'))
    px = images.pixels_of(sky)
    bpy.data.images.remove(sky)
    y, x = np.unravel_index(px.sum(axis=2).argmax(), px.shape[:2])
    from_photo = -((x + 0.5) / px.shape[1] - 0.5) * 2 * math.pi
    sx, sy, sz = D.SUN_OUT
    turn = from_photo - math.atan2(sz, -sx)   # 日差しの来るほうへ、写真の太陽を合わせる（Blender の座標）
    px = np.minimum(px, 6)
    h, w = px.shape[:2]
    clean = bpy.data.images.new('sky', w, h, alpha=False, float_buffer=True)
    rgba = np.ones((h, w, 4), np.float32)
    rgba[:, :, :3] = px
    clean.pixels.foreach_set(rgba[::-1].ravel())
    clean.pack()

    world = bpy.data.worlds.new('outside')
    bpy.context.scene.world = world
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    background = next(n for n in nodes if n.type == 'BACKGROUND')
    coord, mapping, env = nodes.new('ShaderNodeTexCoord'), nodes.new('ShaderNodeMapping'), nodes.new('ShaderNodeTexEnvironment')
    env.image = clean
    mapping.inputs['Rotation'].default_value = (0, 0, turn)
    links.new(coord.outputs['Generated'], mapping.inputs[0])
    links.new(mapping.outputs[0], env.inputs[0])
    links.new(env.outputs[0], background.inputs[0])
    background.inputs[1].default_value = SKY
    lamp('sun', 'SUN', (0, 20, 0), 4.6, (1.0, 0.92, 0.80), aim=D.SUN_OUT, angle=math.radians(0.6))
    for x in (-1.4, 0, 1.4):
        lamp('porch', 'SPOT', (x, D.PORTAL[2] - 0.05, 1.05), 90, WARM, aim=(0, -1, -0.12), spot_size=math.radians(95),
             spot_blend=1, shadow_soft_size=0.05)
    return px, turn


def _glass(hidden):
    if 'glass' in bpy.data.objects:   # 外観にはガラスがない
        bpy.data.objects['glass'].hide_render = hidden


def _denoise(px):
    """OpenImageDenoise をコンポジターで通す"""
    h, w = px.shape[:2]
    src = bpy.data.images.new('noisy', w, h, alpha=False, float_buffer=True)
    rgba = np.ones((h, w, 4), np.float32)
    rgba[:, :, :3] = px
    src.pixels.foreach_set(rgba[::-1].ravel())
    src.pack()
    scene = bpy.data.scenes.new('denoise')
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = w, h, 100
    scene.render.engine = 'BLENDER_WORKBENCH'
    cam = bpy.data.objects.new('dcam', bpy.data.cameras.new('dcam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    tree = bpy.data.node_groups.new('denoise', 'CompositorNodeTree')
    tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    a, b, c = tree.nodes.new('CompositorNodeImage'), tree.nodes.new('CompositorNodeDenoise'), tree.nodes.new('NodeGroupOutput')
    a.image = src
    tree.links.new(a.outputs[0], b.inputs[0])
    tree.links.new(b.outputs[0], c.inputs[0])
    scene.compositing_node_group = tree
    scene.render.image_settings.file_format = 'OPEN_EXR'
    path = materials.WORK / 'denoised.exr'
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True, scene=scene.name)
    out = bpy.data.images.load(str(path))
    result = images.pixels_of(out)
    for img in (src, out):
        bpy.data.images.remove(img)
    bpy.data.scenes.remove(scene)
    bpy.data.node_groups.remove(tree)
    return result


def _bake_nodes(obj, image):
    for slot in obj.material_slots:
        nodes = slot.material.node_tree.nodes
        node = nodes.get('bake_target') or nodes.new('ShaderNodeTexImage')
        node.name, node.image = 'bake_target', image
        nodes.active = node


def lightmaps(out, final, only=None, before=None):
    """物ごとに受ける光だけを焼き付ける（色は含めない）。{名前: {file, scale}} を返す。
    only … 焼き直す物の名前。ほかは前回の情報（before）をそのまま使い、ファイルに触らない"""
    result = {}
    normal_maps = [(n, n.inputs[0].default_value) for m in bpy.data.materials if m.node_tree
                   for n in m.node_tree.nodes if n.type == 'NORMAL_MAP']
    for n, _ in normal_maps:
        n.inputs[0].default_value = 0     # 細かい凹凸はブラウザ側で付けるので、焼き付けには入れない
    white, _, _, bsdf = materials.principled('bake_white')
    bsdf.inputs['Base Color'].default_value = (0.7, 0.7, 0.7, 1)
    _glass(hidden=True)
    bake = bpy.context.scene.render.bake
    bake.use_pass_direct = bake.use_pass_indirect = True
    bake.use_pass_color = False
    bake.margin = 8
    for obj in [o for o in bpy.data.objects if o.get('lightmap')]:
        name = obj.name
        if only is not None and name not in only:
            result[name] = before[name]
            continue
        t = time.time()
        size = light_size(name, final)
        img = bpy.data.images.new(f'light_{name}', size, size, alpha=False, float_buffer=True)
        original = obj.data.materials[0]
        if name in METAL:
            obj.data.materials[0] = white   # 金属は拡散光を持たず真っ黒になるので、白い物として焼く
        _bake_nodes(obj, img)
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        obj.data.uv_layers.active = obj.data.uv_layers['Lightmap']
        bpy.ops.object.bake(type='DIFFUSE', use_clear=True)
        obj.data.uv_layers.active = obj.data.uv_layers['UVMap']
        obj.data.materials[0] = original
        px = _denoise(images.pixels_of(img))
        bpy.data.images.remove(img)
        print(f'焼き付け {name} {size}px {time.time() - t:.1f}秒', flush=True)
        file = f'light_{name}.webp'
        result[name] = {'file': file, 'scale': images.encode_hdr(px, out / file)}
    for n, value in normal_maps:
        n.inputs[0].default_value = value
    return result


def paint(out, final, only=None, before=None):
    """アトリエの備品は、色もつやも影も込みで焼き付ける。つやは、正面に立った人から見たもの"""
    scene, cam, result = bpy.context.scene, _camera(), {}
    x0, x1, z0, z1 = D.STUDIO
    cam.location = building.web(((x0 + x1) / 2, D.EYE, z0 - 1.6))
    b = scene.render.bake
    b.view_from, b.margin = 'ACTIVE_CAMERA', 6
    b.use_pass_color = True
    samples, scene.cycles.samples = scene.cycles.samples, 128 if final else 48
    for obj in [o for o in bpy.data.objects if o.get('painted')]:
        name = obj.name
        if only is not None and name not in only:
            result[name] = before[name]
            continue
        t = time.time()
        size = 2048 if final else 1024
        img = bpy.data.images.new(f'paint_{name}', size, size, alpha=False, float_buffer=True)
        _bake_nodes(obj, img)
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        obj.data.uv_layers.active = obj.data.uv_layers['Atlas']
        bpy.ops.object.bake(type='COMBINED', use_clear=True)
        px = _denoise(images.pixels_of(img))
        bpy.data.images.remove(img)
        file = f'paint_{name}.webp'
        result[name] = {'file': file, 'scale': images.encode_hdr(px, out / file, 88, 99.7)}
        print(f'焼き付け {name} {size}px {time.time() - t:.1f}秒', flush=True)
    b.view_from, scene.cycles.samples = 'ABOVE_SURFACE', samples
    return result


def tree_light():
    """木は頂点の色に、光を受けた色を焼き付ける。割った倍率を返す"""
    objs = [o for o in bpy.data.objects if o.get('vertex_light')]
    bake = bpy.context.scene.render.bake
    bake.target = 'VERTEX_COLORS'
    bake.use_pass_color = True
    colors = []
    for obj in objs:
        old = obj.data.color_attributes.get('Color')
        if old:
            obj.data.color_attributes.remove(old)
        attr = obj.data.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
        obj.data.color_attributes.active_color = attr
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.bake(type='DIFFUSE')
        attr = obj.data.color_attributes['Color']
        px = np.empty(len(attr.data) * 4, np.float32)
        attr.data.foreach_get('color', px)
        colors.append((attr, px))
    bake.target = 'IMAGE_TEXTURES'
    scale = float(max(np.percentile(px.reshape(-1, 4)[:, :3], 99.5) for _, px in colors))
    for attr, px in colors:
        px = np.clip(px.reshape(-1, 4) / scale, 0, 1)
        px[:, 3] = 1
        attr.data.foreach_set('color', px.ravel())
    return round(scale, 5)


def _camera():
    scene = bpy.context.scene
    if not scene.camera:
        cam = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
        scene.collection.objects.link(cam)
        scene.camera = cam
    return scene.camera


def probes(out, final, rooms=None, only=None, before=None):
    """部屋の中央から見た全周の画像。床や額への映り込みに使う。only と before は lightmaps と同じ（名前は部屋の名前）"""
    scene, cam = bpy.context.scene, _camera()
    cam.data.type = 'PANO'
    (cam.data if hasattr(cam.data, 'panorama_type') else cam.data.cycles).panorama_type = 'EQUIRECTANGULAR'
    # 画像の中央が +x（Three.js の決まり）
    cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.cycles.samples = 256 if final else 64
    result = {}
    for name, room in (rooms or D.ROOMS).items():
        if only is not None and name not in only:
            result[name] = before[name]
            continue
        width = 1024 if final and name not in ('small', 'michan', 'annex') else 512
        scene.render.resolution_x, scene.render.resolution_y = width, width // 2
        position = [(room[0] + room[1]) / 2, D.EYE, (room[2] + room[3]) / 2]
        if name == 'court':   # 上が空なので箱の天井を高くし、木の外側から描く
            room, position = (*room[:4], 40.0), [position[0], D.EYE, D.POOL[3] + 1.0]
        if name == 'yard':   # 水面に、入口の壁が映る位置
            position[2] = D.MASS[2] + 8
        cam.location = building.web(position)
        path = materials.WORK / f'probe_{name}.exr'
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(str(path))
        file = f'probe_{name}.webp'
        result[name] = {'file': file, 'scale': images.encode_hdr(images.pixels_of(img), out / file, top=99.5),
                        'position': position,
                        'box': {'min': [room[0], 0, room[2]], 'max': [room[1], room[4], room[3]]}}
        bpy.data.images.remove(img)
    return result


def references(folder, final, views=None):
    folder.mkdir(parents=True, exist_ok=True)
    scene, cam = bpy.context.scene, _camera()
    cam.data.type = 'PERSP'
    cam.data.sensor_fit = 'VERTICAL'
    cam.data.sensor_height = 24
    cam.data.lens_unit = 'MILLIMETERS'
    cam.data.lens = 12 / math.tan(math.radians(FOV / 2))
    _glass(hidden=False)
    scene.render.resolution_x, scene.render.resolution_y = (1600, 900) if final else (960, 540)
    scene.render.image_settings.file_format = 'PNG'
    scene.cycles.samples = 128 if final else 48
    for name, v in (views or D.layout()['views']).items():
        cam.location = building.web((v['x'], D.EYE, v['z']))
        cam.rotation_euler = (math.pi / 2 + v['pitch'], 0, v['yaw'])
        scene.render.filepath = str(folder / f'{name}.png')
        bpy.ops.render.render(write_still=True)


def export(objects, path, trees=False):
    """trees … 光を頂点の色に焼いた木。質感も向きも要らないので、省いて軽くする"""
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format='GLB', use_selection=True, export_image_format='WEBP',
        export_image_quality=88, export_animations=False, export_lights=False, export_cameras=False,
        export_vertex_color='NAME', export_vertex_color_name='Color', export_yup=True,
        export_normals=not trees, export_texcoords=not trees, export_materials='NONE' if trees else 'EXPORT')
