"""Offline tests for props_pack.py (no Blender, no network): the family atlas packing and the glb the props ship as.
Run: python3 -m unittest tools/skin-art/test_props_pack.py"""
import importlib.util, json, os, struct, tempfile, unittest
import numpy as np

spec = importlib.util.spec_from_file_location('props_pack', os.path.join(os.path.dirname(__file__), 'props_pack.py'))
pp = importlib.util.module_from_spec(spec); spec.loader.exec_module(pp)


def read_glb(path):
    with open(path, 'rb') as f: b = f.read()
    magic, ver, length = struct.unpack('<III', b[:12])
    jl, jt = struct.unpack('<II', b[12:20])
    assert magic == 0x46546C67 and ver == 2 and length == len(b) and jt == 0x4E4F534A
    js = json.loads(b[20:20 + jl])
    bl, bt = struct.unpack('<II', b[20 + jl:28 + jl])
    assert bt == 0x004E4942
    return js, b[28 + jl:28 + jl + bl]


def assert_no_overlap(tc, rects, place, W, H):
    boxes = [(place[k][0], place[k][1], place[k][0] + w, place[k][1] + h) for k, w, h in rects if k in place]
    for x0, y0, x1, y1 in boxes: tc.assertTrue(0 <= x0 and 0 <= y0 and x1 <= W and y1 <= H, (x0, y0, x1, y1, W, H))
    for i, a in enumerate(boxes):
        for b in boxes[i + 1:]:
            tc.assertFalse(a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3], f'{a} overlaps {b}')


class PackPages(unittest.TestCase):
    def test_one_page_is_the_least_power_of_two_area_that_holds_the_sheets(self):
        [(place, size)] = pp.pack_pages([('house', 1024, 1024), ('wreck', 512, 512)], 2048)
        self.assertEqual(size, (1024, 2048))   # 2M texels; 2048 x 1024 ties, and the narrower is tried first
        self.assertEqual(place['house'], (0, 0))
        self.assertEqual(place['wreck'], (0, 1024))
        self.assertEqual(pp.pack_pages([('cards', 1152, 1024)], 2048)[0][1], (2048, 1024))

    def test_a_small_sheet_fills_the_gap_beside_a_shorter_one(self):
        # tallest first: the 1024 sheets fill the top row, the 768 starts the second row and the 512 sits beside it, not on a third row
        [(place, size)] = pp.pack_pages([('a', 1024, 1024), ('b', 1024, 1024), ('c', 768, 768), ('d', 512, 512), ('e', 512, 512)], 2048)
        self.assertEqual(size, (2048, 2048))
        self.assertEqual(place['c'], (0, 1024))
        self.assertEqual(place['d'], (768, 1024))
        self.assertEqual(place['e'], (1280, 1024))

    def test_sheets_never_overlap_stay_inside_and_start_on_the_grid(self):
        rects = [('a', 512, 1024), ('b', 1024, 512), ('c', 512, 512), ('d', 256, 256), ('e', 768, 300), ('f', 100, 70)]
        [(place, (W, H))] = pp.pack_pages(rects, 2048)
        assert_no_overlap(self, rects, place, W, H)
        for x, y in place.values(): self.assertEqual((x % pp.CELL, y % pp.CELL), (0, 0))

    def test_the_same_sheets_pack_the_same_way_whatever_their_order(self):
        rects = [('a', 512, 1024), ('b', 1024, 512), ('c', 512, 512), ('d', 768, 768)]
        self.assertEqual(pp.pack_pages(rects, 2048), pp.pack_pages(list(reversed(rects)), 2048))

    def test_more_than_a_page_holds_spills_onto_a_second_page_and_every_sheet_is_placed_once(self):
        rects = [(f'big{i}', 1024, 1024) for i in range(5)] + [(f'w{i}', 512, 512) for i in range(4)]
        pages = pp.pack_pages(rects, 2048)
        self.assertEqual(len(pages), 2)
        self.assertEqual(pages[0][1], (2048, 2048))
        keys = [k for place, _ in pages for k in place]
        self.assertEqual(sorted(keys), sorted(k for k, _, _ in rects))
        for place, (W, H) in pages: assert_no_overlap(self, rects, place, W, H)
        self.assertEqual(pages[1][1], (1024, 2048))   # the second page shrinks (narrower on a tie): one 1024 sheet and four 512 ones

    def test_a_sheet_bigger_than_a_page_is_refused_not_squeezed(self):
        with self.assertRaises(ValueError):
            pp.pack_pages([('huge', 4096, 1024)], 2048)

    def test_page_names(self):
        self.assertEqual((pp.page_name('village', 0), pp.page_name('village', 2)), ('village', 'village#2'))


def box(x0, x1, y0, y1, z0, z1):
    p = np.array([[x, y, z] for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)], np.float32)
    return {'pos': p}


class FenceJoint(unittest.TestCase):
    """A fence run chains 40-long segments: the end post must sit inside the next segment's start post (one post at a joint, no coplanar faces)."""
    rail = box(0.5, 0.7, 2, 2.5, -20, 20)

    def test_a_slimmer_end_post_inside_the_start_post_chains_cleanly(self):
        self.assertIsNone(pp.fence_joint([box(-0.5, 0.5, -0.5, 5, -20.5, -19.5), box(-0.4, 0.4, -0.5, 4.9, 19.6, 20.4), self.rail]))

    def test_an_end_post_as_wide_as_the_start_post_is_two_coplanar_posts(self):
        self.assertIn('coplanar', pp.fence_joint([box(-0.5, 0.5, -0.5, 5, -20.5, -19.5), box(-0.5, 0.5, -0.5, 5, 19.5, 20.5), self.rail]))

    def test_an_end_post_off_the_line_or_a_short_segment_is_refused(self):
        self.assertIn('outside', pp.fence_joint([box(-0.5, 0.5, -0.5, 5, -20.5, -19.5), box(0.6, 1.4, -0.5, 4.9, 19.6, 20.4), self.rail]))
        self.assertIn('spans', pp.fence_joint([box(-0.5, 0.5, -0.5, 5, -18.5, -17.5), box(-0.4, 0.4, -0.5, 4.9, 19.6, 20.4)]))

    def test_the_contract_lists_triangles_over_budget_and_bounds_over_the_template(self):
        p = {'budget': [0, 1500], 'bounds': [16, 16, 8], 'class': 'bush'}
        self.assertEqual(pp.contract_issues(p, {'file': 'B_0', 'tris': 1400, 'min': [-7, 0, -7], 'max': [7, 6, 7]}, []), [])
        issues = pp.contract_issues(p, {'file': 'B_0', 'tris': 1600, 'min': [-9, 0, -7], 'max': [9, 9.5, 7]}, [])
        self.assertEqual(len(issues), 3)


def tri_part(pos, uv, name='BODY'):
    pos = np.asarray(pos, np.float32)
    return {'name': name, 'alpha': False, 'pos': pos, 'nrm': np.tile(np.array([[0, 0, 1]], np.float32), (len(pos), 1)), 'uv': np.asarray(uv, np.float32),
            'col': np.ones((len(pos), 3), np.float32), 'idx': np.arange(len(pos), dtype=np.uint32).reshape(-1, 3)}


class Refit(unittest.TestCase):
    """A building's wreck made from an existing wreck's heap: turned, fitted to the new bounds, still indexing the source's sheet."""
    heap = tri_part([[-17, -0.4, -23], [17, -0.4, -23], [0, 7.6, 23]], [[0.1, 0.2], [0.3, 0.4], [0.5, 0.6]])

    def test_a_quarter_turn_lays_the_long_side_along_x_and_fills_the_new_bounds(self):
        [p] = pp.refit([self.heap], [58, 34, 6], yaw=90, sink=0.4)
        lo, hi = p['pos'].min(0), p['pos'].max(0)
        np.testing.assert_allclose(hi - lo, [58, 6, 34], atol=1e-4)
        np.testing.assert_allclose([lo[0] + hi[0], lo[2] + hi[2]], [0, 0], atol=1e-4)
        self.assertAlmostEqual(float(lo[1]), -0.4, places=4)
        np.testing.assert_array_equal(p['uv'], self.heap['uv'])   # the source's sheet, untouched

    def test_no_turn_keeps_the_axes_and_a_heap_is_never_raised_past_the_bounds_height(self):
        [p] = pp.refit([self.heap], [32, 40, 8], yaw=0)
        ext = p['pos'].max(0) - p['pos'].min(0)
        np.testing.assert_allclose(ext, [32, 7.2373, 40], atol=1e-3)   # the height follows the mean horizontal scale: 8 x sqrt(32/34 x 40/46)
        [q] = pp.refit([self.heap], [68, 92, 10], yaw=0)
        self.assertAlmostEqual(float(q['pos'][:, 1].max() - q['pos'][:, 1].min()), 10.0, places=3)   # twice as big would be 16: the bounds cap it at 10

    def test_normals_stay_unit_and_turn_with_the_mesh(self):
        [p] = pp.refit([self.heap], [58, 34, 6], yaw=90)
        np.testing.assert_allclose(np.linalg.norm(p['nrm'], axis=1), 1.0, atol=1e-5)
        np.testing.assert_allclose(p['nrm'][0], [1, 0, 0], atol=1e-5)   # +Z turned a quarter is +X


class AtlasBorrowedSheets(unittest.TestCase):
    """A mesh may index another prop's sheet (`sheet`, a refitted wreck) or ship as another template's file (`template`, the shared far set)."""
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        from PIL import Image
        build = os.path.join(self.tmp, 'build')
        def sheet(slug, w, h, rgb):
            d = os.path.join(build, slug); os.makedirs(d, exist_ok=True)
            for k in ('color', 'normal', 'orm'): Image.new('RGBA' if k == 'color' else 'RGB', (w, h), rgb).save(os.path.join(d, f'sheet_{k}.png'))
            json.dump({'size': [w, h], 'alpha': False}, open(os.path.join(d, 'sheet.json'), 'w'))
        def mesh(slug, file, parts, **extra):
            m = pp.save_mesh(os.path.join(build, slug, 'mesh', f'{file}.npz'), parts); m.update(extra); return m
        sheet('house', 128, 128, (200, 0, 0)); sheet('far', 64, 64, (0, 200, 0))
        uv = [[0, 0], [1, 0], [0, 1]]
        tri = [[0, 0, 0], [1, 0, 0], [0, 1, 0]]
        json.dump({'meshes': [mesh('house', 'House_0', [tri_part(tri, uv)])]}, open(os.path.join(build, 'house', 'build.json'), 'w'))
        os.makedirs(os.path.join(build, 'housewreck'))
        json.dump({'meshes': [mesh('housewreck', 'HouseWreck_0', [tri_part(tri, uv)], sheet='house')]}, open(os.path.join(build, 'housewreck', 'build.json'), 'w'))
        json.dump({'meshes': [mesh('far', 'House_0_far', [tri_part(tri, uv)], template='u2050.prop.House')]}, open(os.path.join(build, 'far', 'build.json'), 'w'))
        self.b = {'build': build, 'pack': os.path.join(self.tmp, 'pack'), 'pack_id': 'u2050.props', 'families': {'village': {'max': 2048}},
                  'props': [{'name': n, 'key': n, 'slug': s, 'id': f'u2050.prop.{n}', 'family': 'village', 'builder': bl, 'class': c}
                            for n, s, bl, c in (('House', 'house', 'tripo', 'building'), ('HouseWreck', 'housewreck', 'refit', 'wreck'), ('VillageFar', 'far', 'farset', 'far'))]}

    def test_a_borrowed_sheet_maps_through_its_owners_place_and_a_far_mesh_ships_as_its_template(self):
        rep = pp.atlas(self.b, log=lambda *a: None)
        [page] = rep['families']['village']['pages']
        self.assertEqual(sorted(page['sheets']), ['far', 'house'])   # the wreck adds no sheet
        files = rep['files']
        self.assertEqual(files['models/prop/HouseWreck_0.glb']['prop'], 'u2050.prop.HouseWreck')
        self.assertEqual(files['models/prop/House_0_far.glb']['prop'], 'u2050.prop.House')
        uv = lambda f: self.uv_of(os.path.join(self.b['build'], 'final', f))
        np.testing.assert_allclose(uv('models/prop/HouseWreck_0.glb'), uv('models/prop/House_0.glb'))   # the house's place, not a place of its own
        self.assertFalse(np.allclose(uv('models/prop/House_0_far.glb'), uv('models/prop/House_0.glb')))
        props = pp.pack(self.b, log=lambda *a: None)
        self.assertEqual(props['u2050.prop.House']['far'], ['models/prop/House_0_far.glb'])
        self.assertNotIn('u2050.prop.VillageFar', props)

    def test_a_mesh_that_borrows_a_sheet_the_family_lacks_is_refused(self):
        bj = os.path.join(self.b['build'], 'housewreck', 'build.json')
        d = json.load(open(bj)); d['meshes'][0]['sheet'] = 'nowhere'; json.dump(d, open(bj, 'w'))
        with self.assertRaises(ValueError):
            pp.atlas(self.b, log=lambda *a: None)

    @staticmethod
    def uv_of(path):
        js, binary = read_glb(path)
        acc = js['accessors'][js['meshes'][0]['primitives'][0]['attributes']['TEXCOORD_0']]
        v = js['bufferViews'][acc['bufferView']]
        return np.frombuffer(binary[v['byteOffset']:v['byteOffset'] + v['byteLength']], np.float32).reshape(-1, 2)


class Glb(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()

    def part(self, name, alpha):
        return {'name': name, 'alpha': alpha, 'pos': np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0]], np.float32), 'nrm': np.array([[0, 0, 1]] * 3, np.float32),
                'uv': np.array([[0, 0], [1, 0], [0, 1]], np.float32), 'col': np.array([[1, 0.5, 1]] * 3, np.float32), 'idx': np.array([[0, 1, 2]], np.uint32)}

    def test_parts_are_named_nodes_the_cards_alpha_tested_both_sided_and_every_material_uses_the_family_set(self):
        imgs = {'color': pp.png_bytes(np.zeros((4, 4, 4), np.uint8)), 'orm': pp.png_bytes(np.zeros((4, 4, 3), np.uint8)), 'normal': pp.png_bytes(np.zeros((4, 4, 3), np.uint8))}
        path = os.path.join(self.tmp, 'models/prop/T_0.glb')
        pp.write_glb(path, [self.part('TRUNK', False), self.part('CARDS', True)], 'trees', imgs, {'file': 'T_0'})
        js, binary = read_glb(path)
        self.assertEqual([n['name'] for n in js['nodes']], ['TRUNK', 'CARDS'])
        mats = js['materials']
        self.assertEqual([m['name'] for m in mats], ['prop:trees', 'prop:trees:cards'])
        self.assertNotIn('alphaMode', mats[0])
        self.assertEqual((mats[1]['alphaMode'], mats[1]['doubleSided']), ('MASK', True))
        self.assertAlmostEqual(mats[1]['alphaCutoff'], pp.ALPHA_CUTOFF)
        self.assertEqual(js['meshes'][1]['primitives'][0]['material'], 1)
        for m in mats:   # one texture set: colour, ORM (metal-roughness and occlusion), normal
            self.assertEqual(m['pbrMetallicRoughness']['metallicRoughnessTexture']['index'], m['occlusionTexture']['index'])
        self.assertEqual(len(js['images']), 3)
        # COLOR_0 is a float VEC3 (a VEC4 would make Babylon treat the mesh as alpha-blended); red is the tint weight, green the shade
        acc = js['accessors'][js['meshes'][0]['primitives'][0]['attributes']['COLOR_0']]
        self.assertEqual((acc['type'], acc['componentType']), ('VEC3', 5126))
        view = js['bufferViews'][acc['bufferView']]
        col = np.frombuffer(binary[view['byteOffset']:view['byteOffset'] + view['byteLength']], np.float32).reshape(-1, 3)
        self.assertEqual(col[0].tolist(), [1.0, 0.5, 1.0])

    def test_a_later_page_names_its_own_material_set(self):
        imgs = {'color': pp.png_bytes(np.zeros((4, 4, 4), np.uint8)), 'orm': pp.png_bytes(np.zeros((4, 4, 3), np.uint8)), 'normal': pp.png_bytes(np.zeros((4, 4, 3), np.uint8))}
        path = os.path.join(self.tmp, 'models/prop/H_1.glb')
        pp.write_glb(path, [self.part('BODY', False)], 'village', imgs, {'file': 'H_1'}, page=2)
        js, _ = read_glb(path)
        self.assertEqual([m['name'] for m in js['materials']], ['prop:village#2', 'prop:village#2:cards'])
        self.assertEqual(js['materials'][0]['extras']['gen'], {'family': 'village', 'page': 2, 'alphaTest': False})
        self.assertEqual(js['images'][0]['name'], 'village#2_color')


if __name__ == '__main__':
    unittest.main()
