import json, os, subprocess, sys, time, urllib.error, urllib.request
# usage: TRIPO_API_KEY=... tripo_task.py <outdir> <name> '<json task body>'   (runs one task, saves every output)
#
# Tripo API v3 (v2 retires 2026-11-01). The body may be written either way:
#   v3: {"endpoint": "generation/image-to-model", "input": "<url>", "model": "v3.1-20260211", ...}
#   v2: {"type": "image_to_model", "file": {"url": ...}, "model_version": ...}  -- translated to v3 below, so the
#       bodies in docs/skins/2050/*.md keep working.
# Keys are shared between v2 and v3. Our account is on the international host (openapi.tripo3d.ai); the .com host in
# Tripo's docs rejects the same key. Override with TRIPO_BASE.
out, name, body = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
KEY = os.environ['TRIPO_API_KEY']
BASE = os.environ.get('TRIPO_BASE', 'https://openapi.tripo3d.ai/v3')

ENDPOINT = {   # v2 task type -> v3 endpoint (Tripo's v2-to-v3 migration guide)
    'text_to_model': 'generation/text-to-model', 'image_to_model': 'generation/image-to-model',
    'multiview_to_model': 'generation/multiview-to-model', 'text_to_image': 'generation/text-to-image',
    'generate_image': 'generation/image-to-image', 'generate_multiview_image': 'generation/image-to-multiview',
    'edit_multiview_image': 'generation/edit-multiview', 'refine_model': 'models/refine', 'convert_model': 'models/convert',
    'import_model': 'models/import', 'stylize_model': 'models/stylize', 'texture_model': 'models/texture',
    'animate_prerigcheck': 'animations/rig-check', 'animate_rig': 'animations/rig', 'animate_retarget': 'animations/retarget',
    'mesh_segmentation': 'mesh/segment', 'mesh_completion': 'mesh/complete', 'highpoly_to_lowpoly': 'mesh/decimate',
}

def file_value(f):
    """A v2 file object ({url} / {file_token} / {object}) as a v3 input value."""
    if not f: return ''
    return f.get('url') or f.get('file_token') or f

def to_v3(b):
    if 'endpoint' in b:
        b = dict(b); return b.pop('endpoint'), b
    b = dict(b); t = b.pop('type')
    if 'model_version' in b: b['model'] = b.pop('model_version')
    for k in ('original_model_task_id', 'original_task_id', 'draft_model_task_id'):
        if k in b and t != 'multiview_to_model': b['input'] = b.pop(k)
    if 'file' in b: b['input'] = file_value(b.pop('file'))
    if t == 'multiview_to_model':
        if 'original_task_id' in b: b['inputs'] = [{'task_id': b.pop('original_task_id')}]
        elif 'files' in b: b['inputs'] = [file_value(f) for f in b.pop('files')]   # positional [front, left, back, right]
    b.pop('bake_animation', None)   # removed upstream
    return ENDPOINT[t], b

def req(method, path, b=None):
    r = urllib.request.Request(f'{BASE}/{path}', method=method, data=json.dumps(b).encode() if b is not None else None,
                               headers={'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0'})
    try:
        with urllib.request.urlopen(r, timeout=60) as resp: return json.load(resp)
    except urllib.error.HTTPError as e: return {'http': e.code, 'body': e.read().decode()[:500]}

endpoint, payload = to_v3(body)
# The task id is on disk before anything else, so a run that was cut off is resumed, never paid for twice. A finished or failed task clears it.
OPEN = os.path.join(out, f'{name}-open.json'); t0 = time.time()
if os.path.exists(OPEN):
    was = json.load(open(OPEN)); tid = was['task_id']
    if was['endpoint'] != endpoint or was['body'] != payload: sys.exit(f'{OPEN}: task {tid} is still open for another request; let it finish, or remove the file')
    print('create', endpoint, 'resuming', tid, flush=True)
else:
    r = req('POST', endpoint, payload); print('create', endpoint, json.dumps(r)[:300], flush=True)
    tid = (r.get('data') or {}).get('task_id')
    if not tid: sys.exit(1)
    json.dump({'task_id': tid, 'endpoint': endpoint, 'body': payload}, open(OPEN, 'w'))
d = {}
while time.time() - t0 < 1500:
    time.sleep(5); d = (req('GET', f'tasks/{tid}').get('data') or {})
    if d.get('status') in ('success', 'failed', 'cancelled', 'banned', 'expired', 'unknown'): break
if d.get('status') not in ('success', 'failed', 'cancelled', 'banned', 'expired', 'unknown'):
    print('task', tid, 'still', d.get('status'), 'after', int(time.time() - t0), 's: run the same command again to resume it', flush=True); sys.exit(2)
print('task', tid, 'status', d.get('status'), 'secs', int(time.time() - t0), 'consumed', d.get('credits_consumed', d.get('consumed_credit')),
      *(('error', d.get('error_code'), d.get('error_message')) if d.get('status') == 'failed' else ()), flush=True)
json.dump(d, open(os.path.join(out, f'{name}-task.json'), 'w'), indent=1)

def urls(o, prefix=''):   # every URL in the output, however deeply nested (multiview views, extra meshes)
    if isinstance(o, dict):
        for k, v in o.items(): yield from urls(v, f'{prefix}{k}' if not prefix else f'{prefix}-{k}')
    elif isinstance(o, list):
        for i, v in enumerate(o): yield from urls(v, f'{prefix}{i}')
    elif isinstance(o, str) and o.startswith('http'):
        yield prefix, o
output = d.get('output') or {}
if len(output) == 1 and isinstance(next(iter(output.values())), dict): output = next(iter(output.values()))   # multiview nests its views
for k, v in urls(output):   # download at once: v3 output URLs expire after about 5 minutes
    ext = os.path.splitext(v.split('?')[0])[1] or '.bin'
    k = k.removesuffix('_url')
    dst = os.path.join(out, f'{name}-{k}{ext}')
    subprocess.run(['curl', '-sS', '-L', '--max-time', '600', '-A', 'Mozilla/5.0', '-o', dst, v], check=False)
    print('saved', k, os.path.getsize(dst) // 1024 if os.path.exists(dst) else 'MISSING', 'KB', flush=True)
for k, v in output.items():
    if not (isinstance(v, str) and v.startswith('http')) and not isinstance(v, (dict, list)):
        print('output', k, json.dumps(v)[:300])
os.remove(OPEN)
