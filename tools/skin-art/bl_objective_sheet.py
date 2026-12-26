"""Review renders of the capturable structures (not shipped).

    blender -b --factory-startup -P bl_objective_sheet.py -- states <pack dir> <out dir> [<key> ...]
    blender -b --factory-startup -P bl_objective_sheet.py -- strip <pack dir> <out png> <name>=<glb>@<world units a model unit> ...

states: each LOD0 model in its unheld state (no house colour: the authored yellow-and-black stripes and orange) and held in a player's
colour (HELD below: red or blue), at the RTS camera's angle; writes <out>/<key>_unheld.png, <out>/<key>_held.png and <out>/<key>_held_cut.png
(held, on a transparent ground, for the "at game size" strip). The holder's colour is applied as the game does: EA's ZHCA rule weighted by
the team mask (hue and saturation from the house colour, value kept) on a textured material, the house colour itself on an authored part
whose material is gen.teamColor "mesh" (TRIM, BAND, the factory door's hazard rail).
strip: every built structure's LOD1 (the model the game plays) at 4.5 world units a metre, in a row on one ground beside the reference
buildings given (each at its own binding scale, unit-bindings.json), seen square from the side so heights compare; prints each one's
drawn height in world units and its place in the image as `[strip] <name> <height> <x px>`.
"""
import bpy, colorsys, json, math, os, sys
from mathutils import Vector, Quaternion

argv = sys.argv[sys.argv.index('--') + 1:]
MODE, PACK = argv[0], argv[1]
scene = bpy.context.scene
KEYS = [('misfirecannon', 'misfire-cannon', 'u2050.obj.MisfireCannon', 'Misfiring Cannon'), ('dronetower', 'drone-tower', 'u2050.obj.DroneTower', 'Drone Tower'),
        ('warfactory', 'war-factory', 'u2050.obj.WarFactory', 'War Factory'), ('solartower', 'solar-tower', 'u2050.obj.SolarTower', 'Solar Tower')]
STATES = [('unheld', None, False), ('held', 'HELD', True)]
HELD = {'misfirecannon': '#2f6de0', 'warfactory': '#2f6de0', 'dronetower': '#e0382c', 'solartower': '#e0382c'}   # skirmishSetup.ts Blue, Red
WORLD_PER_METRE = 4.5


def reset():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    for c in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.lights, bpy.data.cameras):
        for x in list(c):
            if x.users == 0: c.remove(x)


def team_nodes(mat, mask_path, hexcol):
    """Inserts the house-colour recolour between the base texture and the shader: rgb' = mix(rgb, hsv(hue_h, sat*sat_h, val), mask)."""
    nt = mat.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    if not bsdf.inputs['Base Color'].links: return
    link = bsdf.inputs['Base Color'].links[0]; tex = link.from_node
    if tex.type != 'TEX_IMAGE': return
    r, g, b = (int(hexcol[i:i + 2], 16) / 255 for i in (1, 3, 5)); h, s, v = colorsys.rgb_to_hsv(r, g, b)
    sep = nt.nodes.new('ShaderNodeSeparateColor'); sep.mode = 'HSV'
    nt.links.new(tex.outputs['Color'], sep.inputs['Color'])
    mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = s
    nt.links.new(sep.outputs['Green'], mul.inputs[0])
    comb = nt.nodes.new('ShaderNodeCombineColor'); comb.mode = 'HSV'
    comb.inputs['Red'].default_value = h; nt.links.new(mul.outputs[0], comb.inputs['Green']); nt.links.new(sep.outputs['Blue'], comb.inputs['Blue'])
    mt = nt.nodes.new('ShaderNodeTexImage'); mt.image = bpy.data.images.load(mask_path); mt.image.colorspace_settings.name = 'Non-Color'
    uv = tex.inputs['Vector'].links[0].from_socket if tex.inputs['Vector'].links else None
    if uv: nt.links.new(uv, mt.inputs['Vector'])
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
    nt.links.new(mt.outputs['Color'], mix.inputs['Factor']); nt.links.new(tex.outputs['Color'], mix.inputs['A']); nt.links.new(comb.outputs['Color'], mix.inputs['B'])
    nt.links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])


def setup_world(w_px, h_px):
    scene.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in {e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items} else 'BLENDER_EEVEE_NEXT'
    scene.render.resolution_x, scene.render.resolution_y = w_px, h_px
    scene.render.film_transparent = False
    w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.42, 0.45, 0.5, 1); w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.9
    try: scene.view_settings.view_transform = 'AgX'
    except TypeError: pass


def ground(size=200):
    bpy.ops.mesh.primitive_plane_add(size=size, location=(0, 0, 0))
    g = bpy.context.object; m = bpy.data.materials.new('ground'); m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.16, 0.19, 0.12, 1)
    m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1.0
    g.data.materials.append(m)


def sun():
    s = bpy.data.lights.new('sun', 'SUN'); s.energy = 4.2; s.angle = math.radians(3)
    so = bpy.data.objects.new('sun', s); scene.collection.objects.link(so)
    so.rotation_euler = (math.radians(42), 0, math.radians(-35))


def camera(target, dist, el_deg, az_deg, ortho=None, lens=70):
    cam = bpy.data.cameras.new('cam'); cam.lens = lens
    if ortho: cam.type = 'ORTHO'; cam.ortho_scale = ortho
    cam.clip_end = 5000
    co = bpy.data.objects.new('cam', cam); scene.collection.objects.link(co); scene.camera = co
    el, az = math.radians(el_deg), math.radians(az_deg)
    co.location = target + Vector((dist * math.cos(el) * math.cos(az), dist * math.cos(el) * math.sin(az), dist * math.sin(el)))
    co.rotation_euler = (target - co.location).to_track_quat('-Z', 'Y').to_euler()
    return co


def bounds(objs):
    lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c); lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return lo, hi


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    return [o for o in bpy.data.objects if o not in before]


def chain(o):
    while o: yield o; o = o.parent


def srgb_lin(c): return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def dress(objs, hidden, hexcol, mask_dir):
    for o in objs:
        if any(a.name in hidden for a in chain(o)): o.hide_render = True
        if o.type == 'MESH' and hexcol:
            for m in o.data.materials:
                gen = m.get('gen') if m else None
                mask = gen.get('teamMask') if gen else None
                if gen and gen.get('teamColor') == 'mesh' and not m.get('_team_done'):
                    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
                    bsdf.inputs['Base Color'].default_value = (*(srgb_lin(int(hexcol[i:i + 2], 16) / 255) for i in (1, 3, 5)), 1); m['_team_done'] = 1
                if mask and not m.get('_team_done') and os.path.exists(os.path.join(mask_dir, mask)):
                    team_nodes(m, os.path.join(mask_dir, mask), hexcol); m['_team_done'] = 1


def pose(key, held):
    """The pose a still shows: the solar array tracking while held (ARRAY tilted by the batch's objective.tilt, default 24 degrees, as
    solartower.track)."""
    if key == 'solartower' and held and bpy.data.objects.get('ARRAY'):
        batch = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'objectives-batch.json')))
        tilt = float(next((u.get('objective', {}).get('tilt', 24) for u in batch['units'] if u['slug'] == 'solar-tower'), 24))
        yw = bpy.data.objects['ARRAY']; yw.rotation_mode = 'QUATERNION'   # as bl_objective_parts.py keys it: in the world's axes
        P = yw.parent.matrix_world.to_quaternion() if yw.parent else Quaternion()
        R = Quaternion((0, 0, 1), math.radians(-38)) @ Quaternion((0, 1, 0), math.radians(tilt))   # facing the review camera
        yw.rotation_quaternion = P.inverted() @ R @ P @ yw.rotation_quaternion
    bpy.context.view_layer.update()


def built():
    for key, slug, uid, label in KEYS:
        if os.path.exists(os.path.join(PACK, 'visual-states', f'{uid}.json')): yield key, slug, uid, label


def states():
    out = argv[2]; only = set(argv[3:]); os.makedirs(out, exist_ok=True)
    setup_world(900, 900)
    for key, slug, uid, label in built():
        if only and key not in only: continue
        st = json.load(open(os.path.join(PACK, 'visual-states', f'{uid}.json')))['parts'][0]['states']
        for name, hexcol, held in STATES + [('held_cut', 'HELD', True)]:
            hexcol = HELD[key] if hexcol == 'HELD' else hexcol
            reset(); sun()
            if name != 'held_cut': ground()
            scene.render.film_transparent = name == 'held_cut'
            objs = import_glb(os.path.join(PACK, 'models', f'{slug}.glb'))
            dress(objs, set(st[1 if held else 0]['hiddenNodes']), hexcol, PACK); pose(key, held)
            lo, hi = bounds([o for o in objs if o.type == 'MESH' and not o.hide_render])
            span = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
            camera(Vector((0.5 * (lo.x + hi.x), 0.5 * (lo.y + hi.y), 0.45 * hi.z)), 3.3 * span, 32, -38)
            scene.render.filepath = os.path.join(out, f'{key}_{name}.png')
            bpy.ops.render.render(write_still=True)
            print('[sheet] wrote', scene.render.filepath, flush=True)
    scene.render.film_transparent = False


def strip():
    out = argv[2]; refs = argv[3:]
    setup_world(2400, 900)
    reset(); ground(4000); sun()
    row = []   # (name, objects, world units a model unit)
    for r in refs:
        name, rest = r.split('=', 1); path, s = rest.rsplit('@', 1)
        row.append((name, import_glb(path), float(s)))
    for key, slug, uid, label in built():
        st = json.load(open(os.path.join(PACK, 'visual-states', f'{uid}.json')))['parts'][0]['states']
        objs = import_glb(os.path.join(PACK, 'models', f'{slug}_lod1.glb'))
        dress(objs, set(st[1]['hiddenNodes']), HELD[key], PACK); pose(key, True)
        row.append((label, objs, WORLD_PER_METRE))
    x = 0.0; gap = 14.0; placed = []
    for name, objs, s in row:
        roots = [o for o in objs if o.parent is None]
        for o in roots: o.scale = (o.scale[0] * s, o.scale[1] * s, o.scale[2] * s)
        bpy.context.view_layer.update()
        lo, hi = bounds([o for o in objs if o.type == 'MESH' and not o.hide_render])
        for o in roots: o.location += Vector((x - lo.x, -0.5 * (lo.y + hi.y), -lo.z))
        bpy.context.view_layer.update()
        lo, hi = bounds([o for o in objs if o.type == 'MESH' and not o.hide_render])
        placed.append((name, lo, hi)); x = hi.x + gap
    total = x - gap; top = max(h.z for _, _, h in placed)
    aspect = scene.render.resolution_x / scene.render.resolution_y
    width = max(total * 1.06, top * 1.22 * aspect); height = width / aspect
    co = camera(Vector((0.5 * total, 0, 0.42 * height)), 3000, 8, -90, ortho=width)
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    # image x of each one's centre and its top: orthographic, so a straight map from world x / z
    for name, lo, hi in placed:
        cx = 0.5 * (lo.x + hi.x)
        px = (cx - (0.5 * total - 0.5 * width)) / width * scene.render.resolution_x
        print('[strip]', json.dumps({'name': name, 'height': round(hi.z - lo.z, 1), 'x': round(px), 'width_wu': round(width, 2)}), flush=True)


{'states': states, 'strip': strip}[MODE]()
