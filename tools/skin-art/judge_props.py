#!/usr/bin/env python3
"""Judging renders of the built props (bl_prop_judge.py), from a JSON list of shots, one Blender at a time (two at most machine-wide).

    judge_props.py <shots.json>

shots.json: {"unit": "<unit glb>", "unitScale": 4.546, "ground": "<terrain png>", "dir": "<props glb dir>", "out": "<dir>",
             "shots": [{"name": "trees-game", "view": "game", "size": [1054, 640], "unitAt": [-75, 0, 30],
                        "props": [["TreePine_0.glb", -20, 10, 0, "ffffff", zOffset, scale], ...]}]}
Relative paths resolve against the shots file.
"""
import json, os, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
BLENDER = os.environ.get('BLENDER', '/Applications/Blender.app/Contents/MacOS/Blender')


def blenders():
    r = subprocess.run(['pgrep', '-f', 'Blender.app/Contents/MacOS/Blender'], capture_output=True, text=True)
    return len(r.stdout.split())


def main():
    path = os.path.abspath(sys.argv[1]); base = os.path.dirname(path); spec = json.load(open(path))
    rp = lambda p: p if os.path.isabs(p) else os.path.join(base, p)
    out = rp(spec['out']); os.makedirs(out, exist_ok=True)
    only = set(sys.argv[2].split(',')) if len(sys.argv) > 2 else None
    for shot in spec['shots']:
        if only and shot['name'] not in only: continue
        while blenders() >= 2: time.sleep(10)
        ux, uy, uyaw = shot.get('unitAt', [-80, 0, 30])
        args = [os.path.join(out, f'{shot["name"]}.png'), str(shot['size'][0]), str(shot['size'][1]), shot['view'], rp(spec['ground']),
                f'{rp(spec["unit"])}:{spec["unitScale"]}:{ux}:{uy}:{uyaw}']
        for p in shot['props']:
            f, x, y, yaw = p[:4]; tint = p[4] if len(p) > 4 else ''; zoff = f':{p[5]}' if len(p) > 5 else ''; zoff += f':{p[6]}' if len(p) > 6 else ''
            args.append(f'{os.path.join(rp(spec["dir"]), f) if not os.path.isabs(f) else f}:{x}:{y}:{yaw}:{tint}{zoff}')
        env = dict(os.environ, **{k: str(v) for k, v in shot.get('env', {}).items()})
        t0 = time.time()
        r = subprocess.run([BLENDER, '-b', '--factory-startup', '-P', os.path.join(HERE, 'bl_prop_judge.py'), '--', *args], capture_output=True, text=True, env=env, timeout=3600)
        ok = 'JUDGE' in r.stdout and 'Traceback' not in r.stdout + r.stderr
        print(shot['name'], 'ok' if ok else 'FAILED', f'{time.time() - t0:.0f} s', flush=True)
        if not ok: print('\n'.join((r.stdout + r.stderr).splitlines()[-20:]))


if __name__ == '__main__':
    main()
