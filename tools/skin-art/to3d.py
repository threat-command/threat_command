import json, subprocess, re, sys, os, time, concurrent.futures as cf
# usage: to3d.py <outdir> <slug=url> ...
outdir = sys.argv[1]; items = [a.split('=', 1) for a in sys.argv[2:]]
RC = os.path.expanduser('~/.buzz/scripts/relay-call.sh')
MODELS = {
 'trellis2': ('microsoft/trellis-2', {"pipeline_type": "1024_cascade", "texture_size": "2048", "decimation_target": 30000}),
 'trellis2hq': ('microsoft/trellis-2', {"pipeline_type": "1536_cascade", "texture_size": "4096", "decimation_target": 60000}),
 'trellis2lo_hull': ('microsoft/trellis-2', {"pipeline_type": "1536_cascade", "texture_size": "2048", "decimation_target": 10000}),
 'trellis2lo_turret': ('microsoft/trellis-2', {"pipeline_type": "1536_cascade", "texture_size": "2048", "decimation_target": 10000}),
 'trellis2mid': ('microsoft/trellis-2', {"pipeline_type": "1536_cascade", "texture_size": "4096", "decimation_target": 25000}),
 'hunyuanhq': ('tencent/hunyuan3d-2-1', {"generate_texture": "true", "remove_background": "true", "max_facenum": 60000, "texture_resolution": 4096, "octree_resolution": 384, "max_num_view": 8}),
 'pixalhq': ('tencentarc/pixal3d', {"pipeline_type": "1536_cascade", "texture_size": "4096", "decimation_target": 60000}),
 'hunyuan21': ('tencent/hunyuan3d-2-1', {"generate_texture": "true", "remove_background": "true", "max_facenum": 30000}),
 'pixal3d': ('tencentarc/pixal3d', {"pipeline_type": "1024_cascade", "texture_size": "2048", "decimation_target": 30000}),
}
def call(tool, args):
    r = subprocess.run([RC, tool, json.dumps(args)], capture_output=True, text=True, timeout=240)
    return r.stdout
def run(job):
    slug, url, key = job
    model, params = MODELS[key]
    if os.environ.get("SEED"): params = {**params, "seed": os.environ["SEED"]}
    out = ''
    for attempt in range(6):
        out = call('/misc/wiro/run_model', {"model": model, "params": {"inputImage": [url], **params}, "wait": False})
        tid = re.findall(r'Task ID:\*\*\s*`?(\d+)', out) or re.findall(r'"taskid"\s*:\s*"?(\d+)', out) or re.findall(r'[Tt]ask[ _-]?[Ii][Dd][^0-9]{0,12}(\d{6,})', out)
        if tid: break
        time.sleep(30 if 'concurrent task limit' in out else 5)
    if not tid: return slug, key, 'FAIL start', out[-300:]
    t0 = time.time()
    while time.time() - t0 < 1500:
        st = call('/misc/wiro/get_task', {"taskid": tid[0], "wait_seconds": 30})
        files = re.findall(r'https://cdn1\.wiro\.ai/[^)\s"\\]+\.glb', st)
        # Some models (Pixal3D) return a textured and an untextured mesh; take the textured one.
        files = sorted(set(files), key=lambda u: 'untextured' in u)
        if files:
            dst = os.path.join(outdir, f'{slug}-{key}' + (f'-s{os.environ["SEED"]}' if os.environ.get('SEED') else '') + '.glb')
            subprocess.run(['curl', '-sS', '--max-time', '300', '-A', 'Mozilla/5.0', '-o', dst, files[0]], timeout=320)
            cost = re.findall(r'Cost:\*\* \$([0-9.]+)', st)
            return slug, key, 'ok', f"{int(time.time()-t0)}s ${cost[0][:5] if cost else '?'} {os.path.getsize(dst)//1024}KB"
        if re.search(r'Status:\*\*\s*task_(cancel|error|fail)', st) or 'Result:** Fail' in st:
            return slug, key, 'FAIL run', st[-400:]
    return slug, key, 'TIMEOUT', tid[0]
jobs = [(s, u, k) for s, u in items for k in (os.environ.get('ONLY_MODELS', ','.join(MODELS)).split(','))]
with cf.ThreadPoolExecutor(int(os.environ.get('WORKERS', '3'))) as ex:
    for res in ex.map(run, jobs): print(*res, flush=True)
