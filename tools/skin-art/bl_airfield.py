# Blender (headless): the painted pads, runway marks, pad lights and named points of a cut-down airfield (Argent Flight Deck, Kiln Airstrip),
# authored on top of its Tripo model, exported as a glb that glb_add_part.py merges into the built models as the part DECK (node DECK_MESH):
#   blender -b --factory-startup -P bl_airfield.py -- <airfields.json> <object id> <out.glb>
# The pad geometry must be exact (the rules park aircraft on these points), so it is authored here and not left to the generator; the deck itself,
# its walls, rails and mast stay the Tripo model's. airfields.json gives, per airfield, in the MODEL frame and model units (x along the length,
# z across it, the glTF ground axes, as tools/content/airfield-decks.json uses them): `deck` (the deck's top above the model origin), `pads`
# ([x, z] centres, PAD01..PAD04 in slot order), `padRadius` (the clear circle), `runways` ([[x0, z0], [x1, z1]] start and end, or []), `paint`
# (the faction's mark colours). Blender builds in its own Z-up space (x forward, y left): y = -z.
# Writes: one mesh DECK_PAINT (pad rings and runway marks, alpha-masked decals a hair above the deck, so the generator's deck detail shows
# between the paint), one mesh DECK_LIGHTS (low emissive studs round each pad, clear of every parked aircraft), and empties PAD01..PAD04 at
# (x, deck, z) and RUNWAY0n_START / RUNWAY0n_END on the deck.
import bpy, bmesh, sys, os, math, json, struct
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
SPEC, OID, OUT = argv[0], argv[1], argv[2]
A = json.load(open(SPEC))['objects'][OID]
DECK = float(A['deck']); R = float(A['padRadius']); P = A['paint']
LIFT_RUNWAY, LIFT_PAD = 0.03, 0.06          # decals above the deck top (model units): runway marks under the pad rings
def bl(x, z): return (x, -z)                 # model frame (x, z) -> Blender (x, y)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ── the paint texture: one 2048 atlas, left half the pad ring, right half the runway marks (alpha = paint) ─────────────────────────
S = 1024
yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
u = (xx + 0.5) / S * 2 - 1; v = (yy + 0.5) / S * 2 - 1; r = np.hypot(u, v); th = np.arctan2(v, u)
def band(a, b, soft=0.004): return np.clip((r - a) / soft, 0, 1) * np.clip((b - r) / soft, 0, 1)
def col(c): return np.array(c[:3], np.float32)
pad = np.zeros((S, S, 4), np.float32)
def paint(mask, c):
    m = np.clip(mask, 0, 1)[..., None]; pad[..., :3] = pad[..., :3] * (1 - m) + col(c) * m; pad[..., 3:] = np.maximum(pad[..., 3:], m)
PLATE = A.get('plate')
if PLATE: paint(band(-1, 0.99), PLATE['fill'])                                               # a solid pad: the plate's own surface under the marks
if P['style'] == 'argent':
    paint(band(0.925, 0.985), P['ring'])                                                    # outer white band
    dash = (np.cos(th * 24) > -0.2).astype(np.float32)
    paint(band(0.86, 0.885) * dash, P['accent'])                                            # cyan dashed inner ring
    paint(band(0.30, 0.325), P['trim'])                                                     # orange centre ring
    for k in range(4):                                                                       # four ticks pointing in
        a = k * math.pi / 2; cu, sv = math.cos(a), math.sin(a)
        along = u * cu + v * sv; across = np.abs(-u * sv + v * cu)
        paint(((along > 0.70) & (along < 0.84) & (across < 0.025)).astype(np.float32), P['ring'])
    h = ((np.abs(u) > 0.10) & (np.abs(u) < 0.15) & (np.abs(v) < 0.20)) | ((np.abs(u) < 0.15) & (np.abs(v) < 0.022))
    paint(h.astype(np.float32), P['ring'])                                                  # the H, nose (+x) to the right
else:
    stripes = ((np.floor((th / (2 * math.pi)) * 40) % 2) == 0).astype(np.float32)
    paint(band(0.90, 0.985), P['ring'])                                                     # yellow band
    paint(band(0.90, 0.985) * stripes, P['dark'])                                           # with black hazard blocks
    paint(band(0.82, 0.85), P['trim'])                                                      # orange inner ring
    x_ = ((np.abs(np.abs(u) - np.abs(v)) < 0.03) & (r < 0.26)).astype(np.float32)
    paint(x_, P['ring'])                                                                    # yellow cross at the centre
run = np.zeros((S, S, 4), np.float32)                                                         # two plain swatches: runway marks are geometry strips
run[S // 2:, :, :3] = col(P.get('line', P['ring'])); run[:S // 2, :, :3] = col((PLATE or {}).get('fill', P['ring'])); run[..., 3] = 1.0
atlas = np.concatenate([pad, run], 1)                                                        # (S, 2S, 4); row 0 is the bottom in Blender
img = bpy.data.images.new(f'{OID.split(".")[-1].lower()}_deckpaint', 2 * S, S, alpha=True)
img.pixels.foreach_set(atlas.ravel()); img.file_format = 'PNG'; img.pack()

def material(name, base=None, emit=None, image=None, rough=0.75):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = 0.0
    if image is not None:
        t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = image
        m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color']); m.node_tree.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    if base is not None: b.inputs['Base Color'].default_value = (*base[:3], 1)
    if emit is not None:
        b.inputs['Emission Color'].default_value = (*emit[:3], 1); b.inputs['Emission Strength'].default_value = 1.0
    return m
m_paint = material(f'{OID.split(".")[-1].lower()}_deckpaint', image=img, rough=0.6)
m_light = material(f'{OID.split(".")[-1].lower()}_padlight', base=P['light'], emit=P['light'], rough=0.3)

# ── paint mesh ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
def quad(corners, uvs):
    f = bm.faces.new([bm.verts.new(c) for c in corners])
    for l, t in zip(f.loops, uvs): l[uvl].uv = t
SEG = 48
Rd = float(A.get('markRadius', R * 0.985))                  # the painted mark (and plate): the clear circle itself unless the deck is too crowded
for (px, pz) in A['pads']:                                   # a disc of SEG fan quads, the ring texture across it (u along +x)
    # a plate's top IS the deck (aircraft rest on it); a decal floats a hair above the generator's deck
    cx, cy = bl(px, pz); z = DECK if PLATE else DECK + LIFT_PAD
    c = bm.verts.new((cx, cy, z)); ring = []
    for k in range(SEG):
        a = 2 * math.pi * k / SEG; ring.append(bm.verts.new((cx + Rd * math.cos(a), cy + Rd * math.sin(a), z)))
    for k in range(SEG):
        a0, a1 = 2 * math.pi * k / SEG, 2 * math.pi * (k + 1) / SEG
        f = bm.faces.new((c, ring[k], ring[(k + 1) % SEG]))
        for l, (du, dv) in zip(f.loops, ((0, 0), (math.cos(a0), math.sin(a0)), (math.cos(a1), math.sin(a1)))):
            # blender y is left, the texture's v runs up; the pad picture's +u is the model's +x
            l[uvl].uv = (0.25 + 0.25 * du, 0.5 + 0.5 * dv)
    if PLATE:                                                 # the plate's skirt, down into the deck, coloured like the outer band
        low = [bm.verts.new((v.co.x, v.co.y, float(PLATE['bottom']))) for v in ring]
        for k in range(SEG):
            k1 = (k + 1) % SEG; f = bm.faces.new((ring[k1], ring[k], low[k], low[k1]))
            for l in f.loops: l[uvl].uv = (0.25 + 0.25 * 0.955, 0.5)
W = lambda w: w / 2
SW, SW2, SW3, SW4 = (0.52, 0.52), (0.98, 0.52), (0.98, 0.98), (0.52, 0.98)   # inside the runway-line swatch
AP = (0.75, 0.25)                                                              # inside the apron (plate fill) swatch
for (x0, x1, z0, z1) in A.get('aprons', []):                  # an asphalt apron under a row of plates: a low slab with a skirt into the deck
    t, lo_ = float(A['apronTop']), float(PLATE['bottom'])
    c4 = [(x0, -z0), (x1, -z0), (x1, -z1), (x0, -z1)]
    if (c4[1][0] - c4[0][0]) * (c4[2][1] - c4[1][1]) < 0: c4.reverse()   # counter-clockwise from above: the top faces up
    quad([(x, y, t) for x, y in c4], [AP] * 4)
    for k in range(4):
        (xa, ya), (xb, yb) = c4[k], c4[(k + 1) % 4]
        quad([(xb, yb, t), (xa, ya, t), (xa, ya, lo_), (xb, yb, lo_)], [AP] * 4)
def strip(x0, x1, zc, width):                                 # a flat painted rectangle along x, centred at model z = zc
    y = -zc; h = DECK + LIFT_RUNWAY
    quad([(x0, y - W(width), h), (x1, y - W(width), h), (x1, y + W(width), h), (x0, y + W(width), h)], [SW, SW2, SW3, SW4])
for (s, e) in (A['runways'] if A.get('paintRunways', True) else []):   # a pad field (Argent) keeps its take-off lanes unpainted
    (x0, z0), (x1, z1) = s, e
    lo, hi = min(x0, x1), max(x0, x1); zc = z0
    half = A.get('stripHalfWidth', 0)
    if half:                                                  # edge lines
        for dz in (-half, half): strip(lo, hi, zc + dz, 0.5)
    L = hi - lo; n = int(L // 8)                              # dashed centre line, broken under the pad rings (the ring disc paints over it anyway)
    for k in range(n):
        a = lo + k * 8 + 1.5; b = a + 4.5
        if b <= hi - 1: strip(a, b, zc, 0.6)
    if half:                                                  # threshold bars at both ends
        for xe, d in ((lo, 1), (hi, -1)):
            for j in range(-3, 4):
                if j == 0: continue
                zz = zc + j * half / 4
                y = -zz; h = DECK + LIFT_RUNWAY
                xa, xb = sorted((xe + d * 0.8, xe + d * 5.0))
                quad([(xa, y - 0.9, h), (xb, y - 0.9, h), (xb, y + 0.9, h), (xa, y + 0.9, h)], [SW, SW2, SW3, SW4])
me = bpy.data.meshes.new('DECK_PAINT'); bm.normal_update(); bm.to_mesh(me); bm.free(); me.materials.append(m_paint)
paint_ob = bpy.data.objects.new('DECK_PAINT', me); scene.collection.objects.link(paint_ob)

# ── light studs: low enough to sit under any parked aircraft's belly and outside its half-length ────────────────────────────────────
bm = bmesh.new()
NL = A.get('lightsPerPad', 12); SR, SH = 0.55, 0.22
for (px, pz) in A['pads']:
    cx, cy = bl(px, pz)
    for k in range(NL):
        a = 2 * math.pi * (k + 0.5) / NL; lx, ly = cx + Rd * 0.97 * math.cos(a), cy + Rd * 0.97 * math.sin(a)
        ring = [bm.verts.new((lx + SR * math.cos(2 * math.pi * j / 6), ly + SR * math.sin(2 * math.pi * j / 6), DECK)) for j in range(6)]
        top = [bm.verts.new((v.co.x, v.co.y, DECK + SH)) for v in ring]
        bm.faces.new(top)
        for j in range(6): bm.faces.new((ring[j], ring[(j + 1) % 6], top[(j + 1) % 6], top[j]))
me = bpy.data.meshes.new('DECK_LIGHTS'); bm.normal_update(); bm.to_mesh(me); bm.free(); me.materials.append(m_light)
light_ob = bpy.data.objects.new('DECK_LIGHTS', me); scene.collection.objects.link(light_ob)

# ── named points ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def empty(name, x, z):
    e = bpy.data.objects.new(name, None); scene.collection.objects.link(e); e.location = (*bl(x, z), DECK); return e
for i, (px, pz) in enumerate(A['pads']): empty(f'PAD{i + 1:02d}', px, pz)
for i, (s, e) in enumerate(A['runways']):
    empty(f'RUNWAY{i + 1:02d}_START', *s); empty(f'RUNWAY{i + 1:02d}_END', *e)

bpy.ops.object.select_all(action='SELECT')
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_image_format='AUTO')

# the paint is a cut-out decal: alpha MASK, whatever the exporter guessed from the node tree
with open(OUT, 'rb') as f: d = bytearray(f.read())
jl = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20 + jl]); rest = bytes(d[20 + jl:])
for m in j['materials']:
    if m['name'].endswith('_deckpaint'): m['alphaMode'] = 'MASK'; m['alphaCutoff'] = 0.5; m['doubleSided'] = False
js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
with open(OUT, 'wb') as f:
    f.write(b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + len(rest)) + struct.pack('<I', len(js)) + b'JSON' + js + rest)
tris = sum(len(p.vertices) - 2 for o in (paint_ob, light_ob) for p in o.data.polygons)
print('AIRFIELD', OID, 'deck', DECK, 'pads', A['pads'], 'runways', A['runways'], 'tris', tris, 'kb', os.path.getsize(OUT) // 1024, flush=True)
