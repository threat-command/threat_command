"""A small GLB reader for tests and checks (numpy only): nodes, world transforms, accessors, mesh geometry in node space."""
import json, struct
import numpy as np

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


class Glb:
    def __init__(self, path):
        with open(path, 'rb') as f: d = f.read()
        assert d[:4] == b'glTF', path
        jl = struct.unpack('<I', d[12:16])[0]
        self.json = json.loads(d[20:20 + jl]); self.bin = d[20 + jl + 8:]
        self.nodes = self.json['nodes']
        self.parent = {c: i for i, n in enumerate(self.nodes) for c in n.get('children', [])}

    def node(self, name):
        for i, n in enumerate(self.nodes):
            if n.get('name') == name: return i
        raise KeyError(name)

    def has(self, name):
        return any(n.get('name') == name for n in self.nodes)

    def local(self, i):
        n = self.nodes[i]; m = np.eye(4)
        if 'matrix' in n: return np.array(n['matrix']).reshape(4, 4).T
        s = n.get('scale', [1, 1, 1]); x, y, z, w = n.get('rotation', [0, 0, 0, 1]); t = n.get('translation', [0, 0, 0])
        R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        m[:3, :3] = R * np.array(s)[None, :]; m[:3, 3] = t
        return m

    def world(self, i):
        m = self.local(i)
        while i in self.parent:
            i = self.parent[i]; m = self.local(i) @ m
        return m

    def accessor(self, ai):
        a = self.json['accessors'][ai]; bv = self.json['bufferViews'][a['bufferView']]
        n = NCOMP[a['type']]; dt = COMP[a['componentType']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride')
        item = n * np.dtype(dt).itemsize
        if stride and stride != item:
            raw = np.frombuffer(self.bin, np.uint8, count=a['count'] * stride, offset=off).reshape(a['count'], stride)[:, :item].copy()
            arr = raw.view(dt)
        else:
            arr = np.frombuffer(self.bin, dt, count=a['count'] * n, offset=off)
        return arr.reshape(a['count'], n) if n > 1 else arr

    def mesh(self, node_index):
        """(positions (N,3), triangle indices (T,3), uv0 (N,2) or None, material index) of a node's mesh, positions in the node's own space."""
        m = self.json['meshes'][self.nodes[node_index]['mesh']]
        pos, tri, uv, mat, base = [], [], [], None, 0
        for p in m['primitives']:
            P = self.accessor(p['attributes']['POSITION']).astype(np.float64); pos.append(P)
            idx = self.accessor(p['indices']).astype(np.int64) if 'indices' in p else np.arange(len(P))
            tri.append(idx.reshape(-1, 3) + base); base += len(P)
            uv.append(self.accessor(p['attributes']['TEXCOORD_0']).astype(np.float64) if 'TEXCOORD_0' in p['attributes'] else None)
            mat = p.get('material', mat)
        U = np.concatenate(uv) if all(u is not None for u in uv) else None
        return np.concatenate(pos), np.concatenate(tri), U, mat

    def extras(self, node_index):
        return (self.nodes[node_index].get('extras') or {})

    def descendants(self, i):
        out = []
        for c in self.nodes[i].get('children', []): out += [c] + self.descendants(c)
        return out
