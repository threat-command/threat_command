import json, os, subprocess, sys, time, urllib.error, urllib.request
# usage: FAL_KEY=... rodin_task.py <outdir> <name> <json input or @file.json>   (fal.ai queue API, Hyper3D Rodin v2; runs one request, saves every output)
# Cost on fal: $0.40 per generation; "addons": "HighPack" adds $0.80 (v2.5) or triples it (v2).
out, name, body = sys.argv[1], sys.argv[2], sys.argv[3]   # body: JSON, or @file.json (data-URI images are too big for argv)
body = json.load(open(body[1:])) if body.startswith('@') else json.loads(body)
KEY = os.environ['FAL_KEY']; APP = os.environ.get('RODIN_APP', 'fal-ai/hyper3d/rodin/v2.5')   # v2.5 takes `image_urls`; v2 took `input_image_urls`
def req(method, url, b=None):
    r = urllib.request.Request(url, method=method, data=json.dumps(b).encode() if b is not None else None,
                               headers={'Authorization': 'Key ' + KEY, 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0'})
    try:
        with urllib.request.urlopen(r, timeout=60) as resp: return json.load(resp)
    except urllib.error.HTTPError as e: return {'http': e.code, 'body': e.read().decode()[:800]}
t0 = time.time(); r = req('POST', f'https://queue.fal.run/{APP}', body); print('submit', json.dumps(r)[:400], flush=True)
status_url, response_url = r.get('status_url'), r.get('response_url')
if not status_url: sys.exit(1)
s = {}
while time.time() - t0 < 1800:
    time.sleep(10); s = req('GET', status_url)
    if s.get('status') == 'COMPLETED' or 'http' in s: break
print('status', s.get('status'), 'secs', int(time.time() - t0), flush=True)
d = req('GET', response_url)
json.dump(d, open(os.path.join(out, f'{name}-result.json'), 'w'), indent=1)
files = []
if isinstance(d.get('model_mesh'), dict): files.append(('model', d['model_mesh']))
for i, f in enumerate(d.get('model_meshes') or []): files.append((f'extra{i}', f))
for i, f in enumerate(d.get('textures') or []): files.append((f'tex{i}', f))
for k, f in files:
    url = f.get('url', '')
    fn = f.get('file_name') or os.path.basename(url.split('?')[0]) or k
    dst = os.path.join(out, f'{name}-{k}-{fn}')
    subprocess.run(['curl', '-sS', '-L', '--max-time', '600', '-A', 'Mozilla/5.0', '-o', dst, url], check=False)
    print('saved', k, fn, os.path.getsize(dst) // 1024 if os.path.exists(dst) else 'MISSING', 'KB', flush=True)
if not files: print('no files in response', json.dumps(d)[:800]); sys.exit(1)
