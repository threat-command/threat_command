#!/usr/bin/env python3
"""The walk of a walker whose legs are one piece each (a rigid leg on a hip node LEG_n): puts a new <key>.walk into its clip file, made from the built model.

    glb_stride.py <built model.glb> <clip file.glb> <key> '{"legs": {"LEG_1": 0, "LEG_2": 0.5, ...}, "seconds": 0.3, "stride": 1.1, "lift": 0.25, "duty": 0.55}' [--out file.glb]

`legs` gives each leg its place in the cycle (0..1). `stride` is how far a foot goes back over the ground while it stands, `lift` how high it is carried forward, both in metres (model units);
`duty` is the share of the cycle a foot stands and `seconds` the length of one cycle: the unit's own speed is stride / duty / seconds. Optional: "sink" and "bob" (metres) lower and rock the
hull, "centre": {"LEG_n": metres} moves a leg's standing stretch forward of (or, negative, behind) where the foot rests.

A leg with no knee cannot bend, so each foot is aimed instead: the whole leg turns about its hip onto the line from the hip to where the foot must be, and slides along itself, at the hip,
by what that line is longer or shorter than the leg. That keeps a standing foot at one speed along a straight line on the ground whichever way the leg splays, where `walk_pose`'s fixed swing
about the lateral axis only rolled a splayed leg about its own length. Units and settings: whole-leg-walks.json; build_units.py `walk` runs it. Every other clip in the file, and every track of
the walk that is not a leg's (the Audit's lens ring), is kept.
"""
import json, math, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path: sys.path.insert(0, HERE)
from glbread import Glb, NCOMP
import glb_handbuilt as hb
from glb_walk import model_of

SOLE = 0.04   # the sole: every point of the leg within this share of the leg's height above its lowest


def shortest_turn(a, b):
    """The smallest rotation (3 x 3) that turns direction `a` onto direction `b`."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); c = float(a @ b); v = np.cross(a, b); K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)


class WholeLeg:
    def __init__(s, model, name, phase, centre=0.0):
        s.name, s.phase, s.centre = name, phase, centre; s.R0, s.hip = model.world(name)
        mesh = f'{name}_MESH'; s.points = (model.corners(name) if model.nodes[name].mesh else model.corners(mesh)) - s.hip
        low = s.points[:, 2].min(); s.low = low + s.hip[2]; near = s.points[s.points[:, 2] < low + SOLE * -low]; s.foot = near.mean(0); s.length = float(np.linalg.norm(s.foot))

    def pose(s, x, up, shift, out=0.0):
        """The turn and slide of the leg (hull axes, about the hip) that stand its sole `x` ahead of where it rests, `up` off the ground, with the hull moved by `shift`. `out` (0..1) lets a
        lifted foot swing wide by up to its lift, so a splayed leg keeps its length."""
        v = s.foot + np.array([x, 0, up]) - shift
        if out > 0:
            free = s.length ** 2 - v[0] ** 2 - v[2] ** 2; y = abs(v[1]); wide = min(max(math.sqrt(max(free, 0)), y), y + up); v[1] = math.copysign(y + out * (wide - y), s.foot[1])
        R = shortest_turn(s.foot, v); slide = v - R @ s.foot
        slide[2] += s.low + up - (s.hip[2] + shift[2] + float((s.points @ R.T)[:, 2].min()) + slide[2])   # the lowest point of the turned foot, not its middle, meets the ground
        return R, slide

    def at(s, t, w):
        """Forward place (metres from the rest foot) and lift of the foot at `t` of the cycle, and how far through its swing it is (0 on the ground)."""
        duty, S = w['duty'], w['stride']; u = (t - s.phase) % 1.0
        if u < duty: return s.centre + S / 2 - S * u / duty, 0.0, 0.0
        k = (u - duty) / (1 - duty); m = -S * (1 - duty) / duty; k2, k3 = k * k, k ** 3   # leaves and lands at the ground's own speed, as glb_handbuilt.gait does
        x = (2 * k3 - 3 * k2 + 1) * -S / 2 + (k3 - 2 * k2 + k) * m + (3 * k2 - 2 * k3) * S / 2 + (k3 - k2) * m
        return s.centre + x, w['lift'] * math.sin(math.pi * k) ** 2, math.sin(math.pi * k)


def hull_shift(w, t):
    """The hull's sink and its bob at `t`: two dips a cycle, lowest as each set of legs takes the weight."""
    first = min(w['legs'].values()) + w['duty'] / 2
    return np.array([0, 0, -w.get('sink', 0) + w.get('bob', 0) * math.cos(4 * math.pi * (t - first))])


def stride_poses(model, w):
    """[{leg: (turn, slide)}] and the hull's shifts over the cycle, one per key, the last equal to the first; and the furthest a leg slides out of and into its hip, as shares of its length."""
    legs = [WholeLeg(model, n, p, w.get('centre', {}).get(n, 0.0)) for n, p in w['legs'].items()]; n = w.get('frames', 24); out, shifts = [], []; ends = [0.0, 0.0]
    for i in range(n + 1):
        t = (i % n) / n; shift = hull_shift(w, t); row = {}
        for leg in legs:
            x, up, swing = leg.at(t, w); R, slide = leg.pose(x, up, shift, swing); row[leg.name] = (R, slide); a = float(slide @ (R @ leg.foot)) / leg.length ** 2; ends = [max(ends[0], a), min(ends[1], a)]
        out.append(row); shifts.append(shift)
    return legs, out, shifts, ends


def put_walk(path, out, key, model, w):
    """Writes <key>.walk's leg tracks into the clip file `path` (saved as `out`), keeping its other clips and the walk's other tracks, which run at the new cycle's pace."""
    g = Glb(path); T = w['seconds']; legs, poses, shifts, ends = stride_poses(model, w); n = len(poses) - 1; walk = f'{key}.walk'
    wr = hb.Writer(key); wr.j.update({k: v for k, v in g.json.items() if k in ('asset', 'nodes', 'scenes', 'scene', 'extensionsUsed')}); ids = {nd['name']: i for i, nd in enumerate(g.nodes)}
    if 'HULL' not in ids: ids['HULL'] = len(wr.j['nodes']); wr.j['nodes'].append({'name': 'HULL'}); wr.j['scenes'][0]['nodes'].append(ids['HULL'])   # the engine finds a track's node by name alone
    comps = {5126: 5126, 5125: 5125, 5123: 5123}; anims = []
    def kept(ai, scale=1.0):
        a = g.json['accessors'][ai]; return wr.accessor(g.accessor(ai) * scale if scale != 1.0 else g.accessor(ai), a['type'], comps[a['componentType']], bounds='min' in a)
    for an in g.json.get('animations', []):
        mine = an['name'] == walk; samplers, channels = [], []
        long = max(float(g.accessor(s['input']).max()) for s in an['samplers'])
        for ch in an['channels']:
            if mine and (g.nodes[ch['target']['node']]['name'] in w['legs'] or g.nodes[ch['target']['node']]['name'] == 'HULL'): continue
            s = an['samplers'][ch['sampler']]; samplers.append({'input': kept(s['input'], T / long if mine else 1.0), 'output': kept(s['output']), 'interpolation': s.get('interpolation', 'LINEAR')})
            channels.append({'sampler': len(samplers) - 1, 'target': ch['target']})
        if mine:
            clock = wr.accessor(np.linspace(0, T, n + 1), 'SCALAR', bounds=True)
            def track(node, path_, a, kind): samplers.append({'input': clock, 'output': wr.accessor(np.array(a), kind), 'interpolation': 'LINEAR'}); channels.append({'sampler': len(samplers) - 1, 'target': {'node': ids[node], 'path': path_}})
            if w.get('sink') or w.get('bob'):
                up = model.nodes['HULL'].parent; Rp = model.world(up)[0] if up else np.eye(3); track('HULL', 'translation', [model.nodes['HULL'].t + Rp.T @ sh for sh in shifts], 'VEC3')
            for leg in legs:
                P = model.world(model.nodes[leg.name].parent)[0]; q = [hb.q_of(P.T @ row[leg.name][0] @ leg.R0) for row in poses]
                for i in range(1, len(q)):
                    if np.dot(q[i], q[i - 1]) < 0: q[i] = -q[i]
                track(leg.name, 'rotation', q, 'VEC4'); track(leg.name, 'translation', [model.nodes[leg.name].t + P.T @ row[leg.name][1] for row in poses], 'VEC3')
        anims.append({**{k: v for k, v in an.items() if k not in ('samplers', 'channels')}, 'samplers': samplers, 'channels': channels})
    if walk not in [a['name'] for a in anims]: raise SystemExit(f'{path} has no clip {walk}')
    wr.j['animations'] = anims; wr.save(out)
    return {'clip': walk, 'metresPerSecond': round(w['stride'] / w['duty'] / T, 3), 'legLongerBy': round(ends[0], 3), 'legShorterBy': round(-ends[1], 3)}


def main():
    a = [x for x in sys.argv[1:] if not x.startswith('--')]; out = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else a[1]
    if '--out' in sys.argv: a.remove(out)
    print(json.dumps(put_walk(a[1], out, a[2], model_of(a[0], a[2]), json.loads(a[3]))))


if __name__ == '__main__': main()
