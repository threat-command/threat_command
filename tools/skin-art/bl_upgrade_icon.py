# Blender (headless): one 2050 upgrade icon, rendered from our own unit models in the studio light of the build icons.
#   blender -b --factory-startup -P bl_upgrade_icon.py -- <job.json>
# The job (written by render_upgrade_icons.py) names the models, how each is shown, the camera and the output:
#   {"out": "<png>", "res": 1024, "samples": 128, "probe": false,
#    "models": [{"glb": "<path>", "look": "solid|ghost|hologram", "keep": {region}, "rest": "drop|ghost|solid|hologram", "glow": {...},
#                "hologram": {...}, "copies": [[right, back, yaw], ...], "offset": [x, y, z], "yaw": 0, "scale": 1}],
#    "camera": {"azimuth": 32, "elevation": 24, "lens": 85, "fill": 0.86, "frame": "subject|all", "nudge": [dx, dy]},
#    "floor": "ground|hover|none", "lights": {"key": 1, "fill": 1, "rim": 1, "top": 1}, "ambient": 0.15, "exposure": 0}
# Models face +X (the engine's forward axis, bl_unit.py), Z up, +Y the unit's left. "azimuth" is measured from the model's front, counter-clockwise
# seen from above, so a positive azimuth puts the camera at the unit's left-front and the unit faces lower left, as in the concept renders the
# build icons are cut from. A region (`keep`) is a box in fractions of the model's bounds ({"min": [x, y, z], "max": [x, y, z]}), optionally
# narrowed by the base colour under each face ({"hue": [deg, deg], "sat": [lo, hi], "val": [lo, hi]}); its faces are the subject and the rest is
# dropped, ghosted (darker, greyer: the unit that carries the upgrade), kept solid or drawn as a hologram. `look` draws the subject as it is, ghosted,
# or as a Fray decoy's hologram; `glow` lets the texture's own bright parts emit light; `copies` repeats the model (a minefield).
# The film is transparent: the backdrop and the upgrade mark are added afterwards, the same for every icon. `probe: true` renders four small views
# (from the front, left, back and right) instead, to check a model's orientation.
import bpy, sys, json, math, colorsys
import numpy as np
from mathutils import Vector, Matrix

job = json.load(open(sys.argv[sys.argv.index('--') + 1]))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


# ---------------------------------------------------------------- models
def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def verts(o):
    """World-space vertices as drawn (an infantry model's skin deformed by its armature, a primitive's bevel applied)."""
    eo = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); me = eo.to_mesh(); n = len(me.vertices)
    co = np.empty(n * 3, dtype=np.float32); me.vertices.foreach_get('co', co); co = co.reshape(n, 3)
    m = np.array(eo.matrix_world); eo.to_mesh_clear()
    return co @ m[:3, :3].T + m[:3, 3]


def base_image(o):
    for slot in o.material_slots:
        m = slot.material
        if m is None or not m.use_nodes: continue
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED' and n.inputs['Base Color'].links:
                src = n.inputs['Base Color'].links[0].from_node
                if src.type == 'TEX_IMAGE': return src.image
    return None


def face_colours(o, px=1024):
    """The base colour (sRGB, 0..1) under each face, sampled at the face's UV centre from a copy of its texture shrunk to px."""
    img = base_image(o)
    me = o.data; nf = len(me.polygons)
    if img is None or not me.uv_layers: return None
    small = img.copy(); small.scale(px, px)
    pix = np.empty(px * px * 4, dtype=np.float32); small.pixels.foreach_get(pix); pix = pix.reshape(px, px, 4)
    bpy.data.images.remove(small)
    uv = np.empty(len(me.loops) * 2, dtype=np.float32); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    start = np.empty(nf, dtype=np.int32); me.polygons.foreach_get('loop_start', start)
    total = np.empty(nf, dtype=np.int32); me.polygons.foreach_get('loop_total', total)
    c = (uv[start] + uv[start + 1] + uv[np.minimum(start + 2, start + total - 1)]) / 3
    x = (np.mod(c[:, 0], 1) * (px - 1)).astype(int); y = (np.mod(c[:, 1], 1) * (px - 1)).astype(int)
    return pix[y, x, :3]


def select_faces(o, region, lo, hi):
    me = o.data; nf = len(me.polygons)
    c = np.empty(nf * 3, dtype=np.float32); me.polygons.foreach_get('center', c); c = c.reshape(nf, 3)
    a = lo + (hi - lo) * np.array(region.get('min', [0, 0, 0])); b = lo + (hi - lo) * np.array(region.get('max', [1, 1, 1]))
    sel = np.all((c >= a) & (c <= b), axis=1)
    if any(k in region for k in ('hue', 'sat', 'val')):
        rgb = face_colours(o)
        if rgb is not None:
            hsv = np.array([colorsys.rgb_to_hsv(*v) for v in rgb])
            h, s, v = hsv[:, 0] * 360, hsv[:, 1], hsv[:, 2]
            if 'hue' in region: sel &= (h >= region['hue'][0]) & (h <= region['hue'][1])
            if 'sat' in region: sel &= (s >= region['sat'][0]) & (s <= region['sat'][1])
            if 'val' in region: sel &= (v >= region['val'][0]) & (v <= region['val'][1])
    return sel


def separate(o, sel):
    """Split the selected faces of `o` into their own object: (selected, rest); a mesh with none or all of its faces selected is not split."""
    if not sel.any(): return None, o
    if sel.all(): return o, None
    for x in bpy.context.selected_objects: x.select_set(False)
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_mode(type='FACE'); bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.object.mode_set(mode='OBJECT'); o.data.polygons.foreach_set('select', sel.tolist())
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
    new = [x for x in bpy.context.selected_objects if x is not o]
    return (new[0] if new else None), o


def principled(m):
    return next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if m and m.use_nodes else None


def look_ghost(o, spec):
    """The unit that carries the upgrade: the same model darker and greyer, so the eye goes to the part in full colour."""
    for slot in o.material_slots:
        if slot.material is None: continue
        m = slot.material.copy(); slot.material = m
        nt = m.node_tree; p = principled(m)
        if p is None: continue
        hsv = nt.nodes.new('ShaderNodeHueSaturation')
        hsv.inputs['Saturation'].default_value = spec.get('saturation', 0.2); hsv.inputs['Value'].default_value = spec.get('value', 0.4)
        if p.inputs['Base Color'].links: nt.links.new(p.inputs['Base Color'].links[0].from_socket, hsv.inputs['Color'])
        else: hsv.inputs['Color'].default_value = p.inputs['Base Color'].default_value
        nt.links.new(hsv.outputs['Color'], p.inputs['Base Color'])


def look_hologram(o, spec, lo, hi):
    """A Fray decoy (fray.md, Decoys): the building as a see-through acid-green projection with scan lines, its edges brighter than its faces.
    `band` (a fraction of the model's height) adds a bright seam where a half-real building turns into its projection."""
    col = spec.get('color', [0.42, 1.0, 0.3]); h = max(float(hi[2] - lo[2]), 1e-6)
    m = bpy.data.materials.new('holo'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); L = nt.links.new

    def op(kind, a, b=None):
        n = nt.nodes.new('ShaderNodeMath'); n.operation = kind
        for i, v in enumerate((a, b)):
            if v is None: continue
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: L(v, n.inputs[i])
        return n.outputs[0]
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); L(tc.outputs['Object'], sep.inputs[0])
    z = sep.outputs['Z']
    scan = op('ADD', op('MULTIPLY', op('SINE', op('MULTIPLY', z, 2 * math.pi * spec.get('lines', 34) / h)), 0.5), 0.75)   # 0.25 .. 1.25
    lw = nt.nodes.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = 0.4
    k = op('MULTIPLY', op('ADD', op('MULTIPLY', lw.outputs['Facing'], 1.4), 0.2), scan)                                  # edges glow most
    if 'band' in spec:
        d = op('ABSOLUTE', op('SUBTRACT', z, float(lo[2]) + h * spec['band']))
        k = op('ADD', k, op('MULTIPLY', op('MAXIMUM', op('SUBTRACT', 1.0, op('DIVIDE', d, 0.035 * h)), 0.0), 3.0))
    em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (*col, 1); L(op('MULTIPLY', k, spec.get('strength', 2.0)), em.inputs['Strength'])
    tr = nt.nodes.new('ShaderNodeBsdfTransparent'); mix = nt.nodes.new('ShaderNodeMixShader')
    L(op('MINIMUM', op('MULTIPLY', k, spec.get('opacity', 0.5)), 1.0), mix.inputs['Fac'])
    L(tr.outputs[0], mix.inputs[1]); L(em.outputs[0], mix.inputs[2]); L(mix.outputs[0], out.inputs['Surface'])
    for slot in o.material_slots: slot.material = m
    o.visible_shadow = False


def add_glow(o, spec):
    """Lets the texture's own lit parts glow (a coil, a warhead, a lamp): emission from the base colour where it is bright, and optionally of a
    band of hues and saturated, so the light the concept painted reads as light. Nothing is added that the texture does not already show."""
    for slot in o.material_slots:
        m = slot.material; p = principled(m)
        if p is None or not p.inputs['Base Color'].links: continue
        nt = m.node_tree; L = nt.links.new; src = p.inputs['Base Color'].links[0].from_socket

        def op(kind, a, b):
            n = nt.nodes.new('ShaderNodeMath'); n.operation = kind
            for i, v in enumerate((a, b)):
                if isinstance(v, (int, float)): n.inputs[i].default_value = v
                else: L(v, n.inputs[i])
            return n.outputs[0]
        srgb = nt.nodes.new('ShaderNodeGamma'); srgb.inputs['Gamma'].default_value = 1 / 2.2; L(src, srgb.inputs['Color'])   # thresholds read as the texture's own values
        hsv = nt.nodes.new('ShaderNodeSeparateColor'); hsv.mode = 'HSV'; L(srgb.outputs['Color'], hsv.inputs[0])
        rmp = nt.nodes.new('ShaderNodeMapRange'); rmp.inputs['From Min'].default_value = spec.get('min_val', 0.75); rmp.inputs['From Max'].default_value = spec.get('max_val', 0.95)
        L(hsv.outputs['Blue'], rmp.inputs['Value'])   # HSV value
        f = rmp.outputs['Result']
        if 'hue' in spec:
            f = op('MULTIPLY', f, op('MULTIPLY', op('GREATER_THAN', hsv.outputs['Red'], spec['hue'][0] / 360), op('LESS_THAN', hsv.outputs['Red'], spec['hue'][1] / 360)))
        if 'min_sat' in spec:
            f = op('MULTIPLY', f, op('GREATER_THAN', hsv.outputs['Green'], spec['min_sat']))
        if 'max_sat' in spec:   # pale, lit paint (a lamp's slots) rather than strong colour (copper, hazard yellow)
            f = op('MULTIPLY', f, op('LESS_THAN', hsv.outputs['Green'], spec['max_sat']))
        L(src, p.inputs['Emission Color'])
        L(op('MULTIPLY', f, spec.get('strength', 4.0)), p.inputs['Emission Strength'])


def apply_look(o, look, spec, lo, hi):
    if look == 'ghost': look_ghost(o, spec.get('ghost', {})); o['role'] = 'context'
    elif look == 'hologram': look_hologram(o, spec.get('hologram', {}), lo, hi)


for spec in job['models']:
    objs = import_glb(spec['glb'])
    tf = Matrix.Translation(Vector(spec.get('offset', [0, 0, 0]))) @ Matrix.Rotation(math.radians(spec.get('yaw', 0)), 4, 'Z') @ Matrix.Scale(spec.get('scale', 1.0), 4)
    for r in [o for o in objs if o.parent is None]: r.matrix_world = tf @ r.matrix_world
    bpy.context.view_layer.update()
    meshes = [o for o in objs if o.type == 'MESH']
    rigged = lambda o: any(m.type == 'ARMATURE' for m in o.modifiers)
    for o in meshes:   # world-space meshes, so regions read the same numbers as the framing (a rigged mesh stays on its armature)
        if rigged(o): continue
        mw = o.matrix_world.copy(); o.parent = None; o.data = o.data.copy(); o.data.transform(mw); o.matrix_world = Matrix.Identity(4)
    for o in meshes:   # this copy's own materials, so a look on one model never changes another loaded from the same file
        for slot in o.material_slots:
            if slot.material is not None: slot.material = slot.material.copy()
    allv = np.concatenate([verts(o) for o in meshes]); lo, hi = allv.min(0), allv.max(0)
    if 'place' in spec:   # [right, back] in model widths, seen from the camera (a second copy of a building behind the first)
        az0 = math.radians(job['camera'].get('azimuth', 32))
        toward = Vector((math.cos(az0), math.sin(az0), 0)); rgt = (-toward).cross(Vector((0, 0, 1))).normalized()
        delta = (rgt * spec['place'][0] - toward * spec['place'][1]) * float(max(hi[0] - lo[0], hi[1] - lo[1]))
        for o in meshes: o.data.transform(Matrix.Translation(delta))
        lo, hi = lo + np.array(delta), hi + np.array(delta)
    if 'glow' in spec:
        for o in meshes: add_glow(o, spec['glow'])
    made = []
    for o in meshes:
        if 'keep' in spec:   # the part is the subject; the rest is dropped, ghosted, kept as it is, or drawn as a hologram
            part, rest = separate(o, select_faces(o, spec['keep'], lo, hi))
            mode = spec.get('rest', 'drop')
            if rest is None: pass
            elif mode == 'drop': bpy.data.objects.remove(rest)
            else:
                rest['role'] = 'context' if mode == 'ghost' else 'subject'; made.append(rest)
                if mode == 'ghost': look_ghost(rest, spec.get('ghost', {}))
                elif mode == 'hologram': look_hologram(rest, spec.get('hologram', {}), lo, hi)
            if part is not None:
                part['role'] = spec.get('role', 'subject'); apply_look(part, spec.get('look', 'solid'), spec, lo, hi); made.append(part)
        else:
            o['role'] = spec.get('role', 'subject'); apply_look(o, spec.get('look', 'solid'), spec, lo, hi); made.append(o)
    if spec.get('copies'):   # more of the same object (a minefield): linked duplicates at [right, back, yaw degrees], in model widths, seen from the camera
        az0 = math.radians(job['camera'].get('azimuth', 32))
        toward = Vector((math.cos(az0), math.sin(az0), 0)); rgt = (-toward).cross(Vector((0, 0, 1))).normalized()
        w = float(max(hi[0] - lo[0], hi[1] - lo[1])); c = Vector((float(lo[0] + hi[0]) / 2, float(lo[1] + hi[1]) / 2, 0))
        for r, back, yaw in spec['copies']:
            for o in made:
                d = o.copy(); sc.collection.objects.link(d)
                d.matrix_world = Matrix.Translation(c + (rgt * r - toward * back) * w) @ Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Translation(-c) @ o.matrix_world

bpy.context.view_layer.update()
subject = [o for o in sc.objects if o.type == 'MESH' and o.get('role') == 'subject']
everything = [o for o in sc.objects if o.type == 'MESH' and o.get('role') in ('subject', 'context')]
cam_cfg = job['camera']
frame_objs = subject if cam_cfg.get('frame', 'subject') == 'subject' else everything
fv = np.concatenate([verts(o) for o in frame_objs]); alv = np.concatenate([verts(o) for o in everything])
lo, hi = alv.min(0), alv.max(0)
centre = Vector(((fv.min(0) + fv.max(0)) / 2).tolist()); size = float(np.linalg.norm(fv.max(0) - fv.min(0)))


# ---------------------------------------------------------------- studio
sc.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
try:
    prefs.compute_device_type = 'METAL'; prefs.get_devices()
    for d in prefs.devices: d.use = True
    sc.cycles.device = 'GPU'
except Exception:
    sc.cycles.device = 'CPU'
sc.cycles.samples = job.get('samples', 128); sc.cycles.use_denoising = True
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = job.get('agx_look', 'AgX - Medium High Contrast')
sc.view_settings.exposure = job.get('exposure', 0.0)
sc.render.resolution_x = sc.render.resolution_y = job.get('res', 1024); sc.render.film_transparent = True
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.color_depth = '16'

# the world lights diffuse bounces with a soft grey; the camera and reflections see the dark studio, so metal reads dark as in the concept renders
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True; wn = world.node_tree.nodes; wl = world.node_tree.links
wn.clear(); wo = wn.new('ShaderNodeOutputWorld'); lp = wn.new('ShaderNodeLightPath')
dark = wn.new('ShaderNodeBackground'); dark.inputs[0].default_value = (0.0135, 0.015, 0.0185, 1)
amb = wn.new('ShaderNodeBackground'); amb.inputs[0].default_value = (0.55, 0.58, 0.64, 1); amb.inputs[1].default_value = job.get('ambient', 0.15)
seen = wn.new('ShaderNodeMath'); seen.operation = 'MAXIMUM'; wl.new(lp.outputs['Is Camera Ray'], seen.inputs[0]); wl.new(lp.outputs['Is Glossy Ray'], seen.inputs[1])
wmix = wn.new('ShaderNodeMixShader'); wl.new(seen.outputs[0], wmix.inputs['Fac']); wl.new(amb.outputs[0], wmix.inputs[1]); wl.new(dark.outputs[0], wmix.inputs[2])
wl.new(wmix.outputs[0], wo.inputs['Surface'])

# the floor is a shadow catcher: only the contact shadow is kept (a hovering unit's floor sits well below it, so its shadow is faint)
floor_mode = job.get('floor', 'ground')
if floor_mode != 'none':
    fz = lo[2] - (0.6 * (hi[2] - lo[2]) if floor_mode == 'hover' else 0.0)
    bpy.ops.mesh.primitive_plane_add(size=size * 40, location=(centre.x, centre.y, fz)); bpy.context.active_object.is_shadow_catcher = True

az = math.radians(cam_cfg.get('azimuth', 32)); el = math.radians(cam_cfg.get('elevation', 24))
view = Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el)))   # from the subject towards the camera
right = (-view).cross(Vector((0, 0, 1))).normalized()   # the frame's right, in the world
R = size


def area(name, watts, size_m, offset, color):
    L = bpy.data.lights.new(name, 'AREA'); L.energy = watts; L.size = size_m; L.color = color
    o = bpy.data.objects.new(name, L); sc.collection.objects.link(o)
    o.location = centre + offset; o.rotation_euler = (centre - o.location).to_track_quat('-Z', 'Y').to_euler()


# key high on the camera's left, fill low on its right, rim behind (lifts the silhouette off the dark backdrop), a soft top light
lights = job.get('lights', {}); W = (R / 4) ** 2
up = Vector((0, 0, 1))
area('key', 2400 * lights.get('key', 1.0) * W, R * 1.2, (view * 1.5 - right * 1.4 + up * 1.7) * R, (1.0, 0.96, 0.9))
area('fill', 380 * lights.get('fill', 1.0) * W, R * 2.0, (view * 1.8 + right * 1.6 + up * 0.3) * R, (0.82, 0.88, 1.0))
area('rim', 1500 * lights.get('rim', 1.0) * W, R * 1.0, (-view * 1.6 + right * 0.6 + up * 1.3) * R, (0.78, 0.86, 1.0))
area('top', 350 * lights.get('top', 1.0) * W, R * 2.5, up * 2.2 * R, (1.0, 1.0, 1.0))

cam = bpy.data.cameras.new('cam'); cam.lens = cam_cfg.get('lens', 85); cam.sensor_width = 36
co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co


def frame(view_dir, fill):
    """Put the camera on view_dir and fit the framed vertices to `fill` of the square frame, centred with the lens shift."""
    d = R * 2.5; pts = fv[:: max(1, len(fv) // 60000)]; half = (cam.sensor_width / 2) / cam.lens
    for _ in range(5):
        co.location = centre + view_dir * d; co.rotation_euler = (-view_dir).to_track_quat('-Z', 'Y').to_euler()
        cam.shift_x = cam.shift_y = 0; bpy.context.view_layer.update()
        mi = np.array(co.matrix_world.inverted()); p = pts @ mi[:3, :3].T + mi[:3, 3]
        x = p[:, 0] / -p[:, 2]; y = p[:, 1] / -p[:, 2]
        w = max(x.max() - x.min(), y.max() - y.min())
        d *= (w / (2 * half)) / fill
    nudge = cam_cfg.get('nudge', [0, 0])
    cam.shift_x = (x.max() + x.min()) / 2 / (2 * half) + nudge[0]   # lens shift is in frame widths
    cam.shift_y = (y.max() + y.min()) / 2 / (2 * half) + nudge[1]


if job.get('probe'):
    sc.render.resolution_x = sc.render.resolution_y = 384; sc.cycles.samples = 16
    for a in (0, 90, 180, 270):
        v = Vector((math.cos(math.radians(a)) * math.cos(el), math.sin(math.radians(a)) * math.cos(el), math.sin(el)))
        frame(v, 0.8); sc.render.filepath = job['out'].replace('.png', f'-probe{a}.png'); bpy.ops.render.render(write_still=True)
    print('ICON probes', job['out'], flush=True)
    sys.exit(0)

frame(view, cam_cfg.get('fill', 0.86))
sc.render.filepath = job['out']
bpy.ops.render.render(write_still=True)
print('ICON', job['out'], flush=True)
