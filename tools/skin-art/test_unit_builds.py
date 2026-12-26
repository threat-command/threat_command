"""Integration checks on REAL built units (W1 to W7 of docs/plans/skin2050-model-gaps.md). They read the output of bl_unit.py, so they need builds:
set SKIN_ART_BUILT to a work directory holding <slug>/out for the units you want checked (see the build recipe at the end of this file); a test whose
unit is not there is skipped. SKIN_ART_BASELINE (optional) is a work directory of builds made before these changes, for the size and position comparisons.

    SKIN_ART_BUILT=/tmp/work SKIN_ART_BASELINE=<.scratch/work/argent> python3 -m unittest tools/skin-art/test_unit_builds.py

Test units: sabre (turret, one barrel), magpie (two barrels of different lengths), ram (barrel pivot), bandit (wheels), rattler (tracks).
Build recipe: copy a unit's folder from .scratch/work/<faction>/<slug> without out/, add its groups (and "gear" in the batch), then
`build_units.py redo <batch> <slug> build && build_units.py run <batch> --only <slug>`.
"""
import io, json, math, os, sys, unittest
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import glbread, team_mask as tmk, tread_texture as ttx, unit_geom as ug

BUILT = os.environ.get('SKIN_ART_BUILT')
BASE = os.environ.get('SKIN_ART_BASELINE')


def read_json(path):
    with open(path) as f: return json.load(f)


def out_dir(slug):
    if not BUILT: raise unittest.SkipTest('SKIN_ART_BUILT is not set')
    d = os.path.join(BUILT, slug, 'out')
    if not os.path.exists(os.path.join(d, 'models', f'{slug}.glb')): raise unittest.SkipTest(f'{slug} is not built in {BUILT}')
    return d


class Unit:
    """A built unit: its GLBs, its build record, and helpers that give geometry in W3D coordinates (x forward, y left, z up) through the whole node chain."""
    def __init__(self, slug, lod=''):
        self.slug = slug; self.dir = out_dir(slug)
        self.glb = glbread.Glb(os.path.join(self.dir, 'models', f'{slug}{lod}.glb'))
        self.build = read_json(os.path.join(self.dir, f'{slug}-build.json'))
        root = self.glb.node(slug.upper()); self.root_world = self.glb.world(root)   # W3D -> glTF world: frame F's rotation

    def w3d(self, glb_world_point):
        """glTF world (x forward, y up, z right) -> W3D (x forward, y left, z up)."""
        p = np.asarray(glb_world_point); return np.array([p[0], -p[2], p[1]])

    def node_pos(self, name):
        return self.w3d(self.glb.world(self.glb.node(name))[:3, 3])

    def mesh_world(self, name):
        """(vertices (N,3) in W3D, triangles) of a mesh node, through the whole node chain."""
        i = self.glb.node(name); P, T, U, m = self.glb.mesh(i); W = self.glb.world(i)
        q = (W[:3, :3] @ P.T).T + W[:3, 3]
        return np.c_[q[:, 0], -q[:, 2], q[:, 1]], T

    def mesh_node_space(self, name):
        """Vertices in the pivot node's space (node `name` is the mesh's parent pivot), W3D axes: the frame a wheel spins in."""
        i = self.glb.node(name); kids = [c for c in self.glb.nodes[i].get('children', []) if 'mesh' in self.glb.nodes[c]]
        P, T, U, m = self.glb.mesh(kids[0]); W = self.glb.local(kids[0]); return (W[:3, :3] @ P.T).T + W[:3, 3], T, U, kids[0]

    def image(self, material_index, slot='baseColorTexture'):
        from PIL import Image
        mat = self.glb.json['materials'][material_index]; t = mat['pbrMetallicRoughness'][slot]['index']
        im = self.glb.json['images'][self.glb.json['textures'][t]['source']]; bv = self.glb.json['bufferViews'][im['bufferView']]
        raw = self.glb.bin[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        return np.asarray(Image.open(io.BytesIO(raw)).convert('RGB'))


def tri_dist(points, V, T, chunk=400):
    """Distance from each point to the nearest triangle (Ericson's closest point on a triangle), numpy, for checks on 50k-triangle meshes."""
    out = np.empty(len(points))
    a, b, c = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
    ab, ac = b - a, c - a
    for k, p in enumerate(points):
        ap = p - a; d1 = (ab * ap).sum(1); d2 = (ac * ap).sum(1)
        bp = p - b; d3 = (ab * bp).sum(1); d4 = (ac * bp).sum(1)
        cp = p - c; d5 = (ab * cp).sum(1); d6 = (ac * cp).sum(1)
        vc = d1 * d4 - d3 * d2; vb = d5 * d2 - d1 * d6; va = d3 * d6 - d5 * d4
        den = va + vb + vc; den = np.where(np.abs(den) < 1e-18, 1e-18, den)
        v = vb / den; w = vc / den
        q = a + ab * v[:, None] + ac * w[:, None]        # interior projection, clamped below
        # clamp by barycentric: fall back to the nearest of the three edges' closest points when outside
        inside = (v >= 0) & (w >= 0) & (v + w <= 1)
        best = np.where(inside, np.linalg.norm(p - q, axis=1), np.inf)
        for e0, e1 in ((a, b), (b, c), (c, a)):
            ed = e1 - e0; t = np.clip(((p - e0) * ed).sum(1) / np.maximum((ed * ed).sum(1), 1e-18), 0, 1)
            best = np.minimum(best, np.linalg.norm(p - (e0 + ed * t[:, None]), axis=1))
        out[k] = best.min()
    return out


class TeamMask(unittest.TestCase):
    """W2: masks replace the _team images and material split."""
    def test_no_team_images_remain_and_every_mask_matches_its_base_map(self):
        for lod, suffix in (('', ''), ('_lod1', '_lod1')):
            u = Unit('sabre', lod); g = u.glb.json
            self.assertFalse([im['name'] for im in g['images'] if im['name'].endswith('_team')])
            self.assertFalse([m['name'] for m in g['materials'] if m['name'].endswith('_team')])
            for mi, m in enumerate(g['materials']):
                gen = m['extras']['gen']; self.assertEqual(gen['teamColor'], 'texture')
                self.assertEqual(('_lod1' in gen['teamMask']), suffix == '_lod1')
                mask = tmk.read_png_gray(os.path.join(u.dir, gen['teamMask'])); base = u.image(mi)
                self.assertEqual(mask.shape, base.shape[:2], gen['teamMask'])        # as large as the part's base map
                sc = tmk.soft_score(base.astype(float) / 255) >= 0.5; mk = mask >= 128
                iou = (sc & mk).sum() / max((sc | mk).sum(), 1); flipped = (sc & mk[::-1]).sum() / max((sc | mk[::-1]).sum(), 1)
                self.assertGreater(iou, 0.3, f'{gen["teamMask"]} does not line up with its base map')   # right way up and right way round
                self.assertLess(flipped, 0.1)

    def test_the_lod0_glb_is_at_least_1_5_mb_smaller_than_before(self):
        if not BASE: self.skipTest('SKIN_ART_BASELINE is not set')
        new = os.path.getsize(os.path.join(out_dir('sabre'), 'models', 'sabre.glb')); old = os.path.getsize(os.path.join(BASE, 'sabre', 'out', 'models', 'sabre.glb'))
        self.assertGreaterEqual(old - new, 1.5 * 1024 * 1024, f'{old} -> {new}')

    def test_the_wreck_has_no_team_paint_and_the_damaged_model_shares_lod1_masks(self):
        d = out_dir('sabre')
        wreck = glbread.Glb(os.path.join(d, 'models', 'sabre_wreck.glb')); dmg = glbread.Glb(os.path.join(d, 'models', 'sabre_damaged.glb'))
        self.assertFalse([m for m in wreck.json['materials'] if 'teamMask' in m.get('extras', {}).get('gen', {})])
        self.assertTrue(all('_lod1_team.png' in m['extras']['gen']['teamMask'] for m in dmg.json['materials']))

    def test_team_px_pct_is_recorded_per_part_and_out_of_range_parts_are_listed(self):
        for slug in ('sabre', 'magpie', 'ram', 'bandit', 'rattler'):
            try: u = Unit(slug)
            except unittest.SkipTest: continue
            pcts = u.build['stats']['team_px_pct']
            self.assertIn('HULL', pcts)
            out = {k: v for k, v in pcts.items() if not 0.2 <= v <= 25}
            if out: print(f'\n[review] {slug}: team_px_pct outside 0.2-25: {out}')


class Muzzles(unittest.TestCase):
    def barrel_tips(self, u):
        """Independent of the build's clustering: split the BARREL mesh at the biggest gap in Y, take each half's frontmost vertices."""
        P, T = u.mesh_world('BARREL_MESH'); ys = np.sort(P[:, 1]); i = int(np.argmax(np.diff(ys))); cut = (ys[i] + ys[i + 1]) / 2
        tips = []
        for half in (P[P[:, 1] > cut], P[P[:, 1] <= cut]):
            f = half[half[:, 0] > half[:, 0].max() - 0.03]; tips.append(f.mean(0))
        return tips, float(np.diff(ys).max())

    def test_magpie_has_a_muzzle_on_each_barrel_tip_and_they_are_apart(self):
        u = Unit('magpie'); tips, gap = self.barrel_tips(u)
        self.assertGreater(gap, 0.3)                                   # the model really has two barrels
        m = [u.node_pos('MUZZLE01'), u.node_pos('MUZZLE02')]
        self.assertGreaterEqual(float(np.linalg.norm(m[0] - m[1])), 0.2)
        for tip in tips: self.assertLess(min(float(np.linalg.norm(tip - p)) for p in m), 0.05, f'tip {tip}')
        for p in m: self.assertLess(min(float(np.linalg.norm(tip - p)) for tip in tips), 0.05)        # and no muzzle floats between them
        self.assertGreater(m[0][1], m[1][1])                           # +Y (left) first

    def test_sabre_muzzle_is_where_it_was(self):
        if not BASE: self.skipTest('SKIN_ART_BASELINE is not set')
        u = Unit('sabre'); old = read_json(os.path.join(BASE, 'sabre', 'out', 'sabre-build.json'))['muzzle']
        self.assertLess(float(np.linalg.norm(u.node_pos('MUZZLE01') - np.array(old))), 0.01)

    def test_a_single_barrel_has_exactly_one_muzzle(self):
        u = Unit('sabre'); self.assertEqual(sorted(k for k in u.build['muzzles']), ['MUZZLE01'])

    def test_barrel_pivot_is_on_the_groups_own_centre_line(self):
        for slug in ('ram', 'magpie', 'sabre'):
            try: u = Unit(slug)
            except unittest.SkipTest: continue
            P, _ = u.mesh_world('BARREL_MESH')
            centre = (np.percentile(P[:, 1], 10) + np.percentile(P[:, 1], 90)) / 2
            self.assertLess(abs(u.node_pos('BARREL')[1] - centre), 0.1, slug)   # the LOD0 mesh is a decimated copy of the one the build measured

    def test_ram_and_sabre_barrel_pivots_sit_on_their_turrets_centre_line(self):
        for slug, tol in (('ram', 0.1), ('sabre', 0.1)):
            try: u = Unit(slug)
            except unittest.SkipTest: continue
            self.assertLess(abs(u.node_pos('BARREL')[1] - u.node_pos('TURRET')[1]), tol, slug)

    def test_sabre_barrel_pivot_moved_by_no_more_than_2_cm(self):
        if not BASE: self.skipTest('SKIN_ART_BASELINE is not set')
        u = Unit('sabre'); old = read_json(os.path.join(BASE, 'sabre', 'out', 'sabre-build.json'))['pivots']['BARREL']
        self.assertLess(float(np.linalg.norm(u.node_pos('BARREL') - np.array(old))), 0.02)


class Exhausts(unittest.TestCase):
    def test_every_exhaust_is_on_the_hull_in_the_rear_and_above_half_its_height(self):
        n = 0
        for slug in ('sabre', 'magpie', 'ram', 'bandit', 'rattler'):
            try: u = Unit(slug)
            except unittest.SkipTest: continue
            V, T = u.mesh_world('HULL'); lo, hi = V.min(0), V.max(0)
            ex = {k: u.node_pos(k) for k in u.build['exhausts']}
            self.assertGreaterEqual(len(ex), 1, slug)
            d = tri_dist(np.array(list(ex.values())), V, T)
            for (k, p), dist in zip(ex.items(), d):
                self.assertLess(dist, 0.10, f'{slug} {k} is {dist:.3f} m from the hull')
                self.assertLessEqual(p[0], lo[0] + 0.20 * (hi[0] - lo[0]), f'{slug} {k} is not in the rear 20%')
                self.assertGreater(p[2], lo[2] + 0.5 * (hi[2] - lo[2]), f'{slug} {k} is below half the hull height')
                n += 1
            print(f'\n[exhausts] {slug} ({u.build["kind"]}): {len(ex)}')
        if not n: self.skipTest('no ground unit built')


class Wheels(unittest.TestCase):
    def tyres(self, u):
        return [k for k in u.build['wheels']]

    def test_the_gear_is_wheels_and_every_tyre_node_is_a_child_of_the_hull_with_a_radius(self):
        u = Unit('bandit'); self.assertEqual(u.build['gear'], 'wheels'); self.assertEqual(sorted(self.tyres(u)), ['TIRE_FL', 'TIRE_FR', 'TIRE_RL', 'TIRE_RR'])
        hull = u.glb.node('HULL')
        for k in self.tyres(u):
            i = u.glb.node(k); self.assertEqual(u.glb.parent[i], hull)
            self.assertAlmostEqual(u.glb.extras(i)['gen']['wheel']['radius'], u.build['wheels'][k]['radius'], 3)

    def test_turning_a_tyre_37_degrees_about_its_local_Y_does_not_bob_it_or_sink_it(self):
        for lod in ('', '_lod1'):
            u = Unit('bandit', lod)
            for k in self.tyres(u):
                V, T, U, mi = u.mesh_node_space(k); pivot = u.node_pos(k)
                # the true axle, found independently of the build: least-squares circle through the rim vertices of the tyre
                hull_xz = ug.convex_hull_2d(V[:, [0, 2]]); c, R = ug.circle_lsq(hull_xz)
                self.assertLess(float(np.hypot(*c)), 0.02, f'{k}{lod}: the pivot is {np.hypot(*c):.3f} m off the tyre\'s axle')     # node space: the pivot is the origin
                a = math.radians(37); Ry = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
                before = np.sort(np.hypot(V[:, 0] - c[0], V[:, 2] - c[1])); R2 = V @ Ry.T
                after = np.sort(np.hypot(R2[:, 0] - c[0], R2[:, 2] - c[1]))
                self.assertLess(float(np.abs(before - after).max()), 0.03, f'{k}{lod}: distances from the axle change when the tyre turns (it would bob)')
                self.assertGreaterEqual(float((R2[:, 2] + pivot[2]).min()), -0.01, f'{k}{lod}: a vertex goes below the ground')

    def test_the_hull_keeps_no_faces_inside_a_tyre(self):
        u = Unit('bandit'); V, T = u.mesh_world('HULL'); C = V[T].mean(1)
        for k, w in u.build['wheels'].items():
            ax, ay, az = u.node_pos(k); R = w['radius']
            P, _ = u.mesh_world(k + '_MESH'); y0, y1 = P[:, 1].min(), P[:, 1].max()
            inside = (np.hypot(C[:, 0] - ax, C[:, 2] - az) < 0.9 * R) & (C[:, 1] > y0) & (C[:, 1] < y1)
            self.assertEqual(int(inside.sum()), 0, f'{k}: {int(inside.sum())} hull faces inside the tyre')


class RiggedLods(unittest.TestCase):
    """A rigged unit's LOD1 must hang together like LOD0: same nodes under the same parents, and the same empties in the same places."""
    def tree(self, g):
        roots = sorted(g.nodes[i].get('name') for i in g.json['scenes'][0]['nodes'])
        parents = {n.get('name'): (g.nodes[g.parent[i]].get('name') if i in g.parent else None) for i, n in enumerate(g.nodes)}
        return roots, parents

    def test_lod1_has_lod0s_node_tree_and_empties(self):
        u0, u1 = Unit('warden'), Unit('warden', '_lod1')
        r0, p0 = self.tree(u0.glb); r1, p1 = self.tree(u1.glb)
        self.assertEqual(r1, r0)                                    # one scene root, not the meshes loose beside it
        self.assertEqual(p1, p0)                                    # every node under the same parent
        self.assertEqual(p0['HULL'], 'Armature')
        empties = [n['name'] for n in u0.glb.nodes if 'mesh' not in n and n.get('name', '').split('0')[0] in ('FIRE', 'SMOKE', 'MUZZLE', 'EXHAUST')]
        self.assertIn('FIRE01', empties); self.assertIn('SMOKE01', empties)
        for name in empties:
            d = float(np.linalg.norm(u1.node_pos(name) - u0.node_pos(name)))
            self.assertLess(d, 0.01, f'{name} is {d:.3f} m from where LOD0 has it')


    def test_lod1_base_colour_is_as_bright_as_lod0(self):
        u0, u1 = Unit('warden'), Unit('warden', '_lod1')
        names = [m['name'] for m in u0.glb.json['materials']]
        self.assertTrue(names)
        for mi, name in enumerate(names):
            lod1 = next(i for i, m in enumerate(u1.glb.json['materials']) if m['name'] == name + '_lod1')
            a, b = float(u0.image(mi).mean()), float(u1.image(lod1).mean())
            self.assertGreater(a, 20)                                   # the reference is a real texture, not black
            self.assertLess(abs(b - a) / a, 0.15, f'{name}: LOD1 base mean {b:.1f} against LOD0 {a:.1f}')


class Treads(unittest.TestCase):
    def belt(self, u, k):
        i = u.glb.node(k); kids = [c for c in u.glb.nodes[i].get('children', []) if 'mesh' in u.glb.nodes[c]]
        P, T, U, m = u.glb.mesh(kids[0]); W = u.glb.world(kids[0]); q = (W[:3, :3] @ P.T).T + W[:3, 3]
        return np.c_[q[:, 0], -q[:, 2], q[:, 1]], T, U

    def test_gear_names_extras_and_the_shared_material(self):
        u = Unit('rattler'); self.assertEqual(u.build['gear'], 'tracks')
        hull = u.glb.node('HULL')
        for k, side in (('TREADSL', 'L'), ('TREADSR', 'R')):
            i = u.glb.node(k); self.assertEqual(u.glb.parent[i], hull); t = u.glb.extras(i)['gen']['tread']
            self.assertEqual(t['side'], side); self.assertAlmostEqual(t['metresPerU'], u.build['treads'][k]['metres_per_u'], 3)
        mats = {self.belt(u, k) and u.glb.mesh(next(c for c in u.glb.nodes[u.glb.node(k)]['children'] if 'mesh' in u.glb.nodes[c]))[3] for k in ('TREADSL', 'TREADSR')}
        self.assertEqual(len(mats), 1)                                  # one shared tread material
        self.assertNotIn('uvScroll', json.dumps(u.glb.json['materials']))   # the engine scrolls the belt; no constant scroll

    def test_u_increases_in_the_drive_direction_on_at_least_98_percent_of_belt_faces(self):
        for lod in ('', '_lod1'):
            u = Unit('rattler', lod)
            for k in ('TREADSL', 'TREADSR'):
                V, T, U = self.belt(u, k); self.assertIsNotNone(U)
                hull = ug.clockwise(ug.convex_hull_2d(V[:, [0, 2]])); nxt = np.roll(hull, -1, 0); good = n = 0
                for tri in T:
                    p = V[tri][:, [0, 2]]; u_ = U[tri][:, 0]
                    if u_.max() - u_.min() > 0.5 * u_.max(): continue          # a triangle across the seam (the build keeps it continuous by adding a loop; skip the few)
                    A = np.c_[p - p.mean(0), np.ones(3)]
                    try: g = np.linalg.lstsq(A, u_, rcond=None)[0][:2]           # dU/d(x, z)
                    except Exception: continue
                    m_ = p.mean(0); i = int(np.argmin(np.hypot(*(hull - m_).T)))   # the nearest vertex of the belt's own convex outline, which runs clockwise from the rear top
                    tangent = nxt[i] - hull[i]; nrm = np.linalg.norm(tangent)
                    if nrm < 1e-9 or np.linalg.norm(g) < 1e-9: continue
                    n += 1; good += int(g @ tangent / nrm > 0)
                self.assertGreater(n, 100)
                self.assertGreaterEqual(good / n, 0.98, f'{k}{lod}: U runs the wrong way on {n - good} of {n} faces')

    def test_one_seam_per_belt_and_metres_per_u_times_the_u_span_is_the_loop_length(self):
        u = Unit('rattler')
        for k in ('TREADSL', 'TREADSR'):
            V, T, U = self.belt(u, k); t = u.build['treads'][k]
            span = float(U[:, 0].max() - U[:, 0].min())
            hull = ug.convex_hull_2d(V[:, [0, 2]]); loop = ug.loop_length(hull)
            self.assertLess(abs(t['metres_per_u'] * t['tiles'] - loop) / loop, 0.01, f'{k}: {t["metres_per_u"]} x {t["tiles"]} vs {loop}')   # metres per U x the loop's U span
            self.assertGreater(span, 0.95 * t['tiles'], f'{k}: the belt covers only {span:.2f} of its {t["tiles"]} tiles')              # and the mesh really spans that range
            self.assertLess(span, 1.05 * t['tiles'] + 1)
            # the one seam: the vertices whose U is within a tile of either end of the range lie together at the rear top
            ends = (U[:, 0] < U[:, 0].min() + 0.5) | (U[:, 0] > U[:, 0].max() - 0.5)
            S = V[ends]; self.assertGreater(len(S), 0)
            ext = np.ptp(S[:, [0, 2]], axis=0)
            self.assertLess(float(ext.max()), 0.25 * loop, f'{k}: seam vertices are spread over {ext}')
            self.assertLess(float(S[:, 0].mean()), float(V[:, 0].mean()), f'{k}: the seam is not at the rear')
            self.assertGreater(float(S[:, 2].mean()), float(V[:, 2].mean()), f'{k}: the seam is not on top')

    def test_the_link_texture_tiles_a_whole_tile_exactly_and_half_a_tile_visibly_differently(self):
        u = Unit('rattler')
        mi = u.glb.mesh(next(c for c in u.glb.nodes[u.glb.node('TREADSL')]['children'] if 'mesh' in u.glb.nodes[c]))[3]
        img = u.image(mi); self.assertEqual(img.shape[1], 512)
        self.assertLessEqual(ttx.shift_difference(img, 1.0), 2)          # U offset 1.0 is identical to 0 (<= 2/255)
        self.assertGreater(ttx.shift_difference(img, 0.5), 8)            # and 0.5 is not
        # the texture meets itself at the wrap: the step from the last column to the first is no bigger than a typical step
        step = np.abs(img[:, 0].astype(float) - img[:, -1].astype(float)).mean(); typical = np.abs(np.diff(img.astype(float), axis=1)).mean()
        self.assertLess(step, 3 * typical + 2)


if __name__ == '__main__':
    unittest.main()
