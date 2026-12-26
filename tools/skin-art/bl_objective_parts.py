"""The capturable structures' authored parts and clips, on top of the Tripo models build_units.py made (docs/plans/2050-objectives-build.md section 9).

    blender -b --factory-startup -P bl_objective_parts.py -- parts <key> <built LOD0 glb> <out dir> [<spec json>]
    blender -b --factory-startup -P bl_objective_parts.py -- anims <key> <final LOD0 glb> <anim glb> [<spec json>]

parts: reads the built model to find where things go and writes one glb per part into <out dir>, with <out dir>/parts.json listing
{"name", "glb", "parent"} for glb_add_part.py (which hangs each under a node <name>_MESH). Authored in the model's final frame: Blender's
importer turns the model's frame-F root back into Blender's own +X forward, +Y left, +Z up, and the parts export Y-up, as glTF wants.
  misfirecannon  LAMPS_UNHELD (red) and LAMPS_HELD (white) on the turret roof
  dronetower     LAMPS_UNHELD / LAMPS_HELD round the sensor head; DRONES: a rotor at 60% of the mast's height carrying DRONE01-03
                 (copies of the built drone, <spec>["drone"]), each with MUZZLE0n at its nose, always in the air
  warfactory     DOOR: a roll-up door in the vehicle opening (<spec>["door"]: x, y0, y1, z0, z1 in metres), pivot at its top so the
                 clip rolls it up by scaling z; EXIT01 in front of the apron; LAMPS_UNHELD / LAMPS_HELD over the door
  solartower     BEACON_UNHELD / BEACON_HELD at the centre of the array (parent ARRAY)
  any, <spec>    "trim": TRIM, a flat ring round the pad's top edge; "band": [f0, f1], BAND, a wide course round the body between those
                 fractions of its height. Both are hazard yellow and black blocks; the yellow is the holder's paint (material extras
                 gen.teamColor "mesh"), as is the factory door's hazard rail: one ownership rule on all four, with the body's hazard stripes
                 and (repainted yellow by glb_retint.py hazard) orange in its team mask. Unheld, with no house colour, nothing is orange.
anims: keys the clips on the final model's own nodes, so each channel starts from the node's real rest transform, and writes the empties only.
  dronetower.idle    DRONES turns once in 8 s; each drone bobs
  solartower.track   ARRAY: tilted <spec>["tilt"] degrees (default 24) on top of its rest pose, turning once in 120 s; solartower.rest: ARRAY at rest
  warfactory.door    DOOR rolls up in 1.2 s, holds 2.4 s, rolls down
"""
import bpy, bmesh, json, math, os, sys
from mathutils import Vector, Quaternion

argv = sys.argv[sys.argv.index('--') + 1:]
MODE, KEY = argv[0], argv[1]
scene = bpy.context.scene


def log(*a): print('[objparts]', *a, flush=True)


def clear():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    return [o for o in bpy.data.objects if o not in before]


def bbox(objs):
    lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
    for o in objs:
        if o.type != 'MESH': continue
        for v in o.data.vertices:
            w = o.matrix_world @ v.co; lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return lo, hi


def under(name):
    """The meshes under a node (itself included)."""
    o = bpy.data.objects.get(name)
    return [o] + list(o.children_recursive) if o else []


def lamp_mat(name, rgb):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*rgb, 1); p.inputs['Roughness'].default_value = 0.3
    p.inputs['Emission Color'].default_value = (*rgb, 1); p.inputs['Emission Strength'].default_value = 4.0
    return m


RED, WHITE, DARK = (1.0, 0.06, 0.03), (1.0, 0.96, 0.86), (0.05, 0.05, 0.05)


def lamps(name, pts, size, rgb, parent=None):
    """Small boxed lamps at world points; returns the root object."""
    bm = bmesh.new()
    for p in pts:
        r = bmesh.ops.create_cube(bm, size=1.0)['verts']
        for v in r: v.co = Vector((v.co.x * size, v.co.y * size, v.co.z * size * 0.7)) + Vector(p)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); me.materials.append(lamp_mat(name + '_mat', rgb))
    return o


def holder_mat():
    """The holder's paint on authored geometry: hazard yellow as authored (the neutral look an unowned structure shows when the game passes
    no house colour), the holder's colour when held (extras.gen.teamColor 'mesh': houseColorApply.ts sets the albedo to the house colour)."""
    m = bpy.data.materials.get('holder_band')
    if m: return m
    m = bpy.data.materials.new('holder_band'); m.use_nodes = True; p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (0.62, 0.42, 0.03, 1); p.inputs['Metallic'].default_value = 0.1; p.inputs['Roughness'].default_value = 0.65
    m['gen'] = {'teamColor': 'mesh'}
    return m


def stripe_mat():
    m = bpy.data.materials.get('hazard_black')
    if m: return m
    m = bpy.data.materials.new('hazard_black'); m.use_nodes = True; p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (0.03, 0.03, 0.03, 1); p.inputs['Metallic'].default_value = 0.1; p.inputs['Roughness'].default_value = 0.7
    return m


def resample(poly, step=0.15):
    """The polygon with every edge cut into pieces no longer than step (corners kept), and each point's arclength from the start."""
    out, arc, s = [], [], 0.0
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % len(poly)]
        L = math.hypot(x2 - x1, y2 - y1); n = max(1, math.ceil(L / step))
        for k in range(n):
            out.append((x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n)); arc.append(s + L * k / n)
        s += L
    return out, arc


def hull2d(pts):
    """Convex hull of (x, y) points, counter-clockwise (monotone chain)."""
    pts = sorted(set((round(x, 4), round(y, 4)) for x, y in pts))
    if len(pts) < 3: return pts
    def cross(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0: lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0: up.pop()
        up.append(p)
    return lo[:-1] + up[:-1]


def inside(poly, x, y):
    n = len(poly); c = False
    for i in range(n):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1): c = not c
    return c


def world_verts(objs):
    out = []
    for o in objs:
        if o.type == 'MESH': out += [o.matrix_world @ v.co for v in o.data.vertices]
    return out


def ring(name, loops, quads, arc, stripe=0.45):
    """A mesh from loops of world points joined loop to loop (each pair in quads), striped along the loop: blocks of `stripe` metres
    (arclength arc, one per point) alternate the holder's paint and black, so the authored look is hazard yellow and black."""
    bm = bmesh.new(); vs = [[bm.verts.new(p) for p in loop] for loop in loops]
    total = arc[-1] + math.dist(loops[0][-1][:2], loops[0][0][:2])
    for a, b in quads:
        n = len(vs[a])
        for i in range(n):
            mid = 0.5 * (arc[i] + (arc[i + 1] if i + 1 < n else total))
            f = bm.faces.new((vs[a][i], vs[a][(i + 1) % n], vs[b][(i + 1) % n], vs[b][i])); f.material_index = int(mid // stripe) % 2
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(holder_mat()); me.materials.append(stripe_mat())
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o)
    return o


def pad_trim(model, lo, hi, width=0.90):
    """TRIM: a flat ring in the holder's colour round the pad's top edge, inset a little, with a short lip down its outer edge, so the
    owner reads from the game camera even where the body has little surface (a mast, a stem). The pad is not moved or resized."""
    H = hi.z - lo.z; vs = world_verts(model)
    poly = hull2d([(v.x, v.y) for v in vs if v.z <= lo.z + 0.02 * H])
    cx = sum(p[0] for p in poly) / len(poly); cy = sum(p[1] for p in poly) / len(poly)
    sc = lambda k: [(cx + k * (x - cx), cy + k * (y - cy)) for x, y in poly]
    outer, inner = sc(0.985), sc(0.89)
    zs = sorted(v.z for v in vs if inside(outer, v.x, v.y) and not inside(inner, v.x, v.y) and v.z <= lo.z + 0.1 * H)
    top = zs[int(0.75 * (len(zs) - 1))] if zs else lo.z + 0.02 * H
    z = top + 0.03
    poly, arc = resample(sc(0.99)); sc = lambda k: [(cx + k / 0.99 * (x - cx), cy + k / 0.99 * (y - cy)) for x, y in poly]
    loops = [[Vector((x, y, z - 0.18)) for x, y in sc(0.99)], [Vector((x, y, z)) for x, y in sc(0.99)], [Vector((x, y, z)) for x, y in sc(width)]]
    log('pad trim: pad top', round(top, 3), 'corners', len(poly))
    return ring('TRIM_PART', loops, [(0, 1), (1, 2)], arc)


def body_band(objs, lo, hi, f0, f1):
    """BAND: a wide painted course round the body between f0 and f1 of its height, standing just proud of the body's outline there."""
    H = hi.z - lo.z; z0, z1 = lo.z + f0 * H, lo.z + f1 * H
    vs = [v for v in world_verts(objs) if z0 <= v.z <= z1]
    poly = hull2d([(v.x, v.y) for v in vs])
    cx = sum(p[0] for p in poly) / len(poly); cy = sum(p[1] for p in poly) / len(poly)
    def out(x, y, d=0.04):
        r = math.hypot(x - cx, y - cy) or 1.0; return (x + d * (x - cx) / r, y + d * (y - cy) / r)
    pts, arc = resample([out(x, y) for x, y in poly])
    log('band', round(z0, 2), round(z1, 2), 'corners', len(poly))
    return ring('BAND_PART', [[Vector((x, y, z0)) for x, y in pts], [Vector((x, y, z1)) for x, y in pts]], [(0, 1)], arc, stripe=0.6)


def empty(name, loc, parent=None):
    e = bpy.data.objects.new(name, None); scene.collection.objects.link(e); e.empty_display_size = 0.3
    if parent: e.parent = parent
    e.location = loc; e.rotation_mode = 'QUATERNION'
    return e


def export(objs, path):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        for x in [o] + list(o.children_recursive): x.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_extras=True, export_animations=False)


def parts():
    src, out = argv[2], argv[3]
    spec = json.load(open(argv[4])) if len(argv) > 4 and argv[4] else {}
    os.makedirs(out, exist_ok=True); clear(); model = load(src)
    lo, hi = bbox(model); dx, dy = hi.x - lo.x, hi.y - lo.y
    log('model bounds', [round(x, 2) for x in lo], [round(x, 2) for x in hi])
    made = []   # (name, objects, parent)
    if KEY == 'misfirecannon':
        par = 'TURRET' if bpy.data.objects.get('TURRET') else 'HULL'
        tlo, thi = bbox(under(par)) if par == 'TURRET' else (lo, hi)
        w = thi.y - tlo.y; s = max(0.18, 0.06 * w)
        pts = [(tlo.x + 0.18 * (thi.x - tlo.x), sy * 0.32 * w + 0.5 * (tlo.y + thi.y), thi.z + 0.3 * s) for sy in (-1, 1)]
        for nm, rgb in (('LAMPS_UNHELD', RED), ('LAMPS_HELD', WHITE)):
            made.append((nm, [lamps(nm + '_PART', pts, s, rgb)], par))
    elif KEY == 'dronetower':
        cx, cy = 0.5 * (lo.x + hi.x), 0.5 * (lo.y + hi.y)
        # the sensor head: the model's vertices in its top 7 %; the lamps sit on its surface round its widest band
        zt = hi.z - 0.07 * (hi.z - lo.z); head = []
        for o in model:
            if o.type != 'MESH': continue
            mw = o.matrix_world
            head += [w for w in (mw @ v.co for v in o.data.vertices) if w.z >= zt]
        hx = [p.x for p in head]; hy = [p.y for p in head]; hz = [p.z for p in head]
        hcx, hcy = 0.5 * (min(hx) + max(hx)), 0.5 * (min(hy) + max(hy))
        z = 0.5 * (min(hz) + max(hz)); band = 0.08 * (max(hz) - min(hz))
        ds = sorted(math.hypot(p.x - hcx, p.y - hcy) for p in head if abs(p.z - z) <= band)   # the antenna posts are a few thin outliers
        r = ds[int(0.8 * (len(ds) - 1))]
        pts = [(hcx + r * math.cos(a), hcy + r * math.sin(a), z) for a in (math.pi / 4, 3 * math.pi / 4, 5 * math.pi / 4, 7 * math.pi / 4)]
        log('sensor head centre', round(hcx, 2), round(hcy, 2), 'radius', round(r, 2), 'lamps at', round(z, 2))
        for nm, rgb in (('LAMPS_UNHELD', RED), ('LAMPS_HELD', WHITE)):
            made.append((nm, [lamps(nm + '_PART', pts, 0.22, rgb)], 'HULL'))
        drone = load(spec['drone'])
        droot = next(o for o in drone if o.parent is None)
        dmesh = [o for o in drone if o.type == 'MESH']
        dlo, dhi = bbox(dmesh); dlen = max(dhi.x - dlo.x, dhi.y - dlo.y); want = float(spec.get('drone_m', 2.2))
        rotor = empty('DRONES', Vector((cx, cy, lo.z + float(spec.get('orbit_h', 0.6)) * (hi.z - lo.z))))
        R = 0.5 * max(dx, dy) + float(spec.get('orbit_gap', 1.8)) + 0.5 * want
        for k in range(3):
            a = 2 * math.pi * k / 3
            dn = empty(f'DRONE0{k + 1}', Vector((R * math.cos(a), R * math.sin(a), (k - 1) * 0.7)), rotor)
            dn.rotation_quaternion = Quaternion((0, 0, 1), a + math.pi / 2)        # nose along the orbit (counter-clockwise from above)
            for o in dmesh:
                c = o.copy(); c.data = o.data; scene.collection.objects.link(c)
                c.parent = dn; c.matrix_parent_inverse.identity()
                # the drone's world placement in its own file, re-centred and scaled to want metres
                mw = o.matrix_world.copy()
                ctr = 0.5 * (dlo + dhi)
                from mathutils import Matrix
                c.matrix_basis = Matrix.Scale(want / dlen, 4) @ Matrix.Translation(-ctr) @ mw
                c.name = f'DRONE0{k + 1}_{o.name}'
            empty(f'MUZZLE0{k + 1}', Vector((0.55 * want, 0, -0.12 * want)), dn)
        for o in drone: bpy.data.objects.remove(o, do_unlink=True)
        made.append(('DRONES', [rotor], 'HULL'))
        log('drones at radius', round(R, 2), 'height', round(rotor.location.z, 2), 'drone', want, 'm')
    elif KEY == 'warfactory':
        d = spec['door']; x, y0, y1, z0, z1 = d['x'], d['y0'], d['y1'], d['z0'], d['z1']
        door = empty('DOOR', Vector((x, 0.5 * (y0 + y1), z1)))
        bm = bmesh.new(); h = z1 - z0; w = y1 - y0
        def box(sx, sy, sz, c, mat):
            vs = bmesh.ops.create_cube(bm, size=1.0)['verts']
            for v in vs: v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz)) + Vector(c)
            for f in {f for v in vs for f in v.link_faces}: f.material_index = mat
        box(0.12, w, h, (0, 0, -0.5 * h), 0)                                  # the curtain, dark weathered steel
        n = 16
        for k in range(n):                                                     # the slat ribs, a shade lighter so they read at game zoom
            box(0.05, w * 0.98, 0.05, (0.07, 0, -h + 0.32 + (k + 0.5) * (h - 0.32) / n), 1)
        s = 8                                                                  # the bottom rail: yellow and black hazard blocks
        for k in range(s):
            box(0.16, w / s, 0.26, (0.04, -0.5 * w + (k + 0.5) * w / s, -h + 0.13), 2 + k % 2)
        me = bpy.data.meshes.new('DOOR_PANEL'); bm.to_mesh(me); bm.free()
        for nm, rgb, metal, rough in (('door_steel', (0.13, 0.135, 0.14), 0.55, 0.72), ('door_rib', (0.24, 0.245, 0.25), 0.55, 0.6),
                                      ('door_hazard_yellow', (0.62, 0.42, 0.03), 0.1, 0.65), ('door_hazard_black', (0.03, 0.03, 0.03), 0.1, 0.7)):
            m = bpy.data.materials.new(nm); m.use_nodes = True; p = m.node_tree.nodes['Principled BSDF']
            p.inputs['Base Color'].default_value = (*rgb, 1); p.inputs['Metallic'].default_value = metal; p.inputs['Roughness'].default_value = rough
            if nm == 'door_hazard_yellow': m['gen'] = {'teamColor': 'mesh'}   # the hazard stripes take the holder's colour, like the body's
            me.materials.append(m)
        panel = bpy.data.objects.new('DOOR_PANEL', me); scene.collection.objects.link(panel); panel.parent = door
        made.append(('DOOR', [door], 'HULL'))
        made.append(('EXIT', [empty('EXIT01', Vector((hi.x + 1.0, 0.5 * (y0 + y1), 0)))], 'HULL'))
        pts = [(x + 0.1, y, z1 + 0.35) for y in (y0 - 0.25, y1 + 0.25)]
        for nm, rgb in (('LAMPS_UNHELD', RED), ('LAMPS_HELD', WHITE)):
            made.append((nm, [lamps(nm + '_PART', pts, 0.3, rgb)], 'HULL'))
    elif KEY == 'solartower':
        par = 'ARRAY' if bpy.data.objects.get('ARRAY') else 'HULL'
        alo, ahi = bbox(under(par)) if par == 'ARRAY' else (lo, hi)
        c = 0.5 * (alo + ahi)
        for nm, rgb in (('BEACON_UNHELD', RED), ('BEACON_HELD', WHITE)):
            made.append((nm, [lamps(nm + '_PART', [(c.x, c.y, ahi.z + 0.2)], 0.32, rgb)], par))
    if spec.get('trim'): made.append(("TRIM", [pad_trim(model, lo, hi, 0.90 if spec["trim"] is True else float(spec["trim"]))], "HULL"))
    if spec.get('band'):
        body = [bpy.data.objects['HULL']] if bpy.data.objects.get('HULL') and bpy.data.objects['HULL'].type == 'MESH' else model
        made.append(('BAND', [body_band(body, lo, hi, *spec['band'])], 'HULL'))
    for o in model: bpy.data.objects.remove(o, do_unlink=True)
    listing = []
    for name, objs, parent in made:
        p = os.path.join(out, f'{name.lower()}.glb'); export(objs, p)
        listing.append({'name': name, 'glb': p, 'parent': parent})
    json.dump(listing, open(os.path.join(out, 'parts.json'), 'w'), indent=1)
    log('parts', [x['name'] for x in listing])


def anims():
    src, dst = argv[2], argv[3]
    spec = json.load(open(argv[4])) if len(argv) > 4 and argv[4] else {}
    clear(); load(src); scene.render.fps = 30
    clips = []
    def track(e, clip):
        a = e.animation_data.action; a.name = f'{clip}.{e.name}'
        tr = e.animation_data.nla_tracks.new(); tr.name = clip; tr.strips.new(clip, 1, a); e.animation_data.action = None
    def keyed(e):
        e.rotation_mode = 'QUATERNION'; return e.location.copy(), e.rotation_quaternion.copy(), e.scale.copy()
    if KEY == 'dronetower':
        rot = bpy.data.objects['DRONES']; L, Q, S = keyed(rot)
        n = 8 * 30
        for f in range(0, n + 1, 10):
            rot.rotation_quaternion = Q @ Quaternion((0, 0, 1), 2 * math.pi * f / n); rot.keyframe_insert('rotation_quaternion', frame=f + 1)
        rot.rotation_quaternion = Q; track(rot, 'dronetower.idle')
        for k in range(3):
            d = bpy.data.objects[f'DRONE0{k + 1}']; L, Q, S = keyed(d)
            for f in range(0, n + 1, 10):
                d.location = L + Vector((0, 0, 0.35 * math.sin(2 * math.pi * f / 60 + k * 2.1))); d.keyframe_insert('location', frame=f + 1)
            d.location = L; track(d, 'dronetower.idle')
        clips.append('dronetower.idle')
    elif KEY == 'solartower':
        arr = bpy.data.objects['ARRAY']; L, Q, S = keyed(arr); n = 120 * 30
        # in the world's axes, not ARRAY's own (its rest rotation carries the model's frame, so a local turn about Z tipped it over):
        # tilt 24 degrees, then turn about the vertical; local = P^-1 @ R @ P @ Q with P the parent's world rotation
        P = arr.parent.matrix_world.to_quaternion() if arr.parent else Quaternion()
        tilt = Quaternion((0, 1, 0), math.radians(float(spec.get('tilt', 24))))
        for f in range(0, n + 1, n // 48):
            R = Quaternion((0, 0, 1), 2 * math.pi * f / n) @ tilt
            arr.rotation_quaternion = P.inverted() @ R @ P @ Q; arr.keyframe_insert('rotation_quaternion', frame=f + 1)
        track(arr, 'solartower.track')
        for f in (1, 31):
            arr.rotation_quaternion = Q; arr.keyframe_insert('rotation_quaternion', frame=f)
        track(arr, 'solartower.rest'); arr.rotation_quaternion = Q
        clips += ['solartower.track', 'solartower.rest']
    elif KEY == 'warfactory':
        door = bpy.data.objects['DOOR']; L, Q, S = keyed(door); m, h = 36, 72
        for f, z in ((1, 1.0), (1 + m, 0.06), (1 + m + h, 0.06), (1 + 2 * m + h, 1.0)):
            door.scale = (S.x, S.y, S.z * z); door.keyframe_insert('scale', frame=f)
        door.scale = S; track(door, 'warfactory.door'); clips.append('warfactory.door')
    for o in bpy.data.objects:
        ad = o.animation_data
        if ad:
            for t in ad.nla_tracks:
                for st in t.strips:
                    a = st.action
                    for fc in getattr(a, 'fcurves', []) or []:
                        for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
                    try:
                        for layer in a.layers:
                            for strip in layer.strips:
                                for cb in strip.channelbags:
                                    for fc in cb.fcurves:
                                        for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
                    except AttributeError: pass
    if not clips: log('no clips'); return
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.data.objects:
        if o.type == 'EMPTY': o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', use_selection=True, export_extras=True, export_animations=True,
                              export_animation_mode='NLA_TRACKS', export_optimize_animation_size=False, export_optimize_animation_keep_anim_object=True)
    log('clips', clips)


{'parts': parts, 'anims': anims}[MODE]()
