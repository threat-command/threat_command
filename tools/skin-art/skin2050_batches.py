# usage: python3 tools/skin-art/skin2050_batches.py  — writes .scratch/batches/{argent,kiln,fray}.json for build_units.py.
# The three faction batches for the Skin 2050 bulk build (all 122 roster entries), from docs/skins/2050/<faction>.json.
import json, os, re, statistics
TANKS = {'sabre', 'vigil', 'lumen', 'hush', 'glare', 'ram', 'anvil', 'thresher', 'brand', 'static', 'bastion', 'rattler', 'magpie'}
SIZE = {   # metres; omitted = the kind's default (tank 9, vehicle 6, aircraft 14, infantry 1.8, structure 28)
    'anvil': 12, 'bastion': 13, 'vigil': 10, 'rattler': 7, 'pyre': 11, 'longbow': 9, 'ember': 8, 'sling': 9, 'hauler': 8, 'hive': 8,
    'bulwark': 8, 'ark': 9, 'trojan': 6, 'rigger': 7, 'mason': 7, 'razor': 2.5, 'skitter': 4, 'tick': 1.2, 'venom-tick': 1.2,
    'kite': 2, 'repair-drone': 1.5, 'scout-drone': 1.2, 'strike-drone': 1.5, 'swarm-drone': 1, 'hark': 5, 'lookout': 6,
    'ferry': 18, 'warferry': 18, 'bison': 18, 'assault-bison': 18, 'comet': 22, 'nova': 22, 'carpet-bomber': 24, 'shrike': 13,
    'shade': 13, 'kestrel': 14, 'flint': 15, 'mantis': 14, 'recon-drone': 4, 'cargo-drone': 5, 'overwatch-gunship': 16,
    'command-hub': 30, 'command-bunker': 30, 'hideout': 28, 'fusion-plant': 18, 'fusion-furnace': 18, 'advanced-furnace': 20,
    'muster-point': 20, 'drill-yard': 20, 'camp': 22, 'foundry': 28, 'assembly-plant': 28, 'chop-shop': 26, 'flight-deck': 34,
    'airstrip': 34, 'depot': 26, 'supply-yard': 26, 'cache': 14, 'drop-pad': 22, 'ops-center': 26, 'data-center': 22,
    'broadcast-center': 20, 'compound': 28, 'bazaar': 20, 'interceptor': 9, 'pulse-battery': 9, 'lightwall': 8, 'rail-battery': 14,
    'rotary-turret': 8, 'flak-nest': 10, 'blockhouse': 12, 'citadel': 16, 'broadcast-mast': 8, 'orbital-lance': 28, 'fusion-silo': 26,
    'hailstorm': 26, 'warren': 12, 'venom-warren': 12, 'argent-wall': 6, 'kiln-wall': 6, 'barricade': 6, 'tank-trap': 3,
    'tripwire': 3, 'big-tripwire': 4, 'fray-hole': 6, 'anvil-bunker': 5, 'anvil-rotary': 4, 'anvil-mast': 4,
}
WEAPON = {   # infantry: what the A-pose concept leaves out and Tripo makes separately; None = nothing held
    'warden': 'the compact bullpup carbine', 'lancer': 'the oversized boxy shoulder missile launcher', 'wraith': 'the short blade',
    'needle': 'the very long slender rail rifle with heat-sink fins', 'sweeper': 'the long spray wand', 'conductor': None,
    'levy': 'the rifle the soldier carries', 'breaker': 'the heavy riveted shoulder rocket launcher', 'splicer': None,
    'vesper': 'the compact weapon the operative carries', 'rotor': 'the large rotary machine gun', 'tinker': 'the cutting torch',
    'partisan': 'the rifle the fighter carries', 'barb': 'the bulky grey 3D-printed rocket launcher', 'rabble': 'the improvised firebomb',
    'jack': None, 'nomad': 'the long scavenged rail rifle', 'glitch': 'the handheld cutter',
    'venom-partisan': 'the rifle with green-glowing canisters',
}
SHOULDER = {'lancer': 1.2, 'breaker': 1.3, 'barb': 1.2}   # launchers carried on the shoulder: length in metres
SUPER = {'anvil', 'bastion', 'pyre', 'comet', 'nova', 'carpet-bomber', 'ferry', 'warferry', 'bison', 'assault-bison', 'overwatch-gunship'}   # units only: structures already have the larger budget
WU_PER_M = 4.5   # Zero Hour world units per metre (Compare measures 4.3 to 4.7 on vehicles); infantry come out about 3.3 m, as Zero Hour draws them
FOLLOW = {'tick': 'razor', 'venom-tick': 'razor', 'swarm-drone': 'strike-drone', 'barricade': 'kiln-wall', 'tank-trap': 'kiln-wall',
          'cargo-drone': 'scout-drone'}   # a crate drone, not Zero Hour's cargo plane: drone-sized   # sized with another unit
here = os.path.dirname(os.path.abspath(__file__)); repo = os.path.dirname(os.path.dirname(here)); out = os.path.join(repo, '.scratch', 'batches'); os.makedirs(out, exist_ok=True)
ZH = json.load(open(os.path.join(here, 'skin2050_zh_sizes.json')))['units']
INFANTRY_WU = statistics.median(v['height'] for k, v in ZH.items() if v['zh'].split('.')[1].split('_')[-1].replace('America', '').replace('China', '').replace('GLA', '').startswith('Infantry'))
DEFAULT = {'tank': 9.0, 'vehicle': 6.0, 'aircraft': 14.0, 'infantry': 1.8, 'structure': 28.0}
for fac in ('argent', 'kiln', 'fray'):
    d = json.load(open(os.path.join(repo, 'docs', 'skins', '2050', f'{fac}.json')))
    entries = [(x, 'Structure' if cat == 'structures' else x.get('kind')) for cat in ('units', 'structures', 'support') for x in d.get(cat) or []]
    entries += [(x, x.get('kind')) for g in d['generals'] for x in g.get('adds') or [] if isinstance(x, dict)]
    units = []; sizes = []
    for x, k in entries:
        slug = x['slug']; kind = {'Infantry': 'infantry', 'Aircraft': 'aircraft', 'Structure': 'structure'}.get(k, 'tank' if slug in TANKS else 'vehicle')
        u = {'id': 'u2050.' + re.sub(r'[^A-Za-z0-9]', '', x['name'].title()), 'slug': slug, 'kind': kind, 'label': x['name']}
        if slug in SIZE: u['size'] = SIZE[slug]
        sizes.append((u, slug))
        if kind == 'infantry': u['weapon'] = WEAPON[slug]
        if slug in SHOULDER: u.update(weapon_mount='shoulder', weapon_len=SHOULDER[slug])
        if slug in SUPER: u['budget'] = [80000, 10000]   # the contract's super-heavy / large-aircraft row
        units.append(u)
    assert len({u['id'] for u in units}) == len(units), fac
    # Match the Zero Hour object each one replaces (solar.io, 2026-10-20): its longest side (its height for infantry) / WU_PER_M.
    # Entries with no counterpart keep their size times the median ratio of their kind; FOLLOW ones take another unit's ratio.
    ratio = {}
    for u, slug in sizes:
        z = ZH.get(u['id'])
        if z:
            # Infantry all stand the same height, Zero Hour's median (their measured heights differ only by what they carry).
            ext = INFANTRY_WU if u['kind'] == 'infantry' else max(z['length'], z['width'])
            new = round(ext / WU_PER_M, 1); ratio[slug] = new / u.get('size', DEFAULT[u['kind']]); u['size'] = new
    for u, slug in sizes:
        if u['id'] in ZH: continue
        r = ratio.get(FOLLOW.get(slug)) or statistics.median(v for s2, v in ratio.items() if next(x for x, t in sizes if t == s2)['kind'] == u['kind'])
        u['size'] = round(u.get('size', DEFAULT[u['kind']]) * r, 1)
    b = {'work': f'../work/{fac}', 'pack': f'../candidates/u2050-{fac}', 'pack_id': f'u2050.{fac}',
         'faction': {'id': f'u2050.Faction{fac.title()}', 'label': fac.title(), 'faction': fac}, 'units': units}
    json.dump(b, open(os.path.join(out, f'{fac}.json'), 'w'), indent=1)
    print(fac, len(units), {k: sum(u['kind'] == k for u in units) for k in ('infantry', 'tank', 'vehicle', 'aircraft', 'structure')})
