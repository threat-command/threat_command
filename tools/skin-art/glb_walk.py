#!/usr/bin/env python3
"""The walk of a generated walker whose legs were cut at the joints (seg_box_split.py --plan): anims/<key>.glb from the built model, with the leg solver of
the hand-built walkers (glb_handbuilt.py walk_clip), so a foot stays flat on the ground through its stance and the knee and the hock fold.

    glb_walk.py <built model.glb> <anims/key.glb> <key> '{"legs": [{"chain": ["LEG_1_THIGH", "LEG_1_KNEE", "LEG_1_SHIN", "LEG_1"], "phase": 0}, ...],
                 "seconds": 1.2, "frames": 24, "duty": 0.62, "stride": 1.3, "lift": 0.3, ...}'

A batch unit's "walk" (build_units.py); the fields are walk_clip's. A chain is hip, knee, hock, ankle: the first three nodes hold the thigh, the link and the
shin, the last one the foot. The foot takes the plain name LEG_n, since the engine measures the walk's speed on the nodes of that name (stateLogic.ts
isFootNode) and must not find a hip there. A group's mesh is its child <node>_MESH, as bl_unit.py builds it. Not run under -I: it needs numpy and PIL.
"""
import json, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path: sys.path.insert(0, HERE)
from glbread import Glb
import glb_handbuilt as hb


def model_of(path, key):
    """The built model's rig as glb_handbuilt's Model: every node under the root, and each group's points."""
    g = Glb(path); m = hb.Model(key)
    def under(i, up):   # from the root down: Blender writes a child before its parent
        for c in g.nodes[i].get('children', []):
            n = g.nodes[c]; name = n['name']; mesh = {'pos': g.mesh(c)[0]} if 'mesh' in n else None
            if mesh is not None and up is not None and name == f'{up}_MESH': m.nodes[up].mesh = mesh   # its transform is the identity (bl_unit.py parent_keep); the clip file has no meshes
            else: m.add(hb.Node(name, up, n.get('translation', (0, 0, 0)), n.get('rotation', (0, 0, 0, 1)), mesh)); under(c, name)
    under(g.node(key.upper()), None)
    return m


def main():
    src, dst, key, spec = sys.argv[1:5]; print(json.dumps(hb.walk_clip(dst, model_of(src, key), json.loads(spec))))


if __name__ == '__main__': main()
