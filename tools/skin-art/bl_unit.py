# Blender (headless): a game-ready unit from one generated model, for kinds bl_split.py does not cover
# (structures, aircraft with spinning parts, rigged infantry), following docs/formats/unit-asset-contract.md.
#   blender -b --factory-startup -P bl_unit.py -- <model.glb> <outdir> <KEY> <kind> <size_m>
# kind: infantry | aircraft | vehicle | tank | structure. size_m: height for infantry, longest footprint side otherwise.
# env:
#   LEVEL=1     lay the thinnest principal axis vertical first (multiview models can keep the camera pitch)
#   DUMP=1      render the model from +X, +Y, -X, -Y (before YAW) to <outdir>/dump-*.png and stop; pick YAW from them
#   YAW=<deg>   turn about Z so the unit's front faces +X (the engine's forward axis)
#   SEG=<segmentation.glb> GROUPS='{"ROTOR01": {"parts": [3, 4], "parent": "HULL", "pivot": "centroid", "spin": "z"}, ...}'
#               faces nearest those segmentation parts become a child node; pivot is centroid | base | rear | joint | axle, or a point
#               [x, y, z] in the generator's frame (parts.txt's), such as a leg's knee pin;
#               a BARREL group gets MUZZLE01 at its front end. Groups named TURRET and BARREL are aimed by the engine.
#   RIGGED=1    the model carries an armature and animations (Tripo animate_retarget); skinning is kept and the
#               clips go to anims/<key>.glb. Infantry get no damaged or wreck model.
#   EXTRA_ANIMS=<a.glb,b.glb>  more clips for the same rig (their meshes are dropped)
#   WEAPON=<rifle.glb> [WEAPON_LEN=0.8 WEAPON_BONE=R_Hand WEAPON_SUPPORT=L_Hand WEAPON_ACTION=shoot WEAPON_AT=0.5]
#               a separately generated weapon, skinned wholly to the hand bone. It is placed in the hand at that point of
#               the aiming clip (barrel from the trigger hand towards the support hand), then carried back to the rest pose.
#   WEAPON_HELD=<out.glb.weapon.json>  the weapon goes where glb_hold.py put it: {"bone", "matrix": the weapon file to the raw model's rest pose}
#   GEAR=tracks|wheels|hover|legs|none  the unit's running gear (build_units.py checks that the groups match it)
#   EXHAUST='[[x,y,z],...]'  exhaust points added to the rule's (unit space, metres); '[]' suppresses every exhaust; EXHAUST_ONLY=1 keeps only these
#   Group specs also take (docs/plans/skin2050-model-gaps.md):
#     "pivot": "axle"      a wheel (named TIRE_<ROLE>): RANSAC circle in the side plane, pivot on the axle at the part's lateral centre, spin about local Y
#     "tires": "left"|"right"   one segmentation part holding a side's wheels: split along X into axles, named TIRE_F / _MM / _R ... by axle count
#     TREADSL / TREADSR    the belts: only the outer band of side-facing faces stays; U runs forward along the top, V across the belt
#     "hang": {"winchAhead": F}   a slung load: adds the nodes SLING (top centre of the group) and WINCH (F of its length ahead of it) the supply rig reads
#     "walk": {"deg", "lift", "gait"}   a walker's leg: swings in the clip <key>.walk (unit_geom.walk_pose)
#     "spin": "z" with "period": S   a sensor ring: one turn in S seconds in <key>.idle (a rotor's default is two turns a second);
#                                    "walkTurn": D turns it D degrees per walk cycle in <key>.walk as well (the Audit's lens ring)
#     "drop": true        no node: the faces are left out of every model
#     "muzzle": "<PREFIX>" a secondary weapon's muzzle prefix (default MUZZLE); EXHAUST: its top-rear point replaces the rule's exhaust
# Frame F: the exported root <KEY> carries W3D's -90 degrees about X (like imported Zero Hour models), so everything under it is +X forward,
# +Y left, +Z up, and the engine's turret yaw (local Z), tyre spin (local Y) and recoil (local X) drive these models the same way.
# Writes models/<key>.glb (LOD0), <key>_lod1.glb, <key>_damaged.glb, <key>_wreck.glb, textures/<key>_<part>[_lod1]_team.png (team-paint masks),
# anims/<key>.glb, <key>-build.json.
# Shares its bake and team-colour approach with bl_split.py (both prototypes; to be merged into one tool).
import bpy, bmesh, sys, math, os, json, time, re
import numpy as np
from mathutils import Vector, Matrix, Quaternion
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import team_mask as tmk, unit_geom as ug, tread_texture as ttx

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT, KEY, KIND, SIZE = argv[0], argv[1], argv[2], argv[3], float(argv[4])
key = KEY.lower()
# kind: (LOD0 triangles, LOD1 triangles, LOD0 texture, LOD1 texture), from the contract's budget table
# Tanks, vehicles, aircraft and structures keep Tripo's maps at a light reduction (solar.io, 2026-10-24): 7,000 triangles crumpled the Rigger; 80,000
# with Tripo's 4K maps matches its full model at game zoom, and 100 of them hold the frame rate (the Rigger battle test).
BUDGETS = {'infantry': (40000, 12000, 4096, 2048), 'aircraft': (150000, 80000, 4096, 4096), 'tank': (150000, 80000, 4096, 4096),
           'vehicle': (150000, 80000, 4096, 4096), 'structure': (150000, 80000, 4096, 4096)}
B0, B1, T0, T1 = BUDGETS[KIND]
if os.environ.get('BUDGET'):   # "<LOD0>,<LOD1>" triangles: the contract's super-heavy / large-aircraft row is 80000,10000
    B0, B1 = (int(x) for x in os.environ['BUDGET'].split(','))
if os.environ.get('TEXTURE'):   # "<LOD0>,<LOD1>" texture sizes in pixels
    T0, T1 = (int(x) for x in os.environ['TEXTURE'].split(','))
YAW = float(os.environ.get('YAW', '0'))
SEG = os.environ.get('SEG')
GROUPS = json.loads(os.environ.get('GROUPS', '{}'))
RIGGED = os.environ.get('RIGGED') == '1'
KEEP_UV = set(filter(None, os.environ.get('KEEP_UV', '').split(',')))   # LOD tags ('lod0', 'lod1') that keep the generator's UVs and textures
GEAR = os.environ.get('GEAR', '')
EXHAUST = json.loads(os.environ['EXHAUST']) if os.environ.get('EXHAUST') else None
TEAM_MASK = json.loads(os.environ.get('TEAM_MASK', '{}'))   # team_mask.team_mask options for a unit whose other colours sit near the orange: min_region (texels of a 4096 map; scaled to the part's texture), hue_hi, value, floor
for _k in ('hue_hi', 'value', 'hue_lo', 'sat'):
    if _k in TEAM_MASK: TEAM_MASK[_k] = tuple(TEAM_MASK[_k])
os.makedirs(os.path.join(OUT, 'models'), exist_ok=True); os.makedirs(os.path.join(OUT, 'anims'), exist_ok=True); os.makedirs(os.path.join(OUT, 'textures'), exist_ok=True)
T_START = time.time(); stats = {}

def log(*a): print('UNIT', *a, flush=True)
def pct(a, p): return float(np.percentile(a, p))
def verts(ob):
    a = np.empty(len(ob.data.vertices) * 3); ob.data.vertices.foreach_get('co', a); a = a.reshape(-1, 3)
    m = np.array(ob.matrix_world); return a @ m[:3, :3].T + m[:3, 3]
def select_only(*obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
def fresh(img, size, name, noncolor=False):
    """A new packed image holding `img` resized to size x size (packing a resized copy re-packs the original bytes)."""
    c = img.copy(); c.scale(size, size)
    px = np.empty(size * size * 4, dtype=np.float32); c.pixels.foreach_get(px)
    n = bpy.data.images.new(name, size, size, alpha=True)
    if noncolor: n.colorspace_settings.name = 'Non-Color'
    n.file_format = 'PNG' if noncolor else 'JPEG'   # the export keeps each image's format: a JPEG normal map blotches the shading
    n.pixels.foreach_set(px); n.pack(); bpy.data.images.remove(c)
    return n
ROUGH_COMP = tuple(float(x) for x in os.environ.get('ROUGH_COMP', '1.5,0.1').split(','))
# Ambient occlusion baked from the full mesh into a kept colour map (the generator ships none: Tripo's ORM red is blank), so panel
# seams and crevices read dark under the game's light. AO_DIST is the reach in metres, AO_STRENGTH how much of it the colour takes.
AO_STRENGTH = float(os.environ.get('AO_STRENGTH', '0.8'))
AO_DIST = float(os.environ.get('AO_DIST', '0.25' if KIND == 'infantry' else '0.6'))   # metres; a 1.8 m soldier's crevices are shallower than a hull's
AO_SAMPLES = int(os.environ.get('AO_SAMPLES', '32'))
AO_INTO = {}

def roughen(img):
    """Raises a kept metallic-roughness map's roughness (G) by ROUGH_COMP (scale, offset). The full mesh's millions of tiny faces spread
    its highlights, which reads as matte; the reduced mesh and a normal map cannot, so the same surface turns glossy (the Rigger test:
    1.5x + 0.1 matched the full mesh)."""
    px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32); img.pixels.foreach_get(px); px = px.reshape(-1, 4)
    px[:, 1] = np.clip(px[:, 1] * ROUGH_COMP[0] + ROUGH_COMP[1], 0.0, 1.0); img.pixels.foreach_set(px.ravel()); img.pack()

def pixels(img):
    a = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32); img.pixels.foreach_get(a); return a.reshape(img.size[1], img.size[0], 4)

# 1. Import. A plain model is joined into one mesh in world space; a rigged one keeps its armature and skinning.
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=SRC)
arm = next((o for o in scene.objects if o.type == 'ARMATURE'), None) if RIGGED else None
meshes = [o for o in scene.objects if o.type == 'MESH']
if RIGGED:   # only the skinned mesh; Tripo rigs also carry an icosphere used to draw bones
    skinned = [o for o in meshes if any(m.type == 'ARMATURE' for m in o.modifiers)]
    for o in meshes:
        if o not in skinned: bpy.data.objects.remove(o, do_unlink=True)
    meshes = skinned
if not RIGGED:
    for o in meshes:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    select_only(*meshes)
    if len(meshes) > 1: bpy.ops.object.join()
    full = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in list(scene.objects):
        if o != full: bpy.data.objects.remove(o, do_unlink=True)
else:
    select_only(*meshes)
    if len(meshes) > 1: bpy.ops.object.join()
    full = bpy.context.view_layer.objects.active
    arm.data.pose_position = 'REST'; bpy.context.view_layer.update()
for extra in filter(None, os.environ.get('EXTRA_ANIMS', '').split(',')):   # more clips for the same rig, from other files
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=extra)
    for o in [o for o in bpy.data.objects if o not in before]: bpy.data.objects.remove(o, do_unlink=True)
full.name = 'FULL_HI'
log('imported', len(full.data.polygons), 'faces', 'rigged' if RIGGED else '', 'armature', arm.name if arm else None,
    'actions', [a.name for a in bpy.data.actions])

def world_rest_verts():
    dg = bpy.context.evaluated_depsgraph_get(); ev = full.evaluated_get(dg); me = ev.to_mesh()
    a = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', a); ev.to_mesh_clear()
    m = np.array(full.matrix_world); return a.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]

# 2. Face labels from the segmentation (same generator frame, so nearest face wins), before any transform.
group_names = list(GROUPS)
if SEG:
    from mathutils.kdtree import KDTree
    part_group = {p: gi + 1 for gi, g in enumerate(group_names) for p in GROUPS[g]['parts']}
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=SEG)
    seg = [o for o in bpy.data.objects if o not in before]
    cs, gs = [], []
    for o in seg:
        if o.type != 'MESH': continue
        c = np.empty(len(o.data.polygons) * 3); o.data.polygons.foreach_get('center', c); c = c.reshape(-1, 3)
        m = np.array(o.matrix_world); cs.append(c @ m[:3, :3].T + m[:3, 3])
        gs.append(np.full(len(c), part_group.get(int(o.name.split('_')[-1].split('.')[0]), 0)))
    cs = np.concatenate(cs); gs = np.concatenate(gs)
    kd = KDTree(len(cs))
    for i, c in enumerate(cs): kd.insert(c, i)
    kd.balance()
    fc = np.empty(len(full.data.polygons) * 3); full.data.polygons.foreach_get('center', fc); fc = fc.reshape(-1, 3)
    m = np.array(full.matrix_world); fc = fc @ m[:3, :3].T + m[:3, 3]
    lab = np.array([gs[kd.find(c)[1]] for c in fc], dtype=np.int32)
    full.data.attributes.new('part', 'INT', 'FACE').data.foreach_set('value', lab)
    for o in seg: bpy.data.objects.remove(o, do_unlink=True)
    log('labelled', {('HULL' if g == 0 else group_names[g - 1]): int((lab == g).sum()) for g in range(len(group_names) + 1)})

# 3. Face +X, scale, centre and ground. A rigged unit moves through its armature object, so clips stay valid.
PLACED = Matrix.Identity(4)   # generator frame -> unit space, for a pivot given as a point
def place(M):
    global PLACED
    PLACED = M @ PLACED
    if RIGGED: arm.matrix_world = M @ arm.matrix_world
    else: full.data.transform(M); full.data.update()
    bpy.context.view_layer.update()
if os.environ.get('LEVEL') == '1':
    # Multiview models can keep the reference camera's pitch. The thinnest principal axis is up (aircraft, vehicles).
    v = world_rest_verts(); cen = v.mean(0); up = np.linalg.eigh(np.cov((v - cen).T))[1][:, 0]
    if up[2] < 0: up = -up
    # A camera pitch is a small tilt. A thinnest axis far from vertical is the shape, not a tilt: a narrow fuselage
    # under wide rotors (Bison, 87 degrees) would be laid on its side, so leave those alone; a banked flight pose (Recon Drone, 34) is still a tilt.
    if math.degrees(math.acos(min(1.0, float(up[2])))) > 60: log('not levelled: thinnest axis is not near vertical', np.round(up, 3).tolist())
    else:
        R = Vector(up.tolist()).rotation_difference(Vector((0, 0, 1))).to_matrix().to_4x4()
        C = Vector(cen.tolist()); place(Matrix.Translation(C) @ R @ Matrix.Translation(-C))
        log('levelled: up was', np.round(up, 3).tolist())
if os.environ.get('DUMP'):
    v = world_rest_verts(); c = (v.min(0) + v.max(0)) / 2; size = float((v.max(0) - v.min(0)).max())
    scene.render.engine = 'BLENDER_WORKBENCH'; scene.display.shading.light = 'STUDIO'; scene.display.shading.color_type = 'TEXTURE'
    scene.render.resolution_x = scene.render.resolution_y = 700
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
    for name, d in (('from+X', (1, 0, 0.35)), ('from+Y', (0, 1, 0.35)), ('from-X', (-1, 0, 0.35)), ('from-Y', (0, -1, 0.35))):
        cam.location = Vector(c.tolist()) + Vector(d).normalized() * size * 2.2
        cam.rotation_euler = (Vector(c.tolist()) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(OUT, f'dump-{name}.png'); bpy.ops.render.render(write_still=True)
    log('dump written; extent', np.round(v.max(0) - v.min(0), 3).tolist()); sys.exit(0)
place(Matrix.Rotation(math.radians(YAW), 4, 'Z'))
v = world_rest_verts()
ext = v.max(0) - v.min(0)
s = SIZE / (ext[2] if KIND == 'infantry' else max(ext[0], ext[1]))
place(Matrix.Scale(s, 4))
v = world_rest_verts(); c = (v.min(0) + v.max(0)) / 2
place(Matrix.Translation((-c[0], -c[1], -v[:, 2].min())))
v = world_rest_verts(); ext = v.max(0) - v.min(0)
log('placed: size', np.round(ext, 2).tolist(), 'scale', round(s, 4))
stats['size_m'] = np.round(ext, 2).tolist()

# 3b. Weapon for a rigged unit: generate people empty-handed in an A-pose (a rifle held against the chest fuses arms,
# rifle and torso into one surface the rig cannot pull apart) and give them the weapon here.
weapon_hi = None
if RIGGED and os.environ.get('WEAPON'):
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=os.environ['WEAPON'])
    new = [o for o in bpy.data.objects if o not in before]; wm = [o for o in new if o.type == 'MESH']
    for o in wm:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    select_only(*wm)
    if len(wm) > 1: bpy.ops.object.join()
    weapon_hi = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o != weapon_hi and o.name in bpy.data.objects: bpy.data.objects.remove(o, do_unlink=True)
    wv = verts(weapon_hi); wc = wv.mean(0); held_ = json.load(open(os.environ['WEAPON_HELD'])) if os.environ.get('WEAPON_HELD') else None; ev, evec = np.linalg.eigh(np.cov((wv - wc).T))
    ax_len = evec[:, 2]                                          # longest axis: the barrel line
    t = (wv - wc) @ ax_len; L = float(t.max() - t.min())
    def spread(sel): q = wv[sel] - wv[sel].mean(0); return float(np.sqrt((q ** 2).sum(1).mean()))
    if spread(t > t.max() - 0.05 * L) > spread(t < t.min() + 0.05 * L): ax_len = -ax_len; t = -t   # muzzle: the thinner end
    # Down is the generator's own down: the weapon is generated from a side view with its top (sights) up. Shape
    # alone is ambiguous (a scope stands as far above the barrel as a grip hangs below it), and a guess here once
    # mounted the rifle upside down, under the hand.
    down = np.array([0.0, 0.0, -1.0]); down = down - (down @ ax_len) * ax_len; down /= np.linalg.norm(down)
    hgt = (wv - wc) @ down                                       # larger = lower on the weapon
    lo_, hi_ = float(hgt.max()), float(np.percentile(hgt, 50))
    bottom = wv[hgt > lo_ - 0.06 * (lo_ - hgt.min())]            # bottom of the pistol grip (and magazine)
    grip_t = float(np.median((bottom - wc) @ ax_len))            # along the barrel line: where the grip is
    near = wv[(np.abs((wv - wc) @ ax_len - grip_t) < 0.04 * L) & (hgt > hi_)]   # the grip itself, below the middle
    gb = float(((near - wc) @ down).max()) if len(near) else lo_
    grip = wc + ax_len * grip_t + down * (hi_ + 0.45 * (gb - hi_))   # palm closes a little under half way down the grip
    ax_h = down
    if held_:   # glb_hold.py has posed the hands on it and says where it is in the raw model's rest pose
        weapon_hi.data.transform(arm.matrix_world.inverted() @ PLACED @ Matrix(held_['matrix'])); weapon_hi.data.update(); sc_ = s * Matrix(held_['matrix']).to_scale()[0]
        weapon_hi.parent = arm; weapon_hi.matrix_parent_inverse = Matrix.Identity(4); weapon_hi.matrix_basis = Matrix.Identity(4)
        vg = weapon_hi.vertex_groups.new(name=held_['bone']); vg.add(list(range(len(weapon_hi.data.vertices))), 1.0, 'REPLACE')
        mod = weapon_hi.modifiers.new('Armature', 'ARMATURE'); mod.object = arm; arm.data.pose_position = 'REST'; scene.frame_set(1); bpy.context.view_layer.update()
        weapon_hi.name = 'WEAPON_HI'; log('weapon: length', round(L * sc_, 2), 'm, held as glb_hold.py posed it, bone', held_['bone'], 'faces', len(weapon_hi.data.polygons))
    elif os.environ.get('WEAPON_MOUNT') == 'shoulder':
        # A shoulder launcher (Lancer, Breaker, Barb) rests on the right shoulder, barrel forward (+X, the unit's front),
        # and rides on the clavicle so it follows the torso and not the swinging arm. Placed in the rest pose.
        arm.data.pose_position = 'REST'; bpy.context.view_layer.update()
        sc_ = float(os.environ.get('WEAPON_LEN', '1.1')) / L
        sh = arm.matrix_world @ arm.pose.bones['R_Upperarm'].head
        src = Matrix((Vector(ax_len.tolist()), Vector((-ax_h).tolist()), Vector(ax_len.tolist()).cross(Vector((-ax_h).tolist())))).transposed()
        dst = Matrix((Vector((1, 0, 0)), Vector((0, 0, 1)), Vector((1, 0, 0)).cross(Vector((0, 0, 1))))).transposed()
        half_h = 0.5 * float(hgt.max() - hgt.min()) * sc_
        seat = sh + Vector((0, 0, half_h + 0.03 * SIZE / 1.8))
        held = Matrix.Translation(seat) @ (dst @ src.inverted()).to_4x4() @ Matrix.Scale(sc_, 4) @ Matrix.Translation(-Vector(wc.tolist()))
        weapon_hi.data.transform(arm.matrix_world.inverted() @ held); weapon_hi.data.update()
        weapon_hi.parent = arm; weapon_hi.matrix_parent_inverse = Matrix.Identity(4); weapon_hi.matrix_basis = Matrix.Identity(4)
        vg = weapon_hi.vertex_groups.new(name='R_Clavicle'); vg.add(list(range(len(weapon_hi.data.vertices))), 1.0, 'REPLACE')
        mod = weapon_hi.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
        scene.frame_set(1); bpy.context.view_layer.update()
        weapon_hi.name = 'WEAPON_HI'
        log('weapon: length', round(L * sc_, 2), 'm, on the right shoulder (R_Clavicle) faces', len(weapon_hi.data.polygons))
    else:
        arm.data.pose_position = 'POSE'
        act = bpy.data.actions[os.environ.get('WEAPON_ACTION', 'shoot')]
        arm.animation_data_create(); arm.animation_data.action = act
        try: arm.animation_data.action_slot = act.slots[0]
        except Exception: pass
        f0, f1 = act.frame_range; scene.frame_set(int(f0 + (f1 - f0) * float(os.environ.get('WEAPON_AT', '0.5')))); bpy.context.view_layer.update()
        def palm(name):
            pb = arm.pose.bones[name]; return arm.matrix_world @ (pb.head + 0.6 * (pb.tail - pb.head))
        hb = arm.pose.bones[os.environ.get('WEAPON_BONE', 'R_Hand')]
        pr, pl = palm(hb.name), palm(os.environ.get('WEAPON_SUPPORT', 'L_Hand'))
        d = (pl - pr).normalized(); up = (Vector((0, 0, 1)) - Vector((0, 0, 1)).dot(d) * d).normalized(); side = up.cross(d)
        src = Matrix((Vector(ax_len.tolist()), Vector((-ax_h).tolist()), Vector(ax_len.tolist()).cross(Vector((-ax_h).tolist())))).transposed()   # weapon up -> hand's up
        dst = Matrix((d, up, d.cross(up))).transposed()
        sc_ = float(os.environ.get('WEAPON_LEN', '0.8')) / L
        held = Matrix.Translation(pr) @ (dst @ src.inverted()).to_4x4() @ Matrix.Scale(sc_, 4) @ Matrix.Translation(-Vector(grip.tolist()))
        posed = arm.matrix_world @ hb.matrix; rest = arm.matrix_world @ hb.bone.matrix_local
        to_rest = rest @ posed.inverted() @ held
        weapon_hi.data.transform(arm.matrix_world.inverted() @ to_rest); weapon_hi.data.update()
        weapon_hi.parent = arm; weapon_hi.matrix_parent_inverse = Matrix.Identity(4); weapon_hi.matrix_basis = Matrix.Identity(4)
        vg = weapon_hi.vertex_groups.new(name=hb.name); vg.add(list(range(len(weapon_hi.data.vertices))), 1.0, 'REPLACE')
        mod = weapon_hi.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
        arm.animation_data.action = None; arm.data.pose_position = 'REST'; scene.frame_set(1); bpy.context.view_layer.update()
        weapon_hi.name = 'WEAPON_HI'
        log('weapon: length', round(L * sc_, 2), 'm, bone', hb.name, 'faces', len(weapon_hi.data.polygons))

# 4. Split the labelled groups off the hull.
def split_by(ob, g, name):
    select_only(ob)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
    a = np.empty(len(ob.data.polygons), dtype=np.int32); ob.data.attributes['part'].data.foreach_get('value', a)
    ob.data.polygons.foreach_set('select', a == g)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
    new = [o for o in bpy.context.selected_objects if o != ob][0]; new.name = name
    return new
his = {'HULL': full}
for gi, g in enumerate(group_names):
    if not GROUPS[g].get('parts') and ('mirrorOf' in GROUPS[g] or 'claim' in GROUPS[g]): continue   # made from hull faces later (a belt fused into the hull)
    his[g] = split_by(full, gi + 1, g + '_HI')
full.name = 'HULL_HI'
if weapon_hi is not None: his['WEAPON'] = weapon_hi
# "drop": true: these faces are left out of the unit: something the generator drew that must not be there (the Gnat's dead propeller stubs, in the way of its own).
for g in [g for g in GROUPS if GROUPS[g].get('drop')]:
    ob = his.pop(g); log('drop', g, len(ob.data.polygons), 'faces'); bpy.data.objects.remove(ob, do_unlink=True); del GROUPS[g]
group_names = list(GROUPS)
# "turn": <degrees> turns a group about the vertical through its mount (its pivot when that is a point, else the centre of its lowest tenth), so a gun the model has
# resting off-axis rests facing +X like every other gun (the Rookery's deck gun is modelled pointing to the rear: "turn": 180).
for g, spec in GROUPS.items():
    if not spec.get('turn') or g not in his: continue
    ob = his[g]; gv = verts(ob); b = gv[gv[:, 2] < pct(gv[:, 2], 10)]
    c = Vector((float(b[:, 0].mean()), float(b[:, 1].mean()), 0.0)) if not isinstance(spec.get('pivot'), list) else PLACED @ Vector(spec['pivot'])   # an arm whose hand hangs below its mount
    T = Matrix.Translation(c) @ Matrix.Rotation(math.radians(spec['turn']), 4, 'Z') @ Matrix.Translation(-c)
    ob.data.transform(ob.matrix_world.inverted() @ T @ ob.matrix_world); ob.data.update()
    log('turn', g, spec['turn'], 'about', [round(c.x, 2), round(c.y, 2)])
SPIN_CENTRE = {}
# A group with "radius" keeps only faces within that fraction of its largest distance from its own vertical centre line;
# the rest go back to the hull (a ducted fan: the blades spin, the duct does not). HIST=1 prints the radial profile.
for g, spec in GROUPS.items():
    if 'radius' not in spec: continue
    ob = his[g]; c = np.empty(len(ob.data.polygons) * 3); ob.data.polygons.foreach_get('center', c); c = c.reshape(-1, 3)
    ar = np.empty(len(ob.data.polygons)); ob.data.polygons.foreach_get('area', ar)
    # The duct's walls are vertical circles: fit them (RANSAC on wall faces) for the centre, so stray pieces the
    # segmentation attached do not shift it, and cut just inside the inner (smaller) wall.
    nz = np.empty(len(ob.data.polygons) * 3); ob.data.polygons.foreach_get('normal', nz); nz = np.abs(nz.reshape(-1, 3)[:, 2])
    wall = c[nz < 0.3][:, :2]
    rng_ = np.random.default_rng(5); circles = []
    pts = wall.copy()
    for _ in range(2):
        best = (0, None)
        size = float(np.ptp(pts, axis=0).max()); tol = 0.01 * size
        for _ in range(400):
            p1, p2, p3 = pts[rng_.choice(len(pts), 3, replace=False)]
            A = np.array([[p2[0] - p1[0], p2[1] - p1[1]], [p3[0] - p1[0], p3[1] - p1[1]]]) * 2
            if abs(np.linalg.det(A)) < 1e-9: continue
            bb = np.array([p2 @ p2 - p1 @ p1, p3 @ p3 - p1 @ p1]); cc = np.linalg.solve(A, bb); R = float(np.hypot(*(p1 - cc)))
            if R > 0.75 * size: continue
            n_in = int((np.abs(np.hypot(*(pts - cc).T) - R) < tol).sum())
            if n_in > best[0]: best = (n_in, (cc, R))
        if best[1] is None: break
        circles.append(best[1]); cc, R = best[1]
        pts = pts[np.abs(np.hypot(*(pts - cc).T) - R) >= tol]
        if len(pts) < 20: break
    ctr = circles[0][0]; r_in = min(R for _, R in circles)
    r = np.hypot(c[:, 0] - ctr[0], c[:, 1] - ctr[1]); rmax = r_in
    log('duct circles', g, [(np.round(cc, 2).tolist(), round(R, 2)) for cc, R in circles])
    if os.environ.get('HIST'):
        h, e = np.histogram(r / rmax, bins=20, range=(0, 1), weights=ar)
        log('radial profile', g, ' '.join(f'{e[i]:.2f}:{h[i] / h.sum():.3f}' for i in range(20)))
    out = r > spec['radius'] * rmax   # radius: fraction of the inner duct wall's radius
    SPIN_CENTRE[g] = Vector((float(ctr[0]), float(ctr[1]), 0.0))
    select_only(ob); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
    ob.data.polygons.foreach_set('select', out)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
    rest = [o for o in bpy.context.selected_objects if o != ob][0]
    select_only(full, rest); bpy.context.view_layer.objects.active = full; bpy.ops.object.join()
    log('radius split', g, 'kept', int((~out).sum()), 'to hull', int(out.sum()), 'rmax', round(rmax, 2))
# 4b. Running gear and exhaust markers: wheels (W6), belts (W7), a named EXHAUST part (W5). All in unit space, after placement.
def fdata(ob):
    """Face centres, normals and areas of a mesh object in world space."""
    n = len(ob.data.polygons); m = np.array(ob.matrix_world)
    def get(attr, k):
        a = np.empty(n * k); ob.data.polygons.foreach_get(attr, a); return a.reshape(-1, k) if k > 1 else a
    c = get('center', 3) @ m[:3, :3].T + m[:3, 3]; nr = get('normal', 3) @ m[:3, :3].T
    nr /= np.maximum(np.linalg.norm(nr, axis=1, keepdims=True), 1e-12)
    return c, nr, get('area', 1)

def move_faces(src, mask, dst=None, name=None):
    """Moves the faces `mask` of src into dst (joined), or into a new object `name` when dst is None. Returns the object they went to (None if none moved)."""
    mask = np.asarray(mask, dtype=bool)
    if not mask.any(): return dst
    select_only(src); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
    src.data.polygons.foreach_set('select', mask)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
    moved = [o for o in bpy.context.selected_objects if o != src][0]
    if dst is None: moved.name = name; return moved
    select_only(dst, moved); bpy.context.view_layer.objects.active = dst; bpy.ops.object.join()
    return dst

def feed_image(ob, sock='Base Color'):
    src = ob.data.materials[0]; bs = next(n for n in src.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); lk = bs.inputs[sock].links
    while lk:
        n = lk[0].from_node
        if n.type == 'TEX_IMAGE': return n.image
        ins = [i for i in n.inputs if i.links]; lk = ins[0].links if ins else None

def median_colour(ob, sel=None):
    """Median sRGB colour of an object's faces (from its material's base map at the faces' UV centres)."""
    im = feed_image(ob)
    if im is None: return (0.22, 0.22, 0.20)
    small = fresh(im, 512, '_tint'); px = pixels(small); bpy.data.images.remove(small)
    uv = ob.data.uv_layers.active
    if uv is None: return (0.22, 0.22, 0.20)
    lo = np.empty(len(ob.data.loops) * 2); uv.data.foreach_get('uv', lo); lo = lo.reshape(-1, 2)
    ls = np.empty(len(ob.data.polygons), dtype=np.int32); ob.data.polygons.foreach_get('loop_start', ls)
    uvs = lo[ls] % 1.0
    if sel is not None: uvs = uvs[sel]
    if len(uvs) == 0: return (0.22, 0.22, 0.20)
    col = px[np.clip((uvs[:, 1] * 512).astype(int), 0, 511), np.clip((uvs[:, 0] * 512).astype(int), 0, 511), :3]
    return tuple(float(x) for x in np.median(col, axis=0))

WHEELS, TREADS, EXHAUST_MARKS = {}, {}, []

# a side's wheels in one part: split along X into axles and name them by axle count
new_groups = {}
for g, spec in list(GROUPS.items()):
    if 'tires' not in spec: new_groups[g] = spec; continue
    ob = his[g]; c, nr, _ = fdata(ob)
    fit = ug.wheel_fit(c, nr)
    if fit is None: log('tires: no circle in', g); new_groups[g] = spec; continue
    axles = ug.split_axles(c[:, 0], fit[2]); roles = ug.axle_roles(len(axles))
    side = 'L' if spec['tires'] == 'left' else 'R'
    if roles is None:
        log('tires:', g, len(axles), 'axles: more than five stay on the hull'); move_faces(ob, np.ones(len(c), bool), his['HULL']); del his[g]; bpy.data.objects.remove(ob, do_unlink=True); continue
    log('tires:', g, 'radius', round(fit[2], 3), 'axles', len(axles), 'roles', roles)
    for idx, r in zip(axles, roles):
        mask = np.zeros(len(c), bool); mask[idx] = True
        nm = f'TIRE_{r}{side}'
        his[nm] = move_faces(ob, mask, None, nm + '_HI'); new_groups[nm] = {'parts': [], 'parent': spec.get('parent', 'HULL'), 'pivot': 'axle'}
    del his[g]; bpy.data.objects.remove(ob, do_unlink=True)
GROUPS = new_groups; group_names = list(GROUPS)

for g, spec in list(GROUPS.items()):
    if g.startswith('TIRE_'):
        ob = his[g]; c, nr, _ = fdata(ob)
        fit = ug.wheel_fit(c, nr)
        if fit is None: log('wheel: no circle fitted for', g, '- it spins about its centroid'); continue
        cx, cz, R = fit
        d = np.hypot(c[:, 0] - cx, c[:, 2] - cz)
        move_faces(ob, d > 1.03 * R, his['HULL'])                   # fenders and arch panels lumped in go back to the hull
        for _ in range(4):   # hub, axle stub and arch backing across the tyre's width spin with it; the width grows as they join, so repeat until none is left
            wv = verts(ob); y0, y1 = float(wv[:, 1].min()), float(wv[:, 1].max())
            hc, _, _ = fdata(his['HULL'])
            inside = (np.hypot(hc[:, 0] - cx, hc[:, 2] - cz) < 0.9 * R) & (hc[:, 1] > y0) & (hc[:, 1] < y1)
            if not inside.any(): break
            move_faces(his['HULL'], inside, ob)
        wv = verts(ob); y0, y1 = float(wv[:, 1].min()), float(wv[:, 1].max())
        WHEELS[g] = (cx, (y0 + y1) / 2, cz, R, y0, y1)
        log('wheel', g, 'axle', [round(x, 3) for x in WHEELS[g][:3]], 'radius', round(R, 3), 'width', round(y1 - y0, 3))

for g, spec in list(GROUPS.items()):
    if re.fullmatch(r'TREADS[LR]\d*', g):   # a belt per track pod: TREADSL, TREADSL2, ... (Kiln's vehicles run on four pods)
        # a belt the segmentation fused into the hull: "mirrorOf": the other belt's box mirrored across the centre line, or
        # "claim": {"y": [y0, y1], "x": [..], "z": [..]} in unit metres; the hull faces in the box become this group (Sabre and others)
        box = None
        if spec.get('mirrorOf') in TREADS:
            t = TREADS[spec['mirrorOf']]; y0, y1 = t['y']; m = 0.15 * (y1 - y0)
            box = {'y': [-y1 - m, -y0 + m], 'x': [t['x'][0] - m, t['x'][1] + m], 'z': [t['z'][0] - m, t['z'][1] + m]}
        elif 'claim' in spec: box = spec['claim']
        if box is not None:
            hc, _, _ = fdata(his['HULL'])
            mask = np.ones(len(hc), bool)
            for k, i in (('x', 0), ('y', 1), ('z', 2)):
                if k in box: mask &= (hc[:, i] >= box[k][0]) & (hc[:, i] <= box[k][1])
            log('tread', g, 'claims', int(mask.sum()), 'hull faces in', {k: [round(x, 2) for x in v_] for k, v_ in box.items()})
            his[g] = move_faces(his['HULL'], mask, his.get(g), g + '_HI')
        ob = his[g]; v = verts(ob); c, nr, _ = fdata(ob)
        poly = ug.clockwise(ug.simplify_closed(ug.convex_hull_2d(v[:, [0, 2]]), 64))
        height = float(v[:, 2].max() - v.min(0)[2])
        belt = ug.belt_faces(c, nr, poly, height)
        if 'beltMax' in spec: belt &= c[:, 2] < spec['beltMax']   # "beltMax": z (unit metres) above which faces stay hull: the pod's top deck and glacis are not the rubber (the Rigger's pods drew ribbed belt on their decks)
        tint = median_colour(ob, belt)
        move_faces(ob, ~belt, his['HULL'])
        bv = verts(ob)
        poly = ug.clockwise(ug.simplify_closed(ug.convex_hull_2d(bv[:, [0, 2]]), 64))   # the belt's own outline: its length is the loop the texture must tile
        L = ug.loop_length(poly); tile = ug.tile_length(L)
        TREADS[g] = {'outline': poly, 'tile': tile, 'length': L, 'tiles': round(L / tile), 'side': g[6], 'tint': tint, 'y': (float(bv[:, 1].min()), float(bv[:, 1].max())),
                     'x': (float(bv[:, 0].min()), float(bv[:, 0].max())), 'z': (float(bv[:, 2].min()), float(bv[:, 2].max()))}
        if (float(bv[:, 1].mean()) > 0) != (g[6] == 'L'): log('tread WARNING', g, 'lies on the', 'left (+Y)' if bv[:, 1].mean() > 0 else 'right (-Y)', 'side: rename it')
        log('tread', g, 'belt faces', int(belt.sum()), 'of', len(belt), 'loop', round(L, 3), 'm,', TREADS[g]['tiles'], 'tiles of', round(tile, 4), 'm, tint', [round(x, 2) for x in tint])

# A reviewer-named EXHAUST part is a marker, not a node: its top-rear point(s) replace the rule, and its faces go back to the hull.
named_exhaust = []
if 'EXHAUST' in GROUPS:
    ob = his['EXHAUST']; v = verts(ob)
    rear = v[v[:, 0] < v[:, 0].min() + 0.25 * np.ptp(v[:, 0])]; top = rear[rear[:, 2] > rear[:, 2].max() - 0.2 * np.ptp(v[:, 2])]
    for k in ug.split_yz(top[:, 1:3]):
        t = top[k]; named_exhaust.append((np.array([float(t[:, 0].min()), float(t[:, 1].mean()), float(t[:, 2].max())]), np.array([-math.sin(ug.GROUND_TILT), 0.0, math.cos(ug.GROUND_TILT)])))
    move_faces(ob, np.ones(len(ob.data.polygons), bool), his['HULL']); del his['EXHAUST']; bpy.data.objects.remove(ob, do_unlink=True)
    del GROUPS['EXHAUST']; group_names = list(GROUPS)

# "blades": N rebuilds an open rotor from its longest blade: the spinner stays, the longest blade (with any fragments of it) is
# kept and copied round the hub to N evenly spaced blades, and every other piece goes. The Ferry's rotors came out of Tripo
# with three blades, one of them lost to the segmentation; the concept has four (solar.io, 2026-10-23: "a 3 with 3 blades
# instead of a x or + with 4 blades"). The spinner is everything within "spinner" (default 0.18) of the radius of the hub.
# "above": f keeps in a rotor group only the faces in the top (1 - f) of its height; the rest (a nacelle and wing the segmentation
# fused to the blades, as on the Warferry's left rotor) go back to the hull before the rotor is fitted
for g, spec in list(GROUPS.items()):
    if 'above' not in spec or not g.startswith('ROTOR'): continue
    ob = his[g]; c, _, _ = fdata(ob); v = verts(ob)
    cut = float(v[:, 2].min() + spec['above'] * np.ptp(v[:, 2]))
    low = c[:, 2] < cut
    log('above', g, 'cut at', round(cut, 2), 'faces to hull', int(low.sum()), 'of', len(low))
    move_faces(ob, low, his['HULL'])
REBUILT = {}   # rotor group -> (hub, axis, spinner radius) once its blades are rebuilt, for "bladeFrom"
for g, spec in list(GROUPS.items()):
    n = spec.get('blades')
    if not n or not g.startswith('ROTOR'): continue
    import bmesh
    from mathutils import Matrix
    ob = his[g]
    given = [1.0 if spec.get('spin', 'z') == k else 0.0 for k in 'xyz'] if spec.get('axis') == 'spin' else None
    hub, axis, R = ug.rotor_hub(verts(ob), axis=given, dense=spec.get('hub') == 'dense')
    mw = ob.matrix_world.copy(); inv = mw.inverted()
    hubv = Vector(hub.tolist()); ax = Vector(axis.tolist()).normalized()
    ref = (Vector((1, 0, 0)) - ax * ax.x).normalized() if abs(ax.x) < 0.9 else (Vector((0, 1, 0)) - ax * ax.y).normalized(); ref2 = ax.cross(ref)
    def polar(p):   # world point -> (distance from the axis, angle about it)
        d = p - hubv; d = d - ax * d.dot(ax); return d.length, math.atan2(d.dot(ref2), d.dot(ref))
    spinner_r = spec.get('spinner', 0.18) * R
    def off_spinner(o, h, a, sr):   # faces of o outside the spinner of a rotor at hub h, axis a
        c, _, _ = fdata(o); d = c - np.asarray(h); d = d - np.outer(d @ np.asarray(a), a); return np.linalg.norm(d, axis=1) > sr
    if spec.get('bladeFrom') in REBUILT:
        # "bladeFrom": this rotor's blades are the named rotor's rebuilt blades, mirrored left to right about this hub (the
        # Ferry's left rotor came out bent; solar.io, 2026-10-23: give it the right rotor's straight blade, mirrored)
        src = spec['bladeFrom']; h1, a1, sr1 = REBUILT[src]
        gone = move_faces(ob, off_spinner(ob, hub, axis, spinner_r), None, g + '_OLDBLADES')
        if gone is not None: bpy.data.objects.remove(gone, do_unlink=True)
        cp = his[src].copy(); cp.data = his[src].data.copy(); bpy.context.scene.collection.objects.link(cp)
        spin = move_faces(cp, ~off_spinner(cp, h1, a1, sr1), None, g + '_SRCSPINNER')
        if spin is not None: bpy.data.objects.remove(spin, do_unlink=True)
        T = Matrix.Translation(hubv) @ Matrix.Scale(-1, 4, Vector((0, 1, 0))) @ Matrix.Translation(-Vector(h1))
        cp.data.transform(cp.matrix_world.inverted() @ T @ cp.matrix_world); cp.data.flip_normals(); cp.data.update()
        select_only(ob, cp); bpy.context.view_layer.objects.active = ob; bpy.ops.object.join()
        log('blades', g, 'from', src, 'mirrored about the hub', [round(x, 2) for x in hub])
        REBUILT[g] = (hub, axis, spinner_r)
        continue
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.faces.ensure_lookup_table()
    # the blade that reaches furthest, and every face within a narrow strip along the ray from the hub to its tip (a blade
    # comes in several pieces: skin, tip cap, root; another blade is not in the strip). Faces outside every blade's strip go.
    blade = [f for f in bm.faces if polar(mw @ f.calc_center_median())[0] > spinner_r]
    tip_v = max((v for f in blade for v in f.verts), key=lambda v: polar(mw @ v.co)[0])
    best_ang = polar(mw @ tip_v.co)[1]
    half = spec.get('bladeWidth', 0.08) * R
    def in_strip(f):
        r, a = polar(mw @ f.calc_center_median())
        return math.cos(a - best_ang) > 0 and abs(math.sin(a - best_ang)) * r < half
    keep = [f for f in blade if in_strip(f)]
    drop = [f for f in blade if not in_strip(f)]
    log('blades', g, 'tip at', round(math.degrees(best_ang)), 'deg, kept', len(keep), 'faces, dropped', len(drop), 'radius', round(R, 2))
    bmesh.ops.delete(bm, geom=drop, context='FACES')
    hub_l = inv @ hubv; ax_l = (inv.to_3x3() @ ax).normalized()
    for k in range(1, n):
        vs = list({v for f in keep for v in f.verts}); es = list({e for f in keep for e in f.edges})
        dup = bmesh.ops.duplicate(bm, geom=vs + es + keep)
        bmesh.ops.rotate(bm, verts=[e for e in dup['geom'] if isinstance(e, bmesh.types.BMVert)], cent=hub_l, matrix=Matrix.Rotation(2 * math.pi * k / n, 3, ax_l))
    bm.to_mesh(ob.data); bm.free(); ob.data.update()
    REBUILT[g] = (hub, axis, spinner_r)

pivots, muzzles = {}, []
ROTOR_AXIS = {}   # an open rotor's group node is turned so its local Z is the fitted disc normal (the spin axis)
for g, spec in GROUPS.items():
    gv = verts(his[g]); kind = spec.get('pivot', 'centroid')
    if isinstance(kind, list): pivots[g] = PLACED @ Vector(kind)   # a pin measured on the segmentation
    elif kind == 'base':      # turret ring: centre of the lowest tenth, at its lowest level
        b = gv[gv[:, 2] < pct(gv[:, 2], 10)]; pivots[g] = Vector((float(b[:, 0].mean()), float(b[:, 1].mean()), pct(gv[:, 2], 1)))
        if spec.get('muzzle'):   # a gun pod that yaws on its own ring (no TURRET above it): muzzles at its barrels' front tips
            prefix = spec['muzzle'] if isinstance(spec.get('muzzle'), str) else 'MUZZLE'
            for i, (p_, d_) in enumerate(ug.barrel_muzzles(gv)): muzzles.append((g, f'{prefix}{i + 1:02d}', Vector(p_.tolist()), Vector(d_.tolist())))
    elif kind == 'rear':    # barrel trunnion: the end furthest back (-X) on the group's own centre line; muzzles at the front end
        piv, tips = ug.barrel_ends(gv, back=spec.get('aim') == 'back')   # "aim": "back": a gun pointing to the rear (muzzles at the -X end)
        pivots[g] = Vector(piv.tolist())
        if g == 'BARREL' or spec.get('muzzle'):
            prefix = spec['muzzle'] if isinstance(spec.get('muzzle'), str) else 'MUZZLE'
            for i, (p_, d_) in enumerate(tips): muzzles.append((g, f'{prefix}{i + 1:02d}', Vector(p_.tolist()), Vector(d_.tolist())))
    elif kind == 'axle' and g in WHEELS:   # the fitted axle, at the tyre's lateral centre
        pivots[g] = Vector(WHEELS[g][:3])
    elif g in SPIN_CENTRE:   # the fitted duct centre, at the blades' height
        pivots[g] = Vector((SPIN_CENTRE[g].x, SPIN_CENTRE[g].y, float((gv[:, 2].min() + gv[:, 2].max()) / 2)))
    elif kind == 'joint':   # a hinge: where the group meets its parent group (a boom on its turntable)
        pivots[g] = Vector(ug.joint_point(gv, verts(his[spec.get('parent', 'HULL')])).tolist())
    elif g.startswith('ROTOR') and spec.get('spin') and kind == 'centroid':   # open rotor: the blade tips' circle, spun about the disc's own normal
        # "axis": "spin" spins about the group's `spin` axis (the nacelle's up) instead of the blades' fitted plane
        given = [1.0 if spec['spin'] == k else 0.0 for k in 'xyz'] if spec.get('axis') == 'spin' else None
        hub, axis, radius = ug.rotor_hub(gv, axis=given, dense=spec.get('hub') == 'dense')   # "hub": "dense": the spinner, for a rotor missing a blade
        pivots[g] = Vector(hub.tolist()); ROTOR_AXIS[g] = Vector(axis.tolist())
        log('rotor', g, 'hub', [round(x, 2) for x in hub], 'axis', [round(x, 3) for x in axis], 'radius', round(radius, 2))
    else:
        pivots[g] = Vector(((gv.min(0) + gv.max(0)) / 2).tolist())
muzzle = muzzles[0][2] if muzzles else None
log('pivots', {g: [round(x, 2) for x in p] for g, p in pivots.items()}, 'muzzles', {m[1]: [round(x, 2) for x in m[2]] for m in muzzles})

# Exhausts (W5), placed by kind. [] in the batch suppresses every one; a list adds its points.
def place_exhausts():
    if EXHAUST == []: return []
    hull = his['HULL']; out = []
    has_rotor = any(g.startswith('ROTOR') for g in GROUPS)
    if named_exhaust: out = list(named_exhaust)
    elif os.environ.get('EXHAUST_ONLY') == '1': out = []   # only the EXHAUST points given (the Talon: the rule also found its fin tips)
    elif KIND in ('tank', 'vehicle') or (KIND == 'aircraft' and has_rotor):
        from mathutils.bvhtree import BVHTree
        tree = BVHTree.FromObject(hull, bpy.context.evaluated_depsgraph_get())
        hv = verts(hull); top_z = float(hv[:, 2].max()) + 1.0
        def cast(x, y):
            hit = tree.ray_cast(Vector((x, y, top_z)), Vector((0, 0, -1)))
            return None if hit[0] is None else float(hit[0].z)
        out = ug.ground_exhausts(hv.min(0), hv.max(0), cast)
    elif KIND == 'aircraft':
        c, nr, ar = fdata(hull); hv = verts(hull)
        out = ug.aircraft_exhausts(c, nr, ar, hv.min(0), hv.max(0))
    for p_ in EXHAUST or []: out.append((np.array(p_, dtype=float), np.array([-1.0, 0.0, 0.0])))
    return out
exhausts = [(f'EXHAUST{i + 1:02d}', Vector(p_.tolist()), Vector(d_.tolist())) for i, (p_, d_) in enumerate(place_exhausts())]
log('exhausts', {n: [round(x, 2) for x in p] for n, p, _ in exhausts})


# 5. Levels of detail: weld, decimate, fresh UVs, bake colour, roughness and normals from the full model.
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 4
if os.environ.get('BAKE_DEVICE', 'CPU').upper() == 'GPU':   # Metal on Apple silicon; falls back to the CPU when no GPU device is offered
    cp_ = bpy.context.preferences.addons['cycles'].preferences
    for kind_ in ('METAL', 'OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
        try: cp_.compute_device_type = kind_
        except TypeError: continue
        cp_.get_devices()
        gpus_ = [d for d in cp_.devices if d.type == kind_]
        if gpus_:
            for d in cp_.devices: d.use = d.type == kind_
            scene.cycles.device = 'GPU'; log('bake device', kind_, [d.name for d in gpus_]); break
if scene.world is None: scene.world = bpy.data.worlds.new('bake')
scene.world.light_settings.distance = AO_DIST   # the AO bake's reach
scene.render.bake.use_pass_direct = False; scene.render.bake.use_pass_indirect = False; scene.render.bake.use_pass_color = True
total_hi = sum(len(o.data.polygons) for o in his.values())
ext_max = float(ext.max())

def deviation(lo, hi):
    """How far the full model strays from its reduced copy (world units, 99th percentile). The bake searches only
    that far: a fixed fraction of the model's size reaches neighbouring surfaces on big or crowded models (it smeared a
    rifle into the Warden's chest and blotched the Foundry)."""
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get(); tree = BVHTree.FromObject(lo, dg)
    hv = np.empty(len(hi.data.vertices) * 3); hi.data.vertices.foreach_get('co', hv); hv = hv.reshape(-1, 3)
    pick = np.random.default_rng(3).choice(len(hv), min(40000, len(hv)), replace=False)
    d = np.array([(tree.find_nearest(Vector(hv[i].tolist()))[3] or 0.0) for i in pick])
    return float(np.percentile(d, 99)) * max(lo.matrix_world.to_scale())

BAKE_DIST = {}
SHARED = {}
def bake(kind, lo, hi, node, nt):
    for n in nt.nodes: n.select = False
    node.select = True; nt.nodes.active = node
    select_only(lo, hi); bpy.context.view_layer.objects.active = lo
    bpy.context.view_layer.update()
    # The bake's distances are in the low mesh's own units, BAKE_DIST and ext_max are world metres: a rigged unit's meshes hang under the scaled armature
    # (1.84 for the Warden), so a world distance used as it stands cast rays 1.84 times too far, into the unit's other limbs, and the bake came out nearly black.
    cage = max(BAKE_DIST[lo.name] * 1.2, 0.001 * ext_max) / max(max(lo.matrix_world.to_scale()), 1e-6)
    kw = dict(type=kind, use_selected_to_active=True, cage_extrusion=cage, max_ray_distance=cage * 2.5, margin=8)
    if kind == 'DIFFUSE': kw['pass_filter'] = {'COLOR'}
    bpy.ops.object.bake(**kw)

def source_image(mat, sock):
    """The image that feeds a Principled BSDF input of `mat`, through any separate/mix nodes; None if a constant feeds it."""
    bs = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    lk = bs.inputs[sock].links if bs is not None else None
    while lk:
        n = lk[0].from_node
        if n.type == 'TEX_IMAGE': return n.image
        ins = [i for i in n.inputs if i.links]; lk = ins[0].links if ins else None
    return None

def bake_mr(lo, hi, node, nt):
    """Bakes the full model's metallic-roughness map itself (glTF: G roughness, B metal) as emission. The Cycles
    ROUGHNESS bake came out near 0 on Tripo models (Rigger hull 0.04 against the source's 0.25) and metal was a flat
    0.35 (the source's is 0.06), so every unit rendered as polished chrome. Returns False when the source has no map."""
    src = hi.data.materials[0] if hi.data.materials else None
    im = source_image(src, 'Roughness') if src is not None and src.use_nodes else None
    if im is None: return False
    snt = src.node_tree; out = next(n for n in snt.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output)
    old = out.inputs['Surface'].links[0].from_socket if out.inputs['Surface'].links else None
    tx = snt.nodes.new('ShaderNodeTexImage'); tx.image = im; em = snt.nodes.new('ShaderNodeEmission')
    snt.links.new(tx.outputs['Color'], em.inputs['Color']); snt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    try: bake('EMIT', lo, hi, node, nt)
    finally:
        if old is not None: snt.links.new(old, out.inputs['Surface'])
        snt.nodes.remove(tx); snt.nodes.remove(em)
    return True

TREAD_MAT = {}
def tread_material(tag, tint):
    """The belts' material: a tileable link texture and normal map, tinted to the original belt (shared by both belts of a LOD)."""
    if tag in TREAD_MAT: return TREAD_MAT[tag]
    base, nrm = ttx.tread_maps(tint)
    def mk(nm, arr, noncolor):
        h, w = arr.shape[:2]; im = bpy.data.images.new(nm, w, h, alpha=False)
        if noncolor: im.colorspace_settings.name = 'Non-Color'
        im.pixels.foreach_set(np.concatenate([np.flipud(arr), np.ones((h, w, 1))], -1).astype(np.float32).ravel()); im.pack(); return im
    mat = bpy.data.materials.new(f'{key}_tread{tag}'); mat.use_nodes = True; nt = mat.node_tree; bsdf = nt.nodes['Principled BSDF']
    tb = nt.nodes.new('ShaderNodeTexImage'); tb.image = mk(f'{key}_tread{tag}_base', base, False)
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = mk(f'{key}_tread{tag}_normal', nrm, True)
    nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    nt.links.new(tb.outputs['Color'], bsdf.inputs['Base Color']); bsdf.inputs['Roughness'].default_value = 0.75; bsdf.inputs['Metallic'].default_value = 0.35
    TREAD_MAT[tag] = mat
    return mat

def tread_uvs(lo, name):
    """UVs of a belt mesh (triangles): U is arc length along the track outline over the tile length, V is Y across the belt; a triangle across the seam keeps U continuous."""
    t = TREADS[name]; me = lo.data
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    li = np.empty(len(me.loops), dtype=np.int32); me.loops.foreach_get('vertex_index', li)
    u, v = ug.tread_uv(co, t['outline'], t['tile'])
    y0, y1 = t['y']; v = (co[:, 1] - y0) / max(y1 - y0, 1e-9)
    uc = ug.fix_seam(u[li].reshape(-1, 3), t['tiles']); vc = v[li].reshape(-1, 3)
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    layer = me.uv_layers.new(name='UVMap'); layer.data.foreach_set('uv', np.stack([uc.ravel(), vc.ravel()], 1).ravel())

TEAM_PREVIEW = {}
def team_paint(lows, tag):
    """Team-paint masks (decision T): one 8-bit greyscale PNG per part, from the part's base map; the base material is flagged to use it."""
    pct_by_part = {}
    for name, lo in lows.items():
        if name in TREADS: continue
        mat = lo.data.materials[0]; base = next(n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image.name.endswith('_base')).image
        px = pixels(base); size = px.shape[0]
        opt = dict(TEAM_MASK)
        if 'min_region' in opt: opt['min_region'] = max(2, int(round(opt['min_region'] * (size / 4096) ** 2)))   # given in texels of a 4096 map
        m = tmk.team_mask(px[..., :3], **opt)
        pct_by_part[name] = round(float((m >= 0.5).mean() * 100), 3)
        if not (m >= 0.5).any(): continue
        me = lo.data; uvl = me.uv_layers.active
        if uvl is not None and len(me.loop_triangles):
            uv = np.empty(len(me.loops) * 2); uvl.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
            lt = np.empty(len(me.loop_triangles) * 3, dtype=np.int32); me.loop_triangles.foreach_get('loops', lt)
            m = tmk.pad_into_margin(m, tmk.island_coverage(uv[lt].reshape(-1, 3, 2), size), 8)
        fn = f'textures/{key}_{name.lower()}{tag}_team.png'
        tmk.write_png_gray(os.path.join(OUT, fn), tmk.to_u8(np.flipud(m)))   # PNG row 0 is the top; Blender's pixel row 0 is the bottom
        mat['gen'] = {'teamColor': 'texture', 'teamMask': fn}
        TEAM_PREVIEW.setdefault(tag, {})[name] = (px[..., :3].copy(), m)
    stats[f'team_px_pct{tag}'] = pct_by_part

def make_lows(budget, tex, tag):
    lows = {}
    # a belt's floor comes out of the other parts' share, so the unit stays within its triangle budget
    belt_extra = sum(max(0.0, min(len(his[g].data.polygons), 0.03 * budget) - budget * len(his[g].data.polygons) / sum(len(o.data.polygons) for o in his.values())) for g in TREADS)
    other = (budget - belt_extra) / budget
    for name, hi in his.items():
        lo = hi.copy(); lo.data = hi.data.copy(); lo.name = name if name == 'HULL' else name + '_MESH'
        scene.collection.objects.link(lo)
        lv = np.empty(len(lo.data.vertices) * 3); lo.data.vertices.foreach_get('co', lv); lv = lv.reshape(-1, 3)
        local_ext = float((lv.max(0) - lv.min(0)).max())   # mesh data can be in other units than the world (rigged)
        keep = (tag or '_lod0')[1:] in KEEP_UV
        if not keep:   # welding joins UV-seam splits, which only a rebake can afford
            bm = bmesh.new(); bm.from_mesh(lo.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0003 * local_ext); bm.to_mesh(lo.data); bm.free(); lo.data.update()
        if name in TREADS: target = min(len(hi.data.polygons), max(0.03 * budget, budget * len(hi.data.polygons) / total_hi))   # a belt keeps enough triangles to hold its outline (its length sets the texture's scale)
        elif name == 'WEAPON': target = 0.1 * budget   # a hand weapon gets a tenth of the unit's budget, however dense its source
        else: target = max(300, other * budget * (0.9 if 'WEAPON' in his else 1.0) * len(hi.data.polygons) / (total_hi - (len(his['WEAPON'].data.polygons) if 'WEAPON' in his else 0)))
        # Collapse stalls on the near-duplicate vertices and slivers it leaves itself (34 of the 122 Skin 2050 LOD1s came
        # out 1.2 to 4.5 times their budget; the Recon Drone stuck at 20k for a 6k budget). Merging those (0.2% of the part)
        # and dissolving the degenerate faces frees it, and a second collapse then reaches the budget. LOD1 only: it is
        # rebaked, and the merge would tear the generator's UVs that LOD0 keeps.
        tri_count = lambda: sum(len(p.vertices) - 2 for p in lo.data.polygons)
        def collapse():
            m = lo.modifiers.new('dec', 'DECIMATE'); m.ratio = min(1.0, target / max(tri_count(), 1))
            select_only(lo)
            while lo.modifiers[0].name != 'dec': bpy.ops.object.modifier_move_up(modifier='dec')
            bpy.ops.object.modifier_apply(modifier='dec')
        collapse()
        # Nets, tarps and cloth (Hark, Supply Yard) need a wider merge: step it up until the budget fits. Not on rigged
        # infantry: a wide merge pulls a skinned body together (the Nomad's ghillie LOD1 became a blob), so they stop at 0.2%.
        for th in ((0.002,) if RIGGED else (0.002, 0.005, 0.01)):
            if tri_count() <= 1.1 * target or keep: break
            select_only(lo); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
            bpy.ops.mesh.dissolve_degenerate(threshold=0.001 * local_ext); bpy.ops.mesh.remove_doubles(threshold=th * local_ext)
            bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode='OBJECT')
            collapse()
        if name == 'HULL' and WHEELS:   # a reduced hull can bridge the hole a wheel left with long faces whose centres fall inside the tyre: drop them
            bm = bmesh.new(); bm.from_mesh(lo.data); bm.faces.ensure_lookup_table(); drop = []
            for f_ in bm.faces:
                c_ = f_.calc_center_median()
                if any(math.hypot(c_.x - w[0], c_.z - w[2]) < 0.9 * w[3] and w[4] < c_.y < w[5] for w in WHEELS.values()): drop.append(f_)
            if drop: bmesh.ops.delete(bm, geom=drop, context='FACES')
            bm.to_mesh(lo.data); bm.free(); lo.data.update()
        select_only(lo); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.delete_loose()
        bpy.ops.mesh.normals_make_consistent(inside=False)
        if name in TREADS:   # a belt: own UVs from the track outline, one shared link texture; nothing to bake
            bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode='OBJECT')
            tread_uvs(lo, name); lo.data.materials.clear(); lo.data.materials.append(tread_material(tag, TREADS[name]['tint']))
            lows[name] = lo; stats[f'{name}{tag}_tris'] = len(lo.data.polygons)
            continue
        if keep:   # the generator's own UVs and maps, resized once to the budget and shared by every part
            # The reduced mesh keeps the full mesh's smooth normals, which smear across its now-large flat faces and read as gloss
            # (the Rigger's plates); recompute them with edges over 30 degrees sharp.
            bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.customdata_custom_splitnormals_clear()
            bpy.ops.object.mode_set(mode='OBJECT'); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(30))
            src = hi.data.materials[0]; bs = next(n for n in src.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
            def feed(sock):
                lk = bs.inputs[sock].links
                while lk:
                    n = lk[0].from_node
                    if n.type == 'TEX_IMAGE': return n.image
                    ins = [i for i in n.inputs if i.links]; lk = ins[0].links if ins else None
            lo.data.materials.clear()
            mat = bpy.data.materials.new(f'{key}_{name.lower()}{tag}'); mat.use_nodes = True; nt = mat.node_tree; bsdf = nt.nodes['Principled BSDF']
            # The full mesh's look is in its geometry, not its normal map (the raw Rigger renders the same without it), so a reduced
            # copy is baked a fresh normal map from the full mesh into the generator's own UVs, one image shared by every part.
            bake_nrm = True   # rigged units too: hi and lo are both in the rest pose under the armature, so the bake sees the same bind pose on both
            nrm_node = None; base_img = None
            src_key = (feed('Base Color') or hi).name   # parts cut from one generated model share its UVs and so one baked image; a separate model (the infantry's weapon) has its own
            for sock, suffix, nc in (('Base Color', 'base', False), ('Roughness', 'mr', True), ('Normal', 'normal', True)):
                im = feed(sock)
                if im is None and not (suffix == 'normal' and bake_nrm): continue
                k = ('baked_normal', tex, tag, src_key) if suffix == 'normal' and bake_nrm else (im.name, tex, tag) if suffix == 'base' and bake_nrm and AO_STRENGTH > 0 else (im.name, tex)
                if k not in SHARED:
                    if k[0] == 'baked_normal':
                        psize = tex if name == 'HULL' else max(512, tex // 2); SHARED[k] = bpy.data.images.new(f'{key}{tag}_normal', psize, psize); SHARED[k].colorspace_settings.name = 'Non-Color'
                        SHARED[k].generated_color = (0.5, 0.5, 1.0, 1.0); SHARED[k].file_format = 'PNG'
                    else:
                        SHARED[k] = fresh(im, tex if name == 'HULL' else max(512, tex // 2), f'{key}_{name.lower()}{tag}_{suffix}', nc)
                        if suffix == 'mr' and bake_nrm: roughen(SHARED[k])
                tn_ = nt.nodes.new('ShaderNodeTexImage'); tn_.image = SHARED[k]
                if suffix == 'normal': nrm_node = tn_
                if suffix == 'base': base_img = tn_.image
                if suffix == 'base': nt.links.new(tn_.outputs['Color'], bsdf.inputs['Base Color'])
                elif suffix == 'mr':
                    sp = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(tn_.outputs['Color'], sp.inputs['Color'])
                    nt.links.new(sp.outputs['Green'], bsdf.inputs['Roughness']); nt.links.new(sp.outputs['Blue'], bsdf.inputs['Metallic'])
                else:
                    nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(tn_.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
            lo.data.materials.append(mat); lows[name] = lo
            if bake_nrm and nrm_node is not None:
                BAKE_DIST[lo.name] = deviation(lo, hi)
                log('bake distance', lo.name, tag or 'lod0', round(BAKE_DIST[lo.name], 4), 'm (normal only, generator UVs)')
                scene.render.bake.use_clear = False   # every part bakes into the shared image
                bake('NORMAL', lo, hi, nrm_node, nt)
                if AO_STRENGTH > 0 and base_img is not None:
                    ak = ('baked_ao', tex, tag, src_key)
                    if ak not in SHARED:
                        psize = tex if name == 'HULL' else max(512, tex // 2); SHARED[ak] = bpy.data.images.new(f'{key}{tag}_ao', psize, psize); SHARED[ak].colorspace_settings.name = 'Non-Color'
                        SHARED[ak].generated_color = (1.0, 1.0, 1.0, 1.0)
                        AO_INTO.setdefault(tag, []).append((base_img, SHARED[ak]))
                    an = nt.nodes.new('ShaderNodeTexImage'); an.image = SHARED[ak]
                    samples = scene.cycles.samples; scene.cycles.samples = AO_SAMPLES
                    bake('AO', lo, hi, an, nt)
                    scene.cycles.samples = samples; nt.nodes.remove(an)
                scene.render.bake.use_clear = True; nrm_node.image.pack()
            stats[f'{name}{tag}_tris'] = sum(len(p.vertices) - 2 for p in lo.data.polygons)
            continue
        while lo.data.uv_layers: lo.data.uv_layers.remove(lo.data.uv_layers[0])
        lo.data.uv_layers.new(name='UVMap')
        bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004)
        # smart_project's own packing left most of the atlas empty (the Rigger's 4K hull map held texels on 22% of it); repacking with rotation fills it
        bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(rotate=True, margin=0.003); bpy.ops.object.mode_set(mode='OBJECT')
        BAKE_DIST[lo.name] = deviation(lo, hi)
        log('bake distance', lo.name, tag or 'lod0', round(BAKE_DIST[lo.name], 4), 'm (99th percentile of full-to-reduced)')
        lo.data.materials.clear()
        size = tex if name == 'HULL' else max(512, tex // 2)
        mat = bpy.data.materials.new(f'{key}_{name.lower()}{tag}'); mat.use_nodes = True; nt = mat.node_tree; bsdf = nt.nodes['Principled BSDF']
        def img(suffix, noncolor):
            i = bpy.data.images.new(f'{key}_{name.lower()}{tag}_{suffix}', size, size)
            if noncolor: i.colorspace_settings.name = 'Non-Color'
            n = nt.nodes.new('ShaderNodeTexImage'); n.image = i; return n
        tb, tr, tn = img('base', False), img('rough', True), img('normal', True)
        lo.data.materials.append(mat)
        bake('DIFFUSE', lo, hi, tb, nt); has_mr = bake_mr(lo, hi, tr, nt)
        if not has_mr: bake('ROUGHNESS', lo, hi, tr, nt)
        bake('NORMAL', lo, hi, tn, nt)
        rp = np.empty(size * size * 4, dtype=np.float32); tr.image.pixels.foreach_get(rp); rp = rp.reshape(-1, 4)
        mrp = np.zeros_like(rp); mrp[:, 3] = 1
        if has_mr:   # a texel whose ray missed the full model bakes 0, a mirror: give it the model's typical roughness
            mrp[:, 1:3] = rp[:, 1:3]; hit = mrp[:, 1] >= 0.02
            if hit.any(): mrp[~hit, 1] = float(np.median(mrp[hit, 1]))
        else: mrp[:, 1] = rp[:, 0]; mrp[:, 2] = 0.35
        mr = bpy.data.images.new(f'{key}_{name.lower()}{tag}_mr', size, size); mr.colorspace_settings.name = 'Non-Color'; mr.pixels.foreach_set(mrp.ravel()); mr.pack()
        tr.image = mr
        sep = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(tr.outputs['Color'], sep.inputs['Color'])
        nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness']); nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
        nt.links.new(tb.outputs['Color'], bsdf.inputs['Base Color'])
        nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
        tb.image.pack(); tn.image.pack()
        lows[name] = lo
        stats[f'{name}{tag}_tris'] = sum(len(p.vertices) - 2 for p in lo.data.polygons)
    team_paint(lows, tag)
    for base_img, ao_img in AO_INTO.pop(tag, []):   # after the team masks, which are read from the plain colour
        b = pixels(base_img); a = pixels(ao_img)[..., :1]
        b[..., :3] *= (1.0 - AO_STRENGTH) + AO_STRENGTH * a
        base_img.pixels.foreach_set(b.ravel()); base_img.pack()
        log('ao', base_img.name, 'mean', round(float(a.mean()), 3))
    return lows

# 6. Hierarchy: <KEY> > HULL > groups (pivot empties holding their meshes) > MUZZLE01; SMOKE01, FIRE01 on the hull.
def empty(name, loc, parent):
    e = bpy.data.objects.new(name, None); scene.collection.objects.link(e)
    e.parent = parent
    if parent is not None: e.matrix_parent_inverse = Matrix.Identity(4)
    e.location = Vector(loc) - (parent.matrix_world.translation if parent else Vector()); bpy.context.view_layer.update()
    return e
def aim(e, direction):
    """Turn an empty so its +X axis points along `direction` (parent space; every parent here has identity rotation)."""
    e.rotation_mode = 'QUATERNION'; e.rotation_quaternion = Vector((1, 0, 0)).rotation_difference(Vector(direction).normalized())
def parent_keep(ob, parent):   # mesh data is in world space; move it into the parent's space (exporter ignores parent inverse)
    off = parent.matrix_world.translation.copy(); ob.parent = parent; ob.matrix_parent_inverse = Matrix.Identity(4)
    ob.location = (0, 0, 0); ob.data.transform(Matrix.Translation(-off)); ob.data.update(); bpy.context.view_layer.update()

DAMAGE_POINTS = {}
def assemble(lows):
    root = empty(KEY, (0, 0, 0), None); nodes = {KEY: root}
    if RIGGED:
        # the armature carries the placement; meshes stay skinned to it
        # (the low meshes are copies of the skinned mesh, so they keep its parent and Armature modifier)
        arm.parent = root; arm.matrix_parent_inverse = Matrix.Identity(4); bpy.context.view_layer.update()
        nodes['HULL'] = lows['HULL']
    else:
        H = lows['HULL']; parent_keep(H, root); nodes['HULL'] = H
        pending = dict(GROUPS)
        while pending:   # parents before children
            for g, spec in list(pending.items()):
                par = spec.get('parent', 'HULL')
                if par not in nodes: continue
                e = empty(g, pivots[g], nodes[par]); parent_keep(lows[g], e); nodes[g] = e; del pending[g]
                if g in ROTOR_AXIS:   # turn the node onto the disc normal; the mesh is turned back, so it stays where it was
                    base = Vector((0, 0, 1)).rotation_difference(ROTOR_AXIS[g])
                    lows[g].data.transform(base.inverted().to_matrix().to_4x4()); lows[g].data.update()
                    e.rotation_mode = 'QUATERNION'; e.rotation_quaternion = base; bpy.context.view_layer.update()
        for holder_g, mname, mpos, mdir in muzzles:
            m = empty(mname, mpos, nodes[holder_g]); aim(m, mdir)
        # "hang": {"winchAhead": F} on a slung load (the Ferry's crates, partsWhen `carrying`): the engine's supply rig (render/gatherRig.ts) reads two nodes from the art,
        # SLING at the top centre of the load (where its line hangs from: the load itself lowers and rises on it) and WINCH ahead of the load by F of its length (where the
        # claw's line comes down), both on the hull; without them the rig measures the picture and guesses.
        for g, spec in GROUPS.items():
            hg = spec.get('hang')
            if hg is None: continue
            lo_, hi_ = verts(his[g]).min(0), verts(his[g]).max(0); ctr_ = (lo_ + hi_) / 2
            empty('SLING', Vector((ctr_[0], ctr_[1], hi_[2])), nodes['HULL'])
            empty('WINCH', Vector((hi_[0] + float(hg.get('winchAhead', 0.3)) * (hi_[0] - lo_[0]), ctr_[1], hi_[2])), nodes['HULL'])
        for g, w in WHEELS.items():
            nodes[g]['gen'] = {'wheel': {'radius': round(float(w[3]), 4)}}
        for g, t in TREADS.items():
            nodes[g]['gen'] = {'tread': {'side': t['side'], 'metresPerU': round(float(t['tile']), 5)}}
    hv = np.concatenate([verts(lo) for lo in lows.values()])
    holder = nodes['HULL'] if not RIGGED else root
    for ename, epos, edir in exhausts:
        aim(empty(ename, epos, holder), edir)
    if not DAMAGE_POINTS:   # measured once, on LOD0, so every LOD (and the damaged and wreck models) puts them in the same place
        DAMAGE_POINTS['SMOKE01'] = (0.0, 0.0, pct(hv[:, 2], 95)); DAMAGE_POINTS['FIRE01'] = (float(hv[:, 0].mean()), 0.0, pct(hv[:, 2], 70))
    for pname, ppos in DAMAGE_POINTS.items(): empty(pname, ppos, holder)
    return root, nodes

FRAME_F = (math.sqrt(0.5), -math.sqrt(0.5), 0.0, 0.0)   # Blender (w, x, y, z): -90 degrees about X, glTF [-0.7071068, 0, 0, 0.7071068]
def gltf_export(path, **kw):
    """Every export goes through here: frame F puts W3D's -90 degrees about X on the root <KEY> (it is applied only now, so the build above
    stays in plain Z-up space), and the exporter keeps Blender's Z-up axes (export_yup=False) so the pivots below the root are in W3D's frame."""
    root = bpy.data.objects.get(KEY)
    if root is not None: root.rotation_mode = 'QUATERNION'; root.rotation_quaternion = FRAME_F
    try:
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_extras=True, export_yup=False, **kw)
    finally:
        if root is not None: root.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)

def export(path, anim=False):
    select_only(*[o for o in scene.objects if o.type in ('MESH', 'EMPTY', 'ARMATURE')])
    gltf_export(path, export_apply=False, export_animations=anim, export_image_format='JPEG' if not KEEP_UV else 'AUTO', export_jpeg_quality=90, export_skins=RIGGED)

def remove_lows(lows, root):
    for lo in lows.values(): bpy.data.objects.remove(lo, do_unlink=True)
    for o in [o for o in scene.objects if o.type == 'EMPTY']: bpy.data.objects.remove(o, do_unlink=True)

for o in his.values(): o.hide_render = False
HI_PARENT = {o: o.parent for o in his.values()}   # a rigged unit's full-detail meshes hang under the armature; LOD1's copies must too
if RIGGED: arm.data.pose_position = 'REST'
for tag, budget, tex in (('', B0, T0), ('_lod1', B1, T1)):
    t = time.time(); lows = make_lows(budget, tex, tag); root, nodes = assemble(lows)
    for hi in his.values(): hi.hide_set(True); hi.hide_render = True
    hide = [hi for hi in his.values()]
    for hi in hide: hi.select_set(False)
    # the full-detail meshes must not be exported
    for hi in hide: hi.parent = None
    tmp = [hi for hi in hide]
    for hi in tmp: scene.collection.objects.unlink(hi)
    export(os.path.join(OUT, f'models/{key}{tag}.glb'))
    stats[f'glb{tag}_kb'] = os.path.getsize(os.path.join(OUT, f'models/{key}{tag}.glb')) // 1024
    log('exported', f'{key}{tag}.glb', stats[f'glb{tag}_kb'], 'KB', round(time.time() - t, 1), 's')
    if tag == '_lod1': break
    for hi in tmp: scene.collection.objects.link(hi); hi.hide_set(False); hi.hide_render = False; hi.parent = HI_PARENT[hi]   # LOD0's export unparented them
    remove_lows(lows, root)

# 7. Damaged and wreck (not for infantry), from LOD1: scorched textures; the wreck also slumps or tilts.
rng = np.random.default_rng(7)
def burn(img, amount, soot):
    p = pixels(img); h, w = p.shape[:2]
    m = rng.random((16, 16)); m = np.kron(m, np.ones((h // 16, w // 16)))[:h, :w]
    for _ in range(3): m = (m + np.roll(m, 37, 0) + np.roll(m, 53, 1) + np.roll(m, -41, 0) + np.roll(m, -29, 1)) / 5
    m = np.clip((m - (1 - amount)) / max(amount, 1e-3), 0, 1)[..., None]
    p[..., :3] = p[..., :3] * (1 - 0.75 * m) * (1 - soot) + soot * 0.05
    img.pixels.foreach_set(p.ravel()); img.pack()
if KIND != 'infantry':
    originals = {im.name: pixels(im).copy() for im in bpy.data.images if im.name.endswith('_base') and '_lod1' in im.name}
    for n in originals: burn(bpy.data.images[n], 0.55, 0.15)
    export(os.path.join(OUT, f'models/{key}_damaged.glb'))
    for n in originals: burn(bpy.data.images[n], 0.9, 0.55)
    team_gen = {m.name: m['gen'].to_dict() for m in bpy.data.materials if 'gen' in m}
    for m in bpy.data.materials:
        if 'gen' in m: del m['gen']          # the wreck's part is teamColor:false, and has no mask
    H = nodes['HULL']
    if KIND == 'aircraft': H.rotation_euler = (math.radians(14), math.radians(-9), math.radians(20))
    elif KIND == 'structure': H.scale = (1, 1, 0.82)
    else: H.rotation_euler = (math.radians(4), 0, math.radians(6))
    export(os.path.join(OUT, f'models/{key}_wreck.glb'))
    H.rotation_euler = (0, 0, 0); H.scale = (1, 1, 1)
    for mn, gen in team_gen.items(): bpy.data.materials[mn]['gen'] = gen
    for n, px in originals.items(): bpy.data.images[n].pixels.foreach_set(px.ravel()); bpy.data.images[n].pack()

# 8. Clips. Rigged: the generator's clips, on the armature alone. Otherwise: spinning parts and a turret scan.
clips = []
def make_work_clip():
    """WORK_CLIP=1: a `work` action for a rigged builder (unit_geom.work_pose): each bone's whole rotation in the unit's frame. Every bone is set by
    asking Blender for the orientation it should end up with (`pose_bone.matrix`, parents first, the armature re-evaluated between generations) and
    the keys are read back from the resulting pose, so the bone's own axes, its parent's pose and the armature object's frame never enter by hand
    (working the local rotations out by hand came out a quarter turn about X off on this rig, and the cause was not worth chasing). The hips sink so
    the bent knees keep the feet down."""
    scene.render.fps = 30
    root_ = bpy.data.objects.get(KEY)
    if root_ is not None: root_.rotation_mode = 'QUATERNION'; root_.rotation_quaternion = (1, 0, 0, 0)   # the last export left frame F's turn in the evaluated matrices
    bpy.context.view_layer.update()
    arm.data.pose_position = 'POSE'
    act = bpy.data.actions.new('work'); act.use_fake_user = True
    arm.animation_data_create(); arm.animation_data.action = act
    for pb in arm.pose.bones:   # the weapon fitting left the pose where the shoot clip was sampled (kneeling): start from the rest pose
        pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
    mw = arm.matrix_world.to_3x3().normalized()                                         # armature space -> the unit's frame (rotation only)
    missing = [n for n in ug.WORK_BONES if n not in arm.data.bones]
    if missing: raise RuntimeError(f'work clip: the rig has no bone {missing}')
    depth = {}
    def dep(b): return 0 if b.parent is None else depth.setdefault(b.name, dep(b.parent) + 1)
    generations = {}
    for b in arm.data.bones: generations.setdefault(dep(b), []).append(b)
    drop = Vector((0, 0, -ug.WORK_DROP * SIZE)) / arm.matrix_world.to_scale()[0]          # in the unit's frame, in armature units (the object is scaled to the unit's size)
    for f in range(1, ug.WORK_FRAMES + 1):
        pose = ug.work_pose(f); cum = {}
        for g in sorted(generations):
            bpy.context.view_layer.update()                                               # the generation above is posed: its children's heads follow it
            for b in generations[g]:
                Wp = cum[b.parent.name] if b.parent else Matrix.Identity(3)
                W = Wp
                if b.name in pose:
                    W = Matrix.Identity(3)
                    for ax, deg in pose[b.name]: W = Matrix.Rotation(math.radians(deg), 3, ax.upper()) @ W
                cum[b.name] = W
                pb = arm.pose.bones[b.name]
                head = pb.matrix.translation.copy()
                if b.name == 'Hip': head += mw.inverted() @ drop
                pb.matrix = Matrix.Translation(head) @ (mw.inverted() @ W @ mw @ b.matrix_local.to_3x3().normalized()).to_4x4()
        for pb in arm.pose.bones:
            pb.keyframe_insert('rotation_quaternion', frame=f)
            if pb.name == 'Hip': pb.keyframe_insert('location', frame=f)
        if f == 1 and os.environ.get('WORK_DEBUG'):
            bpy.context.view_layer.update(); ae = arm.evaluated_get(bpy.context.evaluated_depsgraph_get())
            for n in ('L_Thigh', 'L_Calf', 'R_Forearm', 'Head'):
                pb = ae.pose.bones[n]; bb = arm.data.bones[n]
                log('work dbg', n, 'rest head', [round(x, 3) for x in arm.matrix_world @ bb.head_local], 'tail', [round(x, 3) for x in arm.matrix_world @ bb.tail_local],
                    'posed head', [round(x, 3) for x in arm.matrix_world @ pb.head], 'tail', [round(x, 3) for x in arm.matrix_world @ pb.tail])
    arm.animation_data.action = None
    log('work clip', ug.WORK_FRAMES, 'frames')

if RIGGED:
    for o in list(scene.objects):
        if o.type == 'MESH': bpy.data.objects.remove(o, do_unlink=True)
    if os.environ.get('WORK_BLEND'): bpy.ops.wm.save_as_mainfile(filepath=os.environ['WORK_BLEND'], copy=True)
    if os.environ.get('WORK_CLIP') == '1': make_work_clip()     # after the meshes are gone: every evaluation below is the armature alone
    arm.data.pose_position = 'POSE'
    clips = [a.name for a in bpy.data.actions]
    select_only(*[o for o in scene.objects if o.type in ('ARMATURE', 'EMPTY')])
    gltf_export(os.path.join(OUT, f'anims/{key}.glb'), export_animations=True, export_animation_mode='ACTIONS', export_skins=True)
else:
    scene.render.fps = 30; animated = []
    for g, spec in GROUPS.items():
        e = nodes[g]; ax = spec.get('spin')
        if ax and g in ROTOR_AXIS:   # about the node's own Z, which is the disc normal
            base = e.rotation_quaternion.copy()
            for f in range(1, 32):
                e.rotation_quaternion = base @ Quaternion((0, 0, 1), math.radians(360 * (f - 1) / 30 * 2)); e.keyframe_insert('rotation_quaternion', frame=f)
            animated.append(e)
        elif ax:   # "period": seconds per turn (a sensor ring); unset, two turns a second over 31 frames (a rotor)
            i = 'xyz'.index(ax)
            for f, a in ug.spin_keys(spec.get('period')):
                r = [0, 0, 0]; r[i] = a; e.rotation_euler = r; e.keyframe_insert('rotation_euler', frame=f)
            animated.append(e)
    if 'TURRET' in nodes:
        T = nodes['TURRET']
        for f, yaw in ((1, 0), (16, 25), (31, 0)): T.rotation_euler = (0, 0, math.radians(yaw)); T.keyframe_insert('rotation_euler', frame=f)
        animated.append(T)
    for e in animated:
        for fc in e.animation_data.action.fcurves if hasattr(e.animation_data.action, 'fcurves') else []:
            for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
    def to_track(objs, clip):
        for e in objs:
            a = e.animation_data.action; a.name = f'{clip}.{e.name}'
            tr = e.animation_data.nla_tracks.new(); tr.name = clip; tr.strips.new(clip, 1, a); e.animation_data.action = None
    if animated:
        to_track(animated, f'{key}.idle'); clips.append(f'{key}.idle')
    # "swing": {"axis": "z"|"y"|"x", "deg": D, "phase": P} — a builder's arm working: D degrees each way about the node's own
    # axis, one cycle in two seconds, in the clip <key>.build (played while the unit is constructing; write_unit_pack.py).
    swung = []
    for g, spec in GROUPS.items():
        sw = spec.get('swing')
        if not sw: continue
        e = nodes[g]; e.rotation_mode = 'QUATERNION'; base = e.rotation_quaternion.copy()
        axis = Vector([(1 if sw.get('axis', 'z') == c else 0) for c in 'xyz'])
        for f in range(1, 62):
            ang = math.radians(sw.get('deg', 20)) * math.sin(2 * math.pi * (f - 1) / 60 + sw.get('phase', 0))
            e.rotation_quaternion = base @ Quaternion(axis, ang); e.keyframe_insert('rotation_quaternion', frame=f)
        swung.append(e)
    if swung:
        for e in swung:
            for fc in e.animation_data.action.fcurves if hasattr(e.animation_data.action, 'fcurves') else []:
                for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
        to_track(swung, f'{key}.build'); clips.append(f'{key}.build')
    # "walk": {"deg": D, "lift": L, "gait": "trot"|"walk"} — a leg of a walker (gear legs): it swings D degrees each way about its hip's lateral axis
    # and the foot lifts outward up to L degrees on the forward swing (unit_geom.walk_pose), one cycle in half a second, in the clip <key>.walk
    # (played while the unit is moving; write_unit_pack.py). Diagonal legs go together in a trot.
    walked = []
    for g, spec in GROUPS.items():
        wk = spec.get('walk')
        if not wk: continue
        e = nodes[g]; e.rotation_mode = 'QUATERNION'; base = e.rotation_quaternion.copy()
        for f in range(1, ug.WALK_FRAMES + 1):
            pitch, roll = ug.walk_pose(f, pivots[g], wk.get('deg', 20), wk.get('lift', 12), wk.get('gait', 'trot'))
            e.rotation_quaternion = base @ Quaternion((1, 0, 0), roll) @ Quaternion((0, 1, 0), pitch); e.keyframe_insert('rotation_quaternion', frame=f)
        walked.append(e)
    # "walkTurn": D on a spinning group keeps it turning in the walk clip too (the engine plays one clip per state): D degrees per walk cycle,
    # so a ring of n alike lenses with D = 360 / n loops without a visible jump
    for g, spec in GROUPS.items():
        if not (spec.get('spin') and spec.get('walkTurn')): continue
        e = nodes[g]; i = 'xyz'.index(spec['spin'])
        for f, a in ug.walk_turn_keys(spec['walkTurn']):
            r = [0, 0, 0]; r[i] = a; e.rotation_euler = r; e.keyframe_insert('rotation_euler', frame=f)
        walked.append(e)
    if walked:
        for e in walked:
            for fc in e.animation_data.action.fcurves if hasattr(e.animation_data.action, 'fcurves') else []:
                for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
        to_track(walked, f'{key}.walk'); clips.append(f'{key}.walk')
    if clips:
        select_only(*[o for o in scene.objects if o.type == 'EMPTY'])
        gltf_export(os.path.join(OUT, f'anims/{key}.glb'), export_animations=True, export_animation_mode='NLA_TRACKS')
stats['clips'] = clips; stats['seconds'] = round(time.time() - T_START, 1)
json.dump({'stats': stats, 'pivots': {g: list(p) for g, p in pivots.items()}, 'muzzle': list(muzzle) if muzzle else None,
           'muzzles': {n: list(p) for _, n, p, _ in muzzles}, 'exhausts': {n: list(p) for n, p, _ in exhausts},
           'wheels': {g: {'axle': list(w[:3]), 'radius': w[3]} for g, w in WHEELS.items()},
           'treads': {g: {'loop_m': t['length'], 'tiles': t['tiles'], 'metres_per_u': t['tile'], 'side': t['side']} for g, t in TREADS.items()},
           'gear': GEAR, 'groups': GROUPS, 'yaw': YAW, 'kind': KIND}, open(os.path.join(OUT, f'{key}-build.json'), 'w'), indent=1)
log('done', json.dumps(stats))
