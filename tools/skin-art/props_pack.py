"""The family atlases and the u2050-props pack (docs/plans/map-props-art.md section 0), from what bl_prop.py built.

    atlas(batch)   for each family: pack the props' sheets into texture pages (colour, normal, ORM; 2048 a side at most), move every variant's
                   UVs into its sheet's place, and write each variant as a glb that embeds its page (<build>/final/...)
    pack(batch)    the u2050-props pack the ship step takes: pack.json, props.json (gen.prop-pack/0) and the glbs

A sheet is the unit of packing: a prop's own texture sheet holds every region its variants use, so adding a prop to a family adds one
rectangle. Sheets go on a 64-texel grid, tallest first at the first free place, into as few pages as hold them; each page is the smallest
power of two that holds its sheets. A family that needs more than one page (the village) gets a material per page, `prop:<family>#<n>`.
Plain Python (numpy, Pillow), no Blender. Run through build_props.py.
"""
import json, math, os, shutil, struct
import numpy as np
from PIL import Image

GUTTER = 0   # each sheet pads its own islands (bake margins, card insets), so sheets pack edge to edge and power-of-two sheets fill the atlas
ALPHA_CUTOFF = 0.33   # with the thickened card coverage (bl_prop.make_card), the crown holds its mass in the mips


def pow2(n):
    return 1 << max(0, int(math.ceil(math.log2(max(1, n)))))


CELL = 64   # sheets are placed on a 64-texel grid: every sheet starts on a 64 boundary, so its mips stay its own down to 64 x 64


def grid_pack(rects, W, H):
    """rects: [(key, w, h)] -> {key: (x, y)} or None: each sheet (tallest first, then widest, then key) at the first free grid position scanning
    rows top-down then left to right, in a W x H atlas."""
    cw, ch = W // CELL, H // CELL
    used = np.zeros((ch, cw), bool); place = {}
    for key, w, h in sorted(rects, key=lambda r: (-r[2], -r[1], r[0])):
        gw, gh = -(-(w + 2 * GUTTER) // CELL), -(-(h + 2 * GUTTER) // CELL)
        if gw > cw or gh > ch: return None
        spot = None
        for gy in range(ch - gh + 1):
            for gx in range(cw - gw + 1):
                if not used[gy:gy + gh, gx:gx + gw].any(): spot = (gx, gy); break
            if spot: break
        if spot is None: return None
        used[spot[1]:spot[1] + gh, spot[0]:spot[0] + gw] = True
        place[key] = (spot[0] * CELL + GUTTER, spot[1] * CELL + GUTTER)
    return place


def smallest_pack(rects, max_size):
    """(place, (W, H)) in the smallest power-of-two atlas (least area, then squarest, then narrower) of at most max_size a side, or None."""
    sizes = [1 << k for k in range(int(math.log2(CELL)), int(math.log2(max_size)) + 1)]
    for W, H in sorted(((w, h) for w in sizes for h in sizes), key=lambda s: (s[0] * s[1], abs(math.log2(s[0] / s[1])), s[0])):
        place = grid_pack(rects, W, H)
        if place is not None: return place, (W, H)
    return None


def pack_pages(rects, max_size):
    """rects: [(key, w, h)] -> [(place, (W, H))]: the fewest pages of at most max_size a side that hold the sheets. Sheets go to the first page
    that still takes them (biggest first); every page then shrinks to its smallest power-of-two size. Raises for a sheet bigger than a page."""
    pages = []
    for r in sorted(rects, key=lambda r: (-r[1] * r[2], -r[2], r[0])):
        if r[1] + 2 * GUTTER > max_size or r[2] + 2 * GUTTER > max_size: raise ValueError(f'sheet {r[0]} ({r[1]} x {r[2]}) is bigger than a {max_size} page')
        for pg in pages:
            if grid_pack(pg + [r], max_size, max_size) is not None: pg.append(r); break
        else: pages.append([r])
    return [smallest_pack(pg, max_size) for pg in pages]


def page_name(family, page):
    """The material and image name of a family's page: `village` for the first page, `village#1` for the second and so on."""
    return family if page == 0 else f'{family}#{page}'


def blit(dst, src, x, y):
    """Copies src into dst at (x, y) and extrudes its edges GUTTER texels outwards."""
    h, w = src.shape[:2]
    dst[y:y + h, x:x + w] = src
    if not GUTTER: return
    dst[y - GUTTER:y, x:x + w] = src[:1]; dst[y + h:y + h + GUTTER, x:x + w] = src[-1:]
    dst[y - GUTTER:y + h + GUTTER, x - GUTTER:x] = dst[y - GUTTER:y + h + GUTTER, x:x + 1]
    dst[y - GUTTER:y + h + GUTTER, x + w:x + w + GUTTER] = dst[y - GUTTER:y + h + GUTTER, x + w - 1:x + w]


def read_png(path, channels):
    im = Image.open(path); im = im.convert('RGBA' if channels == 4 else 'RGB')
    return np.asarray(im, dtype=np.uint8)


def load_mesh(path):
    z = np.load(path)
    meta = json.loads(bytes(z['meta']).decode())
    parts = []
    for k, m in enumerate(meta['parts']):
        parts.append(dict(m, pos=z[f'p{k}_pos'], nrm=z[f'p{k}_nrm'], uv=z[f'p{k}_uv'], col=z[f'p{k}_col'], idx=z[f'p{k}_idx']))
    return parts


# ── the contract's checks on a built mesh ───────────────────────────────────────────────────────────────────────────

def fence_joint(parts, length=40.0, reach=1.0):
    """None when a fence segment's ends meet cleanly when chained every `length` along Z (map-props-art.md 2): it spans -length/2 .. +length/2 within
    `reach`, and what stands at its +Z end, moved back one segment, lies inside what stands at its -Z end (the next segment's start post covers the
    end post: one post at a joint, no gap and no coplanar faces). Otherwise the reason."""
    pos = np.concatenate([p['pos'] for p in parts], 0)
    z0, z1 = float(pos[:, 2].min()), float(pos[:, 2].max())
    if abs(z0 + length / 2) > reach or abs(z1 - length / 2) > reach: return f'spans z {z0:.2f} .. {z1:.2f}, not -{length / 2:g} .. {length / 2:g}'
    start = pos[pos[:, 2] < -length / 2 + reach]; end = pos[pos[:, 2] > length / 2 - reach] - np.array([0, 0, length], np.float32)
    lo, hi = start.min(0), start.max(0)
    inside = np.all((end >= lo - 1e-4) & (end <= hi + 1e-4), axis=1)
    if not inside.all(): return f'{int((~inside).sum())} end vertices stand outside the next segment\'s start post'
    # rails that end exactly on the joint meet the next segment's rails edge to edge, which is clean; a post at the end as big as the start post is not
    post = end[np.abs(end[:, 2] + length / 2) > 1e-3]; first = start[np.abs(start[:, 2] + length / 2) > 1e-3]
    if len(post) and len(first) and np.allclose(post.min(0)[[0, 2]], first.min(0)[[0, 2]], atol=1e-3) and np.allclose(post.max(0)[[0, 2]], first.max(0)[[0, 2]], atol=1e-3):
        return 'the end post is as big as the start post: two posts with coplanar faces at every joint'
    return None


def refit(parts, bounds, yaw=0, sink=0.0):
    """Another prop's built parts fitted to new visual bounds (map-props-art.md 2, a building's wreck from an existing wreck's mesh): turned `yaw`
    degrees about +Y (a multiple of 90, so a heap whose long side ran along Z can lie along X), each horizontal axis scaled on its own to fill
    bounds = [x, z, height], the height scaled by the mean of the two and never past bounds[2], centred on the origin with the lowest point at
    -sink. UVs and colours are kept: the parts still index the source's sheet. Normals follow the inverse transpose of the scale."""
    q = int(round(yaw / 90)) % 4
    c, s = [(1, 0), (0, 1), (-1, 0), (0, -1)][q]
    rot = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], np.float32)   # about +Y: +Z turns to +X at a quarter turn
    pos = [p['pos'] @ rot.T for p in parts]
    allp = np.concatenate(pos, 0)
    lo, hi = allp.min(0), allp.max(0); ext = np.maximum(hi - lo, 1e-6)
    sx, sz = bounds[0] / ext[0], bounds[1] / ext[2]
    sy = min((sx * sz) ** 0.5, bounds[2] / ext[1])
    scale = np.array([sx, sy, sz], np.float32)
    centre = np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2], np.float32)
    out = []
    for p, ps in zip(parts, pos):
        n = (p['nrm'] @ rot.T) / scale
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        out.append(dict(p, pos=((ps - centre) * scale - np.array([0, sink, 0], np.float32)).astype(np.float32), nrm=n.astype(np.float32)))
    return out


def save_mesh(path, parts):
    """Parts as bl_prop.write_mesh writes them (an .npz: p<k>_pos, _nrm, _uv, _col, _idx and the JSON meta). Returns the build.json mesh entry."""
    arrs = {}; meta = []
    for k, p in enumerate(parts):
        arrs.update({f'p{k}_pos': p['pos'], f'p{k}_nrm': p['nrm'], f'p{k}_uv': p['uv'], f'p{k}_col': p['col'], f'p{k}_idx': p['idx']})
        meta.append({'name': p['name'], 'alpha': bool(p['alpha']), 'tris': int(len(p['idx'])), 'verts': int(len(p['pos']))})
    arrs['meta'] = np.frombuffer(json.dumps({'parts': meta}).encode(), dtype=np.uint8)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    np.savez_compressed(path, **arrs)
    allp = np.concatenate([p['pos'] for p in parts], 0)
    return {'file': os.path.basename(path)[:-4], 'tris': sum(m['tris'] for m in meta), 'min': allp.min(0).tolist(), 'max': allp.max(0).tolist(), 'parts': meta}


def contract_issues(p, mesh, parts):
    """What does not fit the contract in one built mesh: triangles over the class budget, visual bounds past the template's, a fence that does not chain."""
    out = []
    lo, hi = p.get('budget', [0, 1 << 30]) if not mesh['file'].endswith('_far') else (0, p.get('far', {}).get('budget', 1 << 30))
    if mesh['tris'] > hi * 1.02: out.append(f'{mesh["file"]}: {mesh["tris"]} triangles, budget {hi}')
    if 'bounds' in p and not mesh['file'].endswith('_far'):
        bx, bz, bh = p['bounds'][0], p['bounds'][1], p['bounds'][2]
        mn, mx = mesh['min'], mesh['max']
        if mx[0] - mn[0] > bx * 1.05 or mx[2] - mn[2] > bz * 1.05: out.append(f'{mesh["file"]}: {mx[0] - mn[0]:.1f} x {mx[2] - mn[2]:.1f} over the bounds {bx} x {bz}')
        if mx[1] > bh * 1.1: out.append(f'{mesh["file"]}: {mx[1]:.1f} tall, bounds {bh}')
    if p.get('class') == 'fence':
        why = fence_joint(parts)
        if why: out.append(f'{mesh["file"]}: {why}')
    return out


# ── glb ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

def png_bytes(arr):
    import io
    b = io.BytesIO(); Image.fromarray(arr).save(b, format='PNG', optimize=False, compress_level=6); return b.getvalue()


def write_glb(path, parts, family, images, extras, page=0):
    """One glb: a node and mesh per part, one opaque and one alpha-tested material sharing the family page's images (colour, ORM, normal). The
    material is `prop:<family>` on a family's first page and `prop:<family>#<page>` on the others: the provider loads one material set per name."""
    bin_ = bytearray(); views = []; accessors = []

    def view(data, target=None):
        while len(bin_) % 4: bin_.append(0)
        off = len(bin_); bin_.extend(data)
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target: v['target'] = target
        views.append(v); return len(views) - 1

    def acc(arr, typ, comp, target, minmax=False, normalized=False):
        a = {'bufferView': view(arr.tobytes(), target), 'componentType': comp, 'count': int(arr.shape[0]), 'type': typ}
        if minmax: a['min'] = arr.min(0).astype(float).tolist(); a['max'] = arr.max(0).astype(float).tolist()
        if normalized: a['normalized'] = True
        accessors.append(a); return len(accessors) - 1

    img_idx = {}
    gl_images = []; gl_textures = []
    for key in ('color', 'orm', 'normal'):
        img_idx[key] = len(gl_textures)
        gl_images.append({'bufferView': view(images[key]), 'mimeType': 'image/png', 'name': f'{page_name(family, page)}_{key}'})
        gl_textures.append({'source': len(gl_images) - 1, 'sampler': 0})
    def material(alpha):
        m = {'name': f'prop:{page_name(family, page)}' + (':cards' if alpha else ''),
             'pbrMetallicRoughness': {'baseColorTexture': {'index': img_idx['color']}, 'metallicRoughnessTexture': {'index': img_idx['orm']},
                                      'metallicFactor': 1.0, 'roughnessFactor': 1.0},
             'normalTexture': {'index': img_idx['normal']}, 'occlusionTexture': {'index': img_idx['orm']},
             'extras': {'gen': {'family': family, 'page': page, 'alphaTest': alpha}}}
        if alpha: m.update({'alphaMode': 'MASK', 'alphaCutoff': ALPHA_CUTOFF, 'doubleSided': True})
        return m
    materials = [material(False), material(True)]
    nodes = []; meshes = []
    for p in parts:
        n = len(p['pos'])
        idx = p['idx'].astype(np.uint16 if n < 65536 else np.uint32).ravel()
        prim = {'attributes': {'POSITION': acc(p['pos'].astype(np.float32), 'VEC3', 5126, 34962, minmax=True),
                               'NORMAL': acc(p['nrm'].astype(np.float32), 'VEC3', 5126, 34962),
                               'TEXCOORD_0': acc(p['uv'].astype(np.float32), 'VEC2', 5126, 34962),
                               'COLOR_0': acc(p['col'].astype(np.float32), 'VEC3', 5126, 34962)},
                'indices': acc(idx, 'SCALAR', 5123 if idx.dtype == np.uint16 else 5125, 34963),
                'material': 1 if p['alpha'] else 0, 'mode': 4}
        meshes.append({'name': p['name'], 'primitives': [prim]})
        nodes.append({'name': p['name'], 'mesh': len(meshes) - 1})
    gltf = {'asset': {'version': '2.0', 'generator': 'threat_command tools/skin-art/props_pack.py'},
            'scene': 0, 'scenes': [{'name': extras.get('file', 'prop'), 'nodes': list(range(len(nodes))), 'extras': {'gen': extras}}],
            'nodes': nodes, 'meshes': meshes, 'materials': materials, 'textures': gl_textures, 'images': gl_images,
            'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
            'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(bin_)}]}
    js = json.dumps(gltf, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    while len(bin_) % 4: bin_.append(0)
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f: f.write(out)
    return len(out)


# ── the steps ───────────────────────────────────────────────────────────────────────────────────────────────────────

def final_dir(b): return os.path.join(b['build'], 'final')


def atlas(b, log=print):
    """Every family's texture pages and every variant's glb. Returns the report written to <build>/final/atlas.json."""
    report = {'families': {}, 'files': {}}
    stale = os.path.join(final_dir(b), 'textures', 'prop')
    if os.path.isdir(stale): shutil.rmtree(stale)   # the window masks of an earlier bake: the glbs below are new, `build_props.py windows` makes them again
    for fam, spec in b['families'].items():
        # a prop with a sheet of its own is packed; one without (a refitted wreck) only ships meshes whose UVs index another prop's sheet
        props = [p for p in b['props'] if p['family'] == fam and os.path.exists(os.path.join(b['build'], p['slug'], 'build.json'))]
        sheeted = [p for p in props if os.path.exists(os.path.join(b['build'], p['slug'], 'sheet.json'))]
        if not sheeted: continue
        sheets = {p['slug']: json.load(open(os.path.join(b['build'], p['slug'], 'sheet.json'))) for p in sheeted}
        pages = pack_pages([(slug, s['size'][0], s['size'][1]) for slug, s in sheets.items()], spec.get('max', 2048))
        where = {}; page_images = []
        report['families'][fam] = {'pages': []}
        for pg, (place, (W, H)) in enumerate(pages):
            alpha = any(sheets[slug].get('alpha') for slug in place)
            col = np.zeros((H, W, 4), np.uint8); col[..., 3] = 0 if alpha else 255
            nrm = np.zeros((H, W, 3), np.uint8); nrm[...] = (128, 128, 255)
            orm = np.zeros((H, W, 3), np.uint8); orm[...] = (255, 200, 0)
            for slug, (x, y) in place.items():
                d = os.path.join(b['build'], slug)
                blit(col, read_png(os.path.join(d, 'sheet_color.png'), 4), x, y)
                blit(nrm, read_png(os.path.join(d, 'sheet_normal.png'), 3), x, y)
                blit(orm, read_png(os.path.join(d, 'sheet_orm.png'), 3), x, y)
                where[slug] = (pg, x, y, W, H)
            images = {'color': png_bytes(col if alpha else col[..., :3]), 'normal': png_bytes(nrm), 'orm': png_bytes(orm)}
            page_images.append(images)
            fd = os.path.join(final_dir(b), 'atlas', page_name(fam, pg)); os.makedirs(fd, exist_ok=True)
            for k, v in images.items(): open(os.path.join(fd, f'{k}.png'), 'wb').write(v)
            report['families'][fam]['pages'].append({'size': [W, H], 'alpha': alpha, 'sheets': {slug: [x, y] + sheets[slug]['size'] for slug, (x, y) in place.items()},
                                                     'bytes': {k: len(v) for k, v in images.items()}})
            log(f'atlas {page_name(fam, pg)}: {W} x {H}, {len(place)} sheet(s)')
        for p in props:
            built = json.load(open(os.path.join(b['build'], p['slug'], 'build.json')))
            for m in built['meshes']:
                # a mesh's UVs index its prop's own sheet unless it names another (`sheet`: a refitted wreck), and it ships as its prop's file unless it
                # names the template it belongs to (`template`: the far levels of detail the village builds in one shared sheet)
                src = m.get('sheet', p['slug'])
                if src not in where: raise ValueError(f'{p["key"]}: {m["file"]} indexes the sheet of {src}, which is not in the {fam} atlas')
                pg, x, y, W, H = where[src]; sw, sh = sheets[src]['size']
                tid = m.get('template', p['id'])
                parts = load_mesh(os.path.join(b['build'], p['slug'], 'mesh', f'{m["file"]}.npz'))
                issues = contract_issues(p, m, parts)
                for i in issues: log(f'CONTRACT {p["key"]}: {i}')
                report.setdefault('contract', []).extend(f'{p["key"]}: {i}' for i in issues)
                if p.get('class') == 'fence' and fence_joint(parts): raise ValueError(f'{m["file"]}: {fence_joint(parts)}')
                for q in parts:   # sheet UV -> page UV
                    q['uv'] = np.stack([(x + q['uv'][:, 0] * sw) / W, (y + q['uv'][:, 1] * sh) / H], 1).astype(np.float32)
                rel = rel_path(p, m['file'])
                size = write_glb(os.path.join(final_dir(b), rel), parts, fam, page_images[pg], {'file': m['file'], 'template': tid, 'family': fam, 'page': pg}, pg)
                report['files'][rel] = {'prop': tid, 'tris': m['tris'], 'bytes': size, 'min': m['min'], 'max': m['max'], 'page': page_name(fam, pg)}
    json.dump(report, open(os.path.join(final_dir(b), 'atlas.json'), 'w'), indent=1)
    return report


def rel_path(p, file):
    """Where a built mesh ships: props as models/prop/<File>.glb, the bridge kit as models/bridge/<File>.glb."""
    return f'models/bridge/{file}.glb' if p['id'].startswith('u2050.bridge.') else f'models/prop/{file}.glb'


def pack(b, log=print):
    """The u2050-props pack: models, props.json (gen.prop-pack/0: per template its family, variant files, far files, wreck), pack.json."""
    rep = json.load(open(os.path.join(final_dir(b), 'atlas.json')))
    out = b['pack']
    if os.path.exists(out): shutil.rmtree(out)
    os.makedirs(out)
    props = {}
    for p in b['props']:
        files = sorted(f for f, v in rep['files'].items() if v['prop'] == p['id'])
        if not files: continue
        for f in files:
            dst = os.path.join(out, f); os.makedirs(os.path.dirname(dst), exist_ok=True); shutil.copyfile(os.path.join(final_dir(b), f), dst)
        if p['builder'] == 'bridge':
            pieces = {}
            for f in files:
                stem = os.path.basename(f)[:-4]   # Span_Segment_1
                piece = stem.split('_')[1]
                pieces.setdefault(piece, []).append(f)
            props[p['id']] = {'family': p['family'], 'pieces': pieces}
            continue
        lod0 = [f for f in files if not f.endswith('_far.glb')]
        far = [f for f in files if f.endswith('_far.glb')]
        props[p['id']] = {'family': p['family'], 'variants': lod0, **({'far': far} if far else {}),
                          'tris': [rep['files'][f]['tris'] for f in lod0]}
    # the window masks `build_props.py windows` wrote next to the glbs (extras.gen.windowMask names them)
    tex = os.path.join(final_dir(b), 'textures', 'prop')
    if os.path.isdir(tex):
        for f in sorted(os.listdir(tex)):
            if f.endswith('_windows.png'):
                os.makedirs(os.path.join(out, 'textures', 'prop'), exist_ok=True); shutil.copyfile(os.path.join(tex, f), os.path.join(out, 'textures', 'prop', f))
    json.dump({'schema': 'gen.prop-pack/0', 'note': 'The 2050 map props (docs/plans/map-props-art.md), built by tools/skin-art/build_props.py.',
               'farFrom': 400, 'props': props}, open(os.path.join(out, 'props.json'), 'w'), indent=1)
    json.dump({'schema': 'gen.pack/0', 'id': b['pack_id'], 'kind': 'skin', 'version': '0.1.0', 'dependencies': [],
               'generator': {'name': 'skin-art props (tools/skin-art/build_props.py)', 'version': '0.1.0'}}, open(os.path.join(out, 'pack.json'), 'w'), indent=1)
    log(f'pack {out}: {len(props)} template(s), {sum(len(v.get("variants", [])) + len(v.get("far", [])) + sum(len(x) for x in v.get("pieces", {}).values()) for v in props.values())} glb(s)')
    return props
