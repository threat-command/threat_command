#!/usr/bin/env python3
"""Batch builder for authored units: runs the Skin 2050 recipe (docs/skins/2050/sabre-pilot.md, unit-pilots.md) per unit,
stops at each review point, resumes where it left off, and keeps a credit ledger.

    build_units.py status  <batch.json>
    build_units.py run     <batch.json> [--only id,id] [--max-credits N] [--jobs 3]
    build_units.py approve <batch.json> <unit id> <stage> [--views front,right] [--groups JSON] [--yaw DEG] [--level]
    build_units.py redo    <batch.json> <unit id> <stage>      # forget a stage (and every later one) so `run` repeats it
    build_units.py pack    <batch.json>                        # write the unit pack from every built unit
    build_units.py emissive <batch.json> [--only id,id]  # (re)apply the emissive pass of units with an "emissive" field to their built models
    build_units.py surface <batch.json> [--only id,id]  # apply a unit's "surface" (rougher, less metallic, glb_surface.py) and "weapon_tune" (a lighter rifle, a bigger red sight, glb_weapon.py) to its built models once; a rebuild clears it
    build_units.py wrecks  <batch.json> [--only id,id] [--jobs 1]  # remake the aircraft and structure wrecks (bl_wreck.py) without a rebuild, and a walker's when --only names it; `pack` ships them
    build_units.py turret  <batch.json> [--only id,id]  # re-rig the turret of units listed in turret-fixes.json (glb_turret.py) on their built models; a build does it too
    build_units.py shape   <batch.json> [--only id,id]  # move pieces of units listed in shape-fixes.json (glb_reshape.py: a longer barrel, a linkage posed another way) on their built models; a build does it too
    build_units.py walk    <batch.json> [--only id,id]  # redraw the walk clip of units with a "walk" field (glb_walk.py) or listed in whole-leg-walks.json (glb_stride.py) from their built models; a build does it too

batch.json:
    {"work": "<dir outside git>", "pack": "<pack dir>", "pack_id": "u2050.argent-b1",
     "faction": {"id": "u2050.FactionArgent", "label": "Argent", "faction": "argent"},
     "units": [{"id": "u2050.Lancer", "slug": "lancer", "kind": "infantry"}, ...]}
Unit fields: id, slug (concept art name), kind (tank | vehicle | aircraft | infantry | structure), optional label, size
(metres; default per kind), concept (URL; default: the faction's concept-urls.txt, else the repo art uploaded), weapon
(infantry: a short description for the weapon image; default "the weapon the soldier carries"), work (infantry: true adds a builder's `work` clip).
Running gear (docs/plans/skin2050-model-gaps.md, decision W): "gear": "tracks" | "wheels" | "hover" | "legs" | "none", set in the batch or at the
parts review (approve --gear). tracks needs groups TREADSL and TREADSR (a vehicle on more pods: TREADSL2, TREADSR2, ...); wheels needs groups TIRE_<ROLE> (or one with "tires": "left"|"right");
the others must have neither. A ground unit (tank, vehicle) with no gear builds with a warning. Optional "exhaust": [[x, y, z], ...] adds exhaust
points in unit space; [] suppresses every exhaust; "exhaust_only": true keeps only the given points. Optional "partsWhen": {"CRATE": ["loaded"]}: a group named at the parts review (it needs no motion)
is drawn only while the unit has those model conditions (write_unit_pack.py; the hidden node is the group's mesh, CRATE_MESH).
Optional "extraParts": {"CHUTE": "chute/drop-pad-chute.glb"} (path relative to the batch file): a part authored in Blender (bl_chute.py), not in the Tripo segmentation,
merged into each built model but the wreck as node CHUTE_MESH under the hull (glb_add_part.py); pair it with partsWhen to show it only under a condition.
A rigged soldier's part follows a bone: {"PACK": {"glb": "nomad-pack/twin/nomad-pack.glb", "bone": "Spine02"}} skins PACK_MESH wholly to that joint
(Nomad's rocket pack, bl_jetpack.py). {"ROTOR02": {"glb": "gnat-pusher/gnat-pusher.glb", "spin": "x", "turns": 4}} is a part that turns: a node ROTOR02 on its
axle with ROTOR02_MESH under it, and four turns a second in the idle clip (the Gnat's pusher propeller, bl_pusher.py). A part's team-paint masks (a textures/ folder beside its glb) are copied into the build's textures/.
Optional "team_remask": {...} rewrites the team-paint masks after the build (glb_teammask.py: pale paint in, hazard stripes and the light round a glow out). `emissive` reruns it too.
Optional "surface": {"rough": [scale, offset], "metal": scale, "paint": {"tint": [r, g, b], "sat": [lo, hi]}} (glb_surface.py): the finish, and a tint for the plain paint.
Values that work for a generated Kiln unit: docs/skins/2050/kiln.md, "Crucible: 3D model".
Optional "walk": {"legs": [{"chain": ["LEG_1_THIGH", "LEG_1_KNEE", "LEG_1_SHIN", "LEG_1"], "phase": 0}, ...], "seconds", "stride", "lift", ...} (glb_walk.py): the walk of
a walker whose legs were cut at the joints (seg_box_split.py --plan, leg-cuts.json), each foot planted through its stance. The other walkers have whole legs: whole-leg-walks.json (glb_stride.py), over the plain swing of a group's "walk".
Optional "recoil": {"bone": "BARREL", "initialSpeed", "maxDistance", "damping", "settleSpeed"}: the node slides back at each shot (write_unit_pack.py).
Optional "pack_with" beside "pack": ["<pack spec>", ...] (paths from the batch file): specs whose units go into the same pack, such as the hand-built units of
handbuilt/pack-*.json. `pack` writes the pack's lists anew, so without it a unit that came from another spec drops out of the pack.

Stages, in order (each one's result is kept in <work>/<slug>/state.json; paid Tripo tasks are never repeated):
    concept   infantry only: an A-pose, empty-handed body and the weapon on its own (Nano Banana)      -> REVIEW
    views     Tripo image-to-multiview (10 credits)                                                    -> REVIEW (pick views)
    model     Tripo multiview-to-model, H3.1 (or the unit's "tripo_model"), detailed geometry, extreme texture (70; H3.5 75)
    parts     tank/vehicle/aircraft: Tripo segmentation (40), parts sheet                              -> REVIEW (groups)
              infantry: rig check, rig v3.0 (25), five clips (50), weapon model (about 40)
    orient    four-side render                                                                         -> REVIEW (yaw, level)
    build     bl_unit.py (both LODs, damaged, wreck, clips, team-paint masks), then the colour re-grade, then a markers sheet
A review stops that unit until `approve`; other units carry on. Reviews write <work>/<slug>/review-<stage>.png.
"""
import argparse, concurrent.futures, datetime, json, os, re, shutil, subprocess, sys, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
BLENDER = os.environ.get('BLENDER', '/Applications/Blender.app/Contents/MacOS/Blender')
# INFISICAL_PROJECT_ID names the project holding the API keys; unset, the CLI uses the folder's own link (infisical init).
INFISICAL = ['infisical', 'secrets', 'get', '{}', '--env=dev', '--plain', '--silent'] + (['--projectId=' + os.environ['INFISICAL_PROJECT_ID']] if os.environ.get('INFISICAL_PROJECT_ID') else [])
# glb_saturate.py: saturation %, brightness %, contrast. Grade v3 (solar.io, 2026-10-19, unit-pilots.md): brightness is set
# per unit by measure_lift, within LIFT; a batch unit's "lift" overrides it. LIFT_GAIN: units come out that much brighter
# than their concept, since a unit on a map at game zoom reads darker than the studio render (solar.io, 2026-10-20: "a little dark").
GRADE = ['130', '100', '4']
LIFT_GAIN = 115
LIFT = (LIFT_GAIN, 175)
GEARS = ('tracks', 'wheels', 'hover', 'legs', 'none')
STAGES = ['concept', 'views', 'model', 'parts', 'orient', 'build']
REVIEWED = {'concept', 'views', 'parts', 'orient'}
# size: metres (height for infantry, longest footprint side otherwise); keep_uv: LODs that keep Tripo's maps; grade: the colour re-grade.
# Tanks, vehicles, aircraft and structures keep Tripo's own maps on both LODs, ungraded (solar.io, 2026-10-24, after the Rigger test: "the left side
# is perfect", Tripo's raw model); bl_unit bakes their normals and AO from the full mesh and compensates roughness.
# Infantry keep the grade: Tripo's soldiers come out darker than their concept, and a small figure at game zoom needs it (Warden, Levy, Partisan, 2026-10-31).
KINDS = {
    'tank': {'size': 9.0, 'level': False, 'keep_uv': 'lod0,lod1', 'grade': False},
    'vehicle': {'size': 6.0, 'level': False, 'keep_uv': 'lod0,lod1', 'grade': False},
    'aircraft': {'size': 14.0, 'level': True, 'keep_uv': 'lod0,lod1', 'grade': False},
    'infantry': {'size': 1.8, 'level': False, 'keep_uv': 'lod0,lod1', 'grade': True},
    'structure': {'size': 28.0, 'level': False, 'keep_uv': 'lod0,lod1', 'grade': False},
}
GENERATOR = 'skin-art (Tripo H{} multiview + Blender)'
TRIPO_MODEL = 'v3.1-20260211'   # a batch unit's "tripo_model" overrides it (the 2026-12-21 units: H3.5, v3.5-20261108, solar.io's pick from the comparison)
CLIPS = ['preset:idle', 'preset:walk', 'preset:run', 'preset:shoot', 'preset:fall']
LOCK = threading.Lock()
TRIPO_SLOTS = threading.BoundedSemaphore(3)       # Tripo's H-series concurrency
MULTIVIEW_SLOT = threading.BoundedSemaphore(1)    # image-to-multiview allows one at a time
BLENDER_SLOTS = threading.BoundedSemaphore(2)


class Review(Exception):
    """The unit waits for a person (or agent) to look at something and approve it."""


class OutOfBudget(Exception):
    pass


# ── batch, state and ledger ─────────────────────────────────────────────────────────────────────────────────────────

def load_batch(path):
    b = json.load(open(path))
    b['work'] = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(path)), b['work']))
    b['pack'] = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(path)), b['pack']))
    b['pack_with'] = [os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(path)), f)) for f in b.get('pack_with', [])]
    for u in b['units']:
        k = KINDS[u['kind']]
        u.setdefault('size', k['size'])
        u.setdefault('label', u['slug'].replace('-', ' ').title())
        u['extraParts'] = {g: extra_part(path, f) for g, f in u.get('extraParts', {}).items()}
        if u.get('gear') is not None and u['gear'] not in GEARS: raise SystemExit(f'{u["id"]}: gear must be one of {", ".join(GEARS)}')
    return b


def extra_part(batch_path, spec):
    """An extraParts entry, a glb path or {"glb", "bone", "spin", "turns"}, as {"glb": absolute path, "bone": joint name or None}, with "spin" and
    "turns" when it has them."""
    spec = {'glb': spec} if isinstance(spec, str) else dict(spec)
    unknown = set(spec) - {'glb', 'bone', 'spin', 'turns'}
    if unknown or 'glb' not in spec: raise SystemExit(f'extraParts entry {spec}: needs "glb", may have "bone", "spin" and "turns"')
    if 'bone' in spec and 'spin' in spec: raise SystemExit(f'extraParts entry {spec}: a part is skinned to a "bone" or it spins, not both')
    return {**{k: spec[k] for k in ('spin', 'turns') if k in spec},
            'glb': os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(batch_path)), spec['glb'])), 'bone': spec.get('bone')}


def spin_args(u, out, model, part):
    """glb_add_part.py's arguments for a part with "spin": its axle node in every model, and once (with the game's LOD0) its turning in <slug>.idle."""
    if not part.get('spin'): return []
    clips = ['--turns', str(part.get('turns', 2)), '--anims', os.path.join(out, 'anims', f'{u["slug"]}.glb'), f'{u["slug"]}.idle']
    return ['--spin', part['spin'], *(clips if model == f'{u["slug"]}.glb' else [])]


def merge_extra_parts(u, out):
    """Authored parts the generator's segmentation lacks, merged into every model but the wreck, and their team-paint masks."""
    for g, part in u['extraParts'].items():
        for f in sorted(os.listdir(os.path.join(out, 'models'))):
            if f.endswith('.glb') and not f.endswith('_wreck.glb'):
                subprocess.run([sys.executable, '-I', os.path.join(HERE, 'glb_add_part.py'), os.path.join(out, 'models', f), part['glb'], g,
                                *(['--bone', part['bone']] if part['bone'] else []), *spin_args(u, out, f, part)], check=True, capture_output=True)
        tex = os.path.join(os.path.dirname(part['glb']), 'textures')
        if os.path.isdir(tex):
            os.makedirs(os.path.join(out, 'textures'), exist_ok=True)
            for f in sorted(os.listdir(tex)): shutil.copyfile(os.path.join(tex, f), os.path.join(out, 'textures', f))


def unit_dir(b, u):
    d = os.path.join(b['work'], u['slug']); os.makedirs(d, exist_ok=True); return d


def load_state(b, u):
    p = os.path.join(unit_dir(b, u), 'state.json')
    return json.load(open(p)) if os.path.exists(p) else {'done': {}, 'review': None, 'tasks': {}}


def save_state(b, u, s):
    p = os.path.join(unit_dir(b, u), 'state.json')
    with LOCK:
        json.dump(s, open(p + '.tmp', 'w'), indent=1); os.replace(p + '.tmp', p)


def next_stage(u, s):
    for st in STAGES:
        if st == 'concept' and u['kind'] != 'infantry': continue
        if st not in s['done']: return st
    return None


def ledger(b, u, stage, task):
    rec = {'time': datetime.datetime.now().isoformat(timespec='seconds'), 'unit': u['id'], 'stage': stage,
           'task': task.get('task_id'), 'type': task.get('type'), 'status': task.get('status'),
           'credits': float(task.get('credits_consumed') or task.get('consumed_credit') or 0)}
    with LOCK:
        with open(os.path.join(b['work'], 'ledger.jsonl'), 'a') as f: f.write(json.dumps(rec) + '\n')


def spent(b):
    p = os.path.join(b['work'], 'ledger.jsonl')
    if not os.path.exists(p): return 0.0
    return sum(json.loads(l)['credits'] for l in open(p) if l.strip())


# ── services ────────────────────────────────────────────────────────────────────────────────────────────────────────

_keys = {}
def secret(name):
    if name not in _keys:
        _keys[name] = os.environ.get(name) or subprocess.run([a.format(name) for a in INFISICAL], capture_output=True, text=True, check=True).stdout.strip()
    return _keys[name]


class Budget:
    def __init__(self, b, cap): self.b, self.cap, self.start = b, cap, spent(b)
    def check(self, cost):
        if self.cap is not None and spent(self.b) - self.start + cost > self.cap:
            raise OutOfBudget(f'next task ({cost} credits) would pass --max-credits {self.cap}')


def tripo(b, u, s, stage, name, body, cost, budget, slot=TRIPO_SLOTS):
    """Runs one Tripo task through tripo_task.py unless this unit already has it; returns the task json."""
    d = unit_dir(b, u); tj = os.path.join(d, f'{name}-task.json')
    if name in s['tasks'] and os.path.exists(tj):
        t = json.load(open(tj))
        if t.get('status') == 'success': return t
    budget.check(cost)
    env = dict(os.environ, TRIPO_API_KEY=secret('TRIPO_API_KEY'))
    with slot:
        r = subprocess.run([sys.executable, '-I', os.path.join(HERE, 'tripo_task.py'), d, name, json.dumps(body)],
                           env=env, capture_output=True, text=True, timeout=2400)
    log(u, f'{name}: {r.stdout.strip().splitlines()[1] if len(r.stdout.strip().splitlines()) > 1 else r.stdout.strip()[:200]}')
    if not os.path.exists(tj): raise RuntimeError(f'{name}: Tripo task not created: {r.stdout[-400:]} {r.stderr[-400:]}')
    t = json.load(open(tj)); ledger(b, u, stage, t)
    s['tasks'][name] = t.get('task_id'); save_state(b, u, s)
    if t.get('status') != 'success': raise RuntimeError(f'{name}: {t.get("status")} {t.get("error_code")} {t.get("error_message")}')
    return t


def tripo_upload(path):
    r = subprocess.run(['curl', '-sS', '--max-time', '120', '-A', 'Mozilla/5.0', '-H', f'Authorization: Bearer {secret("TRIPO_API_KEY")}',
                        '-F', f'file=@{path};type=image/{"webp" if path.endswith(".webp") else "jpeg"}', 'https://openapi.tripo3d.ai/v3/files'],
                       capture_output=True, text=True, check=True)
    return json.loads(r.stdout)['data']['file_token']


def nano_banana(out, ref, prompt):
    r = subprocess.run([sys.executable, '-I', os.path.join(HERE, 'nb_one.py'), out, ref, prompt], capture_output=True, text=True, timeout=1500)
    if r.returncode != 0 or not os.path.exists(out): raise RuntimeError(f'Nano Banana failed: {r.stdout[-300:]}')
    return r.stdout.strip().splitlines()[-1]   # the image's public URL


def blender(script, args, env=None, timeout=3600):
    with BLENDER_SLOTS:
        r = subprocess.run([BLENDER, '-b', '--factory-startup', '-P', os.path.join(HERE, script), '--', *args],
                           env=dict(os.environ, **(env or {})), capture_output=True, text=True, timeout=timeout)
    lines = [l for l in r.stdout.splitlines() if l.startswith(('UNIT', 'ASSEMBLE', 'PARTS', 'WRECK'))]
    if r.returncode != 0 or 'Traceback' in r.stdout + r.stderr:
        raise RuntimeError(f'{script} failed:\n' + '\n'.join((r.stdout + r.stderr).splitlines()[-15:]))
    return lines


def montage(out, images, width=2400, height=None):
    subprocess.run(['magick', *images, '-resize', f'{width // max(1, len(images))}x{height or width // max(1, len(images))}', '+append', out], check=True)


def log(u, msg):
    with LOCK: print(f'[{u["slug"]}] {msg}', flush=True)


def concept_source(b, u):
    if u.get('concept'): return u['concept']
    f = os.path.join(REPO, 'docs', 'skins', '2050', b['faction']['faction'], 'concept-urls.txt')
    if os.path.exists(f):   # the last line wins: a redone concept is appended after the old one
        hits = [l.split()[1] for l in open(f) if len(l.split()) == 2 and l.split()[0] == u['slug']]
        if hits: return hits[-1]
    art = os.path.join(REPO, 'docs', 'skins', '2050', b['faction']['faction'], 'art', f'{u["slug"]}.webp')
    if not os.path.exists(art): raise RuntimeError(f'no concept for {u["slug"]}: give "concept" or add it to concept-urls.txt')
    return tripo_upload(art)


# ── stages ──────────────────────────────────────────────────────────────────────────────────────────────────────────

def st_concept(b, u, s, budget):
    d = unit_dir(b, u); src = concept_source(b, u)
    if not src.startswith('http'): raise RuntimeError('infantry concepts need a URL (Nano Banana takes a reference URL)')
    weapon = u.get('weapon', 'the weapon the soldier carries')   # null: nothing held (the unit's tools are part of its body)
    body = nano_banana(os.path.join(d, 'apose.webp'), src,
        'The same armoured soldier as in the reference image, identical armour, helmet, visor, colours, equipment and proportions. '
        'Standing in a neutral A-pose for 3D rigging: arms straight and held out about 30 degrees away from the body, palms facing inward, '
        'hands open and empty, legs straight and slightly apart, facing the camera from a slight three-quarter angle. NO weapon, nothing held, '
        'nothing touching the torso. Full body visible head to feet, plain dark studio background, same realistic render style.')
    gun = weapon and nano_banana(os.path.join(d, 'weapon.webp'), src,
        f'Only {weapon} from the reference image, on its own: identical design, colours and details. Shown from a clean side angle, horizontal, '
        'muzzle pointing right, sights on top, the whole weapon in frame with space around it. No hands, no person, plain dark studio background, '
        'same realistic render style.')
    s['concept'] = {'body': body, 'weapon': gun}
    montage(os.path.join(d, 'review-concept.png'), [os.path.join(REPO, 'docs', 'skins', '2050', b['faction']['faction'], 'art', f'{u["slug"]}.webp'),
                                                    os.path.join(d, 'apose.webp')] + ([os.path.join(d, 'weapon.webp')] if gun else []), 2100)
    raise Review('concept: is the A-pose body the same soldier, and is the weapon right?')


def st_views(b, u, s, budget):
    d = unit_dir(b, u)
    src = s.get('concept', {}).get('body') or concept_source(b, u)
    t = tripo(b, u, s, 'views', 'views', {'endpoint': 'generation/image-to-multiview', 'input': src}, 10, budget, MULTIVIEW_SLOT)
    shots = [os.path.join(d, f'views-{v}_view.jpeg') for v in ('front', 'left', 'back', 'right')]
    art = os.path.join(REPO, 'docs', 'skins', '2050', b['faction']['faction'], 'art', f'{u["slug"]}.webp')
    montage(os.path.join(d, 'review-views.png'), ([os.path.join(d, 'apose.webp')] if u['kind'] == 'infantry' else [art]) + shots, 2500)
    s['views_task'] = t['task_id']
    raise Review('views: do the four views match the concept? approve with --views to use only some (front is required)')


def st_model(b, u, s, budget):
    keep = s.get('approved', {}).get('views', {}).get('views') or ['front', 'left', 'back', 'right']
    if set(keep) == {'front', 'left', 'back', 'right'} and not u.get('views_edited'):   # views_edited: the view files were retouched after Tripo drew them
        inputs = [{'task_id': s['views_task']}]
    else:   # only some views: upload the kept ones (positional, "" for a skipped view)
        d = unit_dir(b, u)
        inputs = [tripo_upload(os.path.join(d, f'views-{v}_view.jpeg')) if v in keep else '' for v in ('front', 'left', 'back', 'right')]
    tripo(b, u, s, 'model', 'model', {'endpoint': 'generation/multiview-to-model', 'inputs': inputs, 'model': u.get('tripo_model', TRIPO_MODEL),
                                      'texture': True, 'pbr': True, 'texture_quality': 'extreme', 'geometry_quality': 'detailed'}, 75, budget)


def st_parts(b, u, s, budget):
    d = unit_dir(b, u); model_task = s['tasks']['model']
    if u['kind'] == 'infantry':
        chk = tripo(b, u, s, 'parts', 'rigcheck', {'endpoint': 'animations/rig-check', 'input': model_task}, 0, budget)
        if not (chk.get('output') or {}).get('riggable', True): raise RuntimeError('Tripo says the model cannot be rigged')
        rig = tripo(b, u, s, 'parts', 'rig', {'endpoint': 'animations/rig', 'input': model_task, 'model': 'v3.0-20260909',
                                               'rig_type': 'biped', 'spec': 'tripo', 'out_format': 'glb'}, 25, budget)
        tripo(b, u, s, 'parts', 'anims', {'endpoint': 'animations/retarget', 'input': rig['task_id'], 'animations': CLIPS,
                                           'animate_in_place': True, 'out_format': 'glb'}, 50, budget)
        if not s['concept'].get('weapon'): return
        tripo(b, u, s, 'parts', 'weapon', {'endpoint': 'generation/image-to-model', 'input': s['concept']['weapon'], 'model': u.get('tripo_model', TRIPO_MODEL),
                                            'texture': True, 'pbr': True, 'texture_quality': 'detailed'}, 50, budget)
        return
    if u['kind'] == 'structure' and not u.get('segment'): return   # no moving parts; a batch unit with "segment": true (the Sentinel, a turret on a pylon) gets the segmentation and a parts review
    tripo(b, u, s, 'parts', 'seg', {'endpoint': 'mesh/segment', 'input': model_task}, 40, budget)
    lines = blender('bl_partsheet.py', [task_glb(b, u, 'seg'), os.path.join(d, 'review-parts.png')])
    open(os.path.join(d, 'parts.txt'), 'w').write('\n'.join(lines) + '\n')
    raise Review('parts: which segmentation parts move? approve with --groups (see parts.txt and review-parts.png); {} for none')


def task_glb(b, u, name):
    """The model a task downloaded (tripo_task.py names it <name>-<output key>.glb; v3 calls it model, v2 pbr_model)."""
    d = unit_dir(b, u)
    for k in ('model', 'pbr_model'):
        p = os.path.join(d, f'{name}-{k}.glb')
        if os.path.exists(p): return p
    raise RuntimeError(f'no model file for task {name} in {d}')


def model_glb(b, u):
    return task_glb(b, u, 'anims' if u['kind'] == 'infantry' else 'model')


def gear_of(u, s):
    """The unit's running gear: the batch field, else what the parts review approved, else '' (not set)."""
    return u.get('gear') or s.get('approved', {}).get('parts', {}).get('gear') or ''


def check_gear(u, gear, groups):
    """Raises when the approved groups do not match the gear; returns warning lines (a ground unit with no gear set)."""
    tires = [g for g, sp in groups.items() if g.startswith('TIRE_') or 'tires' in sp]
    treads = [g for g in groups if re.fullmatch(r'TREADS[LR]\d*', g)]   # one belt per track pod: TREADSL, TREADSL2, ...
    if gear == 'tracks' and not ({g[6] for g in treads} >= {'L', 'R'}): raise RuntimeError('gear tracks needs a TREADSL and a TREADSR group (more pods: TREADSL2, ...)')
    if gear == 'wheels' and not tires: raise RuntimeError('gear wheels needs at least one TIRE_<ROLE> group (or a group with "tires": "left"|"right")')
    if gear in ('hover', 'legs', 'none') and (tires or treads): raise RuntimeError(f'gear {gear} must not have tyre or tread groups ({", ".join(tires + treads)})')
    if gear == 'tracks' and tires: raise RuntimeError('gear tracks must not have tyre groups')
    if gear == 'wheels' and treads: raise RuntimeError('gear wheels must not have tread groups')
    if not gear and u['kind'] in ('tank', 'vehicle'): return [f'UNIT warning: {u["id"]} is a ground unit with no gear set; it gets no wheel or tread nodes']
    return []


def unit_env(u, s, extra=None):
    k = KINDS[u['kind']]; a = s.get('approved', {})
    env = {'YAW': str(a.get('orient', {}).get('yaw', 0))}
    if a.get('orient', {}).get('level', k['level']): env['LEVEL'] = '1'
    if u['kind'] == 'infantry': env['RIGGED'] = '1'
    if u.get('budget'): env['BUDGET'] = ','.join(str(int(x)) for x in u['budget'])        # [LOD0, LOD1] triangles
    if u.get('texture'): env['TEXTURE'] = ','.join(str(int(x)) for x in u['texture'])     # [LOD0, LOD1] texture sizes
    if u.get('weapon_mount'): env['WEAPON_MOUNT'] = u['weapon_mount']                      # 'shoulder': launcher on the right shoulder
    if u.get('weapon_len'): env['WEAPON_LEN'] = str(u['weapon_len'])
    if u.get('work'): env['WORK_CLIP'] = '1'                                               # a rigged builder: adds the `work` clip (bl_unit.py make_work_clip)
    if gear_of(u, s): env['GEAR'] = gear_of(u, s)
    if u.get('exhaust') is not None: env['EXHAUST'] = json.dumps(u['exhaust'])
    if u.get('exhaust_only'): env['EXHAUST_ONLY'] = '1'                                   # the "exhaust" points replace the rule's instead of adding to them
    if u.get('team_mask'): env['TEAM_MASK'] = json.dumps(u['team_mask'])   # {min_region, hue_hi, value, floor, hue_lo, sat}: narrows (or, hue_lo/sat, widens) the team paint (a mine's copper coil, hazard stripes)
    return {**env, **(extra or {})}


def st_orient(b, u, s, budget):
    d = unit_dir(b, u); dd = os.path.join(d, 'orient'); os.makedirs(dd, exist_ok=True)
    blender('bl_unit.py', [model_glb(b, u), dd, u['slug'].upper(), u['kind'], str(u['size'])], unit_env(u, s, {'DUMP': '1'}))
    montage(os.path.join(d, 'review-orient.png'), [os.path.join(dd, f'dump-from{v}.png') for v in ('+X', '+Y', '-X', '-Y')], 2400)
    raise Review('orient: the front must face +X (first image is seen from +X). approve with --yaw (degrees, counter-clockwise) and --level if tilted')


def lift_for(concept, albedo):
    """Grade brightness %: lifts the textures to LIFT_GAIN % of the concept's brightness, never darker than that gain."""
    return int(round(min(max(LIFT_GAIN * concept / max(albedo, 1e-6), LIFT[0]), LIFT[1])))


def concept_luma(path):
    """Mean grey (0-255) of a view on a white background: the subject's pixels only."""
    stat = lambda *op: float(subprocess.run(['magick', path, '-resize', '512x512', '-fuzz', '4%', '-fill', 'black', '-opaque', 'white',
                                             '-colorspace', 'gray', *op, '-format', '%[fx:mean]', 'info:'],
                                            capture_output=True, text=True, check=True).stdout)
    return 255 * stat() / max(stat('-threshold', '1%'), 1e-6)


def measure_lift(b, u, out):
    """The concept's front view against a flat-lit front render of the built (ungraded) LOD0."""
    view = os.path.join(unit_dir(b, u), 'views-front_view.jpeg')
    if not os.path.exists(view): return 100
    lines = blender('bl_albedo.py', [os.path.join(out, 'models', f"{u['slug']}.glb"), os.path.join(out, 'albedo.png')])
    albedo = next(float(l.split()[2]) for l in lines if l.startswith('UNIT albedo'))
    return lift_for(concept_luma(view), albedo)


def markers_sheet(b, u, out):
    """review-markers.png: the built LOD0 from four sides with a sphere on every MUZZLE, EXHAUST, TIRE and TREADS node (best effort)."""
    d = unit_dir(b, u)
    try:
        dd = os.path.join(d, 'markers'); os.makedirs(dd, exist_ok=True)
        blender('bl_markers.py', [os.path.join(out, 'models', f"{u['slug']}.glb"), dd])
        shots = [os.path.join(dd, f'm-{v}.png') for v in ('front', 'right', 'back', 'top')]
        if not all(os.path.exists(p) for p in shots): raise RuntimeError('no marker renders')
        montage(os.path.join(d, 'review-markers.png'), shots, 2400)
    except Exception as e:   # a review aid, never a reason to fail a build
        log(u, f'markers sheet skipped: {str(e)[:200]}')


WRECK_KINDS = ('aircraft', 'structure')   # bl_wreck.py: a crashed hulk, the ruin of a building's footprint


def wreck_kind(u, s):
    """What bl_wreck.py makes of the unit: its kind, "walker" for a ground unit on gear "legs" with LEG_n groups (slumped, it would still stand on its
    legs and look alive), or None: any other vehicle keeps bl_unit's slumped wreck, and infantry have none."""
    if u['kind'] in WRECK_KINDS: return u['kind']
    legs = [g for g in s.get('approved', {}).get('parts', {}).get('groups') or {} if re.fullmatch(r'LEG_\d+', g)]
    return 'walker' if u['kind'] in ('tank', 'vehicle') and gear_of(u, s) == 'legs' and len(legs) > 1 else None


def wreck_env(u):
    """A batch unit's "wreck": {"leave_out": ["TICK1"], "rotor_sink": 0.03, "roll": 20} as bl_wreck.py takes it: parts the wreck does without (a
    transport's carried units), how deep a broken-off rotor lies (share of the unit's height) and the roll of a downed aircraft. {} without one."""
    w = u.get('wreck') or {}; extra = sorted(k for k in w if k not in ('leave_out', 'rotor_sink', 'roll'))
    if extra: raise SystemExit(f"{u['id']}: unknown wreck options {extra}")
    return {k: v for k, v in (('LEAVE_OUT', ','.join(w.get('leave_out', []))), ('ROTOR_SINK', str(w.get('rotor_sink', ''))), ('ROLL', str(w.get('roll', '')))) if v}


def make_wreck(b, u, s, env=None):
    """Replaces <slug>_wreck.glb in the unit's out/models with the procedural wreck of its game model (<slug>_lod1.glb): bl_wreck.py, no credits,
    the same result every run (seeded by the unit's key). Returns the log lines; nothing for a unit without one."""
    kind = wreck_kind(u, s)
    if not kind: return []
    m = os.path.join(unit_dir(b, u), 'out', 'models'); src = os.path.join(m, f"{u['slug']}_lod1.glb")
    if not os.path.exists(src): raise RuntimeError(f'no {src}: build the unit first')
    return blender('bl_wreck.py', [src, os.path.join(m, f"{u['slug']}_wreck.glb"), u['slug'].upper(), kind, str(u['size'])], {**wreck_env(u), **(env or {})} or None)


def emissive_pass(b, u):
    """A batch unit's "emissive": strength gives the saturated red of its colour map (optics, lights) an emissive map, on every model but the wreck
    (glb_emissive.py; the Null Directive's crimson optics must read at game zoom). "emissive_hue" (default 0, red) with "emissive_neg" and
    "emissive_reach" (degrees below and above it) picks another colour: Argent's cyan is 189, 15, 15; "emissive_pale" {sat, value, tint, core} is for a near-white light (Kiln's vents). Safe to repeat: an earlier glow is replaced."""
    m = os.path.join(unit_dir(b, u), 'out', 'models')
    for f in sorted(os.listdir(m)):
        if f.endswith('.glb') and not f.endswith('_wreck.glb'):
            p = os.path.join(m, f)   # not -I: the script needs the user's PIL and numpy
            subprocess.run([sys.executable, os.path.join(HERE, 'glb_emissive.py'), p, p + '.tmp', str(u['emissive']), str(u.get('emissive_neg', 8)), str(u.get('emissive_hue', 0)), str(u.get('emissive_reach', 8)), *([json.dumps(u['emissive_pale'])] if u.get('emissive_pale') else [])], check=True, capture_output=True)
            os.replace(p + '.tmp', p)


def remask_pass(b, u):
    """A batch unit's "team_remask": the team-paint masks rewritten from the built models' maps (glb_teammask.py), after the glow and before the surface pass. Safe to repeat."""
    out = os.path.join(unit_dir(b, u), 'out'); m = os.path.join(out, 'models')
    for f in sorted(os.listdir(m)):
        if f.endswith('.glb') and not f.endswith('_wreck.glb'): subprocess.run([sys.executable, os.path.join(HERE, 'glb_teammask.py'), os.path.join(m, f), out, json.dumps(u['team_remask'])], check=True, capture_output=True)


def surface_pass(b, u):
    """A batch unit's "surface": {"rough": [scale, offset], "metal": scale} retunes the metallic-roughness maps of every model but the wreck
    (glb_surface.py; the Null Directive Mite's dome read as chrome, solar.io wanted dark satin metal). An optional "paint": {"tint": [r, g, b], "sat": [lo, hi]} also tints the plain paint of the base-colour maps. NOT idempotent: st_build runs it once per build."""
    sf = u.get('surface'); wt = u.get('weapon_tune'); m = os.path.join(unit_dir(b, u), 'out', 'models')
    for f in sorted(os.listdir(m)):
        if f.endswith('.glb') and not f.endswith('_wreck.glb'):
            p = os.path.join(m, f)
            if sf: subprocess.run([sys.executable, os.path.join(HERE, 'glb_surface.py'), p, p + '.tmp', str(sf['rough'][0]), str(sf['rough'][1]), str(sf['metal']), *([json.dumps(sf['paint'])] if 'paint' in sf else [])], check=True, capture_output=True); os.replace(p + '.tmp', p)
            if wt:   # a rifle that reads at game zoom (glb_weapon.py)
                subprocess.run([sys.executable, os.path.join(HERE, 'glb_weapon.py'), p, p + '.tmp', str(wt['lift']), str(wt['metal']), str(wt['grow']), str(wt['glow'])], check=True, capture_output=True); os.replace(p + '.tmp', p)


def shape_pass(b, u):
    """A unit listed in shape-fixes.json (by slug) gets pieces of its built models moved (glb_reshape.py): a longer barrel, a linkage in another pose,
    on every model and its clip file. A walker, an aircraft and a structure get their wreck from the reshaped game model afterwards. Safe to repeat."""
    if HERE not in sys.path: sys.path.insert(0, HERE)
    import glb_reshape
    spec = glb_reshape.load_spec().get(u['slug'])
    if spec is None: return []
    out = os.path.join(unit_dir(b, u), 'out'); lines = []
    for f in [f'models/{u["slug"]}{k}.glb' for k in ('', '_lod1', '_damaged', '_wreck')] + ([] if u.get('walk') else [f'anims/{u["slug"]}.glb']):   # walk_pass makes a walk from the reshaped model
        p = os.path.join(out, f)
        if os.path.exists(p) and not (f.endswith('_wreck.glb') and wreck_kind(u, load_state(b, u))):
            lines.append(f'SHAPE {f} ' + '; '.join(glb_reshape.apply_file(p, p + '.tmp', spec))); os.replace(p + '.tmp', p)
    return lines


def turret_pass(b, u):
    """A unit listed in turret-fixes.json (by slug) gets its turret re-rigged on every model but the wreck, and on its clip file: TURRET on the
    ring's centre, hull pieces that sit on the turret moved onto it, roof mounts added (glb_turret.py). Safe to repeat."""
    if HERE not in sys.path: sys.path.insert(0, HERE)
    import glb_turret
    spec = glb_turret.load_spec().get(u['slug'])
    if spec is None: return []
    out = os.path.join(unit_dir(b, u), 'out'); lines = []
    for f in [f'models/{u["slug"]}.glb', f'models/{u["slug"]}_lod1.glb', f'models/{u["slug"]}_damaged.glb', f'anims/{u["slug"]}.glb']:
        p = os.path.join(out, f)
        if os.path.exists(p): lines.append(f'TURRET {f} {json.dumps(glb_turret.apply_file(p, p, spec, log=lambda m: None))}')
    return lines


with open(os.path.join(HERE, 'whole-leg-walks.json')) as _f: WHOLE_LEG_WALKS = {k: v for k, v in json.load(_f).items() if k != 'about'}


def stride_pass(b, u):
    """A unit listed in whole-leg-walks.json (by slug: a walker whose legs are one piece each) gets its walk made over by glb_stride.py, planted feet and all, in the clip file bl_unit.py
    wrote; its idle clip and the turn of its other parts stay. Safe to repeat."""
    out = os.path.join(unit_dir(b, u), 'out')
    r = subprocess.run([sys.executable, os.path.join(HERE, 'glb_stride.py'), os.path.join(out, 'models', f'{u["slug"]}.glb'), os.path.join(out, 'anims', f'{u["slug"]}.glb'), u['slug'],
                        json.dumps(WHOLE_LEG_WALKS[u['slug']])], capture_output=True, text=True)
    if r.returncode: raise RuntimeError(f'glb_stride.py: {r.stderr.strip()[-500:]}')
    return [f'WALK {r.stdout.strip()}']


def walk_pass(b, u, s):
    """A batch unit's "walk" (glb_walk.py: legs cut at the joints, and glb_handbuilt.py walk_clip's numbers) becomes the walk in its clip file, made from the
    finished model. Safe to repeat: the `walk` command redraws it after a change."""
    if u['slug'] in WHOLE_LEG_WALKS: return stride_pass(b, u)
    if not u.get('walk'): return []
    out = os.path.join(unit_dir(b, u), 'out'); clip = f'{u["slug"]}.walk'; os.makedirs(os.path.join(out, 'anims'), exist_ok=True)
    r = subprocess.run([sys.executable, os.path.join(HERE, 'glb_walk.py'), os.path.join(out, 'models', f'{u["slug"]}.glb'), os.path.join(out, 'anims', f'{u["slug"]}.glb'), u['slug'],
                        json.dumps(u['walk'])], capture_output=True, text=True)
    if r.returncode: raise RuntimeError(f'glb_walk.py: {r.stderr.strip()[-500:]}')
    s['clips'] = s.get('clips', []) + ([] if clip in s.get('clips', []) else [clip])
    return [f'WALK {r.stdout.strip()}']


def hold_pass(b, u, src):
    """A batch unit's "hold": true poses a soldier's hands on its weapon in every clip and fixes its pack to its back (glb_hold.py, the unit's entry
    in soldier-holds.json) before the build. Returns the new rigged model; next to it is <model>.weapon.json, where the weapon goes."""
    dst = os.path.join(unit_dir(b, u), 'held-model.glb')
    r = subprocess.run([sys.executable, os.path.join(HERE, 'glb_hold.py'), src, dst, u['slug']], capture_output=True, text=True)
    if r.returncode: raise RuntimeError('glb_hold.py failed:\n' + r.stderr[-1500:])
    for line in r.stdout.splitlines(): log(u, line)
    return dst


def st_build(b, u, s, budget):
    d = unit_dir(b, u); out = os.path.join(d, 'out'); os.makedirs(out, exist_ok=True)
    a = s.get('approved', {}); groups = a.get('parts', {}).get('groups') or {}
    env = unit_env(u, s)
    keep_uv = u.get('keep_uv', KINDS[u['kind']]['keep_uv'])   # a batch unit's "keep_uv" ('lod0,lod1') overrides its kind's
    if keep_uv: env['KEEP_UV'] = keep_uv
    warnings = check_gear(u, gear_of(u, s), groups)
    if groups: env.update({'SEG': task_glb(b, u, 'seg'), 'GROUPS': json.dumps(groups)})
    if u['kind'] == 'infantry' and s.get('concept', {}).get('weapon'): env['WEAPON'] = task_glb(b, u, 'weapon')
    src = model_glb(b, u)
    if u.get('hold'): src = hold_pass(b, u, src); env['WEAPON_HELD'] = src + '.weapon.json'
    lines = warnings + blender('bl_unit.py', [src, out, u['slug'].upper(), u['kind'], str(u['size'])], env)
    s['lift'] = lift = int(u['lift']) if 'lift' in u else measure_lift(b, u, out)
    lines.append(f"UNIT grade {u.get('grade_sat', GRADE[0])} {lift} {u.get('grade_contrast', GRADE[2])}")
    open(os.path.join(d, 'build.txt'), 'w').write('\n'.join(lines) + '\n')
    for f in sorted(os.listdir(os.path.join(out, 'models')) if u.get('grade', KINDS[u['kind']]['grade']) else []):   # "grade": false ships the generator's colours as they are
        p = os.path.join(out, 'models', f)
        subprocess.run([sys.executable, '-I', os.path.join(HERE, 'glb_saturate.py'), p, p + '.tmp', str(u.get('grade_sat', GRADE[0])), str(lift), str(u.get('grade_contrast', GRADE[2]))],
                       check=True, capture_output=True)
        os.replace(p + '.tmp', p)
    merge_extra_parts(u, out)
    if u.get('emissive'): emissive_pass(b, u)
    if u.get('team_remask'): remask_pass(b, u)
    s.pop('surfaced', None)
    if u.get('surface') or u.get('weapon_tune'): surface_pass(b, u); s['surfaced'] = [u.get('surface'), u.get('weapon_tune')]
    lines += shape_pass(b, u)
    lines += make_wreck(b, u, s)
    lines += turret_pass(b, u)
    build = json.load(open(os.path.join(out, f'{u["slug"]}-build.json')))
    markers_sheet(b, u, out)
    # The game plays a state's first clip, and bl_unit lists them alphabetically ('fall' first): idle goes first.
    s['clips'] = sorted(build['stats'].get('clips', []), key=lambda c: c.split('.')[-1] != 'idle')
    for line in walk_pass(b, u, s): log(u, line)
    s['turret'] = {'yaw': 'TURRET', 'pitch': 'BARREL' if 'BARREL' in groups else None} if 'TURRET' in groups else None


RUN = {'concept': st_concept, 'views': st_views, 'model': st_model, 'parts': st_parts, 'orient': st_orient, 'build': st_build}


def advance(b, u, budget):
    """Runs this unit's stages until it is done, waits for review, or fails. Returns a one-line status."""
    s = load_state(b, u)
    while True:
        st = next_stage(u, s)
        if st is None: return 'done'
        if s.get('review') == st: return f'waiting for review: {st}'
        try:
            log(u, f'{st}...')
            RUN[st](b, u, s, budget)
            s['done'][st] = datetime.datetime.now().isoformat(timespec='seconds'); s.pop('error', None); save_state(b, u, s)
        except Review as r:
            s['review'] = st; s['review_note'] = str(r); save_state(b, u, s)
            log(u, f'REVIEW {st}: {r}  ({os.path.join(unit_dir(b, u), "review-" + st + ".png")})')
            return f'waiting for review: {st}'
        except OutOfBudget as e:
            return f'stopped: {e}'
        except Exception as e:   # one unit's failure must not stop the batch
            s['error'] = f'{st}: {e}'; save_state(b, u, s); log(u, f'FAILED {st}: {e}')
            return f'failed: {st}'


# ── commands ────────────────────────────────────────────────────────────────────────────────────────────────────────

def cmd_status(b, args):
    print(f'{"unit":28} {"kind":10} {"stage":28} credits')
    rows = {}
    p = os.path.join(b['work'], 'ledger.jsonl')
    if os.path.exists(p):
        for l in open(p):
            if l.strip(): r = json.loads(l); rows[r['unit']] = rows.get(r['unit'], 0) + r['credits']
    for u in b['units']:
        s = load_state(b, u); st = next_stage(u, s)
        what = 'done' if st is None else (f'REVIEW {st}' if s.get('review') == st else (f'FAILED {s["error"]}' if s.get('error') else st))
        print(f'{u["id"]:28} {u["kind"]:10} {what[:60]:28} {rows.get(u["id"], 0):.0f}')
    print(f'total spent: {spent(b):.0f} credits')


def cmd_run(b, args):
    units = [u for u in b['units'] if not args.only or u['id'] in args.only.split(',') or u['slug'] in args.only.split(',')]
    budget = Budget(b, args.max_credits)
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as ex:
        res = dict(zip([u['id'] for u in units], ex.map(lambda u: advance(b, u, budget), units)))
    for k, v in res.items(): print(f'{k}: {v}')
    print(f'total spent: {spent(b):.0f} credits')


def cmd_approve(b, args):
    u = next(x for x in b['units'] if args.unit in (x['id'], x['slug']))
    s = load_state(b, u)
    if s.get('review') != args.stage: sys.exit(f'{u["id"]} is not waiting for review of {args.stage} (it is at {next_stage(u, s)})')
    a = {}
    if args.views: a['views'] = args.views.split(',')
    if args.groups is not None: a['groups'] = json.loads(args.groups)
    if getattr(args, 'gear', None):
        if args.gear not in GEARS: sys.exit(f'gear must be one of {", ".join(GEARS)}')
        a['gear'] = args.gear
    if args.yaw is not None: a['yaw'] = args.yaw
    if args.level: a['level'] = True
    if args.stage == 'views' and 'views' in a and 'front' not in a['views']: sys.exit('the front view is required')
    s.setdefault('approved', {})[args.stage] = a
    s['done'][args.stage] = datetime.datetime.now().isoformat(timespec='seconds'); s['review'] = None
    save_state(b, u, s); print(f'{u["id"]}: {args.stage} approved {json.dumps(a)}')


def cmd_redo(b, args):
    u = next(x for x in b['units'] if args.unit in (x['id'], x['slug']))
    s = load_state(b, u); i = STAGES.index(args.stage)
    for st in STAGES[i:]: s['done'].pop(st, None); s.get('approved', {}).pop(st, None)
    names = {'concept': [], 'views': ['views'], 'model': ['model'], 'parts': ['rigcheck', 'rig', 'anims', 'weapon', 'seg'], 'orient': [], 'build': []}
    for st in STAGES[i:]:
        for n in names[st]: s['tasks'].pop(n, None)
    s['review'] = None; s.pop('error', None); save_state(b, u, s); print(f'{u["id"]}: will redo from {args.stage}')


def blenders_running():
    return len(subprocess.run(['pgrep', '-f', 'Blender.app/Contents/MacOS/Blender'], capture_output=True, text=True).stdout.split())


def cmd_wrecks(b, args):
    """Remakes the wreck of every built aircraft and structure (or --only) from its game model, without rebuilding the unit; `pack` then ships it.
    A walker's is remade only when --only names it: the walkers shipped before 2026-12-21 have a slumped wreck, and it changes only on purpose.
    Runs only while fewer than two Blender processes are running on the machine, anyone's."""
    named = args.only.split(',') if args.only else []
    units = [u for u in b['units'] if (u['id'] in named or u['slug'] in named if named else u['kind'] in WRECK_KINDS)]
    def one(u):
        while blenders_running() >= 2: time.sleep(5)
        t = time.time()
        try: return f'{u["id"]}: ' + (f'ok {time.time() - t:.0f} s' if make_wreck(b, u, load_state(b, u)) else "keeps bl_unit's wreck")
        except Exception as e: return f'{u["id"]}: FAILED {str(e)[-300:]}'
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as ex:
        for line in ex.map(one, units): print(line, flush=True)


def cmd_emissive(b, args):
    for u in b['units']:
        if (u.get('emissive') or u.get('team_remask')) and (not args.only or u['id'] in args.only.split(',') or u['slug'] in args.only.split(',')):
            if u.get('emissive'): emissive_pass(b, u)
            if u.get('team_remask'): remask_pass(b, u)
            print(f'{u["id"]}: emissive {u.get("emissive")}{", team masks rewritten" if u.get("team_remask") else ""}')


def cmd_surface(b, args):
    for u in b['units']:
        if (u.get('surface') or u.get('weapon_tune')) and (not args.only or u['id'] in args.only.split(',') or u['slug'] in args.only.split(',')):
            s = load_state(b, u)
            want = [u.get('surface'), u.get('weapon_tune')]
            if s.get('surfaced') == want: print(f'{u["id"]}: surface already applied'); continue
            surface_pass(b, u); s['surfaced'] = want; save_state(b, u, s); print(f'{u["id"]}: surface {want}')


def cmd_shape(b, args):
    for u in b['units']:
        if not args.only or u['id'] in args.only.split(',') or u['slug'] in args.only.split(','):
            for line in shape_pass(b, u): print(f'{u["id"]}: {line}')


def cmd_walk(b, args):
    for u in b['units']:
        if (u.get('walk') or u['slug'] in WHOLE_LEG_WALKS) and (not args.only or u['id'] in args.only.split(',') or u['slug'] in args.only.split(',')):
            s = load_state(b, u)
            for line in walk_pass(b, u, s): print(f'{u["id"]}: {line}')
            save_state(b, u, s)


def cmd_turret(b, args):
    for u in b['units']:
        if not args.only or u['id'] in args.only.split(',') or u['slug'] in args.only.split(','):
            for line in turret_pass(b, u): print(f'{u["id"]}: {line}')


def cmd_pack(b, args):
    """Writes the pack: the units of the batch's "pack_with" specs first (hand-built ones, handbuilt/pack-*.json, or another batch's pack-spec.json),
    then every built unit of the batch. The writer replaces the pack's lists, so a unit named in neither drops out of the pack."""
    spec = {'faction': b['faction'], 'units': []}; made = []
    for f in b.get('pack_with', []):
        other = json.load(open(f)); made.append(other.get('generator', GENERATOR.format('3.1')))
        spec['units'] += [{**u, 'build': os.path.join(REPO, u['build'])} for u in other['units']]   # a build path is from the repo's root
    for u in b['units']:
        s = load_state(b, u)
        if next_stage(u, s) is not None: continue
        made.append(GENERATOR.format(re.match(r'v?([0-9.]+)', u.get('tripo_model', TRIPO_MODEL))[1]))
        spec['units'].append({'id': u['id'], 'label': u['label'], 'category': {'tank': 'vehicle'}.get(u['kind'], u['kind']),
                              'kinds': [{'tank': 'vehicle'}.get(u['kind'], u['kind']), 'selectable'], 'key': u['slug'],   # bl_unit names files <slug>
                              'build': os.path.join(unit_dir(b, u), 'out'), 'clips': s.get('clips', []),
                              **({'turret': s['turret']} if s.get('turret') else {}), **({'partsWhen': u['partsWhen']} if u.get('partsWhen') else {}),
                              **({'recoil': u['recoil']} if u.get('recoil') else {}), 'wreck': u['kind'] != 'infantry'})
    if made: spec['generator'] = '; '.join(dict.fromkeys(made))
    sp = os.path.join(b['work'], 'pack-spec.json'); json.dump(spec, open(sp, 'w'), indent=1)
    subprocess.run([sys.executable, '-I', os.path.join(HERE, 'write_unit_pack.py'), b['pack'], b['pack_id'], sp], check=True)
    print(f'{len(spec["units"])} built unit(s) in {b["pack"]}')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    for name in ('status', 'run', 'approve', 'redo', 'pack', 'wrecks', 'emissive', 'surface', 'turret', 'shape', 'walk'):
        p = sub.add_parser(name); p.add_argument('batch')
        if name in ('wrecks', 'emissive', 'surface', 'turret', 'shape', 'walk'):
            p.add_argument('--only'); p.add_argument('--jobs', type=int, default=1)
        if name == 'run':
            p.add_argument('--only'); p.add_argument('--max-credits', type=float); p.add_argument('--jobs', type=int, default=3)
        if name in ('approve', 'redo'):
            p.add_argument('unit'); p.add_argument('stage', choices=STAGES)
        if name == 'approve':
            p.add_argument('--views'); p.add_argument('--groups'); p.add_argument('--gear', choices=GEARS); p.add_argument('--yaw', type=float); p.add_argument('--level', action='store_true')
    args = ap.parse_args()
    b = load_batch(args.batch); os.makedirs(b['work'], exist_ok=True)
    {'status': cmd_status, 'run': cmd_run, 'approve': cmd_approve, 'redo': cmd_redo, 'pack': cmd_pack, 'wrecks': cmd_wrecks, 'emissive': cmd_emissive, 'surface': cmd_surface, 'turret': cmd_turret, 'shape': cmd_shape, 'walk': cmd_walk}[args.cmd](b, args)


if __name__ == '__main__':
    main()
