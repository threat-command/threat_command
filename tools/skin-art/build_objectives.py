#!/usr/bin/env python3
"""The four capturable structures (docs/plans/2050-objectives-build.md section 9) as the unit pack `u2050-objectives`.

The models come through the faction structures' recipe (docs/skins/2050/unit-pilots.md): a concept render (docs/skins/2050/neutral/art/),
Tripo multiview and model, segmentation where something moves, then bl_unit.py, all run by build_units.py on tools/skin-art/objectives-batch.json:

    python3 tools/skin-art/build_units.py run tools/skin-art/objectives-batch.json --max-credits 600    # stops at each review; approve, run again
    python3 tools/skin-art/build_objectives.py [--out .scratch/objv2/candidates] [--only misfirecannon,...]

This script then adds what the generator cannot make (bl_objective_parts.py, merged by glb_add_part.py): the warning lamps of each state, the
drone tower's three drones (copies of the built drone, always in the air), the factory's roll-up door and exit point, the solar beacon; makes
the clips on the model's own nodes; and writes the pack, which `npm run ship -- build --src <out> --base packs/2050-dist ...` takes like a
faction pack. Nothing here calls Tripo.

States follow the sim's `captured` condition (the `techBuilding` component sets it while a player holds it). Unheld belongs to player 0, whose
house colour is grey, so the orange team paint reads grey; red warning lamps. Held: the holder's colour and white lamps; the solar array tracks.
The cannon looks ready to fire in both (solar.io, 2026-12-12: it fires on anyone in range while unheld).
"""
import argparse, json, os, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
BLENDER = os.environ.get('BLENDER', '/Applications/Blender.app/Contents/MacOS/Blender')
PACK = 'u2050-objectives'
BATCH = os.path.join(HERE, 'objectives-batch.json')
WORLD_PER_METRE = 4.5   # the models are in metres at the 2050 units' 4.5 world units a metre; the art-index rows take this art-scale

# key, rules id, label, batch slug; clips per state (unheld, held); parts shown only unheld / only held
UNITS = [
    ('misfirecannon', 'u2050.obj.MisfireCannon', 'Misfiring Cannon', 'misfire-cannon', (None, None)),
    ('dronetower', 'u2050.obj.DroneTower', 'Drone Tower', 'drone-tower', ('dronetower.idle', 'dronetower.idle')),
    ('warfactory', 'u2050.obj.WarFactory', 'War Factory', 'war-factory', (None, None)),
    ('solartower', 'u2050.obj.SolarTower', 'Solar Tower', 'solar-tower', ('solartower.rest', 'solartower.track')),
]
UNHELD_ONLY = ('LAMPS_UNHELD_MESH', 'BEACON_UNHELD_MESH')
HELD_ONLY = ('LAMPS_HELD_MESH', 'BEACON_HELD_MESH')
# a clip a sim condition plays once over either ownership state (key: condition, clip). The factory's door rolls up, holds and comes down
# again inside the 145 ticks the sim holds door1Opening for each unit it releases.
ONCE = {'warfactory': ('door1Opening', 'warfactory.door')}


def blender(*args):
    r = subprocess.run([BLENDER, '-b', '--factory-startup', '-noaudio', '-P', os.path.join(HERE, 'bl_objective_parts.py'), '--', *args],
                       capture_output=True, text=True, timeout=1800)
    out = r.stdout + r.stderr
    if r.returncode != 0 or 'Traceback' in out: sys.exit(f'bl_objective_parts.py {args[:2]} failed:\n' + out[-3000:])
    return [l for l in out.splitlines() if l.startswith('[objparts]')]


def glb_nodes(path):
    import struct
    d = open(path, 'rb').read(); jl = struct.unpack('<I', d[12:16])[0]
    return [n.get('name', '') for n in json.loads(d[20:20 + jl]).get('nodes', [])]


def state(model, conditions, hidden, clip, anim, turrets, mode=None):
    return {'conditions': [conditions], 'model': model,
            'animations': [] if clip is None else [{'asset': anim, 'clip': clip, 'idle': False, 'distanceCovered': 0}],
            'animationMode': mode or ('loop' if clip else 'once'), 'animationFlags': [], 'speedRange': [1, 1], 'hiddenNodes': sorted(hidden),
            'transitionKey': None, 'finishKey': None, 'turrets': turrets}


def visual_states(uid, key, slug, nodes, clips):
    tur = [{'slot': 'main', 'yawNode': 'TURRET', 'pitchNode': 'BARREL' if 'BARREL' in nodes else None, 'artYawDeg': 0, 'artPitchDeg': 0}] if 'TURRET' in nodes else []
    anim = f'anims/{slug}.glb'
    unheld = state(f'models/{slug}.glb', [], [n for n in HELD_ONLY if n in nodes], clips[0], anim, tur)
    held = state(f'models/{slug}.glb', ['captured'], [n for n in UNHELD_ONLY if n in nodes], clips[1], anim, tur)
    states = [unheld, held]
    if key in ONCE:
        cond, clip = ONCE[key]
        states += [state(b['model'], b['conditions'][0] + [cond], b['hiddenNodes'], clip, anim, tur, 'once') for b in (unheld, held)]
    return {'schema': 'gen.visual-states/0', 'id': uid,
            'parts': [{'key': 'body', 'renderer': 'model', 'attachTo': None, 'teamColor': True, 'ignoreConditions': [],
                       'defaultState': 0, 'states': states, 'transitions': []}], 'warnings': []}


def assemble(batch, key, slug, out):
    """Copies the built models into the pack, adds the authored parts to both LODs and writes the clips. Returns the LOD0 node names."""
    work = os.path.abspath(os.path.join(os.path.dirname(BATCH), batch['work']))
    built = os.path.join(work, slug, 'out')
    unit = next(u for u in batch['units'] if u['slug'] == slug)
    spec = dict(unit.get('objective', {}))
    if spec.get('drone'): spec['drone'] = os.path.join(work, spec['drone'], 'out', 'models', f"{spec['drone']}.glb")
    for sub in ('models', 'textures', 'anims'): os.makedirs(os.path.join(out, sub), exist_ok=True)
    for tag in ('', '_lod1'):
        dst = os.path.join(out, 'models', f'{slug}{tag}.glb')
        shutil.copyfile(os.path.join(built, 'models', f'{slug}{tag}.glb'), dst)
        if spec.get('stem'):     # the solar tower's stem, lengthened by repeating a slice of it (the pad does not move)
            za, zb, k = spec['stem']
            subprocess.run([sys.executable, os.path.join(HERE, 'glb_stretch.py'), 'stretch', dst, str(za), str(zb), str(k)], check=True)
        if spec.get('panels') == 'graphite':
            subprocess.run([sys.executable, os.path.join(HERE, 'glb_retint.py'), 'graphite', dst], check=True)
    for f in sorted(os.listdir(os.path.join(built, 'textures'))): shutil.copyfile(os.path.join(built, 'textures', f), os.path.join(out, 'textures', f))
    if spec.get('drone'):   # the drone's own team-paint masks travel with its copies
        dt = os.path.join(os.path.dirname(os.path.dirname(spec['drone'])), 'textures')
        for f in sorted(os.listdir(dt)): shutil.copyfile(os.path.join(dt, f), os.path.join(out, 'textures', f))
    pd = os.path.join(work, slug, 'objective-parts'); sp = os.path.join(pd, 'spec.json')
    os.makedirs(pd, exist_ok=True); json.dump(spec, open(sp, 'w'))
    for l in blender('parts', key, os.path.join(out, 'models', f'{slug}.glb'), pd, sp): print(' ', l)
    for part in json.load(open(os.path.join(pd, 'parts.json'))):
        for tag in ('', '_lod1'):
            subprocess.run([sys.executable, '-I', os.path.join(HERE, 'glb_add_part.py'), os.path.join(out, 'models', f'{slug}{tag}.glb'), part['glb'],
                            part['name'], part['parent']], check=True, capture_output=True)
    for tag in ('', '_lod1'):   # the neutral look: the orange where the holder's colour goes becomes hazard yellow (masks unchanged)
        subprocess.run([sys.executable, os.path.join(HERE, 'glb_retint.py'), 'hazard', os.path.join(out, 'models', f'{slug}{tag}.glb')], check=True)
    lines = blender('anims', key, os.path.join(out, 'models', f'{slug}.glb'), os.path.join(out, 'anims', f'{slug}.glb'), sp)
    for l in lines: print(' ', l)
    if not os.path.exists(os.path.join(out, 'anims', f'{slug}.glb')): os.rmdir(os.path.join(out, 'anims')) if not os.listdir(os.path.join(out, 'anims')) else None
    return glb_nodes(os.path.join(out, 'models', f'{slug}.glb'))


def write_pack(entries, out):
    """entries: (uid, label, key, slug, nodes, clips). Writes units.json, bindings.json, pack.json and the visual states."""
    os.makedirs(os.path.join(out, 'visual-states'), exist_ok=True)
    units, bindings = [], {}
    for uid, label, key, slug, nodes, clips in entries:
        json.dump(visual_states(uid, key, slug, nodes, clips), open(os.path.join(out, 'visual-states', f'{uid}.json'), 'w'), indent=2)
        bindings[uid] = {'visualStates': f'visual-states/{uid}.json'}
        units.append({'id': uid, 'label': label, 'faction': 'neutral', 'general': 'u2050.FactionNeutral', 'category': 'structure',
                      'kinds': ['structure', 'selectable', 'immobile', 'capturable', 'objective'], 'variations': []})
    json.dump({'schema': 'gen.units/0', 'factions': [{'id': 'u2050.FactionNeutral', 'label': 'Neutral', 'faction': 'neutral', 'isBase': True, 'playable': False}],
               'units': units}, open(os.path.join(out, 'units.json'), 'w'), indent=2)
    json.dump({'schema': 'gen.skin-bindings/0', 'bindings': bindings}, open(os.path.join(out, 'bindings.json'), 'w'), indent=2)
    json.dump({'schema': 'gen.pack/0', 'id': PACK, 'kind': 'unit', 'version': '0.2.0', 'dependencies': [],
               'generator': {'name': 'skin-art (Tripo through build_units.py; parts and clips by bl_objective_parts.py)', 'version': '0.2.0'}},
              open(os.path.join(out, 'pack.json'), 'w'), indent=2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(REPO, '.scratch', 'objv2', 'candidates'))
    ap.add_argument('--only', default='')
    a = ap.parse_args()
    batch = json.load(open(BATCH)); out = os.path.join(os.path.abspath(a.out), PACK)
    only = set(filter(None, a.only.split(',')))
    entries = []
    if not only and os.path.isdir(out): shutil.rmtree(out)
    for key, uid, label, slug, clips in UNITS:
        work = os.path.abspath(os.path.join(os.path.dirname(BATCH), batch['work']))
        if not os.path.exists(os.path.join(work, slug, 'out', 'models', f'{slug}.glb')): print(key, 'not built yet'); continue
        if not only or key in only:
            print(key, '...', flush=True); nodes = assemble(batch, key, slug, out)
        elif os.path.exists(os.path.join(out, 'models', f'{slug}.glb')):
            nodes = glb_nodes(os.path.join(out, 'models', f'{slug}.glb'))
        else:
            print(key, 'built but not assembled yet'); continue
        entries.append((uid, label, key, slug, nodes, clips))
    write_pack(entries, out)
    print('pack', out, [e[0] for e in entries])


if __name__ == '__main__':
    main()
