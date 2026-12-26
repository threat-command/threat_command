#!/usr/bin/env python3
"""Writes a unit pack (gen.pack/0, kind unit) from bl_unit.py / bl_split.py outputs, for viewing with ?pack=<url>.

    write_unit_pack.py <pack_dir> <pack_id> <spec.json>

spec.json: {"faction": {"id": "u2050.FactionArgent", "label": "Argent", "faction": "argent"},
            "units": [{"id": "u2050.Mantis", "label": "Mantis", "category": "aircraft", "kinds": ["aircraft", "selectable"],
                       "key": "mantis", "build": "<dir with models/ and anims/>", "clips": ["mantis.idle"],
                       "turret": {"yaw": "TURRET", "pitch": null}, "wreck": true,
                       "partsWhen": {"CRATE": ["loaded"]}}]}   # partsWhen is optional: a group drawn only under those model conditions
"recoil": {"bone": "BARREL", "initialSpeed": 0.3, "maxDistance": 0.6, "damping": 0.4, "settleSpeed": 0.03} on a unit (optional) slides that node back along its parent's X at each
shot of the primary weapon (model units a logic frame); the unit's document is then gen.visual-states/1. "generator" beside "units" names how the models were made.
Clips are placed by `unit_states`: a soldier's idle, walk, shoot, fall and work by condition (work while he builds or repairs); a machine's idle loop always,
its build clip while it builds and its walk clip (a walker's legs) while it moves.
A build's textures/ (the team-paint masks, referenced from the models by pack path) are copied to <pack_dir>/textures/.
"""
import json, os, shutil, sys

out, pack_id, spec = sys.argv[1], sys.argv[2], json.load(open(sys.argv[3]))
os.makedirs(os.path.join(out, 'models'), exist_ok=True); os.makedirs(os.path.join(out, 'anims'), exist_ok=True)
os.makedirs(os.path.join(out, 'visual-states'), exist_ok=True); os.makedirs(os.path.join(out, 'textures'), exist_ok=True)
fac = spec['faction']

def state(model, conditions, clips, key, turrets, mode='loop'):
    return {'conditions': [conditions], 'model': model,
            'animations': [{'asset': f'anims/{key}.glb', 'clip': c, 'idle': False, 'distanceCovered': 0} for c in clips],
            'animationMode': mode if clips else 'once', 'animationFlags': [], 'speedRange': [1, 1], 'hiddenNodes': [],
            'transitionKey': None, 'finishKey': None, 'turrets': turrets}

def visual_states(uid, states, team=True):
    return {'schema': 'gen.visual-states/0', 'id': uid,
            'parts': [{'key': 'body', 'renderer': 'model', 'attachTo': None, 'teamColor': team, 'ignoreConditions': [],
                       'defaultState': 0, 'states': states, 'transitions': []}], 'warnings': []}

# Which clip plays when. A rigged soldier's five clips each get their own condition (one state listing them all made the
# engine pick among them at random: soldiers glided, or fell over while standing; solar.io, 2026-10-22). A machine's
# `<key>.idle` (spinning parts, a turret scan) loops in every state; `<key>.build` (the Mason's arm) plays while it builds.
SOLDIER = [('idle', [], 'loop'), ('walk', ['moving'], 'loop'), ('shoot', ['firingA'], 'loop'), ('fall', ['dying'], 'once')]

def parts_when(states, when):
    """A part that exists only under a condition (a cargo drone's slung crate, shown while `loaded`): `when` maps a group name to the conditions
    that show it. Every state hides the part, and a copy of every state with the condition added shows it, so the engine's best-match choice
    (stateChoice.ts) picks the copy while the condition is set, whatever else (damaged, constructing) holds. hiddenNodes name the group's mesh node, `<GROUP>_MESH`."""
    out = [dict(s, hiddenNodes=sorted(f'{g}_MESH' for g in when)) for s in states]
    for conds in sorted({tuple(c) for c in when.values()}):
        shown = sorted(f'{g}_MESH' for g, c in when.items() if tuple(c) != conds)
        for s in states:
            out.append(dict(s, conditions=[sorted(set(s['conditions'][0]) | set(conds))], hiddenNodes=shown))
    return out

WORK = ('work', ['activelyConstructing'], 'loop')   # a builder's clip (a Tinker's torch work), played while the sim has it building or repairing

def unit_states(key, clips, tur, damaged):
    if all(c in clips for c, _, _ in SOLDIER):
        return [state(f'models/{key}.glb', cond, [c], key, tur, mode) for c, cond, mode in SOLDIER + ([WORK] if WORK[0] in clips else [])]
    base = [c for c in clips if not c.endswith(('.build', '.walk'))]
    build = [c for c in clips if c.endswith('.build')]
    walk = [c for c in clips if c.endswith('.walk')]   # a walker's legs: its own state while `moving` (the engine plays one clip per state)
    def at(model, cond):
        out = [state(model, cond, base, key, tur)]
        if walk: out.append(state(model, cond + ['moving'], walk, key, tur))
        if build: out.append(state(model, cond + ['activelyConstructing'], build, key, tur))
        return out
    out = at(f'models/{key}.glb', [])
    if damaged:   # the damaged model from the first threshold (70%, `damaged`) down, as Zero Hour's art does; `reallyDamaged` (35%) keeps it
        for cond in (['damaged'], ['reallyDamaged']): out += at(f'models/{key}_damaged.glb', cond)
    return out

def with_recoil(doc, r):
    """The same document as gen.visual-states/1 (docs/formats/visual-states-v1.md) with a recoiling barrel: the fire bones say which node, the part how far and how fast."""
    bones = [{'slot': 'primary', 'fxBone': None, 'launchBone': None, 'muzzleFlash': None, 'recoilBone': r['bone'], 'hideShowBone': None}]
    for p in doc['parts']:
        for s in p['states']: s.update(particles=[], fireBones=bones, waitForFinish=False)
        p.update(procedural=None, recoil={k: r[k] for k in ('initialSpeed', 'maxDistance', 'damping', 'settleSpeed')}, trackMarks=None)
    return dict(doc, schema='gen.visual-states/1', shadow={'type': 'none', 'size': [0, 0], 'offset': [0, 0], 'texture': None})

units, bindings = [], {}
for u in spec['units']:
    key, build = u['key'], u['build']
    files = [f for f in os.listdir(os.path.join(build, 'models')) if f.endswith('.glb')]
    for f in files: shutil.copy(os.path.join(build, 'models', f), os.path.join(out, 'models', f))
    tex = os.path.join(build, 'textures')
    if os.path.isdir(tex):
        for f in os.listdir(tex): shutil.copy(os.path.join(tex, f), os.path.join(out, 'textures', f))
    clips = u.get('clips', [])
    if clips: shutil.copy(os.path.join(build, 'anims', f'{key}.glb'), os.path.join(out, 'anims', f'{key}.glb'))
    tur = [{'slot': 'main', 'yawNode': u['turret']['yaw'], 'pitchNode': u['turret'].get('pitch'), 'artYawDeg': 0, 'artPitchDeg': 0}] if u.get('turret') else []
    states = unit_states(key, clips, tur, f'{key}_damaged.glb' in files)
    if u.get('partsWhen'): states = parts_when(states, u['partsWhen'])
    vs = visual_states(u['id'], states)
    if u.get('recoil'): vs = with_recoil(vs, u['recoil'])
    json.dump(vs, open(os.path.join(out, 'visual-states', f"{u['id']}.json"), 'w'), indent=2)
    bindings[u['id']] = {'visualStates': f"visual-states/{u['id']}.json"}
    units.append({'id': u['id'], 'label': u['label'], 'faction': fac['faction'], 'general': fac['id'], 'category': u['category'],
                  'kinds': u['kinds'], 'variations': []})
    if u.get('wreck') and f'{key}_wreck.glb' in files:
        wid = u['id'] + 'Wreck'
        wreck = dict(state(f'models/{key}_wreck.glb', [], [], key, [], 'once'), hiddenNodes=sorted(f'{g}_MESH' for g in u.get('partsWhen', {})))   # a wreck never carries the load
        json.dump(visual_states(wid, [wreck], team=False),
                  open(os.path.join(out, 'visual-states', f'{wid}.json'), 'w'), indent=2)
        bindings[wid] = {'visualStates': f'visual-states/{wid}.json'}
        units.append({'id': wid, 'label': f"{u['label']} (wreck)", 'faction': fac['faction'], 'general': fac['id'], 'category': 'other',
                      'kinds': ['wreck'], 'variations': []})

json.dump({'schema': 'gen.units/0', 'factions': [{'id': fac['id'], 'label': fac['label'], 'faction': fac['faction'], 'isBase': True, 'playable': True}],
           'units': units}, open(os.path.join(out, 'units.json'), 'w'), indent=2)
json.dump({'schema': 'gen.skin-bindings/0', 'bindings': bindings}, open(os.path.join(out, 'bindings.json'), 'w'), indent=2)
json.dump({'schema': 'gen.pack/0', 'id': pack_id, 'kind': 'unit', 'version': '0.1.0', 'dependencies': [],
           'generator': {'name': spec.get('generator', 'skin-art (Tripo H3.1 multiview + Blender)'), 'version': '0.1.0'}},
          open(os.path.join(out, 'pack.json'), 'w'), indent=2)
print('wrote', out, [u['id'] for u in units])
