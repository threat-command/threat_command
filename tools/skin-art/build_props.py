#!/usr/bin/env python3
"""Batch builder for the 2050 map props (docs/plans/map-props-art.md): every prop of a batch from its source to a pack the ship step takes.

    build_props.py status  <batch.json>
    build_props.py run     <batch.json> [--only Name,Name] [--max-credits N]
    build_props.py approve <batch.json> <Name> <stage> [--yaw DEG] [--views front,left]
    build_props.py redo    <batch.json> <Name> <stage>
    build_props.py atlas   <batch.json>       # one texture set per family, every variant's UVs moved into its region, the final glbs
    build_props.py windows <batch.json> [--only Template,..] [--review DIR]   # after atlas: the window masks of the village pages (tools/skin-art/window_mask.py), review sheets
    build_props.py pack    <batch.json>       # the u2050-props pack: models/prop/<Name>_<n>.glb, props.json, pack.json

Sources (a prop's "source"):
    procedural  built by bl_prop.py from code ("builder": conifer | bridge) and the CC0 textures in "inputs"
    polyhaven   a CC0 scan ("inputs" names the download), cut, reduced and re-baked by bl_prop.py ("builder": scan)
    tripo       a Nano Banana concept, Tripo image-to-multiview (10 credits), multiview-to-model H3.1 detailed/extreme (70),
                then reduced and re-baked by bl_prop.py ("builder": tripo). Paid tasks are never repeated (state.json).
Stages per prop (each kept in <work>/<slug>/state.json):
    fetch     every download the prop names, by pinned URL, recorded with its SHA-256 (never committed)
    concept   tripo only: the concept render (Nano Banana)                                   -> REVIEW
    views     tripo only: Tripo image-to-multiview                                            -> REVIEW (pick views)
    model     tripo only: Tripo multiview-to-model
    orient    tripo only: four-side render of the raw model                                   -> REVIEW (--yaw)
    build     bl_prop.py: each variant at the contract's size, pivot and axes, reduced to budget, baked into its own region-sized maps
The family step (`atlas`) packs every built variant's maps into its family's atlas (colour+alpha, normal, ORM, 2048 at most) and rewrites
the UVs; `pack` writes the pack. Never more than two Blender processes at once, counting other sessions' (pgrep).
"""
import argparse, datetime, hashlib, importlib.util, json, os, re, subprocess, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
BLENDER = os.environ.get('BLENDER', '/Applications/Blender.app/Contents/MacOS/Blender')
_spec = importlib.util.spec_from_file_location('build_units', os.path.join(HERE, 'build_units.py'))
bu = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(bu)   # Tripo, Nano Banana, the credit ledger

STAGES = {'procedural': ['fetch', 'build'], 'polyhaven': ['fetch', 'build'], 'tripo': ['concept', 'views', 'model', 'orient', 'build'], 'derived': ['build']}
REVIEWED = {'concept', 'views', 'orient'}
MAX_BLENDERS = 2

# The look of every prop concept: the unit renders' system instructions (docs/skins/2050/README.md) with the faction sentence replaced by a
# civilian one, so the props share the units' finish without their armour, team paint or glow.
SYSTEM = ('You create photorealistic game-asset presentation renders for neutral civilian scenery in a near-future (year 2050) real-time '
          'strategy game set in temperate countryside. Look: a high-end 3D render as from Unreal Engine 5 or Marmoset Toolbag, physically '
          'based materials, realistic scale and proportions, believable everyday construction detail, subtle weathering: rain streaks, dust '
          'and grime on lower surfaces, faded paint. Not a painting, not a cartoon, not stylised, nothing military. Every image: one subject '
          'only, centred, the whole subject visible with generous margin around it, three-quarter view from slightly above (about 25 degrees '
          'elevation), facing lower-left. Studio lighting: soft key light from the upper left, cool rim light, dark charcoal studio backdrop '
          'with a plain floor and a soft contact shadow. No plants, no fences, no ground scenery, no people, no text, no logos, no UI, no '
          'watermark, no frame.')


class Review(Exception): pass


def load_batch(path):
    b = json.load(open(path)); base = os.path.dirname(os.path.abspath(path))
    for k in ('work', 'build', 'pack'): b[k] = os.path.abspath(os.path.join(base, b[k]))
    b['path'] = os.path.abspath(path)
    for p in b['props']:
        # a template's variants after the first are their own entries ("variant": n), each its own model and sheet: key Name#n, slug name-n
        v = int(p.get('variant', 0)); p['variant'] = v
        p['key'] = p['name'] if v == 0 else f'{p["name"]}#{v}'
        p['slug'] = p['name'].replace('.', '-').lower() + ('' if v == 0 else f'-{v}')
        p['id'] = f'u2050.prop.{p["name"]}' if not p['name'].startswith('bridge.') else f'u2050.{p["name"]}'
        if p['source'] not in STAGES: raise SystemExit(f'{p["name"]}: unknown source {p["source"]}')
        if p['family'] not in b['families']: raise SystemExit(f'{p["name"]}: family {p["family"]} is not in the batch')
    return b


def prop_dir(b, p):
    d = os.path.join(b['work'], p['slug']); os.makedirs(d, exist_ok=True); return d


def load_state(b, p):
    f = os.path.join(prop_dir(b, p), 'state.json')
    return json.load(open(f)) if os.path.exists(f) else {'done': {}, 'review': None, 'tasks': {}}


def save_state(b, p, s):
    f = os.path.join(prop_dir(b, p), 'state.json'); json.dump(s, open(f + '.tmp', 'w'), indent=1); os.replace(f + '.tmp', f)


def next_stage(p, s):
    return next((st for st in STAGES[p['source']] if st not in s['done']), None)


def take_lock(b, p):
    """The prop's lock: one run at a time works on a prop, so two runs started side by side can never pay for the same Tripo task twice (they did
    once: two runs both saw CarSedan#3 waiting for its model and each bought one). True when taken; False when a live process holds it."""
    f = os.path.join(prop_dir(b, p), '.lock')
    for _ in range(2):
        try:
            fd = os.open(f, os.O_CREAT | os.O_EXCL | os.O_WRONLY); os.write(fd, str(os.getpid()).encode()); os.close(fd); return True
        except FileExistsError:
            try: pid = int(open(f).read().strip() or 0)
            except (OSError, ValueError): pid = 0
            alive = pid > 0 and pid != os.getpid()
            if alive:
                try: os.kill(pid, 0)
                except ProcessLookupError: alive = False
                except PermissionError: pass
            if alive: return False
            try: os.remove(f)   # a dead run's lock
            except FileNotFoundError: pass
    return False


def drop_lock(b, p):
    try: os.remove(os.path.join(prop_dir(b, p), '.lock'))
    except FileNotFoundError: pass


def log(p, msg): print(f'[{p["key"]}] {msg}', flush=True)


# ── Blender, at most two at once machine-wide ───────────────────────────────────────────────────────────────────────

def blenders_running():
    r = subprocess.run(['pgrep', '-f', 'Blender.app/Contents/MacOS/Blender|/blender '], capture_output=True, text=True)
    return len([l for l in r.stdout.split() if l.strip()])


def blender(script, args, env=None, timeout=5400):
    """Runs a Blender script headless once fewer than two Blenders (anyone's) are running. Returns its PROP lines."""
    waited = 0
    while blenders_running() >= MAX_BLENDERS:
        if waited % 60 == 0: print(f'  waiting for a Blender slot ({blenders_running()} running)', flush=True)
        time.sleep(10); waited += 10
    r = subprocess.run([BLENDER, '-b', '--factory-startup', '-P', os.path.join(HERE, script), '--', *args],
                       env=dict(os.environ, **(env or {})), capture_output=True, text=True, timeout=timeout)
    lines = [l for l in r.stdout.splitlines() if l.startswith('PROP')]
    # Blender exits 0 when its script fails to compile (a SyntaxError prints no traceback): a run that logged nothing failed too, or a stage would
    # pass on the files an earlier build left behind
    if r.returncode != 0 or 'Traceback' in r.stdout + r.stderr or 'SyntaxError' in r.stdout + r.stderr or not lines:
        raise RuntimeError(f'{script} failed:\n' + '\n'.join((r.stdout + r.stderr).splitlines()[-25:]))
    return lines


# ── stages ──────────────────────────────────────────────────────────────────────────────────────────────────────────

def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''): h.update(chunk)
    return h.hexdigest()


def fetch(url, dst):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (threat_command build_props)'})
    with urllib.request.urlopen(req, timeout=300) as r, open(dst + '.part', 'wb') as f:
        while True:
            chunk = r.read(1 << 20)
            if not chunk: break
            f.write(chunk)
    os.replace(dst + '.part', dst)


def download_dir(b):
    d = os.path.join(b['work'], '_downloads'); os.makedirs(d, exist_ok=True); return d


def input_keys(inputs):
    """The download keys a prop names: a list, or (trees) a dict of roles whose values are keys, lists of keys or {style: [keys]}."""
    if inputs is None: return []
    if isinstance(inputs, str): return [inputs]
    vals = inputs.values() if isinstance(inputs, dict) else inputs
    out = []
    for v in vals:
        for k in input_keys(v):
            if k not in out: out.append(k)
    return out


def st_fetch(b, p, s):
    """Every download the prop names. A glTF also brings the buffers and textures it references (same folder on the host)."""
    got = {}
    for key in input_keys(p.get('inputs')):
        spec = b['downloads'][key]; d = os.path.join(download_dir(b), key); os.makedirs(d, exist_ok=True)
        name = spec.get('name') or spec['url'].rsplit('/', 1)[1]; dst = os.path.join(d, name)
        if not os.path.exists(dst): log(p, f'fetch {spec["url"]}'); fetch(spec['url'], dst)
        files = {name: sha256(dst)}
        if name.endswith('.zip'):   # an ambientCG archive: only the maps the builder reads are unpacked (plain names, no paths)
            import zipfile
            with zipfile.ZipFile(dst) as z:
                for m in z.namelist():
                    if '/' in m or '..' in m or not m.endswith(tuple(spec.get('members', ['_Color.png', '_NormalGL.png', '_Roughness.png']))): continue
                    f = os.path.join(d, m)
                    if not os.path.exists(f): open(f, 'wb').write(z.read(m))
                    files[m] = sha256(f)
        if spec.get('include'):   # a glTF's buffers and textures: each relative uri it names, from its own pinned URL
            g = json.load(open(dst))
            for uri in [x['uri'] for x in g.get('buffers', []) + g.get('images', []) if 'uri' in x]:
                if '..' in uri or uri.startswith(('/', 'http')) or uri not in spec['include']: raise RuntimeError(f'{key}: unexpected uri {uri}')
                f = os.path.join(d, uri); os.makedirs(os.path.dirname(f), exist_ok=True)
                if not os.path.exists(f): fetch(spec['include'][uri], f)
                files[uri] = sha256(f)
        got[key] = {'url': spec['url'], 'source': spec['source'], 'dir': d, 'main': dst, 'files': files}
    s['inputs'] = got


def st_concept(b, p, s):
    d = prop_dir(b, p); out = os.path.join(d, 'concept.webp')
    ref = '-'; prompt = p['concept']
    # concept_from: an edit of that prop's approved concept (a wreck of its building); style_ref: that concept only sets the finish (a village that matches)
    src_key = p.get('concept_from') or p.get('style_ref')
    if src_key:
        src = next(x for x in b['props'] if x['key'] == src_key)
        ss = load_state(b, src)
        if 'concept' not in ss.get('done', {}): raise RuntimeError(f'{p["key"]} waits for the approved concept of {src["key"]}')
        ref = ss['concept_url']
        if p.get('style_ref'): prompt += ' The reference image shows the render style, lighting, materials and finish to match exactly; never copy its subject or its shape.'
    r = subprocess.run([sys.executable, '-I', os.path.join(HERE, 'nb_one.py'), out, ref, prompt, SYSTEM], capture_output=True, text=True, timeout=1500)
    if r.returncode != 0 or not os.path.exists(out): raise RuntimeError(f'Nano Banana failed: {r.stdout[-300:]}')
    s['concept_url'] = r.stdout.strip().splitlines()[-1]
    raise Review(f'concept: {out} ({s["concept_url"]}). Approve it, or redo concept for another take')


def unit_view(b, p):
    """build_units' (batch, unit) pair for one prop, so its Tripo helpers and ledger work unchanged."""
    return ({'work': b['work']}, {'id': p['id'], 'slug': p['slug']})


def st_views(b, p, s):
    ub, uu = unit_view(b, p); budget = bu.Budget(ub, s.get('max_credits'))
    t = bu.tripo(ub, uu, s, 'views', 'views', {'endpoint': 'generation/image-to-multiview', 'input': s['concept_url']}, 10, budget, bu.MULTIVIEW_SLOT)
    s['views_task'] = t['task_id']
    d = prop_dir(b, p); shots = [os.path.join(d, f'views-{v}_view.jpeg') for v in ('front', 'left', 'back', 'right')]
    bu.montage(os.path.join(d, 'review-views.png'), [os.path.join(d, 'concept.webp')] + [x for x in shots if os.path.exists(x)], 2500)
    raise Review(f'views: {os.path.join(d, "review-views.png")}; approve with --views to keep only some (front is required)')


def st_model(b, p, s):
    ub, uu = unit_view(b, p); budget = bu.Budget(ub, s.get('max_credits'))
    keep = s.get('approved', {}).get('views', {}).get('views') or ['front', 'left', 'back', 'right']
    if set(keep) == {'front', 'left', 'back', 'right'}: inputs = [{'task_id': s['views_task']}]
    else:
        d = prop_dir(b, p)
        inputs = [bu.tripo_upload(os.path.join(d, f'views-{v}_view.jpeg')) if v in keep else '' for v in ('front', 'left', 'back', 'right')]
    bu.tripo(ub, uu, s, 'model', 'model', {'endpoint': 'generation/multiview-to-model', 'inputs': inputs, 'model': 'v3.1-20260211',
                                          'texture': True, 'pbr': True, 'texture_quality': 'extreme', 'geometry_quality': 'detailed'}, 70, budget)


def model_glb(b, p):
    d = prop_dir(b, p)
    for k in ('model', 'pbr_model'):
        f = os.path.join(d, f'model-{k}.glb')
        if os.path.exists(f): return f
    raise RuntimeError(f'no Tripo model in {d}')


def st_orient(b, p, s):
    d = prop_dir(b, p); dd = os.path.join(d, 'orient'); os.makedirs(dd, exist_ok=True)
    lines = blender('bl_prop.py', ['orient', b['path'], p['key'], dd, model_glb(b, p)])
    for l in lines: log(p, l)
    bu.montage(os.path.join(d, 'review-orient.png'), [os.path.join(dd, f'from{v}.png') for v in ('+X', '+Y', '-X', '-Y')], 2400)
    square = next((l.split()[-1] for l in lines if ' square ' in l), '0')
    s['orient_square'] = float(square)   # kept for `approve`, which refuses a building yaw that leaves its walls skewed
    raise Review(f'orient: {os.path.join(d, "review-orient.png")} (first image is seen from +X). Approve with --yaw (degrees about up) so the front faces +Z: '
                 f'the quarter turn that faces it there plus {square} (the turn that squares the walls to the axes)')


SKEW_MAX = 5.0   # degrees a building's walls may stand off its footprint after the approved yaw


def orient_skew(yaw, square):
    """How far (degrees, -45..45) the walls stand off the axes once a model is turned `yaw`; 0 when yaw is a quarter turn plus `square` (bl_prop.square_yaw)."""
    return (yaw - square + 45.0) % 90.0 - 45.0


def build_derived(b, p, out):
    """A prop made from another prop's built mesh with no new texture (`"from"`: that prop's key): a building's wreck as an existing wreck's heap,
    turned `yaw` and refitted to this prop's bounds (props_pack.refit). Its meshes keep indexing the source's sheet, which build.json records as
    `sheet`, so the atlas maps them through the source's place and the wreck costs no texture memory."""
    if HERE not in sys.path: sys.path.insert(0, HERE)
    import props_pack
    src = next(x for x in b['props'] if x['key'] == p['from'])
    sd = os.path.join(b['build'], src['slug'])
    built = json.load(open(os.path.join(sd, 'build.json')))
    m = next(x for x in built['meshes'] if not x['file'].endswith('_far'))
    parts = props_pack.refit(props_pack.load_mesh(os.path.join(sd, 'mesh', f'{m["file"]}.npz')), p['bounds'], p.get('yaw', 0), p.get('sink', 0.4))
    mesh = props_pack.save_mesh(os.path.join(out, 'mesh', f'{p["name"]}_{p["variant"]}.npz'), parts)
    mesh['sheet'] = src['slug']
    for f in ('sheet.json', 'sheet_color.png', 'sheet_normal.png', 'sheet_orm.png'):   # never a sheet of its own (a stale one would be packed)
        if os.path.exists(os.path.join(out, f)): os.remove(os.path.join(out, f))
    json.dump({'name': p['name'], 'family': p['family'], 'meshes': [mesh]}, open(os.path.join(out, 'build.json'), 'w'), indent=1)
    return [f'PROP refit {src["key"]} {m["file"]} -> {mesh["file"]} yaw {p.get("yaw", 0)} extent {[round(b - a, 2) for a, b in zip(mesh["min"], mesh["max"])]}']


def st_build(b, p, s):
    out = os.path.join(b['build'], p['slug']); os.makedirs(out, exist_ok=True)
    if p['source'] == 'derived':
        s['build'] = {'out': out, 'lines': build_derived(b, p, out)}
        for l in s['build']['lines']: log(p, l)
        return
    args = ['build', b['path'], p['key'], out]
    if p['source'] == 'tripo': args.append(model_glb(b, p))
    env = {'PROP_STATE': os.path.join(prop_dir(b, p), 'state.json')}
    lines = blender('bl_prop.py', args, env)
    for l in lines: log(p, l)
    s['build'] = {'out': out, 'lines': lines}


RUN = {'fetch': st_fetch, 'concept': st_concept, 'views': st_views, 'model': st_model, 'orient': st_orient, 'build': st_build}


def run_prop(b, p, cap):
    if not take_lock(b, p): log(p, 'busy: another run is working on it'); return
    try: run_prop_locked(b, p, cap)
    finally: drop_lock(b, p)


def run_prop_locked(b, p, cap):
    s = load_state(b, p)
    if cap is not None: s['max_credits'] = cap
    while True:
        st = next_stage(p, s)
        if st is None: log(p, 'done'); return
        if s.get('review') == st: log(p, f'waiting for review: {st}'); return
        log(p, f'stage {st}')
        try:
            RUN[st](b, p, s)
        except Review as r:
            s['review'] = st; save_state(b, p, s); log(p, f'REVIEW {r}'); return
        except Exception as e:
            s['error'] = f'{st}: {e}'; save_state(b, p, s); log(p, f'FAILED {st}: {e}'); return
        s['done'][st] = datetime.datetime.now().isoformat(timespec='seconds'); s.pop('error', None); save_state(b, p, s)


def cmd_run(b, args):
    names = set(args.only.split(',')) if args.only else None
    todo = [p for p in b['props'] if names is None or p['key'] in names or p['name'] in names]
    jobs = max(1, int(getattr(args, 'jobs', 1) or 1))
    if jobs == 1:
        for p in todo: run_prop(b, p, args.max_credits)
        return
    import concurrent.futures as cf   # Tripo allows three generations at once; Blender stays at two machine-wide (blender())
    with cf.ThreadPoolExecutor(jobs) as ex: list(ex.map(lambda p: run_prop(b, p, args.max_credits), todo))


def cmd_status(b, args):
    for p in b['props']:
        s = load_state(b, p)
        print(f'{p["key"]:18} {p["source"]:10} next={next_stage(p, s)} review={s.get("review")} error={s.get("error", "")[:120]}')
    ledger = os.path.join(b['work'], 'ledger.jsonl')
    if os.path.exists(ledger): print('credits spent:', sum(json.loads(l)['credits'] for l in open(ledger) if l.strip()))


def cmd_approve(b, args):
    p = next(x for x in b["props"] if x["key"] == args.name)
    if not take_lock(b, p): sys.exit(f"{p['key']} is busy: a run is working on it (approve when it stops for review)")
    drop_lock(b, p); s = load_state(b, p)
    if s.get('review') != args.stage: sys.exit(f'{p["name"]} is not waiting for review of {args.stage}')
    a = {}
    if args.yaw is not None: a['yaw'] = args.yaw
    if args.stage == 'orient' and p.get('class') == 'building' and 'orient_square' in s and not args.allow_skew:
        skew = orient_skew(args.yaw or 0.0, s['orient_square'])
        if abs(skew) > SKEW_MAX:
            sys.exit(f'{p["key"]}: yaw {args.yaw or 0} leaves the walls {skew:.1f} degrees off the footprint; approve a quarter turn plus {s["orient_square"]:g} '
                     f'(or --allow-skew to keep it)')
    if args.views: a['views'] = args.views.split(',')
    s.setdefault('approved', {})[args.stage] = a; s['done'][args.stage] = datetime.datetime.now().isoformat(timespec='seconds'); s['review'] = None
    save_state(b, p, s); print(f'{p["name"]}: {args.stage} approved {json.dumps(a)}')


def cmd_redo(b, args):
    p = next(x for x in b['props'] if x['key'] == args.name)
    if not take_lock(b, p): sys.exit(f"{p['key']} is busy: a run is working on it")
    drop_lock(b, p); s = load_state(b, p); order = STAGES[p['source']]
    for st in order[order.index(args.stage):]:
        s['done'].pop(st, None); s.get('approved', {}).pop(st, None)
        for n in {'views': ['views'], 'model': ['model']}.get(st, []): s['tasks'].pop(n, None)
    s['review'] = None; s.pop('error', None); save_state(b, p, s); print(f'{p["name"]}: will redo from {args.stage}')


def cmd_atlas(b, args):
    import props_pack
    props_pack.atlas(b)


def cmd_windows(b, args):
    import window_mask
    window_mask.bake(b, review_dir=args.review or os.path.join(b['build'], 'windows-review'), only=args.only.split(',') if args.only else None)


def cmd_pack(b, args):
    import props_pack
    props_pack.pack(b)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    for name in ('status', 'run', 'approve', 'redo', 'atlas', 'windows', 'pack'):
        q = sub.add_parser(name); q.add_argument('batch')
        if name == 'windows': q.add_argument('--only'); q.add_argument('--review')
        if name == 'run': q.add_argument('--only'); q.add_argument('--max-credits', type=float); q.add_argument('--jobs', type=int, default=1)
        if name in ('approve', 'redo'): q.add_argument('name'); q.add_argument('stage')
        if name == 'approve': q.add_argument('--yaw', type=float); q.add_argument('--views'); q.add_argument('--allow-skew', action='store_true')
    args = ap.parse_args()
    sys.path.insert(0, HERE)
    b = load_batch(args.batch); os.makedirs(b['work'], exist_ok=True)
    {'status': cmd_status, 'run': cmd_run, 'approve': cmd_approve, 'redo': cmd_redo, 'atlas': cmd_atlas, 'windows': cmd_windows, 'pack': cmd_pack}[args.cmd](b, args)


if __name__ == '__main__':
    main()
